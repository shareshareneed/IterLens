"""Read-only smoke test against a local monitor with two or more active runs."""
import sys
from playwright.sync_api import sync_playwright, expect

url = 'http://localhost:' + (sys.argv[1] if len(sys.argv)>1 else '8765')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1440, 'height': 940})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.evaluate("""() => {
        localStorage.setItem('tm.language','zh')
        localStorage.setItem('tm.privacy','false')
        localStorage.setItem('selected-runs','{}')
        localStorage.setItem('tm.recent-days','null')
    }""")
    page.reload()
    cards = page.locator('.active-run-card')
    cards.nth(1).wait_for()
    expect(page.locator('.recent-range select')).to_have_value('all')
    cards.first.locator('.sparkline svg').wait_for()
    assert not page.evaluate("performance.getEntriesByType('resource').some(x=>x.name.includes('/Chart-'))")
    for width in [320, 390, 768, 1024, 1440]:
        page.set_viewport_size(dict(width=width, height=940))
        assert page.evaluate('document.body.scrollWidth<=innerWidth'), width
    page.get_by_label('切换主题').click()
    cards.first.locator('summary').click()
    expect(cards.first.locator('details')).to_have_attribute('open','')
    cards.first.locator('summary').click()
    # Hold the 30-day response until the 1-day results arrive.
    held = []
    page.route('**/api/dashboard?days=30', lambda r: held.append(r))
    page.locator('.recent-range select').select_option('30')
    page.wait_for_timeout(150)
    assert held
    with page.expect_response('**/api/dashboard?days=1') as result:
        page.locator('.recent-range select').select_option('1')
    count = result.value.json()['recent_counts']['completed']
    held[0].fulfill(json={'recent_counts':{'completed':999},'runs':[],'servers':[]})
    expect(page.locator('#recent-runs-heading .count-pill')).to_have_text(str(count))
    page.locator('.recent-runs .section-heading a').click()
    expect(page.get_by_label('按时间筛选')).to_have_value('1')
    page.locator('.navigation-rail nav a').first.click()
    ids = [cards.nth(i).get_attribute('data-run-id') for i in range(2)]
    for i in range(2):
        cards.nth(i).locator('input').check()
    page.evaluate("id=>localStorage.setItem('tm.ema.'+id,'0.22')",ids[0])
    page.locator('.privacy-toggle').click()
    page.locator('.navigation-rail nav a').last.click()
    expect(page.locator('.legend-row')).to_have_count(2)
    page.locator('.run-picker summary').click()
    page.locator('.run-picker-list button').last.click()
    page.locator('.run-picker-list button').first.click()
    page.wait_for_function("document.querySelector('.run-picker-list .recent-runs-more')?.innerText.includes('1–30')")
    visible = page.evaluate("""document.body.innerText + [...document.querySelectorAll('[title],[aria-label]')].map(e=>e.title+e.getAttribute('aria-label')).join(' ')""")
    for server in result.value.json()['servers']:
        if server['name'] != 'local':
            assert server['name'] not in visible
    page.keyboard.press('Escape')
    expect(page.locator('.run-picker-list')).not_to_be_visible()
    page.locator('.ema-control input').press('ArrowRight')
    assert page.evaluate("id=>localStorage.getItem('tm.ema.'+id)",ids[0])=='0.22'
    page.locator('.comparison-workspace canvas').first.wait_for(timeout=15000)
    for width in (768, 390, 1440):
        page.set_viewport_size(dict(width=width, height=940))
        page.wait_for_function("document.body.scrollWidth<=innerWidth",timeout=3000)
    page.goto(url+'/#/run/'+ids[0])
    page.locator('.detail-workspace canvas').first.wait_for(timeout=15000)
    expect(page.locator('.ema-control input')).to_have_value('0.22')
    assert not errors, errors
    print('PASS: widths, theme, notes, range race, deep link, privacy, pagination, compare, EMA, detail charts')
    browser.close()
