import { AnalysisLink, viewParams } from '@/components/AnalysisLink';
import { Decision } from './DecisionPanel';
import { useState } from 'react';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { number, metric, date } from '@/lib/display';
import { csv, download } from '@/lib/data';
import type { Run } from '@/lib/api';
import type { Lab } from './lab';
import { TargetCheck } from './Study';
import { PairedChanges } from './PairedChanges';
import { stepName as id, trialId, screenRank, type Screens, type ScreenTrial } from './paired';

function violation(e: ScreenTrial, axis: 'q' | 'v') {
  const x = e[axis];
  if (!x) return '—';
  if (!x.frames) return '0';
  const parts = [x.frames * 5 + ' ms'];
  if (x.peak_deg != null) parts.push(metric(x.peak_deg) + '°');
  if (x.peak_speed_pct != null) parts.push(metric(x.peak_speed_pct) + '%');
  if (x.peak != null) parts.push(metric(x.peak) + (axis === 'q' ? ' rad' : ' rad/s'));
  if (x.longest != null) parts.push(tr('最长') + ' ' + x.longest * 5 + ' ms');
  parts.push(x.joints?.join(', ') || tr('未记录关节明细'));
  return parts.join(' · ');
}

function frameRate(count?: number, rate?: number) {
  return number(count) + (rate == null ? '' : ' · ' + number(rate, 3) + '%');
}

