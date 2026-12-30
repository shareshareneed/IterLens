const assert = require('node:assert/strict'),
  fs = require('fs'),
  ts = require('typescript'),
  vm = require('vm');
const api = {};
for (const module of ['evaluation', 'decisions', 'paired', 'models'])
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync('src/analysis/' + module + '.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {
      exports: api,
      require: (module) => {
        assert(['./decisions', './paired'].includes(module));
        return api;
      },
    },
  );
const trial = {
  model: 'u12',
  terrain: 'pit',
  protocol: 'smoke',
  split: 'test',
  level: 7,
  speed: 0.6,
  seed: '1',
  success: 1,
  clean: 0,
  reason: 'contact',
};
const parse = (episodes) => api.parseEpisodes({ run_id: 'r', episodes }, 'r');
assert.throws(() => parse([trial, trial]));
assert.throws(() => parse([{ ...trial, success: 'yes' }]));
assert.throws(() => parse([{ ...trial, split: 'mix' }]));
assert.throws(() => api.parseEpisodes({ run_id: 'x', episodes: [trial] }, 'r'));
const rows = parse([trial, { ...trial, model: 'u13', success: 0 }, { ...trial, model: 'u14', seed: '2' }]);
const rank = (clean = false, guard = 'pit', min = 1) => api.rank(rows, 'u12', clean, guard, 5, min);
assert.equal(rank()[0].model, 'u12');
assert.equal(rank().filter((v) => v.pass).length, 1);
assert.equal(rank(true)[0].value.p, 0);
assert.equal(rank()[0].value.hi, 1);
assert.equal(rank().find((v) => v.model === 'u14').delta, null);
assert.equal(
  rank(false, '', 2).some((v) => v.pass),
  false,
);
assert.equal(api.rank([{ ...trial, clean: undefined }], 'u12', true, '', 0, 1)[0].pass, false);
console.log('PASS: validation, scene pairing, clean success, baseline, guard and sample minimum');
const trialSet = [
  trial,
  { ...trial, terrain: 'stairs', success: 0 },
  { ...trial, model: 'u13', success: 0 },
  { ...trial, model: 'u13', terrain: 'stairs', success: 1 },
];
const ranked = api.rank(trialSet, 'u12', false, 'pit', 0, 1, 'stairs');
assert.equal(
  ranked.every((s) => !s.pass),
  true,
);
assert.equal(ranked.find((s) => s.model === 'u13').guardStatus, '退化');
assert.equal(ranked.find((s) => s.model === 'u12').value.p, 0);

const sample = [...rows, { ...trial, model: 'u15' }, { ...trial, model: 'u16', split: 'dev1' }];
const matrix = (min = 1, clean = false) =>
  api.coverage(sample, [12, 13, 17], 'u12', clean, min, 0, '', '', '');
const grid = matrix();
assert.deepEqual(Array.from(grid.models), ['u00017', 'u16', 'u15', 'u14', 'u13', 'u12']);
const cells = grid.tests.find((c) => c.split === 'test').cells;
assert.equal(cells.has('u00017'), false);
assert.equal(cells.get('u14').status, '场景不齐');
assert.equal(cells.get('u12').status, '基线');
assert.equal(cells.get('u13').status, '退化');
assert.equal(cells.get('u15').status, '持平');
assert.equal(grid.tests[0].cells.get('u16').status, '缺少可用基线');
assert.equal(matrix(10).tests[1].cells.get('u13').status, '样本不足');
assert.equal(matrix(1, true).tests[1].cells.get('u15').status, '持平');
assert.equal(api.coverage(sample, [], 'u12', false, 1, 0, '8', '', '').tests[0].cells.size, 0);
console.log('PASS: evaluation coverage, unmatched tasks, untested checkpoints, minimum and regression');

