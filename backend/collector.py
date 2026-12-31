"""Poll one server, prioritize active runs and drain historical logs in bounded chunks."""

import asyncio
import csv
import hashlib
import inspect
import io
import json
import logging
import math
import os
import shlex
import time
from collections import deque
from dataclasses import asdict
from pathlib import Path

from . import remote_config, remote_discovery, sniffer
from .config import Config, run_status
from .db import OFFLINE_AFTER, Database
from .parser import CorruptRecord, EventParser, make_parser
from .plugins import registry_for
from .run_config import prepare_snapshot, snapshot_request
from .transport import (
    cache_file,
    clear_raw_cache,
    command,
    local_append,
    python_args,
    repair_block,
    ssh_args,
    ssh_session,
)

log = logging.getLogger(__name__)


async def finish(awaitable):
    """Cancellation must drain a writer before a replacement can start."""
    task = asyncio.ensure_future(awaitable)
    cancelled = False
    while True:
        try:
            result = await asyncio.shield(task)
            break
        except asyncio.CancelledError:
            if task.cancelled():
                raise
            cancelled = True
        except Exception:
            if cancelled:
                raise asyncio.CancelledError()
            raise
    if cancelled:
        raise asyncio.CancelledError()
    return result


async def blocking(function, *args, **kwargs):
    return await finish(asyncio.to_thread(function, *args, **kwargs))


DISCOVERY_HELPERS = '\n'.join(
    (
        'import sys, math',
        inspect.getsource(sniffer),
        inspect.getsource(remote_discovery),
        inspect.getsource(remote_config.process_info),
    )
)
REMOTE_CONFIG_SOURCE = inspect.getsource(remote_config)


def discovery_script(registry):
    return '\n'.join(
        (
            DISCOVERY_HELPERS,
            registry.state_reader_source or 'def read_execution(root,spec): return None',
            registry.discovery_metadata_source or 'def discovery_metadata(root,spec): return {}',
            'errors={}',
            'sources=resolve_sources(json.load(sys.stdin),errors)',
            'print(json.dumps(discover(sources,read_execution,process_info,discovery_metadata,errors)))',
        )
    )


DISCOVER = discovery_script(registry_for())


# Read-only fallback for containers without rsync; bytes follow the requested file order.
APPEND_READ = r"""
import hashlib, json, os, sys
request=json.load(sys.stdin)
for item in request['files']:
    path=os.path.join(request['root'],item['path'])
    if os.path.commonpath([os.path.realpath(request['root']),os.path.realpath(path)])!=os.path.realpath(request['root']):
        raise ValueError('Source path escapes run directory')
    with open(path,'rb') as source:
        if 'identity' in item:
            stat=os.fstat(source.fileno())
            head=hashlib.sha256(source.read(64)).hexdigest() if stat.st_size>=64 else ''
            if f'{stat.st_dev}:{stat.st_ino}:{head}'!=item['identity']:
                raise OSError('Source replaced during cache repair')
        source.seek(item['offset'])
        remaining=item['size']-item['offset']
        while remaining:
            chunk=source.read(min(1024*1024,remaining))
            if not chunk:
                raise OSError('Source truncated while syncing; retry next poll')
            sys.stdout.buffer.write(chunk)
            remaining-=len(chunk)
"""

APPEND_CHUNK_BYTES = 2 * 1024 * 1024


def append_batches(requests):
    batch, remaining = [], APPEND_CHUNK_BYTES
    for entry in requests:
        offset = entry['offset']
        while offset < entry['size']:
            count = min(entry['size'] - offset, remaining)
            batch.append(dict(entry, offset=offset, size=offset + count))
            offset += count
            remaining -= count
            if remaining == 0:
                yield batch
                batch, remaining = [], APPEND_CHUNK_BYTES
    if batch:
        yield batch


def gpu_rows(text):
    def number(value):
        try:
            return float(value.strip())
        except ValueError:
            return None

    rows = []
    for row in csv.reader(io.StringIO(text)):
        if len(row) not in (6, 7):
            continue
        index, name, util, used, total, temperature = (v.strip() for v in row[:6])
        rows.append(
            dict(
                index=index,
                name=name,
                utilization=number(util),
                memory_used=number(used),
                memory_total=number(total),
                temperature=number(temperature),
            )
        )
    return rows


