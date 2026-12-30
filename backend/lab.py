"""Read-only summaries of local evidence. No remote jobs or file discovery outside plugins."""

import csv
import json
import re
import time
from pathlib import PurePosixPath

from .analytics import seconds_per_step
from .metrics import PRIMARY_TAG_SQL
from .schema import placeholders


def lookup(db, row, details=True):
    if db.registry.evidence:
        try:
            return db.registry.evidence(row, details=details)
        except (
            ValueError,
            KeyError,
            OSError,
            TypeError,
            AttributeError,
            OverflowError,
            csv.Error,
            RecursionError,
        ):
            return {'warning': 'Invalid or incomplete experiment evidence'}
    return {}


def checkpoint_dir(link):
    path = PurePosixPath(link.get('checkpoint') or '')
    if not path.is_absolute() or '..' in path.parts or path.suffix != '.pt':
        return None
    return str(path.parent.parent if path.parent.name == 'checkpoints' else path.parent)


def handovers(db, stubs):
    # A proven handover survives a later pause. Never dismiss an older-checkpoint branch as a transfer.
    if not db.registry.evidence:
        return {}
    by_path = {}
    for row, state, _, _ in stubs:
        by_path.setdefault((row['server'], row['path']), []).append((row, state))
    found = {}
    cutoff = time.time() - 86400
    for child, state, _, stamp in stubs:
        recent_stop = state in ('paused', 'completed') and stamp and stamp >= cutoff
        if state != 'running' and not recent_stop:
            continue
        seen = {child['id']}
        for _ in range(1 if recent_stop else 12):
            link = lookup(db, child, False).get('resume') or {}
            step = link.get('completed_updates')
            matches = by_path.get((child['server'], checkpoint_dir(link)), [])
            if (
                len(matches) != 1
                or type(step) is not int
                or step <= 0
                or not re.fullmatch('[a-fA-F0-9]{64}', link.get('sha256') or '')
            ):
                break
            parent, status = matches[0]
            if parent['id'] in seen or status not in ('paused', 'stalled'):
                break
            before = json.loads(parent['execution_state'] or '{}')
            after = json.loads(child['execution_state'] or '{}')
            if status == 'stalled' and before.get('process_alive') is not False:
                break
            if recent_stop and (parent['id'] in found or after.get('reason')):
                break
            if (status == 'stalled' or recent_stop) and not (
                isinstance(before.get('time'), (float, int))
                and isinstance(after.get('time'), (float, int))
                and after['time'] > before['time']
            ):
                break
            if (
                before.get('ppo_updates') != step
                or before.get('reason')
                or not isinstance(after.get('ppo_updates'), int)
                or after['ppo_updates'] <= step
            ):
                break
            found[parent['id']] = dict(
                id=child['id'], step=step, name=child['name'], path=child['path'], server=child['server']
            )
            seen.add(parent['id'])
            child = parent
    return found


