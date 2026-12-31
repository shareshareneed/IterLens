import asyncio
import math
import time
from unittest.mock import AsyncMock, patch

import numpy as np
import pytest
from fastapi.testclient import TestClient
from tensorboard.compat.proto.event_pb2 import Event
from tensorboard.compat.proto.summary_pb2 import Summary
from tensorboard.summary.writer.event_file_writer import EventFileWriter
from tensorboard.util import tensor_util

from backend.app import create_app
from backend.collector import Collector, cache_file, ssh_args
from backend.config import Config, Server, load_config, run_status
from backend.db import Database
from backend.parser import EventParser
from backend.sampling import downsample


def test_ssh_askpass_is_explicit_and_noninteractive(monkeypatch):
    server = Server('l40', 'reader@example.test', ('/runs',), port=30022)
    monkeypatch.delenv('SSH_ASKPASS', raising=False)
    assert 'BatchMode=yes' in ssh_args(server)
    assert '-C' in ssh_args(server)
    monkeypatch.setenv('SSH_ASKPASS', '/private/askpass')
    args = ssh_args(server)
    assert 'BatchMode=no' in args and 'NumberOfPasswordPrompts=1' in args
    assert args[-2:] == ['-p', '30022']


def test_optional_ssh_interface(tmp_path, monkeypatch):
    path = tmp_path/'config.yaml'
    config = 'servers:\n- name: gpu\n  ssh_host: gpu\n  runs: [{path: /logs}]\n  ssh_bind_interface: '
    path.write_text(config + '../bad')
    with pytest.raises(ValueError, match='ssh_bind_interface'):
        load_config(path)
    path.write_text(config + 'wifi0')
    server, = load_config(path).servers
    monkeypatch.setattr(type(path), 'is_file', lambda _: True)
    monkeypatch.setattr(type(path), 'read_text', lambda _: 'up\n')
    assert ssh_args(server)[-2:] == ['-B', 'wifi0']
    monkeypatch.setattr(type(path), 'read_text', lambda _: 'down\n')
    assert '-B' not in ssh_args(server)


def setup_db(tmp_path):
    config = Config((Server('mock', 'local', (str(tmp_path/'remote'/'*'),)),), tmp_path/'cache')
    db = Database(config.cache_dir/'monitor.sqlite3')
    db.register(config)
    db.discover_runs('mock', [dict(id='r', path='/run', name='run', last_event_time=time.time())])
    return config, db


def event(step, value, wall=None):
    return Event(step=step, wall_time=wall or 100+step,
                 summary=Summary(value=[Summary.Value(tag='train/reward', simple_value=value)]))


def test_event_append_restart_and_tensors(tmp_path):
    _, db = setup_db(tmp_path)
    writer = EventFileWriter(str(tmp_path/'events'))
    try:
        writer.add_event(event(1, 1.5))
        writer.flush()
        path = next((tmp_path/'events').glob('events.out.tfevents.*'))
        parser = EventParser(db)
        assert parser.parse('r', path.name, path) == 1
        assert parser.parse('r', path.name, path) == 0
        writer.add_event(event(2, 3))
        writer.add_event(event(3, math.nan))
        writer.add_event(Event(step=4, wall_time=104, summary=Summary(value=[Summary.Value(
            tag='loss/tf2', tensor=tensor_util.make_tensor_proto(np.array(2.5, dtype=np.float32)))])))
        writer.flush()
        assert parser.parse('r', path.name, path) == 3
        assert EventParser(db).parse('r', path.name, path) == 0
        assert db.scalars('r', 'train/reward', 'step') == [[1, 1.5, 101], [2, 3, 102], [3, None, 103]]
        assert db.scalars('r', 'loss/tf2', 'step') == [[4, 2.5, 104]]
        assert db.tags('r')[1]['nonfinite_count'] == 1
    finally:
        writer.close()


def test_partial_record_and_same_step_latest(tmp_path):
    _, db = setup_db(tmp_path)
    writer = EventFileWriter(str(tmp_path/'source'))
    writer.add_event(event(2, 1))
    writer.add_event(event(2, 2, 105))
    writer.flush()
    writer.close()
    raw = next((tmp_path/'source').glob('events.out.tfevents.*')).read_bytes()
    target = tmp_path/'events.out.tfevents.partial'
    target.write_bytes(raw[:-5])
    parser = EventParser(db)
    assert parser.parse('r', target.name, target) == 1
    with target.open('ab') as output:
        output.write(raw[-5:])
    assert parser.parse('r', target.name, target) == 1
    assert db.scalars('r', 'train/reward', 'step') == [[2, 2, 105]]
    assert len(db.scalars('r', 'train/reward', 'time')) == 2