const paired = [3, 1, 4].flatMap((wins, i) =>
  Array.from({ length: 16 }, (_, j) => ({
    ...trial,
    model: 'u' + i,
    seed: String(j),
    success: Number(j < wins),
  })),
);
const compare = api.rank(paired, 'u0', false, '', 0, 10, '', 80);
const matrixRows = api.coverage(paired, [], 'u0', false, 10, 0, '', '', '', 80).tests[0].cells;
for (const s of compare) {
  assert.equal(matrixRows.get(s.model).status, s.status);
  assert.equal(s.acceptance, '未达标');
  assert.equal(s.pass, false);
}
assert.equal(matrixRows.get('u2').status, '提升');
assert.equal(api.rank(paired, 'u0', false, '', 0, 10).find((s) => s.model === 'u1').pass, false);
assert.equal(api.rank(paired, 'missing', false, '', 0, 10)[0].status, '缺少可用基线');
const screen = (update, success, n, clean = true) => ({
  protocol: 'p',
  update,
  episodes: [
    { terrain: 'pit', success, clean, q: n == null ? undefined : { frames: n }, v: { frames: 0 } },
    { terrain: 'flat', success: true, clean: true, q: { frames: 0 }, v: { frames: 0 } },
  ],
});
assert.deepEqual(
  Array.from(
    api.screenRank(
      [
        screen(3, true, 1),
        screen(1, true, 0, false),
        screen(4, false, 0),
        screen(2, true, null),
        { ...screen(5, true, 0), protocol: 'other' },
        { state: 'invalid' },
      ],
      'p',
    ),
    (x) => x.update,
  ),
  [1, 3, 2, 4],
);

const sampleScores = {
  run_id: 'run',
  protocol: 'validation-v1',
  metric: 'error',
  direction: 'min',
  split: 'dev',
  scores: [
    { step: 5, case: 'A', value: 0.3 },
    { step: 5, case: 'B', value: 0.8 },
    { step: 10, case: 'B', value: 0.6 },
    { step: 10, case: 'A', value: 0.2 },
    { step: 15, case: 'A', value: 0.1 },
    { step: 15, case: 'B', value: 0.4 },
  ],
};
const scores = (patch = {}) => api.readScores({ ...sampleScores, ...patch }, 'run');
assert.equal(scores().rows[0].step, 15);
assert.equal(scores({ direction: 'max' }).rows[0].step, 5);
assert.equal(scores({ direction: 'max', split: 'test' }).rows[0].step, 15);
assert.equal(scores({ split: 'test' }).test, true);
for (const change of [
  { run_id: 'wrong' },
  { split: 'unknown' },
  { direction: 'both' },
  { version: 2 },
  { scores: [] },
  { scores: sampleScores.scores.slice(1) },
  { scores: sampleScores.scores.concat(sampleScores.scores[0]) },
  ...[{ value: Infinity }, { case: 'C' }, { step: -2 }, { protocol: 'bad' }, { split: 'test' }].map((p) => ({
    scores: [{ ...sampleScores.scores[0], ...p }, ...sampleScores.scores.slice(1)],
  })),
])
  assert.throws(() => scores(change));
const increasing = scores().rows;
assert.match(api.review(increasing, []).advice, /连续两次改善/);
assert.match(api.review(increasing, [20]).advice, /先补齐/);
assert.match(api.review(increasing, [], 'review').advice, /review/);
assert.match(api.review(increasing.slice(0, 1), []).advice, /少于三个/);
assert.match(
  api.review(
    increasing.map((x) => ({ ...x, criteria: [undefined] })),
    [],
  ).advice,
  /证据不全/,
);
const swap = scores({
  scores: sampleScores.scores.map((r) => (r.step === 15 && r.case === 'B' ? { ...r, value: 0.9 } : r)),
}).rows;
const evidence = api.review(swap, []);
assert.equal(evidence.best.step, 10);
assert.equal(evidence.losses[0].id, 'B');
assert.equal(evidence.gains[0].id, 'A');
assert.match(evidence.advice, /先复测下降项/);
assert.equal(api.review([swap[0], { ...swap[2], cases: [] }], []).paired, false);
assert.throws(() => api.review([], []));
assert.equal(api.budget(250, 2, 5000, 4000).total, 5250);
assert.equal(api.budget(250, 2, 5000, 4000).remainingTime, 2500);
assert.equal(api.budget(250, 2, 5000, 4000).originalTime, 2000);
assert.equal(api.budget(250, 2, 5000, 5000).originalTime, 0);
assert.equal(api.budget(250, 2).extraTime, 500);
assert.equal(api.budget(250, undefined, 5000, 4000).remainingTime, undefined);
assert.equal(api.budget(250, -2).extraTime, undefined);
assert.equal(api.budget(250, 1, 1500, 2000).total, undefined);
assert.equal(api.budget(0.5, 2), undefined);
assert.equal(api.budget(0, 2), undefined);
console.log(
  'PASS: paired scores, strict split and case identity, losses vs gains, budget evidence and duration',
);

