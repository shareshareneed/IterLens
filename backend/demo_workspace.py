"""Complete synthetic workspace; uses the real scalar parsers and never contacts a server."""

import asyncio
from contextlib import asynccontextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import time

import uvicorn
import yaml
from tensorboard.compat.proto.event_pb2 import Event
from tensorboard.compat.proto.summary_pb2 import Summary
from tensorboard.summary.writer.event_file_writer import EventFileWriter

from .app import MonitorServer, create_app
from .collector import Collector
from .config import load_config
from .run_config import prepare_snapshot


PATTERN = r'^Curriculum/(?P<terrain>[^/]+)/LV(?P<level>\d+)$'
GPU_DATA = {
    'demo-atlas': '0, Demo GPU Atlas, 83, 14720, 24576, 65\n1, Demo GPU Atlas, 61, 11600, 24576, 58\n',
    'demo-borealis': '0, Demo GPU Borealis, 72, 19200, 49152, 61\n',
    'demo-retired': '0, Demo GPU Atlas, 0, 0, 24576, 34\n',
}


def metrics(step, phase=0, course=False):
    result = {
        'Mean reward': 30 * (1 - math.exp(-step / 1200)) + math.sin(step / 80 + phase),
        'Mean episode length': 760 + 30 * math.sin(step / 170),
        'Mean value function loss': 0.3 / (1 + step / 700),
        'Mean surrogate loss': -0.012 + 0.002 * math.sin(step / 45),
        'Reward/tracking': 1.4 + 0.1 * math.sin(step / 90),
        'Reward/stability': 0.8 + 0.03 * math.cos(step / 60),
        'Steps per second': 12772,
        'diagnostic_temperature': 61.0,
    }
    if course:
        for terrain in ('surface', 'obstacle'):
            center = 5 * step / (step + (5000 if terrain == 'surface' else 12000))
            for level in range(6):
                result[f'Curriculum/{terrain}/LV{level}'] = max(
                    1, 100 * math.exp(-((level - center) ** 2) / 1.5)
                )
    return result


def block(step):
    return (
        f'\x1b[1mLearning iteration {step}/8000\x1b[0m\n'
        + '\n'.join(f'{key}: {value:.6g}' for key, value in metrics(step, course=True).items())
        + '\nETA: 00:25:00\nTime elapsed: 01:30:10\nIteration time: 0.28s\n'
    )


