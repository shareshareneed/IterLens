"""Build the four run views from a consistent SQLite snapshot.

Only the ordered page of visible IDs needs metadata, configuration and recent values.
"""

import hashlib
import json
import math
import re
import time
from collections import OrderedDict, defaultdict
from threading import Lock

from .analytics import pulse
from .config import run_status
from .lab import followups, handovers
from .metrics import PRIMARY_TAG_SQL
from .run_config import scrub
from .schema import placeholders
from .summary import distillation, iteration_timing, page_summaries

BRIEF_KEYS = (
    'gpu_assignment',
    'disk_device',
    'checkpoint_steps',
    'screen',
    'iteration',
    'total_iterations',
    'eta_seconds',
    'elapsed_seconds',
    'iteration_seconds',
    'updated_at',
)
HIDDEN_KEYS = (
    'execution_state',
    'metric_rules',
    'metrics_profile',
    'plugin_pages',
    'curriculum',
    'diff_pinned',
    'series_epoch',
)
PAGE = 200


class MetadataCache:
    """Keep up to 16 MiB of already-redacted JSON. Each caller gets a fresh object."""

    MAX_BYTES = 16 * 1024 * 1024

    def __init__(self):
        self.lock = Lock()
        self.entries = OrderedDict()
        self.size = 0

    def read(self, raw):
        key = hashlib.sha256(raw.encode()).digest()
        with self.lock:
            cached = self.entries.get(key)
            if cached is not None:
                self.entries.move_to_end(key)
        if cached is not None:
            return json.loads(cached)
        result = scrub(json.loads(raw))
        encoded = json.dumps(result, separators=(',', ':')).encode()
        with self.lock:
            if key not in self.entries and len(encoded) <= self.MAX_BYTES:
                self.entries[key] = encoded
                self.size += len(encoded)
                while self.size > self.MAX_BYTES or len(self.entries) > 1024:
                    self.size -= len(self.entries.popitem(last=False)[1])
        return result


def _servers(con, config, now, dashboard):
    names = {s.name: s.ssh_host == 'local' for s in config.servers}
    servers = {}
    for row in con.execute('SELECT * FROM servers ORDER BY name'):
        if row['name'] not in names:
            continue
        s = dict(row, local=names[row['name']])
        if s['offline_since'] is not None and not s['online']:
            s['connection_state'] = 'offline'
        elif s['failures']:
            s['connection_state'] = 'reconnecting'
        elif s['error_kind']:
            s['connection_state'] = 'degraded'
        else:
            s['connection_state'] = 'online' if s['online'] else 'connecting'
        s['offline_seconds'] = (
            max(0, now - s['offline_since']) if not s['online'] and s['offline_since'] else 0
        )
        s['hidden'] = bool(s['removed_at']) or (
            not s['online'] and s['offline_seconds'] >= config.offline_hide_hours * 3600
        )
        s['hidden_reason'] = 'removed' if s['removed_at'] else 'offline_timeout' if s['hidden'] else None
        if dashboard:
            s.update(run_count=0, running_count=0)
            sample = con.execute(
                'SELECT payload FROM host_samples WHERE server=? ORDER BY minute DESC LIMIT 1', (s['name'],)
            ).fetchone()
            if sample:
                s['host'] = {
                    k: v
                    for k, v in json.loads(sample[0]).items()
                    if k == 'available_gib' or k.startswith('disk_')
                }
        s['online'] = bool(s['online'])
        s['gpus'] = json.loads(s['gpus'])
        servers[s['name']] = s
    return servers


def _state(registry, row, server, now, threshold, execution):
    if server['online'] and server['error_kind'] in ('network', 'collection') and server['last_success']:
        now = server['last_success']

    def status(online=True, present=True):
        return run_status(
            row['last_event_time'],
            now,
            threshold,
            online,
            present,
            execution or None,
            progress=registry.progress,
            status_resolver=registry.status,
        )

    current = status(server['online'], bool(row['present']))
    if server['online'] and row['source_type'] == 'unrecognized':
        current = 'unrecognized'
    known = status() if execution and current == 'offline' else current
    stamp = execution.get('time')
    if type(stamp) not in (int, float) or not math.isfinite(stamp) or stamp <= 0:
        stamp = None
    return current, known, stamp


