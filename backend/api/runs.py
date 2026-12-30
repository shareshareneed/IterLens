"""Server status, run discovery, views and update notifications."""

import asyncio
import json
import time
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse

from iterlens import MAX_TAG_LENGTH

from ..runtime import Monitor


def _run_response(data):
    # Native JSON from SQLite is already normalized. Preserve FastAPI's recursive
    # exclusion of SQLAlchemy keys and its encoder for non-JSON plugin types.
    try:
        response = JSONResponse(data)
    except TypeError:
        return data
    return data if b'"_sa' in response.body else response


class PrimaryMetric(BaseModel):
    tag: str = Field(max_length=MAX_TAG_LENGTH)
    direction: Literal['min', 'max', 'observe'] = 'observe'


def install(app: FastAPI, monitor: Monitor):
    db = monitor.db

    @app.get('/api/ui-config')
    async def ui_config():
        from ..config_help import HELP

        config = monitor.config
        keys = ('default_theme', 'language', 'privacy_default', 'duplicate_suffixes', 'diff_pinned')
        result = {key: value for key, value in config.ui.items() if key in keys}
        for key in ('workspaces', 'objectives', 'experiment_prefixes'):
            if value := getattr(config.registry, key):
                result[key] = value
        result['config_help'] = {**HELP, **config.registry.config_help}
        return result

    @app.get('/api/resources')
    def resources(server: str, hours: int = Query(24, ge=1, le=168)):
        if server not in {s.name for s in monitor.config.servers}:
            raise HTTPException(404, 'Unknown host')
        with db.connect() as con:
            rows = con.execute(
                'SELECT minute,payload FROM host_samples WHERE server=? AND minute>=? ORDER BY minute',
                (server, int(time.time() // 60) - hours * 60),
            )
            return [dict(json.loads(payload), time=minute * 60) for minute, payload in rows]

    @app.get('/api/health')
    async def health():
        return {'ok': True}

    @app.get('/api/overview')
    async def overview():
        return await asyncio.to_thread(_run_response, await monitor.overview())

    @app.get('/api/dashboard')
    def dashboard(days: int | None = Query(None, ge=1, le=3650)):
        return _run_response(db.overview(monitor.config, view='dashboard', days=days))

    @app.get('/api/run-list')
    def run_list(
        scope: Literal['all', 'completed', 'stopped'] = 'all',
        q: str = Query('', max_length=500),
        include: str | None = Query(None, max_length=65536),
        masked: bool = False,
        status: str = 'all',
        server: str = 'all',
        days: int | None = Query(None, ge=1, le=3650),
        sort: Literal['recent', 'name', 'saved'] = 'recent',
        offset: int = Query(0, ge=0),
        limit: int = Query(30, ge=1, le=100),
    ):
        data = db.overview(
            monitor.config,
            view='list',
            scope=scope,
            search=q,
            masked=masked,
            include=include.split(',') if include is not None else None,
            status=status,
            server=server,
            days=days,
            sort=sort,
            offset=offset,
            limit=limit,
        )
        return _run_response({key: data[key] for key in ('runs', 'total', 'filtered', 'offset', 'limit')})

    @app.put('/api/runs/{rid}/primary')
    def primary(rid: str, body: PrimaryMetric, request: Request):
        origin = request.headers.get('origin')
        if origin and urlsplit(origin).netloc != request.url.netloc:
            raise HTTPException(403, 'Local UI origin required')
        with db.connect() as con:
            if not body.tag:
                con.execute('DELETE FROM primary_metrics WHERE run_id=?', (rid,))
            else:
                if not con.execute(
                    'SELECT 1 FROM latest WHERE run_id=? AND tag=?', (rid, body.tag)
                ).fetchone():
                    raise HTTPException(422, 'Unknown metric')
                con.execute(
                    'INSERT OR REPLACE INTO primary_metrics VALUES(?,?,?)', (rid, body.tag, body.direction)
                )
        return body

    @app.get('/api/servers')
    async def servers():
        return (await monitor.overview())['servers']

    @app.delete('/api/servers/{name}')
    async def remove_server(name: str, request: Request):
        origin = request.headers.get('origin')
        if origin and urlsplit(origin).hostname != request.url.hostname:
            raise HTTPException(403, 'Local UI origin required')
        if name not in {s.name for s in monitor.config.servers} or not await asyncio.to_thread(
            db.remove_server, name
        ):
            raise HTTPException(404, 'Server not found')
        await monitor.publish(dict(server=name, removed=True))
        return dict(
            hidden=True,
            cache_cleanup='next collector cycle',
            historical_scalars_retained=True,
            remote_modified=False,
        )

    @app.get('/api/runs')
    async def runs():
        return await asyncio.to_thread(_run_response, (await monitor.overview())['runs'])

    @app.get('/api/run-selection')
    def run_selection(id: list[str] = Query(default=[]), related: bool = False):
        if len(id) > 100:
            raise HTTPException(422, 'At most 100 run IDs')
        data = db.overview(monitor.config, view='selection', ids=id, related=related)
        return _run_response(data['runs'])

    @app.get('/api/stream')
    async def stream(request: Request):
        async def events():
            queue = asyncio.Queue(maxsize=1)
            monitor.subscribers.add(queue)
            try:
                yield 'event: ready\ndata: {}\n\n'
                while not monitor.stopping and not await request.is_disconnected():
                    try:
                        data = await asyncio.wait_for(queue.get(), 15)
                        if monitor.stopping:
                            return
                        yield 'event: update\ndata: ' + json.dumps(data) + '\n\n'
                    except asyncio.TimeoutError:
                        yield ': heartbeat\n\n'
            finally:
                monitor.subscribers.discard(queue)

        return StreamingResponse(
            events(),
            media_type='text/event-stream',
            headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
        )