class Collector:
    def __init__(self, config: Config, db: Database, publish):
        self.config, self.db, self.publish = config, db, publish
        db.register(config)
        self.parser = EventParser(db)
        self.parsers = {}
        self.config_attempts = {}
        self.config_task = None
        self.enrich_task = None
        self.enrich_at = {}
        self.enrich_errors = {}
        self.catalog_at = 0.0
        self.source_errors = {}
        self.live_specs = []
        self.historical = []
        self.retry_parse: set[str] = set()
        self.ssh_append_servers: set[str] = set()

    async def discover(self, server, specs=None):
        payload = json.dumps(
            [asdict(source) for source in server.run_sources] if specs is None else specs
        ).encode()
        script = discovery_script(self.config.registry)
        args = python_args(server, script)
        try:
            out = await command(args, self.config.command_timeout_sec, payload)
        except asyncio.TimeoutError:
            # A slow directory scan is not evidence of a broken SSH connection.
            if server.ssh_host != 'local':
                try:
                    await command([*ssh_args(server), server.ssh_host, 'true'], 12)
                except asyncio.TimeoutError as error:
                    raise ConnectionError('SSH probe timed out') from error
            raise
        try:
            return json.loads(out)
        except ValueError as error:
            raise RuntimeError(
                'SSH discovery output is not JSON; check noninteractive shell startup output'
            ) from error

    async def read_batch(self, server, remote, batch):
        args = python_args(server, APPEND_READ)
        raw = await command(
            args, self.config.command_timeout_sec, json.dumps(dict(root=remote, files=batch)).encode()
        )
        if len(raw) != sum(item['size'] - item['offset'] for item in batch):
            raise OSError('SSH byte count mismatch; current chunk not appended')
        return raw

    async def repair_event(self, server, remote, file, path, error):
        # Never skip a bad record or drop already ingested points to repair a local cache.
        changed = False
        request = dict(
            path=file['path'],
            identity=file['identity'],
            offset=error.offset,
            size=error.offset + error.size,
        )
        for batch in append_batches([request]):
            (item,) = batch
            raw = await self.read_batch(server, remote, batch)
            changed |= await blocking(repair_block, path, item['offset'], raw)
        if not changed:
            raise OSError(f'{error}; source bytes identical, check the original event file')
        self.parser.reopen(path)
        log.warning('Repaired TensorBoard cache %s at byte %d', path.name, error.offset)

    async def sync(self, server, remote, cache, files, source_type='tfevents', *, max_batches=None):
        if not files:
            return
        if server.ssh_host == 'local':
            await blocking(local_append, Path(remote), cache, files, source_type)
            return
        host = server.ssh_host
        # rsync checks the existing prefix before appending; unchanged files are not transferred.
        source = f'{host}:{remote.rstrip("/")}/'
        if server.name not in self.ssh_append_servers:
            try:
                await command(
                    [
                        'rsync',
                        '-rtL',
                        '--append-verify',
                        '--partial',
                        '--protect-args',
                        '--from0',
                        '--files-from=-',
                        '-e',
                        shlex.join(ssh_args(server)),
                        source,
                        str(cache) + '/',
                    ],
                    self.config.command_timeout_sec,
                    b''.join(f['path'].encode() + b'\0' for f in files),
                )
                return
            except (FileNotFoundError, RuntimeError) as error:
                if not isinstance(error, FileNotFoundError) and not any(
                    text in str(error) for text in ('rsync: command not found', 'rsync: not found')
                ):
                    raise
                self.ssh_append_servers.add(server.name)
                log.info('%s has no rsync; using read-only SSH append', server.name)
        requests = []
        for entry in files:
            target = cache_file(cache, entry['path'], source_type)
            offset = target.stat().st_size if target.exists() else 0
            if offset > entry['size']:
                raise OSError('Cache exceeds discovered source size; rediscover before append')
            request = dict(path=entry['path'], offset=offset, size=entry['size'])
            if source_type == 'tfevents' and 'identity' in entry:
                request['identity'] = entry['identity']
            requests.append(request)
        # Commit bounded verified chunks so a slow link can resume after a timeout.
        for index, batch in enumerate(append_batches(requests)):
            if index == max_batches:
                return False
            raw = await self.read_batch(server, remote, batch)
            position = 0
            for item in batch:
                target = cache_file(cache, item['path'], source_type)
                target.parent.mkdir(parents=True, exist_ok=True)
                size = item['size'] - item['offset']
                with target.open('ab') as output:
                    output.write(memoryview(raw)[position : position + size])
                    if source_type == 'tfevents':
                        output.flush()
                        await blocking(os.fsync, output.fileno())
                position += size

    async def _record_runs(self, server, discovered, full, local_now):
        rows = []
        for run in discovered['runs']:
            settings = server.run_sources[run['config_index']]
            run['settings'] = dict(
                metrics_profile=settings.metrics_profile or {},
                curriculum=settings.curriculum,
                metric_rules=list(settings.metric_rules),
                plugin_pages=list(self.config.registry.page_providers),
                summary_keys=list(settings.summary_keys),
                diff_pinned=list(settings.diff_pinned),
            )
            suffix = '' if run['source_type'] == 'tfevents' else '\0' + run['source_type']
            run['id'] = hashlib.sha256((server.name + '\0' + run['path'] + suffix).encode()).hexdigest()[
                :20
            ]
            mtime = max((f['mtime_ns'] / 1e9 for f in run['files']), default=None)
            run['last_event_time'] = local_now + (mtime - discovered['now']) if mtime is not None else None
            rows.append(run)
        unreadable = discovered.get('source_errors', {})
        await blocking(self.db.discover_runs, server.name, rows, mark_missing=full, unreadable=unreadable)
        if full and not unreadable:
            active_paths = {
                str(
                    cache_file(
                        self.config.cache_dir / server.name / run['id'], file['path'], run['source_type']
                    )
                )
                for run in rows
                for file in run['files']
            }
            self.parser.retain(active_paths)
            self.retry_parse.intersection_update(active_paths)
        if self.config_task is None or self.config_task.done():
            self.config_task = asyncio.create_task(self.capture_configs(server, rows))
        return rows

    def _schedule(self, server, rows, full, scheduled, local_now):
        # Advance live runs before processing the historical backlog on this host.
        rows.sort(key=lambda run: run.get('last_event_time') or 0.0, reverse=True)
        if scheduled and full:
            live = [
                row
                for row in rows
                if local_now - (row['last_event_time'] or 0.0) <= self.config.running_threshold_sec
                or run_status(
                    row['last_event_time'],
                    local_now,
                    self.config.running_threshold_sec,
                    execution=row.get('execution'),
                    progress=self.config.registry.progress,
                    status_resolver=self.config.registry.status,
                )
                in ('running', 'queued')
            ]
            live_ids = {row['id'] for row in live}
            candidates = {row['id']: row for row in rows if row['id'] not in live_ids}
            order = list(dict.fromkeys([*(row['id'] for row in self.historical), *candidates]))
            self.historical = [candidates[run_id] for run_id in order if run_id in candidates]
            nested = [row['path'] for row in rows if row['source_type'] == 'tfevents']
            self.live_specs = []
            for row in live:
                original = server.run_sources[row['config_index']]
                spec = dict(
                    asdict(original),
                    path=row['path'],
                    source=row['source_type'],
                    literal_path=True,
                    _config_index=row['config_index'],
                    _name=row['name'],
                    mode=row.get('parser_mode', original.mode),
                )
                if original.source in ('auto', 'unrecognized'):
                    spec.update(sniffer.detected_spec(row['source_type']))
                spec['_exclude'] = [
                    path for path in nested if path.startswith(row['path'].rstrip('/') + '/')
                ]
                self.live_specs.append(spec)
            rows = live
        elif scheduled:
            expected = {(spec['path'], spec['source']) for spec in self.live_specs}
            expected.difference_update((row['path'], row['source_type']) for row in rows)
            if expected:
                self.catalog_at = 0.0

        live_count = len(rows)
        if scheduled and self.historical:
            rows = rows + self.historical[:8]
        return deque((run, i >= live_count, False) for i, run in enumerate(rows))

    def _parser(self, server, run):
        source_type = run['source_type']
        parser = self.parser
        if source_type != 'tfevents':
            key = (server.name, run['config_index'], source_type, run.get('parser_mode'))
            if key not in self.parsers:
                settings = server.run_sources[run['config_index']]
                self.parsers[key] = make_parser(
                    self.db,
                    source_type,
                    settings.patterns,
                    settings.step_pattern,
                    run.get('parser_mode', settings.mode),
                    registry=self.config.registry,
                )
            parser = self.parsers[key]
        return parser

    async def _changes(self, run, root, historical):
        source_type = run['source_type']
        root.mkdir(parents=True, exist_ok=True)
        known = await blocking(self.db.files, run['id'])
        changed, pending = [], []
        for file in run['files']:
            path = cache_file(root, file['path'], source_type)
            old = known.get(file['path'])

            try:
                size = path.stat().st_size
            except FileNotFoundError:
                size = None
            ahead = size is not None and size > file['size']
            if historical and ahead:
                # rsync may have received writes newer than the cached catalog.
                continue
            reset = ahead or (
                old
                and (
                    size is None
                    or old['identity'] != file['identity']
                    or file['size'] < old['size']
                    or (file['size'] == old['size'] and file['mtime_ns'] != old['mtime_ns'])
                )
            )
            if reset:
                path.unlink(missing_ok=True)
            different = (
                reset
                or not old
                or size != file['size']
                or any(old[k] != file[k] for k in ('identity', 'size', 'mtime_ns'))
            )
            if different:
                changed.append(file)
            if different or str(path) in self.retry_parse:
                pending.append((file, path, reset))
        return changed, pending

    async def _parse(self, server, run, parser, pending, scheduled, backlog, errors):
        source_type = run['source_type']
        retry_history = False
        for file, path, reset in pending:
            if backlog and not path.exists():
                continue
            try:
                # Keep the previous curve until the replacement has actually arrived.
                if reset:
                    await blocking(parser.reset, run['id'], file['path'], path)
                if backlog and source_type != 'tfevents':
                    continue
                saved = file
                paused = None
                if source_type == 'tfevents':
                    args = (run['id'], file['path'], path, 50000 if scheduled else None)
                    try:
                        _, paused = await blocking(parser.parse_chunk, *args)
                    except CorruptRecord as error:
                        await self.repair_event(server, run['path'], file, path, error)
                        _, paused = await blocking(parser.parse_chunk, *args)
                    if paused is not None or backlog:
                        saved = dict(file, size=paused if paused is not None else path.stat().st_size)
                else:
                    await blocking(parser.parse, run['id'], file['path'], path)
                await blocking(self.db.save_file, run['id'], saved)
                if paused is not None:
                    backlog = True
                    break
                self.retry_parse.discard(str(path))
            except Exception as error:
                retry_history = True
                self.retry_parse.add(str(path))
                errors.append(f'Parse: {file["path"]}: {type(error).__name__}: {error}')
                log.warning('Parse %s/%s: %s', server.name, run['name'], error)
        return backlog, retry_history

    async def cycle(self, server, *, scheduled=False):
        deadline = time.monotonic() + self.config.poll_interval_sec
        policy = await blocking(self.db.server_ui_state, server.name)
        if policy and policy['removed_at'] and not policy['cache_purged_at']:
            await blocking(clear_raw_cache, self.config.cache_dir / server.name, self.config.cache_dir)
            await blocking(self.db.cache_purged, server.name)
        now = time.monotonic()
        catalog_interval = self.config.poll_interval_sec * 4
        full = not scheduled or now >= self.catalog_at
        discovered = await self.discover(server) if full else await self.discover(server, self.live_specs)
        if full:
            self.source_errors.clear()
        for row in discovered['runs']:
            self.source_errors.pop(row['path'], None)
        self.source_errors.update(discovered.get('source_errors', {}))
        source_error = '; '.join(f'{path}: {reason}' for path, reason in self.source_errors.items())[:1200]
        if scheduled and full:
            self.catalog_at = now + catalog_interval
        # Reachability/GPU telemetry must not wait for historical scalar backfills.
        await blocking(
            self.db.server_result,
            server.name,
            True,
            gpu_rows(discovered.get('gpu_csv', '')),
            error=source_error or None,
            gpu_error=discovered.get('gpu_error'),
            host=discovered.get('host'),
        )
        await self.publish(dict(server=server.name, online=True))
        if policy and policy['removed_at']:
            current = await blocking(self.db.server_ui_state, server.name)
            if current['removed_at']:
                return
        local_now = time.time()
        rows = await self._record_runs(server, discovered, full, local_now)
        work = self._schedule(server, rows, full, scheduled, local_now)
        enrich_work = []
        history_started = None
        # Drain verified prefixes round-robin in the idle time before the next poll.
        while work:
            run, historical, extra = work.popleft()
            if extra and time.monotonic() >= deadline:
                if historical:
                    self.historical.append(run)
                continue
            if historical and not extra:
                if history_started is None:
                    history_started = time.monotonic()
                elif time.monotonic() - history_started >= max(1, self.config.poll_interval_sec / 4):
                    continue
                self.historical.pop(0)
            errors = [run['execution']['error']] if (run.get('execution') or {}).get('error') else []
            root = self.config.cache_dir / server.name / run['id']
            stage = 'Parse'
            try:
                parser = self._parser(server, run)
                stage = 'Cache'
                changed, pending = await self._changes(run, root, historical)
                stage = 'Sync'
                synced = await self.sync(
                    server, run['path'], root, changed, run['source_type'], max_batches=2
                )
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if historical:
                    self.historical.append(run)
                if isinstance(error, ConnectionError):
                    stage = 'SSH'
                errors.append(f'{stage}: {type(error).__name__}: {error}')
                await blocking(self.db.set_run_error, run['id'], '; '.join(errors)[:1200])
                log.warning('%s %s/%s: %s; other runs retained', stage, server.name, run['name'], error)
                continue
            backlog, retry_history = await self._parse(
                server, run, parser, pending, scheduled, synced is False, errors
            )
            if backlog and not retry_history and scheduled:
                work.append((run, historical, True))
            elif historical and (retry_history or backlog):
                self.historical.append(run)
            if scheduled:
                interval = catalog_interval * 5 if historical else catalog_interval
                if not extra and now - self.enrich_at.get(run['id'], -math.inf) >= interval:
                    enrich_work.append((run, root))
                errors.extend(self.enrich_errors.get(run['id'], ()))
            else:
                errors.extend(await self.run_enrichers(server, run, root))
            await blocking(self.db.set_run_error, run['id'], '; '.join(errors)[:1200] or None)
        if enrich_work and (self.enrich_task is None or self.enrich_task.done()):
            self.enrich_task = asyncio.create_task(self.capture_enrichment(server, enrich_work))
        await self.publish(dict(server=server.name, online=True))

    async def run_enrichers(self, server, run, root):
        errors = []
        for enrich in self.config.registry.enrichers:
            try:
                errors.extend(await finish(enrich(self, server, run, root)))
            except Exception as error:
                errors.append(f'Plugin: {type(error).__name__}: {error}')
                log.warning('Plugin %s/%s: %s', server.name, run['name'], error)
        return errors

    async def capture_enrichment(self, server, work):
        for run, root in work:
            self.enrich_errors[run['id']] = await self.run_enrichers(server, run, root)
            self.enrich_at[run['id']] = time.monotonic()
        await self.publish(dict(server=server.name, curriculum_updated=True))

    async def capture_configs(self, server, rows):
        try:
            await self.collect_configs(server, rows)
            await self.publish(dict(server=server.name, configuration_updated=True))
        except asyncio.CancelledError:
            raise
        except Exception as error:
            log.warning(
                'Configuration capture %s: %s; scalar collection retained',
                server.name,
                type(error).__name__,
            )

    async def close(self):
        tasks = [task for task in (self.config_task, self.enrich_task) if task]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.parser.retain(set())

    async def collect_configs(self, server, rows):
        requests = []
        for row in rows:
            settings = server.run_sources[row['config_index']]
            request = snapshot_request(row, settings, self.config.registry.config_patterns)
            previous = self.config_attempts.get(row['id'])
            if previous and previous[1] == request['restart_key'] and time.time() - previous[0] < 300:
                continue
            requests.append(request)
        if not requests:
            return
        due = await blocking(self.db.configs_due, {r['id']: r['restart_key'] for r in requests})
        args = python_args(server, REMOTE_CONFIG_SOURCE)
        for request in requests:
            if request['id'] not in due:
                continue
            restart = request['restart_key']
            self.config_attempts[request['id']] = (time.time(), restart)
            try:
                captured = json.loads(
                    await command(args, self.config.command_timeout_sec, json.dumps([request]).encode())
                )
                for row in captured:
                    if row.get('id') == request['id'] and 'snapshot' in row:
                        snapshot = await blocking(prepare_snapshot, row['snapshot'])
                        await blocking(self.db.save_config, row['id'], snapshot, restart)
            except asyncio.CancelledError:
                raise
            except Exception as error:
                log.warning(
                    'Configuration capture %s/%s: %s; other runs retained',
                    server.name,
                    request['id'],
                    type(error).__name__,
                )

    async def run(self, server):
        async with ssh_session(server) as worker:
            try:
                while True:
                    started = time.monotonic()
                    interval = await self.poll_once(worker)
                    await asyncio.sleep(max(0.1, interval - (time.monotonic() - started)))
            finally:
                await finish(self.close())

    async def poll_once(self, server):
        interval = self.config.poll_interval_sec
        try:
            await self.cycle(server, scheduled=not self.config.demo)
        except Exception as error:
            kind = 'network' if isinstance(error, ConnectionError) else 'collection'
            message = f'{type(error).__name__}: {error}'[:1200]
            online, failures, since = await blocking(self.db.collection_failed, server.name, kind, message)
            if since is not None:
                delay = 900 if time.time() - since >= 900 else interval * 2 ** min(10, failures - OFFLINE_AFTER)
                interval = max(interval, min(900, delay))
            log.warning('Server %s %s failure (retry interval %gs): %s', server.name, kind, interval, message)
            await self.publish(dict(server=server.name, online=online, failures=failures, error_kind=kind))
        return interval
