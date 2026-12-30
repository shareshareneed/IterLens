import time

import pytest
from fastapi.testclient import TestClient

from backend.analytics import analysis, describe
from backend.app import create_app
from backend.config import Config, Server


@pytest.fixture
def client(tmp_path):
    app = create_app(Config((Server('worker', 'local', ('/runs/*',)),), tmp_path / 'cache'), collect=False)
    with TestClient(app) as session:
        db = app.state.db
        db.discover_runs(
            'worker',
            [
                dict(
                    id='r',
                    name='teacher_mixed',
                    path='/runs/trial/teacher_mixed',
                    last_event_time=time.time(),
                ),
                dict(
                    id='q',
                    name='paused',
                    path='/runs/q',
                    last_event_time=time.time(),
                    execution=dict(status='PAUSED', time=time.time()),
                ),
            ],
        )
        db.server_result('worker', True, host={'available_gib': 12, 'disk_gib': 128})
        yield session


def test_unsampled_stats_and_export(client):
    db = client.app.state.db
    now = time.time()
    tag = 'Train/mean_reward'
    db.insert_points('r', 'events', [(tag, i, float(i % 7), now - 6250 + i) for i in range(1779, 6251)])

    def read(limit):
        result = client.get(
            '/api/runs/r/scalars', params=dict(tag=tag, retention=0.6, max_points=limit, end=6250)
        )
        assert result.status_code == 200
        return result.json()

    short, full = read(2000), read(10000)
    assert short['stats'] == full['stats']
    assert short['stats']['previous'] == 6249 % 7
    assert short['stats']['n'] == 6250 - 1779 + 1
    assert len(short['smooth']) == len(short['points'])
    prev = None
    for _, v, _ in full['points']:
        prev = v if prev is None else prev * 0.6 + v * 0.4
    assert short['smooth'][-1] == pytest.approx(prev)
    assert (
        len(
            client.get(
                '/api/runs/r/samples.csv', params=dict(tag=tag, start=6248, end=6250)
            ).text.splitlines()
        )
        == 4
    )
    assert client.get('/api/runs/r/scalars', params=dict(tag=tag, retention=1)).status_code == 422
    assert client.get('/api/runs/r/scalars', params=dict(tag=tag, start=4, end=3)).status_code == 422
    assert 'stats' not in client.get('/api/runs/r/scalars', params=dict(tag=tag)).json()
    assert client.get('/api/run-selection?id=r').json()[0]['origin']['step'] == 1779
    today = client.get('/api/digest').json()['rows'][0]
    assert today['avg'] == pytest.approx(full['stats']['avg500'])
    assert today['prior'] == pytest.approx(full['stats']['prior500'])


def test_gaps_rolling_and_prior():
    rows = [[i, float(i), i * 2] for i in range(1000)]
    s = describe(rows)
    assert s['slope'] == 1 and s['avg100'] == 949.5 and s['prior500'] == 249.5
    assert s['relative'] == pytest.approx(100 * 500 / 249.5)
    assert s['peakStep'] == 999 and s['peak500'] == 749.5
    rows[780][1] = None
    result = analysis(rows, [rows[0], rows[780], rows[781]], 2, 0.6)
    assert result['stats']['slope'] == 0.5 and result['stats']['avg500'] is None
    assert result['smooth'] == [0, None, 781]
    assert describe([]) is None


def test_history_health_and_attention(client):
    dash = client.get('/api/dashboard').json()
    assert 'q' in [r['id'] for r in dash['attention']]
    assert client.get('/api/resources?server=worker').json()[0]['available_gib'] == 12
    assert client.get('/api/resources?server=worker&hours=169').status_code == 422
    assert client.get('/api/resources?server=unknown').status_code == 404
    assert client.get('/api/runs/r/levels').json() == {}
    assert client.get('/api/runs/r/lab').json()['parents'] == []
    assert client.get('/api/runs/missing/lab').status_code == 404


def test_runtime_lag_and_no_invented_eta(client):
    db = client.app.state.db
    now = time.time()
    tag = 'Train/mean_reward'
    db.insert_points(
        'r',
        'scalars',
        [(tag, i, 1.0, now - 50 - 2 * (100 - i)) for i in range(101)],
        metadata=dict(iteration=123, total_iterations=300),
    )
    summary = client.get('/api/dashboard').json()['runs'][0]['pulse']
    assert summary['seconds'] == 2 and summary['finish'] == pytest.approx(now + 354, abs=3, rel=0)
    db.insert_points(
        'r', 'scalars', [(tag, 101, 2.0, now - 48)], metadata=dict(iteration=260, total_iterations=300)
    )
    assert 'finish' not in client.get('/api/dashboard').json()['runs'][0]['pulse']


def test_no_implied_zero_or_misaligned_course(client):
    db = client.app.state.db
    db.discover_runs(
        'worker',
        [
            dict(
                id='r',
                name='training',
                path='/runs/r',
                last_event_time=time.time(),
                settings={'curriculum': {'tag_pattern': r'^Course/(?P<terrain>[^/]+)/L(?P<level>\d+)$'}},
            )
        ],
    )
    now = time.time()
    db.insert_points(
        'r',
        's',
        [
            ('Course/pit/L0', 1000, 4.0, now),
            ('Course/pit/L1', 1000, 5.0, now),
            ('Course/pit/L0', 500, 2.0, now - 500),
            ('Course/pit/L1', 1100, 9.0, now + 100),
        ],
    )
    data = client.get('/api/runs/r/levels').json()['pit']
    assert data['step'] == 1000 and data['counts'] == {'0': 4, '1': 5}
    assert data['prior'] == {'0': 2}