// Close exports of adjacent steps must not create a spurious trend.
const cluster = [1000, 1001, 1250, 1251, 1500, 1501]
  .map((step, i) => ({ ...increasing[0], step, criteria: [i] }))
  .reverse();
const evidenceWindows = api.review(cluster, [], undefined, 2);
assert.equal(evidenceWindows.samples.length, 3);
assert.equal(evidenceWindows.windows[0].count, 3);
assert.equal(evidenceWindows.windows[0].span, 500);
assert.equal(evidenceWindows.windows[0].delta[0], 4);
assert.equal(evidenceWindows.windows[1].sufficient, false);
assert.match(api.review(cluster.slice(0, 3), [], undefined, 2).advice, /少于三个/);
assert.match(api.review(cluster, [], 'missing goal', 2).advice, /missing goal/);

const runA = { id: 'a' },
  runB = { id: 'b' };
const scenario = (step, seed, clean, q, v) => ({
  update: step,
  protocol: 'validation',
  episodes: [
    {
      terrain: 'pit',
      level: 7,
      column: 1,
      speed: 0.8,
      seed,
      clean,
      success: true,
      q: { frames: q },
      v: { frames: v },
    },
    {
      terrain: 'flat',
      level: 0,
      column: 0,
      speed: 0.8,
      seed,
      clean: true,
      success: true,
      q: { frames: 0 },
      v: { frames: 0 },
    },
  ],
});
const left = scenario(1, 10, false, 5, 12),
  right = scenario(2, 10, true, 7, 9);
const bars = {
  ...left, protocol: 'bars', protection: left.episodes,
  episodes: [{ ...left.episodes[0], terrain: 'rod_hurdle', complete: true, frames: 100 }],
};
const longer = { ...bars, update: 3, episodes: [{ ...bars.episodes[0], frames: 200 }] };
const barGroup = api.pairedGroups([{ ...runA, screens: [bars, longer] }])[0];
assert.deepEqual(Array.from(api.modelValues(barGroup.rows[0], '').values), [1, 17, 1, 2, 5, 12]);
assert.equal(api.screenRank([bars, longer], 'bars')[0].update, 3);
assert.equal(api.summarizeScreen(bars).rods.total, 2);
assert.notEqual(api.panelKey(bars), api.panelKey({ ...bars, protection: [] }));
const diag = api.diagnose(left, right).find((c) => c.key === 'pit');
assert.equal(diag.wins, 0);
assert.equal(diag.q, 2);
assert.equal(diag.v, -3);
assert.equal(diag.clean, 1);
assert.equal(api.diagnose(left, scenario(2, 20, true, 1, 3)), undefined);
assert.equal(api.diagnose(left, { ...right, protocol: 'other' }), undefined);
assert.equal(api.diagnose(left, right, 'seed', 'pit').length, 1);
const missing = scenario(3, 10, true, 0, 0);
delete missing.episodes[0].v;
assert.equal(api.diagnose(left, missing, 'terrain', 'pit')[0].v, undefined);
const groups = api.pairedGroups([
  { ...runA, screens: [left, right, missing] },
  { ...runB, screens: [left, scenario(2, 11, true, 1, 1)] },
]);
assert.equal(groups.length, 2);
assert.equal(groups[0].rows.length, 4);
const rule = { order: [0, 1, 2, 3], limits: [], drops: [], minimum: 1 };
const reduced = groups[0].rows.map((r) => api.modelValues(r, ''));
const student = api.modelValues({screen: {episodes:[{terrain:'gap',success:true,clean:false}]}}, '');
assert.deepEqual(Array.from(student.values), [1, undefined, undefined, 0]);
const rankedScreens = api.rankModels(groups[0], reduced, rule);
assert.equal(rankedScreens.entries[0].step, 2);
assert.equal(rankedScreens.eligible, 3);
assert.equal(rankedScreens.optimal.size, 1);
assert.equal(rankedScreens.entries[3].status, '证据不足');
const err = { ...sampleScores, run_id: 'a' };
const max = { ...err, metric: 'accuracy', direction: 'max' };
const input = api.importedGroups([err, max, { ...err, run_id: 'b' }], [runA, runB])[0];
const preferError = api.rankModels(input, input.rows, { ...rule, order: [0, 1] });
assert.equal(preferError.optimal.size, 3);
assert.equal(preferError.eligible, 3);
assert.equal(preferError.entries[0].step, 15);
assert.equal(api.rankModels(input, input.rows, { ...rule, order: [1, 0] }).entries[0].step, 5);
assert.equal(api.rankModels(input, input.rows, { ...rule, order: [0, 1], limits: ['0.3', ''] }).eligible, 1);
assert.equal(
  api.rankModels(input, input.rows, { ...rule, order: [0, 1], drops: ['0', ''] }, input.rows[0]).eligible,
  1,
);
assert.equal(api.rankModels(input, input.rows, { ...rule, order: [0, 1], drops: ['0', ''] }).eligible, 0);
assert.equal(api.rankModels(input, input.rows, { ...rule, order: [0, 1], minimum: 3 }).eligible, 0);
for (const files of [
  [err, err],
  [{ ...err, split: 'test' }],
  [{ ...err, run_id: 'z' }],
  [err, { ...err, direction: 'max' }],
]) {
  assert.throws(() => api.importedGroups(files, [runA, runB]));
}
console.log(
  'PASS: window spacing, paired diagnostics, isolated protocols, guardrails, custom priorities and Pareto front',
);

