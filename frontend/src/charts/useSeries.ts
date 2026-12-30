import { get, type Scalars } from '@/lib/api';
import { useRead } from '@/lib/useRead';
import { emaValue } from './plot-options';
import type { ChartProps, Curve } from './useChartData';

type Plan = Curve & { key: string; name: string };
type Query = Pick<ChartProps, 'axis' | 'windowSpan' | 'kind' | 'smoothingKey' | 'category' | 'maxPoints'>;

export function useSeries(
  plans: Plan[],
  version: string,
  mean: boolean,
  retention: number,
  { axis, maxPoints, windowSpan, kind, smoothingKey, category }: Query,
) {
  const limit = kind === 'bar' ? 3 : maxPoints;
  const batchMode = kind !== 'line' || mean;
  const strength = (row: Plan) =>
    emaValue(smoothingKey ?? row.run.id, row.category || category || 'other', retention);
  const key = JSON.stringify([
    axis,
    limit,
    windowSpan,
    kind,
    batchMode,
    plans.map((p) => [p.key, batchMode ? null : strength(p)]),
  ]);
  return useRead<Map<string, Scalars>>(key, version, async (signal, prior = new Map<string, Scalars>()) => {
    const results = new Map<string, Scalars>();
    const errors: string[] = [];
    const params = () => {
      const values = new URLSearchParams({ x: axis, max_points: String(limit) });
      if (windowSpan && kind !== 'bar') values.set('window', String(windowSpan));
      if (kind === 'bar') values.set('tail', 'true');
      return values;
    };
    const base = (id: string) => '/api/runs/' + encodeURIComponent(id);
    const useResult = (key: string, response: Scalars) => {
      const old = prior.get(key);
      if (old && response.unchanged) results.set(key, old);
      else if (old && response.append)
        results.set(key, {
          ...response,
          append: false,
          total: old.total + response.total,
          nonfinite_count: old.nonfinite_count + response.nonfinite_count,
          points: [...old.points, ...response.points],
        });
      else results.set(key, response);
    };
    const work: Promise<void>[] = [];
    if (!batchMode) {
      for (const row of plans) {
        const q = params(),
          old = prior.get(row.key);
        q.set('tag', row.tag);
        q.set('retention', String(strength(row)));
        if (old?.version) q.set('version', old.version);

        work.push(
          get<Scalars>(base(row.run.id) + '/scalars?' + q, signal)
            .then((response) => useResult(row.key, response))
            .catch((e) => {
              errors.push(`${row.name}: ${e}`);
            }),
        );
      }
    } else {
      const byRun = new Map<string, typeof plans>();
      for (const row of plans) {
        const list = byRun.get(row.run.id) || [];
        list.push(row);
        byRun.set(row.run.id, list);
      }
      const batchSize = Math.max(1, Math.min(24, Math.floor(200000 / limit)));
      for (const [id, rows] of byRun)
        for (let i = 0; i < rows.length; i += batchSize) {
          const batch = rows.slice(i, i + batchSize),
            q = params();
          for (const row of batch) {
            q.append('tag', row.tag);
            q.append('version', prior.get(row.key)?.version || '');
          }
          work.push(
            get<Scalars[]>(base(id) + '/scalar-batch?' + q, signal)
              .then((responses) =>
                responses.forEach((response, index) => useResult(batch[index].key, response)),
              )
              .catch((e) => {
                errors.push(String(e));
              }),
          );
        }
    }

    await Promise.all(work);
    for (const row of plans) {
      const old = prior.get(row.key);
      if (!results.has(row.key) && old) results.set(row.key, old);
    }
    const unchanged = prior.size === results.size && [...results].every(([k, v]) => prior.get(k) === v);
    return { data: unchanged ? prior : results, error: errors.join('; ') };
  });
}
