import asyncio
import os
import time
from dataclasses import replace
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from backend import collector, remote_discovery, sniffer
from backend.config import Config, RunSource, Server
from backend.db import Database
from backend.transport import command, python_args, ssh_args, ssh_session


@pytest.fixture
def worker(tmp_path):
    server = Server('worker', 'local', (), sources=(RunSource(str(tmp_path / 'runs/*'), 'jsonl'),))
    return collector.Collector(Config((server,), tmp_path / 'cache'), Database(tmp_path / 'db'), AsyncMock())


def test_outage_restart_backoff_and_recovery(worker):
    server, = worker.config.servers

    def state():
        return worker.db.overview(worker.config, view='dashboard')['servers'][0]

    async def scenario():
        worker.db.server_result('worker', True, [dict(index='0', utilization=25)], host={'disk_gib': 8})
        before = state()
        worker.discover = AsyncMock(side_effect=ConnectionError('unreachable'))
        for n, delay in enumerate([15, 15, 15, 30, 60, 120, 240, 480, 900], 1):
            assert await worker.poll_once(server) == delay
            if n == 1:
                worker.db = Database(worker.db.path)
                worker.db.register(worker.config)
            saved = state()
            assert saved['failures'] == n and saved['error_kind'] == 'network'
            assert saved['online'] is worker.publish.call_args.args[0]['online'] is (n < 3)
            assert saved['connection_state'] == ('reconnecting' if n < 3 else 'offline')
            assert all(saved[k] == before[k] for k in ('last_success', 'gpus', 'host'))
        with worker.db.connect() as con:
            con.execute('UPDATE servers SET failures=0,offline_since=?', (time.time() - 86400,))
        assert await worker.poll_once(server) == 900 and state()['hidden']
        worker.discover = AsyncMock(return_value=dict(now=time.time(), runs=[]))
        assert await worker.poll_once(server) == 15
        assert state()['connection_state'] == 'online' and not state()['hidden'] and not state()['failures']
        await worker.close()

    asyncio.run(scenario())


def test_slow_scan_and_invalid_reply_are_not_disconnects(worker):
    server = replace(worker.config.servers[0], ssh_host='remote')
    worker.db.server_result('worker', True)
    timeout = asyncio.TimeoutError
    with patch.object(collector, 'command', side_effect=[timeout, timeout, timeout, b'', b'bad JSON']) as call:
        asyncio.run(worker.poll_once(server))
        assert worker.db.overview(worker.config)['servers'][0]['failures'] == 1
        for _ in range(2):
            asyncio.run(worker.poll_once(server))
            saved = worker.db.overview(worker.config)['servers'][0]
            assert saved['online'] and not saved['failures'] and saved['error_kind'] == 'collection'
        assert call.call_args_list[1].args[0][-1] == 'true'


@pytest.mark.parametrize('module,method', [(sniffer, 'sniff'), (remote_discovery, '_run')])
def test_unreadable_source_preserves_only_its_own_history(worker, tmp_path, monkeypatch, module, method):
    server, = worker.config.servers
    root = tmp_path / 'runs'
    worker.db.discover_runs('worker', [
        dict(id=n, path=str(root / n), name=n, last_event_time=1) for n in ('bad', 'deleted')
    ])
    (root / 'bad').mkdir(parents=True)
    (root / 'good').mkdir()
    (root / 'good/metrics.jsonl').write_text('{"step":2,"score":3}\n')
    original = getattr(module, method)

    def read(path, *args):
        if Path(path).name == 'bad':
            raise OSError(5, 'Input/output error')
        return original(path, *args)

    monkeypatch.setattr(module, method, read)
    monkeypatch.setattr(remote_discovery, '_gpu_probe', lambda: ('', None))
    errors = {}
    sources = sniffer.resolve_sources([dict(path=str(root / '*'), source='jsonl')], errors)
    scan = remote_discovery.discover(sources, lambda *_: None, lambda *_: {}, lambda *_: {}, errors)
    worker.discover = AsyncMock(return_value=scan)
    asyncio.run(worker.cycle(server))
    data = worker.db.overview(worker.config)
    assert data['servers'][0]['error_kind'] == 'source'
    runs = {r['name']: r for r in data['runs']}
    assert runs['bad']['present'] and not runs['deleted']['present']
    assert runs['good']['last_step'] == 2


@pytest.mark.skipif(os.name != 'posix', reason='OpenSSH control sockets require POSIX')
def test_private_ssh_multiplexing_and_exit_status(tmp_path, monkeypatch):
    async def scenario():
        server = Server('gpu', 'worker', (), port=2200)
        async with ssh_session(server) as a, ssh_session(server) as b:
            assert a.control_path != b.control_path
            assert Path(a.control_path).parent.stat().st_mode & 0o777 == 0o700
            for args in [ssh_args(a), python_args(a, 'pass')]:
                assert a.control_path in args and 'ControlMaster=auto' in args and 'ControlPersist=60' in args
        assert not Path(a.control_path).parent.exists()
        script = tmp_path / 'ssh'
        script.write_text('#!/bin/sh\nexit "$1"\n')
        script.chmod(0o700)
        monkeypatch.setenv('PATH', str(tmp_path))
        with pytest.raises(ConnectionError):
            await command(['ssh', '255'], 2)
        with pytest.raises(RuntimeError):
            await command(['ssh', '1'], 2)

    asyncio.run(scenario())
