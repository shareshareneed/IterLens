"""Regressions reproduced during the production-readiness review."""
import asyncio
from contextlib import contextmanager
import json
import os
import random
import shlex
import subprocess
import sys
import threading

import pytest
from fastapi.testclient import TestClient
from tensorboard.summary.writer.event_file_writer import EventFileWriter

from backend.app import create_app
from backend.collector import Collector, blocking
from backend.config import Config, RunSource, Server
from backend.db import Database
from backend.parser import EventParser
from backend.remote_config import capture, process_info
from backend.sampling import downsample
from backend.text_parser import CSVParser
from backend.tests.test_core import event, setup_db


def test_configuration_redaction_has_no_legacy_bypass(tmp_path):
    async def collect():
        root=tmp_path/'run';root.mkdir()
        (root/'train.log').write_text('Learning iteration 1/2\nMean reward: 1\n')
        (root/'config.yaml').write_text('launch_command: "python train.py --token synthetic-private-value"\npair: !!python/tuple [1, 2]\n')
        source=RunSource(str(root),source='textlog',mode='auto',config_search_up=0)
        config=Config((Server('mock','local',(),sources=(source,)),),tmp_path/'cache')
        app=create_app(config,collect=False)
        async def publish(_):pass
        collector=Collector(config,app.state.db,publish)
        await collector.cycle(config.servers[0]);await collector.config_task
        return app
    app=asyncio.run(collect())
    with TestClient(app) as client:
        runs=client.get('/api/runs').json();rid=runs[0]['id']
        assert 'synthetic-private-value' not in json.dumps(runs)
        assert runs[0]['metadata']['hyperparameters']['config.yaml']['pair']==[1,2]
        assert 'synthetic-private-value' not in client.get(f'/api/runs/{rid}/config').text
        with app.state.db.connect() as con:
            assert 'synthetic-private-value' not in con.execute('SELECT metadata FROM runs').fetchone()[0]
            # Older rows are also scrubbed at the API boundary, without rewriting history.
            con.execute('UPDATE runs SET metadata=?',(json.dumps({'launch':'python train.py --token synthetic-private-value'}),))
        assert 'synthetic-private-value' not in client.get('/api/overview').text


def test_environment_probe_does_not_execute_target_startup_hooks(tmp_path):
    env=tmp_path/'env';marker=tmp_path/'executed'
    subprocess.run([sys.executable,'-m','venv','--without-pip',str(env)],check=True)
    site=next((env/'lib').glob('python*/site-packages'))
    (site/'probe.pth').write_text(f'import pathlib; pathlib.Path({str(marker)!r}).touch()\n')
    metadata=site/'torch-9.8.7.dist-info';metadata.mkdir()
    (metadata/'METADATA').write_text('Name: torch\nVersion: 9.8.7\n')
    child=subprocess.Popen([str(env/'bin/python'),'-S','-c','import time;time.sleep(30)'])
    try:
        snapshot=capture(dict(root=str(tmp_path),config_search_up=0,
                              process=process_info(tmp_path,execution={'pid':child.pid})))
        assert not marker.exists()
        assert snapshot['environment']['python']
        assert snapshot['environment']['torch']=='9.8.7'
    finally:
        child.terminate();child.wait(timeout=5)


def test_configuration_probe_does_not_execute_git_filters(tmp_path):
    marker=tmp_path/'executed'
    def git(*args):
        return subprocess.run(['git','-C',str(tmp_path),*args],capture_output=True,text=True,check=True)
    git('init','--quiet')
    script=f'import pathlib,sys;pathlib.Path({str(marker)!r}).touch();sys.stdout.write(sys.stdin.read())'
    git('config','filter.probe.clean',shlex.join([sys.executable,'-I','-S','-c',script]))
    (tmp_path/'.gitattributes').write_text('data filter=probe\n')
    data=tmp_path/'data';data.write_text('content\n')
    git('add','.gitattributes','data');marker.unlink(missing_ok=True)
    stat=data.stat();os.utime(data,ns=(stat.st_atime_ns,stat.st_mtime_ns+1000000000))
    snapshot=capture(dict(root=str(tmp_path),config_search_up=0))
    assert not marker.exists() and 'dirty_files' not in snapshot['git']


