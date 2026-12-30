import { compareCriteria, front, readScores } from './decisions';
import { panelKey, summarizeScreen, type Screens, type Screen } from './paired';
import type { Study } from './lab';

export type Inventory = {
  id: string;
  path: string;
  name: string;
  server: string;
  present: number;
  online: number;
  steps: number[];
  study: Study;
  description?: string | null;
  suggested_targets?: string[];
  indexed?: boolean;
  screens?: Screens;
  last_success: number | null;
};
export type Dimension = { name: string; lower: boolean };
export type Model = {
  run: Inventory;
  step: number;
  n: number;
  screen?: Screen;
  values: (number | undefined)[];
};
export type Cohort = {
  protocol: string;
  fields: Dimension[];
  rows: Model[];
  tasks: string[];
  cases: string[];
  source: 'paired' | 'local';
};

export function pairedGroups(runs: Inventory[]): Cohort[] {
  const groups = new Map<string, Cohort>();
  for (const run of runs)
    for (const screen of Object.values(run.screens || {})) {
      if (!('episodes' in screen)) continue;
      const key = panelKey(screen);
      if (!groups.has(key)) {
        groups.set(key, {
          protocol: screen.protocol,
          source: 'paired',
          rows: [],
          cases: screen.episodes.map((e) => e.terrain),
          tasks: [...new Set(screen.episodes.map((e) => e.terrain).filter((t) => t !== 'flat'))].sort(),
          fields: screen.protection
            ? [
                { name: '三杆严格通过', lower: false },
                { name: '两项超限率之和 (%)', lower: true },
                { name: '三杆完成', lower: false },
                { name: '保护项通过', lower: false },
                { name: '位置超限率 (%)', lower: true },
                { name: '速度超限率 (%)', lower: true },
              ]
            : [
                { name: '越障完成', lower: false },
                { name: '平地对照', lower: false },
                { name: '超限帧合计', lower: true },
                { name: '无碰撞完成', lower: false },
              ],
        });
      }
      groups.get(key)!.rows.push({ run, step: screen.update, n: screen.episodes.length, screen, values: [] });
    }
  return [...groups.values()];
}

// Keep identities separate across runs, even when the checkpoint numbers coincide.
export function importedGroups(files: unknown[], runs: Inventory[]): Cohort[] {
  const groups = new Map<string, Cohort>();
  const records = new Map<Cohort, Map<string, Model>>();
  for (const file of files) {
    const run = runs.find((r) => r.id === (file as { run_id: string })?.run_id);
    if (!run) throw Error();
    const data = readScores(file, run.id);
    if (data.test) throw Error();
    const cases = data.rows[0].cases.map((c) => c.id).sort();
    const key = JSON.stringify([data.protocol, cases]);
    if (!groups.has(key))
      groups.set(key, { protocol: data.protocol, source: 'local', cases, fields: [], rows: [], tasks: [] });
    const group = groups.get(key)!;
    if (!records.has(group)) records.set(group, new Map());
    const entries = records.get(group)!;
    let i = group.fields.findIndex((f) => f.name === data.metric);
    if (i < 0) i = group.fields.push({ name: data.metric, lower: data.minimize }) - 1;
    if (group.fields[i].lower !== data.minimize) throw Error();
    for (const row of data.rows) {
      const key = JSON.stringify([run.id, row.step]);
      if (!entries.has(key)) {
        const entry: Model = { run, step: row.step, n: row.cases.length, values: [] };
        entries.set(key, entry);
        group.rows.push(entry);
      }
      const item = entries.get(key)!;
      if (item.values[i] != null) throw Error();
      item.values[i] = row.value;
    }
  }
  return [...groups.values()];
}

export function modelValues(row: Model, task: string) {
  const s = row.screen;
  if (!s) return row;
  const episodes = task ? s.episodes.filter((e) => e.terrain === task || e.terrain === 'flat') : s.episodes;
  const score = summarizeScreen({ ...s, episodes });
  const rods = score.rods;
  return {
    ...row,
    n: episodes.length,
    values: rods
      ? [score.wins, rods.combined, rods.complete, rods.retained, rods.q, rods.v]
      : [
          score.wins,
          score.controls ? score.control : undefined,
          score.q == null || score.v == null ? undefined : score.q + score.v,
          score.clean,
        ],
  };
}

export type Rules = { order: number[]; limits: string[]; drops: string[]; minimum: number };
export type Goal = {
  name: string;
  source: Cohort['source'];
  protocol: string;
  panel: string;
  task: string;
  baseline: string;
  minimum: number;
  metrics: (Dimension & { limit: number | null; drop: number | null })[];
};
export const modelKey = (m: Model) => m.run.id + '@' + m.step;

