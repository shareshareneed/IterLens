import asyncio
from dataclasses import replace
import inspect
import json
from pathlib import Path
import shlex
import subprocess
import sys
import time

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.cli import endpoint, main as cli_main, probe
from backend.collector import Collector, command, discovery_script, ssh_args
from backend.config import Config, RunSource, Server, load_config
from backend.db import Database
from backend.metadata import differences
from backend.metrics import normalize
from backend.plugins import Registry, registry_for
from backend.sniffer import sniff
from examples.generic.mock import generate


def test_detector_multiple_sources_frameworks_and_unknown(tmp_path):
    config=generate(tmp_path)
    assert sniff(tmp_path/'sb3')['framework']=='sb3'
    assert sniff(tmp_path/'rsl_console')['framework']=='rsl_rl'
    assert sniff(tmp_path/'rl_games')['framework']=='rl_games'
    root=tmp_path/'rsl_tensorboard'
    (root/'console.log').write_text('Learning iteration 1\nMean reward: 2\n')
    result=sniff(root, 'MuJoCo')
    assert {s['source'] for s in result['sources']}=={'textlog','tfevents'}
    assert all(0<s['confidence']<=1 for s in result['sources'])
    assert result['simulator']=='MuJoCo'
    missing=sniff(tmp_path/'missing');assert not missing['recognized'] and missing['suggestions']
    assert not sniff(tmp_path/'unrecognized')['recognized']
    assert sniff(tmp_path/'wandb_local')['sources'][0]['source']=='wandb'


def test_normalization_user_builtin_keyword_and_unknown():
    assert normalize('rollout/ep_rew_mean')['canonical_key']==normalize('Train/mean_reward')['canonical_key']=='reward.mean'
    assert normalize('rewards/step')['canonical_key']=='reward.mean'
    assert normalize('Reward / Total reward (mean)')['canonical_key']=='reward.mean'
    assert normalize('Episode / Total timesteps (mean)')['category']=='episode_length'
    assert normalize('Loss / Entropy loss')['category']=='entropy'
    assert normalize('Training/mean_reward')['source'].startswith('https://')
    rule=[dict(match='rollout/*',category='other',label='overridden')]
    assert normalize('rollout/ep_rew_mean',rule)['label']=='overridden'
    assert normalize('rollout/ep_rew_mean',rule)['category']=='other'
    assert normalize('ABC loss',[dict(match='re:^ABC',category='perf')])['category']=='perf'
    for tag,category in [('opaque_return','reward'),('survival','episode_length'),('custom_loss','loss'),
                         ('policy_entropy','entropy'),('fps','perf'),('std','noise'),('mean_kl','loss'),('quux','other')]:
        assert normalize(tag)['category']==category
    # Different reward components are not falsely treated as equivalent mean rewards.
    assert normalize('Reward/torque')['canonical_key']!='reward.mean'
    assert normalize('eval/mean_reward')['canonical_key']!='reward.mean'


def test_metadata_diff_optional_yaml_git_and_redaction(tmp_path):
    from backend.remote_config import capture
    from backend.run_config import prepare_snapshot
    (tmp_path/'params').mkdir();(tmp_path/'params/agent.yaml').write_text('batch: 32\napi_token: secret\n')
    (tmp_path/'config.yaml').write_text('broken: [')
    db=Database(tmp_path/'cache'/'db.sqlite3')
    db.discover_runs('mock',[dict(id='r',path=str(tmp_path),name='run',last_event_time=0)])
    snapshot=prepare_snapshot({**capture(dict(root=str(tmp_path),config_search_up=0)),'git':dict(commit='a'*40)})
    db.save_config('r',snapshot)
    with db.connect() as con:value=json.loads(con.execute('SELECT metadata FROM runs').fetchone()['metadata'])
    assert value['git_commit']=='a'*40
    assert value['hyperparameters']['params/agent.yaml']==dict(batch=32,api_token='***')
    assert 'config.yaml' not in value['hyperparameters']
    rows=differences({'a':{'batch':32,'lr':.01},'b':{'batch':64,'lr':.01}})
    assert len(rows)==1 and rows[0]['key']=='batch'
    assert differences({'a':{'x':None},'b':{}})[0]['present']=={'a':True,'b':False}


async def collect_once(cfg, db):
    async def publish(_):
        pass

    collector = Collector(cfg, db, publish)
    await collector.cycle(cfg.servers[0])
    # Finish configuration discovery before asyncio.run closes the subprocess pipes.
    await collector.config_task


