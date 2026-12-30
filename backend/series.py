"""Metric catalogs, curriculum means and versioned chart reads on a single SQLite snapshot."""

import json

from .config import curriculum_tag
from .metrics import normalize
from .sampling import downsample
from .schema import placeholders

SERIES_AGGREGATES = """COUNT(*) AS count,MAX(step) AS last_step,
    MAX(wall_time) AS last_wall_time,SUM(value IS NULL) AS nonfinite_count,
    MIN(value) AS min_value,MAX(value) AS max_value"""
SERIES_COUNTS = f'SELECT tag,{SERIES_AGGREGATES} FROM points WHERE run_id=? GROUP BY tag ORDER BY tag'
SERIES_INDEX = """SELECT tag,SUM(count) AS count,MAX(last_step) AS last_step,
    MAX(last_wall_time) AS last_wall_time,SUM(nonfinite_count) AS nonfinite_count,
    MIN(min_value) AS min_value,MAX(max_value) AS max_value FROM series_stats WHERE run_id=? GROUP BY tag ORDER BY tag"""


def catalog(db, con, run_id):
    run = con.execute(
        'SELECT settings,data_version,series_epoch FROM runs WHERE id=?', (run_id,)
    ).fetchone()
    if not run:
        return None, {}
    with db._cache_lock:
        version, cached, previous = db._tag_cache.get(run_id, (None, None, {}))
        if version == run['data_version']:
            db._tag_cache.move_to_end(run_id)
            return cached, previous
    ready = con.execute('SELECT 1 FROM series_ready WHERE run_id=?', (run_id,)).fetchone()
    rows = con.execute(SERIES_INDEX if ready else SERIES_COUNTS, (run_id,))
    result = [dict(r) for r in rows]
    descriptions = {
        row['tag']: dict(row)
        for row in con.execute(
            'SELECT tag,canonical_key,category,label,source FROM metric_descriptors WHERE run_id=?',
            (run_id,),
        )
    }
    settings = json.loads(run['settings'])
    rules = tuple(settings.get('metric_rules', [])) + tuple(db.metric_rules)
    for row in result:
        low, high = row.pop('min_value'), row.pop('max_value')
        row['constant'] = row['count'] > 1 and row['nonfinite_count'] == 0 and low == high
        tag = row['tag']
        # Pre-index caches can lack a descriptor. Never upgrade a reader to a writer.
        row.update(descriptions.get(tag) or normalize(tag, rules, db.registry.metric_rules))
    curriculum = settings.get('curriculum')
    means = {}
    if curriculum:
        for row in result:
            if match := curriculum_tag(row['tag'], curriculum['tag_pattern']):
                row['curriculum'] = match
        if db.registry.curriculum_resolver is not None:
            derived = db.registry.curriculum_resolver(result) or {}
            for tag, (terrain, levels) in derived.items():
                # Reuse the aligned series when a change only concerns other metrics.
                stamp = (run['series_epoch'], tuple((r['tag'], r['count']) for r in levels))
                old, points = previous.get(tag, (None, None))
                if stamp != old:
                    points = _mean_levels(db, con, run_id, levels)
                if not points:
                    continue
                means[tag] = (stamp, points)
                valid = [p[1] for p in points if p[1] is not None]
                result.append(
                    dict(
                        tag=tag,
                        count=len(points),
                        last_step=points[-1][0],
                        last_wall_time=max(p[2] for p in points),
                        nonfinite_count=len(points) - len(valid),
                        constant=len(points) == len(valid) > 1 and min(valid) == max(valid),
                        curriculum=dict(terrain=terrain, level=None),
                        derived='level_counts',
                        **normalize(tag, rules, db.registry.metric_rules),
                    )
                )
        for row in result:
            match = row.get('curriculum')
            if match and 'label_zh' not in match:
                if label := db.registry.terrain_labels_zh.get(match['terrain']):
                    match['label_zh'] = label
    with db._cache_lock:
        db._tag_cache[run_id] = (run['data_version'], result, means)
        db._tag_cache.move_to_end(run_id)
        while (
            len(db._tag_cache) > 128
            or sum(len(p) for _, _, m in db._tag_cache.values() for _, p in m.values()) > 200000
        ):
            db._tag_cache.popitem(last=False)
    return result, means


def _mean_levels(db, con, run_id, levels):
    # Align before time filtering or downsampling. Per-level event timestamps can differ.
    snapshots = {}
    for row in levels:
        level = row['curriculum']['level']
        for step, count, wall in db.read_points(con, run_id, row['tag'], 'step')[0]:
            values, times = snapshots.setdefault(step, ([], []))
            times.append(wall)
            if count is not None and count >= 0:
                values.append((level, count))
    points = []
    for step, (values, times) in sorted(snapshots.items()):
        total = sum(n for _, n in values)
        mean = sum(i * n for i, n in values) / total if total and len(values) == len(levels) else None
        points.append([step, mean, max(times)])
    return points


