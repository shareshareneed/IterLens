import { useState } from 'react';
import { AnalysisLink, viewParams } from '@/components/AnalysisLink';
import type { Run, Tag } from '@/lib/api';
import { number } from '@/lib/display';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { Icon } from '@/components/ui';

type Counts = Record<number, number>;
type Snapshot = {
  step: number;
  counts: Counts;
  prior: Counts;
  earlier: Counts;
  narrow?: number | null;
  levels: number[];
  split?: { fixed: number[]; progressive: number[]; measured: boolean };
};
type Score = { n: number; wins: number } | { reason: 'boundary' | 'reset' | 'gap' | 'empty' | 'missing' };
type Skill = {
  task: string;
  group: string;
  source: string;
  step: number;
  total: Score;
  windows: Record<number, Score>;
};
export type CourseData = { levels: Record<string, Snapshot>; skills: Skill[] };
function heatCell(part: number | null) {
  // Leave contrast for the row highlight below a fully occupied level.
  if (!part) return;
  return {
    color: 'var(--text-primary)',
    backgroundColor: `rgb(var(--accent-rgb) / ${0.04 + 0.36 * Math.sqrt(part)})`,
  };
}

function distribution(levels: number[], values: Record<number, number>) {
  if (!levels.length || levels.some((l) => values[l] == null)) return;
  const total = levels.reduce((n, l) => n + values[l], 0);
  if (!total) return;
  const sum = levels.reduce((n, l) => n + l * values[l], 0);
  let count = 0;
  const median = levels.find((l) => (count += values[l]) >= total / 2);
  return {
    total,
    avg: sum / total,
    median,
    high: levels.reduce((n, l) => n + (l >= 7 ? values[l] : 0), 0) / total,
  };
}
const orderOptions = [
  '原始顺序',
  '均值从低到高',
  '近 500 轮降幅',
  '近 1,000 轮降幅',
  '窄幅持续轮次',
  '高等级占比从低到高',
];
function overview(s?: Snapshot) {
  const cur = s && distribution(s.levels, s.counts);
  const delta = (before?: Counts) => {
    const previous = before && s && distribution(s.levels, before);
    return cur && previous ? cur.avg - previous.avg : undefined;
  };
  const d500 = delta(s?.prior),
    d1000 = delta(s?.earlier);
  const quiet = s?.narrow;
  return {
    cur,
    d500,
    d1000,
    quiet,
    values: [0, cur?.avg, d500, d1000, quiet == null ? undefined : -quiet, cur?.high],
  };
}
export function orderTerrains(
  groups: Map<string, Tag[]>,
  data: CourseData['levels'] | undefined,
  order: number,
) {
  if (!order || !data) return groups;
  const stats = new Map([...groups.keys()].map((k) => [k, overview(data[k]).values[order] ?? Infinity]));
  return new Map([...groups].sort(([a], [b]) => stats.get(a)! - stats.get(b)!));
}
function Change({ value }: { value?: number }) {
  return (
    <td className="course-change" data-sign={value == null ? 0 : Math.sign(+value.toFixed(2))}>
      {value == null ? '—' : (value >= 0.005 ? '+' : '') + number(value, 2)}
    </td>
  );
}

