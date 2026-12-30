import { useEffect, useMemo, useRef, useState } from 'react';
import { AnalysisLink, viewNumber, viewParams } from '@/components/AnalysisLink';
import { number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';

import { Decision } from './DecisionPanel';
import { TargetCheck } from './Study';
import { coverage, rank, scene } from './evaluation';
import { csv, download } from '@/lib/data';
import { type Episode, type Lab } from './lab';

import { CoverageMatrix } from './CoverageMatrix';
const unique = (list: string[]) => [...new Set(list)].sort();
const pct = (v?: number) => (v == null ? '—' : number(100 * v, 2) + '%');
export function Results({
  episodes,
  steps,
  local,
  lab,
  runId,
}: {
  episodes: Episode[];
  steps: number[];
  local: boolean;
  lab: Lab;
  runId: string;
}) {
  const view = local ? new URLSearchParams() : viewParams();
  const from = (key: string) => view.get(key) || '';
  const scores = useRef<HTMLDivElement>(null);
  const choices = unique(episodes.map((e) => e.protocol));
  const [chosen, change] = useState(() => from('protocol') || choices[0]);
  const protocol = choices.includes(chosen) ? chosen : choices[0];
  const set = useMemo(() => episodes.filter((e) => e.protocol === protocol), [episodes, protocol]);
  const splits = unique(set.map((e) => e.split));
  const [split, pick] = useState(() => from('split'));
  const active = splits.includes(split) ? split : splits.includes('test') ? 'test' : splits[0];
  const pool = useMemo(() => set.filter((e) => e.split === active), [set, active]);
  const terrains = unique(pool.map((e) => e.terrain));
  const [terrain, filter] = useState(() => from('terrain'));
  const [speed, pace] = useState(() => from('speed'));
  const [level, difficulty] = useState(() => from('level'));
  const [base, select] = useState(() => from('base'));
  const [guard, protect] = useState(() => from('guard'));
  const [tolerance, allow] = useState(() => (local ? 0 : viewNumber('tolerance', 0)));
  const [minimum, atLeast] = useState(() => (local ? 10 : Math.floor(viewNumber('minimum', 10, 1, 50000))));
  const [goal, setGoal] = useState(() => (from('goal') ? String(viewNumber('goal', 0)) : ''));
  const threshold = goal === '' ? undefined : +goal;
  const [clean, metric] = useState(() => from('clean') === 'true');
  const [model, inspect] = useState(() => from('model'));
  const [file, attach] = useState<File>();
  const [url, play] = useState('');
  useEffect(() => {
    const u = file ? URL.createObjectURL(file) : '';
    play(u);
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [file]);
  const rows = useMemo(
    () =>
      pool.filter(
        (e) =>
          (!terrain || e.terrain === terrain || e.terrain === guard) &&
          (!speed || String(e.speed) === speed) &&
          (!level || String(e.level) === level),
      ),
    [pool, terrain, guard, speed, level],
  );
  const models = unique(rows.filter((e) => !terrain || e.terrain === terrain).map((e) => e.model));
  const baseline = models.includes(base) ? base : models[0];
  const ranked = useMemo(() => {
    const sorted = rank(rows, baseline, clean, guard, tolerance, minimum, terrain, threshold).filter(
      (x) => x.items.length > 0,
    );
    if (active === 'test')
      sorted.sort((a, b) => a.model.localeCompare(b.model, undefined, { numeric: true }));
    return sorted;
  }, [rows, baseline, clean, guard, tolerance, minimum, terrain, threshold, active]);
  const matrix = useMemo(
    () => coverage(set, steps, baseline, clean, minimum, tolerance, level, speed, terrain, threshold),
    [set, steps, baseline, clean, minimum, tolerance, level, speed, terrain, threshold],
  );
  const [page, showPage] = useState(0);
  const test = active === 'test';
  const top = test ? undefined : ranked.find((x) => x.pass);
  const numbered = ranked.map((r) => (/^u\d+$/.test(r.model) ? Number(r.model.slice(1)) : NaN));
  const ordered = numbered.every(Number.isSafeInteger) && new Set(numbered).size === numbered.length;
  const latest = ranked[numbered.indexOf(Math.max(...numbered))];
  const targets = lab.study?.targets || lab.suggested_targets || [];
  const counts = new Map<string, number>();
  for (const e of pool)
    if (
      e.model === latest?.model &&
      (!speed || String(e.speed) === speed) &&
      (!level || String(e.level) === level)
    )
      counts.set(e.terrain, (counts.get(e.terrain) || 0) + 1);
  const current = ranked.find((x) => x.model === model) || ranked[0];
  const failures = new Map<string, number>();
  for (const e of current?.items || []) {
    if (e.success && (!clean || e.clean)) continue;
    const name = e.success ? tr('未达无碰撞要求') : e.reason || tr('未注明');
    failures.set(name, (failures.get(name) || 0) + 1);
  }
  function menu(label: string, value: string, values: string[], onChange: (s: string) => void, all = true) {
    return (
      <label>
        {tr(label)}{' '}
        <select aria-label={tr(label)} value={value || ''} onChange={(e) => onChange(e.target.value)}>
          {all && <option value="">{tr(label === '保护地形' ? '不限制' : '全部')}</option>}
          {values.map((v) => (
            <option key={v} value={v}>
              {privateText(v)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function reset() {
    showPage(0);
    filter('');
    pace('');
    difficulty('');
    select('');
    protect('');
    inspect('');
    attach(undefined);
  }
  const summary = [
    [
      'protocol',
      'split',
      'model',
      'terrain',
      'level',
      'speed',
      'metric',
      'wins',
      'n',
      'rate',
      'Wilson_low',
      'Wilson_high',
      'baseline',
      'delta_pp',
      'eligible',
      'protected_terrain',
      'tolerance_pp',
      'min_n',
      'evidence',
      'trend',
      'target_pct',
      'acceptance',
      'protected_trend',
    ],
    ...ranked.map((x) => [
      protocol,
      active,
      x.model,
      terrain,
      level,
      speed,
      clean ? 'clean_success' : 'success',
      x.value?.wins,
      x.items.length,
      x.value?.p,
      x.value?.lo,
      x.value?.hi,
      baseline,
      x.delta,
      test ? '' : x.pass,
      guard,
      tolerance,
      minimum,
      x.evidence,
      x.status,
      threshold,
      x.acceptance,
      x.guardStatus,
    ]),
  ];
  return (
    <div className="results">
      <div className="lab-bar">
        {menu(
          '协议',
          protocol,
          choices,
          (v) => {
            change(v);
            pick('');
            reset();
          },
          false,
        )}
        {splits.map((k) => (
          <button
            key={k}
            aria-pressed={active === k}
            onClick={() => {
              pick(k);
              reset();
            }}
          >
            {k === 'test' ? tr('独立测试') : tr('开发筛选') + ' ' + k}
          </button>
        ))}
        {!local && (
          <AnalysisLink
            fields={{
              protocol,
              split: active,
              terrain,
              speed,
              level,
              base: baseline,
              guard,
              model: current?.model,
              clean,
              minimum,
              tolerance,
              goal,
            }}
          />
        )}
        <button onClick={() => download('evaluation.csv', csv(summary), 'text/csv')}>
          {tr('导出筛选结果')}
        </button>
      </div>
      <div className="lab-bar">
        {menu('地形', terrain, terrains, (v) => {
          filter(v);
          protect('');
        })}
        {menu(
          '等级',
          level,
          unique(pool.map((e) => String(e.level))).sort((a, b) => +a - +b),
          difficulty,
        )}
        {menu(
          '速度 m/s',
          speed,
          unique(pool.filter((e) => e.speed != null).map((e) => String(e.speed))),
          pace,
        )}
        {menu('基线', baseline, models, select, false)}
        <label>
          <input type="checkbox" checked={clean} onChange={(e) => metric(e.target.checked)} />
          {tr('要求无碰撞完成')}
        </label>
        <label>
          {tr('最少回合')}{' '}
          <input
            type="number"
            min={1}
            value={minimum}
            onChange={(e) => atLeast(Math.max(1, Math.floor(+e.target.value)))}
          />
        </label>
        <label>
          {tr('验收下限 %')}
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder={tr('未设')}
            value={goal}
            onChange={(e) =>
              setGoal(e.target.value === '' ? '' : String(Math.max(0, Math.min(100, +e.target.value))))
            }
          />
        </label>
        {terrains.length > 1 &&
          menu(
            '保护地形',
            guard,
            terrains.filter((t) => t !== terrain),
            protect,
          )}
        <label>
          {tr('容许下降 pp')}{' '}
          <input
            type="number"
            min={0}
            max={100}
            value={tolerance}
            onChange={(e) => allow(Math.min(100, Math.max(0, +e.target.value)))}
          />
        </label>
      </div>
      {!!latest && <TargetCheck targets={targets} counts={counts} hint={!lab.study?.targets} />}
      {test ? (
        <p>{tr('独立测试仅供确认，不参与选优或追加预算判断。')}</p>
      ) : top && ordered ? (
        <Decision
          saved={steps}
          context={{ lab, runId, protocol: protocol + ' · ' + active, metric: tr('完成 / n') }}
          caution={
            targets.some((k) => !counts.has(k))
              ? '目标项目未覆盖，先补测'
              : ranked.some((x) => x.delta == null)
                ? '证据不全，先核对测评和保护指标'
                : !latest?.pass
                  ? '最新保存点未入围，先复核原因'
                  : undefined
          }
          rows={ranked.map((r, i) => ({
            step: numbered[i],
            name: r.model,
            summary: pct(r.value?.p),
            criteria: [r.value?.wins],
            cases: r.items.map((e) => ({
              id: scene(e),
              label: [
                e.terrain + ' LV' + e.level,
                e.speed != null && e.speed + ' m/s',
                'Seed ' + e.seed,
                e.trial,
              ]
                .filter(Boolean)
                .join(' · '),
              value: Number(!!e.success && (!clean || !!e.clean)),
              reason: e.success ? (clean && !e.clean ? tr('未达无碰撞要求') : '') : e.reason,
            })),
          }))}
        />
      ) : (
        <p>{tr('缺少入围记录或明确的保存点轮次，暂不判断追加收益。')}</p>
      )}
      <CoverageMatrix
        matrix={matrix}
        choice={current?.model}
        baseline={baseline}
        threshold={threshold}
        page={page}
        showPage={showPage}
        onSelect={(split, terrain, name) => {
          pick(split);
          filter(terrain);
          protect('');
          select(baseline);
          inspect(name);
          attach(undefined);
          requestAnimationFrame(() => {
            scores.current?.focus({ preventScroll: true });
            scores.current?.scrollIntoView({ block: 'start' });
            scores.current?.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
          });
        }}
      />
      <div className="score-anchor" tabIndex={-1} ref={scores}>
        {!test && (
          <p className="verdict">
            {!ranked.length
              ? tr('没有匹配的回合')
              : ranked.length === 1
                ? tr('仅一个保存点有记录，无法做相对排名')
                : top
                  ? tr('满足条件的最高观测值') +
                    ' · ' +
                    ranked
                      .filter((x) => x.pass && x.value?.p === top.value?.p)
                      .map((x) => privateText(x.model))
                      .join(' / ') +
                    ' · ' +
                    pct(top.value?.p)
                  : tr('没有满足条件的可比保存点')}
          </p>
        )}
        <p className="muted">
          {tr(
            '入围要求至少一次成功、样本充足、目标与保护地形均未超容许降幅，并满足已设置的验收下限。仅比较相同协议、分组、地形、等级、速度与种子集合。区间按 Wilson 95% 计算，重复布局可能降低独立性。独测留作确认，避免反复选模。',
          )}
        </p>
        <div className="lab-scroll eval-grid">
          <table>
            <thead>
              <tr>
                {[
                  '保存点',
                  '完成 / n',
                  '通过率',
                  '95% CI',
                  'Δ pp',
                  '数据',
                  '变化',
                  '验收',
                  ...(test ? [] : ['入围']),
                  ...(guard ? [tr('保护地形') + ' · ' + guard] : []),
                  ...(!terrain && terrains.length > 1 ? terrains : []),
                ].map((k) => (
                  <th key={k}>{privateText(tr(k))}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranked.map((x) => (
                <tr key={x.model} className={current === x ? 'chosen' : ''}>
                  <th>
                    <button
                      onClick={() => {
                        inspect(x.model);
                        attach(undefined);
                      }}
                    >
                      {privateText(x.model)}
                    </button>
                  </th>
                  <td>
                    {x.value?.wins ?? '—'} / {x.items.length}
                  </td>
                  <td>{pct(x.value?.p)}</td>
                  <td>{x.value ? pct(x.value.lo) + ' – ' + pct(x.value.hi) : '—'}</td>
                  <td>{number(x.delta, 2)}</td>
                  <td>{tr(x.evidence)}</td>
                  <td data-result={x.status}>{tr(x.status)}</td>
                  <td>{tr(x.acceptance)}</td>
                  {!test && <td>{tr(x.pass ? '入围' : x.value?.wins === 0 ? '零成功' : '未入围')}</td>}
                  {guard && (
                    <td>
                      {pct(x.after?.p)} · {tr(x.guardStatus || '—')}
                    </td>
                  )}
                  {!terrain &&
                    terrains.length > 1 &&
                    terrains.map((t) => {
                      const items = x.items.filter((e) => e.terrain === t);
                      return (
                        <td key={t}>
                          {!items.length || (clean && items.some((e) => e.clean == null))
                            ? '—'
                            : pct(
                                items.filter((e) => e.success && (!clean || e.clean)).length / items.length,
                              )}
                        </td>
                      );
                    })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {current && (
        <>
          <p>
            {privateText(current.model)} · {tr('失败原因')}　
            {[...failures].map(([r, n]) => privateText(r) + ' × ' + n).join('　') || '—'}
          </p>
          <details>
            <summary>
              {tr('逐回合证据与本地视频')} · {current.items.length}
            </summary>
            <div className="lab-scroll eval-grid">
              <table>
                <thead>
                  <tr>
                    {['地形', 'LV', 'm/s', 'Seed', '宽度 cm', '完成', '无碰撞', '原因', '视频'].map((v) => (
                      <th key={v}>{tr(v)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current.items.map((e, i) => (
                    <tr key={i}>
                      {[
                        e.terrain,
                        e.level,
                        e.speed,
                        e.seed,
                        e.width,
                        e.success,
                        e.clean,
                        e.reason,
                        e.video,
                      ].map((v, j) => (
                        <td key={j}>{privateText(v ?? '—')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label>
              {tr('选择本地视频，仅在浏览器播放')}
              <input type="file" accept="video/*" onChange={(e) => attach(e.target.files?.[0])} />
            </label>
            {url && (
              <>
                <p>
                  {current.items.some((e) => e.video === file?.name)
                    ? tr('文件名匹配，内容未经验证')
                    : tr('未关联，仅供手动核对')}
                </p>
                <video controls preload="metadata" src={url} />
              </>
            )}
          </details>
        </>
      )}
    </div>
  );
}
