import asyncio
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from backend.app import create_app
from backend.collector import Collector
from backend.config import load_config
from backend.db import Database
from backend.parser import make_parser
from backend.text_parser import TextLogParser


@pytest.fixture
def db(tmp_path):
    store = Database(tmp_path/'monitor.sqlite3')
    store.discover_runs('mock', [dict(id='r', path='/mock', name='mock', last_event_time=None)])
    return store


def append(path, text):
    with path.open('ab') as writer:
        writer.write(text.encode())


def test_incremental_defaults_ansi_and_restart(db, tmp_path):
    path = tmp_path/'train.log'
    path.write_text('\x1b[1mLearning iteration 12/100\x1b[0m\nMean reward: -1.25e+1\n'
                    'Mean episode length: 42\nMean episode rew_tracking_lin_vel: 0.125\n'
                    'Value function loss: 0.02\nSurrogate loss: -0.03\nMean action noise std: 0.6\n')
    parser = make_parser(db, 'textlog')
    assert parser.parse('r', path.name, path) == 7
    cursor = db.load_reader('r', path.name)
    assert cursor['offset'] == len(path.read_bytes())
    assert cursor['step'] == 12
    assert parser.parse('r', path.name, path) == 0
    # A different parser instance resumes persisted byte offset and step, not the entire file.
    parser = TextLogParser(db)
    assert parser.parse('r', path.name, path) == 0
    append(path, 'Mean episode rew_energy: -0.1\nLearning iteration 13/100\nMean reward: +.25\n')
    assert parser.parse('r', path.name, path) == 3
    values = db.scalars('r', 'Mean reward', 'step')
    assert [(r[0], r[1]) for r in values] == [(12, -12.5), (13, .25)]
    assert db.scalars('r', 'Mean episode rew_energy', 'step')[0][:2] == [12, -.1]
    custom = tmp_path/'custom.log'
    custom.write_text('iter=8 score=1.5\n')
    parser = TextLogParser(db, {'custom/score': r'score=([\d.]+)'}, r'iter=(\d+)')
    assert parser.parse('r', custom.name, custom) == 1
    assert db.scalars('r', 'custom/score', 'step')[0][:2] == [8, 1.5]


def test_partial_line_and_partial_step_keep_cursor(db, tmp_path):
    path = tmp_path/'train.log'
    path.write_bytes(b'Learning iteration 1\nMean reward: 1.')
    parser = TextLogParser(db)
    assert parser.parse('r', path.name, path) == 1
    assert db.load_reader('r', path.name)['offset'] == len(b'Learning iteration 1\n')
    assert db.scalars('r', 'Mean reward', 'step') == []
    append(path, '5\nLearning iteration 2')
    parser = TextLogParser(db)  # previous step survives a restart with a pending half-line
    assert parser.parse('r', path.name, path) == 1
    assert db.load_reader('r', path.name)['step'] == 1
    assert db.scalars('r', 'Mean reward', 'step')[0][:2] == [1, 1.5]
    append(path, '\nMean reward: -3\nMean episode length: 8')
    assert parser.parse('r', path.name, path) == 2
    assert db.scalars('r', 'Mean episode length', 'step') == []
    append(path, '\n')
    assert parser.parse('r', path.name, path) == 1
    assert db.scalars('r', 'Mean episode length', 'step')[0][:2] == [2, 8]


def test_truncation_rotation_collector_and_csv(tmp_path):
    async def scenario():
        source = tmp_path/'runs'/'flat'
        source.mkdir(parents=True)
        log = source/'train.log'
        log.write_bytes((Path(__file__).parent.parent/'fixtures'/'rsl_rl.log').read_bytes())
        csv = source/'metrics.csv'
        csv.write_text('step,reward,wall_time\n1,2.5,123\n')
        config_path = tmp_path/'config.yaml'
        config_path.write_text(f'''servers:
  - name: mock
    ssh_host: local
    runs:
      - path: {source}
        source: textlog
        log_glob: train*.log
      - path: {source}
        source: csv
        log_glob: metrics.csv
cache_dir: ./cache
''')
        config = load_config(config_path)
        store = Database(config.cache_dir/'monitor.sqlite3')
        store.register(config)
        async def publish(_): pass
        collector = Collector(config, store, publish)
        server = config.servers[0]
        await collector.cycle(server)
        runs = {run['source_type']: run for run in store.overview(config)['runs']}
        run_id = runs['textlog']['id']
        assert runs['textlog']['last_step'] == 3
        assert runs['csv']['id'] != run_id
        assert store.scalars(runs['csv']['id'], 'reward', 'step') == [[1, 2.5, 123]]
        log.write_text('Mean reward: 999\n')  # truncated without a new step: never inherit step=3
        await collector.cycle(server)
        assert store.scalars(run_id, 'Mean reward', 'step')[-1][0] == 3
        append(log, 'Learning iteration 4\nMean reward: 99\n')
        await collector.cycle(server)
        assert store.scalars(run_id, 'Mean reward', 'step')[-1][:2] == [4, 99]
        log.rename(source/'train.log.1')
        log.write_text('Learning iteration 5\nMean reward: 101\n')
        await collector.cycle(server)
        assert store.scalars(run_id, 'Mean reward', 'step')[-1][:2] == [5, 101]
        assert len(store.scalars(run_id, 'Mean reward', 'step')) == 5
        cached = config.cache_dir/server.name/run_id/log.name
        assert cached.read_bytes() == log.read_bytes()
        assert store.load_reader(run_id, log.name)['offset'] == len(log.read_bytes())
        with TestClient(create_app(config, collect=False)) as client:
            assert any(r['source_type'] == 'textlog' for r in client.get('/api/runs').json())
            values = client.get(f'/api/runs/{run_id}/scalars', params={'tag': 'Mean reward'}).json()
            assert values['total'] == 5
            assert values['points'][-1][:2] == [5, 101]
    asyncio.run(scenario())
