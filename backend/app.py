"""Application assembly. All HTTP and collector state belongs to this instance."""

from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .api import auth, metrics, research, runs
from .config import Config
from .runtime import Monitor


class MonitorServer(uvicorn.Server):
    async def shutdown(self, sockets=None):
        # Uvicorn drains connections before the lifespan shutdown event.
        self.config.app.state.close_streams()
        await super().shutdown(sockets)


def create_app(config: Config, collect=True, config_file=None, *, frontend_dir: Path | None = None):
    monitor = Monitor(config, collect, config_file)
    app = FastAPI(title='IterLens', lifespan=monitor.lifespan)
    app.state.db, app.state.publish = monitor.db, monitor.publish
    app.state.close_streams = monitor.close_streams
    for routes in (auth, research, runs, metrics):
        routes.install(app, monitor)

    packaged = Path(__file__).resolve().parent / 'web'
    frontend = frontend_dir or (
        packaged if packaged.is_dir() else packaged.parent.parent / 'frontend' / 'dist'
    )
    if frontend.is_dir():

        @app.get('/guide', include_in_schema=False)
        @app.get('/guide/{path:path}', include_in_schema=False)
        async def guide_entry(path: str = ''):
            return FileResponse(frontend / 'index.html')

        app.mount('/', StaticFiles(directory=frontend, html=True), name='frontend')
    return app
