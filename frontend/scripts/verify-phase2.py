"""Real-browser UI and 100k-point acceptance on isolated fixtures. Does not touch training."""
import json,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

OUT=Path('artifacts/ui');OUT.mkdir(parents=True,exist_ok=True)
BASE='http://localhost:8768'
http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def overview():return json.load(http.open(BASE+'/api/overview',timeout=20))
data=overview();assert data['demo']
large=[r for r in data['runs'] if r['source_type']=='tfevents' and r['point_count']>=300000]
assert len(large)>=2
selected=[r['id'] for r in large[:2]]
report={'screenshots':[],'page_errors':[],'source_runs':len(data['runs'])}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=True,args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1600,'height':1100},device_scale_factor=1,permissions=['clipboard-read','clipboard-write'])
 context.add_init_script('localStorage.setItem("selected-runs",'+json.dumps(json.dumps(selected))+');')
 page=context.new_page();page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
 def goto(route):
  page.goto(BASE+route);page.evaluate('document.fonts.ready');page.wait_for_timeout(250)
 def mode(value):
  goto('/#/appearance');page.get_by_label('外观模式',exact=True).select_option(value)
  expect(page.locator('html')).to_have_attribute('data-theme',value)
 def screenshot(name):
  path=OUT/(name+'.png');page.screenshot(path=str(path),full_page=True);report['screenshots'].append(str(path))
 # Five requested views in both modes.
 for current in ['dark','light']:
  mode(current)
  goto('/#/');expect(page.locator('.gpu-dial').first).to_be_visible();expect(page.locator('.sparkline svg')).to_have_count(3,timeout=30000);screenshot('phase2-overview-'+current)
  goto('/#/run/'+selected[0]);expect(page.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=30000)
  expect(page.locator('.chart-card canvas').first).to_be_visible();screenshot('phase2-run-'+current)
  goto('/#/compare');expect(page.locator('.chart-card[data-points="200000"]')).to_be_visible(timeout=30000);screenshot('phase2-compare-'+current)
  goto('/#/appearance');expect(page.locator('input[type=color]')).to_have_count(34,timeout=10000)
  screenshot('phase2-appearance-'+current)
  goto('/guide');expect(page.locator('.guide-article h1')).to_have_text('三分钟快速开始');screenshot('phase2-guide-'+current)
 # All preset / mode variants.
 presets=['Grove','Flare','Volt','Vector','Alloy','Frost','Tide','Clay','Iris','Glacier','Aurora','Mono','Solar','高对比']
 for preset in presets:
  goto('/#/appearance')
  page.locator('.preset-option').filter(has=page.locator('strong',has_text=preset)).click()
  for current in ['dark','light']:
   page.get_by_label('外观模式',exact=True).select_option(current)
   assert page.locator('.contrast-panel li').count()==0
 report['presets_and_AA_pairs']=f'{len(presets)*2} variants passed'
 goto('/#/appearance');page.locator('.preset-option').filter(has=page.locator('strong',has_text='Aurora')).click();page.get_by_label('外观模式',exact=True).select_option('dark')
 color=page.get_by_label('颜色 accent',exact=True);color.fill('#ff77bb')
 assert page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()')=='#ff77bb'
 # Custom run color persists across overview / details / comparison.
 expect(page.get_by_label('Run覆盖颜色',exact=True)).to_be_visible()
 page.get_by_label('选择Run颜色',exact=True).select_option(selected[0]);page.get_by_label('Run覆盖颜色',exact=True).fill('#ff00cc')
 before=json.loads(page.evaluate('localStorage.getItem("tm.theme.v1")'))
 for preset in ['Tide','Aurora']:
  page.locator('.preset-option').filter(has=page.locator('strong',has_text=preset)).click()
 assert json.loads(page.evaluate('localStorage.getItem("tm.theme.v1")'))==before
 with page.expect_download() as download:page.get_by_role('button',name='导出JSON',exact=True).click()
 path=download.value.path();exported=json.loads(Path(path).read_text());assert exported==before
 page.get_by_role('button',name='重置为当前预设',exact=True).click()
 page.locator('input[type=file]').set_input_files({'name':'theme.json','mimeType':'application/json','buffer':json.dumps(exported).encode()})
 expect(page.get_by_text('主题已导入',exact=True)).to_be_visible()
 assert json.loads(page.evaluate('localStorage.getItem("tm.theme.v1")'))==before
 report['export_import_roundtrip']=True
 page.get_by_label('颜色 text-primary',exact=True).fill(before['colors']['bg-card'])
 expect(page.locator('.contrast-panel li').first).to_be_visible()
 page.get_by_role('button',name='重置为当前预设',exact=True).click()
 report['low_contrast_warning_nonblocking']=True
 # Guide search, copy, section anchors and language persistence.
 goto('/guide');page.get_by_label('搜索文档',exact=True).fill('mjlab')
 expect(page.locator('.guide-results')).to_contain_text('mjlab')
 page.locator('.guide-results a').filter(has=page.locator('b',has_text='训练框架与日志格式')).click()
 expect(page.locator('.guide-article h1')).to_have_text('训练框架与日志格式')
 page.get_by_label('搜索文档',exact=True).fill('')
 page.locator('.guide-toc a').filter(has_text='MuJoCo与自写日志').click()
 expect(page.locator('.guide-article h2').filter(has_text='MuJoCo与自写日志')).to_be_in_viewport()
 goto('/guide');page.get_by_role('button',name='复制代码',exact=True).first.click()
 expect(page.get_by_role('button',name='已复制',exact=True)).to_be_visible()
 assert 'iterlens add' in page.evaluate('navigator.clipboard.readText()')
 page.get_by_label('界面语言',exact=True).select_option('en')
 expect(page.locator('.guide-page > .page-heading h1')).to_have_text('User guide')
 expect(page.locator('.guide-article h1')).to_have_text('Three-minute quick start')
 page.reload();expect(page.locator('html')).to_have_attribute('lang','en')
 goto('/#/appearance');expect(page.locator('.appearance-page h1')).to_have_text('Appearance')
 report['guide_search_copy_anchor_and_language']=True
 # Custom color on actual live chart; mode change retains chart identity, zoom and makes no scalar requests.
 page.get_by_label('Choose a Run color',exact=True).select_option(selected[0]);page.get_by_label('Run override color',exact=True).fill('#ff00cc')
 goto('/#/run/'+selected[0]);page.get_by_label('Auto-refresh',exact=True).uncheck()
 chart=page.locator('.chart-card[data-points="100000"]').first;expect(chart).to_be_visible(timeout=30000)
 element=chart.locator('.chart');identifier=element.get_attribute('_echarts_instance_');assert identifier
 box=element.bounding_box();page.mouse.move(box['x']+box['width']*.5,box['y']+box['height']*.5);page.mouse.wheel(0,-200);page.wait_for_timeout(300)
 zoom=element.get_attribute('data-zoom-range')
 requests=[];page.on('request',lambda req:requests.append(req.url) if '/scalars?' in req.url else None)
 start=time.monotonic();page.get_by_label('Toggle theme',exact=True).click();page.wait_for_timeout(300)
 assert element.get_attribute('_echarts_instance_')==identifier
 assert element.get_attribute('data-zoom-range')==zoom
 assert not requests,requests
 colored=chart.locator('canvas').first.evaluate('canvas=>{const a=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;let n=0;for(let i=0;i<a.length;i+=4)if(a[i]>240&&a[i+1]<20&&a[i+2]>180)n++;return n}')
 assert colored>10,colored
 report['theme_keeps_chart_zoom_and_no_refetch']=True;report['custom_run_color_canvas_pixels']=colored
 # Reduced-motion and mobile layout.
 reduced=browser.new_context(reduced_motion='reduce',viewport={'width':390,'height':844})
 mobile=reduced.new_page();mobile.goto(BASE+'/#/');mobile.wait_for_timeout(500)
 assert mobile.locator('.status-running .status-dot').first.evaluate('el=>getComputedStyle(el).animationName')=='none'
 assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
 report['reduced_motion_and_mobile']=True
 reduced.close()
 # Same dataset, browser and gestures for phase-1 baseline vs new UI.
 def performance(base):
  perf=browser.new_page(viewport={'width':1600,'height':1100})
  perf.goto(base+'/#/run/'+selected[0]);perf.get_by_label('自动刷新',exact=True).uncheck()
  expect(perf.locator('.chart-card[data-points="100000"]').first).to_be_visible(timeout=30000)
  perf.wait_for_timeout(400)
  loc=perf.locator('.chart-card[data-points="100000"] .chart').first;rect=loc.bounding_box()
  perf.evaluate('window.__frames=[];window.__last=performance.now();window.__record=true;function tick(t){if(!window.__record)return;window.__frames.push(t-window.__last);window.__last=t;requestAnimationFrame(tick)}requestAnimationFrame(tick)')
  for i in range(24):
   perf.mouse.move(rect['x']+rect['width']*(.2+(i%8)*.075),rect['y']+100)
   perf.mouse.wheel(0,-40 if i<12 else 40);perf.wait_for_timeout(25)
  frames=perf.evaluate('window.__record=false;window.__frames.filter(x=>x>0).sort((a,b)=>a-b)')
  result={'median_ms':frames[len(frames)//2],'p95_ms':frames[int(len(frames)*.95)],'frames':len(frames),'points_per_chart':100000}
  perf.close();return result
 baseline=performance('http://localhost:8770');current=performance(BASE)
 report['interaction_baseline']=baseline;report['interaction_current']=current
 assert current['median_ms']<=max(25,baseline['median_ms']*1.5)
 assert current['p95_ms']<=max(80,baseline['p95_ms']*1.5)
 browser.close()
assert not report['page_errors'],report['page_errors']
(OUT/'phase2-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False,indent=2))