def _stubs(db, con, servers, now, threshold):
    for r in con.execute("""SELECT r.id,r.server,r.path,r.name,r.last_event_time,r.present,r.execution_state,r.source_type,
                    n.text,n.tags FROM runs r LEFT JOIN run_note n ON n.run_id=r.id"""):
        if r['server'] in servers:
            state = _state(
                db.registry,
                r,
                servers[r['server']],
                now,
                threshold,
                json.loads(r['execution_state'] or '{}'),
            )
            yield (r, *state)


def _recent(item, ended):
    row, _, known, stamp = item
    return (stamp if ended and known != 'finished' else None) or row['last_event_time'] or float('-inf')


def _in_scope(item, scope, now, days):
    known = item[2]
    if scope == 'completed' and known != 'completed':
        return False
    if scope == 'stopped' and known not in ('paused', 'failed', 'finished'):
        return False
    return days is None or now - _recent(item, scope != 'all') <= days * 86400


def _dashboard(db, servers, stubs, now, days):
    successors = handovers(db, stubs)
    wanted, attention, counts = [], [], {}
    for row, state, _, stamp in stubs:
        host = servers[row['server']]
        host['run_count'] += 1
        if state == 'running':
            host['running_count'] += 1
            wanted.append(row['id'])
        if (
            state in ('stalled', 'state_error', 'blocked', 'queued', 'paused', 'failed')
            and not host['hidden']
        ):
            attention.append(
                dict(
                    handoff_hint=bool(
                        re.search(
                            r'已转|已切换|已交接|续训进度请查看|handed over|superseded',
                            row['text'] or '',
                            re.I,
                        )
                    ),
                    successor=successors.get(row['id']),
                    id=row['id'],
                    name=row['name'],
                    path=row['path'],
                    server=row['server'],
                    status=state,
                    time=stamp or row['last_event_time'],
                )
            )
    for bucket in ('completed', 'stopped'):
        ended = sorted(
            (x for x in stubs if _in_scope(x, bucket, now, days)),
            key=lambda x: (-_recent(x, True), x[0]['id']),
        )
        counts[bucket] = len(ended)
        wanted.extend(x[0]['id'] for x in ended[:6])
    completed_24h = sum(
        item[2] == 'completed' and 0 <= now - _recent(item, True) <= 86400 for item in stubs
    )
    attention.extend(followups(db, stubs, now))
    return wanted, dict(
        total=len(stubs),
        recent_counts=counts,
        completed_24h=completed_24h,
        attention=sorted(attention, key=lambda x: -(x['time'] or 0)),
    )


def _history(
    stubs, now, days, scope, status, server, search, sort, offset, limit, prefixes, include, masked
):
    def words(text):
        return re.findall(r'[^\W_]+', text.casefold())

    terms = words(search)
    exact = ''.join(terms)
    scores = {}
    subset = None if include is None else {key: i for i, key in enumerate(include)}

    def matches(item):
        row, state, _, _ = item
        if not _in_scope(item, scope, now, days):
            return False
        if status != 'all' and status != state or server != 'all' and server != row['server']:
            return False
        if subset is not None and row['id'] not in subset:
            return False
        if not terms:
            return True
        fields = [row['name'], row['id']]
        if not masked:
            fields.extend(row[k] or '' for k in ('server', 'path', 'text'))
            fields.extend(json.loads(row['tags'] or '[]'))
        tokens = ' '.join(words(' '.join(fields)))
        if not all(t in tokens for t in terms):
            return False
        project = re.search(r'(?:^|/)([^/]+)_20\d{6}/runs/', row['path'])
        label = row['name']
        if project and not masked:
            for prefix in prefixes:
                if project[1].startswith(prefix):
                    label = re.sub(r'_T\d+$', '', project[1][len(prefix) :])
                    break
        title = ''.join(words(label))
        scores[row['id']] = 0 if exact in (title, row['id']) else 1 if all(t in title for t in terms) else 2
        return True

    def order(item):
        row = item[0]
        order_by = row['name'].casefold() if sort == 'name' else -_recent(item, scope != 'all')
        if sort == 'saved' and subset is not None:
            order_by = subset[row['id']]
        return scores.get(row['id'], 0), order_by, row['id']

    matched = sorted(filter(matches, stubs), key=order)
    wanted = [x[0]['id'] for x in matched[offset : offset + limit]]
    return wanted, dict(total=len(stubs), filtered=len(matched), offset=offset, limit=limit)


def _select(con, ids, related):
    if not ids:
        return []
    selected = con.execute(
        f'SELECT id,server,path FROM runs WHERE id IN ({placeholders(ids)})', ids
    ).fetchall()
    if related and len(selected) == 1:
        selected = con.execute('SELECT id FROM runs WHERE server=? AND path=?', tuple(selected[0])[1:])
    return [r['id'] for r in selected]


