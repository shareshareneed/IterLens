import asyncio
import json
import sys

import pytest

from backend import collector as module
from backend.config import Config, RunSource, Server
from backend.db import Database


def test_missing_rsync_uses_incremental_binary_ssh(tmp_path, monkeypatch):
    async def scenario():
        remote=tmp_path/'remote';remote.mkdir()
        source=remote/'events.out.tfevents.binary';source.write_bytes(b'abc\x00def')
        cache=tmp_path/'cache';cache.mkdir()
        (cache/source.name).write_bytes(b'ab')
        server=Server('remote','fake',(str(remote),))
        config=Config((server,),cache)
        async def publish(_):pass
        collector=module.Collector(config,Database(cache/'db.sqlite3'),publish)
        original=module.command;calls=[]
        async def fake(args,timeout,data=None):
            calls.append(args[0])
            if args[0]=='rsync':raise RuntimeError('bash: rsync: command not found')
            request=json.loads(data)
            assert request['files'][0]['offset']==(2 if len(calls)==2 else 7)
            return await original([sys.executable,'-c',module.APPEND_READ],timeout,data)
        monkeypatch.setattr(module,'command',fake)
        await collector.sync(server,str(remote),cache,[dict(path=source.name,size=7)])
        assert (cache/source.name).read_bytes()==source.read_bytes()
        source.write_bytes(source.read_bytes()+b'next')
        await collector.sync(server,str(remote),cache,[dict(path=source.name,size=11)])
        assert calls==['rsync','ssh','ssh']
        assert (cache/source.name).read_bytes()==source.read_bytes()
    asyncio.run(scenario())


def test_short_read_never_appends_partial_cache(tmp_path,monkeypatch):
    async def scenario():
        source=tmp_path/'events.out.tfevents.short';source.write_bytes(b'old')
        cache=tmp_path/'cache';cache.mkdir();(cache/source.name).write_bytes(b'ol')
        server=Server('remote','fake',(str(tmp_path),));config=Config((server,),cache)
        async def publish(_):pass
        collector=module.Collector(config,Database(cache/'db.sqlite3'),publish)
        collector.ssh_append_servers.add('remote');original=module.command
        async def fake(args,timeout,data=None):
            return await original([sys.executable,'-c',module.APPEND_READ],timeout,data)
        monkeypatch.setattr(module,'command',fake)
        with pytest.raises(RuntimeError,match='truncated'):
            await collector.sync(server,str(tmp_path),cache,[dict(path=source.name,size=9)])
        assert (cache/source.name).read_bytes()==b'ol'
    asyncio.run(scenario())


def test_large_append_is_bounded_and_resumes_after_timeout(tmp_path,monkeypatch):
    async def scenario():
        name='events.out.tfevents.large'
        source=tmp_path/name;source.write_bytes(b'0123456789')
        cache=tmp_path/'cache';cache.mkdir()
        server=Server('remote','fake',(str(tmp_path),));config=Config((server,),cache)
        async def publish(_):pass
        collector=module.Collector(config,Database(cache/'db.sqlite3'),publish)
        collector.ssh_append_servers.add('remote')
        monkeypatch.setattr(module,'APPEND_CHUNK_BYTES',4,raising=False)
        original=module.command;offsets=[]
        async def fake(args,timeout,data=None):
            request=json.loads(data)
            assert sum(x['size']-x['offset'] for x in request['files'])<=4
            offsets.append(request['files'][0]['offset'])
            if len(offsets)==2:raise asyncio.TimeoutError('slow connection')
            return await original([sys.executable,'-c',module.APPEND_READ],timeout,data)
        monkeypatch.setattr(module,'command',fake)
        with pytest.raises(asyncio.TimeoutError):
            await collector.sync(server,str(tmp_path),cache,[dict(path=name,size=10)])
        assert (cache/name).read_bytes()==b'0123'
        assert await collector.sync(server,str(tmp_path),cache,[dict(path=name,size=10)],max_batches=1) is False
        assert (cache/name).read_bytes()==b'01234567'
        await collector.sync(server,str(tmp_path),cache,[dict(path=name,size=10)],max_batches=1)
        assert offsets==[0,4,4,8]
        assert (cache/name).read_bytes()==source.read_bytes()
    asyncio.run(scenario())


def test_sync_failure_keeps_gpu_online_and_collects_other_run(tmp_path,monkeypatch):
    async def scenario():
        import time
        text=b'Learning iteration 1\nMean reward: 2\n'
        server=Server('remote','fake',(),sources=(RunSource('/runs/*',source='textlog'),))
        config=Config((server,),tmp_path/'cache')
        db=Database(config.cache_dir/'db.sqlite3')
        published=[]
        async def publish(data):published.append(data)
        collector=module.Collector(config,db,publish)
        async def discover(_):
            return dict(now=time.time(),gpu_csv='0, Mock GPU, 20, 10, 100, 35\n',gpu_error=None,
                runs=[dict(path='/runs/'+name,name=name,source_type='textlog',config_index=0,
                    files=[dict(path='train.log',size=len(text),mtime_ns=time.time_ns(),identity=name)])
                    for name in ('bad','good')])
        async def configs(*_):pass
        online_at_sync=[]
        async def sync(_,remote,cache,files,source_type,**_options):
            online_at_sync.append(db.overview(config)['servers'][0]['online'])
            if remote.endswith('/bad'):raise asyncio.TimeoutError('slow file')
            (cache/'train.log').write_bytes(text)
        monkeypatch.setattr(collector,'discover',discover)
        monkeypatch.setattr(collector,'collect_configs',configs)
        monkeypatch.setattr(collector,'sync',sync)
        await collector.cycle(server)
        overview=db.overview(config);runs={r['name']:r for r in overview['runs']}
        assert online_at_sync==[True,True]
        assert overview['servers'][0]['online'] and overview['servers'][0]['gpus'][0]['utilization']==20
        assert 'TimeoutError' in runs['bad']['error']
        assert runs['good']['latest_step']==1
        assert any(event.get('online') for event in published)
    asyncio.run(scenario())


def test_replaced_event_is_rejected_before_appending(tmp_path, monkeypatch):
    source = tmp_path / 'events.out.tfevents.changed'
    source.write_bytes(b'original')
    before = source.stat()
    identity = f'{before.st_dev}:{before.st_ino}:'
    source.rename(tmp_path / 'archived')
    source.write_bytes(b'replaced')
    request = dict(path=source.name, size=8, offset=0, identity=identity)
    monkeypatch.setattr(module, 'APPEND_CHUNK_BYTES', 4)
    batches = list(module.append_batches([request]))
    assert [b[0]['identity'] for b in batches] == [identity, identity]
    payload = json.dumps(dict(root=str(tmp_path), files=batches[0])).encode()
    with pytest.raises(RuntimeError, match='Source replaced'):
        asyncio.run(module.command([sys.executable, '-c', module.APPEND_READ], 10, payload))
