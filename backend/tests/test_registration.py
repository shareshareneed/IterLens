import time

from fastapi.testclient import TestClient
import pytest
import yaml

from backend.app import create_app
from backend.config import load_config
from backend.register import register
from backend.register import main as register_main


def test_registration_is_idempotent_and_keeps_existing_config(tmp_path):
    path=tmp_path/'config.yaml'
    path.write_text('servers:\n- name: a\n  ssh_host: local\n  runs:\n  - path: /runs/a\ncache_dir: ./cache\n')
    source=dict(path='/runs/b',source='textlog',mode='auto')
    first=register(path,'new-alias','local',None,[source])
    snapshot=path.read_bytes()
    assert register(path,'new-alias','local',None,[source])==first
    assert path.read_bytes()==snapshot
    config=load_config(path)
    assert len(config.servers)==1 and config.servers[0].name=='a'
    assert len(config.servers[0].run_sources)==2 and config.cache_dir==tmp_path/'cache'
    with pytest.raises(ValueError):register(path,'a','other',None,[source])
    with pytest.raises(ValueError):register(path,'bad','-oBadHost',None,[source])
    assert path.read_bytes()==snapshot


def test_registration_cli_preserves_curriculum_pattern(tmp_path,monkeypatch):
    path=tmp_path/'config.yaml'
    path.write_text('servers: []\ncache_dir: ./cache\n')
    pattern=r'^Course/(?P<terrain>[^/]+)/(?:LV(?P<level>\d+)|mean)$'
    monkeypatch.setattr('sys.argv',['register','--config',str(path),'--name','a',
                                  '--ssh-host','local','--path','/runs/a',
                                  '--curriculum-pattern',pattern])
    register_main()
    source=load_config(path).servers[0].run_sources[0]
    assert source.curriculum=={'tag_pattern':pattern}
    assert 'checkpoint_enabled' not in source.curriculum


def test_hot_registration_and_bad_config_recovery(tmp_path):
    paths=[]
    for name in ('a','b'):
        root=tmp_path/name;root.mkdir()
        (root/'train.log').write_text('Learning iteration 1/20\nMean reward: 2\n')
        paths.append(root)
    config_path=tmp_path/'config.yaml'
    source=lambda path:dict(path=str(path),source='textlog',mode='auto')
    raw=dict(servers=[dict(name='a',ssh_host='local',runs=[source(str(paths[0])+'*')])],cache_dir='./cache',poll_interval_sec=.05)
    config_path.write_text(yaml.safe_dump(raw))
    app=create_app(load_config(config_path),config_file=config_path)

    def wait_for(client,condition):
        end=time.monotonic()+5
        while time.monotonic()<end:
            result=client.get('/api/overview').json()
            if condition(result):return result
            time.sleep(.05)
        raise AssertionError(result)

    with TestClient(app) as client:
        first=wait_for(client,lambda data:len(data['runs'])==1 and data['runs'][0]['point_count']==1)
        register(config_path,'b','localhost',22,[source(paths[1])])
        # Use local transport for the second mock without an SSH daemon.
        updated=yaml.safe_load(config_path.read_text());updated['servers'][1]['ssh_host']='local'
        config_path.write_text(yaml.safe_dump(updated))
        result=wait_for(client,lambda data:len(data['runs'])==2 and all(r['point_count']==1 for r in data['runs']))
        assert result['runs'][0]['id']==first['runs'][0]['id']
        extra=tmp_path/'a_new_experiment';extra.mkdir()
        (extra/'train.log').write_text('Learning iteration 2/20\nMean reward: 3\n')
        wait_for(client,lambda data:len(data['runs'])==3 and all(r['point_count']==1 for r in data['runs']))
        valid=config_path.read_text()
        config_path.write_text('servers: [broken yaml')
        time.sleep(.15)
        assert len(client.get('/api/servers').json())==2
        config_path.write_text(valid)
        result=wait_for(client,lambda data:all(s['online'] for s in data['servers']))
        assert all(r['point_count']==1 for r in result['runs'])


def test_future_run_keeps_later_registered_curriculum_without_restart(tmp_path):
    root = tmp_path/'project'/'student'
    config_path = tmp_path/'config.yaml'
    raw = dict(servers=[dict(name='local', ssh_host='local', runs=[
        dict(path=str(tmp_path/'*'/'student'), source='csv')])],
        cache_dir='./cache', poll_interval_sec=.05)
    config_path.write_text(yaml.safe_dump(raw))
    app = create_app(load_config(config_path), config_file=config_path)
    with TestClient(app) as client:
        assert client.get('/api/overview').json()['runs'] == []
        register(config_path, 'local', 'local', None, [dict(
            path=str(root), source='csv', log_glob='progress.csv',
            curriculum=dict(tag_pattern=r'^course/(?P<terrain>[^/]+)/level_mean$'))])
        root.mkdir(parents=True)
        (root/'progress.csv').write_text('step,course/gap/level_mean\n1,3\n2,4\n')
        deadline = time.monotonic()+5
        while time.monotonic() < deadline:
            runs = client.get('/api/overview').json()['runs']
            if len(runs) == 1 and runs[0].get('curriculum') and runs[0]['point_count'] == 2:
                break
            time.sleep(.05)
        else:
            raise AssertionError(runs)
        run = runs[0]
        tags = client.get(f'/api/runs/{run["id"]}/tags').json()
        assert tags[0]['curriculum']['terrain'] == 'gap'
        points = client.get(f'/api/runs/{run["id"]}/scalars', params=dict(tag=tags[0]['tag'])).json()
        assert points['points'][-1][1] == 4
