import type { Episode } from './lab';

const binary = (value: unknown) => value === 0 || value === 1;
export function parseEpisodes(data: { run_id: string; episodes: Episode[] }, runId: string): Episode[] {
  if (
    data?.run_id !== runId ||
    !Array.isArray(data.episodes) ||
    data.episodes.length === 0 ||
    data.episodes.length > 50000
  )
    throw Error();
  const seen = new Set<string>();
  for (const e of data.episodes) {
    if (
      !e ||
      ![e.protocol, e.split, e.model, e.terrain, e.seed].every(
        (v) => typeof v === 'string' && v.trim() && v.length <= 128,
      ) ||
      !['dev1', 'dev2', 'test'].includes(e.split) ||
      !Number.isSafeInteger(e.level) ||
      e.level < 0 ||
      !binary(e.success) ||
      (e.clean !== undefined && !binary(e.clean)) ||
      typeof e.reason !== 'string' ||
      e.reason.length > 512 ||
      [e.speed, e.width].some((x) => x !== undefined && !Number.isFinite(x)) ||
      [e.scene, e.video, e.trial].some((x) => x !== undefined && (typeof x !== 'string' || x.length > 256))
    )
      throw Error();
    const key = JSON.stringify([e.model, e.protocol, e.split, scene(e)]);
    if (seen.has(key)) throw Error();
    seen.add(key);
  }
  return data.episodes;
}

export function scene(e: Episode) {
  return JSON.stringify([e.terrain, e.level, e.speed, e.width, e.seed, e.scene, e.trial]);
}
function rate(rows: Episode[], clean: boolean) {
  if (!rows.length || (clean && rows.some((e) => e.clean == null))) return;
  const wins = rows.filter((e) => e.success && (!clean || e.clean)).length;
  const n = rows.length,
    p = wins / n,
    z = 1.96;
  const center = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
  return { p, n, wins, lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
}

// Keep paired comparisons, optional acceptance and protected terrain checks independent.
export function rank(
  rows: Episode[],
  baseline: string,
  clean: boolean,
  guard: string,
  tolerance: number,
  min: number,
  target = '',
  threshold?: number,
) {
  const groups = new Map<string, Episode[]>();
  for (const e of rows) {
    if (!groups.has(e.model)) groups.set(e.model, []);
    groups.get(e.model)!.push(e);
  }
  const signature = (items: Episode[]) => JSON.stringify(items.map(scene).sort());
  const select = (items: Episode[], name: string) => (name ? items.filter((e) => e.terrain === name) : items);
  function criterion(name: string) {
    const reference = select(groups.get(baseline) || [], name);
    const score = rate(reference, clean);
    const ref = signature(reference);
    return (model: string, all: Episode[]) => {
      const items = select(all, name);
      const value = rate(items, clean);
      const comparable = ref === signature(items);
      const evidence =
        items.length < min
          ? '样本不足'
          : !value
            ? '缺少判据'
            : !score || score.n < min
              ? '缺少可用基线'
              : !comparable
                ? '场景不齐'
                : '样本充足';
      const delta = evidence === '样本充足' && score && value ? 100 * (value.p - score.p) : null;
      const status =
        delta == null
          ? evidence
          : model === baseline
            ? '基线'
            : delta < -tolerance - 1e-9
              ? '退化'
              : delta > 1e-9
                ? '提升'
                : delta < -1e-9
                  ? '容许内下降'
                  : '持平';
      return {
        items,
        value,
        comparable,
        evidence,
        delta,
        status,
        retained: delta != null && status !== '退化',
      };
    };
  }
  const assess = criterion(target);
  const protect = guard ? criterion(guard) : null;
  return [...groups]
    .map(([model, all]) => {
      const result = assess(model, all);
      const protectedResult = protect?.(model, all);
      const value = result.value;
      const acceptance =
        threshold == null
          ? '未设标准'
          : !value || value.n < min
            ? '无法验收'
            : value.p * 100 + 1e-9 >= threshold
              ? '达标'
              : '未达标';
      const pass =
        result.retained &&
        !!value?.wins &&
        (!protect || !!protectedResult?.retained) &&
        acceptance !== '未达标';
      return {
        ...result,
        model,
        pass,
        acceptance,
        after: protectedResult?.value,
        guardStatus: protectedResult?.status,
      };
    })
    .sort(
      (a, b) =>
        Number(b.pass) - Number(a.pass) ||
        (b.value?.p ?? -1) - (a.value?.p ?? -1) ||
        a.model.localeCompare(b.model),
    );
}

export function coverage(
  episodes: Episode[],
  steps: number[],
  baseline: string,
  clean: boolean,
  min: number,
  tolerance: number,
  level: string,
  speed: string,
  terrain: string,
  threshold?: number,
) {
  const models = new Set(episodes.map((e) => e.model));
  const namedSteps = new Set([...models].filter((m) => /^u\d+$/.test(m)).map((m) => Number(m.slice(1))));
  for (const step of steps) if (!namedSteps.has(step)) models.add('u' + String(step).padStart(5, '0'));
  const columns = new Map<string, { split: string; terrain: string; rows: Episode[] }>();
  for (const e of episodes) {
    if (terrain && terrain !== e.terrain) continue;
    const key = JSON.stringify([e.split, e.terrain]);
    if (!columns.has(key)) columns.set(key, { split: e.split, terrain: e.terrain, rows: [] });
    if ((!level || String(e.level) === level) && (!speed || String(e.speed) === speed))
      columns.get(key)!.rows.push(e);
  }
  const tests = [...columns.values()]
    .sort((a, b) => a.split.localeCompare(b.split) || a.terrain.localeCompare(b.terrain))
    .map(({ split, terrain, rows }) => {
      const scores = rank(rows, baseline, clean, '', tolerance, min, '', threshold);
      const cells = new Map(
        scores.map(
          (s) =>
            [
              s.model,
              {
                status: s.status,
                acceptance: s.acceptance,
                n: s.items.length,
                wins: s.value?.wins,
                delta: s.delta,
              },
            ] as const,
        ),
      );
      return { split, terrain, cells };
    });
  return { models: [...models].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })), tests };
}
