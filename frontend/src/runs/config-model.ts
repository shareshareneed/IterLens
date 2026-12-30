export type ConfigRow = {
  key: string;
  section: string;
  important: boolean;
  different: boolean;
  values: Record<string, unknown>;
  present: Record<string, boolean>;
};
export function differs(row: ConfigRow, run: string, baseline: string) {
  return (
    row.present[run] !== row.present[baseline] ||
    JSON.stringify(row.values[run]) !== JSON.stringify(row.values[baseline])
  );
}
export function ratio(row: ConfigRow, run: string, baseline: string) {
  const a = row.values[baseline],
    b = row.values[run];
  return row.present[run] &&
    row.present[baseline] &&
    typeof a === 'number' &&
    typeof b === 'number' &&
    a !== 0 &&
    Number.isFinite(b / a) &&
    a !== b
    ? b / a
    : null;
}
export function changes(
  rows: ConfigRow[],
  run: string,
  baseline: string,
  format: (value: unknown, key: string) => string,
  missing: string,
) {
  return rows
    .filter((row) => differs(row, run, baseline))
    .map(
      (row) =>
        `${row.key} ${row.present[baseline] ? format(row.values[baseline], row.key) : missing} → ${row.present[run] ? format(row.values[run], row.key) : missing}`,
    );
}
export function diffText(
  rows: ConfigRow[],
  runs: { id: string; name: string }[],
  format: (value: unknown, key: string) => string,
  missing: string,
  kind: 'csv' | 'md',
) {
  const table = [
    ['key', ...runs.map((r) => r.name)],
    ...rows.map((row) => [
      row.key,
      ...runs.map((run) => (row.present[run.id] ? format(row.values[run.id], row.key) : missing)),
    ]),
  ];
  if (kind === 'csv')
    return (
      '\ufeff' +
      table
        .map((row) =>
          row
            .map((cell) => '"' + (/^[=+\-@\t\r]/.test(cell) ? "'" + cell : cell).replace(/"/g, '""') + '"')
            .join(','),
        )
        .join('\r\n')
    );
  const escape = (s: string) => s.replace(/[\\|`<>\[\]]/g, '\\$&').replace(/\r?\n/g, ' ');
  return table
    .map(
      (row, i) =>
        '| ' +
        row.map(escape).join(' | ') +
        ' |' +
        (i === 0 ? '\n| ' + row.map(() => '---').join(' | ') + ' |' : ''),
    )
    .join('\n');
}

import type { Point } from '@/lib/api';

// Align counts by step, since timestamps within a snapshot can differ.
function snapshots(rows: { points: Point[] }[]) {
  const maps = rows.map((row) => new Map(row.points.map((point) => [point[0], point])));
  const steps = [...new Set(rows.flatMap((row) => row.points.map((p) => p[0])))].sort((a, b) => a - b);
  return steps.map((step) => {
    const points = maps.map((map) => map.get(step));
    const counts = points.map((p) => p?.[1] ?? NaN);
    const time = Math.max(...points.flatMap((p) => (p ? [p[2]] : [])));
    const total = counts.every((n) => Number.isFinite(n) && n >= 0)
      ? counts.reduce((a, b) => a + b, 0)
      : null;
    return { step, time, counts, total };
  });
}

export function curriculumMean(rows: { points: Point[] }[], levels: number[]): Point[] {
  if (rows.length !== levels.length || new Set(levels).size !== levels.length) return [];
  return snapshots(rows).map(({ step, time, counts, total }) => [
    step,
    total ? counts.reduce((v, n, i) => v + levels[i] * n, 0) / total : null,
    time,
  ]);
}

export function curriculumStack(
  rows: { key: string; points: Point[] }[],
  axis: 'step' | 'time',
  percent: boolean,
) {
  const aligned = rows.map(() => [] as (number | null)[][]);
  for (const { step, time, counts, total } of snapshots(rows)) {
    const x = axis === 'step' ? step : time * 1000;
    counts.forEach((n, i) =>
      aligned[i].push([x, total === null || (percent && !total) ? null : percent ? (n / total) * 100 : n]),
    );
  }
  return aligned;
}

// ECharts stacks the first numeric dimension; put y first when both axes are numeric.
export function curriculumSeries(points: (number | null)[][]) {
  return {
    data: points.map(([x, y]) => [y, x]),
    dimensions: ['level_value', 'sample_x'],
    encode: { x: 'sample_x', y: 'level_value' },
  };
}
