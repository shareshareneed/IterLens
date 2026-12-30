import { useState } from 'react';
import type { Run } from '@/lib/api';
import { download } from '@/lib/data';
import { type Lab } from './lab';
import { studyNotes, TargetCheck } from './Study';
import { duration } from '@/lib/metrics';
import { metric, number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { budget, readScores, review, type Observation } from './decisions';

export function Budget({ run, pace }: { run: Run; pace?: Lab['pace'] }) {
  const [extra, setExtra] = useState('');
  const [manual, setManual] = useState('');
  const meta = run.metadata;
  const current = meta?.iteration;
  const target = meta?.total_iterations;
  const aligned = pace && current != null && Math.abs(pace.step - current) <= 3;
  const logged = meta?.iteration_seconds && meta.iteration_seconds > 0 &&
    (meta.iteration_timing_step == null || current == null || Math.abs(meta.iteration_timing_step - current) <= 3);
  const measured = logged ? meta.iteration_seconds : aligned ? pace.seconds : undefined;
  const seconds = manual ? +manual : measured;
  const result = budget(+extra, seconds, target, current);
  return (
    <section className="lab-card budget">
      <div className="lab-bar">
        <h2>{tr('追加预算试算')}</h2>
        <span>
          {tr('当前轮次')} {number(current)} / {number(target)}
        </span>
        <label>
          {tr('追加轮次')}
          <input
            type="number"
            min="1"
            step="1"
            value={extra}
            placeholder="—"
            onChange={(e) => setExtra(e.target.value)}
          />
        </label>
        <label>
          {tr('秒 / 轮')}
          <input
            type="number"
            min="0"
            step="any"
            value={manual}
            placeholder={measured ? metric(measured) : tr('手动填写')}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <span>
          {tr(manual ? '手动估计' : logged ? '运行记录' : aligned ? '最近 100 个记录间隔' : '缺少对齐的计时')}
        </span>
      </div>
      <div role="status">
        {result ? (
          <dl className="decision-facts">
            <div>
              <dt>{tr('新计划总轮次')}</dt>
              <dd>{number(result.total)}</dd>
            </div>
            <div>
              <dt>{tr('新增耗时')}</dt>
              <dd>{duration(result.extraTime)}</dd>
            </div>
            <div>
              <dt>{tr('原计划剩余耗时')}</dt>
              <dd>{duration(result.originalTime)}</dd>
            </div>
            <div>
              <dt>{tr('含追加的剩余耗时')}</dt>
              <dd>{duration(result.remainingTime)}</dd>
            </div>
          </dl>
        ) : (
          extra && tr('请输入正整数轮次')
        )}
        {result && !result.total && <p>{tr('原目标缺失或与当前进度冲突，仅估算新增耗时。')}</p>}
        {manual && +manual <= 0 && <p>{tr('每轮耗时必须大于零。')}</p>}
      </div>
      <small>{tr('从原计划上限追加，按匀速估算，不含排队和测评。仅供分析，不会改动训练。')}</small>
    </section>
  );
}

export function Decision(props: Parameters<typeof DecisionDetails>[0]) {
  const [open, toggle] = useState(false);
  if (!props.rows.length) return null;
  return (
    <details className="decision" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{tr('查看开发集排名与变化依据')}</summary>
      {open && <DecisionDetails {...props} />}
    </details>
  );
}

function DecisionDetails({
  rows,
  saved,
  caution,
  minimize = false,
  context,
}: {
  rows: Observation[];
  saved: number[];
  caution?: string;
  minimize?: boolean;
  context?: {
    lab: Lab;
    protocol: string;
    runId: string;
    spacing?: number;
    metric: string;
    extra?: string;
    detail?: string;
  };
}) {
  const [all, expand] = useState(false);
  const result = review(rows, saved, caution, context?.spacing);
  const { best, latest, recent, base, paired, losses, gains, advice, newest } = result;
  const changes = [...losses, ...gains];
  const sign = minimize ? -1 : 1;
  return (
    <>
      <dl className="decision-facts">
        <div>
          <dt>{tr(rows.length > 1 ? '开发集领先' : '仅有一个保存点')}</dt>
          <dd>{privateText(best.name)}</dd>
          <small>{privateText(best.summary)}</small>
        </div>
        <div>
          <dt>{tr('最新已测')}</dt>
          <dd>{privateText(latest.name)}</dd>
          <small>{privateText(latest.summary)}</small>
        </div>
        <div>
          <dt>{base ? tr('最新对比 {0}', { 0: base.name }) : tr('配对变化')}</dt>
          <dd>{paired ? tr('{0} 项下降 · {1} 项提升', { 0: losses.length, 1: gains.length }) : '—'}</dd>
          <small>
            {paired
              ? (context?.spacing === 2 ? tr('仅通行结果') + ' · ' : '') +
                tr('相同样本 {0} 项', { 0: latest.cases.length })
              : tr('缺少可配对结果')}
          </small>
          {context?.detail && <div className="axis-delta">{context.detail}</div>}
        </div>
        <div>
          <dt>{tr('追加预算判断')}</dt>
          <dd>{tr(advice)}</dd>
          {newest > latest.step && (
            <small>
              {tr('最新发现')} · {number(newest)}
            </small>
          )}
        </div>
      </dl>
      {recent.length > 1 && (
        <p className="muted">
          {tr('近期实测')}　{recent.map((r) => privateText(r.name + ' · ' + r.summary)).join('　→　')}
        </p>
      )}
      <Trend result={result} context={context} sign={sign} />
      {changes.length > 0 && (
        <div className="change-list">
          {(all ? changes : changes.slice(0, 4)).map((c) => (
            <p key={c.id}>
              <b data-result={c.value < c.from ? '退化' : '提升'}>{tr(c.value < c.from ? '下降' : '提升')}</b>
              {privateText(c.label)} · {metric(sign * c.from)} → {metric(sign * c.value)}{' '}
              {privateText(c.reason || '')}
            </p>
          ))}
          {changes.length > 4 && (
            <div className="lab-bar">
              <button aria-expanded={all} onClick={() => expand(!all)}>
                {all ? tr('收起') : tr('查看全部变化')} · {changes.length}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function Scores({
  data,
  saved,
  lab,
  runId,
}: {
  data: ReturnType<typeof readScores>;
  saved: number[];
  lab: Lab;
  runId: string;
}) {
  const { metric: name, protocol, minimize, test, rows } = data;
  const targets = lab.study?.targets || [];
  const counts = new Map(rows[0].cases.map((c) => [c.id, 1]));
  counts.set(name, rows[0].cases.length);
  return (
    <>
      <p className="verdict">
        {privateText(name)} · {tr(minimize ? '越低越好' : '越高越好')} · {privateText(protocol)} ·{' '}
        {tr(test ? '独立测试' : '开发筛选')}
      </p>
      <TargetCheck targets={targets} counts={counts} hint={false} />
      {test ? (
        <p>{tr('独立测试仅供确认，不参与选优或追加预算判断。')}</p>
      ) : (
        <Decision
          rows={rows.map((r) => ({ ...r, summary: metric(r.value) }))}
          saved={saved}
          minimize={minimize}
          context={{ lab, runId, protocol, metric: name }}
          caution={
            targets.some((k) => !counts.has(k))
              ? '目标项目未覆盖，先补测'
              : rows[0].cases.length < 2
                ? '每轮仅有一个样本，先扩大测评覆盖'
                : undefined
          }
        />
      )}
      <div className="lab-scroll eval-grid">
        <table>
          <thead>
            <tr>
              {['保存点', '样本数', '等权均值'].map((k) => (
                <th key={k}>{tr(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.step}>
                <th scope="row">{r.name}</th>
                <td>{r.cases.length}</td>
                <td>{metric(r.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>{tr('按相同样本逐项比较，变化为观测差值，未检验统计显著性。')}</small>
    </>
  );
}

function Trend({
  result,
  context,
  sign,
}: {
  result: ReturnType<typeof review>;
  context?: React.ComponentProps<typeof Decision>['context'];
  sign: number;
}) {
  const { windows, latest, best, advice, samples, firstBest, base, losses, gains } = result;
  const [show, open] = useState(false);
  const [devices, gpus] = useState('');
  const [seconds, pace] = useState('');
  const span = firstBest ? latest.step - firstBest.step : null;
  const start = base ? Math.min(base.step, latest.step) : latest.step;
  const events = [
    ...(context?.lab.changes || [])
      .filter((c) => c.step != null && c.step > start && c.step <= latest.step)
      .map((c) => tr('配置快照') + ' v' + c.version + ' · ≈ ' + c.step),
    ...(context?.lab.gaps || [])
      .filter((g) => g.step > start && g.step <= latest.step)
      .map((g) => tr('日志间隔') + ' · ' + g.step + ' · ' + duration(g.seconds)),
  ];
  function report() {
    if (!context) return;
    const lines = [
      '# ' + tr('模型评审报告'),
      'Run ' + context.runId + ' · ' + tr('协议') + ' ' + privateText(context.protocol),
      tr('开发集领先') + ' · ' + best.name + ' · ' + best.summary,
      tr('最新已测') + ' · ' + latest.name + ' · ' + latest.summary,
      tr('追加预算判断') + ' · ' + tr(advice),
      tr('比较基准') + ' · ' + (base?.name || '—'),
      context.extra || '',
      ...windows.map(
        (w) =>
          w.size +
          ' · ' +
          (w.sufficient
            ? w.first.name + ' → ' + latest.name + ' · ' + w.first.summary + ' → ' + latest.summary
            : tr('证据不足')),
      ),
      ...events,
      ...[...losses, ...gains].map(
        (c) =>
          privateText(c.label) +
          ' · ' +
          metric(sign * c.from) +
          ' → ' +
          metric(sign * c.value) +
          ' ' +
          privateText(c.reason || ''),
      ),
    ];
    if (context.lab.study) lines.push(studyNotes(context.lab.study));
    download(
      'review-' + context.runId + '.md',
      lines.map((v) => privateText(v)).join('\n\n'),
      'text/markdown',
    );
  }
  return (
    <div className="trend">
      <div className="lab-bar">
        <button aria-expanded={show} onClick={() => open(!show)}>
          {show ? '▾ ' : '▸ '}
          {tr('训练收益与收敛')}
        </button>
        <span>
          {tr('有效测评点')} {samples.length} · {tr('距首次达到当前最优')} {number(span)} {tr('轮')}
        </span>
        {context && <button onClick={report}>{tr('导出评审报告')}</button>}
      </div>
      {!!events.length && (
        <p>
          {tr('对比区间有记录变化，需核对影响')} · {events.slice(-3).join(' · ')}
        </p>
      )}
      {show && (
        <>
          <div className="lab-bar">
            <label>
              {tr('参与 GPU 数')}
              <input min="1" type="number" value={devices} onChange={(e) => gpus(e.target.value)} />
            </label>
            <label>
              {tr('窗口平均秒 / 轮')}
              <input
                min="0"
                step="any"
                type="number"
                value={seconds}
                onChange={(e) => pace(e.target.value)}
              />
            </label>
            <small>{tr('按手填的平均用时估算主指标变化，未提供时留空。')}</small>
          </div>
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  {['窗口', '实际跨度', '有效测评点', '起点 → 当前', '主指标变化', '改善量 / GPU·h'].map(
                    (k) => (
                      <th key={k}>{tr(k)}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {windows.map((w) => {
                  const delta = w.delta[0];
                  const hours =
                    Number.isSafeInteger(+devices) && +devices > 0 && +seconds > 0
                      ? (w.span * +devices * +seconds) / 3600
                      : 0;
                  return (
                    <tr key={w.size}>
                      <th>{number(w.size)}</th>
                      <td>{number(w.span)}</td>
                      <td>{w.count}</td>
                      <td>
                        {w.sufficient
                          ? privateText(w.first.summary + ' → ' + latest.summary)
                          : tr('证据不足')}
                      </td>
                      <td>{delta == null ? '—' : metric(delta * sign)}</td>
                      <td>
                        {hours > 0 && delta != null && Number.isFinite(delta / hours)
                          ? metric(delta / hours)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <small>
            {context?.metric} · {tr('窗口至少三点，实际跨度需覆盖 80%。端点差值仅描述已测变化。')}
            {context?.spacing === 2 ? ' ' + tr('相邻一轮的保存点只计较新点。') : ''}
          </small>
        </>
      )}
    </div>
  );
}
