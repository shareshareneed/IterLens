import asyncio
import json
import os
from pathlib import Path
import subprocess
import time
import pytest
from fastapi.testclient import TestClient
from backend.run_config import parse_file,prepare_snapshot,fingerprint,compare_configs,redact_command,scrub
from backend.remote_config import capture,process_info
from backend.app import create_app
from backend.config import Config,Server,RunSource,load_config
from backend.collector import Collector


def sample(weight=1):
    return prepare_snapshot(dict(files=[dict(path='params/env.yaml',sha256=str(weight),raw=f'pair: !!python/tuple [1, 2]\nrewards:\n  gap:\n    weight: {weight}\napi_token: topsecret\nresume: /private/old/run/model.pt\n')],cmdline='python train.py --token "do not save" --epochs 1000',git={},environment={}))


def test_tolerant_loading_flatten_and_redaction(tmp_path):
    value,error=parse_file('config.yaml',('a: !!python/tuple [1, 2]\nb: !!python/object:missing.Class {x: 3}\nc: !!python/object/apply:os.system ["touch OWNED"]\n').replace('touch OWNED',f'touch {tmp_path/"OWNED"}'))
    assert error is None and value['a']==[1,2] and value['b']=={'x':3}
    assert not (tmp_path/'OWNED').exists()
    x=sample();assert x['flat']['rewards.gap.weight']==1 and x['flat']['api_token']=='***'
    assert 'topsecret' not in json.dumps(x) and 'do not save' not in json.dumps(x)
    assert x['resume']['resume']=='/private/old/run/model.pt'
    zero=prepare_snapshot({'files':[{'path':'args.json','raw':'{"load_checkpoint":0,"training_seed":11}','sha256':'zero'}]})
    assert zero['resume']['load_checkpoint']==0 and zero['seed']['training_seed']==11
    wrapped=prepare_snapshot({'files':[{'path':'FROZEN_CONFIG.json','raw':json.dumps({'config':{'seed':11,'teacher':{'width':32}},'teacher':'/model/teacher.pt','group':'V1'}),'sha256':'wrapper'}]})
    assert wrapped['flat']['teacher.width']==32 and wrapped['flat']['run_metadata.group']=='V1'
    assert wrapped['resume']['run_metadata.teacher']=='/model/teacher.pt'
    assert parse_file('c.toml','[algorithm]\nlr = 0.01')[0]['algorithm']['lr']==.01
    assert parse_file('x.pkl','malicious')[1]=='unsupported file type'
    failed=prepare_snapshot(dict(files=[dict(path='x.yaml',raw='bad: [broken',sha256='x')]))
    assert failed['files'][0]['raw']=='bad: [broken'
    secret_failed=prepare_snapshot(dict(files=[dict(path='x.yaml',raw='api_token: [broken-secret',sha256='x')]))
    assert 'broken-secret' not in json.dumps(secret_failed)
    recursive=parse_file('r.yaml','x: &x [*x]')[0];assert 'recursive' in str(recursive)
    shared=parse_file('s.yaml','base: &base {lr: 0.01}\ncopy: *base')[0]
    assert shared['copy']==shared['base']=={'lr':0.01}
    aliases='a0: &a0 {x: 1}\n'+''.join(f'a{i}: &a{i} {{p: *a{i-1}, q: *a{i-1}}}\n' for i in range(1,32))
    guarded=prepare_snapshot({'files':[{'path':'aliases.yaml','raw':aliases,'sha256':'aliases'}]})
    assert len(json.dumps(guarded))<10000000
    assert redact_command('--password \"multi\nline secret\"')=='***'
    assert redact_command('TOKEN=abc python t.py --api-key=abc --password "long value" --seed 11')=='TOKEN=*** python t.py --api-key=*** --password *** --seed 11'


def test_comparison_and_fingerprint():
    rows=compare_configs({'a':sample(.5),'b':sample(1)},['rewards.gap.*'])
    assert rows[0]['key']=='rewards.gap.weight' and rows[0]['different']
    assert rows[0]['values']=={'a':.5,'b':1}
    assert next(r for r in rows if r['key']=='pair')['different'] is False
    assert compare_configs({'a':sample(),'b':{'flat':{}}})[0]['present']['b'] is False
    assert fingerprint(sample())==fingerprint({**sample(),'environment':{'hostname':'different'}})


def test_remote_probe_bounded_and_injection_safe(tmp_path):
    root=tmp_path/'a space;$(touch OWNED)`x`'/"quote'run";root.mkdir(parents=True)
    (root/'params').mkdir();(root/'params/a.yaml').write_text('a: 2')
    (root.parent/'args.json').write_text('{"seed": 11}')
    (root/'FROZEN_CONFIG.json').write_text('{"config":{"seed":12}}')
    (root/'deep/one/two').mkdir(parents=True);(root/'deep/one/two/settings.toml').write_text('seed = 11')
    recursive=capture(dict(root=str(root),config_search_up=0,config_files_mode='replace',config_files=['deep/**/*.toml']))
    assert recursive['files'][0]['path']=='deep/one/two/settings.toml'
    (root/'config.pkl').write_bytes(b'never read pickle')
    (root/'big.yaml').write_text('x'*(1024*1024+1))
    for i in range(25):(root/f'custom{i}.json').write_text('{"x": 1}')
    result=capture(dict(root=str(root),config_search_up=1,config_files=['big.yaml','custom*.json','*.pkl']))
    assert any(row['path']=='../args.json' for row in result['files'])
    assert all(not row['path'].endswith('.pkl') for row in result['files'])
    assert sum('raw' in row for row in result['files'])<=20
    assert next(row for row in result['files'] if row['path']=='big.yaml')['summary_only']
    assert not (tmp_path/'OWNED').exists()
    (root/'STATUS.json').write_text(json.dumps({'pid':os.getpid()}))
    assert process_info(root)['pid']==os.getpid()
    assert capture(dict(root=str(root),config_files_mode='replace',config_files=['FROZEN_CONFIG.json'],config_search_up=0))['files'][0]['path']=='FROZEN_CONFIG.json'


