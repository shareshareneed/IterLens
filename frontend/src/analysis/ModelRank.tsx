import { useMemo, useState } from 'react';
import { metric, number, identifiedRun } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { csv, download } from '@/lib/data';
import {
  compareModels,
  modelKey as key,
  selectionGoal,
  type Cohort,
  type Goal,
  type Inventory,
  type Model,
  type Rules,
} from './models';
import { privateText, usePrivacy } from '@/lib/privacy';
import { TargetCheck } from './Study';

import { asset } from './CatalogList';
const modelName = (row: Model) => identifiedRun(row.run) + ' · ' + row.step;

type GoalContext = {
  run: Inventory;
  panel: string;
  goal?: Goal;
  rules?: Rules;
  busy: boolean;
  save: (goal: Goal) => void;
};
export function ModelRank({
  group,
  matches,
  context,
}: {
  group: Cohort;
  matches?: Set<string>;
  context?: GoalContext;
}) {
  const privacy = usePrivacy();
  const run = context?.run;
  const goal = context?.goal;
  const [name, rename] = useState(goal?.name || '');
  const { fields } = group;
  const demo = group.source === 'paired' && group.protocol === 'demo-shared-8';
  const noLimits =
    group.source === 'paired' && group.rows.every((m) => m.screen?.episodes.every((e) => !e.q && !e.v));
  const rods = !!group.rows[0]?.screen?.protection;
  const noFlat = group.source === 'paired' && !group.cases.includes('flat');
  const initial = (): Rules => ({
    order: rods
      ? [0, 1, 2, 3]
      : fields.map((_, i) => i).filter((i) => !((noLimits && i === 2) || (noFlat && i === 1))),
    limits: demo ? ['8'] : [],
    drops: [],
    minimum: 1,
  });
  const [rules, set] = useState(context?.rules || initial);
  const [task, focus] = useState(goal?.task || '');
  const [baseline, pick] = useState(goal?.baseline || '');
  const [stage, choose] = useState('');
  const [mode, filter] = useState('all');
  const [limit, more] = useState(50);
  const {
    rows,
    selected,
    counts,
    missingBase,
    absent,
    reason,
    leaders,
    entries,
    optimal,
    eligible,
    gated: hasLimits,
  } = useMemo(() => compareModels(group, rules, task, baseline, run), [group, rules, task, baseline, run]);
  const ignored = fields.map((_, i) => i).filter((i) => !rules.order.includes(i));
  const draft = context && selectionGoal(group, context.panel, name, task, baseline, rules);
  const dirty = draft && (!goal || JSON.stringify(goal) !== JSON.stringify(draft));
  const verdict = (status: string) => tr(!hasLimits && status === '入围' ? '仅排序' : status);
  const shown = entries.filter(
    (m) =>
      (!matches || matches.has(m.run.id)) &&
      (!stage || m.run.name === stage) &&
      (mode === 'all' ||
        (mode === 'front' && optimal.has(m)) ||
        (mode === 'eligible' && m.status === '入围') ||
        (mode === 'visible' &&
          !m.screen?.reference &&
          m.run.online &&
          m.run.present &&
          m.run.steps.includes(m.step)) ||
        (mode === 'keep' && m.run.study.keep?.includes(m.step))),
  );
  const label = (i: number) =>
    privateText(group.source === 'local' ? fields[i].name : tr(fields[i].name)) +
    (fields[i].lower ? ' ↓' : ' ↑');
  const issues = (m: (typeof entries)[number]) =>
    m.n < rules.minimum ? tr('样本不足') : m.issues.map(label).join(' · ');
  function move(pos: number) {
    const order = [...rules.order];
    [order[pos - 1], order[pos]] = [order[pos], order[pos - 1]];
    set({ ...rules, order });
  }
  function bound(kind: 'limits' | 'drops', i: number, v: string) {
    const values = [...rules[kind]];
    values[i] = kind === 'drops' && Number(v) < 0 ? '0' : v;
    set({ ...rules, [kind]: values });
  }
  function save() {
    download(
      'models.csv',
      csv([
        [
          'run',
          'step',
          'protocol',
          'goal',
          'panel',
          'required',
          'missing',
          'issues',
          'leader',
          'task',
          'status',
          'pareto',
          'n',
          'inventory',
          'checkpoint_sha256',
          'baseline',
          'minimum',
          'limits',
          'allowed_drop',
          ...rules.order.map(label),
        ],
        ...shown.map((m) => [
          m.run.id,
          m.step,
          group.protocol,
          draft?.name,
          draft?.panel,
          run?.study.targets?.join(', '),
          missingBase ? tr('基线不可比') : absent.join(', '),
          issues(m),
          +leaders.includes(m),
          task,
          verdict(m.status),
          +optimal.has(m),
          m.n,
          asset(m.run, m.step),
          m.screen?.checkpoint,
          baseline,
          rules.minimum,
          JSON.stringify(rules.order.map((i) => rules.limits[i])),
          JSON.stringify(rules.order.map((i) => rules.drops[i])),
          ...rules.order.map((i) => m.values[i]),
        ]),
      ]),
      'text/csv',
    );
  }
  return (
    <section className="lab-card model-rank">
      <div className="lab-bar">
        <h2>{tr(run ? '实验内排行' : '同协议排行')}</h2>
        <span>
          {tr(hasLimits ? '入围' : '指标齐全')} {eligible} / {entries.length} · Pareto {optimal.size}
        </span>
        {group.tasks.length > 0 && (
          <label>
            {tr('专项')}
            <select
              aria-label={tr('专项')}
              value={task}
              onChange={(e) => {
                focus(e.target.value);
                set(initial());
                pick('');
              }}
            >
              <option value="">{tr('全部')}</option>
              {group.tasks.map((t) => (
                <option key={t} value={t}>
                  {privateText(t)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!run && (
          <label>
            {tr('阶段')}
            <select value={stage} onChange={(e) => choose(e.target.value)}>
              <option value="">{tr('全部')}</option>
              {[...new Set(rows.map((x) => x.run.name))].map((t) => (
                <option key={t} value={t}>
                  {privateText(t)}
                </option>
              ))}
            </select>
          </label>
        )}
        <select aria-label={tr('模型范围')} value={mode} onChange={(e) => filter(e.target.value)}>
          {['all', 'eligible', 'front', 'visible', 'keep'].map((k, i) => (
            <option key={k} value={k}>
              {tr(['全部模型', hasLimits ? '入围' : '指标齐全', 'Pareto 前沿', '清单可见', '建议保留'][i])}
            </option>
          ))}
        </select>
        <button onClick={save}>{tr('导出排行')}</button>
      </div>
      {run && (
        <>
          <TargetCheck
            targets={run.study.targets || run.suggested_targets || []}
            hint={!run.study.targets}
            counts={counts}
          />
          <div className="goal-result" aria-live="polite">
            <b>{tr(dirty ? '规则预览' : '已保存目标')}</b>
            {tr(reason)}
            {!!leaders.length && (
              <>
                {' '}
                ·{' '}
                {leaders
                  .slice(0, 3)
                  .map((m) => m.step)
                  .join(' / ')}
                {leaders.length > 1 && ' · ' + tr('共 {0} 个并列', { 0: leaders.length })}
              </>
            )}
            {selected && (
              <small>
                {tr('相对基线')} · {modelName(selected)} · {tr('下表显示原值变化')}
              </small>
            )}
          </div>
        </>
      )}
      {demo && <p>{tr('演示门槛为 8 项全部通过。点击保存点查看超时样本。示例没有真实权重。')}</p>}
      {noLimits && <p>{tr('未采集限位数据，默认仅比较通行与无碰撞记录，不能判定零超限。')}</p>}
      <details className="rule-editor" open={!!run && !goal}>
        <summary>
          {tr('选优规则')}　{rules.order.map(label).join('　›　')}
        </summary>
        <div className="lab-bar">
          <label>
            {tr('最少样本')}
            <input
              type="number"
              min="1"
              value={rules.minimum}
              onChange={(e) => set({ ...rules, minimum: Math.max(1, Math.floor(+e.target.value)) })}
            />
          </label>
          <label>
            {tr('保护基线')}
            <select
              aria-label={tr('保护基线')}
              value={baseline}
              onChange={(e) => {
                pick(e.target.value);
                set({ ...rules, drops: [] });
              }}
            >
              <option value="">{tr('不限制')}</option>
              {baseline && !selected && (
                <option value={baseline}>
                  {tr('基线不可比')} · {privateText(baseline)}
                </option>
              )}
              {rows.map((m) => (
                <option key={key(m)} value={key(m)}>
                  {modelName(m)}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              set(initial());
              pick('');
            }}
          >
            {tr('恢复默认')}
          </button>
        </div>
        {[...rules.order, ...ignored].map((i, pos) => (
          <div className="lab-bar" key={i}>
            {run && (
              <input
                type="checkbox"
                aria-label={tr('参与选优') + ' ' + label(i)}
                checked={!ignored.includes(i)}
                disabled={rules.order.length === 1 && pos === 0}
                onChange={(e) =>
                  set({
                    ...rules,
                    order: e.target.checked ? [...rules.order, i] : rules.order.filter((j) => i !== j),
                  })
                }
              />
            )}
            {ignored.includes(i) ? (
              <span>
                {label(i)} · {tr('仅展示')}
              </span>
            ) : (
              <>
                <button
                  disabled={pos === 0}
                  aria-label={tr('上移') + ' ' + label(i)}
                  onClick={() => move(pos)}
                >
                  ↑
                </button>
                <b>
                  {pos + 1} · {label(i)}
                </b>
                <label>
                  {tr(fields[i].lower ? '上限' : '下限')}
                  <input
                    type="number"
                    step="any"
                    placeholder="—"
                    value={rules.limits[i] || ''}
                    onChange={(e) => bound('limits', i, e.target.value)}
                  />
                </label>
                {selected && (
                  <label>
                    {tr('允许退步量')}
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="—"
                      value={rules.drops[i] || ''}
                      onChange={(e) => bound('drops', i, e.target.value)}
                    />
                  </label>
                )}
              </>
            )}
          </div>
        ))}
        <small>
          {tr(
            run
              ? '勾选参与选优的指标，按顺序比较。门槛使用原单位，允许退步量填 0 表示不能退步。'
              : '按指标原单位设置。空白表示不限，先验收再按优先级排序。规则仅本页有效。',
          )}
        </small>
        {context && draft && !privacy && (
          <div className="lab-bar">
            <label>
              {tr('目标名称')}
              <input
                maxLength={80}
                value={name}
                onChange={(e) => rename(e.target.value)}
                placeholder={tr('例如，保持完成率并减少超限')}
              />
            </label>
            <button
              disabled={context.busy || !context.panel || !name.trim() || !dirty || missingBase}
              onClick={() => context.save(draft)}
            >
              {tr(goal ? '更新目标' : '保存目标')}
            </button>
          </div>
        )}
      </details>
      <p>
        {!hasLimits && <b>{tr('尚未设置验收门槛，仅作排序。')} </b>}
        {tr('前沿模型没有被其他合格候选在所有维度同时赶上且至少一项超过。筛选只改变显示范围。')}
      </p>
      <div className="lab-scroll library-grid">
        <table>
          <thead>
            <tr>
              <th>{tr('实验与保存点')}</th>
              <th>{tr('判定')}</th>
              {[...rules.order, ...ignored].map((i) => (
                <th key={i}>
                  {label(i)}
                  {ignored.includes(i) && <small> · {tr('仅展示')}</small>}
                </th>
              ))}
              <th>n</th>
              <th>{tr('权重清单')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((m) => (
              <tr key={key(m)}>
                <th>
                  <a
                    href={
                      '#/run/' +
                      m.run.id +
                      '/lab' +
                      (m.screen ? '?view=1&plan=' + m.screen.protocol + '&screen=' + m.step : '')
                    }
                  >
                    {modelName(m)} ↗
                  </a>
                </th>
                <td data-result={m.status}>
                  <div className="mobile-score">
                    {rules.order.slice(0, 1).map((i) => (
                      <span key={i}>
                        {label(i)} {metric(m.values[i])}
                      </span>
                    ))}
                    <details>
                      <summary>{tr('全部指标')}</summary>
                      {[...rules.order, ...ignored].map((i) => (
                        <div key={i}>
                          {label(i)} {metric(m.values[i])}
                        </div>
                      ))}
                      n = {m.n}
                    </details>
                    <span>{asset(m.run, m.step)}</span>
                  </div>
                  {verdict(m.status)} {optimal.has(m) && <b>Pareto</b>}
                  {run && leaders.includes(m) && <b>{tr('领先')}</b>}
                  {issues(m) && <small className="rank-issue">{issues(m)}</small>}
                </td>
                {[...rules.order, ...ignored].map((i) => {
                  const current = m.values[i],
                    base = selected?.values[i];
                  const delta = current != null && base != null ? current - base : 0;
                  return (
                    <td key={i}>
                      {metric(current)}
                      {!!delta && (
                        <small className="rank-delta" data-gain={fields[i].lower ? delta < 0 : delta > 0}>
                          Δ {delta > 0 ? '+' : ''}
                          {metric(delta)}
                        </small>
                      )}
                    </td>
                  );
                })}
                <td>{m.n}</td>
                <td>
                  {asset(m.run, m.step)}
                  {m.run.study.keep?.includes(m.step) && ' ★'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <p>{tr('没有符合条件的记录')}</p>}
      {shown.length > limit && (
        <div className="lab-bar">
          <button onClick={() => more(limit + 50)}>
            {tr('显示更多')} · {number(shown.length - limit)}
          </button>
        </div>
      )}
      <small>
        {tr(
          rods
            ? '三杆按严格通过数排名，同分先比较位置与限速前速度超限率之和，再看完成数和保护项通过数。保护项不计入三杆超限率。'
            : group.source === 'paired'
              ? '专项筛选保留平地对照。超限为位置与速度帧数之和，清单状态以最近采集为准。'
              : '导入评分为样本等权均值，仅当前页面可见。',
        )}
      </small>
    </section>
  );
}
