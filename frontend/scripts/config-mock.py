"""Two local, synthetic runs with real bounded config collection; no SSH or training."""
import asyncio,json,math,time
from pathlib import Path
import uvicorn
from backend.app import create_app
from backend.config import Config,Server,RunSource
from backend.collector import Collector
root=Path.cwd()/'artifacts/config/mock';root.mkdir(parents=True,exist_ok=True)
paths=[]
for i in range(2):
 path=root/f'run-{i}';path.mkdir(exist_ok=True);paths.append(path)
 (path/'train.log').write_text('Learning iteration 1/100\nMean reward: 1\n')
 (path/'config.yaml').write_text(f'''seed: 11
num_envs: 1024
pair: !!python/tuple [1, 2]
api_token: fake-secret-never-store
rewards:
  gap:
    weight: {0.5 if i==0 else 1.0}
resume: /root/private-experiment/old/run-{i}/model.pt
''')
config=Config((Server('mock-config-host','local',tuple(str(path) for path in paths),sources=tuple(RunSource(str(path),source='textlog',mode='auto',config_search_up=0,summary_keys=('seed','num_envs','rewards.gap.weight'),diff_pinned=('rewards.gap.*',),curriculum={'tag_pattern':r'^Curriculum/(?P<terrain>[^/]+)/LV(?P<level>\d+)$'}) for path in paths)),),root/'cache',demo=True,running_threshold_sec=86400)
app=create_app(config,collect=False)
async def main():
 async def publish(_):pass
 collector=Collector(config,app.state.db,publish)
 await collector.cycle(config.servers[0])
 for i,run in enumerate(app.state.db.overview(config)['runs']):
  app.state.db.insert_points(run['id'],'fixture',[(tag,step,30+math.sin(step/100) if tag=='Train/mean_reward' else (0.1+step/100000 if tag=='Loss/value' else 42.),time.time()-10000+step/10) for step in range(100000) for tag in ['Train/mean_reward','Loss/value','Loss/constant']])
  app.state.db.insert_points(run['id'],'curriculum',[(f'Curriculum/tile/LV{level}',step*250,float(level+step+1),time.time()-100+step) for step in range(12) for level in range(4)])
  if not i:
   latest=app.state.db.config_history(run['id'])['current']
   # Genuine fixture change; capture it with the same file hash/version logic.
   path=Path(run['path']);(path/'config.yaml').write_text((path/'config.yaml').read_text().replace('weight: 0.5','weight: 0.75'))
   collector.config_attempts.clear()
   with app.state.db.connect() as con:con.execute('UPDATE run_config SET checked_at=0 WHERE run_id=?',(run['id'],))
   await collector.collect_configs(config.servers[0],[dict(id=run['id'],path=run['path'],config_index=0,config_process={})])
 app.state.db.server_result('mock-config-host',True,gpus=[])
 print('MOCK_READY',flush=True)
 await uvicorn.Server(uvicorn.Config(app,host='localhost',port=8768,log_level='warning')).serve()
asyncio.run(main())
