"""Capture public documentation only from the synthetic workspace with privacy enabled."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import shutil
import urllib.request

from playwright.sync_api import sync_playwright, expect


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',default='http://localhost:8768')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    output = root/'docs/assets'
    output.mkdir(parents=True,exist_ok=True)
    base = args.url.rstrip('/')
    with urllib.request.urlopen(base+'/api/overview',timeout=30) as response:
        view = json.load(response)
    if view.get('demo') is not True:
        raise SystemExit('Refusing capture: the API must explicitly identify a demo workspace')
    runs = {r['name']:r for r in view['runs']}
    selected = [runs[name]['id'] for name in ('policy_baseline','policy_candidate')]
    candidate = selected[1]
    captures, errors = {}, []
    executable = shutil.which('google-chrome') or shutil.which('chromium')
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':executable} if executable else {}))
        try:
            for mode in ('dark','light'):
                context = browser.new_context(viewport=dict(width=1600,height=1100),device_scale_factor=1)
                context.add_init_script('''
                    localStorage.setItem('tm.privacy','true');
                    localStorage.setItem('tm.language','en');
                    localStorage.setItem('theme',%s);
                    localStorage.setItem('selected-runs',%s);
                ''' % (json.dumps(mode),json.dumps(json.dumps(selected))))
                page = context.new_page()
                page.on('pageerror',lambda error:errors.append(str(error)))
                pages = [('overview','/'),('run',f'/run/{candidate}'),
                         ('curriculum',f'/run/{candidate}/curriculum'),
                         ('config',f'/run/{candidate}/config'),('compare','/compare')]
                for name,route in pages:
                    page.goto(base+'/#'+route,wait_until='domcontentloaded')
                    expect(page.locator('.demo-banner')).to_be_visible(timeout=30000)
                    expect(page.locator('.privacy-toggle input')).to_be_checked()
                    expect(page).to_have_title('IterLens')
                    page.wait_for_function('document.fonts.status === "loaded"')
                    if name in ('run','curriculum','compare'):
                        expect(page.locator('.chart-card canvas').first).to_be_visible(timeout=30000)
                        page.wait_for_function("[...document.querySelectorAll('.chart-card')].some(c=>+c.dataset.points>0)")
                    if name=='overview':
                        expect(page.locator('.active-run-card .sparkline svg')).to_have_count(2,timeout=20000)
                    if name=='config':
                        expect(page.locator('.config-files')).to_be_visible(timeout=15000)
                        page.locator('.config-tree details').evaluate_all('(elements)=>elements.forEach(element=>element.open=true)')
                    if name=='compare':
                        details=page.locator('details.config-diff')
                        if details.count():
                            details.evaluate('(element)=>element.open=true')
                        expect(page.locator('.chart-card')).to_have_attribute('data-visible-curves','2')
                    # Config identities should be hidden both as structured data and rendered text.
                    text = page.locator('body').inner_text()
                    for secret in ('demo-researcher','demo-worker.example','synthetic-secret-do-not-display'):
                        assert secret not in text,(name,'unredacted synthetic identity')
                    assert 'NaN' not in text,(name,'invalid numeric fixture')
                    page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
                    file = output/f'demo-{name}-{mode}.png'
                    page.screenshot(path=str(file),animations='disabled',full_page=True)
                    captures[file.relative_to(root).as_posix()] = dict(demo=True,privacy=True,theme=mode,
                        page=name,sha256=hashlib.sha256(file.read_bytes()).hexdigest())
                # The remaining public pages share these same demo records.
                for route,selector in [('/runs','.run-section'),('/appearance','.appearance-page'),('/guide','.guide-page')]:
                    page.goto(base+'/#'+route)
                    expect(page.locator(selector)).to_be_visible(timeout=15000)
                context.close()
        finally:
            browser.close()
    if errors:
        raise AssertionError(errors)
    (output/'captures.json').write_text(json.dumps(captures,indent=2)+'\n')
    print(json.dumps(dict(images=len(captures),demo=True,privacy=True,browser_errors=errors,
                         captured_at=datetime.datetime.now(datetime.timezone.utc).isoformat())))


if __name__=='__main__':
    main()
