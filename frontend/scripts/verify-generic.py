"""Exercise real log discovery and rendering in an isolated local workspace."""

import argparse
from contextlib import contextmanager, nullcontext
import json
from pathlib import Path
import shutil
import socket
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright


@contextmanager
def workspace(dist=None, config_factory=None):
    import uvicorn

    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from backend.app import MonitorServer, create_app
    from backend.config import load_config
    from examples.generic.mock import generate

    with TemporaryDirectory() as root, socket.create_server(('localhost', 0)) as sock:
        app = create_app(load_config((config_factory or generate)(root)), frontend_dir=dist)
        server = MonitorServer(uvicorn.Config(app, log_level='warning', timeout_graceful_shutdown=3))
        thread = Thread(target=server.run, kwargs=dict(sockets=[sock]), daemon=True)
        thread.start()
        try:
            yield f'http://localhost:{sock.getsockname()[1]}'
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            assert not thread.is_alive(), 'Local demo server failed to shut down'


def verify(page, base, output, isolated=False):
    page.add_init_script("localStorage.setItem('tm.language','zh')")
    page.goto(base + '/#/runs')
    expect(page.locator('.run-row')).to_have_count(8, timeout=20000)
    expect(page).to_have_title('IterLens · 迭镜')
    if isolated:
        select = page.get_by_label('选择本页全部 Run')
        checked = page.locator('.run-row input[type=checkbox]:checked')
        select.check()
        expect(checked).to_have_count(8)
        select.uncheck()
        expect(checked).to_have_count(0)
    data = page.request.get(base + '/api/overview').json()
    assert data['demo'], 'Expected a synthetic workspace'
    runs = {r['name']: r for r in data['runs']}
    assert set(runs) == {
        'sb3',
        'rsl_console',
        'rsl_tensorboard',
        'rl_games',
        'custom_jsonl',
        'unknown_metric',
        'wandb_local',
        'unrecognized',
    }
    results = {}
    for name, run in runs.items():
        page.goto(base + '/#/run/' + run['id'])
        expect(page.locator('h1')).to_have_text(name)
        if name == 'unrecognized':
            page.locator('.source-extra > summary').click()
            expect(page.get_by_text('未识别：', exact=False)).to_be_visible()
            results[name] = 'unrecognized with explanation'
            continue
        card = page.locator('.chart-card').first
        expect(card.locator('canvas').first).to_be_visible(timeout=15000)
        page.wait_for_function("Number(document.querySelector('.chart-card')?.dataset.points) > 0")
        if name == 'unknown_metric':
            expect(page.locator('.tag-group').filter(has_text='quux')).to_have_count(1)
            expect(page.locator('.chart-card[data-tag="quux"]')).to_be_visible()
            page.screenshot(path=output / 'unknown-metric.png')
        results[name] = dict(plotted=True, points=int(card.get_attribute('data-points')))

    selected = [runs['sb3']['id'], runs['rsl_tensorboard']['id']]
    page.evaluate('(ids)=>localStorage.setItem("selected-runs",JSON.stringify(ids))', selected)
    page.goto(base + '/#/compare')
    page.reload()
    page.get_by_label('按标准指标跨框架对比', exact=True).check()
    page.locator('.browse-metrics').click()
    page.get_by_label('搜索指标', exact=True).fill('reward.mean')
    page.locator('.metric-results button').filter(has_text='reward.mean').first.click()
    chart = page.locator('.comparison-workspace .chart-card')
    expect(chart).to_have_attribute('data-visible-curves', '2')
    expect(chart.locator('canvas').first).to_be_visible()
    for key in ('batch_size', '128', '256'):
        expect(page.locator('.config-diff table')).to_contain_text(key)
    expect(page.locator('.baseline tbody tr')).to_have_count(2)
    page.screenshot(path=output / 'cross-framework-comparison.png')
    page.goto(base + '/#/models')
    expect(page.locator('.inventory')).to_be_visible()
    expect(page.locator('.model-rank')).to_have_count(0)
    page.get_by_role('button', name='选模工具', exact=True).click()
    options = page.get_by_label('选优范围', exact=True).locator('option')
    expect(options).to_have_count(9)
    page.get_by_label('搜索模型', exact=True).fill('mock')
    expect(options).to_have_count(9)
    # Hidden host names must stop matching without reloading the page.
    privacy = page.locator('.privacy-toggle input')
    privacy.check()
    expect(options).to_have_count(1)
    privacy.uncheck()
    expect(options).to_have_count(9)
    page.keyboard.press('Control+k')
    search = page.locator('dialog input[type=search]')
    search.fill('metric unknown')
    expect(page.locator('dialog a')).to_have_count(1)
    search.press('Enter')
    expect(page.locator('h1')).to_have_text('unknown_metric')
    if isolated:
        page.locator('.project-line .star-run').click()
        page.locator('.project-line summary').click()
        page.locator('.project-line input').fill('test')
        page.locator('.project-line form button').click()
        page.locator('.metric-select summary').click()
        page.locator('.metric-select input').fill('quux')
        page.locator('.metric-select select').select_option('min')
        page.locator('.metric-select button').click()
        expect(page.locator('.metric-select summary')).to_contain_text('quux ↓')
        page.get_by_text('事件联动', exact=True).click()
        page.locator('.chart-card canvas').first.click()
        expect(page.locator('.event-strip b')).to_contain_text('Step')
        page.goto(base + '/#/runs')
        for bucket in ['stars', 'g:test']:
            page.get_by_label('项目与收藏').select_option(bucket)
            expect(page.locator('.run-row')).to_have_count(1)
            expect(page.locator('.run-row')).to_contain_text('unknown_metric')
            page.locator('.run-row a[href*="/run/"]').first.click()
            expect(page.locator('h1')).to_have_text('unknown_metric')
            page.go_back()
            expect(page.get_by_label('项目与收藏')).to_have_value(bucket)
            expect(page.locator('.run-row')).to_have_count(1)
        page.goto(base + '/#/runs/completed?days=1')
        page.locator('.list-scope-tabs button').first.click()
        page.get_by_label('按时间筛选').select_option('all')
        page.goto(base + '/#/')
        page.locator('a[href="#/runs/completed?days=1"].kpi').click()
        expect(page.get_by_label('按时间筛选')).to_have_value('1')
        expect(page.locator('.list-scope-tabs [aria-pressed=true]')).to_have_text('已完成')
        page.goto(base + '/#/runs')
    for width in [320, 390, 768]:
        page.set_viewport_size(dict(width=width, height=844))
        expect(page.locator('.find-launch')).to_be_in_viewport()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.goto(base + '/#/')
    expect(page.locator('h1')).to_have_text('训练总览')
    expect(page.locator('.kpi-sync button')).to_have_count(1)
    expect(page.locator('a[href="#/runs/completed?days=1"].kpi')).to_be_visible()
    for language in ['zh', 'en']:
        page.locator('.header-actions select').select_option(language)
        expect(page).to_have_title('IterLens' if language == 'en' else 'IterLens · 迭镜')
        for width in [320, 390, 768, 1280, 1600]:
            page.set_viewport_size(dict(width=width, height=844))
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (language, width)
            expect(page.locator('.find-launch svg')).to_be_in_viewport()
            expect(page.locator('.kpi-sync button')).to_be_in_viewport()
    if isolated:
        data = page.request.get(base + '/api/dashboard').json()
        source = data['servers'][0]
        devices = [dict(index=i, name='Test GPU', utilization=v, memory_total=1024, memory_used=0)
                   for i, v in enumerate([0, None, 100, None])]
        data['servers'] = [
            dict(source, name='visible', online=True, hidden=False, gpus=devices),
            dict(source, name='offline', connection_state='offline', online=False, hidden=False, gpus=devices[:1]),
            dict(source, name='hidden', online=True, hidden=True, gpus=devices[:1]),
        ]
        page.route('**/api/dashboard*', lambda route: route.fulfill(json=data))
        page.reload()
        expect(page.locator('.gpu-chip b')).to_have_text(['0%', '—', '100%', '—'])
        mean = page.locator('.overview-devices strong')
        expect(mean).to_have_text('50%')
        for width in [320, 1024, 1231, 1440]:
            page.set_viewport_size(dict(width=width, height=844))
            assert page.locator('.gpu-deck').evaluate('e => e.scrollWidth <= e.clientWidth'), width
        page.locator('.gpu-chip').first.click()
        expect(page.locator('.server-card:focus h3')).to_have_text('visible')
        # The last successful sample can still be displayed but cannot inform live GPU estimates.
        server = data['servers'][0]
        server.update(connection_state='reconnecting', failures=1, error_kind='network')
        page.locator('.kpi-sync button').click()
        card = page.locator('.server-card').filter(has_text='visible')
        expect(card.locator('.status-chip')).to_have_text('重连中')
        expect(card.locator('.stale-notice')).to_contain_text('缓存数据')
        expect(card.locator('.gpu-row, .gpu-compact-row')).to_have_count(4)
        expect(page.locator('.gpu-chip')).to_have_count(0)
        expect(mean).to_have_text('—')
        server.update(connection_state='offline', online=False, failures=3)
        page.locator('.kpi-sync button').click()
        expect(card.locator('.status-chip')).to_have_text('离线')
        server.update(connection_state='online', online=True, failures=0, error_kind=None)
        data['servers'][0]['gpus'] = [devices[1]]
        page.locator('.kpi-sync button').click()
        expect(card.locator('.status-chip')).to_have_text('在线')
        expect(card.locator('.stale-notice')).to_have_count(0)
        expect(mean).to_have_text('—')
    return dict(
        sources=results, canonical_comparison=True, hyperparameter_differences=True, private_search=True
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', help='An already running examples.generic.mock workspace')
    parser.add_argument('--dist', type=Path, help='Candidate frontend build for the isolated server')
    args = parser.parse_args()
    output = (args.dist.parent / 'generic-verification') if args.dist else Path('artifacts/generic-verification')
    output.mkdir(parents=True, exist_ok=True)
    errors = []
    with nullcontext(args.url.rstrip('/')) if args.url else workspace(args.dist) as base, sync_playwright() as p:
        executable = shutil.which('google-chrome') or shutil.which('chromium')
        browser = p.chromium.launch(executable_path=executable, headless=True)
        try:
            page = browser.new_page(viewport=dict(width=1440, height=1100))
            page.on('pageerror', lambda error: errors.append(str(error)))
            report = verify(page, base, output, isolated=not args.url)
            if not args.url:
                from verify_live import verify_navigation, verify_refresh

                verify_navigation(browser, base, errors)
                verify_refresh(browser, workspace, args.dist, errors)
                report.update(navigation=True, live_detail=True)
                print('PASS: navigation, new comparison, daily export and live detail recovery')
            assert not errors, errors
        finally:
            browser.close()
    (output / 'RESULTS.json').write_text(json.dumps(dict(report, errors=errors), indent=2))
    print('PASS: eight local sources, canonical comparison, configuration differences and private search')


if __name__ == '__main__':
    main()