def lab(db, run_id, details=True):
    with db.connect() as con:
        row = con.execute('SELECT id,path,server,name FROM runs WHERE id=?', (run_id,)).fetchone()
        if not row:
            return None
        result = lookup(db, row, details)
        if not details:
            return result
        study = con.execute('SELECT record FROM studies WHERE run_id=?', (run_id,)).fetchone()
        if study:
            result['study'] = json.loads(study[0])
        if db.registry.target_hints:
            result['suggested_targets'] = db.registry.target_hints(row['path'])
        if db.registry.evaluation_source:
            batch = db.load_reader(run_id, db.registry.evaluation_source)
            if batch:
                result['screens'] = batch
        chain = []
        seen = {run_id}
        link = result.get('resume') or {}
        while link.get('checkpoint') and len(chain) < 12:
            path = checkpoint_dir(link)
            candidates = list(con.execute('SELECT id,path,server,name FROM runs WHERE path=?', (path,)))
            matches = [r for r in candidates if r['server'] == row['server']] or candidates
            if len(matches) != 1 or matches[0]['id'] in seen:
                break
            row = matches[0]
            seen.add(row['id'])
            chain.append(dict(row, step=link.get('completed_updates')))
            parent = lookup(db, row, False)
            if len(chain) == 1 and parent.get('parameters') and result.get('parameters'):
                before, after = parent['parameters'], result['parameters']
                result['differences'] = {
                    key: [before[key], after[key]]
                    for key in sorted(before.keys() & after.keys())
                    if before[key] != after[key]
                }
            link = parent.get('resume') or {}
        result['parents'] = chain
        result['branches'] = []
        result['unresolved'] = bool(link.get('checkpoint'))
        if db.registry.evidence:
            rows = con.execute(
                'SELECT id,path,server,name FROM runs WHERE source_type=?', ('tfevents',)
            ).fetchall()
            targets = {(r['server'], r['path']): r['id'] for r in rows if r['id'] in seen}
            # Do not infer a sibling from its name or time. Only an explicit resume path links it.
            for child in rows:
                if child['id'] in seen:
                    continue
                info = lookup(db, child, False).get('resume') or {}
                source = targets.get((child['server'], checkpoint_dir(info)))
                if source:
                    result['branches'].append(
                        dict(child, parent=source, step=info.get('completed_updates'))
                    )

        changes = []
        previous = {}
        for r in con.execute(
            'SELECT version,created_at,payload FROM run_config WHERE run_id=? ORDER BY version', (run_id,)
        ):
            flat = json.loads(r['payload']).get('flat') or {}
            fields = sorted(
                k
                for k in previous.keys() | flat.keys()
                if k not in previous or k not in flat or previous[k] != flat[k]
            )
            changes.append(
                dict(version=r['version'], time=r['created_at'], fields=fields[:24] if previous else [])
            )
            previous = flat
        result['changes'] = changes
        tags = con.execute(
            f"""SELECT {PRIMARY_TAG_SQL} FROM runs r
                LEFT JOIN primary_metrics p ON p.run_id=r.id WHERE r.id=?""",
            (run_id,),
        ).fetchone()
        if not tags or not tags[0]:
            tags = con.execute(
                """SELECT tag FROM latest WHERE run_id=? AND (tag IN
                ('Train/mean_reward','Mean reward','Mean total reward','Distillation/loss')
                OR (SELECT count(*) FROM (SELECT 1 FROM latest WHERE run_id=? LIMIT 2))=1)
                ORDER BY step DESC LIMIT 1""",
                (run_id, run_id),
            ).fetchone()
        if tags:
            # The existing index covers timestamps. Avoid fetching a separate scalar page per update.
            points = list(
                reversed(
                    con.execute(
                        'SELECT step,NULL,MAX(wall_time) FROM points WHERE run_id=? AND tag=? GROUP BY step ORDER BY step DESC LIMIT 50000',
                        (run_id, tags[0]),
                    ).fetchall()
                )
            )
            gaps = [
                dict(step=b[0], time=b[2], seconds=b[2] - a[2])
                for a, b in zip(points, points[1:])
                if b[2] - a[2] >= 600
            ]
            result['gaps'] = gaps[-50:]
            tail = points[-101:]
            seconds = seconds_per_step(tail)
            if seconds and (not gaps or gaps[-1]['step'] <= tail[0][0]):
                result['pace'] = dict(tag=tags[0], step=tail[-1][0], seconds=seconds)
            for change in changes:
                nearby = min(points, key=lambda x: abs(x[2] - change['time']), default=None)
                if nearby and abs(nearby[2] - change['time']) <= 120:
                    change['step'] = nearby[0]
        return result


def narrow_span(con, run_id, tag, step, counts):
    n = sum(counts.values())
    if not n or not tag:
        return None
    low = high = sum(level * count for level, count in counts.items()) / n
    start = None
    adjacent = False
    # Iterate newest first so a fluctuating course usually reads only two points.
    for t, v in con.execute(
        'SELECT step,value FROM points WHERE run_id=? AND tag=? AND step BETWEEN ? AND ? '
        'ORDER BY step DESC,wall_time DESC,rowid DESC',
        (run_id, tag, step - 2000, step),
    ):
        if start == t:
            continue
        if v is None or (start is None and (t != step or abs(v - low) > 0.0001)):
            break
        if start is not None and start - t > 50:
            break
        adjacent = start is not None
        low, high = min(low, v), max(high, v)
        if high - low >= 0.05:
            break
        start = t
    return step - start if adjacent else None


