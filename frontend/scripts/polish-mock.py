"""UI-only fixture: remote identities and eight simulated GPUs; never connects remotely."""
import math,time
from pathlib import Path
import uvicorn
from backend.app import create_app
from backend.config import Config,Server
from fastapi.staticfiles import StaticFiles
root=Path.cwd();out=root/'artifacts/ui/polish-mock';out.mkdir(parents=True,exist_ok=True)
servers=(Server('compute-private.example.net','secretuser@'+'.'.join(map(str,[192,0,2,10])),()),Server('lab-private-node','someone@'+'.'.join(map(str,[198,51,100,10])),()))
config=Config(servers,out/'cache',poll_interval_sec=15,running_threshold_sec=864000,demo=True,ui={'privacy_default':False,'duplicate_suffixes':['/time']})
app=create_app(config,collect=False);db=app.state.db;db.register(config)
now=time.time()
for index,server in enumerate(servers):
 run=f'fixture-{index}'
 db.discover_runs(server.name,[dict(id=run,path=f'/root/private-lab/runs/V{index+1}/student',name=f'V{index+1}',last_event_time=now,settings={'metrics_profile':{'pinned':['Train/mean_reward','Train/mean_episode_length','Loss/value']},'curriculum':{'tag_pattern':r'^Curriculum/(?P<terrain>[^/]+)/(?:LV(?P<level>\d+)|level_mean)$'}},metadata={'iteration':99999,'total_iterations':120000,'framework':'rsl_rl','simulator':'MuJoCo','hyperparameters':{'username':'secretuser','path':f'/root/private-lab/runs/V{index+1}/student'}})])
 if not db.tags(run):
  points=[]
  for i in range(100000):
   wall=now-(100000-i)*.05
   reward=(100000 if i==500 else 30+math.sin(i/150)+index)
   points.extend([('Train/mean_reward',i,reward,wall),('Loss/value',i,2/(1+i/1000)+.01*math.sin(i/10),wall),('Train/mean_episode_length',i,400+100*math.sin(i/1000),wall)])
  for i in range(60):
   points.extend([('Train/mean_reward/time',i,30+math.sin(i),now-60+i),('optimizer/adam_steps',i,i,now-60+i),('Loss/learning_rate',i,.001,now-60+i),('alien_metric',i,10+i,now-60+i)])
  for i in range(12):
   for level in range(4):points.append((f'Curriculum/terrain/LV{level}',i*250,float((i+level)%10),now-12+i))
   points.append(('Curriculum/terrain/level_mean',i*250,i/4,now-12+i))
  db.insert_points(run,'mock',points)
 db.server_result(server.name,True,gpus=[dict(index=str(i),name='MOCK GPU · UI fixture',utilization=40+i*7,memory_used=6000+i*1000,memory_total=24576,temperature=50+i*3) for i in range(8 if index==0 else 1)])
if __name__=='__main__':uvicorn.run(app,host='localhost',port=8768,log_level='warning')
