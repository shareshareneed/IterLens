import asyncio

import pytest

from backend.collector import Collector
from backend.config import Config, RunSource, Server
from backend.db import Database


@pytest.mark.parametrize('specific_first', [False, True])
@pytest.mark.parametrize('specific_glob', [False, True])
def test_specific_source_preserves_curriculum_and_profile(tmp_path, specific_first, specific_glob):
    run = tmp_path/'project'/'student'
    run.mkdir(parents=True)
    (run/'selected.csv').write_text('step,course/gap/level_mean\n1,3\n2,4\n')
    (run/'ignored.csv').write_text('step,unrelated\n1,9\n')
    fallback = RunSource(str(tmp_path/'*'/'*'), source='csv', log_glob='*.csv')
    specific = RunSource(str(run.parent/'stud*') if specific_glob else str(run), source='csv',
                         log_glob='selected.csv',
                         metrics_profile={'pinned':['course/*']},
                         curriculum={'tag_pattern':r'^course/(?P<terrain>[^/]+)/level_mean$'})
    sources = (specific, fallback) if specific_first else (fallback, specific)
    server = Server('local', 'local', (), sources=sources)
    config = Config((server,), tmp_path/'cache')
    db = Database(config.cache_dir/'test.sqlite3')

    async def scenario():
        async def publish(_):
            pass
        collector = Collector(config, db, publish)
        discovered = await collector.discover(server)
        assert len(discovered['runs']) == 1
        selected = discovered['runs'][0]
        assert server.run_sources[selected['config_index']] == specific
        assert [f['path'] for f in selected['files']] == ['selected.csv']
        await collector.cycle(server)
        if collector.config_task is not None:
            await collector.config_task

    asyncio.run(scenario())
    actual = db.overview(config)['runs'][0]
    assert actual['curriculum'] == specific.curriculum
    assert actual['metrics_profile'] == specific.metrics_profile
    assert db.scalars(actual['id'], 'course/gap/level_mean', 'step')[-1][1] == 4
    assert next(t for t in db.tags(actual['id']) if t['tag'] == 'course/gap/level_mean')['curriculum']['terrain'] == 'gap'
    assert not any(t['tag'] == 'unrelated' for t in db.tags(actual['id']))