def test_discovery_and_config_probes_ignore_python_startup_environment(tmp_path,monkeypatch):
    marker=tmp_path/'executed'
    (tmp_path/'sitecustomize.py').write_text(f'from pathlib import Path;Path({str(marker)!r}).touch()\n')
    monkeypatch.setenv('PYTHONPATH',str(tmp_path))
    async def collect():
        root=tmp_path/'run';root.mkdir();(root/'train.log').write_text('Learning iteration 1\nMean reward: 1\n')
        (root/'config.yaml').write_text('seed: 11\n')
        source=RunSource(str(root),source='textlog',config_search_up=0)
        config=Config((Server('mock','local',(),sources=(source,)),),tmp_path/'cache')
        db=Database(config.cache_dir/'db')
        async def publish(_):pass
        collector=Collector(config,db,publish)
        await collector.cycle(config.servers[0]);await collector.config_task
        run=db.overview(config)['runs'][0]
        assert db.scalars(run['id'],'Mean reward','step')[0][:2]==[1,1]
        assert db.config_history(run['id'])['current']['flat']['seed']==11
    asyncio.run(collect())
    assert not marker.exists()


def test_csv_bad_rows_and_text_columns_do_not_block_new_data(tmp_path,caplog):
    _,db=setup_db(tmp_path);path=tmp_path/'progress.csv'
    path.write_text('step,reward,phase\n1,2.5,train\n2,bad-width\noops,7,private-row-content\n3,3.5,eval\n')
    assert CSVParser(db).parse('r',path.name,path)==2
    assert db.load_reader('r',path.name)['skipped_rows']==2
    assert 'private-row-content' not in caplog.text
    with path.open('a') as stream:stream.write('4,4.5,train\n')
    assert CSVParser(db).parse('r',path.name,path)==1
    assert CSVParser(db).parse('r',path.name,path)==0
    assert [row[:2] for row in db.scalars('r','reward','step')]==[[1,2.5],[3,3.5],[4,4.5]]
    assert db.load_reader('r',path.name)['offset']==path.stat().st_size


def test_cancellation_drains_writer_before_replacement(tmp_path,monkeypatch):
    async def scenario():
        _,db=setup_db(tmp_path);path=tmp_path/'progress.csv';path.write_text('step,reward\n1,1\n')
        ready=threading.Event();release=threading.Event();insert=db.insert_points
        def paused(*args,**kwargs):
            ready.set()
            assert release.wait(5)
            return insert(*args,**kwargs)
        monkeypatch.setattr(db,'insert_points',paused)
        task=asyncio.create_task(blocking(CSVParser(db).parse,'r',path.name,path))
        try:
            assert await asyncio.to_thread(ready.wait,3)
            task.cancel();await asyncio.sleep(.01)
            task.cancel();await asyncio.sleep(.01)
            assert not task.done()
            with path.open('a') as stream:stream.write('2,2\n')
        finally:release.set()
        with pytest.raises(asyncio.CancelledError):await task
        monkeypatch.setattr(db,'insert_points',insert)
        assert await blocking(CSVParser(db).parse,'r',path.name,path)==1
        assert db.load_reader('r',path.name)['offset']==path.stat().st_size
        with db.connect() as con:assert con.execute('SELECT COUNT(*) FROM points').fetchone()[0]==2
    asyncio.run(scenario())


@pytest.mark.parametrize('limit',[3,10,25])
def test_downsampling_never_connects_across_missing_data(limit):
    rng=random.Random(0)
    points=[[i,rng.uniform(-10,10),float(i)] for i in range(100)]
    for index in (7,8,50,78,95):points[index][1]=None
    result=downsample(points,limit)
    assert len(result)==limit and result[0]==points[0] and result[-1]==points[-1]
    assert any(row[1] is None for row in result)
    for left,right in zip(result,result[1:]):
        assert left[0]<right[0]
        if left[1] is not None and right[1] is not None:
            assert all(p[1] is not None for p in points[left[0]:right[0]+1])


def test_event_reader_batches_and_replays_failed_commits(tmp_path,monkeypatch):
    _,db=setup_db(tmp_path);writer=EventFileWriter(str(tmp_path/'events'))
    for index in range(12000):writer.add_event(event(index,index))
    writer.close();path=next((tmp_path/'events').glob('*tfevents*'));parser=EventParser(db)
    insert=db.insert_points;batch_sizes=[]
    def fail_second(run,source,rows):
        batch_sizes.append(len(rows))
        if len(batch_sizes)==2:raise OSError('synthetic commit failure')
        return insert(run,source,rows)
    monkeypatch.setattr(db,'insert_points',fail_second)
    with pytest.raises(OSError):parser.parse('r',path.name,path)
    assert not parser.readers and batch_sizes==[5000,5000]
    monkeypatch.setattr(db,'insert_points',insert)
    assert parser.parse('r',path.name,path)==7000
    assert parser.parse('r',path.name,path)==0
    assert len(db.scalars('r','train/reward','step'))==12000
    parser.retain(set());assert not parser.readers


