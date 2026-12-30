from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import Config, Server


def test_metric_snapshot_search_and_comparison(tmp_path):
    app = create_app(Config((Server('host', 'local', ()),), tmp_path), collect=False)
    db = app.state.db
    with TestClient(app) as client:
        db.discover_runs(
            'host',
            [
                dict(id=i, name='Exp_' + i, path='/series/phase_2/' + i, last_event_time=100)
                for i in ('a', 'b')
            ],
        )
        for i, first in [('a', 0), ('b', 1)]:
            db.insert_points(
                i,
                'file',
                [('score', k, k + first, 10 + k) for k in range(first, 5 + first)] + [('loss', 3, 2, 20)],
            )
        url = '/api/runs/a/primary'
        primary = dict(tag='score', direction='min')
        assert (
            client.put(url, json=primary, headers={'Origin': 'https://foreign.example'}).status_code == 403
        )
        assert client.put(url, json={'tag': 'absent'}).status_code == 422
        assert client.put(url, json=primary).status_code == 200
        listing = '/api/run-list'
        assert client.get(listing, params=dict(q='missing phase')).json()['filtered'] == 0
        assert client.get(listing + '?include=').json()['filtered'] == 0
        assert client.get(listing + '?masked=true&q=host').json()['filtered'] == 0
        assert client.get(listing + '?masked=true&q=exp_a').json()['filtered'] == 1
        assert [r['id'] for r in client.get(listing + '?include=b,a&sort=saved').json()['runs']] == [
            'b',
            'a',
        ]
        db.insert_points('a', 'file', [('score', 4, 9, 25)])
        (a,) = client.get(listing, params=dict(q='PHASE exp_a host', include='a')).json()['runs']
        assert a['direction'] == 'min' and a['primary'] == dict(tag='score', step=4, value=9, custom=True)
        assert a['trend'][-1] == [4, 9] and len(a['trend']) == 5
        extra = '/api/runs/a/focus?tag=score&version='
        assert client.get(extra + str(a['data_version'])).json()['score']['value'] == 9
        assert client.get(extra + str(a['data_version'] - 1)).json() == {}
        body = dict(axis='step', traces=[dict(id=i, tag='score') for i in 'ab'])
        result = client.post('/api/compare/window', json=body).json()
        assert result == dict(begin=1, end=4, rows=[dict(n=4, mean=m, invalid=0) for m in (3.75, 3.5)])
        body['traces'][1]['zero'] = 100
        assert client.post('/api/compare/window', json=body).json() is None
        assert client.put(url, json={'tag': ''}).status_code == 200
        assert 'primary' not in client.get(listing + '?include=a').json()['runs'][0]
        db.insert_points('a', 'file', [('Mean reward', 5, 1.2345678901234567, 30)])
        (a,) = client.get(listing + '?include=a').json()['runs']
        assert a['trend'][-1] == [5, a['primary']['value']]
