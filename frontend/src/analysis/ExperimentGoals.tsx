import { useEffect, useMemo, useState } from 'react';
import { translate as tr } from '@/lib/i18n';
import { privateText, usePrivacy } from '@/lib/privacy';
import { metric, runLabel } from '@/lib/display';
import { saveStudy, type Study } from './lab';
import {
  cohortKey,
  compareModels,
  goalRules,
  panelDigest,
  type Cohort,
  type Goal,
  type Inventory,
} from './models';
import { ModelRank } from './ModelRank';

function resolveGoal(goal: Goal, panels: Map<string, Cohort>, run: Inventory) {
  const group = panels.get(goal.panel);
  const rules = group && goalRules(group, goal);
  if (!group || !rules)
    return {
      reason:
        goal.source === 'local'
          ? '请重新导入同协议、同样本和同方向的开发集指标'
          : '没有匹配的测评组，请核对协议、样本和指标',
    };
  const { leaders, reason } = compareModels(group, rules, goal.task, goal.baseline, run);
  return { group, rules, reason, leaders, value: leaders[0]?.values[rules.order[0]] };
}

export function ExperimentGoals({
  run,
  groups,
  update,
}: {
  run: Inventory;
  groups: Cohort[];
  update: (study: Study) => void;
}) {
  const privacy = usePrivacy();
  const { study } = run;
  const goals = study.goals || [];
  const [slot, pick] = useState(goals.length ? 0 : -1);
  const [choice, choose] = useState('');
  const [busy, wait] = useState(false);
  const [notice, tell] = useState('');
  const available = useMemo(
    () => groups.filter((g) => g.rows.some((m) => m.run.id === run.id)),
    [groups, run.id],
  );
  const [panels, load] = useState<Map<string, Cohort>>();
  useEffect(() => {
    let active = true;
    Promise.all(available.map(async (g) => [await panelDigest(g), g] as const))
      .then((entries) => {
        if (active) load(new Map(entries));
      })
      .catch(() => {
        if (active) load(new Map());
      });
    return () => {
      active = false;
    };
  }, [available]);
  const results = useMemo(() => (panels ? goals.map((g) => resolveGoal(g, panels, run)) : []), [panels, run]);
  const goal = goals[slot];
  const index = choice
    ? available.findIndex((g) => cohortKey(g) === choice)
    : available.length === 1
      ? 0
      : -1;
  const current = goal ? results[slot]?.group : available[index];
  const panel = [...(panels || [])].find(([, group]) => group === current)?.[0] || '';
  async function save(next?: Goal) {
    if (privacy || busy) return;
    if (
      !next &&
      !window.confirm(tr('删除目标「{0}」？只移除选优规则，保留研究记录和权重。', { 0: goal.name }))
    )
      return;
    if (next && goals.some((g, i) => i !== slot && g.name === next.name)) return tell('本实验已有同名目标');
    const revised = [...goals];
    const index = slot < 0 ? goals.length : slot;
    if (next) revised[index] = next;
    else revised.splice(index, 1);
    wait(true);
    try {
      const saved = await saveStudy(run.id, { revision: study.revision ?? 0, goals: revised });
      update(saved);
      pick(next ? index : revised.length ? 0 : -1);
      tell('已保存至本机监控数据库');
    } catch (e) {
      tell(e instanceof Error && !(e instanceof TypeError) ? e.message : '未保存，请检查连接');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <section className="lab-card experiment-goals">
        <div className="lab-bar">
          <h2>{tr('选优目标')}</h2>
          <a href={'#/run/' + run.id + '/lab?view=1&study=1'}>{tr('研究目标与必测项目')} ↗</a>
          {privacy ? (
            <span>{tr('隐私模式下仅查看')}</span>
          ) : (
            <>
              {goal && (
                <button disabled={busy} onClick={() => save()}>
                  {tr('删除目标')}
                </button>
              )}
              {goals.length > 0 && goals.length < 8 && (
                <button
                  disabled={busy}
                  aria-pressed={!goal}
                  onClick={() => {
                    pick(-1);
                    tell('');
                  }}
                >
                  ＋ {tr('新建目标')}
                </button>
              )}
            </>
          )}
        </div>
        <strong>
          {runLabel(run)} · {privateText(run.name)}
        </strong>
        {study.objective && <p>{privateText(study.objective)}</p>}
        {run.description && (
          <details className="goal-note">
            <summary>
              {tr('实验说明')} · {privateText(run.description).slice(0, 48)}
              {run.description.length > 48 ? '…' : ''}
            </summary>
            <p>{privateText(run.description)}</p>
          </details>
        )}
        {study.baseline && (
          <p>
            {tr('记录中的基线')} · {privateText(study.baseline)}
          </p>
        )}
        {!!study.keep?.length && (
          <p>
            {tr('建议保留的轮次')} · {study.keep.join(' · ')}
          </p>
        )}
        {goals.length > 0 && (
          <div className="lab-bar goal-choices">
            {goals.map((g, i) => {
              const result = results[i];
              const wins = result?.leaders || [];
              return (
                <button
                  key={g.name}
                  disabled={busy}
                  aria-pressed={i === slot}
                  onClick={() => {
                    pick(i);
                    tell('');
                  }}
                >
                  <b>{privateText(g.name)}</b>
                  <span>
                    {privateText(g.task || tr('全部'))} ·{' '}
                    {privateText(g.source === 'local' ? g.metrics[0].name : tr(g.metrics[0].name))}
                    {g.metrics[0].lower ? ' ↓' : ' ↑'}
                    {result?.value != null && ' · ' + metric(result.value)}
                  </span>
                  <span>
                    {result ? tr(result.reason) : '…'}{' '}
                    {wins.length === 1
                      ? ' · ' + wins[0].step
                      : wins.length > 1
                        ? ' · ' + tr('共 {0} 个并列', { 0: wins.length })
                        : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {!goal && (
          <p>
            {tr('为本实验设置指标顺序和不可退步的底线。每个目标独立比较本组保存点，可选其他实验作为基线。')}
          </p>
        )}
        {goal && (
          <small>
            {tr('协议')} · {privateText(goal.protocol)} · {goal.panel.slice(0, 8)}
          </small>
        )}
        {!goal && available.length > 0 && (
          <div className="lab-bar">
            <label>
              {tr('测评组')}
              <select value={index} onChange={(e) => choose(cohortKey(available[+e.target.value]))}>
                <option value={-1} disabled>
                  {tr('选择同协议测评组')}
                </option>
                {available.map((g, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {privateText(g.protocol.slice(0, 14))} ·{' '}
                    {tr(g.source === 'local' ? '本次手动导入' : '开发筛查')} · {g.cases.length} {tr('样本')}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!available.length && (
          <p>{tr('本实验没有可比评分。可先记录研究目标和保留意向，或在下方导入开发集。')}</p>
        )}
        {!!available.length && panels?.size === 0 && (
          <p role="alert">{tr('无法核对样本指纹，请通过 localhost 或 HTTPS 打开。')}</p>
        )}
        {notice && <p role="status">{tr(notice)}</p>}
      </section>
      {current && (
        <ModelRank
          key={JSON.stringify([slot, cohortKey(current), study.revision])}
          group={current}
          context={{ run, goal, panel, rules: results[slot]?.rules, busy, save }}
        />
      )}
    </>
  );
}
