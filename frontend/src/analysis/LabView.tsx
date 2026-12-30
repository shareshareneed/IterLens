import { lazy, useState } from 'react';
import { viewParams } from '@/components/AnalysisLink';
import type { Run } from '@/lib/api';
import { privateText, privateJSON } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { date, number, runLabel, stateLabel } from '@/lib/display';
import { RunHeader } from '@/runs/RunHeader';
import { csv, download } from '@/lib/data';
import { stepName, type Screen } from './paired';
import { Selection } from './Selection';
import { useLab, evidenceVersion, type Lab } from './lab';
import { ResearchRecord, TargetCheck } from './Study';
import { Budget } from './DecisionPanel';
import { Evaluations } from './Evaluations';

const ScreenBoard = lazy(() => import('./ScreenBoard').then((m) => ({ default: m.ScreenBoard })));

export default function LabView({ run }: { run: Run }) {
  const [rev, refresh] = useState(0);
  const view = viewParams();
  const [tab, setTab] = useState(view.get('study') === '1' ? 'study' : 'evaluation');
  const tracking = tab === 'budget' || tab === 'history';
  const { data, error } = useLab(run.id, rev + evidenceVersion(run) + (tracking ? run.data_version : ''));
  const [advanced, expand] = useState(view.has('plan') || view.has('screen'));
  const steps = run.metadata?.checkpoint_steps || [];
  const screens = Object.values(data?.screens || {});
  const measured = screens
    .filter((s): s is Screen => 'protocol' in s && !s.reference)
    .sort((a, b) => b.update - a.update);
  const covered = new Set(measured.map((s) => s.update));
  const recent = measured.slice(0, 5);
  const mixed = new Set(recent.map((s) => s.protocol)).size > 1;
  const pending = screens.filter((s) => 'state' in s && s.state === 'pending').length;
  const invalid = screens.filter((s) => 'state' in s && s.state === 'invalid').length;
  return (
    <>
      <RunHeader run={run} />
      <div className="lab-bar lab-actions">
        {Object.entries({
          evaluation: '测评结果',
          study: '研究记录',
          history: '训练历史',
          budget: '预算试算',
        }).map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {tr(label)}
          </button>
        ))}
        <button onClick={() => refresh(rev + 1)}>{tr('刷新实验记录')}</button>
      </div>
      {(error || data?.warning) && <p role="alert">{privateText(error || data?.warning || '')}</p>}
      <div hidden={tab !== 'budget'}>
        <Budget run={run} pace={data?.pace} />
      </div>
      {data && (
        <>
          <div hidden={tab !== 'study'}>
            <ResearchRecord run={run} lab={data} reload={() => refresh((n) => n + 1)} />
          </div>
          {tab === 'history' && <History run={run} data={data} />}
          <div hidden={tab !== 'evaluation'}>
            <Selection run={run} revision={rev} />
            {(screens.length > 0 || advanced) && (
              <section className="lab-card recent-screens">
                <div className="lab-bar">
                  <h2>{tr('最近开发筛查')}</h2>
                  {!!steps.length && (
                    <span>
                      {tr('清单中 {0} / {1} 个保存点已测', {
                        0: steps.filter((n) => covered.has(n)).length,
                        1: steps.length,
                      })}
                    </span>
                  )}
                  <button aria-expanded={advanced} onClick={() => expand(!advanced)}>
                    {tr(advanced ? '收起专项分析' : '专项分析与排行')}
                  </button>
                </div>
                {!!pending && <p role="status">{tr('{0} 份记录待补全', { 0: pending })}</p>}
                {!!invalid && <p role="alert">{tr('{0} 份记录未通过校验', { 0: invalid })}</p>}
                {!advanced && !recent.length && !invalid && !pending && <p>{tr('暂无匹配的测评记录')}</p>}
                {!advanced && !!measured.length && (
                  <div className="lab-scroll">
                    <table>
                      <thead>
                        <tr>
                          {['保存点', '通过回合 / 总回合', ...(mixed ? ['协议'] : []), '记录时间'].map(
                            (key) => (
                              <th key={key}>{tr(key)}</th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {recent.map((s) => (
                          <tr key={s.update}>
                            <th scope="row">
                              <a href={'#/run/' + run.id + '/lab?view=1&screen=' + s.update}>
                                {stepName(s.update)}
                              </a>
                            </th>
                            <td>
                              {s.episodes.filter((e) => e.success).length} / {s.episodes.length}
                            </td>
                            {mixed && (
                              <td title={privateText(s.protocol)}>{privateText(s.protocol).slice(0, 12)}</td>
                            )}
                            <td>{s.recorded ? date(s.recorded) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
            {advanced && <ScreenBoard screens={data.screens || {}} steps={steps} lab={data} run={run} />}
            {!screens.length &&
              !data.episodes?.length &&
              !data.scores &&
              !!(data.study?.targets?.length || data.suggested_targets?.length) && (
                <TargetCheck
                  targets={data.study?.targets || data.suggested_targets || []}
                  counts={new Map()}
                  hint={!data.study?.targets}
                />
              )}
            <Evaluations lab={data} run={run} />
          </div>
        </>
      )}
    </>
  );
}

function History({ run, data }: { run: Run; data: Lab }) {
  const r = data.resume;
  const events = [
    ...(r?.time ? [{ time: r.time, text: tr('恢复清单') + ' · u' + r.completed_updates }] : []),
    ...(run.origin ? [{ time: run.origin.time, text: tr('主指标首条日志') + ' · u' + run.origin.step }] : []),
    ...(data?.changes || []).map((c) => ({
      time: c.time,
      text:
        tr('配置快照') +
        ' v' +
        c.version +
        (c.step != null ? ' · ≈ u' + c.step : '') +
        ' ' +
        c.fields.join(' · '),
    })),
    ...(data?.gaps || []).map((g) => ({
      time: g.time,
      text: tr('主指标记录间隔超 10 分钟') + ' · u' + g.step + ' · ' + number(g.seconds / 60, 1) + ' min',
    })),
    ...(run.state_time
      ? [
          {
            time: run.state_time,
            text: tr('运行时读取') + ' · ' + stateLabel(run) + ' ' + (run.state_detail || ''),
          },
        ]
      : []),
    ...(run.last_event_time
      ? [{ time: run.last_event_time, text: tr('日志最后写入') + ' · ' + stateLabel(run) }]
      : []),
  ].sort((a, b) => a.time - b.time);
  return (
    <>
      <section className="lab-card">
        <h2>{tr('实验继承')}</h2>
        <nav aria-label={tr('实验演化图')} className="lineage">
          {data.unresolved && <span className="unknown">{tr('上游目录未唯一匹配，仅有恢复清单')}</span>}
          {[...data.parents].reverse().map((p) => (
            <div key={p.id} className="ancestor">
              <a href={'#/run/' + p.id + '/lab'} title={privateText(p.path)}>
                {runLabel(p)} · u{p.step ?? '—'}
              </a>
              {data.branches
                ?.filter((child) => child.parent === p.id)
                .map((child) => (
                  <a key={child.id} className="fork" href={'#/run/' + child.id + '/lab'}>
                    u{child.step ?? '—'} · {runLabel(child)}
                  </a>
                ))}
            </div>
          ))}
          <div className="current-stage">
            <strong>{runLabel(run)}</strong> · {stateLabel(run)}
          </div>
          {data.branches
            ?.filter((child) => child.parent === run.id)
            .map((child) => (
              <a key={child.id} className="fork" href={'#/run/' + child.id + '/lab'}>
                u{child.step ?? '—'} · {runLabel(child)}
              </a>
            ))}
        </nav>
        {data.parents.length > 0 && (
          <a
            className="compare-parent"
            href={'#/compare?view=1&align=relative&run=' + data.parents[0].id + '&run=' + run.id}
          >
            {tr('与父阶段对比曲线及配置')} ↗
          </a>
        )}
        {!data.parents.length && !data.unresolved && !data.branches?.length && (
          <p>{tr('没有可核验的阶段连线')}</p>
        )}
        <details>
          <summary>{tr('保存点与恢复信息')}</summary>
          <div className="facts">
            {[
              [tr('实验备注'), run.note?.text],
              [tr('课程说明'), run.curriculum?.note],
              [
                tr('日志推断'),
                [run.metadata?.simulator, run.metadata?.framework].filter(Boolean).join(' / '),
              ],
              ['RESUME.json', r?.checkpoint],
              ['Solver · SHA256', r && [r.solver, r.sha256].filter(Boolean).join(' · ')],
              [
                tr('已完成更新 / 优化器调用'),
                r && [r.completed_updates, r.optimizer_calls].filter((v) => v != null).join(' / '),
              ],
              [tr('保存点文件编号'), run.metadata?.checkpoint_steps?.join(', ')],
            ]
              .filter(([, v]) => !!v)
              .map(([key, v]) => (
                <div key={key}>
                  <small>{key}</small>
                  <span>{privateText(v || '—')}</span>
                </div>
              ))}
          </div>
          <p className="muted">
            {tr('继承关系依据恢复清单和唯一匹配的目录。未打开模型权重，网络参数继承范围与实际文件哈希待核。')}
          </p>
        </details>
        {data.differences && (
          <details>
            <summary>
              {tr('父实验配置差异')} · {Object.keys(data.differences).length}
            </summary>
            <p>{tr('仅对比双方清单共有字段。参考轨迹以 AMP 哈希为准。')}</p>
            <div className="lab-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tr('配置项')}</th>
                    <th>{tr('父实验')}</th>
                    <th>{tr('当前实验')}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.differences).map(([k, v]) => (
                    <tr key={k}>
                      <th>{privateText(k)}</th>
                      {v.map((x, i) => (
                        <td key={i}>
                          <pre>{privateJSON(x)}</pre>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {data.parameters && (
          <details>
            <summary>
              {data.source} · {tr('训练配置')}
            </summary>
            <pre>{privateJSON(data.parameters)}</pre>
          </details>
        )}
      </section>
      <section className="lab-card">
        <div className="lab-bar">
          <h2>{tr('训练时间线')}</h2>
          <a href={'#/run/' + run.id + '/config'}>{tr('配置历史与差异')} →</a>
          <button
            onClick={() =>
              download(
                'timeline.csv',
                csv([['time', 'event'], ...events.map((e) => [date(e.time), e.text])]),
                'text/csv',
              )
            }
          >
            {tr('导出时间线')}
          </button>
        </div>
        <ol className="time-list">
          {events.map((e, i) => (
            <li key={i}>
              <time>{date(e.time)}</time>
              {privateText(e.text)}
            </li>
          ))}
        </ol>
        <p className="muted">
          {tr(
            '仅检查最近 5 万条主指标记录，最多显示 50 个间隔。长间隔不证明进程中断。配置时间按采集快照，邻近 Step 为估计值。',
          )}
        </p>
      </section>
    </>
  );
}