def _runs(con, ids):
    rows = con.execute(
        f"""
        SELECT r.*, {PRIMARY_TAG_SQL} AS primary_tag,p.direction AS direction,l.step AS metric_step,l.value AS metric_value, n.text AS note_text,n.tags AS note_tags,
               c.version AS snapshot_version,c.checked_at AS snapshot_checked,
               CASE WHEN json_array_length(r.settings,'$.summary_keys')>0 THEN c.payload END AS snapshot
        FROM runs r LEFT JOIN run_note n ON n.run_id=r.id
        LEFT JOIN primary_metrics p ON p.run_id=r.id
        LEFT JOIN latest l ON l.run_id=r.id AND l.tag={PRIMARY_TAG_SQL}
        LEFT JOIN run_config c ON c.rowid=(
            SELECT rowid FROM run_config WHERE run_id=r.id ORDER BY version DESC LIMIT 1)
        WHERE r.id IN ({placeholders(ids)})""",
        ids,
    )
    return {r['id']: dict(r) for r in rows}


def _latest(con, ids):
    # Fetch only five indexed rows per run even when a logger emits thousands of tags.
    rows = con.execute(
        f"""
        SELECT r.id,l.tag,l.step,l.value
        FROM runs r JOIN latest l ON l.rowid IN (
            SELECT rowid FROM latest WHERE run_id=r.id ORDER BY tag LIMIT 5)
        WHERE r.id IN ({placeholders(ids)}) ORDER BY r.id,l.tag""",
        ids,
    )
    result = defaultdict(list)
    for rid, tag, step, value in rows:
        result[rid].append(dict(tag=tag, step=step, value=value))
    return result


def focus_metrics(con, run_id, tags):
    if not tags:
        return {}
    return {
        tag: dict(step=step, value=value)
        for tag, step, value in con.execute(
            f'SELECT tag,step,value FROM latest WHERE run_id=? AND tag IN ({placeholders(tags)})',
            (run_id, *tags),
        )
    }


def _telemetry(con, run):
    rid = run['id']
    run['telemetry'] = {
        tag: dict(step=step, value=value)
        for tag, step, value in con.execute(
            """
        SELECT tag,step,value FROM latest WHERE run_id=? AND (tag GLOB 'Perf/*'
            OR tag GLOB '*/success_rate' OR tag GLOB '*/episodes'
            OR tag GLOB '*/promotions' OR tag GLOB '*/demotions') LIMIT 256""",
            (rid,),
        )
    }
    main = run.get('primary')
    if main:
        first = con.execute(
            'SELECT step,wall_time FROM points WHERE run_id=? AND tag=? ORDER BY step,wall_time LIMIT 1',
            (rid, main['tag']),
        ).fetchone()
        if first:
            run['origin'] = dict(step=first[0], time=first[1])


def _trends(con, runs):
    # One batched index seek per visible tag, within the same read transaction as latest.
    wanted = {r['id']: r for r in runs if r.get('primary')}
    if not wanted:
        return
    params = [(rid, r['primary']['tag']) for rid, r in wanted.items()]
    tails = defaultdict(dict)
    for rid, step, value in con.execute(
        f"""
        WITH wanted(id,name) AS (VALUES {','.join('(?,?)' for _ in params)})
        SELECT w.id,p.step,p.value FROM wanted w JOIN points p ON p.rowid IN (
            SELECT rowid FROM points WHERE run_id=w.id AND tag=w.name
            ORDER BY step DESC,wall_time DESC,rowid DESC LIMIT 32)
        ORDER BY w.id,p.step,p.wall_time,p.rowid""",
        [p for pair in params for p in pair],
    ):
        tails[rid][step] = value
    for rid, tail in tails.items():
        wanted[rid]['trend'] = list(tail.items())


def _primary(run):
    """A saved per-run choice overrides the profile. Do not substitute an unrelated metric while waiting."""
    tag = run.pop('primary_tag')
    step, value = run.pop('metric_step'), run.pop('metric_value')
    if tag:
        run['direction'] = run['direction'] or (run.get('metrics_profile') or {}).get('direction', 'observe')
        run['primary'] = dict(tag=tag, step=step, value=value, custom=True)
    elif auto := run['summary'].get('distillation_loss') or run['summary'].get('mean_reward'):
        run['primary'] = auto
        run['direction'] = 'min' if 'distillation_loss' in run['summary'] else 'max'
    elif len(run['latest']) == 1:
        run['primary'] = run['latest'][0]
        run['direction'] = 'observe'