// Only the fingerprint of case identities is stored, never the imported measurements.
export function cohortKey(group: Cohort) {
  const key =
    group.source === 'paired'
      ? panelKey(group.rows[0].screen!)
      : JSON.stringify([group.protocol, group.cases]);
  return group.source + key;
}
export async function panelDigest(group: Cohort) {
  const bytes = new TextEncoder().encode(cohortKey(group));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

export function selectionGoal(
  group: Cohort,
  panel: string,
  name: string,
  task: string,
  baseline: string,
  rules: Rules,
): Goal {
  const bound = (s: string) => (s ? Number(s) : null);
  return {
    name: name.trim(),
    source: group.source,
    protocol: group.protocol,
    panel,
    task,
    baseline,
    minimum: rules.minimum,
    metrics: rules.order.map((i) => ({
      ...group.fields[i],
      limit: bound(rules.limits[i]),
      drop: bound(rules.drops[i]),
    })),
  };
}

export function goalRules(group: Cohort, goal: Goal): Rules | undefined {
  if (
    goal.source !== group.source ||
    goal.protocol !== group.protocol ||
    (goal.task && !group.tasks.includes(goal.task))
  )
    return;
  const rules: Rules = { order: [], limits: [], drops: [], minimum: goal.minimum };
  for (const m of goal.metrics) {
    const i = group.fields.findIndex((f) => f.name === m.name && f.lower === m.lower);
    if (i < 0) return;
    rules.order.push(i);
    rules.limits[i] = String(m.limit ?? '');
    rules.drops[i] = String(m.drop ?? '');
  }
  return rules;
}

export function rankModels(
  group: Cohort,
  rows: Model[],
  rules: Rules,
  baseline?: Model,
  blocked = false,
  required: number[] = [],
) {
  const gated = rules.minimum > 1 || rules.order.some((i) => rules.limits[i] || rules.drops[i]);
  const signed = (value: number, i: number) => (group.fields[i].lower ? -value : value);
  const measured = [...new Set([...rules.order, ...required])];
  const entries = rows.map((row) => {
    const criteria = rules.order.map((i) => (row.values[i] == null ? undefined : signed(row.values[i]!, i)));
    const missing = measured.filter(
      (i) =>
        row.values[i] == null || (rules.order.includes(i) && !!rules.drops[i] && baseline?.values[i] == null),
    );
    const failed = rules.order.filter((i) => {
      const value = signed(row.values[i]!, i);
      return (
        (!!rules.limits[i] && value < signed(+rules.limits[i], i)) ||
        (!!rules.drops[i] &&
          baseline?.values[i] != null &&
          value < signed(baseline.values[i]!, i) - Number(rules.drops[i]))
      );
    });
    const incomplete = blocked || !!missing.length || row.n < rules.minimum;
    return {
      ...row,
      criteria,
      issues: incomplete ? missing : failed,
      status: incomplete ? '证据不足' : failed.length ? '未达标' : '入围',
    };
  });
  const eligible = entries.filter((x) => x.status === '入围');
  const optimal = front(eligible);
  entries.sort(
    (a, b) =>
      Number(b.status === '入围') - Number(a.status === '入围') ||
      compareCriteria(b.criteria, a.criteria) ||
      b.step - a.step ||
      a.run.id.localeCompare(b.run.id),
  );
  const leaders = entries.filter(
    (m) => m.status === '入围' && !compareCriteria(m.criteria, entries[0].criteria),
  );
  return { entries, optimal, eligible: eligible.length, gated, leaders };
}

export function compareModels(group: Cohort, rules: Rules, task: string, baseline: string, run?: Inventory) {
  const rows = group.rows.map((r) => modelValues(r, task));
  const selected = rows.find((m) => modelKey(m) === baseline);
  const counts = new Map<string, number>();
  for (const t of group.cases)
    if (!task || t === task || t === 'flat') counts.set(t, (counts.get(t) || 0) + 1);
  const candidates = run ? rows.filter((m) => m.run.id === run.id) : rows;
  const targets = run?.study.targets || [];
  const required: number[] = [];
  if (group.source === 'local')
    group.fields.forEach(({ name }, i) => {
      if (!targets.includes(name)) return;
      required.push(i);
      if (candidates.some((m) => m.values[i] != null)) counts.set(name, group.cases.length);
    });
  const absent = targets.filter((t) => !counts.has(t));
  const missingBase =
    !!run && !!baseline && (!selected || rules.order.some((i) => selected.values[i] == null));
  const rank = rankModels(group, candidates, rules, selected, !!absent.length || missingBase, required);
  let reason = rank.gated ? '入围领先' : '排序领先';
  if (missingBase) reason = '基线不可比';
  else if (absent.length) reason = '必测项目未覆盖，请先补测';
  else if (!rank.eligible) reason = rank.entries.some((m) => m.status === '未达标') ? '未达标' : '证据不足';
  return { ...rank, rows, selected, counts, absent, missingBase, reason };
}
