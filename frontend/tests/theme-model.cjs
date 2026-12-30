const fs=require('fs'),ts=require('typescript'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/lib/theme-model.ts','utf8');
const output={};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:output});
let count=0;
for(const preset of output.presetNames)for(const mode of ['dark','light']){
 const theme=output.presetTheme(preset,mode);
 assert.equal(Object.keys(theme.colors).length,output.colorKeys.length);
 assert.equal(JSON.stringify(output.parseTheme(JSON.parse(JSON.stringify(theme)))),JSON.stringify(theme));
 assert.equal(output.contrastWarnings(theme).length,0,`${preset}/${mode}: ${JSON.stringify(output.contrastWarnings(theme))}`);
 const c=theme.colors;
 const highlight=output.highlightFill(theme);
 const ink=highlight===c.accent?c['on-accent']:c['text-primary'];
 assert.ok(output.contrast(ink,highlight)>=4.5,`${preset}/${mode} overview reading`);
 assert.ok(output.contrast(c.accent,c['bg-card'])>=3,`${preset}/${mode} selected control`);
 assert.ok(output.contrast(output.offlineMark(theme),c['offline-bg'])>=3,`${preset}/${mode} offline icon`);
 for(let i=1;i<=8;i++)assert.ok(output.contrast(c['chart-'+i],c['bg-card'])>=3,`${preset}/${mode} chart ${i}`);
 const changed={...theme,colors:{...c,accent:'#abcdef'}};
 assert.equal(output.accentInk(changed),'#abcdef');
 assert.equal(output.highlightFill(changed),'#abcdef');
 changed.colors['chart-6']='#abcdef';
 assert.equal(output.curriculumMeanColor(changed,'a'),'#abcdef');
 count++;
}
const valid=output.presetTheme();valid.runColors.abc='#abcdef';assert.equal(output.parseTheme(valid).runColors.abc,'#abcdef');
assert.equal(valid.preset,'aurora');
for (const [preset,mode,page,accent] of [
 ['tide','dark','#0f172a','#38bdf8'],['clay','light','#fafbf9','#c4502a'],
 ['iris','dark','#0b0f19','#866dee'],['glacier','light','#f4f6fa','#3b82f6'],
]){
 const c=output.presetTheme(preset,mode).colors;
 assert.equal(c['bg-page'],page);
 assert.equal(c.accent,accent);
}
const low=output.presetTheme();low.colors['text-primary']=low.colors['bg-card'];assert.ok(output.contrastWarnings(low).length>0);
for(const bad of [null,{}, {...valid,version:999}, {...valid,mode:'invalid'}, {...valid,colors:{...valid.colors,accent:'url(https://bad.test)'}}, {...valid,runColors:JSON.parse('{"__proto__":"#ffffff"}')}])assert.throws(()=>output.parseTheme(bad));
assert.ok(Math.abs(output.contrast('#000000','#ffffff')-21)<1e-8);
console.log(`PASS: ${count} preset variants, AA token pairs, JSON roundtrip and invalid-import rejection.`);

const theme=output.presetTheme('aurora','dark');
const preferred=theme.colors['chart-1'];
theme.runColors.pinned=preferred;
const colors=output.comparisonColors(theme,['a','b','pinned'].map(id=>({id,preferred})));
assert.equal(new Set(colors.values()).size,3);
assert.equal(colors.get('pinned'),preferred);
