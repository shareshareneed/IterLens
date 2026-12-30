import asyncio
import os
import time

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.collector import Collector
from backend.config import Config, RunSource, Server
from backend.db import Database


def test_existing_history_backfill_and_incremental_series(tmp_path):
    config = Config((Server('example','local',()),),tmp_path)
    app = create_app(config,collect=False)
    db = app.state.db
    db.discover_runs('example',[dict(id='r',name='r',path='/r',last_event_time=time.time())])
    # Write a pre-migration row, with no derived statistics.
    with db.connect() as con:
        con.execute("INSERT INTO points VALUES('r','old','reward',1,3,1000,NULL)")
        con.execute("UPDATE runs SET point_count=1 WHERE id='r'")
    assert db.pending_series()==['r']
    assert db.tags('r')[0]['count']==1
    assert db.backfill_series('r')
    assert not db.pending_series()
    db.insert_points('r','new',[('reward',2,float('nan'),1001),('loss',1,9,1000)])
    first = db.sampled_scalars('r','reward','step',20)
    assert db.insert_points('r','new',[('reward',2,99,1001)])==0
    db.insert_points('r','more',[('loss',2,8,1001)])
    assert db.sampled_scalars('r','reward','step',20,version=first['version'])['unchanged']
    db.insert_points('r','new',[('reward',3,8,1002)])
    delta = db.sampled_scalars('r','reward','step',20,version=first['version'],after=2)
    assert delta['append'] and delta['points']==[[3,8,1002]]
    assert next(t for t in db.tags('r') if t['tag']=='reward')['nonfinite_count']==1
    db.insert_points('r','new',[('reward',1,7,1010)])
    revised = db.sampled_scalars('r','reward','step',20,version=delta['version'],after=3)
    assert not revised.get('append') and revised['points'][0]==[1,7,1010]
    with TestClient(app) as client:
        response=client.get('/api/runs/r/scalars',params={'tag':'reward','start':2,'end':3})
        assert response.json()['points']==[[2,None,1001],[3,8,1002]]
        response=client.get('/api/runs/r/scalar-batch',params=[('tag','reward'),('tag','loss'),('x','time'),('window','2')])
        assert [s['points'][-1] for s in response.json()]==[[1,7,1010],[2,8,1001]]
        assert client.get('/api/runs/r/scalars?tag=reward&start=nan').status_code==422
    db.clear_file('r','new')
    assert not db.pending_series()
    assert next(t for t in db.tags('r') if t['tag']=='reward')['count']==1
    after=db.sampled_scalars('r','reward','step',20,version=revised['version'],after=3)
    assert not after.get('unchanged') and after['points']==[[1,3,1000]]


def test_light_dashboard_history_and_detail_share_status(tmp_path):
    config=Config((Server('example','local',()),),tmp_path)
    app=create_app(config,collect=False)
    db=app.state.db
    db.server_result('example',True)
    now=time.time()
    db.discover_runs('example',[dict(id=f'r{i}',name=f'Run {i:02d}',path=f'/r{i}',last_event_time=now-i,
        metadata={'hyperparameters':{'synthetic':i}},execution=dict(status='RUNNING' if i==0 else 'COMPLETED',time=now-i))
        for i in range(1,38)]+[dict(id='r0',name='active',path='/r0',last_event_time=now)])
    db.save_note('r36','find this preserved note',['archive'])
    with TestClient(app) as client:
        dashboard=client.get('/api/dashboard?days=7').json()
        assert dashboard['total']==38 and dashboard['recent_counts']['completed']==37
        assert dashboard['completed_24h'] == 37
        assert len(dashboard['runs'])==7 and dashboard['servers'][0]['run_count']==38
        assert 'hyperparameters' not in dashboard['runs'][1]['metadata']
        page=client.get('/api/run-list?scope=completed&offset=30').json()
        assert page['filtered']==37 and len(page['runs'])==7
        found=client.get('/api/run-list?q=preserved%20note').json()['runs']
        assert [r['id'] for r in found]==['r36']
        detail=client.get('/api/run-selection?id=r36').json()[0]
        assert detail['metadata']['hyperparameters']['synthetic']==36
        assert detail['note']['text']==found[0]['note']['text']
        assert len(client.get('/api/runs').json())==38


def test_scheduled_collector_uses_live_paths_and_keeps_history(tmp_path):
    async def scenario():
        sources=[]
        for name in ('live','old'):
            root=tmp_path/name
            root.mkdir()
            path=root/'progress.csv'
            path.write_text('step,reward\n1,3\n')
            sources.append(RunSource(str(root),source='csv'))
            if name=='old':os.utime(path,(1,1))
        server=Server('example','local',(),sources=tuple(sources))
        config=Config((server,),tmp_path/'cache')
        db=Database(config.cache_dir/'db.sqlite3')
        async def publish(_):pass
        collector=Collector(config,db,publish)
        try:
            await collector.cycle(server,scheduled=True)
            assert [spec['path'] for spec in collector.live_specs]==[str(tmp_path/'live')]
            assert not collector.historical
            for name in ('live','old'):
                with (tmp_path/name/'progress.csv').open('a') as log:log.write('2,5\n')
            await collector.cycle(server,scheduled=True)
            rows={r['name']:r for r in db.overview(config)['runs']}
            assert rows['old']['present']==1 and rows['old']['latest_step']==1
            assert rows['live']['latest_step']==2 and rows['live']['ingested_at']>0
        finally:await collector.close()
    asyncio.run(scenario())


def test_scalar_batch_uses_one_snapshot_during_ingestion(tmp_path, monkeypatch):
    from backend.series import sample_batch

    db = Database(tmp_path / 'monitor.db')
    db.discover_runs('example', [dict(id='r', name='r', path='/r', last_event_time=1)])
    db.insert_points('r', 'log', [('a', 1, 1, 1), ('b', 1, 1, 1)])
    read = db.read_points

    def concurrent_read(con, run_id, tag, *args, **kwargs):
        result = read(con, run_id, tag, *args, **kwargs)
        if tag == 'a':
            db.insert_points('r', 'log', [('a', 2, 2, 2), ('b', 2, 2, 2)])
        return result

    monkeypatch.setattr(db, 'read_points', concurrent_read)
    before = sample_batch(db, 'r', ['a', 'b'], 'step', 10)
    assert [entry['points'] for entry in before] == [[[1, 1, 1]], [[1, 1, 1]]]
    after = sample_batch(db, 'r', ['b', 'a'], 'step', 10, [s['version'] for s in reversed(before)])
    assert [entry['tag'] for entry in after] == ['b', 'a']
    assert [entry['total'] for entry in after] == [2, 2]
    assert all(s['unchanged'] for s in sample_batch(db, 'r', ['b','a'], 'step', 10, [s['version'] for s in after]))
