import { useState, type RefObject } from 'react';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { TitleComponent } from 'echarts/components';
import type { Run, Scalars, Stats } from '@/lib/api';
import { get } from '@/lib/api';
import { metric } from '@/lib/display';
import { privateText } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { download, csv } from '@/lib/data';

echarts.use([SVGRenderer, TitleComponent]);
export type Projection = { zero: number; factor: number; label: string };
type Row = {
  key: string;
  tag: string;
  name: string;
  run: Run;
  values: Scalars;
  projection?: Projection;
  strength: number;
  main: (number | null)[][];
};
type Query = { key: string; name: string; stats?: Stats | null; url: string; range: string; invalid: number };
type Props = {
  chart: RefObject<echarts.ECharts | undefined>;
  rows: Row[];
  axis: 'step' | 'time';
  axisName: string;
  title: string;
};

const fields: [keyof Stats, string][] = [
  ['n', '有效样本'],
  ['latest', '最新值'],
  ['previous', '前一条'],
  ['avg100', '近 100 均值'],
  ['avg500', '近 500 均值'],
  ['prior500', '前 500 均值'],
  ['relative', '均值变化 %'],
  ['mean', '均值'],
  ['std', '标准差'],
  ['min', '最小值'],
  ['max', '最大值'],
  ['p05', 'P05'],
  ['p50', '中位数'],
  ['p95', 'P95'],
  ['slope', '斜率'],
  ['peak500', '最高 500 均值'],
  ['peakStep', '峰值截止 Step'],
  ['clipped', '分位范围外'],
];
const heading = () => [tr('实验'), tr('分析区间'), tr('非有限值'), ...fields.map((f) => tr(f[1]))];
function query(row: Row, axis: string, bounds?: number[]) {
  const q = new URLSearchParams({ tag: row.tag, x: axis });
  const { zero, factor } = row.projection || { zero: 0, factor: axis === 'time' ? 1000 : 1 };
  if (bounds) {
    q.set('start', String(bounds[0] / factor + zero));
    q.set('end', String(bounds[1] / factor + zero));
  }
  return {
    key: row.key,
    url: '/api/runs/' + row.run.id + '/samples.csv?' + q,
    name: row.name,
    stats: row.values.stats,
    invalid: row.values.nonfinite_count,
    range: bounds ? bounds.join(' – ') : tr('当前窗口'),
  };
}

