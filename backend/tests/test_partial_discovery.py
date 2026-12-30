from backend.db import Database


def test_partial_discovery_preserves_unrelated_run_state(tmp_path):
    db = Database(tmp_path/'monitor.sqlite3')
    first = dict(id='a', path='/a', name='a', last_event_time=100,
                 execution=dict(status='RUNNING', completed_updates=10))
    other = dict(id='b', path='/b', name='b', last_event_time=200,
                 execution=dict(status='RUNNING', completed_updates=20),
                 settings=dict(summary_keys=['reward']))
    db.discover_runs('server', [first, other])
    with db.connect() as con:
        before = dict(con.execute("SELECT * FROM runs WHERE id='b'").fetchone())
    db.discover_runs('server', [dict(first, last_event_time=300)], mark_missing=False)
    db.discover_runs('server', [], mark_missing=False)
    with db.connect() as con:
        assert dict(con.execute("SELECT * FROM runs WHERE id='b'").fetchone()) == before
        assert con.execute("SELECT last_event_time FROM runs WHERE id='a'").fetchone()[0] == 300
    db.discover_runs('server', [first])
    with db.connect() as con:
        assert con.execute("SELECT present FROM runs WHERE id='b'").fetchone()[0] == 0


def test_readable_state_clears_only_the_matching_state_error(tmp_path):
    db = Database(tmp_path / 'monitor.sqlite3')
    row = dict(id='a', path='/a', name='a', last_event_time=100)
    for error in ('state error', 'sync error', 'state error; log error'):
        db.discover_runs('server', [dict(row, execution={'error': 'state error'})])
        db.set_run_error('a', error)
        db.discover_runs('server', [dict(row, execution={'status': 'PAUSED'})])
        with db.connect() as con:
            saved = con.execute("SELECT error FROM runs WHERE id='a'").fetchone()[0]
            assert saved == (None if error == 'state error' else error)