const experiment = { ...runA, study: { targets: ['A'] } };
const performance = { ...rule, order: [1, 0], limits: ['0.5'], drops: ['0.2'] };
const goal = api.selectionGoal(input, 'signature', 'maximize accuracy', '', 'b@15', performance);
const shuffled = api.importedGroups([max, err, { ...err, run_id: 'b' }], [runA, runB])[0];
const saved = api.goalRules(shuffled, goal);
assert.equal(saved.limits[1], '0.5');
assert.equal(saved.drops[1], '0.2');
assert.equal(api.goalRules(input, { ...goal, protocol: 'other' }), undefined);
assert.equal(api.goalRules(input, { ...goal, task: 'other' }), undefined);
assert.equal(api.goalRules(input, { ...goal, metrics: [{ name: 'accuracy', lower: true }] }), undefined);
const rankGoal = (rules, base = '', run = experiment) => api.compareModels(shuffled, rules, '', base, run);
assert.equal(rankGoal(saved).eligible, 0);
assert.equal(rankGoal(saved, 'missing@15').leaders.length, 0);
assert.equal(rankGoal(saved, goal.baseline).missingBase, true); // b has no accuracy measurement
const loss = { ...rule, order: [1] };
const accuracy = { ...rule, order: [0], limits: ['', '0.2'] };
assert.equal(rankGoal(loss, 'b@15').leaders[0].step, 15);
assert.equal(rankGoal(accuracy).leaders[0].step, 5); // ignored limits cannot gate
assert.equal(rankGoal(accuracy).entries.length, 3);
const protectedRank = rankGoal(saved, 'a@15');
assert.equal(protectedRank.leaders[0].step, 10);
assert.equal(protectedRank.entries.at(-1).issues[0], 1);
assert.equal(rankGoal(loss, '', { ...experiment, study: { targets: ['unknown'] } }).eligible, 0);
assert.equal(rankGoal(loss, '', { ...experiment, study: {}, suggested_targets: ['unknown'] }).eligible, 3);
const ties = api.compareModels(groups[0], { ...rule, order: [0] }, 'pit', '', {
  ...runA,
  study: { targets: ['pit'] },
});
assert.equal(ties.leaders.length, 3);
assert.equal(ties.counts.get('flat'), 1);
console.log('PASS: independent goals, metric mapping, ties, missing baselines and required cases');
const mustReport = { targets: ['accuracy'] };
assert.equal(rankGoal(loss, '', { ...runA, study: mustReport }).eligible, 3);
assert.equal(rankGoal(loss, '', { ...runB, study: mustReport }).eligible, 0);

const report = {version:1, run_id:'first', split:'dev', objective:'accuracy', protocol:'metric-v1',
  candidates:[{step:20, reason:'accuracy reached 90%'}]};
assert.ok(api.isSelection(report,'first'));
assert.ok(!api.isSelection(report,'second'));
for (const change of [{split:'test'}, {version:2}, {protocol:' '}, {candidates:[null]},
  {candidates:[...report.candidates,...report.candidates]}, {candidates:[{step:-1,reason:'x'}]}]) {
  assert.ok(!api.isSelection({...report,...change},'first'));
}
