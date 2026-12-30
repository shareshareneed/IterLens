"""Browser acceptance on explicitly synthetic fixtures; never uses remote training data."""
import json,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
OUT=Path('artifacts/ui');BASE='http://localhost:8768'
report={'screenshots':[],'page_errors':[],'checks':[]}
SECRETS=['.'.join(map(str,[192,0,2,10])),'compute-private.example.net','lab-private-node','secretuser','someone@','.'.join(map(str,[198,51,100,10])),'/root/private-lab/runs/V1/student','/root/private-lab/runs/V2/student']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1600,'height':1100},device_scale_factor=1,permissions=['clipboard-read','clipboard-write'])
 context.add_init_script('localStorage.setItem("selected-runs",JSON.stringify(["fixture-0","fixture-1"]));')
 page=context.new_page();page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
 def goto(path):
  page.goto(BASE+path);page.evaluate('document.fonts.ready');expect(page.get_by_label('隐私模式',exact=True)).to_be_visible();page.wait_for_timeout(200)
 def screenshot(name):

  if '/#/run/' in page.url and '/curriculum' not in page.url:
   for lazy in page.locator('.metric-groups .lazy-chart').all():
    lazy.scroll_into_view_if_needed();expect(lazy.locator('.chart-footer')).not_to_contain_text('更新中',timeout=60000)
  if page.url.endswith('/#/'):expect(page.locator('.sparkline svg')).to_have_count(2,timeout=30000)
  page.evaluate('window.scrollTo(0,0)');page.wait_for_timeout(400)
  path=OUT/(name+'.png');page.screenshot(path=str(path),full_page=True);report['screenshots'].append(str(path))
 def private():
  visible=page.locator('body').inner_text()+page.evaluate('Array.from(document.querySelectorAll("[title],[aria-label],option")).map(el=>[el.title,el.getAttribute("aria-label"),el.getAttribute("value")].join(" ")).join("\\n")')
  for secret in SECRETS:assert secret not in visible,secret
 # Overview order and 8-device automatic compact mode.
 goto('/#/');expect(page.locator('.gpu-compact-row')).to_have_count(8)
 assert page.locator('.kpi-strip').bounding_box()['y']<page.locator('.active-runs').bounding_box()['y']<page.locator('.server-grid').first.bounding_box()['y']
 assert page.locator('.server-grid').first.evaluate('el=>getComputedStyle(el).alignItems')=='start'
 expect(page.locator('.run-table')).to_have_count(0)
 expect(page.get_by_role('link', name='全部实验', exact=True)).to_have_attribute('href','#/runs')
 expect(page.locator('.sparkline svg')).to_have_count(2,timeout=30000);screenshot('polish-overview-privacy-off');screenshot('polish-gpu8-compact')
 card=page.locator('.server-card').first;card.get_by_label('GPU显示模式',exact=True).click();expect(card.locator('.gpu-dial')).to_have_count(8)
 card.get_by_label('GPU显示模式',exact=True).click();expect(card.locator('.gpu-compact-row')).to_have_count(8)
 report['checks'].append('overview order, dedicated experiment library, aligned cards and 8-GPU density toggle')
 page.locator('.active-run-card[data-run-id="fixture-0"] header a').click()
 expect(page.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=30000)
 page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
 assert page.evaluate('window.scrollY') > 0
 page.go_back()
 expect(page.locator('.active-runs')).to_be_visible()
 page.wait_for_function('window.scrollY === 0')
 page.locator('.active-run-card[data-run-id="fixture-0"] header a').click()
 expect(page.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=30000)
 expect(page.locator('.run-path')).to_have_text('/root/private-lab/runs/V1/student')
 screenshot('polish-run-privacy-off');page.get_by_label('自动刷新',exact=True).uncheck();page.get_by_label('点数上限',exact=True).select_option('10000')
 # Core-only metrics, duplicate remains available under Other.
 expect(page.locator('.chart-card')).to_have_count(3)
 assert not page.locator('.chart-card[data-tag$="/time"]').count()
 other=page.locator('.metric-section[data-metric-group="other"]');assert not other.locator('.chart-card').count()
 expect(other.locator('.metrics-picker-list')).to_contain_text('Train/mean_reward/time')
 expect(page.get_by_label('EMA 平滑',exact=True)).to_have_value('0.6')
 reward=page.locator('.chart-card[data-tag="Train/mean_reward"]');expect(reward).to_have_attribute('data-series-count','2');expect(reward.locator('.clip-badge')).to_be_visible()
 page.get_by_label('忽略极端值',exact=True).uncheck();expect(reward.locator('.clip-badge')).to_have_count(0)
 page.get_by_label('忽略极端值',exact=True).check()
 page.get_by_label('EMA 平滑',exact=True).fill('0');expect(reward.locator('.chart-footer')).to_contain_text('原始值')
 page.reload();expect(page.get_by_label('EMA 平滑',exact=True)).to_have_value('0')
 page.get_by_label('EMA 平滑',exact=True).fill('0.6');page.get_by_label('点数上限',exact=True).select_option('10000');expect(page.locator('.chart-card[data-points="10000"]')).to_have_count(3,timeout=60000)
 page.get_by_role('button',name='显示全部',exact=True).click();other.scroll_into_view_if_needed();expect(other.locator('.chart-card').first).to_be_visible(timeout=15000)
 page.get_by_role('button',name='只看核心',exact=True).click();expect(page.locator('.chart-card')).to_have_count(3)
 # Time axis uses the original canonical metric, not the duplicate source.
 requests=[];page.on('request',lambda req:requests.append(req.url) if '/scalars?' in req.url else None)
 page.get_by_label('横轴',exact=True).select_option('time');expect(reward.locator('canvas').first).to_be_visible()
 page.wait_for_timeout(400);assert any('x=time' in x and 'tag=Train%2Fmean_reward&' in x for x in requests)
 page.get_by_label('横轴',exact=True).select_option('step')
 report['checks'].append('core defaults, duplicate fold, raw overlay, clipping, EMA=0 persistence and Step/time query semantics')
 # Privacy toggle affects existing charts and does not change API queries.
 expect(reward).to_have_attribute('data-points','10000',timeout=30000)
 requests.clear();page.get_by_label('隐私模式',exact=True).check();page.wait_for_timeout(300);private()
 assert not requests,requests
 expect(page.locator('.run-path')).to_have_text('/root/***/V1/student')
 screenshot('polish-run-privacy-on')
 # Chart tooltip must use the redacted identity.
 chart=reward.locator('.chart');rect=chart.bounding_box();page.mouse.move(rect['x']+rect['width']*.5,rect['y']+100);page.wait_for_timeout(200);private()
 page.reload();expect(page.get_by_label('隐私模式',exact=True)).to_be_checked();private()
 goto('/#/');private();screenshot('polish-overview-privacy-on')
 goto('/#/runs');private()
 goto('/#/compare');expect(page.locator('.chart-card')).to_be_visible();private()
 page.locator('details').filter(has=page.get_by_text('超参差异（仅不同项）',exact=True)).evaluate('el=>el.open=true');private()
 report['checks'].append('privacy across overview, Run, list, comparison, metadata and tooltip; persisted and no scalar refetch')
 # Curriculum: actual snapshot step, sparse stairs and units.
 goto('/#/run/fixture-0/curriculum');expect(page.locator('.chart-card[data-sparse="true"]').first).to_be_visible(timeout=15000)
 assert page.locator('.curriculum-mean').bounding_box()['width']<=page.locator('main').bounding_box()['width']*2/3+2
 expect(page.locator('.chart-footer')).to_contain_text(['点','点','最新快照 step 2,750'])
 expect(page.get_by_text('已采样地形等级',exact=True)).to_be_visible()
 private();report['checks'].append('sparse curriculum step plots, constrained width, snapshot step and labelled units')
 # Compatibility route, guide search, redacted copy and theme export/import.
 goto('/guide/02-servers');assert page.url.endswith('/#/guide/02-servers');private()
 page.get_by_label('搜索文档',exact=True).fill('iterlens add');expect(page.locator('.guide-results')).to_be_visible();private()
 page.get_by_label('搜索文档',exact=True).fill('');page.get_by_role('button',name='复制代码',exact=True).first.click()
 copied=page.evaluate('navigator.clipboard.readText()');assert '***' in copied,copied
 goto('/#/appearance')
 with page.expect_download() as download:page.get_by_role('button',name='导出JSON',exact=True).click()
 exported=Path(download.value.path()).read_text();assert not any(x in exported for x in SECRETS)
 page.locator('input[type=file]').set_input_files({'name':'theme.json','mimeType':'application/json','buffer':exported.encode()})
 expect(page.get_by_text('主题已导入',exact=True)).to_be_visible();private()
 report['checks'].append('legacy guide redirect, search, redacted clipboard and export/import')
 # Default privacy applies before any remote identity is painted.
 fresh=browser.new_context(viewport={'width':1600,'height':1100})
 fresh.route('**/api/ui-config',lambda route:route.fulfill(json={'privacy_default':True,'duplicate_suffixes':['/time']}))
 fresh.add_init_script('window.__leaks=[];new MutationObserver(()=>{if(document.body&&/compute-private\\.example\\.net|183\\.147\\.142\\.40/.test(document.body.innerText))window.__leaks.push(document.body.innerText)}).observe(document,{childList:true,subtree:true});')
 default_page=fresh.new_page();default_page.goto(BASE+'/#/')
 expect(default_page.get_by_label('隐私模式',exact=True)).to_be_checked();expect(default_page.locator('.server-card').first).to_be_visible();assert not default_page.evaluate('window.__leaks')
 fresh.close();report['checks'].append('privacy_default=true suppresses initial identity flash')
 # Stable 100k-point interaction comparison with the pre-polish frontend.
 def performance(base):
  perf=browser.new_page(viewport={'width':1600,'height':1100});perf.goto(base+'/#/run/fixture-0');perf.get_by_label('自动刷新',exact=True).uncheck()
  expect(perf.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=30000);perf.wait_for_timeout(600)
  element=perf.locator('.chart-card[data-points="100000"] .chart').first;box=element.bounding_box()
  identifier=element.get_attribute('_echarts_instance_')
  perf.evaluate('window.__frames=[];window.__last=performance.now();window.__record=true;function tick(t){if(!window.__record)return;window.__frames.push(t-window.__last);window.__last=t;requestAnimationFrame(tick)}requestAnimationFrame(tick)')
  for i in range(24):
   perf.mouse.move(box['x']+box['width']*(.2+(i%8)*.075),box['y']+100);perf.mouse.wheel(0,-40 if i<12 else 40);perf.wait_for_timeout(25)
  frames=perf.evaluate('window.__record=false;window.__frames.filter(x=>x>0).sort((a,b)=>a-b)')
  result={'median_ms':frames[len(frames)//2],'p95_ms':frames[int(len(frames)*.95)],'frames':len(frames),'points_per_chart':100000}
  # Theme changes keep chart identity and zoom, without another request.
  zoom=element.get_attribute('data-zoom-range');refetch=[];perf.on('request',lambda req:refetch.append(req.url) if '/scalars?' in req.url else None)
  perf.get_by_label('切换主题',exact=True).click();perf.wait_for_timeout(250)
  assert element.get_attribute('_echarts_instance_')==identifier;assert element.get_attribute('data-zoom-range')==zoom;assert not refetch
  perf.close();return result
 report['interaction_baseline']=performance('http://localhost:8770');report['interaction_current']=performance(BASE)
 assert report['interaction_current']['median_ms']<=max(25,report['interaction_baseline']['median_ms']*1.5)
 assert report['interaction_current']['p95_ms']<=max(80,report['interaction_baseline']['p95_ms']*1.5)
 report['checks'].append('100k interaction, same chart/zoom on theme change, no scalar refetch')
 browser.close()
assert not report['page_errors'],report['page_errors']
(OUT/'polish-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
