from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import Config, load_config


def test_ui_defaults_are_optional_and_separate_from_data_api(tmp_path):
    config = Config(
        (),
        tmp_path,
        ui={'default_theme': {'preset': 'solar', 'mode': 'light'}, 'language': 'en', 'private': 'hidden'},
    )
    frontend = tmp_path / 'dist'
    (frontend / 'assets').mkdir(parents=True)
    (frontend / 'assets/main-Ab3dE_12.js').write_text('void 0')
    (frontend / 'assets/main.js').write_text('void 0')
    (frontend / 'index.html').write_text('<div id="root"></div>')
    with TestClient(create_app(config, collect=False, frontend_dir=frontend)) as client:
        ui = client.get('/api/ui-config').json()
        help = ui.pop('config_help')
        assert ui == {'default_theme': {'preset': 'solar', 'mode': 'light'}, 'language': 'en'}
        assert help['clip_param']['zh']['label'] == 'PPO策略比例裁剪'
        assert help['num_steps_per_env']['en']['description']
        assert 'height_config.weight' not in help
        assert client.get('/guide').status_code == 200
        assert client.get('/guide/intro').headers['cache-control'] == 'no-cache'
        assert 'immutable' in client.get('/assets/main-Ab3dE_12.js').headers['cache-control']
        for url in ('/assets/main.js', '/assets/missing-12345678.js', '/api/overview'):
            assert 'immutable' not in client.get(url).headers.get('cache-control', '')
        assert '<div id="root">' in client.get('/guide').text
        assert client.get('/docs').status_code == 200
        assert client.get('/api/runs').json() == []
    with TestClient(
        create_app(replace(config, auth_token='test-token'), collect=False, frontend_dir=frontend)
    ) as client:
        assert client.get('/guide', follow_redirects=False).status_code == 303
        assert client.get('/assets/main-Ab3dE_12.js', follow_redirects=False).status_code == 303
        assert client.get('/api/ui-config').status_code == 401


@pytest.mark.parametrize('preset', (
    'aurora', 'mono', 'solar', 'contrast', 'tide', 'clay', 'iris', 'glacier',
    'grove', 'flare', 'volt', 'vector', 'alloy', 'frost',
))
def test_ui_configuration_validation(tmp_path, preset):
    path = tmp_path / 'config.yaml'
    path.write_text(f'servers: []\nui:\n  default_theme: {{preset: {preset}, mode: dark}}\n  language: en\n')
    ui = load_config(path).ui
    assert ui['language'] == 'en' and ui['default_theme']['preset'] == preset
    path.write_text(path.read_text().replace(preset, 'not-a-preset'))
    with pytest.raises(ValueError):
        load_config(path)


def test_privacy_and_duplicate_display_defaults(tmp_path):
    path = tmp_path / 'config.yaml'
    path.write_text("""servers: []
privacy_default: true
metric_rules:
  duplicate_suffixes: [/time, /wall]
  rules:
    - {match: custom*, category: reward, label: custom}
""")
    config = load_config(path)
    assert config.metric_rules[0]['match'] == 'custom*'
    with TestClient(create_app(config, collect=False)) as client:
        ui = client.get('/api/ui-config').json()
        ui.pop('config_help')
        assert ui == dict(privacy_default=True, duplicate_suffixes=['/time', '/wall'])
        assert client.get('/api/runs').json() == []
    path.write_text('servers: []\nmetric_rules: {duplicate_suffixes: []}\n')
    assert load_config(path).ui['duplicate_suffixes'] == []
    for invalid in (
        'servers: []\nprivacy_default: yesplease\n',
        'servers: []\nmetric_rules: {duplicate_suffixes: [1]}\n',
    ):
        path.write_text(invalid)
        with pytest.raises(ValueError):
            load_config(path)