def test_all_mock_sources_to_database_api_and_rules(tmp_path):
    cfg=load_config(generate(tmp_path))
    cfg=replace(cfg,metric_rules=({'match':'quux','category':'perf','label':'My diagnostic'},))
    app=create_app(cfg,collect=False)
    asyncio.run(collect_once(cfg, app.state.db))
    with TestClient(app) as client:
        rows=client.get('/api/runs').json();assert len(rows)==8
        for run in rows:
            tags=client.get(f"/api/runs/{run['id']}/tags").json()
            if run['name']=='unrecognized':
                assert run['status']=='unrecognized' and not tags
                assert run['metadata']['detection']['suggestions'];continue
            assert tags,run
            assert run['point_count']>0
            assert client.get(f"/api/runs/{run['id']}/scalars",params={'tag':tags[0]['tag']}).json()['points']
            if run['name']=='unknown_metric':
                assert tags[0]['category']=='perf' and tags[0]['label']=='My diagnostic'
                assert tags[0]['tag']=='quux'
            if run['name']=='sb3':assert run['latest_step']==200
        ids=[r['id'] for r in rows if r['name'] in ('sb3','rsl_tensorboard')]
        diff=client.get('/api/compare/metadata',params=[('run_id',x) for x in ids]).json()['differences']
        assert any(d['key'].endswith('batch_size') for d in diff)
        # Raw values / primary-key dedup stay unchanged after re-collection.
        before = {r['id']: r['point_count'] for r in rows}
        asyncio.run(collect_once(cfg, app.state.db))
        assert {r['id']:r['point_count'] for r in client.get('/api/runs').json()}==before
    db=app.state.db
    with db.connect() as con:
        row=con.execute("SELECT * FROM metric_descriptors WHERE tag='quux'").fetchone()
        assert row['category']=='perf'


@pytest.mark.parametrize('name',["with spaces", "a'quote", 'a;touch OWNED', 'a$(touch OWNED)', 'a`touch OWNED`', 'a"quote'])
def test_shell_paths_are_data_not_code(tmp_path,name):
    root=tmp_path/name;root.mkdir();(root/'train.log').write_text('Learning iteration 1\nMean reward: 2\n')
    async def run():
        cfg=Config((Server('local','local',(str(root),),sources=(RunSource(str(root),source='textlog',mode='auto'),)),),tmp_path/'cache')
        db=Database(cfg.cache_dir/'db.sqlite3')
        collector=Collector(cfg,db,lambda _:None)
        value=await collector.discover(cfg.servers[0]);assert value['runs'][0]['path']==str(root)
        # Execute the exact quoting convention through a real shell, using argv/stdin for paths.
        code='import json,sys;from pathlib import Path;r=json.load(sys.stdin);print(Path(r["path"]).name)'
        out=await command(['sh','-c',shlex.join([sys.executable,'-c',code])],5,json.dumps({'path':str(root)}).encode())
        assert out.decode().strip()==name
    asyncio.run(run());assert not (tmp_path/'OWNED').exists();assert not Path('OWNED').exists()


def test_cli_confirmation_is_required(tmp_path,monkeypatch,capsys):
    root=tmp_path/'source';root.mkdir();(root/'metrics.jsonl').write_text('{"step":1,"quux":2}\n')
    cfg=tmp_path/'config.yaml'
    monkeypatch.setattr(sys.stdin,'isatty',lambda:False)
    cli_main(['add',str(root),'--config',str(cfg)])
    assert not cfg.exists() and 'Preview only' in capsys.readouterr().out
    cli_main(['add',str(root),'--config',str(cfg),'--yes'])
    assert load_config(cfg).servers[0].sources[0].source=='jsonl'
    assert endpoint('user@host:/a b;$(echo x)')==('user@host','/a b;$(echo x)')
    with pytest.raises(ValueError):endpoint('host;touch bad:/run')


def test_token_guards_api_static_docs_and_cookie_sse(tmp_path):
    config=Config((),tmp_path,auth_token='test-secret')
    frontend = tmp_path / 'dist'
    frontend.mkdir()
    (frontend / 'index.html').write_text('test shell')
    with TestClient(create_app(config,collect=False,frontend_dir=frontend)) as client:
        assert client.get('/api/health').status_code==401
        assert client.get('/',follow_redirects=False).status_code==303
        assert client.get('/docs',follow_redirects=False).status_code==303
        assert client.get('/api/health',headers={'Authorization':'Bearer test-secret'}).status_code==200
        assert client.post('/api/login',json={'token':'wrong'}).status_code==401
        response=client.post('/api/login',json={'token':'test-secret'})
        assert response.status_code==200 and 'HttpOnly' in response.headers['set-cookie']
        assert 'test-secret' not in response.headers['set-cookie']
        assert client.get('/api/overview').status_code==200
        assert client.get('/').text=='test shell'
        assert client.get('/api/compare/metadata').status_code==200