def courses(db, run_id, analysis=False):
    tags = db.tags(run_id)
    if tags is None:
        return None
    grouped = {}
    means = {}
    with db.connect() as con:
        con.execute('BEGIN')
        for item in tags:
            course = item.get('curriculum')
            if not course or item.get('curriculum_superseded'):
                continue
            if course.get('level') is None:
                means[course['terrain']] = item['tag']
                continue
            latest = con.execute(
                'SELECT step,value FROM latest WHERE run_id=? AND tag=?', (run_id, item['tag'])
            ).fetchone()
            if latest is not None:
                grouped.setdefault(course['terrain'], {})[int(course['level'])] = (item['tag'], latest)
        result = {}
        for name, levels in grouped.items():
            stamp = min(latest[0] for _, latest in levels.values())

            def read(step):
                values = {}
                for level, (tag, latest) in levels.items():
                    point = (
                        latest
                        if latest[0] == step
                        else con.execute(
                            'SELECT step,value FROM points WHERE run_id=? AND tag=? AND step=? ORDER BY wall_time DESC,rowid DESC LIMIT 1',
                            (run_id, tag, step),
                        ).fetchone()
                    )
                    if point is not None and point[1] is not None and point[1] >= 0:
                        values[level] = point[1]
                return values

            counts = read(stamp)
            prior = read(stamp - 500)
            result[name] = dict(step=stamp, counts=counts, prior=prior, levels=sorted(levels))
            if analysis:
                result[name]['earlier'] = read(stamp - 1000)
                if len(counts) == len(levels):
                    result[name]['narrow'] = narrow_span(con, run_id, means.get(name), stamp, counts)
        if not analysis:
            return result
        inspect = db.registry.course_analysis
        skills = inspect(db, con, run_id, result) if inspect else []
        return dict(levels=result, skills=skills)


def followups(db, stubs, now):
    if not db.registry.evidence:
        return []
    alerts = []
    for row, state, _, stamp in stubs:
        if state != 'completed' or not stamp or not 1800 < now - stamp <= 86400:
            continue
        plan = lookup(db, row, False).get('parameters', {})
        if plan.get('student_authorized') is not True or plan.get('teacher_only') is True:
            continue
        group = PurePosixPath(row['path']).parent
        if not any(
            PurePosixPath(r['path']).parent == group
            and PurePosixPath(r['path']).name.startswith('student')
            and (r['last_event_time'] or 0) >= stamp
            for r, _, _, _ in stubs
        ):
            alerts.append(
                dict(
                    id=row['id'],
                    name=row['name'],
                    path=row['path'],
                    server=row['server'],
                    status='handoff',
                    time=stamp,
                )
            )
    return alerts


def digest(db, config):
    now = time.time()
    rows = []
    data = db.overview(config, view='dashboard', days=1)
    with db.connect() as con:
        for r in db.overview(config, view='list', days=1, limit=data['total'])['runs']:
            summary = r.get('summary', {})
            main = (
                r.get('primary') or summary.get('distillation_loss') or summary.get('mean_reward') or {}
            ).get('tag')
            if not main:
                continue
            points = con.execute(
                'SELECT step,rowid,wall_time FROM points WHERE run_id=? AND tag=? AND wall_time BETWEEN ? AND ? ORDER BY wall_time,step,rowid',
                (r['id'], main, now - 86400, now),
            ).fetchall()
            if not points:
                continue
            steps = [p[0] for p in points]
            reset = any(a > b for a, b in zip(steps, steps[1:]))
            rows.append(
                dict(
                    id=r['id'],
                    name=r['name'],
                    path=r['path'],
                    status=r['status'],
                    start=steps[0],
                    end=steps[-1],
                    reset=reset,
                    first=points[0][2],
                    latest=points[-1][2],
                )
            )
            # Only the last two windows need the values on disk.
            for field, window in [('avg', points[-500:]), ('prior', points[-1000:-500])]:
                if len(window) != 500:
                    continue
                ids = [point[1] for point in window]
                mean = con.execute(
                    'SELECT CASE WHEN count(value)=500 THEN avg(value) END FROM points WHERE rowid IN ('
                    + placeholders(ids)
                    + ') AND run_id=? AND tag=?',
                    (*ids, r['id'], main),
                ).fetchone()
                rows[-1][field] = mean[0]
            evidence = lookup(db, r)
            rows[-1]['tests'] = sorted(
                {
                    e['model']
                    for e in evidence.get('episodes', [])
                    if e['split'] == 'test' and e.get('recorded', 0) >= now - 86400
                }
            )
    return dict(
        time=now, rows=rows, completed=data['completed_24h'], stopped=data['recent_counts']['stopped']
    )