def test_version_history_notes_and_api(tmp_path):
    app=create_app(Config((Server('mock','local',()),),tmp_path),collect=False);db=app.state.db
    db.discover_runs('mock',[dict(id='a',path='/run/a',name='a',last_event_time=time.time()),dict(id='b',path='/run/b',name='b',last_event_time=time.time())])
    assert db.save_config('a',sample(),now=100)==1
    assert db.save_config('a',sample(),now=200)==1
    assert db.save_config('a',{**sample(),'cmdline':None},now=201)==1
    assert not db.config_due('a','',now=250) and db.config_due('a','new-pid',now=250)
    assert db.config_due('a','',now=501)
    assert db.save_config('a',sample(2),now=300)==2
    db.save_config('b',sample(.5))
    with TestClient(app) as client:
        assert len(client.get('/api/runs/a/config').json()['versions'])==2
        assert client.get('/api/runs/a/config?version=1').json()['current']['flat']['rewards.gap.weight']==1
        rows=client.get('/api/compare/config?run_ids=a,b').json()['rows']
        assert next(r for r in rows if r['key']=='rewards.gap.weight')['values']==dict(a=2,b=.5)
        assert client.put('/api/runs/a/note',json={'text':'test','tags':['best']}).json()['tags']==['best']
        assert client.get('/api/runs/a/config').json()['note']['text']=='test'
        assert client.put('/api/runs/a/note',json=[]).status_code==422
        assert client.put('/api/runs/a/note',headers={'Origin':'https://other.test'},json={}).status_code==403
        assert client.get('/api/runs/missing/config').status_code==404
        assert client.get('/api/runs/a/config?version=99').status_code==404
    assert 'topsecret' not in (tmp_path/'monitor.sqlite3').read_bytes().decode(errors='ignore')


def test_collector_reads_parent_config_without_remote_writes(tmp_path):
    root=tmp_path/'run';root.mkdir();(root/'train.log').write_text('Learning iteration 1/2\nMean reward: 1\n')
    (tmp_path/'config.yaml').write_text('seed: 11\nsecret: hush\n')
    source=RunSource(str(root),source='textlog',mode='auto',config_search_up=1,summary_keys=('seed',))
    config=Config((Server('local','local',(str(root),),sources=(source,)),),tmp_path/'cache')
    app=create_app(config,collect=False)
    async def publish(_):pass
    collector=Collector(config,app.state.db,publish)
    async def collect():
        await collector.cycle(config.servers[0])
        await collector.config_task
    asyncio.run(collect())
    run=app.state.db.overview(config)['runs'][0];snapshot=app.state.db.config_history(run['id'])
    assert snapshot['current']['flat']['seed']==11 and run['config_summary']=={'seed':11}
    assert 'hush' not in json.dumps(snapshot)
    assert (tmp_path/'config.yaml').read_text().endswith('hush\n')


def test_process_fallback_git_and_safe_command(tmp_path, monkeypatch):
    import sys,uuid
    # A host-wide filter (e.g. Git LFS) intentionally disables the dirty-file probe.
    monkeypatch.setenv('GIT_CONFIG_NOSYSTEM', '1')
    monkeypatch.setenv('GIT_CONFIG_GLOBAL', os.devnull)
    monkeypatch.setenv('GIT_CONFIG_COUNT', '0')
    repo=tmp_path/'repo with spaces';repo.mkdir()
    subprocess.run(['git','init','-q',str(repo)],check=True)
    (repo/'tracked').write_text('initial')
    subprocess.run(['git','-C',str(repo),'add','tracked'],check=True)
    subprocess.run(['git','-C',str(repo),'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture commit'],check=True)
    (repo/'tracked').write_text('changed');(repo/'untracked').write_text('new')
    marker='config-probe-'+uuid.uuid4().hex
    child=subprocess.Popen([sys.executable,'-c','import time;time.sleep(10)',marker,'--token','fake command secret with spaces'])
    try:
        captured=capture(dict(root=str(tmp_path),config_search_up=0,config_files_mode='replace',config_files=[],cmdline_match=marker,git_repo=str(repo)))
        assert captured['process']['pid']==child.pid
        assert captured['git']['dirty_files']==2 and captured['git']['title']=='fixture commit'
        assert len(captured['git']['commit'])==40 and captured['git']['branch']
        automatic=capture(dict(root=str(repo),config_search_up=0,config_files_mode='replace',config_files=[]))
        assert automatic['git']['commit']==captured['git']['commit']
        assert captured['environment']['python']
        assert 'fake command secret with spaces' not in json.dumps(prepare_snapshot(captured))
        assert 'command secret' not in json.dumps(prepare_snapshot(captured))
        assert (repo/'tracked').read_text()=='changed'
    finally:child.terminate();child.wait(timeout=5)