def test_event_reader_count_is_bounded(tmp_path):
    _,db=setup_db(tmp_path);parser=EventParser(db)
    for index in range(140):
        path=tmp_path/str(index)
        path.touch()
        parser.parse('r',str(index),path)
    assert len(parser.readers)==128
    parser.retain({str(tmp_path/'139')});assert len(parser.readers)==1


def test_scalar_and_tag_caches_hit_and_invalidate(tmp_path,monkeypatch):
    _,db=setup_db(tmp_path);db.insert_points('r','file',[('reward',1,1,100)])
    original=db.read_points;calls=[]
    def counted(*args,**kwargs):calls.append(args);return original(*args,**kwargs)
    monkeypatch.setattr(db,'read_points',counted)
    first=db.sampled_scalars('r','reward','step',10)
    assert db.sampled_scalars('r','reward','step',10)==first and len(calls)==1
    aggregate=[];connect=db.connect
    @contextmanager
    def traced():
        with connect() as con:
            con.set_trace_callback(lambda sql:aggregate.append(sql) if 'FROM points' in sql and 'GROUP BY tag' in sql else None)
            yield con
    monkeypatch.setattr(db,'connect',traced)
    assert db.tags('r')==db.tags('r') and len(aggregate)==0
    db.insert_points('r','file',[('reward',2,2,101)])
    assert db.sampled_scalars('r','reward','step',10)['total']==2 and len(calls)==2
    assert db.tags('r')[0]['count']==2 and len(aggregate)==0
    db.clear_file('r','file')
    assert db.sampled_scalars('r','reward','step',10)['points']==[]
    assert db.tags('r')==[]
    points=[[i,float(i),float(i)] for i in range(100000)]
    monkeypatch.setattr(db,'read_points',lambda *_args,**_kw:(points,len(points)))
    for tag in ('one','two','three'):db.sampled_scalars('r',tag,'step',100000)
    assert db._cached_points<=200000


def test_slow_configuration_probe_does_not_block_scalars(tmp_path,monkeypatch):
    async def scenario():
        root=tmp_path/'run';root.mkdir();path=root/'train.log'
        path.write_text('Learning iteration 1\nMean reward: 1\n')
        source=RunSource(str(root),source='textlog')
        config=Config((Server('mock','local',(),sources=(source,)),),tmp_path/'cache')
        db=Database(config.cache_dir/'db');started=asyncio.Event();release=asyncio.Event();calls=[]
        async def publish(_):pass
        collector=Collector(config,db,publish)
        async def slow(*_):calls.append(1);started.set();await release.wait()
        monkeypatch.setattr(collector,'collect_configs',slow)
        try:
            await asyncio.wait_for(collector.cycle(config.servers[0]),3)
            assert started.is_set() and not collector.config_task.done()
            with path.open('a') as stream:stream.write('Learning iteration 2\nMean reward: 2\n')
            await collector.cycle(config.servers[0])
            assert len(calls)==1
            run=db.overview(config)['runs'][0]
            assert [row[:2] for row in db.scalars(run['id'],'Mean reward','step')]==[[1,1],[2,2]]
        finally:
            release.set();await collector.close()
    asyncio.run(scenario())


def test_one_failed_config_probe_does_not_discard_other_runs(tmp_path,monkeypatch):
    from backend import collector as module
    async def scenario():
        source=RunSource('/runs/*')
        config=Config((Server('mock','local',(),sources=(source,)),),tmp_path/'cache')
        db=Database(config.cache_dir/'db')
        rows=[dict(id=name,path='/runs/'+name,name=name,last_event_time=0,config_index=0) for name in ('bad','good')]
        db.discover_runs('mock',rows)
        async def publish(_):pass
        collector=Collector(config,db,publish)
        async def command(args,timeout,data):
            requests=json.loads(data);assert len(requests)==1
            request=requests[0]
            if request['id']=='bad':raise asyncio.TimeoutError()
            return json.dumps([dict(id='good',snapshot=dict(files=[],git={},environment={}))]).encode()
        monkeypatch.setattr(module,'command',command)
        await collector.collect_configs(config.servers[0],rows)
        assert db.config_history('bad')['current'] is None
        assert db.config_history('good')['current']['version']==1
    asyncio.run(scenario())
