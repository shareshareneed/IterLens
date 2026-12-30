"""Evidence, experimental metadata and local-only research notes."""

import asyncio
import json
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from .. import lab, research
from ..metadata import differences
from ..run_config import compare_configs
from ..runtime import Monitor


def install(app: FastAPI, monitor: Monitor):
    db = monitor.db

    @app.get('/api/compare/metadata')
    async def compare_metadata(run_id: list[str] = Query(default=[])):
        overview = await asyncio.to_thread(db.overview, monitor.config, view='selection', ids=run_id)
        selected = {
            r['id']: {
                **r['metadata'].get('hyperparameters', {}),
                'git_commit': r['metadata'].get('git_commit'),
            }
            for r in overview['runs']
            if r['id'] in run_id
        }
        return {'runs': list(selected), 'differences': differences(selected)}

    @app.get('/api/runs/{run_id}/config')
    async def run_config(run_id: str, version: int | None = Query(None, ge=1, le=2147483647)):
        result = await asyncio.to_thread(db.config_history, run_id, version)
        if result is None:
            raise HTTPException(404, 'Run or config version not found')
        return result

    @app.get('/api/compare/config')
    async def config_compare(run_ids: str = '', run_id: list[str] = Query(default=[])):
        ids = list(dict.fromkeys([*run_id, *filter(None, run_ids.split(','))]))
        if len(ids) > 20:
            raise HTTPException(422, 'At most 20 runs may be compared')
        selected = {}
        pinned = list(monitor.config.ui.get('diff_pinned', []))
        overview = await asyncio.to_thread(db.overview, monitor.config, view='selection', ids=ids)
        for run in overview['runs']:
            if run['id'] not in ids:
                continue
            history = await asyncio.to_thread(db.config_history, run['id'])
            current = history['current']
            selected[run['id']] = current or dict(flat={})
            pinned.extend(run.get('diff_pinned', []))
        return dict(
            runs=list(selected),
            rows=compare_configs(selected, list(dict.fromkeys(pinned))),
            versions={key: value.get('version') for key, value in selected.items()},
        )

    @app.get('/api/models')
    def model_catalog(summary: bool = False):
        return JSONResponse(research.catalog(db, monitor.config, summary=summary))

    async def local_record(request: Request, limit=16384):
        origin = request.headers.get('origin')
        if origin and urlsplit(origin).netloc != request.url.netloc:
            raise HTTPException(403, 'Same-origin notes only')
        body = b''
        async for chunk in request.stream():
            if len(body) + len(chunk) > limit:
                raise HTTPException(413, 'Note too large')
            body += chunk
        try:
            value = json.loads(body)
        except (ValueError, UnicodeError):
            raise HTTPException(422, 'Invalid note JSON')
        if not isinstance(value, dict):
            raise HTTPException(422, 'Note must be an object')
        return value

    @app.put('/api/runs/{run_id}/study')
    async def research_record(run_id: str, request: Request):
        return await asyncio.to_thread(research.save_study, db, run_id, await local_record(request, 65536))

    @app.put('/api/runs/{run_id}/note')
    async def run_note(run_id: str, request: Request):
        value = await local_record(request)
        text, tags = value.get('text', ''), value.get('tags', [])
        if (
            not isinstance(text, str)
            or len(text) > 500
            or '\n' in text
            or '\r' in text
            or not isinstance(tags, list)
            or len(tags) > 10
            or any(not isinstance(tag, str) or len(tag) > 40 or '\n' in tag or '\r' in tag for tag in tags)
        ):
            raise HTTPException(422, 'One line up to 500 characters; at most ten 40-character tags')
        result = await asyncio.to_thread(db.save_note, run_id, text, tags)
        if result is None:
            raise HTTPException(404, 'Run not found')
        await monitor.publish(dict(run_id=run_id, note_updated=True))
        return result

    @app.get('/api/runs/{run_id}/pages/{page}')
    async def extra_page(run_id: str, page: str):
        if await asyncio.to_thread(db.tags, run_id) is None:
            raise HTTPException(404, 'Run not found')
        provider = monitor.config.registry.page_providers.get(page)
        if provider is None:
            raise HTTPException(404, 'Plugin page not enabled')
        return await asyncio.to_thread(provider, db, run_id)

    @app.get('/api/runs/{run_id}/lab')
    def evidence(run_id: str, details: bool = True):
        result = lab.lab(db, run_id, details)
        if result is None:
            raise HTTPException(404, 'Unknown run')
        return result

    @app.get('/api/runs/{run_id}/levels')
    def levels(run_id: str, analysis: bool = False):
        result = lab.courses(db, run_id, analysis)
        if result is None:
            raise HTTPException(404, 'Unknown run')
        return result

    @app.get('/api/digest')
    def digest():
        return lab.digest(db, monitor.config)
