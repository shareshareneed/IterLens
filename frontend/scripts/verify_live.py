"""Real browser interactions on temporary local data only."""

import json
from pathlib import Path
from time import sleep

from playwright.sync_api import expect


def new_page(browser, errors):
    page = browser.new_page(viewport=dict(width=1440, height=900), reduced_motion='reduce')
    page.add_init_script("localStorage.setItem('tm.language','zh')")
    page.on('pageerror', lambda error: errors.append(str(error)))
    return page


def verify_navigation(browser, base, errors):
    page = new_page(browser, errors)
    shell = page.locator('.app-shell')
    nav = page.get_by_role('navigation', name='主导航')
    for layout, name in [('clear', '透明顶栏'), ('tabs', '展开标签'), ('right', '右侧竖轨'), ('title', '图标与大标题')]:
        page.goto(base + '/#/appearance')
        page.get_by_role('button', name=name, exact=True).click()
        expect(shell).to_have_attribute('data-nav', layout)
        nav.locator('a').first.click()
        expect(nav.locator('[aria-current=page]')).to_have_attribute('href', '#/')
        if layout == 'clear':
            expect(page.locator('.workspace-header')).to_have_css('background-color', 'rgba(0, 0, 0, 0)')
        if layout == 'tabs':
            assert nav.evaluate('n => n.children[0].offsetWidth > n.children[1].offsetWidth')
        if layout == 'right':
            assert nav.bounding_box()['x'] > 1300
            nav.locator('a').first.focus()
            assert '总览' in nav.locator('a').first.evaluate("e=>getComputedStyle(e,'::after').content")
        if layout == 'title':
            page.get_by_label('最近结束时间范围').select_option('30')
    page.reload()
    expect(shell).to_have_attribute('data-nav', 'title')
    expect(page.get_by_label('最近结束时间范围')).to_have_value('30')
    dialog = page.get_by_role('dialog')
    boxes = dialog.get_by_role('checkbox')
    # The dashboard subset can be ordered differently from the full list.
    pending = []
    page.route('**/api/run-list?*', lambda route: pending.append(route), times=1)
    with page.expect_request('**/api/run-list?*'):
        page.get_by_role('button', name='新建对比').click()
    expect(dialog.get_by_role('status')).to_have_text('加载中')
    expect(boxes).to_have_count(0)
    pending.pop().continue_()
    expect(boxes).to_have_count(8)
    boxes.nth(0).check()
    boxes.nth(1).check()
    dialog.get_by_text('开始对比', exact=False).click()
    expect(nav.locator('[aria-current=page]')).to_have_attribute('href', '#/compare')
    expect(nav.locator('b')).to_have_text('2')
    page.get_by_role('button', name='新建对比').click()
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    expect(nav.locator('b')).to_have_text('2')
    with page.expect_download() as event:
        page.locator('.quick-actions').get_by_label('导出日报').click()
    assert '近 24 小时' in event.value.path().read_text()
    page.set_viewport_size(dict(width=375, height=780))
    expect(shell).to_have_attribute('data-nav', 'classic')
    assert nav.evaluate('n => n.parentNode.scrollWidth <= innerWidth')
    page.close()


def verify_refresh(browser, workspace, dist, errors):
    from iterlens import MetricWriter

    def build(directory):
        nonlocal path
        root = Path(directory)
        path = root / 'run' / 'metrics.jsonl'
        for i in (1, 2, 3):
            append(i)
        config = root / 'monitor.yaml'
        run = dict(source='jsonl', path=str(path.parent), metrics_profile=dict(primary='signal', direction='max'))
        config.write_text(json.dumps(dict(cache_dir=str(root/'cache'), poll_interval_sec=1,
                                         servers=[dict(name='dev', ssh_host='local', runs=[run])])))
        return config

    def append(i):
        with MetricWriter(path) as writer:
            writer.log(i, {'signal': i / 100})

    def wait_for_count(n):
        for _ in range(90):
            runs = page.request.get(base + '/api/dashboard').json()['runs']
            if runs and runs[0]['point_count'] == n:
                return runs[0]['id']
            sleep(0.12)
        raise AssertionError(f'Collector did not reach {n} points')

    def intercept(route):
        if fault:
            route.fulfill(status=503, body='unavailable')
        else:
            route.continue_()

    path = None
    with workspace(dist, build) as base:
        page = new_page(browser, errors)
        fault = False
        page.route('**/scalars?*', intercept)
        page.goto(base + '/#/run/' + wait_for_count(3))
        chart = page.locator('.detail-workspace .chart-card').first
        expect(chart).to_have_attribute('data-points', '3')
        append(4)
        expect(chart).to_have_attribute('data-points', '4', timeout=22000)
        auto = page.get_by_label('自动刷新', exact=True)
        auto.uncheck(force=True)
        fault = True
        append(5)
        wait_for_count(5)
        refresh = page.get_by_label('刷新曲线', exact=True)
        refresh.click()
        error = chart.locator('.chart-error')
        expect(error).to_contain_text('503')
        expect(chart).to_have_attribute('data-points', '4')
        fault = False
        refresh.click()
        expect(chart).to_have_attribute('data-points', '5')
        expect(error).to_have_count(0)
        fault = True
        refresh.click()
        expect(error).to_contain_text('503')
        fault = False
        auto.check(force=True)
        page.evaluate("window.dispatchEvent(new Event('online'))")
        expect(error).to_have_count(0)
        expect(chart).to_have_attribute('data-points', '5')
        page.close()
