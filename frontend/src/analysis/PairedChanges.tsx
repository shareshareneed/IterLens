import { useState } from 'react';
import { privateText } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { csv, download } from '@/lib/data';
import { diagnose, stepName, type Screening } from './paired';

const groups = { terrain: '地形', level: '等级', speed: '速度 m/s', seed: 'Seed' };
const signed = (n?: number) => (n == null ? '—' : n > 0 ? '+' + n : String(n));
function delta(n?: number, lower = false) {
  const trend = n == null ? 0 : lower ? -n : n;
  return <td data-result={trend > 0 ? '提升' : trend < 0 ? '退化' : ''}>{signed(n)}</td>;
}

export function PairedChanges({ rows, base }: { rows: Screening[]; base?: Screening }) {
  const sorted = [...rows].sort((a, b) => b.update - a.update);
  const [left, from] = useState(-1);
  const [right, to] = useState(-1);
  const [group, by] = useState<keyof typeof groups>('terrain');
  const [terrain, filter] = useState('');
  if (rows.length < 2) return null;
  const a = rows.find((x) => x.update === left) || base || sorted[1];
  const b = rows.find((x) => x.update === right) || sorted[0];
  const diff = diagnose(a, b, group, terrain);
  const terrains = Array.from(new Set(a.episodes.map((e) => e.terrain))).sort();
  const choose = (label: string, value: number, change: (n: number) => void) => (
    <label>
      {tr(label)}
      <select aria-label={tr(label)} value={value} onChange={(e) => change(+e.target.value)}>
        {sorted.map((r) => (
          <option value={r.update} key={r.update}>
            #{r.update}
          </option>
        ))}
      </select>
    </label>
  );
  const fields = [
    '配对数',
    '新增通过',
    '新增失败',
    '通过变化',
    '无碰撞变化',
    '位置超限帧',
    '速度超限帧',
    '新增失败原因',
  ];
  function save() {
    if (!diff) return;
    download(
      'changes-' + a.update + '-' + b.update + '.csv',
      csv([
        ['protocol', 'from', 'to', 'terrain', group, ...fields.map((x) => tr(x))],
        ...diff.map((d) => [
          a.protocol,
          a.update,
          b.update,
          terrain,
          d.key,
          d.n,
          d.gains,
          d.losses,
          d.wins,
          d.clean,
          d.q,
          d.v,
          d.failures.join(', '),
        ]),
      ]),
      'text/csv',
    );
  }
  return (
    <section className="paired-changes">
      <div className="lab-bar">
        <h3>{tr('多指标变化')}</h3>
        {choose('比较基准', a.update, from)} → {choose('候选保存点', b.update, to)}
        <label>
          {tr('分组')}
          <select
            aria-label={tr('分组')}
            value={group}
            onChange={(e) => by(e.target.value as keyof typeof groups)}
          >
            {Object.entries(groups).map(([k, v]) => (
              <option key={k} value={k}>
                {tr(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('限定地形')}
          <select value={terrain} onChange={(e) => filter(e.target.value)}>
            <option value="">{tr('全部')}</option>
            {terrains.map((t) => (
              <option key={t} value={t}>
                {privateText(t)}
              </option>
            ))}
          </select>
        </label>
        {diff && a !== b && <button onClick={save}>{tr('导出变化')}</button>}
      </div>
      {a === b ? (
        <p>{tr('请选择两个不同保存点')}</p>
      ) : !diff ? (
        <p>{tr('场景不齐')}</p>
      ) : (
        <>
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr(groups[group])}</th>
                  {fields.map((f) => (
                    <th key={f}>{tr(f)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {diff.map((d) => (
                  <tr key={d.key}>
                    <th>{privateText(d.key)}</th>
                    <td>{d.n}</td>
                    <td>{d.gains}</td>
                    <td>{d.losses}</td>
                    {delta(d.wins)}
                    {delta(d.clean)}
                    {delta(d.q, true)}
                    {delta(d.v, true)}
                    <td>{privateText([...new Set(d.failures)].join(', ') || '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            {stepName(b.update)} − {stepName(a.update)} ·{' '}
            {tr('各列独立计数，超限帧减少为改善。仅比较相同场景、速度与种子。')}
          </small>
        </>
      )}
    </section>
  );
}