@pytest.mark.parametrize('damage', ['zero_header', 'payload', 'source'])
def test_restart_repairs_event_cache_without_skipping_or_clearing(tmp_path, damage, monkeypatch):
    async def scenario():
        config, db = setup_db(tmp_path)
        root = tmp_path / 'remote' / 'run with spaces'
        writer = EventFileWriter(str(root))
        path = next(root.glob('*tfevents*'))
        writer.add_event(event(1, 1))
        writer.flush()
        offset = path.stat().st_size
        writer.add_event(event(2, 2))
        writer.flush()

        async def publish(_): pass
        first = Collector(config, db, publish)
        server, = config.servers
        await first.cycle(server)
        await first.close()
        cached, = config.cache_dir.glob('mock/*/*tfevents*')
        run = cached.parent.name
        # The interrupted file has the correct byte count but an invalid record in the middle.
        for target in ([cached, path] if damage == 'source' else [cached]):
            with target.open('r+b') as f:
                f.seek(offset + (12 if damage == 'payload' else 0))
                f.write(bytes(12))
        writer.add_event(event(3, 3))
        writer.flush()
        restarted = Collector(config, db, publish)
        monkeypatch.setattr(db, 'clear_file', lambda *_: pytest.fail('history was cleared'))
        try:
            await restarted.cycle(server)
            if damage == 'source':
                row = next(r for r in db.overview(config)['runs'] if r['id'] == run)
                assert 'source bytes identical' in row['error']
                assert db.files(run)[path.name]['size'] < path.stat().st_size
                assert len(db.scalars(run, 'train/reward', 'time')) == 2
                return
            assert cached.read_bytes() == path.read_bytes()
            assert [p[1] for p in db.scalars(run, 'train/reward', 'time')] == [1, 2, 3]
            writer.add_event(event(4, 4))
            writer.flush()
            await restarted.cycle(server)
            assert [p[1] for p in db.scalars(run, 'train/reward', 'time')] == [1, 2, 3, 4]
        finally:
            writer.close()
            await restarted.close()
    asyncio.run(scenario())


def test_lttb_large_series_preserves_spike_and_endpoints():
    points = [[i, 1.0 if i != 48765 else 100., 1000+i/10] for i in range(100000)]
    result = downsample(points, 2000)
    assert len(result) == 2000
    assert result[0] == points[0] and result[-1] == points[-1]
    assert points[48765] in result
    assert all(a[0] < b[0] for a, b in zip(result, result[1:]))
    assert downsample(points, 100000) is points
    assert len(downsample(points, 3, 2)) == 3


def test_status_and_config(tmp_path):
    assert run_status(701, 1000, 300) == 'running'
    assert run_status(700, 1000, 300) == 'running'
    assert run_status(699, 1000, 300) == 'finished'
    assert run_status(None, 1000, 300) == 'no_events'
    assert run_status(999, 1000, 300, online=False) == 'offline'
    assert run_status(999, 1000, 300, present=False) == 'finished'
    path = tmp_path/'config.yaml'
    path.write_text('servers:\n  - name: gpu-a\n    ssh_host: gpu-a\n    runs:\n      - path: /data/logs/*/\n')
    assert load_config(path).cache_dir == tmp_path/'cache'
    path.write_text('servers:\n  - name: ../bad\n    ssh_host: gpu-a\n    runs: [{path: /logs}]\n')
    with pytest.raises(ValueError):
        load_config(path)
    with pytest.raises(ValueError):
        cache_file(tmp_path, '../events.out.tfevents.bad')