def fixture(root, points):
    root = Path(root).resolve()
    root.mkdir(parents=True, exist_ok=True)
    marker = root / 'DEMO_FIXTURE.json'
    if any(root.iterdir()) and not marker.exists():
        raise ValueError('Use a fresh demo directory; existing files are never overwritten')
    if marker.exists() and json.loads(marker.read_text())['points'] != points:
        raise ValueError('Choose a new directory when changing demo point count')
    marker.write_text(json.dumps(dict(points=points, synthetic=True)) + '\n')
    sources = root / 'sources'
    names = ('policy_baseline', 'policy_candidate', 'completed_reference', 'retired_policy')
    for name in names:
        (sources / name).mkdir(parents=True, exist_ok=True)
    log = sources / names[0] / 'train.log'
    if not log.exists():
        log.write_text(''.join(block(step) for step in range(3000, 3120)))
    for name, count in [(names[1], points), (names[2], min(points, 1000))]:
        folder = sources / name
        if not list(folder.glob('events.out.tfevents.*')):
            writer = EventFileWriter(str(folder))
            base = time.time() - (8 * 3600 if name == names[2] else 0)
            for step in range(count):
                values = metrics(step, 1, course=(step % max(1, count // 120) == 0))
                writer.add_event(
                    Event(
                        step=step,
                        wall_time=base - (count - step) * 0.05,
                        summary=Summary(
                            value=[
                                Summary.Value(tag=key, simple_value=value) for key, value in values.items()
                            ]
                        ),
                    )
                )
            writer.close()
        if name == names[2]:
            for file in folder.glob('events.out.tfevents.*'):
                old = time.time() - 8 * 3600
                os.utime(file, (old, old))
    csv = sources / names[3] / 'metrics.csv'
    if not csv.exists():
        csv.write_text('step,reward,loss\n1,12,0.4\n2,18,0.3\n3,21,0.2\n')
    for index, name in enumerate(names):
        path = sources / name / 'agent.yaml'
        if not path.exists():
            path.write_text(
                yaml.safe_dump(
                    dict(
                        seed=11 + index,
                        num_envs=1024 * (index + 1),
                        algorithm=dict(learning_rate=0.001 if index == 0 else 0.0003, epochs=5),
                        reward=dict(tracking_weight=1.0 if index == 0 else 0.75),
                        username='demo-researcher',
                        hostname='demo-worker.example',
                        output_dir='/home/demo-researcher/private/experiments/' + name,
                        api_token='synthetic-secret-do-not-display',
                        resume='/srv/demo/private/checkpoints/base.pt',
                    )
                )
            )

    def run(name, source):
        return dict(
            path=str(sources / name),
            source=source,
            log_glob='train.log' if source == 'textlog' else 'metrics.csv',
            mode='auto',
            config_search_up=0,
            curriculum=dict(tag_pattern=PATTERN) if name in names[:2] else None,
            summary_keys=['seed', 'num_envs', 'algorithm.learning_rate', 'username'],
            metrics_profile=dict(
                pinned=['Mean reward', 'Mean episode length', 'Reward/*', '*loss*'],
                hidden=['Steps per second'],
            ),
        )

    config = dict(
        servers=[
            dict(
                name='demo-atlas',
                ssh_host='local',
                runs=[run(names[0], 'textlog'), run(names[2], 'tfevents')],
            ),
            dict(name='demo-borealis', ssh_host='local', runs=[run(names[1], 'tfevents')]),
            dict(name='demo-retired', ssh_host='local', runs=[run(names[3], 'csv')]),
        ],
        cache_dir=str(root / 'cache'),
        demo=True,
        poll_interval_sec=2,
        running_threshold_sec=300,
        offline_hide_hours=6,
        plugins=['backend.demo_workspace'],
        ui=dict(privacy_default=True, language='en', default_theme=dict(preset='aurora', mode='dark')),
    )
    path = root / 'config.yaml'
    path.write_text(yaml.safe_dump(config, sort_keys=False))
    return load_config(path), log


class DemoCollector(Collector):
    offline = False

    async def discover(self, server):
        if self.offline and server.name == 'demo-retired':
            raise OSError('Demo: this synthetic server is offline')
        runs = []
        for index, source in enumerate(server.run_sources):
            root = Path(source.path)
            pattern = 'events.out.tfevents.*' if source.source == 'tfevents' else source.log_glob
            files = []
            for path in root.glob(pattern):
                stat = path.stat()
                files.append(
                    dict(
                        path=path.name,
                        size=stat.st_size,
                        mtime_ns=stat.st_mtime_ns,
                        identity=f'{stat.st_dev}:{stat.st_ino}',
                    )
                )
            runs.append(
                dict(
                    path=str(root),
                    name=root.name,
                    files=files,
                    source_type=source.source,
                    config_index=index,
                    execution=None,
                    config_process={},
                    metadata={},
                )
            )
        return dict(runs=runs, now=time.time(), gpu_csv=GPU_DATA[server.name], gpu_error=None)

    async def collect_configs(self, server, rows):
        # Entirely synthetic process/environment fields; never probe this computer's identity.
        for row in rows:
            path = Path(row['path']) / 'agent.yaml'
            snapshot = prepare_snapshot(
                dict(
                    files=[
                        dict(
                            path='agent.yaml',
                            raw=path.read_text(),
                            size=path.stat().st_size,
                            sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                        )
                    ],
                    cmdline='python trainer.py --config /home/demo-researcher/private/agent.yaml --api-token synthetic-secret',
                    environment=dict(
                        hostname='demo-worker.example',
                        interpreter='/opt/demo/bin/python',
                        python='3.11',
                        torch='2.6',
                    ),
                    git=dict(
                        commit='a1b2c3d4' * 5,
                        branch='demo',
                        title='Synthetic example configuration',
                        dirty_files=0,
                    ),
                )
            )
            await asyncio.to_thread(self.db.save_config, row['id'], snapshot)


def register(registry):
    registry.evaluation_source = 'demo:paired'


def seed_scores(db):
    # Synthetic checkpoints only. No fake files or filesystem availability claims.
    with db.connect() as con:
        runs = con.execute(
            "SELECT id,name FROM runs WHERE name IN ('policy_candidate','policy_baseline')"
        ).fetchall()
    for rid, name in runs:
        screens = {}
        for step, passed in zip((100, 200), (6, 8) if name == 'policy_candidate' else (5, 7)):
            trials = []
            for i in range(8):
                limit = dict(frames=0, longest=0, peak=0, joints=[])
                trials.append(
                    dict(
                        terrain='course',
                        level=i // 2,
                        column=1,
                        speed=1,
                        seed=i % 2,
                        success=i < passed,
                        clean=i < passed - 1,
                        reason='ok' if i < passed else 'timeout',
                        q=limit,
                        v=limit,
                        frames=100,
                    )
                )
            screens[str(step)] = dict(
                update=step,
                episodes=trials,
                protocol='demo-shared-8',
                checkpoint=f'demo-{rid}-{step}',
                plan='demo',
                recorded=time.time(),
            )
        db.insert_points(rid, db.registry.evaluation_source, [], reader_state=screens)


def create_demo_app(directory, points=3000):
    config, log = fixture(directory, points)
    app = create_app(config, collect=False)
    app.state.demo_config = config

    @asynccontextmanager
    async def lifespan(_):
        collector = DemoCollector(config, app.state.db, app.state.publish)
        for server in config.servers:
            await collector.cycle(server)
            await collector.config_task
        seed_scores(app.state.db)
        collector.offline = True
        app.state.db.server_result('demo-retired', False, error='Demo: server offline for eight hours')
        with app.state.db.connect() as con:
            con.execute(
                'UPDATE servers SET offline_since=? WHERE name=?', (time.time() - 8 * 3600, 'demo-retired')
            )

        async def append():
            candidate = next(Path(config.servers[1].run_sources[0].path).glob('events.out.tfevents.*'))
            # A separate event file exercises real restart/append handling.
            writer = EventFileWriter(str(candidate.parent))
            step = points
            try:
                while True:
                    with log.open('a') as output:
                        output.write(block(3120 + step - points))
                    values = metrics(step, 1, True)
                    writer.add_event(
                        Event(
                            step=step,
                            wall_time=time.time(),
                            summary=Summary(
                                value=[Summary.Value(tag=k, simple_value=v) for k, v in values.items()]
                            ),
                        )
                    )
                    writer.flush()
                    step += 1
                    await asyncio.sleep(config.poll_interval_sec)
            finally:
                writer.close()

        tasks = [asyncio.create_task(collector.run(s)) for s in config.servers] + [
            asyncio.create_task(append())
        ]
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    app.router.lifespan_context = lifespan
    return app


def serve(directory, points, port):
    app = create_demo_app(directory, points)
    MonitorServer(uvicorn.Config(app, host='localhost', port=port, timeout_graceful_shutdown=5)).run()