export function AnalysisTools({ chart, rows, axis, axisName, title }: Props) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [sets, setSets] = useState<Record<string, Query[]>>({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [label, setLabel] = useState('');
  const [unit, setUnit] = useState('');
  const [paints, paint] = useState<Record<string, string>>({});
  const [aliases, rename] = useState<Record<string, string>>({});
  const [paper, setPaper] = useState(true);
  if (!rows.length) return null;
  const calendar = axis === 'time' && !rows[0].projection;
  const selected = Object.values(sets).flat();
  const comparisons = (sets.B || []).flatMap((b) => {
    const a = sets.A?.find((item) => item.key === b.key);
    if (!a?.stats || !b.stats) return [];
    const delta = b.stats.mean - a.stats.mean;
    return [
      privateText(b.name.slice(4)) +
        '  Δ(B − A) ' +
        metric(delta) +
        (a.stats.mean ? ' · ' + metric((100 * delta) / Math.abs(a.stats.mean)) + '%' : ''),
    ];
  });
  const data = selected.length
    ? selected
    : rows.map((r) => {
        const s = r.values.stats;
        const q = query(r, axis);
        if (!s) return q;
        q.url += '&start=' + s.first + '&end=' + s.last;
        const { zero, factor } = r.projection || { zero: 0, factor: calendar ? 1000 : 1 };
        q.range = [s.first, s.last].map((v) => Number(((v - zero) * factor).toFixed(4))).join(' – ');
        return q;
      });

  function zoom() {
    const option = chart.current?.getOption().dataZoom as
      { startValue: number; endValue: number }[] | undefined;
    const view = option?.[0];
    if (view && Number.isFinite(view.startValue)) {
      setFrom(String(view.startValue));
      setTo(String(view.endValue));
    }
  }
  async function calculate(slot: string) {
    if (!from || !to || !Number.isFinite(+from) || !Number.isFinite(+to) || +from > +to) {
      setError(tr('请填写有效起止值'));
      return;
    }
    setPending(true);
    setError('');
    try {
      const values = await Promise.all(
        rows.map(async (row) => {
          const q = query(row, axis, [+from, +to]);
          const result = await get<Scalars>(
            q.url.replace('/samples.csv?', '/scalars?') + '&max_points=3&retention=0',
          );
          return { ...q, name: slot + ' · ' + q.name, stats: result.stats, invalid: result.nonfinite_count };
        }),
      );
      setSets((old) => ({ ...old, [slot]: values }));
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  function render(kind: 'svg' | 'png' | 'print') {
    const host = document.createElement('div');
    const plot = echarts.init(host, undefined, {
      width: 1250,
      height: 700,
      renderer: kind === 'png' ? 'canvas' : 'svg',
    });
    try {
      const ink = paper ? '#162231' : '#e1e7ef';
      const name = privateText(label || title);
      const palette = ['#2563eb', '#b75314', '#008763', '#8853c7', '#be3574', '#23839f'];
      plot.setOption({
        animation: false,
        backgroundColor: paper ? '#fff' : '#171a21',
        textStyle: { color: ink },
        title: { text: name, left: 42, top: 20, textStyle: { color: ink } },
        legend: { top: 64, textStyle: { color: ink } },
        grid: { top: 120, left: 94, right: 95, bottom: 68 },
        xAxis: { type: calendar ? 'time' : 'value', scale: true, name: axisName, axisLabel: { color: ink } },
        yAxis: { type: 'value', scale: true, name: privateText(unit), axisLabel: { color: ink } },
        series: rows.map((r, i) => ({
          type: 'line',
          name:
            privateText(aliases[r.key] || r.name) + ' · ' + (r.strength ? 'EMA ' + r.strength : tr('原始值')),
          showSymbol: false,
          color: paints[r.key] || palette[i % palette.length],
          data: r.main,
        })),
      });
      if (kind === 'png') {
        const a = document.createElement('a');
        a.href = plot.getDataURL({ pixelRatio: 3, type: 'png' });
        a.download = 'figure.png';
        a.click();
      } else if (kind === 'svg') download('figure.svg', plot.renderToSVGString(), 'image/svg+xml');
      else {
        const sheet = document.createElement('section');
        sheet.id = 'print-analysis';
        const image = document.createElement('img');
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(plot.renderToSVGString());
        sheet.append(image);
        const table = document.createElement('table');
        for (const line of [
          heading(),
          ...data.map((q) => [q.name, q.range, q.invalid, ...fields.map(([k]) => metric(q.stats?.[k]))]),
        ]) {
          const r = table.insertRow();
          for (const value of line) r.insertCell().textContent = privateText(value);
        }
        sheet.append(table);
        const caption = document.createElement('p');
        caption.textContent = [
          privateText(title),
          axisName,
          tr('图像使用当前数据窗口，统计表使用所选区间'),
          ...comparisons,
        ].join(' · ');
        sheet.prepend(caption);
        document.body.append(sheet);
        image.onload = () => {
          window.print();
          sheet.remove();
        };
        image.onerror = () => sheet.remove();
      }
    } finally {
      plot.dispose();
    }
  }
  return (
    <details className="analysis-tools" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{tr('区间分析与导出')}</summary>
      {open && (
        <div>
          <div className="lab-bar">
            <span>{calendar ? tr('时间戳 ms') : axisName}</span>
            <input
              aria-label={tr('起点')}
              placeholder={tr('起点')}
              type="number"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              aria-label={tr('终点')}
              placeholder={tr('终点')}
              type="number"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
            <button onClick={zoom}>{tr('读取缩放区间')}</button>
            {['A', 'B'].map((slot) => (
              <button key={slot} disabled={pending} onClick={() => calculate(slot)}>
                {tr('统计')} {slot}
              </button>
            ))}
            <button onClick={() => setSets({})}>{tr('重置')}</button>
          </div>
          {error && <p role="alert">{privateText(error)}</p>}
          {comparisons.map((line, i) => (
            <p key={i} className="verdict">
              {line}
            </p>
          ))}
          <p className="muted">
            {tr('区间含两端。滚动均值按原始记录数，样本不足留空。斜率按原始 Step 或秒计算。')}
          </p>
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  {heading().map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((q, i) => (
                  <tr key={i}>
                    <td>
                      {privateText(q.name)}{' '}
                      {q.stats || q.invalid ? (
                        <a href={q.url} download>
                          {tr('原始 CSV')}
                        </a>
                      ) : (
                        tr('无数据')
                      )}
                    </td>
                    <td>{q.range}</td>
                    <td>{q.invalid}</td>
                    {fields.map(([k]) => (
                      <td key={k}>{metric(q.stats?.[k])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lab-bar">
            <button
              onClick={() =>
                download(
                  'stats.csv',
                  csv([
                    heading(),
                    ...data.map((q) => [q.name, q.range, q.invalid, ...fields.map(([k]) => q.stats?.[k])]),
                  ]),
                  'text/csv',
                )
              }
            >
              {tr('统计 CSV')}
            </button>
            <button onClick={() => render('svg')}>SVG</button>
            <button onClick={() => render('png')}>PNG ×3</button>
            <button onClick={() => render('print')}>{tr('报告 / PDF')}</button>
            <label>
              <input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} />
              {tr('论文白底')}
            </label>
          </div>
          <details>
            <summary>
              {tr('导出样式')} · {tr('图像使用当前数据窗口，统计表使用所选区间')}
            </summary>
            <input placeholder={tr('标题')} value={label} onChange={(e) => setLabel(e.target.value)} />
            <input placeholder={tr('纵轴单位')} value={unit} onChange={(e) => setUnit(e.target.value)} />
            {rows.map((r) => (
              <label key={r.key}>
                <input
                  type="color"
                  value={paints[r.key] || '#2563eb'}
                  onChange={(e) => paint({ ...paints, [r.key]: e.target.value })}
                />
                <input
                  placeholder={privateText(r.name)}
                  value={aliases[r.key] || ''}
                  onChange={(e) => rename({ ...aliases, [r.key]: e.target.value })}
                />
              </label>
            ))}
          </details>
        </div>
      )}
    </details>
  );
}
