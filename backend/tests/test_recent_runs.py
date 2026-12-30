import time

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import Config, Server


def test_end_records_are_additive_and_survive_server_offline(tmp_path):
    config=Config((Server('worker','local',('/runs/*',)),),tmp_path/'cache')
    app=create_app(config,collect=False)
    now=time.time()
    with TestClient(app) as client:
        app.state.db.discover_runs('worker',[
            dict(id='done',name='student',path='/runs/one/student',last_event_time=now-20,
                 execution=dict(status='COMPLETED',time=now-10,completed_updates=100,target_updates=100)),
            dict(id='incomplete',name='student',path='/runs/two/student',last_event_time=now-20,
                 execution=dict(status='COMPLETED',time=now-10,completed_updates=50,target_updates=100)),
            dict(id='silent',name='student',path='/runs/three/student',last_event_time=now-10000),
        ])
        app.state.db.server_result('worker',True)
        runs={r['id']:r for r in client.get('/api/runs').json()}
        assert runs['done']['status']=='completed'
        assert runs['done']['state_time']==now-10
        assert runs['done']['last_event_time']==now-20
        assert runs['done']['latest_step']==100
        assert runs['incomplete']['status']=='state_error'
        assert runs['silent']['status']=='finished' and runs['silent']['state_time'] is None
        app.state.db.server_result('worker',False,error='offline')
        runs={r['id']:r for r in client.get('/api/runs').json()}
        assert runs['done']['status']=='offline' and runs['done']['last_known_status']=='completed'
        assert runs['incomplete']['last_known_status']=='state_error'


@pytest.mark.parametrize('stamp',[None,False,0,-1,'today',float('nan'),float('inf')])
def test_invalid_end_timestamps_are_not_exposed(tmp_path,stamp):
    config=Config((Server('worker','local',('/runs/*',)),),tmp_path/'cache')
    app=create_app(config,collect=False)
    with TestClient(app) as client:
        app.state.db.discover_runs('worker',[dict(id='r',name='r',path='/runs/r',last_event_time=10,
            execution=dict(status='COMPLETED',time=stamp))])
        app.state.db.server_result('worker',True)
        run=client.get('/api/runs').json()[0]
        assert run['status']=='completed' and run['state_time'] is None


def test_daily_completions_are_not_limited_by_preview_or_window(tmp_path):
    config = Config((Server('worker', 'local', ()),), tmp_path)
    app = create_app(config, collect=False)
    now = time.time()
    with TestClient(app) as client:
        db = app.state.db
        db.server_result('worker', True)
        db.discover_runs('worker', [
            dict(id=str(i), name='student', path=f'/r/{i}', last_event_time=now,
                 execution=dict(status='COMPLETED', time=now-age))
            for i, age in enumerate([20]*9 + [2*86400])
        ])
        for days, expected in [(1, 9), (7, 10)]:
            data = client.get(f'/api/dashboard?days={days}').json()
            assert len(data['runs']) == 6
            assert data['recent_counts']['completed'] == expected
            assert data['completed_24h'] == 9
