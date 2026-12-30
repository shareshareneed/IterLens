"""Configuration UI end-to-end checks using the local synthetic config-mock server."""
import csv,io,json,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE='http://localhost:8768';OUT=Path('artifacts/config');OUT.mkdir(exist_ok=True)
http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
overview=json.load(http.open(BASE+'/api/overview'));assert overview['demo'];runs=overview['runs'];assert len(runs)==2
ids=[r['id'] for r in runs];report={'checks':[],'page_errors':[],'screenshots':[]}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox']);c=b.new_context(viewport={'width':1600,'height':1100},permissions=['clipboard-read','clipboard-write'])
 c.add_init_script('localStorage.setItem("selected-runs",'+json.dumps(json.dumps(ids))+');')
 page=c.new_page();page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
 def goto(route):page.goto(BASE+route);page.evaluate('document.fonts.ready');expect(page.get_by_label('隐私模式',exact=True)).to_be_visible()
 def shot(name):
  page.evaluate('window.scrollTo(0,0)');page.wait_for_timeout(200);path=OUT/(name+'.png');page.screenshot(path=str(path),full_page=True);report['screenshots'].append(str(path))
 goto('/#/run/'+ids[0]+'/config');expect(page.locator('.config-page')).to_be_visible();expect(page.get_by_label('配置版本',exact=True)).to_be_visible()
 expect(page.locator('.config-file-tabs')).to_contain_text('config.yaml')
 page.get_by_label('搜索配置',exact=True).fill('pair');expect(page.locator('.config-tree')).to_contain_text('[\n  1,\n  2\n]')
 page.get_by_label('搜索配置',exact=True).fill('api_token');expect(page.locator('.config-tree')).to_contain_text('***')
 page.get_by_role('button',name='原文',exact=True).click();expect(page.locator('.config-raw')).to_contain_text('api_token: \'***\'');assert 'fake-secret-never-store' not in page.locator('body').inner_text()
 page.get_by_role('button',name='解析',exact=True).click();page.get_by_label('搜索配置',exact=True).fill('rewards')
 expect(page.locator('.config-changed')).to_contain_text('0.75');page.get_by_label('配置版本',exact=True).select_option('1');expect(page.locator('.config-tree')).to_contain_text('0.5')
 page.get_by_label('配置版本',exact=True).select_option('latest');expect(page.locator('.config-tree')).to_contain_text('0.75')
 page.get_by_label('备注',exact=True).fill('Useful candidate');page.get_by_label('标签（逗号分隔）',exact=True).fill('selected, seed11');page.get_by_role('button',name='保存备注',exact=True).click();expect(page.get_by_role('status')).to_contain_text('备注已保存')
 page.reload();expect(page.get_by_label('备注',exact=True)).to_have_value('Useful candidate');page.get_by_label('搜索配置',exact=True).fill('');shot('run-config')
 report['checks'].append('unknown YAML tags, raw/parsed sanitization, historical versions with changes, local note persistence')
 goto('/#/');expect(page.locator('.active-run-card').first).to_contain_text('Useful candidate');expect(page.locator('.run-config-summary').first).to_contain_text('num_envs');shot('config-overview')
 goto('/#/compare');expect(page.locator('.config-diff table')).to_contain_text('rewards.gap.weight')
 assert page.locator('.config-diff table').get_by_text('pair',exact=True).count()==0
 expect(page.locator('.diff-chips').first).to_contain_text('rewards.gap.weight')
 expect(page.locator('.config-ratio').first).to_be_visible();shot('config-comparison')
 page.get_by_label('显示全部配置',exact=True).check();expect(page.locator('.config-diff table')).to_contain_text('pair')
 page.get_by_label('基准 Run',exact=True).select_option(ids[1]);expect(page.locator('.config-baseline')).to_contain_text(runs[1]['name'])
 page.get_by_label('隐私模式',exact=True).check();assert '/root/private-experiment' not in page.locator('body').inner_text()
 for label in ['CSV','Markdown']:
  with page.expect_download() as download:page.get_by_role('button',name=label,exact=True).click()
  data=Path(download.value.path()).read_text();assert 'fake-secret-never-store' not in data and '/root/private-experiment' not in data
  assert 'rewards.gap.weight' in data
 report['checks'].append('expanded grouped diff, only-different/all, selected baseline/ratios/chips, redacted CSV/Markdown')
 goto('/#/run/'+ids[0]+'/config');page.get_by_label('搜索配置',exact=True).fill('resume');expect(page.locator('.config-tree')).not_to_contain_text('/root/private-experiment')
 page.get_by_role('button',name='复制值',exact=True).click();assert '/root/private-experiment' not in page.evaluate('navigator.clipboard.readText()')
 page.get_by_role('button',name='原文',exact=True).click();assert '/root/private-experiment' not in page.locator('.config-raw').inner_text();shot('config-private')
 report['checks'].append('privacy covers tree, raw text, clipboard, summary, comparison and export')
 # Unknown hosts/usernames in config raw text are registered independently of server aliases.
 def custom_identity(route):
  response=route.fetch();payload=response.json();snapshot=payload.get('current')
  if snapshot:
   snapshot['flat']['hostname']='unlisted-private-node';snapshot['files'][0]['flat']['hostname']='unlisted-private-node'
   snapshot['files'][0]['flat']['username']='private-person';snapshot['files'][0]['raw']+='\nhostname: unlisted-private-node\nusername: private-person\n'
  route.fulfill(json=payload)
 page.route('**/api/runs/'+ids[0]+'/config*',custom_identity);page.reload();page.get_by_role('button',name='原文',exact=True).click()
 expect(page.locator('.config-raw')).not_to_contain_text('unlisted-private-node');expect(page.locator('.config-raw')).not_to_contain_text('private-person')
 page.unroute('**/api/runs/'+ids[0]+'/config*',custom_identity)
 report['checks'].append('unknown raw-file hostname/username redaction without obscuring dot-path config keys')

 goto('/#/run/'+ids[0]);page.get_by_label('自动刷新',exact=True).uncheck();expect(page.locator('.chart-card[data-tag="Train/mean_reward"][data-points="100000"]')).to_be_visible(timeout=60000)
 expect(page.get_by_label('EMA 平滑',exact=True)).to_have_value('0.6');assert page.locator('.chart-card[data-tag="Loss/constant"]').count()==0
 other=page.locator('.metric-section[data-metric-group="other"]');expect(other).to_contain_text('Loss/constant')
 page.locator('.metric-section[data-metric-group="loss"]').scroll_into_view_if_needed();chart=page.locator('.chart-card[data-tag="Loss/value"]');chart.scroll_into_view_if_needed();expect(chart).to_be_visible(timeout=20000)
 assert chart.bounding_box()['width']<=640
 page.get_by_label('EMA 平滑',exact=True).fill('0');page.reload();expect(page.get_by_label('EMA 平滑',exact=True)).to_have_value('0')
 goto('/#/run/'+ids[0]+'/curriculum');page.locator('.curriculum-grid').scroll_into_view_if_needed();area=page.locator('.chart-card[data-kind="area"]');area.scroll_into_view_if_needed();expect(area).to_be_visible(timeout=20000);expect(area).to_have_attribute('data-percent','true')
 page.get_by_label('显示原始数量',exact=True).check();expect(area).to_have_attribute('data-percent','false');shot('config-curriculum-counts')
 page.get_by_label('显示原始数量',exact=True).uncheck();shot('config-curriculum-shares')
 report['checks'].append('EMA default/persistence, constants under Other, single-chart width, stacked shares/count switch')
 goto('/#/run/'+ids[0]);expect(page.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=60000)
 element=page.locator('.chart-card[data-tag="Train/mean_reward"] .chart');element.scroll_into_view_if_needed();box=element.bounding_box();page.wait_for_timeout(300)
 page.evaluate('window.__frames=[];window.__last=performance.now();window.__record=true;function tick(t){if(!window.__record)return;window.__frames.push(t-window.__last);window.__last=t;requestAnimationFrame(tick)}requestAnimationFrame(tick)')
 for i in range(20):page.mouse.move(box['x']+box['width']*(.2+i%8*.07),box['y']+100);page.mouse.wheel(0,-35 if i<10 else 35);page.wait_for_timeout(25)
 frames=page.evaluate('window.__record=false;window.__frames.filter(x=>x>0).sort((a,b)=>a-b)');report['100k_interaction']={'median_ms':frames[len(frames)//2],'p95_ms':frames[int(len(frames)*.95)]}
 assert report['100k_interaction']['median_ms']<30 and report['100k_interaction']['p95_ms']<80
 b.close()
assert not report['page_errors'],report['page_errors']
(OUT/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