def _page(db, con, ids, servers, now, threshold, view):
    rows = _runs(con, ids)
    latest = _latest(con, ids)
    summaries, raw = page_summaries(con, ids, db.registry.summary_aliases)
    brief = view in ('dashboard', 'list')
    for rid in ids:
        r = rows.get(rid)
        if not r or r['server'] not in servers:
            continue
        host = servers[r['server']]
        execution = json.loads(r['execution_state'] or '{}')
        r['status'], r['last_known_status'], r['state_time'] = _state(
            db.registry, r, host, now, threshold, execution
        )
        r['activity_only'] = not bool(execution)
        r['local'] = host['local']
        r['state_detail'] = execution.get('reason')
        r['latest'] = latest[rid]
        if brief:
            metadata = json.loads(r['metadata'])
            r['metadata'] = scrub({key: metadata[key] for key in BRIEF_KEYS if key in metadata})
        else:
            r['metadata'] = db.metadata.read(r['metadata'])
        # Training update counts take precedence over event file steps on a time axis.
        progress = db.registry.progress(execution)
        if progress is not None:
            r['metadata']['iteration'] = progress
        if execution.get('target_updates') is not None:
            r['metadata']['total_iterations'] = execution['target_updates']
        step = r['metadata'].get('iteration')
        r['latest_step'] = step if step is not None else r['last_step']
        r['last_update'] = r['last_event_time']
        r.update(json.loads(r.pop('settings')))
        r['server_hidden'] = host['hidden']
        r['server_removed'] = bool(host['removed_at'])
        r['note'] = dict(text=r.pop('note_text') or '', tags=json.loads(r.pop('note_tags') or '[]'))
        r['config_version'] = r.pop('snapshot_version')
        r['config_checked_at'] = r.pop('snapshot_checked')
        snapshot = r.pop('snapshot')
        if snapshot and r.get('summary_keys'):
            flat = json.loads(snapshot).get('flat', {})
            r['config_summary'] = {key: flat[key] for key in r['summary_keys'][:3] if key in flat}
        iteration_timing(r['metadata'], raw[rid])
        r['summary'] = summaries[rid] or distillation(db, con, r, execution, raw[rid])
        _primary(r)
        if view == 'selection':
            _telemetry(con, r)
        if r['status'] == 'running' and view in ('dashboard', 'selection'):
            r['pulse'] = pulse(db, con, r, now)
            if view == 'dashboard' and db.registry.objectives:
                r['telemetry'] = focus_metrics(con, rid, list(db.registry.objectives)[:12])
        if brief:
            r['has_course'] = bool(r.get('curriculum'))
            for key in HIDDEN_KEYS:
                r.pop(key, None)
        yield r


def overview(
    db,
    config,
    *,
    view='full',
    ids=(),
    related=False,
    scope='all',
    search='',
    include=None,
    masked=False,
    status='all',
    server='all',
    days=None,
    sort='recent',
    offset=0,
    limit=30,
):
    now = time.time()
    with db.connect() as con:
        con.execute('BEGIN')
        servers = _servers(con, config, now, view == 'dashboard')
        extra = {}
        if view == 'selection':
            wanted = _select(con, ids, related)
        elif view in ('dashboard', 'list'):
            stubs = list(_stubs(db, con, servers, now, config.running_threshold_sec))
            if view == 'dashboard':
                wanted, extra = _dashboard(db, servers, stubs, now, days)
            else:
                wanted, extra = _history(
                    stubs,
                    now,
                    days,
                    scope,
                    status,
                    server,
                    search,
                    sort,
                    offset,
                    limit,
                    db.registry.experiment_prefixes,
                    include,
                    masked,
                )
        else:
            wanted = [
                r['id']
                for r in con.execute('SELECT id,server FROM runs ORDER BY server,name,path')
                if r['server'] in servers
            ]
        runs = []
        for i in range(0, len(wanted), PAGE):
            page = list(
                _page(db, con, wanted[i : i + PAGE], servers, now, config.running_threshold_sec, view)
            )
            if view == 'list' and limit <= 100:
                _trends(con, page)
            runs.extend(page)
    return dict(
        servers=list(servers.values()),
        runs=runs,
        time=now,
        demo=config.demo,
        poll_interval_sec=config.poll_interval_sec,
        running_threshold_sec=config.running_threshold_sec,
        offline_hide_hours=config.offline_hide_hours,
        **extra,
    )
