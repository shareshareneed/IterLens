"""Use the public extension points without a project plugin or training process."""

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from backend import sniffer
from backend.app import create_app
from backend.collector import Collector
from backend.config import load_config


def test_custom_format_incremental_collection_and_page(tmp_path):
    source = tmp_path / 'run'
    source.mkdir()
    metrics = source / 'values.ndjson'
    metrics.write_text('{"step": 1, "my_accuracy": 0.25}\n')
    (source / 'other.log').write_text('{"step":3,"my_accuracy":0.9}\n')
    config_file = tmp_path / 'monitor.yaml'
    config_file.write_text(
        json.dumps(
            dict(
                plugins=['examples.plugin'],
                servers=[
                    dict(
                        name='test', ssh_host='local', runs=[dict(path=str(source), source='custom_jsonl')]
                    )
                ],
            )
        )
    )
    config = load_config(config_file)
    (server,) = config.servers
    app = create_app(config, collect=False)
    db = app.state.db

    async def collect():
        collector = Collector(config, db, app.state.publish)
        try:
            await collector.cycle(server, scheduled=True)
            with metrics.open('a') as stream:
                stream.write('{"step": 2, "my_accuracy": 0.5}\n')
            await collector.cycle(server, scheduled=True)
        finally:
            await collector.close()

    asyncio.run(collect())
    with TestClient(app) as client:
        (run,) = client.get('/api/runs').json()
        url = f'/api/runs/{run["id"]}'
        assert run['source_type'] == 'custom_jsonl' and run['point_count'] == 2
        (metric,) = client.get(url + '/pages/metric_inventory').json()['metrics']
        assert metric['canonical_key'] == 'experiment.accuracy' and metric['label'] == 'Accuracy'
        assert [p[:2] for p in client.get(url + '/scalars?tag=my_accuracy').json()['points']] == [
            [1, 0.25],
            [2, 0.5],
        ]

    config_file.write_text(config_file.read_text().replace('["examples.plugin"]', '[]'))
    with pytest.raises(ValueError, match='unsupported source'):
        load_config(config_file)


def test_auto_sources_share_detection_and_respect_explicit_files(tmp_path, monkeypatch):
    empty, mixed = tmp_path / 'a', tmp_path / 'b'
    empty.mkdir()
    mixed.mkdir()
    (mixed / 'a.csv').write_text('step,loss\n1,2\n')
    (mixed / 'b.jsonl').write_text('{"s":2}\n')
    calls = []
    detect = sniffer.sniff

    def count(root, simulator):
        calls.append(root)
        return detect(root, simulator)

    monkeypatch.setattr(sniffer, 'sniff', count)
    rows = list(
        sniffer.resolve_sources(
            [
                dict(path=str(tmp_path / '*'), source='auto'),
                dict(path=str(mixed), source='csv', log_glob='a.csv'),
            ]
        )
    )
    assert len(calls) == 2
    assert [(spec['source'], spec.get('log_glob')) for _, spec, _ in rows] == [
        ('csv', 'a.csv'),
        ('unrecognized', None),
        ('jsonl', '**/*'),
    ]


@pytest.mark.parametrize(
    'content',
    [
        'servers: [null]',
        'servers: [{name: local, ssh_host: local, runs: [null]}]',
        'servers: []\npoll_interval_sec: .nan',
        'servers: []\ncommand_timeout_sec: .inf',
    ],
)
def test_reload_rejects_invalid_shapes_and_intervals(tmp_path, content):
    path = tmp_path / 'config.yaml'
    path.write_text(content)
    with pytest.raises(ValueError):
        load_config(path)


def test_reload_replaces_parser_workers_only_when_needed(tmp_path, monkeypatch):
    from dataclasses import replace
    from backend.config import Config, Server
    from backend.runtime import Monitor

    async def running(self, server):
        await asyncio.Event().wait()

    monkeypatch.setattr(Collector, 'run', running)

    async def reload():
        config = Config((Server('local', 'local', ()),), tmp_path)
        monitor = Monitor(config, collect=True, config_file=None)
        async with monitor.lifespan(None):
            _, worker, task = monitor.workers['local']
            await monitor._reconcile(replace(config, poll_interval_sec=10))
            assert monitor.workers['local'][1] is worker and worker.config.poll_interval_sec == 10
            await monitor._reconcile(replace(config, plugins=('examples.plugin',)))
            assert task.done()
            assert monitor.workers['local'][1] is not worker
            assert 'custom_jsonl' in monitor.db.registry.parsers
        assert not monitor.workers

    asyncio.run(reload())


def test_registration_validates_custom_format_before_replacing_config(tmp_path, monkeypatch):
    from backend.register import main

    config = tmp_path / 'monitor.yaml'
    config.write_text('servers: []\n')
    monkeypatch.setattr(
        'sys.argv',
        [
            'register',
            '--config',
            str(config),
            '--name',
            'example',
            '--ssh-host',
            'local',
            '--path',
            str(tmp_path),
            '--source',
            'custom_jsonl',
        ],
    )
    with pytest.raises(SystemExit):
        main()
    assert config.read_text() == 'servers: []\n'
    config.write_text('servers: []\nplugins: [examples.plugin]\n')
    main()
    source = load_config(config).servers[0].run_sources[0]
    assert source.source == 'custom_jsonl' and source.log_glob == '*.ndjson'


def test_shutdown_wakes_idle_and_busy_event_streams(tmp_path):
    from backend.config import Config
    from backend.runtime import Monitor

    async def stop():
        monitor = Monitor(Config((), tmp_path), collect=False, config_file=None)
        idle, busy = asyncio.Queue(maxsize=1), asyncio.Queue(maxsize=1)
        monitor.subscribers.update([idle, busy])
        busy.put_nowait({'online': True})
        monitor.close_streams()
        assert monitor.stopping and not busy.empty()
        assert await asyncio.wait_for(idle.get(), timeout=1) is None

    asyncio.run(stop())


def test_external_selection_is_explicit_and_run_bound(tmp_path, monkeypatch):
    from backend.plugins import registry_for
    from fastapi import HTTPException

    assert 'selection' not in registry_for().page_providers
    provider = registry_for(('examples.selection',)).page_providers['selection']
    monkeypatch.setenv('ITERLENS_SELECTION_DIR', str(tmp_path))
    report = dict(version=1, run_id='abc', split='dev', objective='accuracy', protocol='v1',
                  candidates=[dict(step=10, reason='higher accuracy')])
    path = tmp_path / 'abc.json'
    assert provider(None, 'abc') is None
    path.write_text(json.dumps(report))
    assert provider(None, 'abc') == report
    assert provider(None, '../abc') is None
    assert provider(None, 'other') is None
    for bad in [dict(report, split='test'), dict(report, run_id='other'), 'x' * 65537]:
        path.write_text(json.dumps(bad))
        with pytest.raises(HTTPException) as error:
            provider(None, 'abc')
        assert error.value.status_code == 422
