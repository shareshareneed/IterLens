import { useState } from 'react';
import { useRead } from '@/lib/useRead';
import type { Curve } from '@/charts/useChartData';
import { metric, identifiedRun, date } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';

type Stats = { begin: number; end: number; rows: { mean: number | null; n: number; invalid: number }[] };
export function Baseline({
  curves,
  base,
  select,
  axis,
  windowSpan,
  caution,
}: {
  curves: Curve[];
  base: string;
  select: (s: string) => void;
  axis: 'step' | 'time';
  windowSpan?: number;
  caution: boolean;
}) {
  const request = JSON.stringify({
    axis,
    window: windowSpan,
    traces: curves.map((c) => ({
      id: c.run.id,
      tag: c.tag,
      zero: c.projection?.zero,
      factor: c.projection?.factor,
    })),
  });
  const versions = curves.map((c) => c.run.data_version).join();
  const [manual, choose] = useState({ key: '', direction: '' });
  const hint = curves[0]?.projection?.label;
  const display = (x: number) => (axis === 'time' && !hint ? date(x) : metric(x));
  const index = curves.findIndex((c) => c.run.id === base);
  const directionKey = curves.map((c) => c.tag).join('|');
  const directions = new Set(curves.map((c) => (c.run.primary?.tag === c.tag ? c.run.direction : 'observe')));
  const auto = directions.size === 1 ? [...directions][0] : 'observe';
  const direction = manual.key === directionKey ? manual.direction : auto || 'observe';
  const result = useRead<Stats | null>(
    curves.length >= 2 && curves.length <= 32 ? request : '',
    versions,
    async (signal) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      signal.throwIfAborted();
      const r = await fetch('/api/compare/window', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: request,
        signal,
      });
      if (!r.ok) throw Error('Window unavailable');
      const data = await r.json();
      if (data !== null && (!Array.isArray(data.rows) || data.rows.length !== curves.length))
        throw Error('Invalid window');
      return { data };
    },
  );
  if (curves.length < 2) return null;
  if (curves.length > 32) return <p>{tr('共同窗口最多支持 32 条曲线')}</p>;
  const data = result.error ? undefined : result.data;
  const ref = data?.rows[index];
  return (
    <section className="lab-card baseline">
      <div className="lab-bar">
        <strong>{tr('共同窗口')}</strong>
        {data && (
          <small>
            {hint || (axis === 'step' ? 'Step' : '')} {display(data.begin)} – {display(data.end)} ·{' '}
            {tr('每组最多 1,000 条原始记录')}
          </small>
        )}
        <label>
          {tr('基线')}
          <select value={index < 0 ? '' : base} onChange={(e) => select(e.target.value)}>
            {index < 0 && <option value="">{tr('选择基线')}</option>}
            {curves.map((c) => (
              <option key={c.run.id} value={c.run.id}>
                {identifiedRun(c.run)}
              </option>
            ))}
          </select>
        </label>
        <select
          aria-label={tr('指标方向')}
          value={direction}
          onChange={(e) => choose({ key: directionKey, direction: e.target.value })}
        >
          <option value="observe">{tr('仅观察')}</option>
          <option value="max">{tr('越高越好')}</option>
          <option value="min">{tr('越低越好')}</option>
        </select>
      </div>
      {data ? (
        <div className="lab-scroll">
          <table>
            <thead>
              <tr>
                {['实验', '有效样本', '均值', '较基线', '均值变化 %', '判断'].map((x) => (
                  <th key={x}>{tr(x)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => {
                const delta = ref?.mean != null && r.mean != null ? r.mean - ref.mean : null;
                const relative = delta != null && ref?.mean ? (delta / Math.abs(ref.mean)) * 100 : null;
                const usable =
                  !!ref && Math.min(ref.n, r.n) >= 2 && !ref.invalid && !r.invalid && delta != null;
                const status =
                  i === index
                    ? '基线'
                    : !usable
                      ? '样本不足'
                      : caution || direction === 'observe'
                        ? '仅观察'
                        : delta === 0
                          ? '持平'
                          : delta! > 0 === (direction === 'max')
                            ? '均值改善'
                            : '均值退化';
                const c = curves[i];
                return (
                  <tr key={c.run.id}>
                    <th title={privateText(c.tag)}>{identifiedRun(c.run)}</th>
                    <td>
                      {r.n}
                      {r.invalid > 0 ? ' ⚠ ' + r.invalid : ''}
                    </td>
                    <td>{metric(r.mean)}</td>
                    <td>{i === index || !usable ? '—' : metric(delta)}</td>
                    <td>{i === index || !usable || relative == null ? '—' : metric(relative) + '%'}</td>
                    <td data-change={status}>{tr(status)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">{tr(result.loading ? '加载中' : data === null ? '没有共同采样区间' : '读取失败')}</p>
      )}
    </section>
  );
}
