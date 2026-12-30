import { useState } from 'react';
import { runLabel, identifiedRun } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { type Inventory } from './models';
import { privateText } from '@/lib/privacy';

export const asset = (r: Inventory, n: number) => {
  const screen = r.screens?.[n];
  if (screen && 'reference' in screen && screen.reference) return tr('对照或临时权重');
  return tr(!r.online || !r.present ? '历史清单' : r.steps.includes(n) ? '清单可见' : '未列出');
};
export function catalogOption(run: Inventory) {
  const label = runLabel(run);
  const fields = [
    label,
    run.path,
    run.id,
    run.server,
    run.name,
    run.description || '',
    run.study.objective || '',
    run.study.baseline || '',
    run.study.conclusion || '',
    ...(run.study.goals || []).map((g) => g.name),
  ].map((v) => privateText(v).toLowerCase());
  const star = run.study.goals?.length ? '★ ' : '';
  return {
    id: run.id,
    fields,
    title:
      star +
      identifiedRun(run) +
      (label.startsWith(privateText(run.name)) ? '' : ' · ' + privateText(run.name)),
  };
}
export function CatalogList({
  runs,
  matches,
  select,
}: {
  runs: Inventory[];
  matches: Set<string>;
  select?: (id: string) => void;
}) {
  const [only, filter] = useState('indexed');
  const [limit, more] = useState(40);
  const shown = runs.filter(
    (r) =>
      matches.has(r.id) &&
      (only === 'all' ||
        (only === 'keep' && r.study.keep?.length) ||
        (only === 'indexed' && (r.steps.length || r.indexed || r.screens)) ||
        (only === 'goals' && r.study.goals?.length) ||
        (only === 'study' && r.study.revision)),
  );
  const goals = !!select || shown.some((r) => r.study.objective || r.study.goals?.length);
  const keep = shown.some((r) => r.study.keep?.length);
  const screens = shown.some((r) => r.indexed || r.screens);
  return (
    <section className="lab-card inventory">
      <div className="lab-bar">
        <h2>{tr('实验与权重清单')}</h2>
        <select aria-label={tr('清单范围')} value={only} onChange={(e) => filter(e.target.value)}>
          {['indexed', 'goals', 'study', 'keep', 'all'].map((k, i) => (
            <option key={k} value={k}>
              {tr(['权重或测评记录', '有选优目标', '有研究记录', '建议保留', '全部实验'][i])}
            </option>
          ))}
        </select>
        <span>
          {shown.length} / {runs.length}
        </span>
      </div>
      <div className="lab-scroll">
        {!shown.length && <p>{tr('当前筛选没有结果，可切换至全部实验。')}</p>}
        <table>
          <thead>
            <tr>
              {[
                '实验',
                '最近保存点',
                '保存点数量',
                ...(screens ? ['开发筛查'] : []),
                ...(goals ? ['研究目标'] : []),
                ...(keep ? ['建议保留的轮次'] : []),
                '服务器',
              ].map((k) => (
                <th key={k}>{tr(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r) => (
              <tr key={r.id}>
                <th>
                  <a href={'#/run/' + r.id + '/lab'}>{identifiedRun(r)}</a>
                  {!runLabel(r).startsWith(privateText(r.name)) && <div>{privateText(r.name)}</div>}
                </th>
                <td>
                  {r.steps.length ? (
                    <details>
                      <summary>
                        {r.steps[r.steps.length - 1]} {(!r.online || !r.present) && tr('历史清单')}
                      </summary>
                      <p>{r.steps.join(' · ')}</p>
                    </details>
                  ) : (
                    '—'
                  )}
                </td>
                <td>{r.steps.length || '—'}</td>
                {screens && (
                  <td>
                    {r.indexed || r.screens ? <a href={'#/run/' + r.id + '/lab'}>{tr('查看记录')} ↗</a> : '—'}
                  </td>
                )}
                {goals && (
                  <td className="objective-cell">
                    {privateText(
                      r.study.goals?.map((g) => g.name).join(' · ') || r.study.objective?.slice(0, 72) || '—',
                    )}
                    {select && (
                      <div>
                        <button onClick={() => select(r.id)}>{tr('按实验目标选优')} ↗</button>
                      </div>
                    )}
                  </td>
                )}
                {keep && <td>{r.study.keep?.map((n) => n + ' ' + asset(r, n)).join(' · ') || '—'}</td>}
                <td>{privateText(r.server)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-bar">
        {limit < shown.length && <button onClick={() => more(limit + 40)}>{tr('显示更多')}</button>}
        <small>{tr('只展示最近发现的 200 个编号。清单不验证文件内容，未列出也不能确认已删除。')}</small>
      </div>
    </section>
  );
}
