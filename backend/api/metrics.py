"""Raw samples, bounded chart queries, and metric discovery."""

import math
from typing import Literal
from statistics import fmean
from pydantic import BaseModel, Field

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse

from iterlens import MAX_TAG_LENGTH

from ..runtime import Monitor
from ..overview import focus_metrics
from ..series import sample_batch


class Trace(BaseModel):
    id: str = Field(max_length=100)
    tag: str = Field(max_length=MAX_TAG_LENGTH)
    zero: float = Field(default=0, ge=-1e18, le=1e18)
    factor: float = Field(default=1, gt=1e-15, le=1e15)


class Comparison(BaseModel):
    axis: Literal['step', 'time']
    traces: list[Trace] = Field(min_length=2, max_length=32)
    window: int | None = Field(default=None, gt=0, le=1000000)


def comparison(db, query):
    # Compare unthinned records in the intersection, never extrapolate a short run.
    coord = 0 if query.axis == 'step' else 2
    with db.connect() as con:
        con.execute('BEGIN')
        bounds = []
        for t in query.traces:
            tail, _ = db.read_points(con, t.id, t.tag, query.axis, tail=1)
            if not tail:
                return None
            last = tail[-1][coord]
            bounds.append(((last - t.zero) * t.factor, last - query.window if query.window else None))
        end = min(limit for limit, _ in bounds)
        rows = []
        for t, (_, start) in zip(query.traces, bounds):
            upper = math.nextafter(end / t.factor + t.zero, math.inf)
            samples, _ = db.read_points(con, t.id, t.tag, query.axis, start=start, end=upper, tail=1000)
            if not samples:
                return None
            rows.append([((p[coord] - t.zero) * t.factor, p[1]) for p in samples])
    begin = max(line[0][0] for line in rows)
    if begin > end:
        return None

    def summary(line):
        selected = [v for x, v in line if x >= begin]
        values = [v for v in selected if v is not None]
        return dict(
            n=len(values), invalid=len(selected) - len(values), mean=fmean(values) if values else None
        )

    return dict(begin=begin, end=end, rows=[summary(line) for line in rows])


def install(app: FastAPI, monitor: Monitor):
    db = monitor.db

    @app.post('/api/compare/window')
    def window(query: Comparison):
        return comparison(db, query)

    @app.get('/api/runs/{run_id}/focus')
    def focus(run_id: str, tag: list[str] = Query(default=[]), version: int | None = None):
        if not 1 <= len(tag) <= 12 or any(not name or len(name) > MAX_TAG_LENGTH for name in tag):
            raise HTTPException(422, 'Invalid focus metrics')
        with db.connect() as con:
            con.execute('BEGIN')
            if (
                version is not None
                and not con.execute(
                    'SELECT 1 FROM runs WHERE id=? AND data_version=?', (run_id, version)
                ).fetchone()
            ):
                return {}
            return focus_metrics(con, run_id, tag)

    @app.get('/api/runs/{run_id}/tags')
    def tags(run_id: str):
        result = db.tags(run_id)
        if result is None:
            raise HTTPException(404, 'Run not found')
        return JSONResponse(result)

    @app.get('/api/runs/{run_id}/scalars')
    def scalars(
        run_id: str,
        tag: str,
        max_points: int = Query(2000, ge=3, le=100000),
        x: Literal['step', 'time'] = 'step',
        start: float | None = None,
        end: float | None = None,
        retention: float | None = Query(None, ge=0, le=0.98),
        version: str | None = Query(None, max_length=180),
        after: float | None = None,
        tail: bool = False,
        window: float | None = Query(None, gt=0, le=1e12),
    ):
        if (
            any(value is not None and not math.isfinite(value) for value in (start, end, after))
            or (start is not None and end is not None and start > end)
            or (window is not None and (start is not None or end is not None))
        ):
            raise HTTPException(422, 'Invalid scalar range')
        result = db.sampled_scalars(
            run_id,
            tag,
            x,
            max_points,
            start,
            end,
            version,
            after,
            tail,
            window,
            retention,
        )
        if result is None:
            raise HTTPException(404, 'Run not found')
        return JSONResponse(result)

    @app.get('/api/runs/{run_id}/samples.csv')
    def export_samples(
        run_id: str,
        tag: str,
        x: Literal['step', 'time'] = 'step',
        start: float | None = None,
        end: float | None = None,
    ):
        if any(v is not None and not math.isfinite(v) for v in (start, end)):
            raise HTTPException(422, 'Invalid range')
        points = db.scalars(run_id, tag, x, start, end)
        if not points:
            raise HTTPException(404, 'No raw samples in range')

        def chunks():
            yield 'step,value,wall_time\r\n'
            for i in range(0, len(points), 4096):
                yield ''.join(
                    f'{s},{v if v is not None else ""},{t}\r\n' for s, v, t in points[i : i + 4096]
                )

        return StreamingResponse(
            chunks(),
            media_type='text/csv',
            headers={'Content-Disposition': 'attachment; filename="samples.csv"'},
        )

    @app.get('/api/runs/{run_id}/scalar-batch')
    def scalar_batch(
        run_id: str,
        tag: list[str] = Query(default=[]),
        version: list[str] = Query(default=[]),
        x: Literal['step', 'time'] = 'step',
        max_points: int = Query(2000, ge=3, le=100000),
        tail: bool = False,
        window: float | None = Query(None, gt=0, le=1e12),
    ):
        if (
            not tag
            or len(tag) > 24
            or len(tag) * max_points > 200000
            or any(len(key) > 1000 for key in tag)
        ):
            raise HTTPException(422, 'Too many series or points in batch')

        result = sample_batch(
            db,
            run_id,
            tag,
            x,
            max_points,
            [v[:80] for v in version[: len(tag)]],
            tail=tail,
            window=window,
        )
        if result is None:
            raise HTTPException(404, 'Run not found')
        return JSONResponse(result)
