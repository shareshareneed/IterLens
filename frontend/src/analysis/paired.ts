import { compareCriteria } from './decisions';
type Overrun = {
  frames: number;
  longest?: number;
  peak?: number;
  joints?: string[];
  peak_deg?: number;
  peak_speed_pct?: number;
};
export type ScreenTrial = {
  terrain: string;
  level: number;
  column: number | null;
  speed: number;
  seed: number;
  success: boolean;
  complete?: boolean;
  clean: boolean;
  reason: string;
  q?: Overrun;
  v?: Overrun;
  frames?: number;
};
export type Screen = {
  update: number;
  protocol: string;
  plan: string;
  checkpoint: string;
  recorded: number;
  episodes: ScreenTrial[];
  protection?: ScreenTrial[];
  reference?: boolean;
};
export type Screens = Record<string, Screen | { state: 'pending' | 'invalid' }>;

export type Screening = ReturnType<typeof summarizeScreen>;
export const trialId = (e: ScreenTrial) => JSON.stringify([e.terrain, e.level, e.column, e.speed, e.seed]);
export const panelKey = (s: Screen) =>
  JSON.stringify([
    s.protocol,
    s.episodes.map(trialId).sort(),
    ...(s.protection ? [s.protection.map(trialId).sort()] : []),
  ]);
export function summarizeScreen(s: Screen) {
  const tasks = s.episodes.filter((e) => e.terrain !== 'flat');
  const flat = s.episodes.filter((e) => e.terrain === 'flat');
  const wins = tasks.filter((e) => e.success).length;
  const control = flat.filter((e) => e.success).length;
  const clean = tasks.filter((e) => e.clean && (e.complete ?? e.success)).length;
  const count = (axis: 'q' | 'v') =>
    s.episodes.every((e) => e[axis]) ? s.episodes.reduce((n, e) => n + e[axis]!.frames, 0) : undefined;
  const q = count('q'),
    v = count('v');
  const bad = q == null || v == null ? Infinity : q + v;
  const frames = s.protection && s.episodes.reduce((n, e) => n + (e.frames ?? 0), 0);
  const rate = (n?: number) => (n != null && frames ? (n * 100) / frames : undefined);
  const rods = s.protection && {
    complete: tasks.filter((e) => e.complete).length,
    retained: s.protection.filter((e) => e.success).length,
    total: s.protection.length,
    q: rate(q),
    v: rate(v),
    combined: rate(q == null || v == null ? undefined : q + v),
  };
  const status =
    wins < tasks.length
      ? rods
        ? '三杆未全部严格通过'
        : '越障未全通'
      : control < flat.length
        ? '平地对照失败'
        : bad === Infinity
          ? '缺少限位数据'
          : bad
            ? '存在超限'
            : '本组全通且零超限';
  const criteria = rods
    ? [wins, rods.combined == null ? undefined : -rods.combined, rods.complete, rods.retained]
    : [wins, control, bad === Infinity ? undefined : -bad, clean];
  return {
    ...s,
    wins,
    control,
    total: tasks.length,
    controls: flat.length,
    clean,
    q,
    v,
    criteria,
    rods,
    status,
  };
}

export function screenRank(batch: Screens, protocol: string) {
  return Object.values(batch)
    .filter((s): s is Screen => 'episodes' in s && s.protocol === protocol)
    .map(summarizeScreen)
    .sort((a, b) => compareCriteria(b.criteria, a.criteria) || b.update - a.update);
}

export const stepName = (n: number) => 'u' + String(n).padStart(5, '0');

export function diagnose(
  a: Screen,
  b: Screen,
  group: 'terrain' | 'level' | 'speed' | 'seed' = 'terrain',
  terrain = '',
) {
  if (a.protocol !== b.protocol || a.episodes.length !== b.episodes.length) return;
  const byId = new Map(a.episodes.map((e) => [trialId(e), e]));
  if (byId.size !== a.episodes.length) return;
  const buckets = new Map<string, { before: ScreenTrial[]; after: ScreenTrial[] }>();
  for (const e of b.episodes) {
    const id = trialId(e),
      prior = byId.get(id);
    if (!prior) return;
    byId.delete(id);
    if (terrain && e.terrain !== terrain) continue;
    const key = String(e[group]);
    if (!buckets.has(key)) buckets.set(key, { before: [], after: [] });
    const bucket = buckets.get(key)!;
    bucket.before.push(prior);
    bucket.after.push(e);
  }
  return [...buckets]
    .map(([key, { before, after }]) => {
      const difference = (f: (e: ScreenTrial) => number) =>
        after.reduce((sum, e, i) => sum + f(e) - f(before[i]), 0);
      const limit = (axis: 'q' | 'v') =>
        before.every((e, i) => e[axis] && after[i][axis]) ? difference((e) => e[axis]!.frames) : undefined;
      const failures = after.flatMap((e, i) => (before[i].success && !e.success ? [e.reason || '—'] : []));
      return {
        key,
        n: after.length,
        wins: difference((e) => +e.success),
        clean: difference((e) => +((e.complete ?? e.success) && e.clean)),
        q: limit('q'),
        v: limit('v'),
        failures,
        losses: failures.length,
        gains: after.filter((e, i) => !before[i].success && e.success).length,
      };
    })
    .sort((x, y) => x.key.localeCompare(y.key, undefined, { numeric: true }));
}