def test_local_collector_append_replacement_and_offline_isolation(tmp_path):
    async def scenario():
        root = tmp_path/'remote'/'run with spaces'
        root.mkdir(parents=True)
        server = Server('mock', 'local', (str(tmp_path/'remote'/'*'),))
        other = Server('other', 'local', (str(tmp_path/'remote'/'*'),))
        config = Config((server, other), tmp_path/'cache', poll_interval_sec=.05)
        db = Database(config.cache_dir/'monitor.sqlite3')
        db.register(config)
        async def publish(_): pass
        collector = Collector(config, db, publish)
        original_discover = collector.discover
        async def discover(s,specs=None):
            result = await original_discover(s,specs)
            result['gpu_csv'] = '0, Mock GPU, 50, 1024, 24576, 45\n'
            result['gpu_error'] = None
            return result
        collector.discover = discover
        writer = EventFileWriter(str(root))
        writer.add_event(event(1, 1))
        writer.flush()
        await collector.cycle(server)
        run = db.overview(config)['runs'][0]
        path = next(root.glob('events.out.tfevents.*'))
        cache = config.cache_dir/server.name/run['id']/path.name
        before = cache.stat().st_size
        writer.add_event(event(2, 2))
        writer.flush()
        with patch.object(collector.parser, 'parse_chunk', side_effect=ValueError('bad record')):
            await collector.cycle(server)
            data = db.overview(config)
            assert data['servers'][0]['online'] and data['runs'][0]['error'].startswith('Parse:')
        await collector.cycle(server)
        assert not db.overview(config)['runs'][0]['error']
        assert cache.stat().st_size > before
        assert cache.read_bytes() == path.read_bytes()
        assert len(db.scalars(run['id'], 'train/reward', 'step')) == 2
        restarted = Collector(config, db, publish)
        await restarted.cycle(server)
        assert not restarted.parser.readers
        await restarted.close()
        with cache.open('ab') as partial:
            partial.write(b'leftover from an interrupted larger transfer')
        await collector.cycle(server)
        assert cache.read_bytes() == path.read_bytes()
        assert len(db.scalars(run['id'], 'train/reward', 'step')) == 2
        writer.close()
        replacement = EventFileWriter(str(tmp_path/'replacement'))
        replacement.add_event(event(0, 99))
        replacement.flush()
        replacement.close()
        path.write_bytes(next((tmp_path/'replacement').glob('events.out.tfevents.*')).read_bytes())
        with patch.object(collector, 'sync', AsyncMock(side_effect=ConnectionError('interrupted'))):
            await collector.cycle(server)
            assert len(db.scalars(run['id'], 'train/reward', 'step')) == 2
        await collector.cycle(server)
        assert db.scalars(run['id'], 'train/reward', 'step') == [[0, 99, 100]]
        async def fails(s,specs=None):
            if s.name == 'other': raise ConnectionError('simulated network outage')
            return await discover(s,specs)
        collector.discover = fails
        tasks = [asyncio.create_task(collector.run(s)) for s in config.servers]
        await asyncio.sleep(.5)
        states = {s['name']: s for s in db.overview(config)['servers']}
        assert states['mock']['online'] and not states['other']['online']
        collector.discover = discover
        await asyncio.sleep(.5)
        assert all(s['online'] for s in db.overview(config)['servers'])
        for task in tasks: task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
    asyncio.run(scenario())


def test_api_scalars_limits_and_nonfinite_json(tmp_path):
    config, _ = setup_db(tmp_path)
    app = create_app(config, collect=False)
    app.state.db.insert_points('r', 'file', [('x', i, float(i), 100+i) for i in range(100)])
    app.state.db.insert_points('r', 'file', [('nan', 1, math.inf, 200)])
    with TestClient(app) as client:
        assert client.get('/api/servers').status_code == 200
        assert client.get('/api/runs').json()[0]['latest_step'] == 99
        assert len(client.get('/api/runs/r/scalars?tag=x&max_points=10').json()['points']) == 10
        assert client.get('/api/runs/r/scalars?tag=nan').json()['points'][0][1] is None
        assert client.get('/api/runs/missing/tags').status_code == 404
        assert client.get('/api/runs/r/scalars?tag=x&x=wrong').status_code == 422
        assert client.get('/api/runs/r/scalars?tag=x&max_points=100001').status_code == 422


def test_backfill_round_robin_and_partial_records(tmp_path, monkeypatch):
    async def scenario():
        from backend import collector as module
        config, db = setup_db(tmp_path)
        for name in ('a', 'b'):
            writer = EventFileWriter(str(tmp_path/'remote'/name))
            for i in range(1, 25):
                writer.add_event(event(i, i))
            writer.close()
        async def publish(_): pass
        c = Collector(config, db, publish)
        local, = config.servers
        remote = Server('mock', 'fake', (), sources=local.run_sources)
        c.ssh_append_servers.add(remote.name)
        monkeypatch.setattr(module, 'APPEND_CHUNK_BYTES', 132)
        calls = []
        async def read(_, root, batch):
            calls.append(root)
            if len(calls)==5:
                for row in db.overview(config)['runs']:
                    if row["id"] == "r": continue
                    assert 0 < row['point_count'] < 24
            return await original(local, root, batch)
        original = c.read_batch
        monkeypatch.setattr(c, 'read_batch', read)
        async def sync(_, *args, **kwargs):
            return await original_sync(remote, *args, **kwargs)
        original_sync = c.sync
        monkeypatch.setattr(c, 'sync', sync)
        try:
            await c.cycle(local, scheduled=True)
            assert len(calls)>4 and calls[0]!=calls[2]
            for row in db.overview(config)['runs']:
                if row["id"] == "r": continue
                assert row['point_count']==24 and row['latest_step']==24
        finally:
            await c.close()
    asyncio.run(scenario())


def test_parser_yields_at_record_boundary(tmp_path):
    _, db = setup_db(tmp_path)
    writer = EventFileWriter(str(tmp_path/'events'))
    for i in range(7):
        writer.add_event(event(i, i))
    writer.close()
    path, = (tmp_path/'events').glob('*tfevents*')
    parser = EventParser(db)
    count, offset = parser.parse_chunk('r', path.name, path, 3)
    assert 0 < count < 7 and 0 < offset < path.stat().st_size
    assert parser.parse('r', path.name, path) == 7-count
