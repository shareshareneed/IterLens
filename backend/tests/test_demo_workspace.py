import time
import pytest
from fastapi.testclient import TestClient

from backend.demo_workspace import create_demo_app, fixture


def test_demo_covers_resources_history_curriculum_and_config(tmp_path):
    app = create_demo_app(tmp_path/'demo', points=40)
    with TestClient(app) as client:
        view = client.get('/api/overview').json()
        assert view['demo'] is True
        catalog = [r for r in client.get('/api/models').json()['runs'] if r.get('screens')]
        assert sum(len(r['screens']) for r in catalog) == 4
        short = client.get('/api/models?summary=true').json()
        assert short['omitted'] == 0
        assert all('screens' not in r for r in short['runs'])
        assert {r['id'] for r in short['runs'] if r['indexed']} == {r['id'] for r in catalog}
        assert len({s['protocol'] for r in catalog for s in r['screens'].values()}) == 1
        assert client.get('/api/ui-config').json()['privacy_default'] is True
        servers = {s['name']: s for s in view['servers']}
        assert len(servers['demo-atlas']['gpus']) == 2
        assert servers['demo-retired']['hidden'] and not servers['demo-retired']['online']
        runs = {r['name']: r for r in view['runs']}
        assert len(runs) == 4
        assert runs['policy_baseline']['status'] == 'running'
        assert runs['completed_reference']['status'] != 'running'
        assert runs['retired_policy']['status'] == 'offline'
        ids = [runs[n]['id'] for n in ('policy_baseline','policy_candidate')]
        for rid in ids:
            tags = client.get(f'/api/runs/{rid}/tags').json()
            assert any(t.get('curriculum') for t in tags)
            snapshot = client.get(f'/api/runs/{rid}/config').json()['current']
            assert snapshot['flat']['api_token'] == '***'
            assert snapshot['files'][0]['size'] > 0
            assert 'synthetic-secret' not in str(snapshot)
            assert snapshot['environment']['hostname'] == 'demo-worker.example'
        rows = client.get('/api/compare/config',params={'run_ids':','.join(ids)}).json()['rows']
        assert next(r for r in rows if r['key']=='algorithm.learning_rate')['different']
        assert next(r for r in rows if r['key']=='num_envs')['different']
        assert client.get('/api/runs/'+ids[0]+'/scalars',params={'tag':'Mean reward'}).json()['points']


def test_demo_appends_within_polling_cycle(tmp_path):
    with TestClient(create_demo_app(tmp_path/'demo',points=10)) as client:
        before = next(r for r in client.get('/api/runs').json() if r['name']=='policy_baseline')
        deadline = time.monotonic()+6
        while time.monotonic()<deadline:
            after = next(r for r in client.get('/api/runs').json() if r['id']==before['id'])
            if after['latest_step']>before['latest_step']:
                break
            time.sleep(.05)
        assert after['latest_step']>before['latest_step']


def test_demo_refuses_non_demo_directory(tmp_path):
    original=tmp_path/'important.txt';original.write_text('keep')
    with pytest.raises(ValueError,match='fresh demo directory'):
        fixture(tmp_path,10)
    assert original.read_text()=='keep'
