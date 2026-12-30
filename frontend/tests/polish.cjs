const fs=require('fs'),ts=require('typescript'),vm=require('vm'),assert=require('node:assert/strict');
const prefs=new Map();
const localStorage={getItem:key=>prefs.get(key)??null,setItem:(key,value)=>prefs.set(key,value)};
function load(name){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(`src/${name}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,localStorage,URL,require:id=>id==='echarts/core'?require('echarts'):{translate:x=>x}});return exports;}
const {makeRedactor,maskPath,redactDeep}=load('lib/privacy-model');
assert.equal(load('lib/privacy-model').maskIP('2001:db8::1'),'ip-***');assert.equal(load('lib/privacy-model').maskIP('12:30:50'),'12:30:50');
const address=[192,0,2,10].join('.');
const original='/home/secretuser/private/work/runs/V1/student';
const redact=makeRedactor(['compute-private.example.net',`secretuser@${address}`,address],[original]);
for(const value of [address,'compute-private.example.net',`secretuser@${address}`,original,'https://example.org/private/experiment/run.json?token=secret','ssh://other@node.internal/home/other/private/job/student','cmd /root/private-lab/runs/V1/student','user@host:/srv/private/runs/student']){
 const result=redact(value);assert.notEqual(result,value);for(const secret of [address,'compute-private.example.net','secretuser','other@node.internal','/root/private-lab/runs/V1/student'])assert.ok(!result.includes(secret),`${value}: ${result}`);
 assert.equal(redact(result),result,'redaction must be idempotent');
}
assert.ok(!redact('user@host:/srv/private/runs/student').includes('/srv/private/runs/student'));
assert.equal(maskPath('/root/host-***/private/project/V1/student'),'/root/***/V1/student');
assert.equal(maskPath(original),'/home/***/V1/student');
assert.equal(redact('Train/mean_reward/time'),'Train/mean_reward/time');
assert.equal(redact('rewards.gap.weight'),'rewards.gap.weight');
assert.equal(redact('algorithm.num_envs'),'algorithm.num_envs');
assert.equal(redact('/api/runs/123/scalars'),'/api/runs/123/scalars');
assert.equal(redact('config.yaml, metrics.json and hello.py'),'config.yaml, metrics.json and hello.py');
assert.equal(redactDeep({username:'secretuser',host:address,file:original},redact).username,'***');
assert.equal(redactDeep('unregistered-name',redact,'config.username'),'***');
assert.equal(redactDeep('unregistered-node',redact,'config.WORKER_HOSTNAME'),'***');
const m=load('lib/metrics'),tag=(name,category='reward',canonical_key)=>({tag:name,category,canonical_key,count:1,last_step:0,nonfinite_count:0});
const course=(name,terrain,level,step)=>({...tag(name,'curriculum'),curriculum:{terrain,level},last_step:step});
const meanTags=[course('Snapshot/steps/mean','steps',null,100),course('Live/steps/mean','steps',null,120),course('Live/other/mean','other',null,150),course('Snapshot/steps/LV9','steps',9,200)];
assert.equal(m.curriculumMeanTag(meanTags,'steps').tag,'Live/steps/mean');
assert.equal(m.curriculumMeanTag([tag('Curriculum/steps/level_mean')],'steps').tag,'Curriculum/steps/level_mean');
const hiddenCourse={...tag('Curriculum/stairdown/level_mean'),curriculum_superseded:true};
assert.deepEqual(m.prepareTags([hiddenCourse]),[]);
assert.equal(m.curriculumMeanTag([hiddenCourse],'stairdown'),undefined);
assert.equal(m.curriculumMeanTag(meanTags,'absent'),undefined);
const levelMean={...meanTags[1],constant:true};
assert.equal(m.metricVisible(levelMean.tag,{}, {},levelMean),true);
assert.equal(m.metricVisible(levelMean.tag,{hidden:['Live/*']},{},levelMean),false);
assert.equal(m.coreMetric({...levelMean,nonfinite_count:1}),false);
const activeCourse=m.metricGroups([levelMean,meanTags[3]]).find(g=>g.id==='curriculum');
assert.equal(activeCourse.tags.length,1);
assert.equal(activeCourse.tags[0].tag,levelMean.tag);
const data=m.prepareTags([tag('Train/mean_reward'),tag('Train/mean_reward/time'),tag('loss/time','loss'),tag('loss','reward'),tag('alien/time')]);
assert.equal(data[1].duplicate_of,'Train/mean_reward');assert.equal(data[2].duplicate_of,undefined);assert.equal(data[4].duplicate_of,undefined);
assert.equal(m.metricVisible(data[1].tag,{}, {},data[1]),false);
assert.equal(m.metricVisible(data[1].tag,{pinned:['*/time']}, {},data[1]),true);
assert.equal(m.metricVisible('adam_steps',{}, {},tag('adam_steps','other')),false);
assert.equal(m.metricVisible('learning_rate',{pinned:['learning_rate']},{},tag('learning_rate','lr')),true);
assert.equal(m.metricVisible('alien',{}, {},tag('alien','other')),false);
assert.equal(m.metricVisible('alien',{}, {alien:true},tag('alien','other')),true);
assert.ok(m.metricGroups(data).find(g=>g.id==='other').tags.some(t=>t.tag==='Train/mean_reward/time'));
m.setDuplicateSuffixes(['/wall']);assert.equal(m.prepareTags([tag('x'),tag('x/wall')])[1].duplicate_of,'x');assert.equal(m.prepareTags([tag('x'),tag('x/wall')],[{duplicate_suffixes:[]}])[1].duplicate_of,undefined);
const plot=load('charts/plot-options');
const {presetTheme,presetNames,contrast,levelColor,accessiblePalette,curriculumMeanColor}=load('lib/theme-model');
const {color}=require('echarts');
for(const mode of ['dark','light'])for(const preset of presetNames){
 const theme=presetTheme(preset,mode), {colors}=theme;
 const shades=Array.from({length:10},(_,i)=>levelColor(theme,i));
 assert.equal(new Set(shades).size,10);
 for(const [i,c] of shades.entries()){
  const rgb=color.parse(c);
  for(let j=0;j<i;j++){
   const other=color.parse(shades[j]);
   const gap=Math.max(...rgb.map((v,k)=>Math.abs(v-other[k])));
   assert.ok(gap >= (i-j===1?45:30),`${preset} ${mode} LV${j} too close to LV${i}`);
  }
  const stops=plot.barGradient(c,theme).colorStops;
  assert.equal(stops[0].color,c);
  assert.equal(color.toHex(stops.at(-1).color)===color.toHex(c),preset==='contrast');
  for(const stop of stops){
   assert.ok(contrast('#'+color.toHex(stop.color),colors['bg-card'])>=3,`${preset} ${mode} LV${i}`);
  }
 }
 assert.ok(color.parse(levelColor(theme,10)));
 assert.equal(curriculumMeanColor(theme,'a'), colors.accent);
 accessiblePalette[mode].forEach((c,i)=>{colors['chart-'+(i+1)]=c;assert.equal(levelColor(theme,i),c)});
 assert.equal(curriculumMeanColor(theme,'a'), colors['chart-6']);
 theme.runColors.a='#789abc';
 assert.equal(curriculumMeanColor(theme,'a'),'#789abc');
 colors['chart-1']='#123abc';
 assert.equal(levelColor(theme,0),'#123abc');
}
console.log(`PASS: level separation, bar contrast and custom palettes across ${presetNames.length*2} theme variants.`);
assert.equal(plot.compactTick(1000),'1k');assert.equal(plot.compactTick(1500),'1.5k');assert.equal(plot.compactTick(10000),'10k');assert.equal(plot.compactTick(-1500),'-1.5k');
assert.equal(plot.emaValue('a','reward',.6),.6);assert.equal(plot.emaValue('a','curriculum',.6),0);localStorage.setItem('tm.ema.a','0');assert.equal(plot.emaValue('a','loss',.6),0);assert.equal(plot.emaValue('b','loss',.6),.6);
const points=Array.from({length:1000},(_,i)=>[i,i===0?-1e6:i===999?1e6:10,0]);const before=JSON.stringify(points),range=plot.quantileRange([points]);assert.equal(range.clipped,2);assert.ok(range.min<10&&range.max>10);assert.equal(JSON.stringify(points),before);assert.equal(plot.quantileRange([[[0,null,0]]]),null);
console.log('PASS: privacy/idempotence/paths, duplicate/category and override rules, default/core metrics, per-run EMA=0, quantile range and compact ticks.');

const cfg=load('runs/config-model');
const diff={key:'reward.gap.weight',section:'reward',important:true,different:true,values:{a:.5,b:1},present:{a:true,b:true}};
assert.equal(cfg.ratio(diff,'b','a'),2);assert.equal(cfg.ratio({...diff,values:{a:0,b:1}},'b','a'),null);assert.ok(cfg.differs(diff,'b','a'));
assert.equal(cfg.changes([diff],'b','a',JSON.stringify,'missing')[0],'reward.gap.weight 0.5 → 1');
assert.ok(cfg.diffText([diff],[{id:'a',name:'A'},{id:'b',name:'B'}],JSON.stringify,'missing','csv').includes('"0.5","1"'));
assert.ok(cfg.diffText([],[{id:'a',name:'=HYPERLINK(1)'}],JSON.stringify,'missing','csv').includes("'=HYPERLINK"));
assert.ok(cfg.diffText([diff],[{id:'a',name:'A'}],JSON.stringify,'missing','md').includes('| --- |'));
const counts=[{points:[[1,1,10],[2,0,11],[3,2,15],[4,1,16],[5,null,23]]},{points:[[1,3,12],[2,0,13],[4,-1,18],[5,4,22]]}];
assert.equal(JSON.stringify(cfg.curriculumMean(counts,[0,8])),JSON.stringify([[1,6,12],[2,null,13],[3,null,15],[4,null,18],[5,null,23]]));
assert.equal(cfg.curriculumMean(counts,[2,2]).length,0);
assert.equal(cfg.curriculumMean(counts.slice(0,1),[0,8]).length,0);
const distribution=cfg.curriculumStack([{key:'a',points:[[1,1,10],[2,0,11]]},{key:'b',points:[[1,3,10],[2,0,11]]}],'step',true);
assert.equal(distribution[0][0][1],25);assert.equal(distribution[1][0][1],75);assert.equal(distribution[0][1][1],null);
assert.equal(cfg.curriculumStack([{key:'a',points:[[1,1,10]]},{key:'b',points:[]}],'step',true)[0][0][1],null);
assert.equal(m.coreMetric({...tag('Loss/value','loss'),constant:true},{pinned:['*']}),false);
assert.equal(plot.emaValue('untouched','reward',0),.6);
console.log('PASS: config ratios/missing/diff exports, CSV injection, curriculum shares/gaps, constants and consistent EMA default.');

const echarts=require('echarts');const stackChart=echarts.init(null,null,{renderer:'svg',ssr:true,width:640,height:300});
stackChart.setOption({animation:false,xAxis:{type:'value'},yAxis:{type:'value'},series:distribution.map(points=>({type:'line',stack:'levels',areaStyle:{},...cfg.curriculumSeries(points)}))});
const stackData=stackChart.getModel().getSeriesByIndex(1).getData();
assert.equal(stackData.getDimensionInfo(stackData.getCalculationInfo('stackedDimension')).coordDim,'y');
assert.equal(stackData.get('sample_x',0),1);assert.equal(stackData.get(stackData.getCalculationInfo('stackResultDimension'),0),100);stackChart.dispose();
console.log('PASS: actual ECharts stacks y to 100%, retaining the numeric step axis.');

const help=load('runs/config-help');
const entry=(label,kind='parameter')=>({zh:{label,description:label+'说明'},en:{label:'English '+label,description:'Definition'},source:'checked fixture',kind});
help.configureConfigHelp({learning_rate:entry('学习率'),weight:entry('权重'),risk_cost:entry('几何风险','reward'),gamma:entry('折扣'),
 'height_policy.weight':{...entry('高度残差','reward'),reward_name:'height_residual'}});
assert.equal(help.configHelp('config.algorithm.learning_rate','zh').label,'学习率');
assert.equal(help.configHelp('learning_rate','en').label,'English 学习率');
assert.equal(help.configHelp('rewards.risk_cost.weight','zh').label,'几何风险');
assert.equal(help.configHelp('rewards.gamma.weight','zh').known,false,'a reward named gamma is not a discount factor');
assert.equal(help.configHelp('unknown_field','zh').known,false);
const rewards=help.rewardRows({'rewards.risk_cost.weight':-1,'original_reward_terms.risk_cost':-7.5,
 'original_reward_terms.unknown_reward':0,'height_policy.weight':-.6,'groups.other.rewards.extra.weight':42,
 'algorithm.value_loss_coef':1,'reward_scales.not_numeric':true});
assert.equal(rewards.length,3);assert.equal(rewards.find(r=>r.name==='risk_cost').weight,-7.5);
assert.equal(rewards.find(r=>r.name==='unknown_reward').weight,0);
assert.equal(rewards.find(r=>r.name==='height_residual').weight,-.6);
assert.equal(help.isDistillation({'algorithm.class_name':'StudentDistillation'}),true);
assert.equal(help.isDistillation({'algorithm.class_name':'TeacherDaggerPPO'}),false);
assert.equal(help.isDistillation({'algorithm.class_name':'PPO','metadata.other.algorithm.class_name':'Distillation'}),false);
console.log('PASS: bilingual parameter help, reward context, recorded-weight priority, zero weights, unknown fields and supervision distinction.');

const pair=[{id:'a',primary:{tag:'score'}},{id:'b'}];
const lists={a:[tag('other'),...['score','alias'].map(k=>({...tag(k),canonical_key:'reward.mean'}))],b:[tag('other'),{...tag('return'),canonical_key:'reward.mean'}]};
const available=m.comparisonMetrics(pair,lists,true);
assert.equal(available.length,2);
assert.equal(available[0].key,'reward.mean');
assert.equal(available[0].byRun.size,2);
assert.equal(available[0].byRun.get('a').tag,'score');
assert.equal(m.comparisonMetrics(pair,lists,false)[0].key,'other');
