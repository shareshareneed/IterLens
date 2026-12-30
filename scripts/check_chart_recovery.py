"""Browser regression with synthetic API responses; never connects to monitored servers."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import threading
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright, expect


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=Path(__file__).resolve().parents[1]/'frontend/dist')
    args=parser.parse_args()
    if not (args.dist/'index.html').is_file():raise SystemExit('Build the frontend first, or pass --dist')
    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self,*_):pass
    server=ThreadingHTTPServer(('localhost',0),partial(QuietHandler,directory=str(args.dist)))
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    runs=[dict(id=name,server='demo',name=name,path=f'/demo/{name}',source_type='tfevents',
        status='running',last_step=99999,latest_step=99999,last_event_time=1000,point_count=100000,
        data_version=1,error=None,present=1,latest=[],metadata={}) for name in ('a','b')]
    points=[[i,float(i%31),1000+i] for i in range(100000)]
    scalars=json.dumps(dict(tag='reward',total=len(points),nonfinite_count=0,points=points))
    glossary={
        'learning_rate':dict(zh=dict(label='学习率',description='优化器更新步长'),en=dict(label='Learning rate',description='Optimizer step size'),source='synthetic fixture'),
        'risk_cost':dict(zh=dict(label='几何风险',description='估计几何风险代价'),en=dict(label='Geometry risk',description='Estimated geometry risk cost'),source='synthetic fixture',kind='reward')}
    fields={'algorithm.learning_rate':.001,'algorithm.class_name':'PPO','original_reward_terms.risk_cost':-2,'undocumented_parameter':9}
    snapshot=dict(version=1,created_at=1000,checked_at=1000,flat=fields,sources={'original_reward_terms.risk_cost':'config.json'},
        files=[dict(path='config.json',size=100,flat=fields,raw='{}')],cmdline=None,git={},resume={},seed={},environment={})
    studies={}
    errors=[];failure=['scalars']
    def api(route):
        path=urlsplit(route.request.url).path
        if path.endswith('/stream'):
            route.fulfill(content_type='text/event-stream',body='event: ready\ndata: {}\n\n');return
        if path.startswith('/api/runs/b/') and path.endswith('/'+failure[0]):
            route.fulfill(status=503,content_type='application/json',body='{"detail":"synthetic unavailable source"}');return
        if path.endswith('/scalars'):
            route.fulfill(content_type='application/json',body=scalars);return
        if path=='/api/run-selection':
            ids=parse_qs(urlsplit(route.request.url).query).get('id',[])
            data=[r for r in runs if r['id'] in ids]
        elif path in ('/api/overview','/api/dashboard'):
            data=dict(runs=runs,servers=[dict(name='demo',ssh_host='demo',online=True,last_success=1000,
                error=None,gpu_error=None,gpus=[])],time=1000,demo=True,poll_interval_sec=15,offline_hide_hours=6)
        elif path.endswith('/tags'):
            data=[dict(tag='reward',canonical_key='reward.mean',category='reward',label='Reward',
                       count=100000,last_step=99999,nonfinite_count=0)]
        elif path.endswith('/pages/selection'):
            data=dict(version=1,run_id='a',split='dev',protocol='quality-v2',objective='task score',
                      candidates=[dict(step=200,reason='sample reason')])
        elif path.endswith('/lab'):
            data=dict(parents=[],changes=[],pace=dict(seconds=2,step=99999,tag='metric'),study=studies.get('a'))
        elif path=='/api/runs/a/study':
            data={**studies.get('a',{}),**route.request.post_data_json}
            data['revision']+=1
            studies['a']=data
        elif path=='/api/models':
            data=dict(omitted=0,runs=[dict(r,steps=[100,200],study=studies.get(r['id'],{})) for r in runs])
        elif path=='/api/compare/config':data=dict(rows=[])
        elif path=='/api/ui-config':data=dict(config_help=glossary)
        elif path.endswith('/config'):data=dict(versions=[dict(version=1,created_at=1000,checked_at=1000)],current=snapshot,note=dict(text='',tags=[]))
        else:data={}
        route.fulfill(content_type='application/json',body=json.dumps(data))
    try:
        with sync_playwright() as p:
            executable=shutil.which('google-chrome') or shutil.which('chromium')
            browser=p.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':executable} if executable else {}))
            try:
                page=browser.new_page(viewport=dict(width=1440,height=1000))
                page.add_init_script("localStorage.setItem('selected-runs','[\"a\",\"b\"]');if(!localStorage.getItem('tm.language'))localStorage.setItem('tm.language','en');")
                page.on('pageerror',lambda error:errors.append(str(error)))
                page.route('**/api/**',api)
                page.goto(f'http://localhost:{server.server_port}/#/compare')
                page.locator('.compare-axis details > summary').first.click()
                page.locator('.chart-toolbar select:has(option[value="100000"])').select_option('100000')
                chart=page.locator('.comparison-workspace .chart-card')
                expect(chart).to_have_attribute('data-visible-curves','1',timeout=20000)
                expect(chart).to_have_attribute('data-points','100000')
                expect(chart.locator('.chart-error')).to_contain_text('503')
                failure[0]='none'
                page.locator('.workspace-header button:has(.refresh-label)').click()
                expect(chart).to_have_attribute('data-points','200000',timeout=20000)
                expect(chart.locator('.chart-error')).to_have_count(0)
                failure[0]='tags';page.reload()
                page.locator('.compare-axis details > summary').first.click()
                page.locator('.chart-toolbar select:has(option[value="100000"])').select_option('100000')
                expect(chart).to_have_attribute('data-visible-curves','1',timeout=20000)
                expect(chart.locator('.chart-error')).to_have_count(0)
                failure[0]='none'
                page.locator('.workspace-header button:has(.refresh-label)').click()
                expect(chart).to_have_attribute('data-visible-curves','2',timeout=20000)
                expect(chart).to_have_attribute('data-points','200000')
                chart.locator('canvas').first.hover();page.mouse.wheel(0,-300)
                page.wait_for_timeout(100)
                page.evaluate("localStorage.setItem('tm.language','zh')")
                page.goto(f'http://localhost:{server.server_port}/#/run/a/config');page.reload()
                reward=page.locator('[data-reward-key="risk_cost"]')
                expect(reward).to_contain_text('几何风险');expect(reward).to_contain_text('-2')
                search=page.locator('.config-files input[type="search"]')
                search.fill('学习率');expect(page.locator('.config-tree')).to_contain_text('优化器更新步长')
                search.fill('undocumented_parameter');expect(page.locator('.config-tree')).to_contain_text('尚未收录说明')
                fields['algorithm.class_name']='StudentDistillation';page.reload()
                expect(page.locator('.config-objective-note')).to_contain_text('环境奖励记录不等于实际优化目标')
                page.evaluate("localStorage.setItem('tm.language','en')");page.reload()
                expect(page.locator('[data-reward-key="risk_cost"]')).to_contain_text('Geometry risk')
                runs[0]['metadata'] = dict(iteration=99999,total_iterations=100000)
                runs[0]['plugin_pages'] = ['selection']
                page.goto(f'http://localhost:{server.server_port}/#/run/a/lab')
                page.reload()
                expect(page.locator('.external-selection')).to_contain_text('sample reason')
                expect(page.locator('.external-selection')).to_contain_text('Unconfirmed')
                page.get_by_text('Connect an external selector', exact=True).click()
                page.evaluate('Object.defineProperty(navigator, "clipboard", {value:{writeText:t=>window.brief=t}})')
                page.get_by_role('button', name='Copy instructions for an agent').click()
                brief = page.evaluate('window.brief')
                assert '"run_id": "a"' in brief and '/demo/' not in brief
                page.locator('.privacy-toggle input').check()
                expect(page.get_by_role('button', name='Copy instructions for an agent')).to_have_count(0)
                page.locator('.privacy-toggle input').uncheck()
                expect(page.locator('.budget')).not_to_be_visible()
                page.get_by_role('button', name='Estimate budget').click()
                page.get_by_label('Extra steps').fill('250')
                expect(page.locator('.budget')).to_contain_text('100,250')
                expect(page.locator('.budget')).to_contain_text('00:08:22')
                page.get_by_label('Seconds per step').fill('1')
                expect(page.locator('.budget')).to_contain_text('00:04:11')
                page.get_by_role('button', name='Evaluation results').click()
                page.get_by_text('Import evaluation JSON for this page only').click()
                def upload(**fields):
                    payload = dict(run_id='a', metric='error', direction='min', protocol='validation-v1', split='dev',
                                   scores=[dict(step=step, case=key, value=value)
                                           for step, pair in [(100,(3,2)),(200,(1,2)),(300,(4,1))]
                                           for key,value in zip(('A','B'),pair)])
                    payload.update(fields)
                    page.get_by_label('Import evaluation JSON').set_input_files(
                        dict(name='validation.json',mimeType='application/json',buffer=json.dumps(payload).encode()))
                upload()
                page.locator('details.decision > summary').click()
                expect(page.locator('.decision dd').first).to_have_text('200')
                expect(page.locator('.decision')).to_contain_text('1 down · 1 up')
                expect(page.locator('.screen-board')).to_have_count(0)
                upload(run_id='different')
                expect(page.locator('.lab-card [role=alert]')).to_contain_text('Previous data retained')
                expect(page.locator('.decision dd').first).to_have_text('200')
                upload(split='test')
                expect(page.locator('.lab-card').filter(has_text='validation-v1').first).to_contain_text('confirmation only')
                expect(page.locator('.decision')).to_have_count(0)
                page.get_by_role('button',name='Research record', exact=True).click()
                page.get_by_role('button',name='Edit research record').click()
                page.get_by_label('Research objective').fill('Out-of-sample task accuracy')
                page.get_by_label('Steps to retain').fill('200')
                page.get_by_role('button',name='Save research record').click()
                expect(page.locator('.research-record')).to_contain_text('Out-of-sample task accuracy')
                page.get_by_role('link',name='Models',exact=True).click()
                expect(page.locator('.inventory')).to_contain_text('Out-of-sample task accuracy')
                expect(page.locator('.model-rank')).to_have_count(0)
                page.get_by_role('button', name='Selection tools', exact=True).click()
                page.locator('details.lab-card summary').first.click()
                files=[]
                for rid,score in [('a',3),('b',2)]:
                    for metric,lower in [('loss',True),('accuracy',False)]:
                        payload = dict(run_id=rid,metric=metric,direction='min' if lower else 'max',protocol='common',
                                       split='dev',scores=[dict(step=200,case='task',value=score)])
                        files.append(dict(name=rid+metric+'.json',mimeType='application/json',buffer=json.dumps(payload).encode()))
                page.get_by_label('Import score files').set_input_files(files)
                first=page.locator('.library-grid tbody tr').first
                expect(first.locator('a')).to_have_attribute('href','#/run/b/lab')
                page.locator('.rule-editor summary').click()
                page.get_by_role('button',name='Move up accuracy').click()
                expect(first.locator('a')).to_have_attribute('href','#/run/a/lab')
                page.get_by_label('Maximum',exact=True).fill('2')
                expect(first.locator('a')).to_have_attribute('href','#/run/b/lab')
                page.get_by_label('Ranking scope').select_option('a')
                expect(page.locator('.library-grid tbody tr')).to_have_count(1)
                page.get_by_label('Goal name').fill('task accuracy')
                page.get_by_role('button',name='Move up accuracy').click()
                page.get_by_role('button',name='Save goal').click()
                expect(page.locator('.goal-choices')).to_contain_text('task accuracy')
                goal=studies['a']['goals'][0]
                assert [m['name'] for m in goal['metrics']]==['accuracy','loss']
                assert set(goal)=={'panel','protocol','name','task','minimum','baseline','metrics','source'}
                assert studies['a']['keep']==[200]
                page.reload()
                page.get_by_label('Ranking scope').select_option('a')
                expect(page.locator('.goal-choices')).to_contain_text('Reimport')
                page.get_by_label('Import score files').set_input_files(files[::-1])
                expect(page.locator('.goal-result')).to_contain_text('200')
                expect(page.locator('.rule-editor summary')).to_contain_text('accuracy ↑')
                for file in files:
                    file['buffer']=file['buffer'].replace(b'"task"',b'"different-case"')
                page.get_by_label('Import score files').set_input_files(files)
                expect(page.locator('.goal-choices')).to_contain_text('Reimport')
                expect(page.locator('.model-rank')).to_have_count(0)
                assert not errors,errors
            finally:browser.close()
    finally:
        server.shutdown();server.server_close();thread.join()
    print('PASS: plugin-free error minimization, matched case changes, held-out split and budget calculation.')
    print('PASS: failed scalar/tag sources isolated; recovery restores two 100k-point curves; zoom has no browser errors.')
    print('PASS: bilingual reward/parameter explanations, Chinese description search, unknown fields and distillation objective notice.')


if __name__=='__main__':main()
