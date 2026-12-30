import asyncio
import json
import time

import pytest

from backend.collector import Collector
from backend.config import Config,RunSource,Server,curriculum_tag,load_config
from backend.db import Database
from backend.text_parser import TextLogParser,duration_seconds


def test_auto_scalars_incremental_and_partial(tmp_path):
    db=Database(tmp_path/'db.sqlite3');db.discover_runs('mock',[dict(id='r',path='/r',name='r',last_event_time=None)])
    path=tmp_path/'train.log'
    path.write_text('\x1b[1mLearning iteration 12/6000\x1b[0m\nMean reward: -1.25e+1\n'
                    'Mean episode length: 42\nMean behavior loss: 1.10e-2\nReward/track_lin_vel_xy_exp: +1.44\n'
                    'Steps per second: 12772\n-------------------\nnot a metric\nMean warmup loss: 0.')
    parser=TextLogParser(db,mode='auto')
    assert parser.parse('r','train.log',path)==5
    assert db.scalars('r','Mean reward','step')[0][:2]==[12,-12.5]
    assert db.scalars('r','Reward/track_lin_vel_xy_exp','step')[0][:2]==[12,1.44]
    with path.open('a') as f:f.write('003\nLearning iteration 13/6000\nMean reward: -2e-2\n')
    assert TextLogParser(db,mode='auto').parse('r','train.log',path)==2
    assert parser.parse('r','train.log',path)==0
    assert db.scalars('r','Mean warmup loss','step')[0][:2]==[12,.003]
    path.write_text('Learning iteration 1/10\nMean reward: 2\n')
    assert parser.parse('r','train.log',path)==1
    assert db.load_reader('r','train.log')['metadata']['total_iterations']==10


def test_eta_and_elapsed_are_metadata_not_curves(tmp_path):
    assert duration_seconds('01:02:03')==3723
    assert duration_seconds('1 day, 02:03:04')==93784
    assert duration_seconds('02:30')==150
    assert duration_seconds('N/A') is None
    db=Database(tmp_path/'db.sqlite3');db.discover_runs('mock',[dict(id='r',path='/r',name='r',last_event_time=None)])
    path=tmp_path/'train.log';path.write_text('Learning iteration 5382/6000\nETA: 0:25:00\nTime elapsed: 2:30:10\nIteration time: 2.42s <2.20s + 0.22s>\n')
    assert TextLogParser(db,mode='auto').parse('r','train.log',path)==0
    with db.connect() as con:meta=json.loads(con.execute('SELECT metadata FROM runs WHERE id="r"').fetchone()[0])
    assert meta['iteration']==5382 and meta['total_iterations']==6000
    assert (meta['eta_seconds'],meta['elapsed_seconds'],meta['iteration_seconds'])==(1500,9010,2.42)
    assert db.tags('r')==[]


def test_hidden_server_persists_and_reconnect_preserves_history(tmp_path,monkeypatch):
    async def scenario():
        root=tmp_path/'remote';root.mkdir();log=root/'train.log';log.write_text('Learning iteration 1/20\nMean reward: 2\n')
        source=RunSource(str(root),source='textlog',log_glob='train.log',mode='auto')
        server=Server('mock','local',(str(root),),sources=(source,));config=Config((server,),tmp_path/'cache')
        db=Database(config.cache_dir/'db.sqlite3');db.register(config)
        async def publish(_):pass
        collector=Collector(config,db,publish);await collector.cycle(server)
        run=db.overview(config)['runs'][0];run_id=run['id'];cache=config.cache_dir/'mock'/run_id/'train.log'
        assert db.remove_server('mock')
        assert Database(db.path).server_ui_state('mock')['removed_at'] is not None
        await collector.cycle(server)
        assert cache.stat().st_size==0 and db.overview(config)['servers'][0]['hidden']
        assert db.scalars(run_id,'Mean reward','step')[0][:2]==[1,2]
        db.server_result('mock',False,error='temporary offline')
        with db.connect() as con:con.execute('UPDATE servers SET offline_since=? WHERE name="mock"',(time.time()-7*3600,))
        assert db.overview(config)['servers'][0]['hidden']
        assert db.overview(config)['runs'][0]['server_hidden']
        with log.open('a') as f:f.write('Learning iteration 2/20\nMean reward: 3\n')
        await collector.cycle(server)
        assert not db.overview(config)['servers'][0]['hidden']
        assert db.server_ui_state('mock')['removed_at'] is None
        assert [p[:2] for p in db.scalars(run_id,'Mean reward','step')]==[[1,2],[2,3]]
        assert cache.read_bytes()==log.read_bytes()
        db.server_result('mock',False)
        with db.connect() as con:con.execute('UPDATE servers SET offline_since=? WHERE name="mock"',(time.time()-7*3600,))
        assert db.overview(config)['servers'][0]['hidden_reason']=='offline_timeout'
        db.server_result('mock',True);assert not db.overview(config)['servers'][0]['hidden']
    asyncio.run(scenario())


def test_curriculum_extraction_and_configuration(tmp_path):
    pattern=r'terrain_level_(?P<terrain>.+)_(?P<level>\d+)$'
    assert curriculum_tag('terrain_level_stairs_up_9',pattern)==dict(terrain='stairs_up',level=9)
    assert curriculum_tag('Mean terrain level','Mean terrain level')==dict(terrain='总体地形',level=None)
    assert curriculum_tag('Mean reward',pattern) is None
    path=tmp_path/'config.yaml'
    path.write_text('servers:\n- name: test\n  ssh_host: local\n  runs:\n  - path: /tmp/runs\n    source: textlog\n    mode: auto\n    metrics_profile:\n      pinned: ["Reward/*"]\n      hidden: ["*warmup*"]\n    curriculum:\n      tag_pattern: "Mean terrain level"\noffline_hide_hours: 3\n')
    config=load_config(path)
    assert config.offline_hide_hours==3 and config.servers[0].sources[0].mode=='auto'
    db=Database(tmp_path/'db.sqlite3');db.discover_runs('test',[dict(id='r',path='/r',name='r',last_event_time=None,settings=dict(curriculum={'tag_pattern':pattern}))])
    db.insert_points('r','file',[('terrain_level_gap_3',1,.8,time.time())])
    assert db.tags('r')[0]['curriculum']==dict(terrain='gap',level=3)