export function ScreenBoard({
  screens,
  steps,
  lab,
  run,
}: {
  screens: Screens;
  steps: number[];
  lab: Lab;
  run: Run;
}) {
  const protocols = [
    ...new Set(Object.values(screens).flatMap((x) => ('protocol' in x ? [x.protocol] : []))),
  ];
  const [choice, pick] = useState(() => viewParams().get('plan'));
  const [selected, focus] = useState(() => viewParams().get('screen'));
  const step = selected != null && /^\d{1,9}$/.test(selected) ? Number(selected) : undefined;
  const target = step == null ? undefined : screens[step];
  const protocol = choice ?? (target && 'protocol' in target ? target.protocol : protocols[0]);
  const rows = screenRank(screens, protocol);
  const current = selected == null ? rows[0] : rows.find((r) => r.update === step);
  const rods = !!current?.rods;
  const linked = choice != null || selected != null;
  const missing = steps.filter((step) => !Object.hasOwnProperty.call(screens, String(step)));
  const problems = Object.entries(screens).filter(([, x]) => 'state' in x);
  const targets = lab.study?.targets || lab.suggested_targets || [];
  const counts = new Map<string, number>();
  for (const e of current?.episodes || []) counts.set(e.terrain, (counts.get(e.terrain) || 0) + 1);
  const absent = targets.filter((key) => !counts.has(key));
  const latest = rows.reduce((a, b) => (b.update > a.update ? b : a), rows[0]);
  const base =
    latest === rows[0]
      ? [...rows].filter((r) => latest.update - r.update >= 2).sort((a, b) => b.update - a.update)[0]
      : rows[0];
  const signed = (v: number) => (v > 0 ? '+' : '') + number(v);
  const delta = (axis: 'q' | 'v' | 'clean') =>
    base[axis] == null || latest[axis] == null ? '—' : signed(latest[axis]! - base[axis]!);
  const detail = base
    ? [
        tr('位置') + ' ' + delta('q'),
        tr('速度') + ' ' + delta('v'),
        tr('无碰撞') + ' ' + delta('clean'),
      ].join(' · ')
    : '';
  const caution = absent.length
    ? '目标项目未覆盖，先补测'
    : base &&
        latest.wins === base.wins &&
        (latest.rods && base.rods
          ? latest.rods.q! > base.rods.q! || latest.rods.v! > base.rods.v!
          : latest.q! > base.q! || latest.v! > base.v!)
      ? '通行持平但超限增加，先复测'
      : undefined;
  function save() {
    const table: unknown[][] = [
      [
        'checkpoint',
        'protocol',
        'plan_sha256',
        'checkpoint_sha256',
        'passed',
        'obstacles',
        'flat_passed',
        'flat',
        'q_frames',
        'v_frames',
        'clean',
        'status',
        ...(rods ? ['complete', 'protection_pass', 'protection_total', 'q_rate_pct', 'v_rate_pct'] : []),
      ],
    ];
    for (const r of rows)
      table.push([
        id(r.update),
        protocol,
        r.plan,
        r.checkpoint,
        r.wins,
        r.total,
        r.control,
        r.controls,
        r.q,
        r.v,
        r.clean,
        r.status,
        ...(r.rods ? [r.rods.complete, r.rods.retained, r.rods.total, r.rods.q, r.rods.v] : []),
      ]);
    download('screen.csv', csv(table), 'text/csv');
  }
  return (
    <section className="lab-card screen-board">
      <div className="lab-bar">
        <h2>{tr('专项保存点排行')}</h2>
        <span>
          {tr('开发筛查')} · {rows.length}　{tr('权重清单')} · {steps.length}
        </span>
        {current && protocols.length > 1 && (
          <label>
            {tr('协议')}
            <select
              value={protocol}
              onChange={(e) => {
                pick(e.target.value);
                focus(null);
              }}
            >
              {protocols.map((k) => (
                <option key={k} value={k}>
                  {k.slice(0, 12)}
                </option>
              ))}
            </select>
          </label>
        )}
        {current && <a href={'#/models?view=1&plan=' + protocol}>{tr('跨实验模型库')} ↗</a>}
        {current && <AnalysisLink fields={{ plan: protocol, screen: current.update }} />}
        {current && <button onClick={save}>{tr('导出排行')}</button>}
      </div>
      {!current &&
        (linked ? (
          <p role="alert">
            {tr('未找到链接指定的协议或保存点')}
            {step != null && ' · ' + id(step)}
            {' · '}
            <a href={'#/run/' + run.id + '/lab'}>{tr('查看此实验的可用测评')}</a>
          </p>
        ) : (
          <p>{tr('暂无通过校验的测评')}</p>
        ))}
      {current && (
        <>
          <p>
            {!!lab.study?.goals?.length && <b>{tr('本页使用协议默认顺序，实验目标单独排名。')} </b>}
            {tr(
              rods
                ? '三杆按严格通过数排名，同分先比较位置与限速前速度超限率之和，再看完成数和保护项通过数。保护项不计入三杆超限率。'
                : rows.every((r) => r.q == null && r.v == null)
                  ? '未采集限位数据，默认仅比较通行与无碰撞记录，不能判定零超限。'
                  : '同协议先比越障完成数，再看平地对照、位置与速度超限帧数之和，最后比较无碰撞完成数。超限统计包含平地，各轴分别按 5 ms 物理帧计数。',
            )}
          </p>
          <TargetCheck targets={targets} counts={counts} hint={!lab.study?.targets} />
          <Decision
            context={{
              lab,
              protocol,
              runId: run.id,
              spacing: 2,
              metric: tr(rods ? '三杆严格通过' : '越障完成'),
              detail,
              extra: detail + '\n\n' + tr('当前方案未覆盖') + ' · ' + (absent.join(', ') || '—'),
            }}
            caution={caution}
            saved={[...steps, ...problems.map(([k]) => Number(k)).filter(Number.isFinite)]}
            rows={rows.map((r) => ({
              step: r.update,
              name: id(r.update),
              criteria: r.criteria,
              summary: [
                r.wins + '/' + r.total,
                r.rods
                  ? tr('保护项通过') + ' ' + r.rods.retained + '/' + r.rods.total
                  : r.controls
                    ? tr('平地') + ' ' + r.control + '/' + r.controls
                    : '',
                tr('超限帧') + ' ' + number(r.q) + ' / ' + number(r.v),
              ]
                .filter(Boolean)
                .join(' · '),
              cases: r.episodes.map((e) => ({
                id: trialId(e),
                label: [
                  e.terrain + ' LV' + e.level,
                  e.speed + ' m/s',
                  e.column == null ? '' : tr('列') + ' ' + e.column,
                  'Seed ' + e.seed,
                ]
                  .filter(Boolean)
                  .join(' · '),
                value: Number(e.success),
                reason: e.success ? '' : e.reason,
              })),
            }))}
          />
          <PairedChanges rows={rows} base={base} key={protocol} />
          <div className="lab-scroll eval-grid">
            <table>
              <thead>
                <tr>
                  {[
                    '保存点',
                    ...(rods ? ['三杆严格通过', '三杆完成', '保护项通过'] : ['越障完成', '平地对照']),
                    '位置超限帧',
                    '速度超限帧',
                    '无碰撞完成',
                    '筛查结论',
                    '权重清单',
                  ].map((t) => (
                    <th key={t}>{tr(t)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.update} className={current === r ? 'chosen' : ''}>
                    <th scope="row">
                      <button aria-pressed={current === r} onClick={() => focus(String(r.update))}>
                        {id(r.update)}
                      </button>
                    </th>
                    <td>
                      {r.wins} / {r.total}
                    </td>
                    {r.rods ? (
                      <>
                        <td>
                          {r.rods.complete} / {r.total}
                        </td>
                        <td>
                          {r.rods.retained} / {r.rods.total}
                        </td>
                      </>
                    ) : (
                      <td>{r.controls ? r.control + ' / ' + r.controls : '—'}</td>
                    )}
                    <td>{frameRate(r.q, r.rods?.q)}</td>
                    <td>{frameRate(r.v, r.rods?.v)}</td>
                    <td>
                      {r.clean} / {r.total}
                    </td>
                    <td data-result={r.status}>{tr(r.status)}</td>
                    <td>
                      {tr(
                        r.reference
                          ? '对照或临时权重'
                          : !run.present || run.status === 'offline'
                            ? '历史清单'
                            : steps.includes(r.update)
                              ? '清单可见'
                              : '未列出',
                      )}
                      {lab.study?.keep?.includes(r.update) ? ' · ' + tr('建议保留') : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            {tr('仅覆盖当前方案所列场景，不能据此确认全难度或真机达标。速度取限速前读数，位置取实际关节角。')}{' '}
            · {tr('最新记录')} {date(Math.max(...rows.map((r) => r.recorded)))}
          </p>
          {[current.episodes, current.protection].map(
            (episodes, group) =>
              episodes && (
                <details key={group}>
                  <summary>
                    {id(current.update)} · {tr(group ? '保护项逐回合证据' : '逐回合证据')} · {episodes.length}
                  </summary>
                  <p>
                    {tr('协议')} {protocol.slice(0, 12)} · PLAN {current.plan} · SHA256 {current.checkpoint}
                  </p>
                  <div className="lab-scroll eval-grid">
                    <table>
                      <thead>
                        <tr>
                          {[
                            '地形',
                            'LV',
                            'm/s',
                            'Seed',
                            ...(rods && !group ? ['三杆严格通过'] : []),
                            '完成',
                            '无碰撞',
                            '位置超限',
                            '速度超限',
                            '原因',
                          ].map((t) => (
                            <th key={t}>{tr(t)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {episodes.map((e, i) => (
                          <tr key={i}>
                            {[
                              e.terrain,
                              e.level,
                              e.speed,
                              e.seed,
                              ...(rods && !group ? [+e.success] : []),
                              +(e.complete ?? e.success),
                              +e.clean,
                              violation(e, 'q'),
                              violation(e, 'v'),
                              e.reason,
                            ].map((v, j) => (
                              <td key={j}>{privateText(v)}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ),
          )}
        </>
      )}
      {(!!missing.length || !!problems.length) && (
        <details>
          <summary>
            {tr('待核对的保存点')} · {missing.length + problems.length}
          </summary>
          {problems.map(([k, x]) => (
            <p key={k}>
              {k === 'archive' ? tr('历史归档') : 'u' + k} ·{' '}
              {tr('state' in x && x.state === 'pending' ? '尚无完整结果' : '记录校验未通过')}
            </p>
          ))}
          {!!missing.length && (
            <p>
              {tr('未收录')} · {missing.map(id).join(' · ')}
            </p>
          )}
        </details>
      )}
    </section>
  );
}