def derived_points(db, con, run_id, tag, axis):
    if db.registry.curriculum_resolver is None:
        return None, None
    entry = catalog(db, con, run_id)[1].get(tag)
    if entry is None:
        return None, None
    (epoch, inputs), points = entry
    # Counts only grow within an epoch. A resumed step also increments its source count.
    revision = f'm:{epoch}:{sum(count for _, count in inputs)}'
    return (points if axis == 'step' else sorted(points, key=lambda p: p[2])), revision


def sample_batch(db, run_id, tags, axis, limit, versions=(), **options):
    with db.connect() as con:
        con.execute('BEGIN')
        run = con.execute('SELECT id,data_version,series_epoch FROM runs WHERE id=?', (run_id,)).fetchone()
        if run is None:
            return None
        stats = {
            row['tag']: row
            for row in con.execute(
                f"""
            SELECT tag,SUM(count) AS count,MAX(last_step) AS last_step,MAX(last_wall_time) AS last_wall_time
            FROM series_stats WHERE run_id=? AND tag IN ({placeholders(tags)}) GROUP BY tag""",
                (run_id, *tags),
            )
        }
        return [
            _sample(
                db,
                con,
                run,
                stats.get(tag),
                tag,
                axis,
                limit,
                version=versions[i] if i < len(versions) else None,
                **options,
            )
            for i, tag in enumerate(tags)
        ]


def _sample(
    db,
    con,
    run,
    stat,
    tag,
    axis,
    limit,
    *,
    version,
    start=None,
    end=None,
    after=None,
    tail=False,
    window=None,
    retention=None,
):
    run_id = run['id']
    revision = f'{run["series_epoch"]}:{stat["count"]}' if stat and not tail else f'r:{run["data_version"]}'
    derived = None
    if not stat:
        derived, mean_version = derived_points(db, con, run_id, tag, axis)
        revision = mean_version or revision
    if retention is not None:
        revision += f'|{retention}|{limit}|{axis}|{start}|{end}|{window}'
    if version == revision:
        return dict(tag=tag, x=axis, version=revision, unchanged=True, points=[])
    coord = 0 if axis == 'step' else 2
    if window is not None:
        if derived:
            newest = derived[-1][coord]
        elif stat:
            newest = stat['last_step' if axis == 'step' else 'last_wall_time']
        else:
            newest = con.execute(
                'SELECT MAX('
                + ('step' if axis == 'step' else 'wall_time')
                + ') FROM points WHERE run_id=? AND tag=?',
                (run_id, tag),
            ).fetchone()[0]
        if newest is not None:
            start = newest - window
    key = (run_id, revision, tag, axis, limit, start, end, tail)
    if (
        retention is None
        and stat
        and version
        and after is not None
        and start is None
        and end is None
        and axis == 'step'
        and not tail
    ):
        old_epoch, _, old_count = version.partition(':')
        if (
            old_epoch == str(run['series_epoch'])
            and old_count.isdecimal()
            and int(old_count) < stat['count'] <= limit
        ):
            points, n = db.read_points(con, run_id, tag, axis, after=after)
            # A strict forward range must account for every newly inserted raw row.
            if n == stat['count'] - int(old_count):
                return dict(
                    tag=tag,
                    x=axis,
                    version=revision,
                    append=True,
                    total=len(points),
                    nonfinite_count=sum(p[1] is None for p in points),
                    points=points,
                )
    with db._cache_lock:
        if key in db._scalar_cache:
            db._scalar_cache.move_to_end(key)
            return db._scalar_cache[key]
    # shortcut: cold whole-history requests scan one series; persist rollups when first-read latency warrants it.
    if derived is not None:
        points = [
            p for p in derived if (start is None or p[coord] >= start) and (end is None or p[coord] <= end)
        ]
        if tail:
            points = points[-limit:]
    else:
        points, _ = db.read_points(con, run_id, tag, axis, start, end, tail=limit if tail else None)
    result = dict(
        tag=tag,
        x=axis,
        total=len(points),
        nonfinite_count=sum(p[1] is None for p in points),
        points=downsample(points, limit, 0 if axis == 'step' else 2),
        version=revision,
    )
    if retention is not None:
        from .analytics import analysis

        result.update(analysis(points, result['points'], coord, retention))
    with db._cache_lock:
        if key not in db._scalar_cache:
            db._scalar_cache[key] = result
            db._cached_points += len(result['points'])
        db._scalar_cache.move_to_end(key)
        while db._cached_points > 200000 or len(db._scalar_cache) > 64:
            _, old = db._scalar_cache.popitem(last=False)
            db._cached_points -= len(old['points'])
    return result
