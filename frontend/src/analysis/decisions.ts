export type CaseScore = { id: string; label: string; value: number; reason?: string };
export type Observation = {
  step: number;
  name: string;
  summary: string;
  // Higher is better, in priority order. A missing measurement cannot show improvement.
  criteria: (number | undefined)[];
  cases: CaseScore[];
};

// Take one observation per small cluster, retaining the last evaluated checkpoint.
export function progress(rows: Observation[], minGap = 1) {
  const samples: Observation[] = [];
  for (const r of [...rows].sort((a, b) => b.step - a.step)) {
    if (!samples.length || samples[samples.length - 1].step - r.step >= minGap) samples.push(r);
  }
  const latest = samples[0];
  const windows = [500, 1000, 2000, 5000].map((size) => {
    const items = samples.filter((r) => latest.step - r.step <= size);
    const first = items[items.length - 1];
    const span = latest.step - first.step;
    const sufficient = items.length >= 3 && span >= size * 0.8;
    return {
      size,
      span,
      first,
      count: items.length,
      sufficient,
      delta: sufficient
        ? latest.criteria.map((value, i) =>
            value == null || first.criteria[i] == null ? undefined : value - first.criteria[i]!,
          )
        : [],
    };
  });
  return { samples, windows };
}

export function compareCriteria(a: (number | undefined)[], b: (number | undefined)[]) {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? -Infinity,
      y = b[i] ?? -Infinity;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function front<T extends { criteria: (number | undefined)[] }>(rows: T[]) {
  const result: T[] = [];
  for (const row of rows) {
    if (row.criteria.includes(undefined)) continue;
    const dominates = (x: T, y: T) =>
      x.criteria.every((v, i) => v! >= y.criteria[i]!) && x.criteria.some((v, i) => v! > y.criteria[i]!);
    if (result.some((other) => dominates(other, row))) continue;
    for (let i = result.length - 1; i >= 0; i--) if (dominates(row, result[i])) result.splice(i, 1);
    result.push(row);
  }
  return new Set(result);
}

// The caller supplies the existing ranking. Never re-rank by a proxy or a training scalar.
export function review(ranked: Observation[], saved: number[], caution?: string, minGap = 1) {
  if (!ranked.length) throw Error('Expected at least one checkpoint');
  const best = ranked[0];
  const { samples, windows } = progress(ranked, minGap);
  const recent = samples.slice(0, 3).reverse();
  const latest = recent[recent.length - 1];
  const previous = recent[recent.length - 2];
  const base = latest === best ? previous : best;
  const before = new Map(base?.cases.map((c) => [c.id, c]));
  const paired =
    before.size === base?.cases.length &&
    before.size === latest.cases.length &&
    new Set(latest.cases.map((c) => c.id)).size === before.size &&
    latest.cases.every((c) => before.has(c.id));
  const changes = paired
    ? latest.cases.flatMap((c) => {
        const from = before.get(c.id)!.value;
        return from === c.value ? [] : [{ ...c, from }];
      })
    : [];
  const losses = changes.filter((c) => c.value < c.from);
  const gains = changes.filter((c) => c.value > c.from);
  const newest = saved.reduce((n, step) => Math.max(n, step), latest.step);
  const trend = (a: Observation, b: Observation) => compareCriteria(b.criteria, a.criteria);
  const a = recent.length === 3 ? trend(recent[0], recent[1]) : undefined;
  const b = previous && trend(previous, latest);
  let advice: string;
  if (newest > latest.step) advice = '有更新的保存点，先补齐同协议测评';
  else if ((base && !paired) || recent.some((r) => r.criteria.includes(undefined)))
    advice = '证据不全，先核对测评和保护指标';
  else if (caution) advice = caution;
  else if (losses.length) advice = '先复测下降项，再决定是否追加';
  else if (recent.length < 3) advice = '少于三个可比保存点，暂不判断趋势';
  else if (latest !== best && trend(best, latest) === -1) advice = '最新结果落后，先复核领先保存点';
  else if (minGap > 1 && !windows[0].sufficient) advice = '近期有效跨度不足，先积累可比测评';
  else if (a === 1 && b === 1 && windows.some((w) => w.sufficient && trend(w.first, latest) < 0))
    advice = '短期改善但长窗口回落，先复测';
  else if (a === 1 && b === 1) advice = '连续两次改善，可考虑短程追加并复测';
  else if (a === 0 && b === 0) advice = '最近三次持平，缺少直接追加的依据';
  else advice = '近期变化不一致，建议先复测';
  const firstBest = ranked.reduce(
    (earliest, r) => (r.step < earliest.step && !compareCriteria(r.criteria, best.criteria) ? r : earliest),
    best,
  );
  return { best, latest, base, recent, paired, losses, gains, advice, newest, windows, samples, firstBest };
}

export function budget(extra: number, seconds?: number, target?: number, completed?: number) {
  if (!Number.isSafeInteger(extra) || extra <= 0) return;
  const valid = (n?: number): n is number => n != null && n >= 0 && Number.isSafeInteger(n);
  const total =
    valid(target) && target > 0 && valid(target + extra) && (!valid(completed) || completed <= target)
      ? target + extra
      : undefined;
  const remaining = total && valid(completed) ? total - completed : undefined;
  const time = (steps?: number) =>
    steps != null && seconds && seconds > 0 && valid(Math.round(steps * seconds))
      ? steps * seconds
      : undefined;
  return {
    total,
    remaining,
    extraTime: time(extra),
    originalTime: remaining ? time(remaining - extra) : undefined,
    remainingTime: time(remaining),
  };
}

// One declared metric and split per file. Case ids must be identical across checkpoints.
export function readScores(input: unknown, runId: string) {
  const data = input as Record<string, unknown>;
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 128;
  if (
    !data ||
    (data.version != null && data.version !== 1) ||
    data.run_id !== runId ||
    !text(data.protocol) ||
    !text(data.metric) ||
    (data.split !== 'dev' && data.split !== 'test') ||
    (data.direction !== 'min' && data.direction !== 'max') ||
    !Array.isArray(data.scores) ||
    !data.scores.length ||
    data.scores.length > 50000
  )
    throw Error();
  const groups = new Map<number, Map<string, number>>();
  for (const row of data.scores) {
    if (
      !row ||
      Object.keys(row).length !== 3 ||
      !Number.isSafeInteger(row.step) ||
      row.step < 0 ||
      !text(row.case) ||
      !Number.isFinite(row.value)
    )
      throw Error();
    if (!groups.has(row.step)) groups.set(row.step, new Map());
    const cases = groups.get(row.step)!;
    if (cases.has(row.case)) throw Error();
    cases.set(row.case, row.value);
  }
  const sign = data.direction === 'min' ? -1 : 1;
  const keys = [...groups.values()][0];
  const rows = [...groups].map(([step, values]) => {
    if (values.size !== keys.size) throw Error();
    const cases = Array.from(keys.keys(), (id) => {
      if (!values.has(id)) throw Error();
      return { id, label: id, value: sign * values.get(id)! };
    });
    const score = cases.reduce((sum, c) => sum + c.value, 0) / cases.length;
    if (!Number.isFinite(score)) throw Error();
    return { step, name: String(step), criteria: [score], value: sign * score, cases };
  });
  const test = data.split === 'test';
  rows.sort((a, b) => (test ? 0 : b.criteria[0] - a.criteria[0]) || b.step - a.step);
  return { protocol: data.protocol, metric: data.metric, minimize: sign === -1, test, rows };
}

export type SelectionReport = {
  version: 1;
  run_id: string;
  split: 'dev';
  objective: string;
  protocol: string;
  candidates: { step: number; reason: string }[];
};
export function isSelection(data: unknown, runId: string): data is SelectionReport {
  const report = data as Partial<SelectionReport> | null;
  const text = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 500;
  if (
    report?.version !== 1 ||
    report.run_id !== runId ||
    report.split !== 'dev' ||
    !text(report.protocol) ||
    !text(report.objective) ||
    !Array.isArray(report.candidates) ||
    report.candidates.length > 20
  )
    return false;
  const steps = report.candidates.map((c) => c?.step);
  return (
    new Set(steps).size === steps.length &&
    report.candidates.every((c) => Number.isSafeInteger(c?.step) && c.step >= 0 && text(c.reason))
  );
}
