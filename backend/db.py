import json
import math
import sqlite3
import time
from collections import OrderedDict
from contextlib import contextmanager
from pathlib import Path
from threading import RLock

from . import series
from .config import Config
from .metrics import normalize
from .overview import MetadataCache, overview
from .plugins import registry_for
from .run_config import scrub
from .schema import initialize

OFFLINE_AFTER = 3


class Database:
    def __init__(self, path: Path):
        self.path = path
        self.registry = registry_for()
        self.metric_rules = ()
        self._registered = None
        self.metadata = MetadataCache()
        self._cache_lock = RLock()
        self._tag_cache = OrderedDict()
        self._scalar_cache = OrderedDict()
        self._cached_points = 0
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as con:
            initialize(con)

    @contextmanager
    def connect(self):
        con = sqlite3.connect(self.path, timeout=20)
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA synchronous=NORMAL')
        try:
            yield con
            con.commit()
        except BaseException:
            con.rollback()
            raise
        finally:
            con.close()

    def register(self, config: Config):
        if config is self._registered:
            return
        previous = self._registered
        registry = config.registry
        changed = previous is None or (previous.plugins, previous.metric_rules) != (
            config.plugins,
            config.metric_rules,
        )
        with self.connect() as con:
            if changed:
                con.execute('UPDATE runs SET data_version=data_version+1')
                for run in con.execute('SELECT id,settings FROM runs'):
                    self._describe(con, run['id'], json.loads(run['settings']), config)
            con.executemany(
                """INSERT INTO servers(name,ssh_host) VALUES(?,?)
                    ON CONFLICT(name) DO UPDATE SET ssh_host=excluded.ssh_host
                    WHERE ssh_host!=excluded.ssh_host""",
                [(s.name, s.ssh_host) for s in config.servers],
            )
        self._registered = config
        self.registry = registry
        self.metric_rules = config.metric_rules

    def server_result(self, name, online, gpus=None, error=None, gpu_error=None, host=None):
        now = time.time()
        with self.connect() as con:
            if online:
                minute = int(now // 60)
                sample = dict(host or {}, gpus=gpus or [])
                if sample.get('disk_root'):
                    from .analytics import disk_forecast

                    previous = con.execute(
                        'SELECT minute,payload FROM host_samples WHERE server=? AND minute>=? AND minute<? ORDER BY minute DESC',
                        (name, minute - 360, minute),
                    )
                    sample.update(
                        disk_forecast([(minute, sample)] + [(m, json.loads(p)) for m, p in previous])
                    )
                con.execute(
                    'INSERT OR REPLACE INTO host_samples VALUES(?,?,?)', (name, minute, json.dumps(sample))
                )
                con.execute(
                    'DELETE FROM host_samples WHERE server=? AND minute<?', (name, minute - 7 * 1440)
                )
                con.execute(
                    """UPDATE servers SET removed_at=CASE WHEN online=0 THEN NULL ELSE removed_at END,
                    online=1,offline_since=NULL,last_success=?,last_attempt=?,error=?,
                    failures=0,error_kind=?,gpu_error=?,gpus=? WHERE name=?""",
                    (now, now, error, 'source' if error else None, gpu_error, json.dumps(gpus or []), name),
                )
            else:
                con.execute(
                    """UPDATE servers SET online=0,offline_since=COALESCE(offline_since,?),
                       last_attempt=?,error=?,error_kind='network',failures=? WHERE name=?""",
                    (now, now, error, OFFLINE_AFTER, name),
                )

    def collection_failed(self, name, kind, message):
        """Only consecutive transport failures transition a server to offline."""
        now = time.time()
        with self.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            row = con.execute('SELECT online,failures,offline_since FROM servers WHERE name=?', (name,)).fetchone()
            failures = row['failures'] + 1 if kind == 'network' else 0
            since = row['offline_since'] if failures else None
            if since is not None:
                # Existing offline caches may predate the failure counter.
                failures = max(failures, OFFLINE_AFTER)
            elif failures >= OFFLINE_AFTER:
                since = now
            online = bool(row['online']) and since is None
            con.execute(
                """UPDATE servers SET online=?,offline_since=?,failures=?,last_attempt=?,
                   error_kind=?,error=? WHERE name=?""",
                (online, since, failures, now, kind, message, name),
            )
            return online, failures, since

    def server_ui_state(self, name):
        with self.connect() as con:
            row = con.execute(
                'SELECT online,removed_at,cache_purged_at FROM servers WHERE name=?', (name,)
            ).fetchone()
            return dict(row) if row else None

    def remove_server(self, name):
        with self.connect() as con:
            return (
                con.execute(
                    'UPDATE servers SET removed_at=?,cache_purged_at=NULL WHERE name=?', (time.time(), name)
                ).rowcount
                > 0
            )

    def cache_purged(self, name):
        with self.connect() as con:
            con.execute('UPDATE servers SET cache_purged_at=? WHERE name=?', (time.time(), name))

    def discover_runs(self, server, rows, *, mark_missing=True, unreadable=()):
        with self.connect() as con:
            if mark_missing:
                con.execute(
                    'UPDATE runs SET present=0 WHERE server=? AND path NOT IN (SELECT value FROM json_each(?))',
                    (server, json.dumps(list(unreadable))),
                )
            for row in rows:
                previous = con.execute(
                    'SELECT settings,metadata FROM runs WHERE id=?', (row['id'],)
                ).fetchone()
                settings = row.get('settings', {})
                changed = previous and json.loads(previous['settings']) != settings
                if changed:
                    con.execute('UPDATE runs SET data_version=data_version+1 WHERE id=?', (row['id'],))
                con.execute(
                    """INSERT INTO runs(id,server,path,name,last_event_time,source_type,execution_state,settings) VALUES(?,?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET present=1,last_event_time=excluded.last_event_time,
                    name=excluded.name,source_type=excluded.source_type,execution_state=excluded.execution_state,
                    settings=excluded.settings,
                    error=CASE WHEN runs.error IS NOT NULL AND runs.error=json_extract(runs.execution_state,'$.error')
                               AND json_extract(excluded.execution_state,'$.status') IS NOT NULL
                               THEN json_extract(excluded.execution_state,'$.error') ELSE runs.error END""",
                    (
                        row['id'],
                        server,
                        row['path'],
                        row['name'],
                        row['last_event_time'],
                        row.get('source_type', 'tfevents'),
                        json.dumps(row['execution']) if row.get('execution') is not None else None,
                        json.dumps(settings),
                    ),
                )
                if row.get('metadata'):
                    old = json.loads(previous['metadata']) if previous else {}
                    combined = scrub({**old, **row['metadata']})
                    con.execute('UPDATE runs SET metadata=? WHERE id=?', (json.dumps(combined), row['id']))
                if changed:
                    self._describe(con, row['id'], settings, self._registered)

    def set_run_error(self, run_id, error):
        with self.connect() as con:
            con.execute('UPDATE runs SET error=? WHERE id=?', (error, run_id))

    def files(self, run_id):
        with self.connect() as con:
            return {
                r['path']: dict(r) for r in con.execute('SELECT * FROM files WHERE run_id=?', (run_id,))
            }

    def save_file(self, run_id, row):
        with self.connect() as con:
            con.execute(
                """INSERT INTO files VALUES(?,?,?,?,?) ON CONFLICT(run_id,path) DO UPDATE SET
                identity=excluded.identity,size=excluded.size,mtime_ns=excluded.mtime_ns""",
                (run_id, row['path'], row['identity'], row['size'], row['mtime_ns']),
            )

    def clear_file(self, run_id, source):
        with self.connect() as con:
            con.execute('DELETE FROM series_stats WHERE run_id=? AND source=?', (run_id, source))
            con.execute('DELETE FROM points WHERE run_id=? AND source=?', (run_id, source))
            con.execute('DELETE FROM files WHERE run_id=? AND path=?', (run_id, source))
            con.execute('DELETE FROM reader_state WHERE run_id=? AND source=?', (run_id, source))
            row = con.execute('SELECT COUNT(*),MAX(step) FROM points WHERE run_id=?', (run_id,)).fetchone()
            con.execute(
                'UPDATE runs SET point_count=?,last_step=?,data_version=data_version+1,series_epoch=series_epoch+1 WHERE id=?',
                (row[0], row[1], run_id),
            )
            con.execute('DELETE FROM latest WHERE run_id=?', (run_id,))
            con.execute(
                """INSERT INTO latest SELECT run_id,tag,step,value,wall_time FROM (
                SELECT *,ROW_NUMBER() OVER(PARTITION BY tag ORDER BY step DESC,wall_time DESC) AS n
                FROM points WHERE run_id=?) WHERE n=1""",
                (run_id,),
            )

    def load_reader(self, run_id, source):
        with self.connect() as con:
            row = con.execute(
                'SELECT state FROM reader_state WHERE run_id=? AND source=?', (run_id, source)
            ).fetchone()
            return json.loads(row['state']) if row else None

    def clear_reader(self, run_id, source):
        with self.connect() as con:
            con.execute('DELETE FROM reader_state WHERE run_id=? AND source=?', (run_id, source))
            con.execute('DELETE FROM files WHERE run_id=? AND path=?', (run_id, source))

    def insert_points(self, run_id, source, rows, reader_state=None, metadata=None):
        if not rows and reader_state is None and metadata is None:
            return 0
        data = []
        for tag, step, value, wall in rows:
            if not math.isfinite(wall):
                continue
            special = None if math.isfinite(value) else str(value)
            data.append((run_id, source, tag, step, value if special is None else None, wall, special))
        with self.connect() as con:
            if data:
                run = con.execute('SELECT settings FROM runs WHERE id=?', (run_id,)).fetchone()
                self._describe(
                    con,
                    run_id,
                    json.loads(run[0]) if run else {},
                    self._registered,
                    {row[2] for row in data},
                )
                con.execute(
                    'INSERT OR IGNORE INTO series_ready SELECT id FROM runs WHERE id=? AND point_count=0',
                    (run_id,),
                )
            count = con.executemany('INSERT OR IGNORE INTO points VALUES(?,?,?,?,?,?,?)', data).rowcount
            if count:
                step = max(r[3] for r in data)
                con.execute(
                    """UPDATE runs SET point_count=point_count+?,data_version=data_version+1,
                    last_step=MAX(COALESCE(last_step,?),?),ingested_at=? WHERE id=?""",
                    (count, step, step, time.time(), run_id),
                )
                latest = {}
                for row in data:
                    key = row[2]
                    if key not in latest or (row[3], row[5]) >= (latest[key][3], latest[key][5]):
                        latest[key] = row
                con.executemany(
                    """INSERT INTO latest VALUES(?,?,?,?,?) ON CONFLICT(run_id,tag)
                    DO UPDATE SET step=excluded.step,value=excluded.value,wall_time=excluded.wall_time
                    WHERE excluded.step>latest.step OR
                    (excluded.step=latest.step AND excluded.wall_time>=latest.wall_time)""",
                    [(r[0], r[2], r[3], r[4], r[5]) for r in latest.values()],
                )
            if reader_state is not None:
                con.execute(
                    """INSERT INTO reader_state VALUES(?,?,?) ON CONFLICT(run_id,source)
                    DO UPDATE SET state=excluded.state""",
                    (run_id, source, json.dumps(reader_state)),
                )
            if metadata is not None:
                old = con.execute('SELECT metadata FROM runs WHERE id=?', (run_id,)).fetchone()
                combined = {**(json.loads(old['metadata']) if old else {}), **metadata}
                con.execute('UPDATE runs SET metadata=? WHERE id=?', (json.dumps(combined), run_id))
            return count

    def overview(self, config: Config, **options):
        return overview(self, config, **options)

    def metric_inventory(self, run_id):
        """Names and categories for collector validation without a history scan."""
        with self.connect() as con:
            return [
                dict(row)
                for row in con.execute(
                    'SELECT l.tag,m.category FROM latest l LEFT JOIN metric_descriptors m USING(run_id,tag) WHERE l.run_id=?',
                    (run_id,),
                )
            ]

    def pending_series(self):
        with self.connect() as con:
            return [
                row[0]
                for row in con.execute("""SELECT id FROM runs r
                WHERE NOT EXISTS (SELECT 1 FROM series_ready WHERE run_id=r.id)
                ORDER BY present DESC,last_event_time DESC""")
            ]

    def backfill_series(self, run_id):
        # Read under a WAL snapshot. Acquire the write lock only to publish a still-current result.
        with self.connect() as con:
            con.execute('BEGIN')
            version = con.execute('SELECT data_version FROM runs WHERE id=?', (run_id,)).fetchone()
            if (
                version is None
                or con.execute('SELECT 1 FROM series_ready WHERE run_id=?', (run_id,)).fetchone()
            ):
                return False
            rows = con.execute(
                f'SELECT tag,source,{series.SERIES_AGGREGATES} FROM points WHERE run_id=? GROUP BY tag,source',
                (run_id,),
            ).fetchall()
        with self.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            current = con.execute('SELECT data_version FROM runs WHERE id=?', (run_id,)).fetchone()
            if (
                current != version
                or con.execute('SELECT 1 FROM series_ready WHERE run_id=?', (run_id,)).fetchone()
            ):
                return False
            con.executemany(
                'INSERT INTO series_stats VALUES(?,?,?,?,?,?,?,?,?)', ((run_id, *row) for row in rows)
            )
            con.execute('INSERT INTO series_ready VALUES(?)', (run_id,))
            return True

    def tags(self, run_id):
        with self.connect() as con:
            con.execute('BEGIN')
            rows, _ = series.catalog(self, con, run_id)
            return None if rows is None else [dict(row) for row in rows]

    def read_points(self, con, run_id, tag, axis, start=None, end=None, after=None, tail=None):
        coord = 'step' if axis == 'step' else 'wall_time'
        sql = 'SELECT step,value,wall_time FROM points WHERE run_id=? AND tag=?'
        params = [run_id, tag]
        for op, value in (('>=', start), ('<=', end), ('>', after)):
            if value is not None:
                sql += f' AND {coord}{op}?'
                params.append(value)
        if tail is not None:
            if axis == 'time':
                rows = [
                    list(row)
                    for row in con.execute(
                        sql + ' ORDER BY wall_time DESC,step DESC,rowid DESC LIMIT ?', (*params, tail)
                    )
                ]
                return list(reversed(rows)), len(rows)
            latest = {}
            for row in con.execute(sql + ' ORDER BY step DESC,wall_time DESC,rowid DESC', params):
                latest.setdefault(row['step'], list(row))
                if len(latest) >= tail:
                    break
            return list(reversed(latest.values())), len(latest)
        rows = [list(row) for row in con.execute(sql + ' ORDER BY step,wall_time,rowid', params)]
        if axis == 'step':
            # A resumed or backfilled writer may revise an existing step.
            return list({row[0]: row for row in rows}.values()), len(rows)
        return sorted(rows, key=lambda row: row[2]), len(rows)

    def scalars(self, run_id, tag, axis, start=None, end=None):
        with self.connect() as con:
            con.execute('BEGIN')
            if not con.execute('SELECT 1 FROM runs WHERE id=?', (run_id,)).fetchone():
                return None
            points, _ = self.read_points(con, run_id, tag, axis, start, end)
            if points:
                return points
            derived, _ = series.derived_points(self, con, run_id, tag, axis)
            coord = 0 if axis == 'step' else 2
            return [
                p
                for p in derived or []
                if (start is None or p[coord] >= start) and (end is None or p[coord] <= end)
            ]

    def sampled_scalars(
        self,
        run_id,
        tag,
        axis,
        limit,
        start=None,
        end=None,
        version=None,
        after=None,
        tail=False,
        window=None,
        retention=None,
    ):
        rows = series.sample_batch(
            self,
            run_id,
            [tag],
            axis,
            limit,
            [version],
            start=start,
            end=end,
            after=after,
            tail=tail,
            window=window,
            retention=retention,
        )
        return rows[0] if rows else None

    def _describe(self, con, run_id, settings, config, tags=None):
        if tags is None:
            tags = [
                row[0]
                for row in con.execute('SELECT tag FROM metric_descriptors WHERE run_id=?', (run_id,))
            ]
        if not tags:
            return
        rules = tuple(settings.get('metric_rules', [])) + (config.metric_rules if config else ())
        registry = config.registry if config else self.registry
        rows = []
        for tag in tags:
            value = normalize(tag, rules, registry.metric_rules)
            rows.append(
                (run_id, tag, value['canonical_key'], value['category'], value['label'], value['source'])
            )
        con.executemany(
            """INSERT INTO metric_descriptors VALUES(?,?,?,?,?,?) ON CONFLICT(run_id,tag)
            DO UPDATE SET canonical_key=excluded.canonical_key,category=excluded.category,label=excluded.label,source=excluded.source
            WHERE (canonical_key,category,label,source) !=
                (excluded.canonical_key,excluded.category,excluded.label,excluded.source)""",
            rows,
        )

    def config_history(self, run_id, version=None):
        with self.connect() as con:
            if not con.execute('SELECT 1 FROM runs WHERE id=?', (run_id,)).fetchone():
                return None
            versions = [
                dict(row)
                for row in con.execute(
                    'SELECT version,created_at,checked_at FROM run_config WHERE run_id=? ORDER BY version DESC',
                    (run_id,),
                )
            ]
            current = con.execute(
                'SELECT * FROM run_config WHERE run_id=? '
                + ('AND version=? ' if version is not None else '')
                + 'ORDER BY version DESC LIMIT 1',
                (run_id, version) if version is not None else (run_id,),
            ).fetchone()
            if version is not None and current is None:
                return None
            note = con.execute(
                'SELECT text,tags,updated_at FROM run_note WHERE run_id=?', (run_id,)
            ).fetchone()
            return dict(
                run_id=run_id,
                versions=versions,
                current=(
                    {
                        **json.loads(current['payload']),
                        'version': current['version'],
                        'created_at': current['created_at'],
                        'checked_at': current['checked_at'],
                        'restart_key': current['restart_key'],
                    }
                    if current
                    else None
                ),
                note=dict(text=note['text'], tags=json.loads(note['tags']), updated_at=note['updated_at'])
                if note
                else dict(text='', tags=[]),
            )

    def save_config(self, run_id, snapshot, restart_key='', now=None):
        from .run_config import fingerprint

        now = time.time() if now is None else now
        with self.connect() as con:
            previous = con.execute(
                'SELECT version,fingerprint,payload FROM run_config WHERE run_id=? ORDER BY version DESC LIMIT 1',
                (run_id,),
            ).fetchone()
            if previous:
                old = json.loads(previous['payload'])
                snapshot = {
                    **snapshot,
                    **{key: old.get(key) for key in ('cmdline', 'git') if not snapshot.get(key)},
                }
            # Keep the compatibility API on the same pre-storage redaction path.
            metadata_row = con.execute('SELECT metadata FROM runs WHERE id=?', (run_id,)).fetchone()
            if metadata_row:
                metadata = scrub(json.loads(metadata_row['metadata']))
                metadata.update(
                    hyperparameters={
                        row['path']: row['parsed']
                        for row in snapshot.get('files', [])
                        if isinstance(row.get('parsed'), dict) and not row.get('error')
                    },
                    git_commit=snapshot.get('git', {}).get('commit'),
                )
                con.execute('UPDATE runs SET metadata=? WHERE id=?', (json.dumps(metadata), run_id))
            digest = fingerprint(snapshot)
            if previous and fingerprint(old) == digest:
                con.execute(
                    'UPDATE run_config SET checked_at=?,restart_key=?,payload=?,fingerprint=? WHERE run_id=? AND version=?',
                    (
                        now,
                        restart_key,
                        json.dumps(snapshot, ensure_ascii=False, allow_nan=False),
                        digest,
                        run_id,
                        previous['version'],
                    ),
                )
                return previous['version']
            version = previous['version'] + 1 if previous else 1
            con.execute(
                'INSERT INTO run_config VALUES(?,?,?,?,?,?,?)',
                (
                    run_id,
                    version,
                    digest,
                    now,
                    now,
                    restart_key,
                    json.dumps(snapshot, ensure_ascii=False, allow_nan=False),
                ),
            )
            return version

    def configs_due(self, restarts, now=None):
        """Reuse the same connection for all restart checks in this poll."""
        now = time.time() if now is None else now
        due = set()
        with self.connect() as con:
            for run_id, restart in restarts.items():
                row = con.execute(
                    'SELECT checked_at,restart_key FROM run_config WHERE run_id=? ORDER BY version DESC LIMIT 1',
                    (run_id,),
                ).fetchone()
                if not row or now - row['checked_at'] >= 300 or row['restart_key'] != restart:
                    due.add(run_id)
        return due

    def config_due(self, run_id, restart_key, now=None):
        return bool(self.configs_due({run_id: restart_key}, now))

    def save_note(self, run_id, text, tags):
        from .run_config import redact_command

        with self.connect() as con:
            if not con.execute('SELECT 1 FROM runs WHERE id=?', (run_id,)).fetchone():
                return None
            value = dict(
                text=redact_command(text),
                tags=[redact_command(tag) for tag in tags],
                updated_at=time.time(),
            )
            con.execute(
                'INSERT INTO run_note VALUES(?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET text=excluded.text,tags=excluded.tags,updated_at=excluded.updated_at',
                (run_id, value['text'], json.dumps(value['tags']), value['updated_at']),
            )
            return value
