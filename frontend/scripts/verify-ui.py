"""Read-only browser acceptance. Run from project root with .venv/bin/python frontend/scripts/verify-ui.py."""
import asyncio
import json
import os
from pathlib import Path
import time
import urllib.request

from playwright.async_api import async_playwright

BASE = os.environ.get('MONITOR_URL', 'http://localhost:8766')
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'artifacts'/'ui'


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    overview = json.load(urllib.request.urlopen(BASE+'/api/overview'))
    runs = [r for r in overview['runs'] if r['source_type'] == 'tfevents' and r['point_count'] >= 100000]
    assert len(runs) >= 2, 'Use the existing two-server 100k mock fixture.'
    ids = [r['id'] for r in runs[:2]]
    report, errors = {}, []
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        context = await browser.new_context(viewport={'width':1600,'height':1000}, reduced_motion='reduce')
        await context.add_init_script('localStorage.setItem("theme","dark");localStorage.setItem("selected-runs",'+json.dumps(json.dumps(ids))+');')
        page = await context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Freeze the existing data flow for reproducible 100k render measurements.
        await page.goto(BASE+'/#/run/'+ids[0])
        await page.get_by_label('自动刷新',exact=True).uncheck()
        await page.get_by_role('link',name='总览',exact=True).click()
        await page.locator('.run-row').nth(2).wait_for()
        await page.evaluate('document.fonts.ready')
        await page.wait_for_timeout(1000)
        # Run previews use the existing downsampled endpoint and retain at most 32 points.
        await page.locator('.sparkline svg').nth(2).wait_for(timeout=10000)
        search = page.get_by_label('搜索 Run', exact=True)
        await search.fill(runs[1]['server'])
        assert await page.locator('.run-row').count() == 1
        await search.fill('')
        await page.get_by_label('按状态筛选', exact=True).select_option('finished')
        assert await page.locator('.run-row').count() >= 1
        await page.get_by_label('按状态筛选', exact=True).select_option('all')
        report['search_and_status_filter'] = True
        colors = await page.locator('.run-row').evaluate_all('rows => Object.fromEntries(rows.map(r=>[r.querySelector("a").hash.split("/").pop(),getComputedStyle(r.querySelector(".run-color")).backgroundColor]))')
        report['fonts'] = await page.evaluate('({body:getComputedStyle(document.body).fontFamily,numbers:getComputedStyle(document.querySelector(".mono")).fontFamily,tabular:getComputedStyle(document.querySelector(".mono")).fontVariantNumeric})')
        await page.screenshot(path=str(OUT/'overview-dark.png'), full_page=True)
        await page.get_by_label('切换主题', exact=True).click()
        await page.wait_for_timeout(150)
        await page.screenshot(path=str(OUT/'overview-light.png'), full_page=True)
        report['reduced_motion'] = await page.locator('.status-running .status-dot').first.evaluate('(el)=>getComputedStyle(el,"::after").animationName') == 'none'
        await page.get_by_label('切换主题', exact=True).click()
        await page.goto(BASE+'/#/run/'+ids[0])
        # Fix the displayed snapshot for repeatable 100k rendering measurements.
        await page.get_by_label('自动刷新', exact=True).uncheck()
        await page.locator('.chart-card[data-points="100000"] canvas').nth(2).wait_for(timeout=30000)
        assert await page.locator('.run-identity .run-color').evaluate('el=>getComputedStyle(el).backgroundColor') == colors[ids[0]]
        await page.get_by_label('EMA 平滑', exact=True).focus()
        await page.keyboard.press('Home')
        for _ in range(30): await page.keyboard.press('ArrowRight')
        assert await page.locator('output').inner_text() == '0.60'
        await page.wait_for_timeout(500)
        assert await page.locator('.chart-card[data-series-count="2"]').count() == 3
        await page.get_by_label('折叠指标导航', exact=True).click()
        assert await page.locator('.tags-collapsed').count() == 1
        await page.get_by_label('展开指标导航', exact=True).click()
        chart = page.locator('.chart').first
        box = await chart.bounding_box()
        await page.mouse.move(box['x']+box['width']*.55, box['y']+80)
        await page.wait_for_timeout(250)
        linked = await page.locator('.chart[data-linked-x]').evaluate_all('els=>els.map(e=>e.dataset.linkedX)')
        assert len(linked) == 3 and len(set(linked)) == 1, linked
        report['linked_crosshair_same_x'] = linked
        await page.mouse.move(80, 80)
        await page.wait_for_timeout(100)
        assert await page.locator('.chart[data-linked-x]').count() == 0
        await page.screenshot(path=str(OUT/'run-dark.png'), full_page=True)
        await page.get_by_label('切换主题', exact=True).click()
        await page.wait_for_timeout(400)
        await page.screenshot(path=str(OUT/'run-light.png'), full_page=True)
        await page.get_by_label('切换主题', exact=True).click()
        await page.wait_for_timeout(250)
        await page.evaluate('''() => {window.uiFrames=[];let last=performance.now();const end=last+2800;
          function frame(now){window.uiFrames.push(now-last);last=now;if(now<end)requestAnimationFrame(frame)}requestAnimationFrame(frame)}''')
        box = await chart.bounding_box()
        await page.mouse.move(box['x']+box['width']*.55, box['y']+80)
        for i in range(14):
            await page.mouse.wheel(0, -40 if i%2 else 40)
            await page.wait_for_timeout(60)
        await page.wait_for_timeout(2000)
        frames = sorted(await page.evaluate('window.uiFrames'))
        report['interaction_100k'] = dict(series=3, points_per_series=100000, layers_per_series=2,
              frame_count=len(frames), median_ms=round(frames[len(frames)//2],2),
              p95_ms=round(frames[int(len(frames)*.95)],2),max_ms=round(max(frames),2),auto_refresh=False)
        await page.mouse.move(80,80)
        await page.get_by_label('横轴', exact=True).select_option('time')
        await page.wait_for_timeout(300)
        assert await page.get_by_label('横轴', exact=True).input_value() == 'time'
        await page.get_by_label('横轴', exact=True).select_option('step')
        await page.get_by_role('link', name='对比', exact=True).click()
        await page.locator('.chart-card[data-points="200000"] canvas').wait_for(timeout=30000)
        assert await page.locator('.legend-row').count() == 2
        legend_colors = await page.locator('.legend-row').evaluate_all('rows=>Object.fromEntries(rows.map(r=>[r.dataset.runId,getComputedStyle(r.querySelector(".run-color")).backgroundColor]))')
        assert all(colors[r] == legend_colors[r] for r in ids)
        await page.locator('.legend-visibility input').first.uncheck()
        assert await page.locator('.legend-row.is-hidden').count() == 1
        await page.locator('.legend-visibility input').first.check()
        await page.locator('.legend-name').first.click()
        assert await page.locator('.legend-row.is-highlighted').count() == 1
        await page.get_by_role('button', name='取消高亮', exact=True).click()
        await page.locator('.browse-metrics').click()
        await page.get_by_label('搜索指标', exact=True).fill('Train/task_reward')
        await page.locator('.metric-results button').filter(has_text='Train/task_reward').first.click()
        await page.locator('.chart-card[data-tag="Train/task_reward"][data-points="200000"]').wait_for()
        await page.wait_for_function('Number(document.querySelector(".chart-card [data-latest]").dataset.latest)>10', timeout=30000)
        report['changed_metric_matches_header'] = True
        await page.wait_for_timeout(400)
        await page.screenshot(path=str(OUT/'compare-dark.png'), full_page=True)
        await page.get_by_label('切换主题', exact=True).click()
        await page.wait_for_timeout(400)
        await page.screenshot(path=str(OUT/'compare-light.png'), full_page=True)
        report['legend_show_hide_highlight_and_fixed_colors'] = True
        report['raw_ema_overlay_and_tag_navigation'] = True
        report['responsive'] = []
        for width in (1280,640):
            await page.set_viewport_size({'width':width,'height':1000})
            for route in ('/', '/run/'+ids[0], '/compare'):
                await page.goto(BASE+'/#'+route)
                await page.wait_for_timeout(250)
                size=await page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})')
                report['responsive'].append(dict(route=route,**size))
                assert size['scroll'] <= size['width'], size
        state_page = await context.new_page()
        copied=json.loads(json.dumps(overview)); copied['servers'][0]['online']=False
        copied['servers'][0]['last_success']=time.time()-600
        copied['servers'][0]['error']='测试：模拟 SSH 断开'
        await state_page.route('**/api/overview', lambda route: route.fulfill(json=copied))
        await state_page.goto(BASE)
        await state_page.locator('.server-card.is-offline .stale-notice').wait_for()
        assert '数据已过期' in await state_page.locator('.stale-notice').inner_text()
        report['offline_stale_card'] = True
        await state_page.close()
        loading_page = await context.new_page()
        async def delay(route):
            await asyncio.sleep(.5); await route.continue_()
        await loading_page.route('**/api/overview',delay)
        await loading_page.goto(BASE)
        await loading_page.get_by_role('status',name='正在加载训练数据').wait_for()
        report['initial_skeleton'] = True
        await loading_page.close()
        report['page_errors'] = errors
        report['screenshots'] = [p.name for p in OUT.glob('*.png') if p.name in ['overview-dark.png','overview-light.png','run-dark.png','run-light.png','compare-dark.png','compare-light.png']]
        report['scope'] = 'frontend only; no backend/API/data transformations modified; screenshots use labelled mock data'
        (OUT/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
        print(json.dumps(report,ensure_ascii=False,indent=2))
        await browser.close()
        assert not errors


asyncio.run(main())