export function LevelMap({
  order,
  sort,
  options,
  stack,
  run,
  groups,
  selected,
  choose,
  data,
  error,
  compared,
  compare,
  available,
}: {
  run: Run;
  options: Omit<import('@/charts/LazyChart').ChartOptions, 'controls'>;
  stack: boolean;
  order: number;
  sort: (v: number) => void;
  data?: CourseData['levels'];
  error?: string;
  compared: string[];
  compare: (next: string[]) => void;
  available: Set<string>;
  groups: Map<string, Tag[]>;
  selected: string;
  choose: (name: string) => void;
}) {
  const lang = useLanguage();
  const [percent, toggle] = useState(() => viewParams().get('percent') !== 'false');
  if (!data && !error) return <p>{tr('加载中')}</p>;
  const levels = [...new Set(Object.values(data || {}).flatMap((s) => s.levels))].sort((a, b) => a - b);
  if (!data || !levels.length)
    return (
      <div className="lab-bar" id="terrain-map">
        {error && <p role="alert">{error}</p>}
        {[...groups.keys()].map((key) => (
          <button
            key={key}
            aria-controls="terrain-curves"
            aria-pressed={key === selected}
            onClick={() => choose(key)}
          >
            {privateText(key)}
          </button>
        ))}
      </div>
    );
  return (
    <section className="lab-card heat" id="terrain-map">
      <div className="lab-bar">
        <h2>
          {tr('等级分布')} · {groups.size}
        </h2>
        <strong className="terrain-hint">{tr('点击任意一行切换下方曲线')}</strong>
        {compared.length === 1 && <span role="status">{tr('再勾选一个地形即可对比')}</span>}
        {compared.length >= 2 && (
          <button
            className="compare-jump"
            onClick={() => {
              const chart = document.getElementById('terrain-compare');
              chart?.focus({ preventScroll: true });
              chart?.scrollIntoView({ block: 'start' });
            }}
          >
            {tr('查看对比曲线')}
          </button>
        )}
        {!!compared.length && (
          <button onClick={() => compare([])}>
            {tr('清空对比')} ({compared.length})
          </button>
        )}
        <AnalysisLink fields={{ vs: compared, terrain: selected, order, percent, stack }} options={options} />
        <label>
          {tr('排序')}
          <select value={order} onChange={(e) => sort(+e.target.value)}>
            {orderOptions.map((v, i) => (
              <option key={v} value={i}>
                {tr(v)}
              </option>
            ))}
          </select>
        </label>
        <button aria-pressed={!percent} onClick={() => toggle(!percent)}>
          {percent ? tr('热图显示数量') : tr('热图显示占比')}
        </button>
      </div>
      <div className="lab-scroll">
        <table>
          <thead>
            <tr>
              <th>{tr('勾选对比 · 点击切换')}</th>
              <th scope="col" className="terrain-mean">
                {tr('均值')}
              </th>
              <th>Δ 500</th>
              <th>Δ 1,000</th>
              <th>≥ L7</th>
              <th>{tr('窄幅轮次')}</th>
              {levels.map((l) => (
                <th key={l}>L{l}</th>
              ))}
              <th>n</th>
              <th>P50</th>
              <th>Step</th>
            </tr>
          </thead>
          <tbody>
            {[...groups].map(([name, tags]) => {
              const s = data[name];
              const { cur, d500, d1000, quiet } = overview(s);
              const title = lang === 'zh' ? tags[0].curriculum?.label_zh || name : name;
              return (
                <tr
                  key={name}
                  className={name === selected ? 'chosen' : ''}
                  onClick={(e) => {
                    if (
                      !(e.target instanceof HTMLTableCellElement) ||
                      window.getSelection()?.isCollapsed !== false
                    )
                      choose(name);
                  }}
                >
                  <th scope="row">
                    <div className="terrain-row">
                      <input
                        type="checkbox"
                        checked={compared.includes(name)}
                        aria-label={tr('对比地形 {0}', { 0: title })}
                        title={available.has(name) ? tr('加入地形对比') : tr('缺少平均等级序列')}
                        disabled={!available.has(name)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          compare(e.target.checked ? [...compared, name] : compared.filter((k) => k !== name))
                        }
                      />
                      <button
                        aria-pressed={name === selected}
                        title={privateText(name)}
                        aria-controls="terrain-curves"
                      >
                        {privateText(title)}
                        <Icon name={name === selected ? 'check' : 'chevron'} width={14} height={14} />
                      </button>
                    </div>
                  </th>
                  <td className="terrain-mean">{cur ? cur.avg.toFixed(2) : '—'}</td>
                  <Change value={d500} />
                  <Change value={d1000} />
                  <td>{cur ? number(cur.high * 100, 1) + '%' : '—'}</td>
                  <td className={quiet != null && quiet >= 500 ? 'flat-course' : ''}>
                    {quiet === 2000 ? '≥' : ''}
                    {number(quiet)}
                  </td>
                  {levels.map((l) => {
                    const value = s?.counts[l],
                      part = value != null && cur ? value / cur.total : null;
                    return (
                      <td
                        key={l}
                        title={privateText(name) + ' L' + l + ' · n=' + number(value)}
                        style={heatCell(part)}
                      >
                        {percent
                          ? part == null
                            ? '—'
                            : part
                              ? number(part * 100, 1) + '%'
                              : '0'
                          : number(value)}
                      </td>
                    );
                  })}
                  <td>{number(cur?.total)}</td>
                  <td>{number(cur?.median)}</td>
                  <td>{number(s?.step)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>
        {tr(
          'Δ 对比 500 和 1,000 轮前的均值。窄幅表示均值极差小于 0.05，持续 500 轮标记。混合复习配额与低均值不能单独证明停滞。',
        )}{' '}
        {tr('均值、中位等级与高等级占比仅统计完整快照。晋级和降级次数需要事件日志，无法由净变化反推。')}
      </small>
      {Object.entries(run.telemetry || {})
        .filter(([k]) => /\/(promotions|demotions)$/.test(k))
        .map(([k, v]) => (
          <span key={k}>
            {' '}
            {privateText(k)} {number(v.value)} · u{v.step}
          </span>
        ))}
    </section>
  );
}

const groupLabel = (key: string) => (key === 'fixed' ? tr('固定复习') : tr('动态晋级'));
function SkillScore({ score }: { score: Score }) {
  if ('reason' in score) {
    const missing = {
      boundary: '缺少区间边界',
      reset: '计数已重置',
      gap: '记录有间断',
      empty: '无新增回合',
      missing: '记录不完整',
    };
    return <small>{tr(missing[score.reason])}</small>;
  }
  return score.n ? (
    <>
      {number((100 * score.wins) / score.n, 3)}%{' '}
      <small>
        {number(score.wins)} / {number(score.n)}
      </small>
    </>
  ) : (
    <small>{tr('暂无回合')}</small>
  );
}

export function CourseProgress({ data, groups }: { data: CourseData; groups: Map<string, Tag[]> }) {
  const lang = useLanguage();
  const stairs = Object.entries(data.levels).filter(([name]) => name.endsWith('_maneuver'));
  if (!stairs.length && !data.skills.length) return null;
  return (
    <section className="lab-card course-progress">
      <div className="lab-bar">
        <h2>{tr('楼梯机动课程')}</h2>
        <span>{tr('固定复习不参与晋级，动态环境随回合结果调整等级。')}</span>
      </div>
      {stairs.some(([, s]) => s.split) && (
        <div className="lab-scroll">
          <table>
            <thead>
              <tr>
                <th>{tr('地形')}</th>
                <th>{tr('采样方式')}</th>
                <th>{tr('环境数')}</th>
                {Array.from({ length: 10 }, (_, i) => (
                  <th key={i}>L{i}</th>
                ))}
                <th>{tr('均值')}</th>
                <th>≥ L7</th>
                <th>Step</th>
              </tr>
            </thead>
            <tbody>
              {stairs.flatMap(([name, s]) => {
                if (!s.split) return [];
                const label = groups.get(name)?.[0].curriculum?.label_zh;
                return (['fixed', 'progressive'] as const).map((key) => {
                  const counts = s.split![key],
                    dist = distribution(s.levels, counts)!;
                  return (
                    <tr key={name + key}>
                      <th scope="row" data-group={groupLabel(key)}>
                        {privateText(lang === 'zh' && label ? label : name)}
                      </th>
                      <td data-sampling={key}>{groupLabel(key)}</td>
                      <td>{dist.total}</td>
                      {counts.map((n, i) => (
                        <td key={i} style={heatCell(n / dist.total)}>
                          {n}
                        </td>
                      ))}
                      <td>{number(dist.avg, 2)}</td>
                      <td>{number(dist.high * 100, 1)}%</td>
                      <td>{number(s.step)}</td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}
      {stairs.some(([, s]) => s.split?.measured) && (
        <small>{tr('已核对保存点中的固定环境及其等级。各等级显示环境数。')}</small>
      )}
      {stairs.some(([, s]) => s.split && !s.split.measured) && (
        <small>{tr('历史分组按已核对的分配规则和同轮总数还原。')}</small>
      )}
      {stairs.some(([, s]) => !s.split) && <small>{tr('缺少可核验的分组记录，相关地形仅显示合计。')}</small>}
      {data.skills.length > 0 && (
        <>
          <div className="lab-bar">
            <h2>{tr('专项训练成功率')}</h2>
            <span>{tr('成功 / 回合数，按新增回合统计，独立测评另列。')}</span>
          </div>
          <div className="lab-scroll">
            <table className="skill-windows">
              <thead>
                <tr>
                  <th>{tr('任务')}</th>
                  <th>{tr('采样方式')}</th>
                  <th>{tr('近 500 轮')}</th>
                  <th>{tr('近 1,000 轮')}</th>
                  <th>{tr('累计')}</th>
                  <th>Step</th>
                </tr>
              </thead>
              <tbody>
                {data.skills.map((skill) => (
                  <tr key={skill.task + skill.group}>
                    <th scope="row" data-group={groupLabel(skill.group)}>
                      {skill.task === 'pure_yaw' ? tr('原地旋转') : tr('后退下楼')}
                    </th>
                    <td data-sampling={skill.group}>{groupLabel(skill.group)}</td>
                    {[500, 1000].map((span) => (
                      <td key={span}>
                        <SkillScore score={skill.windows[span]} />
                      </td>
                    ))}
                    <td>
                      <SkillScore score={skill.total} />
                    </td>
                    <td>{number(skill.step)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            {tr('数据来源')}
            {' · '}
            {[
              ...new Set(
                data.skills.map((s) =>
                  s.source === 'log' ? tr('累计训练日志') : tr('保存点与核对后的日志'),
                ),
              ),
            ].join(' / ')}
          </small>
        </>
      )}
    </section>
  );
}

export function TerrainBrief({ snapshot: s }: { snapshot?: Snapshot }) {
  if (!s) return null;
  const current = distribution(s.levels, s.counts);
  if (!current) return <aside className="lab-card">{tr('缺少完整等级快照')}</aside>;
  const diff = (before: Counts) => {
    const old = distribution(s.levels, before);
    if (!old) return '—';
    const d = current.avg - old.avg;
    return (d > 0 ? '+' : '') + number(d, 3);
  };
  const highest = Math.max(...s.levels.filter((l) => s.counts[l] > 0));
  return (
    <aside className="lab-card terrain-brief">
      <div className="lab-bar">
        <h2>{tr('课程摘要')}</h2>
        <span>Step {number(s.step)}</span>
      </div>
      <dl>
        {[
          [
            tr('当前最高等级'),
            'L' + highest + ' · ' + number(s.counts[highest]) + ' / ' + number(current.total),
          ],
          [tr('高等级占比 ≥ L7'), number(current.high * 100, 1) + '%'],
          [tr('均值变化 · 500 轮'), diff(s.prior)],
          [tr('均值变化 · 1,000 轮'), diff(s.earlier)],
          [
            tr('停滞观察'),
            s.narrow == null
              ? tr('证据不足')
              : s.narrow >= 500
                ? tr('至少 {0} 轮', { 0: number(s.narrow) })
                : tr('窄幅持续 {0} 轮', { 0: number(s.narrow) }),
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <small>
        {tr('检查最近 2,000 轮原始均值。连续至少 500 轮极差小于 0.05 时标记。采样间隔超过 50 轮则中断。')}
      </small>
    </aside>
  );
}
