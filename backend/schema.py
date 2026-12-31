"""SQLite schema and additive upgrades for existing monitor caches."""

import time


def placeholders(values):
    return ','.join('?' for _ in values)


def initialize(con):
    con.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS servers (
            name TEXT PRIMARY KEY, ssh_host TEXT NOT NULL, online INTEGER NOT NULL DEFAULT 0,
            last_success REAL, last_attempt REAL, error TEXT, gpu_error TEXT,
            gpus TEXT NOT NULL DEFAULT '[]');
        CREATE TABLE IF NOT EXISTS host_samples (
            server TEXT NOT NULL, minute INTEGER NOT NULL, payload TEXT NOT NULL,
            PRIMARY KEY(server,minute));
        CREATE TABLE IF NOT EXISTS runs (
            id TEXT PRIMARY KEY, server TEXT NOT NULL, path TEXT NOT NULL, name TEXT NOT NULL,
            last_event_time REAL, present INTEGER NOT NULL DEFAULT 1,
            last_step INTEGER, point_count INTEGER NOT NULL DEFAULT 0,
            data_version INTEGER NOT NULL DEFAULT 0, error TEXT);
        CREATE TABLE IF NOT EXISTS files (
            run_id TEXT NOT NULL, path TEXT NOT NULL, identity TEXT NOT NULL,
            size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL,
            PRIMARY KEY (run_id, path));
        CREATE TABLE IF NOT EXISTS points (
            run_id TEXT NOT NULL, source TEXT NOT NULL, tag TEXT NOT NULL,
            step INTEGER NOT NULL, value REAL, wall_time REAL NOT NULL,
            special TEXT,
            PRIMARY KEY (run_id, source, tag, step, wall_time));
        CREATE INDEX IF NOT EXISTS points_run_tag_step ON points(run_id, tag, step, wall_time);
        CREATE TABLE IF NOT EXISTS latest (
            run_id TEXT NOT NULL, tag TEXT NOT NULL, step INTEGER NOT NULL,
            value REAL, wall_time REAL NOT NULL, PRIMARY KEY(run_id,tag));
        CREATE TABLE IF NOT EXISTS metric_descriptors (
            run_id TEXT NOT NULL, tag TEXT NOT NULL, canonical_key TEXT NOT NULL,
            category TEXT NOT NULL, label TEXT NOT NULL, source TEXT NOT NULL,
            PRIMARY KEY(run_id,tag));
        CREATE TABLE IF NOT EXISTS run_config (
            run_id TEXT NOT NULL, version INTEGER NOT NULL, fingerprint TEXT NOT NULL,
            created_at REAL NOT NULL, checked_at REAL NOT NULL, restart_key TEXT NOT NULL,
            payload TEXT NOT NULL, PRIMARY KEY(run_id,version));
        CREATE TABLE IF NOT EXISTS primary_metrics (
            run_id TEXT PRIMARY KEY, tag TEXT NOT NULL, direction TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS studies (run_id TEXT PRIMARY KEY, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS run_note (
            run_id TEXT PRIMARY KEY, text TEXT NOT NULL, tags TEXT NOT NULL, updated_at REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS reader_state (
            run_id TEXT NOT NULL, source TEXT NOT NULL, state TEXT NOT NULL,
            PRIMARY KEY(run_id,source));
        CREATE TABLE IF NOT EXISTS series_ready (run_id TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS series_stats (
            run_id TEXT NOT NULL, tag TEXT NOT NULL, source TEXT NOT NULL, count INTEGER NOT NULL,
            last_step INTEGER NOT NULL, last_wall_time REAL NOT NULL,
            nonfinite_count INTEGER NOT NULL, min_value REAL, max_value REAL,
            PRIMARY KEY(run_id,tag,source));
        CREATE TRIGGER IF NOT EXISTS series_count_insert AFTER INSERT ON points
        WHEN EXISTS (SELECT 1 FROM series_ready WHERE run_id=NEW.run_id) BEGIN
            INSERT INTO series_stats VALUES(NEW.run_id,NEW.tag,NEW.source,1,NEW.step,NEW.wall_time,
                NEW.value IS NULL,NEW.value,NEW.value)
            ON CONFLICT(run_id,tag,source) DO UPDATE SET count=count+1,
                last_step=MAX(last_step,excluded.last_step),
                last_wall_time=MAX(last_wall_time,excluded.last_wall_time),
                nonfinite_count=nonfinite_count+excluded.nonfinite_count,
                min_value=COALESCE(MIN(min_value,excluded.min_value),min_value,excluded.min_value),
                max_value=COALESCE(MAX(max_value,excluded.max_value),max_value,excluded.max_value);
        END;
    """)

    _upgrade(
        con,
        'runs',
        {
            'source_type': "TEXT NOT NULL DEFAULT 'tfevents'",
            'execution_state': 'TEXT',
            'metadata': "TEXT NOT NULL DEFAULT '{}'",
            'settings': "TEXT NOT NULL DEFAULT '{}'",
            'ingested_at': 'REAL',
            'series_epoch': 'INTEGER NOT NULL DEFAULT 0',
        },
    )
    _upgrade(con, 'servers', dict.fromkeys(('offline_since', 'removed_at', 'cache_purged_at'), 'REAL'))
    _upgrade(con, 'servers', {'failures': 'INTEGER NOT NULL DEFAULT 0', 'error_kind': 'TEXT'})
    con.execute(
        """UPDATE servers SET offline_since=COALESCE(last_success,last_attempt,?)
           WHERE online=0 AND offline_since IS NULL AND failures=0
           AND error_kind IS NULL AND last_attempt IS NOT NULL""",
        (time.time(),),
    )


def _upgrade(con, table, additions):
    present = {row['name'] for row in con.execute(f'PRAGMA table_info({table})')}
    for name, definition in additions.items():
        if name not in present:
            con.execute(f'ALTER TABLE {table} ADD COLUMN {name} {definition}')
