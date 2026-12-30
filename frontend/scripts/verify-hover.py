"""Hover regression against backend.demo_dashboard on port 8767; uses no remote resources."""
import json
from pathlib import Path
import urllib.request

from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
BASE='http://localhost:8767'


def main():
    http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    data=json.load(http.open(BASE+'/api/overview'))
    assert data['demo']
    run=next(r for r in data['runs'] if r['name']=='live_policy_seed11')
    errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox'])
        page=browser.new_page(viewport={'width':1600,'height':1100})
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f"{BASE}/#/run/{run['id']}")
        page.get_by_label('自动刷新',exact=True).uncheck()
        card=page.locator('.chart-card[data-tag="Mean reward"]')
        expect(card).not_to_have_attribute('data-points','0')
        card.scroll_into_view_if_needed()
        box=card.locator('.chart').bounding_box()
        page.mouse.move(box['x']+box['width']*.6,box['y']+box['height']*.5)
        page.wait_for_timeout(150)
        card.locator('canvas').first.evaluate('(el)=>el.dataset.identity="preserved"')
        card.get_by_role('button',name='放大图表 Mean reward',exact=True).click()
        expect(page.get_by_role('dialog')).to_be_visible()
        page.wait_for_timeout(200)
        box=card.locator('.chart').bounding_box()
        for ratio in (.25,.6,.85):
            page.mouse.move(box['x']+box['width']*ratio,box['y']+box['height']*.5)
            page.wait_for_timeout(150)
            count=page.locator('.tooltip-title:visible').count()
            print('expanded tooltip count:',count,flush=True)
            assert count==1,'Other charts are displaying tooltips over the modal'
            expect(card.locator('.tooltip-row:visible')).to_have_count(1)
            expect(page.locator('.chart-card:not(.is-expanded) .tooltip-row:visible')).to_have_count(0)
        page.screenshot(path=str(ROOT/'artifacts/ui/hover-fixed-modal.png'))
        page.mouse.wheel(0,-100)
        page.wait_for_timeout(200)
        zoom=card.locator('.chart').get_attribute('data-zoom-range')
        assert zoom is not None
        page.keyboard.press('Escape')
        expect(page.get_by_role('dialog')).to_have_count(0)
        expect(card.locator('canvas').first).to_have_attribute('data-identity','preserved')
        expect(card.locator('.chart')).to_have_attribute('data-zoom-range',zoom)
        box=card.locator('.chart').bounding_box()
        page.mouse.move(box['x']+box['width']*.5,box['y']+box['height']*.5)
        page.wait_for_timeout(150)
        expect(page.locator('.tooltip-title:visible')).to_have_count(1)
        linked=page.locator('.chart[data-linked-x]')
        assert linked.count()>=2
        assert len(set(linked.evaluate_all('(nodes)=>nodes.map(n=>n.dataset.linkedX)')))==1
        neighbor=page.locator('.chart-card[data-tag="Mean episode length"]')
        neighbor.scroll_into_view_if_needed()
        box=neighbor.locator('.chart').bounding_box()
        page.mouse.move(box['x']+box['width']*.6,box['y']+box['height']*.5)
        page.wait_for_timeout(150)
        expect(neighbor.locator('.tooltip-row:visible')).to_have_count(1)
        expect(card.locator('.tooltip-row:visible')).to_have_count(0)

        page.goto(f"{BASE}/#/run/{run['id']}/curriculum")
        curve=page.locator('.curriculum-grid .chart-card').first
        expect(curve).not_to_have_attribute('data-points','0')
        curve.locator('.chart-expand').click()
        page.wait_for_timeout(200)
        box=curve.locator('.chart').bounding_box()
        page.mouse.move(box['x']+box['width']*.6,box['y']+box['height']*.5)
        page.wait_for_timeout(150)
        expect(page.locator('.tooltip-title:visible')).to_have_count(1)
        expect(curve.locator('.tooltip-row:visible')).to_have_count(10)
        page.keyboard.press('Escape')
        expect(page.locator('.tooltip-title:visible')).to_have_count(0)
        assert not errors,errors
        browser.close()
    report=dict(modal_tooltips=1,foreign_tooltips=0,linked_grid_crosshairs=True,neighbor_hover_restored=True,
                zoom_and_canvas_preserved=True,multi_series_rows=10,browser_errors=errors)
    (ROOT/'artifacts/ui/hover-verification.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report,indent=2))


if __name__=='__main__':main()
