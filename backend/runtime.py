"""One local monitor. Config reload swaps host workers only after writes finish."""

import asyncio
import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from yaml import YAMLError

from .collector import Collector
from .config import Config, Server, load_config
from .db import Database

log = logging.getLogger(__name__)


async def _stop(tasks):
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


class Monitor:
    def __init__(self, config: Config, collect: bool, config_file):
        self.config = config
        self.collect = collect
        self.path = Path(config_file).expanduser().resolve() if config_file else None
        self.db = Database(config.cache_dir / 'monitor.sqlite3')
        self.db.register(config)
        self.workers: dict[str, tuple[Server, Collector, asyncio.Task]] = {}
        self.subscribers: set[asyncio.Queue] = set()
        self.stopping = False
        self._overview_lock = asyncio.Lock()
        self._overview = None

    async def overview(self):
        if not self.collect:
            return await asyncio.to_thread(self.db.overview, self.config)
        async with self._overview_lock:
            if self._overview is None or time.monotonic() - self._overview[0] >= 2:
                value = await asyncio.to_thread(self.db.overview, self.config)
                self._overview = (time.monotonic(), value)
            return self._overview[1]

    def close_streams(self):
        self.stopping = True
        for queue in self.subscribers:
            if queue.empty():
                queue.put_nowait(None)

    async def publish(self, data):
        if 'online' in data or any(data.get(key) for key in ('configuration_reloaded', 'note_updated', 'removed')):
            async with self._overview_lock:
                self._overview = None
        for queue in tuple(self.subscribers):
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(data)

    async def _reconcile(self, candidate):
        wanted = {s.name: s for s in candidate.servers}
        # A parser belongs to the plugin registry that created it.
        plugins_changed = candidate.plugins != self.config.plugins
        stopped = [
            name
            for name, (server, _, _) in self.workers.items()
            if plugins_changed or wanted.get(name) != server
        ]
        await _stop([self.workers.pop(name)[2] for name in stopped])
        if candidate is not self.config:
            self.db.register(candidate)
            self.config = candidate
        for _, collector, _ in self.workers.values():
            collector.config = candidate
        for server in candidate.servers:
            if self.collect and server.name not in self.workers:
                collector = Collector(candidate, self.db, self.publish)
                task = asyncio.create_task(collector.run(server), name=server.name)
                self.workers[server.name] = (server, collector, task)
        await self.publish(dict(configuration_reloaded=True))

    async def _watch(self):
        stamp = None
        while True:
            try:
                current = self.path.stat().st_mtime_ns
                if current != stamp:
                    candidate = await asyncio.to_thread(load_config, self.path)
                    if candidate.cache_dir != self.config.cache_dir:
                        raise ValueError('Changing cache_dir requires a backend restart')
                    if candidate != self.config:
                        await self._reconcile(candidate)
                    stamp = current
            except (OSError, ValueError, TypeError, KeyError, YAMLError) as error:
                log.warning('Configuration reload failed; keeping active configuration: %s', error)
            await asyncio.sleep(self.config.poll_interval_sec)

    async def _index_history(self):
        while True:
            for run_id in await asyncio.to_thread(self.db.pending_series):
                try:
                    await asyncio.to_thread(self.db.backfill_series, run_id)
                except Exception as error:
                    log.warning('Metric statistics for %s will retry: %s', run_id, error)
                await asyncio.sleep(0.5)
            await asyncio.sleep(30)

    @asynccontextmanager
    async def lifespan(self, app):
        self.stopping = False
        background = []
        try:
            await self._reconcile(self.config)
            if self.path:
                background.append(asyncio.create_task(self._watch()))
            if self.collect:
                background.append(asyncio.create_task(self._index_history()))
            yield
        finally:
            await _stop(background)
            await _stop([task for _, _, task in self.workers.values()])
            self.workers.clear()