def test_disk_forecast_does_not_cross_discontinuities():
    from backend.analytics import disk_forecast
    series = [(60-i, dict(disk_gib=12 + 0.1*i, disk_device='A', disk_root='/data')) for i in range(61)]
    forecast = disk_forecast(series)
    assert forecast['disk_rate'] == pytest.approx(6)
    assert forecast['disk_hours'] == pytest.approx(2)
    for part in (series[:10], series[:5]+series[18:], [(m, dict(s, disk_gib=12)) for m,s in series],
                 [(m, dict(s, disk_device='B' if m < 50 else 'A')) for m,s in series],
                 [(m, dict(s, disk_gib=s['disk_gib']+10 if m > 45 else s['disk_gib'])) for m,s in series]):
        assert 'disk_hours' not in disk_forecast(part)


def test_analysis_opt_in(client):
    assert client.get('/api/runs/r/levels?analysis=true').json() == {'levels':{}, 'skills':[]}
    assert client.get('/api/runs/missing/levels?analysis=true').status_code == 404


def test_focus_only_returns_requested_latest_values(client):
    db = client.app.state.db
    db.insert_points('r', 'events', [('loss', 7, 0.25, time.time()), ('extra', 3, 4, time.time())])
    assert client.get('/api/runs/r/focus?tag=loss&tag=missing').json() == {'loss': {'step': 7, 'value': 0.25}}
    assert client.get('/api/runs/r/focus', params={'tag': ['x']*13}).status_code == 422
    assert client.get('/api/runs/r/focus?tag=').status_code == 422


def test_budget_pace_uses_elapsed_steps_and_excludes_pauses(client):
    db = client.app.state.db
    def pace():
        return client.get('/api/runs/r/lab').json().get('pace')
    tag = 'Train/mean_reward'
    db.insert_points('r', 'a', [(tag, i * 2, 1, 100 + 3 * i) for i in range(100)])
    assert pace() is None
    db.insert_points('r', 'b', [(tag, 200, 1, 400)])
    assert pace() == dict(tag=tag, step=200, seconds=1.5)
    db.insert_points('r', 'c', [(tag, 202, 1, 1000)])
    assert pace() is None


def test_study_revisions_and_catalog(client):
    path = '/api/runs/r/study'
    draft = dict(revision=0, objective='test error', targets=['A', 'A','B'], keep=[2,1])
    for patch in [dict(revision=True), dict(keep=[True]), dict(targets=[1]),
                  dict(outcome='unknown'),dict(conclusion='c'*1001),dict(private='x')]:
        assert client.put(path,json={**draft,**patch}).status_code==422
    assert client.put(path,json=draft,headers={'Origin':'http://other.example'}).status_code==403
    assert client.put('/api/runs/not-here/study',json=draft).status_code==404
    assert client.put(path,content=b'a'*65537).status_code==413
    assert client.put('/api/runs/r/note',json=dict(text='validation note',tags=[])).status_code==200
    assert client.put(path,json=draft).json()['revision']==1
    assert client.put(path,json=draft).status_code==409
    r = client.get('/api/runs/r/lab').json()['study']
    assert r['targets']==['A','B'] and r['keep']==[1,2]
    result=client.get('/api/models').json()
    item = next(x for x in result['runs'] if x['id']=='r')
    assert item['study']==r and item['description']=='validation note'
    assert not any('screens' in x for x in result['runs'])
    assert client.put(path,json=dict(revision=1,conclusion='done')).json()['revision']==2


def test_selection_goals_are_separate_and_revision_checked(client):
    path = '/api/runs/r/study'
    metric = dict(name='loss', lower=True, limit=0.2, drop=0)
    goal = dict(name='reduce loss', protocol='dev', source='local', panel='a'*64,
                task='', baseline='other@20', minimum=2, metrics=[metric])
    for invalid in [None, [None], [goal, goal], [dict(goal, baseline='')], [dict(goal, minimum=True)],
                    [dict(goal, panel='other')], [dict(goal, task='all')], [dict(goal, metrics=[])],
                    [dict(goal, metrics=[metric, metric])], [dict(goal, metrics=[dict(metric, drop=-1)])],
                    [dict(goal, metrics=[dict(metric, limit=True)])], [dict(goal, scores=[])]]:
        assert client.put(path, json=dict(revision=0, goals=invalid)).status_code == 422
    assert client.put(path, json=dict(revision=0, goals=[goal], keep=[])).status_code == 422
    first = client.put(path, json=dict(revision=0, goals=[goal])).json()
    assert first['revision'] == 1 and 'targets' not in first
    assert client.put(path, json=dict(revision=0, goals=[])).status_code == 409
    note = dict(revision=1, objective='maintain accuracy', keep=[20], targets=['x'])
    assert client.put(path, json=note).json()['goals'] == [goal]
    changed = client.put(path, json=dict(revision=2, goals=[goal, dict(goal, name='second')])).json()
    assert changed['keep'] == [20] and changed['targets'] == ['x']
    assert next(r for r in client.get('/api/models').json()['runs'] if r['id']=='r')['study'] == changed
    assert client.put(path, json=dict(revision=3, goals=[])).json()['objective'] == note['objective']
    assert client.get('/api/runs/r/lab').json()['study']['goals'] == []
