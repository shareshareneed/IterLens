"""Local experiment records and the on-demand checkpoint inventory. No remote I/O."""

import json
import re
import sys
import time

from fastapi import HTTPException

TEXT = {'objective', 'baseline', 'changes', 'expected', 'conclusion', 'next'}
OUTCOMES = {'open', 'met', 'partial', 'missed'}


def _valid_goals(goals):
    def label(value, size=128):
        return (
            isinstance(value, str)
            and 0 < len(value) <= size
            and bool(value.strip())
            and value.isprintable()
        )

    def bound(value):
        return value is None or (type(value) in (float, int) and abs(value) <= sys.float_info.max)

    if not isinstance(goals, list) or len(goals) > 8:
        return False
    names = set()
    for g in goals:
        if (
            not isinstance(g, dict)
            or g.keys() != {'name', 'source', 'protocol', 'panel', 'task', 'baseline', 'minimum', 'metrics'}
            or not label(g['name'], 80)
            or g['name'] != g['name'].strip()
            or g['name'] in names
            or g['source'] not in ('local', 'paired')
            or not label(g['protocol'])
            or not isinstance(g['panel'], str)
            or not re.fullmatch('[a-f0-9]{64}', g['panel'])
            or (g['task'] != '' and (g['source'] != 'paired' or not label(g['task'])))
            or (
                g['baseline'] != ''
                and (
                    not label(g['baseline'], 160) or not re.fullmatch(r'[^@\s]+@[0-9]{1,16}', g['baseline'])
                )
            )
            or type(g['minimum']) is not int
            or not 1 <= g['minimum'] <= 50000
            or not isinstance(g['metrics'], list)
            or not 1 <= len(g['metrics']) <= 12
        ):
            return False
        names.add(g['name'])
        metrics = set()
        for m in g['metrics']:
            if (
                not isinstance(m, dict)
                or m.keys() != {'name', 'lower', 'limit', 'drop'}
                or not label(m['name'])
                or m['name'] in metrics
                or type(m['lower']) is not bool
                or not bound(m['limit'])
                or not bound(m['drop'])
                or (m['drop'] is not None and (m['drop'] < 0 or not g['baseline']))
            ):
                return False
            metrics.add(m['name'])
    return True


def save_study(db, rid, body):
    if not isinstance(body, dict):
        raise HTTPException(422, 'Invalid research record')
    if 'goals' in body:
        if body.keys() != {'revision', 'goals'} or not _valid_goals(body['goals']):
            raise HTTPException(422, 'Invalid selection goals')
    elif body.keys() - (TEXT | {'revision', 'outcome', 'targets', 'keep'}):
        raise HTTPException(422, 'Invalid research record')
    revision = body.get('revision')
    if type(revision) is not int or not 0 <= revision < 2**31:
        raise HTTPException(422, 'Expected a record revision')
    fields = {k: body.get(k, '') for k in TEXT}
    targets = body.get('targets', [])
    keep = body.get('keep', [])
    outcome = body.get('outcome', 'open')
    if (
        any(not isinstance(v, str) or len(v) > 1000 or '\0' in v for v in fields.values())
        or not isinstance(outcome, str)
        or outcome not in OUTCOMES
        or not isinstance(targets, list)
        or len(targets) > 40
        or any(
            not isinstance(t, str) or not t.strip() or len(t) > 100 or not t.isprintable() for t in targets
        )
        or not isinstance(keep, list)
        or len(keep) > 200
        or any(type(i) is not int or not 0 <= i < 10**10 for i in keep)
    ):
        raise HTTPException(422, 'Invalid research fields')
    record = dict(
        **fields,
        outcome=outcome,
        targets=list(dict.fromkeys(t.strip() for t in targets)),
        keep=sorted(set(keep)),
        revision=revision + 1,
        updated=time.time(),
    )
    with db.connect() as con:
        con.execute('BEGIN IMMEDIATE')
        if not con.execute('SELECT 1 FROM runs WHERE id=?', (rid,)).fetchone():
            raise HTTPException(404, 'Run not found')
        previous = con.execute('SELECT record FROM studies WHERE run_id=?', (rid,)).fetchone()
        current = json.loads(previous[0]) if previous else {}
        if revision != current.get('revision', 0):
            raise HTTPException(409, 'Research record changed')
        # A library edit and a notebook edit share a revision but never replace each other's fields.
        if 'goals' in body:
            record = dict(current, revision=revision + 1, updated=record['updated'], goals=body['goals'])
        elif 'goals' in current:
            record['goals'] = current['goals']
        con.execute(
            'INSERT INTO studies VALUES(?,?) ON CONFLICT(run_id) DO UPDATE SET record=excluded.record',
            (rid, json.dumps(record)),
        )
    return record


def catalog(db, config, *, summary=False):
    """Keep only the checkpoint list and the fields needed by the model library."""
    with db.connect() as con:
        runs, remaining, omitted = [], 12_000_000, 0
        source = db.registry.evaluation_source or None
        servers = {s.name for s in config.servers}
        for row in con.execute(
            """
                SELECT r.id,r.name,r.path,r.server,r.present,s.online,s.last_success,n.text AS description,
                       json_extract(r.metadata,'$.checkpoint_steps') AS steps, t.record,
                       b.source IS NOT NULL AS indexed,
                       CASE WHEN NOT :summary THEN length(b.state) END AS size,
                       CASE WHEN NOT :summary AND length(b.state)<=:remaining THEN b.state END AS batch
                FROM runs r LEFT JOIN servers s ON s.name=r.server
                LEFT JOIN run_note n ON n.run_id=r.id
                LEFT JOIN studies t ON t.run_id=r.id
                LEFT JOIN reader_state b ON b.run_id=r.id AND b.source=:source
                WHERE s.removed_at IS NULL ORDER BY r.last_event_time DESC,r.id""",
            dict(remaining=remaining, source=source, summary=summary),
        ):
            if row['server'] not in servers:
                continue
            item = dict(row)
            if db.registry.target_hints:
                item['suggested_targets'] = db.registry.target_hints(item['path'])
            item['steps'] = json.loads(item['steps']) if item['steps'] else []
            record = item.pop('record')
            item['study'] = json.loads(record) if record else {}
            size, batch = item.pop('size'), item.pop('batch')
            indexed = item.pop('indexed')
            if summary:
                item['indexed'] = bool(indexed)
            elif size and size > remaining:
                omitted += 1
            elif batch:
                remaining -= size
                item['screens'] = json.loads(batch)
            runs.append(item)
        return dict(runs=runs, omitted=omitted)
