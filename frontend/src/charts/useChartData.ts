import { useEffect, useMemo, useState } from 'react';
import { type Projection } from './AnalysisTools';
import { useSeries } from './useSeries';
import { ema, type Run } from '@/lib/api';
import { curriculumMean, curriculumStack } from '@/runs/config-model';
import { seriesName } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { emaValue, quantileRange } from './plot-options';

export type Curve = {
  projection?: Projection;
  run: Run;
  tag: string;
  name?: string;
  color?: string;
  category?: string;
  unit?: 'count' | 'level';
};
export type ChartProps = {
  probe?: (step: number) => void;
  cursorStep?: number;
  runs: Run[];
  tag: string;
  axis: 'step' | 'time';
  smoothing: number;
  smoothingKey?: string;
  clipExtremes?: boolean | null;
  category?: string;
  unit?: 'count' | 'level';
  dark: boolean;
  maxPoints: number;
  linkGroup?: string;
  hidden?: string[];
  highlighted?: string | null;
  curves?: Curve[];
  meanLevels?: number[];
  title?: string;
  windowSpan?: number;
  kind?: 'line' | 'bar' | 'area';
  percent?: boolean;
  onPercentChange?: (percent: boolean) => void;
};

export function useChartData({
  runs,
  tag,
  curves,
  category = 'other',
  unit,
  axis,
  smoothing,
  smoothingKey,
  windowSpan,
  maxPoints,
  meanLevels,
  clipExtremes,
  kind = 'line',
  percent = true,
}: ChartProps) {
  const requested = curves || runs.map((run) => ({ run, tag, category, unit }) as Curve);
  const descriptor = requested
    .map(
      (p) =>
        `${JSON.stringify(p.projection)}|${p.run.id}|${p.tag}|${p.name || seriesName(p.run)}|${p.color || ''}|${p.category || ''}|${p.unit || ''}`,
    )
    .join('\n');
  // Reuse the plot arrays when only an unrelated metric or the run status changed.
  const plans = useMemo(
    () =>
      requested.map((p) => ({
        ...p,
        key: `${p.run.id}:${encodeURIComponent(p.tag)}`,
        name: p.name || seriesName(p.run),
      })),
    [descriptor],
  );
  const unitX = requested[0]?.projection?.label;
  const calendar = axis === 'time' && !unitX;
  const axisName = unitX || (calendar ? tr('时间') : 'Step');
  const zoomKey =
    'tm.zoom.' +
    requested.map((p) => p.run.id + '/' + p.tag).join('|') +
    axisName +
    kind +
    (windowSpan || '') +
    JSON.stringify(requested.map((p) => p.projection));
  const [showRaw, toggleRaw] = useState(true);
  const [retention, setRetention] = useState(smoothing);
  useEffect(() => {
    const timer = setTimeout(() => setRetention(smoothing), 210);
    return () => clearTimeout(timer);
  }, [smoothing]);
  const {
    data: loaded,
    error,
    loading,
  } = useSeries(plans, requested.map((p) => p.run.data_version).join(','), !!meanLevels, retention, {
    axis,
    maxPoints,
    kind,
    windowSpan,
    smoothingKey,
    category,
  });
  const series = useMemo(
    () =>
      plans.flatMap((plan) => {
        const values = loaded?.get(plan.key);
        return values ? [{ ...plan, values }] : [];
      }),
    [loaded, plans],
  );
  const levelKey = meanLevels?.join(',');
  const data = useMemo<typeof series>(() => {
    if (!meanLevels) return series;
    const points = curriculumMean(
      series.map((row) => row.values),
      meanLevels,
    );
    if (!points.length) return [];
    const { run, key } = series[0];
    return [
      {
        run,
        key,
        name: seriesName(run),
        tag,
        category,
        unit,
        values: { tag, points, total: points.length, nonfinite_count: 0 },
      },
    ];
  }, [series, levelKey, tag, category, unit]);

  const projections = useMemo(() => {
    const areas =
      kind === 'area'
        ? curriculumStack(
            data.map((row) => ({ key: row.key, points: row.values.points })),
            axis,
            percent,
          )
        : null;
    return data.map((row, index) => {
      const projection = row.projection;
      const raw = areas
        ? areas[index]
        : row.values.points.map((p) => {
            const x = axis === 'time' ? p[2] : p[0];
            return [projection ? (x - projection.zero) * projection.factor : calendar ? x * 1000 : x, p[1]];
          });
      const strength =
        kind === 'area' ? 0 : emaValue(smoothingKey ?? row.run.id, row.category || category, retention);
      const smooth =
        row.values.smooth || (strength > 0 ? ema(row.values.points, strength).map((p) => p[1]) : null);
      const main = smooth ? raw.map(([x], i) => [x, smooth[i]]) : raw;
      return {
        ...row,
        raw,
        main: areas ? raw : main,
        strength,
        sparse: (row.category || category) === 'curriculum' && row.values.points.length < 50,
      };
    });
  }, [data, retention, smoothingKey, axis, category, kind, percent, calendar]);
  const plotted = useMemo(
    () => projections.map((row) => ({ ...row, rawOverlay: showRaw && row.strength > 0 })),
    [projections, showRaw],
  );
  const range = useMemo(() => {
    if (
      kind !== 'line' ||
      !(
        clipExtremes ??
        (data.some((row) => ['reward', 'loss'].includes(row.category || category)) &&
          !data.some((row) =>
            /torque|velocity|impulse|collision|peak|grad_norm|memory|(^|\/)kl\b/i.test(row.tag),
          ))
      )
    )
      return null;
    const stats = data.flatMap((r) => (r.values.stats ? [r.values.stats] : []));
    if (!stats.length) return quantileRange(data.map((row) => row.values.points));
    return {
      min: Math.min(...stats.map((s) => s.low)),
      max: Math.max(...stats.map((s) => s.high)),
      clipped: stats.reduce((n, s) => n + s.clipped, 0),
    };
  }, [data, clipExtremes, kind]);

  return { data, plotted, range, axisName, calendar, zoomKey, showRaw, toggleRaw, error, loading };
}
