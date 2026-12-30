from contextlib import contextmanager
from time import time

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import Config, Server
from backend.db import Database
from backend.overview import MetadataCache


def test_iteration_timing_keeps_wall_and_compute_separate(tmp_path):
    config = Config((Server('host', 'local', ()),), tmp_path)
    db = Database(tmp_path / 'test.db')
    db.register(config)
    db.server_result('host', True)
    db.discover_runs('host', [dict(id='r', name='one', path='/one', last_event_time=time())])

    def timing(view='dashboard'):
        return db.overview(config, view=view, ids=('r',))['runs'][0]['metadata']

    db.insert_points('r', 'f', [('Perf/collection_time', 1, 1, 1), ('Perf/learning_time', 2, .5, 2)])
    assert 'iteration_compute_seconds' not in timing()
    db.insert_points('r', 'f', [('Perf/collection_time', 2, 1, 2)])
    assert timing()['iteration_compute_seconds'] == 1.5 and 'iteration_seconds' not in timing()
    db.insert_points('r', 'f', [
        ('Perf/iteration_seconds', 3, 9.7, 3),
        ('Perf/iteration_compute_seconds', 3, 1.6, 3),
        ('Perf/iteration_wait_seconds', 3, 8, 3),
        ('Perf/total_iter_time', 2, 1.5, 2),
    ])
    for view in ('dashboard', 'list', 'selection'):
        meta = timing(view)
        assert meta['iteration_timing_step'] == 3 and meta['iteration_seconds'] == 9.7
        assert meta['iteration_compute_seconds'] == 1.6 and meta['iteration_wait_seconds'] == 8
    db.insert_points('r', 'f', [('Perf/iteration_seconds', 4, 2, 4), ('Perf/iteration_wait_seconds', 4, -1, 4)])
    assert 'iteration_wait_seconds' not in timing() and 'iteration_compute_seconds' not in timing()
    db.insert_points('r', 'f', [], metadata={'iteration_seconds': 3.5})
    assert timing()['iteration_seconds'] == 3.5


def test_redaction_before_caching_and_fresh_values(tmp_path):
    config = Config((Server('host', 'local', ()),), tmp_path)
    db = Database(tmp_path / 'test.db')
    db.register(config)
    db.discover_runs('host', [dict(id='r', name='one', path='/one', last_event_time=1)])
    db.insert_points('r', 'a', [], metadata={'nested': {'lr': 3, 'token': 'hidden'}})

    def metadata():
        return db.overview(config)['runs'][0]['metadata']['nested']

    assert metadata() == {'lr': 3, 'token': '***'}
    assert all(b'hidden' not in value for value in db.metadata.entries.values())
    metadata()['lr'] = 7
    assert metadata()['lr'] == 3
    db.insert_points('r', 'a', [], metadata={'nested': {'lr': 4}})
    assert metadata() == {'lr': 4}


def test_metadata_cache_bounded_even_for_large_records():
    cache = MetadataCache()
    cache.MAX_BYTES = 8
    for i in range(10):
        assert cache.read('{"i":%d}' % i) == {'i': i}
    assert cache.read('{"large":false}') == {'large': False}
    assert cache.size == 7 and len(cache.entries) == 1


def test_page_queries_and_summary_precedence(tmp_path, monkeypatch):
    config = Config((Server('host', 'local', ()),), tmp_path)
    db = Database(tmp_path / 'test.db')
    db.register(config)
    db.discover_runs(
        'host',
        [
            dict(
                id=str(i),
                name=str(i),
                path=f'/r{i}',
                last_event_time=500 - i,
                settings={'metrics_profile': {'pinned': ['Distillation/*']}},
            )
            for i in range(205)
        ],
    )
    db.insert_points(
        '0',
        'f',
        [
            ('Mean reward', 1, 1, 1),
            ('Train/mean_reward', 2, 2, 2),
            ('Training/mean_reward', 3, 3, 3),
            ('Distillation/loss', 4, 4, 4),
        ],
    )
    db.insert_points('1', 'f', [('Training/mean_reward', 3, 3, 3)])
    db.insert_points('2', 'f', [('Distillation/loss', 4, 4, 4)])
    db.insert_points('204', 'f', [('Mean reward', 1, 9, 5)])
    queries = []
    connect = db.connect

    @contextmanager
    def traced():
        with connect() as con:
            con.set_trace_callback(
                lambda sql: queries.append(sql) if sql.lstrip().startswith('SELECT') else None
            )
            yield con

    monkeypatch.setattr(db, 'connect', traced)
    first = db.overview(config, view='list', limit=100)['runs']
    assert len(first) == 100 and len(queries) <= 8
    assert first[0]['summary'] == {'mean_reward': {'tag': 'Mean reward', 'step': 1, 'value': 1}}
    assert first[1]['summary']['mean_reward']['value'] == 3
    assert first[2]['summary']['distillation_loss']['value'] == 4
    assert first[3]['summary'] == {}
    rows = {r['id']: r for r in db.overview(config)['runs']}
    assert len(rows) == 205 and rows['204']['summary']['mean_reward']['value'] == 9


def test_run_responses_keep_standard_exclusions_and_redaction(tmp_path):
    app = create_app(Config((Server('host', 'local', ()),), tmp_path), collect=False)
    db = app.state.db
    db.discover_runs('host', [dict(id='r', name='one', path='/one', last_event_time=1)])
    db.insert_points(
        'r', 'f', [], metadata={'nested': {'_sa_internal': 'hidden', 'token': 'private', 'value': 4}}
    )
    with TestClient(app) as client:
        for route in ('/api/runs', '/api/run-selection?id=r'):
            (run,) = client.get(route).json()
            assert run['metadata']['nested'] == {'value': 4, 'token': '***'}