def test_plugin_parser_metric_and_extra_page(tmp_path):
    from backend.parser import make_parser
    registry=Registry();registry.register_parser('custom',lambda db:('custom-parser',db))
    registry.register_metrics(lambda tag: dict(canonical_key='custom.x',category='other',label='X') if tag=='x' else None)
    registry.register_page('extra',lambda db,rid:dict(run=rid))
    assert make_parser(None,'custom',registry=registry)==('custom-parser',None)
    assert normalize('x',plugin_rules=registry.metric_rules)['canonical_key']=='custom.x'
    assert normalize('x',[dict(match='x',category='perf')],registry.metric_rules)['category']=='perf'
    assert registry.page_providers['extra'](None,'r')=={'run':'r'}




def test_remote_probe_and_rsync_never_interpolate_paths(tmp_path,monkeypatch):
    from backend import cli, collector as module
    dangerous="/tmp/with space ' quote;$(touch OWNED)`touch OWNED`"
    calls=[]
    async def fake(args,timeout,data=None):
        calls.append((args,data))
        if args[0]=='rsync':return b''
        assert dangerous not in args[-1]
        assert json.loads(data)['path']==dangerous
        # Emulate the remote shell parsing only the trusted quoted Python program.
        program=shlex.split(args[-1]);assert program[:5]==['python3','-I','-S','-B','-c']
        result=subprocess.run([sys.executable,*program[1:]],input=data,capture_output=True,check=True)
        return result.stdout
    monkeypatch.setattr(cli,'command',fake)
    async def scenario():
        value=await cli.probe('user@host',dangerous,2222)
        assert not value['recognized']
        monkeypatch.setattr(module,'command',fake)
        server=Server('remote','user@host',(dangerous,),2222)
        cfg=Config((server,),tmp_path/'cache')
        instance=Collector(cfg,Database(tmp_path/'db.sqlite3'),lambda _:None)
        await instance.sync(server,dangerous,tmp_path,[dict(path='train.log',size=1)],'textlog')
        args,_=calls[-1]
        assert args[0]=='rsync' and '--protect-args' in args
        assert 'user@host:'+dangerous+'/' in args
    asyncio.run(scenario());assert not Path('OWNED').exists()


def test_unknown_csv_and_text_metrics_are_retained(tmp_path):
    from backend.text_parser import CSVParser,TextLogParser,JSONLParser
    db=Database(tmp_path/'db.sqlite3');db.discover_runs('x',[dict(id='r',path='/r',name='r',last_event_time=None)])
    csv=tmp_path/'metrics.csv';csv.write_text('step,quux\n1,3\n')
    assert CSVParser(db).parse('r','csv',csv)==1
    text=tmp_path/'metrics.log';text.write_text('iteration: 2\nblorple: 4\n')
    assert TextLogParser(db,mode='auto').parse('r','text',text)>=1
    assert db.scalars('r','blorple','step')[0][:2]==[2,4]
    assert all(t['category']=='other' for t in db.tags('r') if t['tag'] in ('quux','blorple'))


def test_same_directory_sources_and_literal_brackets(tmp_path):
    root=tmp_path/'run [1]';root.mkdir()
    (root/'console.TXT').write_text('iteration: 1\nquux: 7\n')
    (root/'metrics.JSONL').write_text('{"step":1,"another":3}\n')
    source=RunSource(str(root),source='auto',literal_path=True)
    server=Server('local','local',(),sources=(source,))
    cfg=Config((server,),tmp_path/'cache');db=Database(tmp_path/'db.sqlite3')
    asyncio.run(collect_once(cfg, db))
    runs=db.overview(cfg)['runs']
    assert len(runs)==2 and {r['source_type'] for r in runs}=={'textlog','jsonl'}
    assert all(r['point_count']>0 for r in runs)




def test_metadata_rules_reload_preserves_raw_points(tmp_path):
    db=Database(tmp_path/'db.sqlite3')
    cfg=Config((),tmp_path)
    db.register(cfg);db.discover_runs('x',[dict(id='r',path='/r',name='r',last_event_time=None)])
    db.insert_points('r','events',[('quux',1,3,100)])
    assert db.tags('r')[0]['category']=='other'
    db.register(replace(cfg,metric_rules=({'match':'quux','category':'reward','label':'New'},)))
    assert db.tags('r')[0]['label']=='New' and db.tags('r')[0]['category']=='reward'
    assert db.scalars('r','quux','step')==[[1,3,100]]


def test_missing_literal_directory_is_visible_as_unrecognized(tmp_path):
    source=RunSource(str(tmp_path/'missing'),source='unrecognized',literal_path=True)
    server=Server('local','local',(),sources=(source,))
    cfg=Config((server,),tmp_path/'cache');db=Database(tmp_path/'db.sqlite3')
    asyncio.run(collect_once(cfg, db))
    run=db.overview(cfg)['runs'][0]
    assert run['status']=='unrecognized' and run['metadata']['detection']['suggestions']
