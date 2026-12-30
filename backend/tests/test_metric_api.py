"""Public metric writer, end-to-end profile precedence, and plugin compatibility."""

import asyncio
import json
import sys
import time
from types import ModuleType

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.collector import Collector
from backend.config import load_config
from backend.metrics import validate_profile
from backend.plugins import registry_for
from iterlens import MetricWriter
from iterlens.plugins import API_VERSION, JSONLParser, Registry


def test_writer_flushes_and_rejects_partial_records(tmp_path):
    path = tmp_path / 'logs' / 'metrics.jsonl'
    with MetricWriter(path) as out:
        out.log(0, {'val/准确率': 0.4}, wall_time=100)
        assert json.loads(path.read_text()) == {'step': 0, 'wall_time': 100, 'val/准确率': 0.4}
        for tag in ('step', '_timestamp', 'total_timesteps', '', 'x\ny', 'z' * 513):
            with pytest.raises(ValueError):
                out.log(1, {'ok': 1, tag: 2})
        for value in (None, True, '1', float('inf'), float('nan'), 10**500):
            with pytest.raises(ValueError):
                out.log(1, {'bad': value})
        for step in (-1, 2**53, True, 1.25):
            with pytest.raises(ValueError):
                out.log(step, {'x': 1})
        with pytest.raises(ValueError):
            out.log(1, {})
        with pytest.raises(ValueError):
            out.log(1, {'x': 1}, wall_time=float('inf'))
    with MetricWriter(path) as out:
        out.log(2, {'score': 0.7})
    assert len(path.read_text().splitlines()) == 2
    parser = JSONLParser(None)
    assert parser.read_line(json.dumps(dict(step=2**63, bad=2)), {}, 12) == []
    assert parser.read_line(json.dumps(dict(step=1, huge=10**500, ok=1, flag=True)), {}, 12) == [
        ('ok', 1, 1.0, 12)
    ]


def test_profile_priority_on_real_data(tmp_path):
    log = tmp_path / 'run' / 'metrics.jsonl'
    with MetricWriter(log) as out:
        now = int(time.time())
        for i in range(101):
            out.log(i, {'val/score': 0.9}, wall_time=now - 2 * (100 - i))
        out.log(101, {f'other/{i}': i for i in range(12)})
    profile = dict(primary='val/score', direction='max', pinned=['val/*'], hidden=['debug/*'])
    run = dict(path=str(log.parent), source='jsonl', metrics_profile=profile)
    cfg = tmp_path / 'monitor.yaml'
    cfg.write_text(json.dumps(dict(servers=[dict(name='dev', ssh_host='local', runs=[run])])))
    config = load_config(cfg)
    app = create_app(config, collect=False)

    async def collect():
        collector = Collector(config, app.state.db, app.state.publish)
        try:
            await collector.cycle(config.servers[0], scheduled=True)
        finally:
            await collector.close()

    asyncio.run(collect())
    with TestClient(app) as client:
        (result,) = client.get('/api/runs').json()
        rid = result['id']
        url = f'/api/runs/{rid}'
        expected = dict(tag='val/score', step=100, value=0.9, custom=True)
        assert result['primary'] == expected and result['direction'] == 'max'
        assert result['metrics_profile'] == profile
        assert client.get('/api/dashboard').json()['runs'][0]['primary'] == expected
        assert client.get(url + '/scalars', params={'tag': 'val/score'}).json()['points'][-1][:2] == [100, 0.9]
        pace = client.get(url + '/lab').json()['pace']
        assert pace['tag'] == 'val/score' and pace['seconds'] == 2
        assert client.put(url + '/primary', json=dict(tag='other/8', direction='min')).is_success
        selection = '/api/run-selection?id=' + rid
        chosen = client.get(selection).json()[0]
        assert chosen['primary']['value'] == 8 and chosen['direction'] == 'min'
        assert client.put(url + '/primary', json=dict(tag='')).is_success
        assert client.get(selection).json()[0]['primary'] == expected


def test_invalid_profile_and_incompatible_extension(monkeypatch):
    for profile in [dict(pinned='x'), dict(direction='max'), dict(primary='x', direction='up'), dict(typo=1)]:
        with pytest.raises(ValueError, match='metrics_profile'):
            validate_profile(profile)
    plugin = ModuleType('incompatible_metrics')
    plugin.MONITOR_API_VERSION = API_VERSION + 1
    monkeypatch.setitem(sys.modules, plugin.__name__, plugin)
    with pytest.raises(ValueError, match='Incompatible'):
        registry_for((plugin.__name__,))
    registry = Registry()
    registry.register_page('inventory', lambda db, rid: {})
    with pytest.raises(ValueError, match='duplicate'):
        registry.register_page('inventory', lambda db, rid: {})
    with pytest.raises(ValueError, match='duplicate'):
        registry.register_parser('jsonl', JSONLParser)
