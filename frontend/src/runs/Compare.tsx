import React, { useEffect, useState } from 'react';
import { AnalysisLink, viewParams } from '@/components/AnalysisLink';
import type { Projection } from '@/charts/AnalysisTools';
import { ConfigDiff, DiffChips } from './ConfigDiff';
import { LazyChart, type ChartOptions } from '@/charts/LazyChart';
import type { Run } from '@/lib/api';
import { useComparison } from './useComparison';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { comparisonMetrics } from '@/lib/metrics';
import { MetricPicker, comparisonTitle } from './MetricPicker';
import { runColor, runLabel } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { comparisonColors, useTheme } from '@/lib/theme';
import { EmptyState, ErrorNotice, Icon, PageHeading } from '@/components/ui';

import { Baseline } from './Baseline';
import { RunPicker } from './RunPicker';
export default function Compare({
  selection,
  runs,
  toggle,
  controls,
  ...options
}: { selection: string[]; runs: Run[]; toggle: (id: string) => void } & ChartOptions) {
  const view = viewParams();
  const [mode, align] = useState(() =>
    ['auto', 'relative', 'samples', 'native', 'elapsed', 'percent'].includes(view.get('align') || '')
      ? view.get('align')!
      : sessionStorage.getItem('tm.compare.axis') || 'auto',
  );
  const { ids, metadata, diffs, configError, tagLists, error } = useComparison(runs);
  function overrides(prefix: string) {
    return Object.fromEntries(
      [...view]
        .filter(([k, v]) => k.startsWith(prefix + '.') && isFinite(+v) && +v >= 0 && +v < 1e14)
        .map(([k, v]) => [k.slice(prefix.length + 1), +v]),
    );
  }
  const [rates, setRates] = useState<Record<string, number>>(() => overrides('rate'));
  const [starts, setStarts] = useState<Record<string, number>>(() => overrides('start'));
  function start(run: Run) {
    return starts[run.id] ?? metadata[run.id]?.resume?.completed_updates ?? run.origin?.step;
  }
  function rate(run: Run) {
    const p = metadata[run.id]?.parameters;
    return rates[run.id] ?? (Number(p?.num_envs) * Number(p?.rollout_steps) || 0);
  }
  const different = (values: unknown[]) => new Set(values.filter((v) => v != null)).size > 1;
  const startsDiffer = different(runs.map(start));
  const ratesDiffer = different(runs.map(rate).filter(Boolean));
  const recommended =
    options.axis === 'time'
      ? 'native'
      : ratesDiffer && runs.every((r) => rate(r) > 0 && start(r) != null)
        ? 'samples'
        : startsDiffer && runs.every((r) => start(r) != null)
          ? 'relative'
          : 'native';
  const alignment = mode === 'auto' ? recommended : mode;
  function project(run: Run): Projection | undefined {
    if (alignment === 'native') return;
    if (alignment === 'elapsed')
      return run.origin ? { zero: run.origin.time, factor: 1 / 60, label: tr('经过分钟') } : undefined;
    if (alignment === 'percent')
      return run.metadata?.total_iterations
        ? { zero: 0, factor: 100 / run.metadata.total_iterations, label: tr('累计预算 %') }
        : undefined;
    const zero = start(run);
    if (zero == null || !Number.isFinite(zero)) return;
    if (alignment === 'samples')
      return rate(run) > 0 ? { zero, factor: rate(run), label: tr('阶段交互量') } : undefined;
    return { zero, factor: 1, label: tr('阶段 Step') };
  }
  const [requested, setTag] = useState(
    () => view.get('tag') || sessionStorage.getItem('tm.compare.tag') || '',
  );
  const [hidden, setHidden] = useState<string[]>(() => view.getAll('hidden'));
  const [canonical, setCanonical] = useState(() =>
    view.has('canonical')
      ? view.get('canonical') === 'true'
      : sessionStorage.getItem('tm.compare.canonical') === '1',
  );
  const [baseline, setBaseline] = useState(view.get('base') || runs[0]?.id || '');
  useEffect(() => {
    if (runs.length && !runs.some((r) => r.id === baseline)) setBaseline(runs[0]?.id || '');
  }, [runs.map((r) => r.id).join(',')]);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const metrics = React.useMemo(
    () => comparisonMetrics(runs, tagLists, canonical),
    [ids, tagLists, canonical, runs.map((r) => r.primary?.tag).join(',')],
  );
  const selected =
    metrics.find((m) => m.key === requested) ||
    metrics.find((m) =>
      [...m.byRun.values()].some((t) => (canonical ? t.tag === requested : t.canonical_key === requested)),
    );
  const missing = !selected && !!requested && (requested === view.get('tag') || !!error);
  const current = selected || (missing ? undefined : metrics[0]);
  const tag = current?.key || '';
  const theme = useTheme();
  const paints = React.useMemo(
    () =>
      comparisonColors(
        theme,
        runs.map(({ id }) => ({ id, preferred: runColor(id) })),
      ),
    [theme, runs],
  );
  const configWarnings = diffs.filter(
    (row) => row.different && /reward|penalt|terrain|curriculum|joint.*limit|episode_length/i.test(row.key),
  );
  const mixedStage = different(runs.map((r) => r.name));
  const mixedBudget = different(runs.map((r) => r.metadata?.total_iterations));
  const performance = /perf|_time|throughput|fps/i.test(tag);
  const curves = runs.flatMap((run) => {
    const match = current?.byRun.get(run.id);
    const projection = project(run);
    if (!match || (alignment !== 'native' && !projection)) return [];
    const unit =
      match.curriculum?.level != null
        ? ('count' as const)
        : match.curriculum
          ? ('level' as const)
          : undefined;
    return [{ run, projection, color: paints.get(run.id), tag: match.tag, category: match.category, unit }];
  });
  return (
    <>
      <PageHeading title={tr('Run 对比')}>
        <div className="compare-actions">
          <AnalysisLink
            options={options}
            fields={{
              run: selection,
              tag,
              canonical,
              align: alignment,
              base: baseline,
              hidden,
              ...Object.fromEntries(
                selection.flatMap((id) => [
                  ['start.' + id, starts[id]],
                  ['rate.' + id, rates[id]],
                ]),
              ),
            }}
          />
          <RunPicker selection={selection} toggle={toggle} />
        </div>
      </PageHeading>
      {runs.length > 0 && (
        <div className="compare-setup">
          <MetricPicker
            metrics={metrics}
            tag={tag}
            total={runs.length}
            select={(key) => {
              sessionStorage.setItem('tm.compare.tag', key);
              setTag(key);
            }}
          />
          <div className="compare-axis">
            <label className="check">
              <input
                type="checkbox"
                checked={canonical}
                onChange={(e) => {
                  sessionStorage.setItem('tm.compare.canonical', e.target.checked ? '1' : '0');
                  setCanonical(e.target.checked);
                }}
              />
              {tr('按标准指标跨框架对比')}
            </label>
            <details>
              <summary>
                {tr('图表设置')} ·{' '}
                {tr(
                  {
                    relative: '阶段相对轮次',
                    elapsed: '经过分钟',
                    samples: '累计环境交互量',
                    percent: '累计预算百分比',
                    native: options.axis === 'time' ? '时间' : 'Step',
                  }[alignment] || '原横轴',
                )}
              </summary>
              <div className={alignment === 'native' ? '' : 'projected'}>{controls}</div>
              <div className="lab-bar alignment">
                <label>
                  {tr('对齐方式')}{' '}
                  <select
                    aria-label={tr('对齐方式')}
                    value={mode}
                    onChange={(e) => {
                      sessionStorage.setItem('tm.compare.axis', e.target.value);
                      align(e.target.value);
                    }}
                  >
                    <option value="auto">
                      {tr('自动')} ·{' '}
                      {tr(
                        recommended === 'samples'
                          ? '累计环境交互量'
                          : recommended === 'relative'
                            ? '阶段相对轮次'
                            : '原横轴',
                      )}
                    </option>
                    <option value="native">{tr('原横轴')}</option>
                    <option value="relative">{tr('阶段相对轮次')}</option>
                    <option value="elapsed">{tr('经过时间（含暂停）')}</option>
                    <option value="samples">{tr('累计环境交互量')}</option>
                    <option value="percent">{tr('累计预算百分比')}</option>
                  </select>
                </label>
                {runs.length > 1 && (
                  <span>
                    {tr(ratesDiffer ? '每轮交互量不同' : startsDiffer ? '起始轮次不同' : '按原始坐标比较')}
                  </span>
                )}
                {performance && runs.length > 1 && alignment !== 'elapsed' && (
                  <button onClick={() => align('elapsed')}>{tr('按经过时间对比')}</button>
                )}
                {mixedBudget &&
                  runs.every((r) => r.metadata?.total_iterations) &&
                  alignment !== 'percent' && (
                    <button onClick={() => align('percent')}>{tr('按预算进度对比')}</button>
                  )}
                {alignment !== 'native' && (
                  <span>{tr('缺少依据的曲线留空。不同奖励尺度与课程不可直接排名。')}</span>
                )}
                {(alignment === 'relative' || alignment === 'samples') && (
                  <details>
                    <summary>{tr('查看与校准起点')}</summary>
                    {runs.map((run) => (
                      <div key={run.id}>
                        {runLabel(run)} ·{' '}
                        {starts[run.id] != null
                          ? tr('手动')
                          : metadata[run.id]?.resume
                            ? tr('恢复清单')
                            : tr('首个主指标点')}
                        <input
                          type="number"
                          min={0}
                          aria-label={tr('阶段起点')}
                          value={start(run) ?? ''}
                          onChange={(e) => setStarts({ ...starts, [run.id]: Number(e.target.value) })}
                        />
                        {alignment === 'samples' && (
                          <label>
                            {tr('每轮交互量')}
                            <input
                              type="number"
                              min={1}
                              value={rate(run) || ''}
                              onChange={(e) => setRates({ ...rates, [run.id]: Number(e.target.value) })}
                            />
                          </label>
                        )}
                      </div>
                    ))}
                    <button
                      onClick={() => {
                        setRates({});
                        setStarts({});
                      }}
                    >
                      {tr('重置')}
                    </button>
                    <p>{tr('交互量按固定环境数 × 每轮采集步数估算。并行度变化时请分段分析。')}</p>
                  </details>
                )}
              </div>
            </details>
          </div>
        </div>
      )}
      {runs.length > 1 &&
        (mixedStage || configWarnings.length > 0 || (configError && /reward|return/i.test(tag))) && (
          <details className="compare-warning">
            <summary>
              {tr('可比性提醒')} ·{' '}
              {mixedStage
                ? tr('训练阶段或任务名不同')
                : configWarnings.length
                  ? tr('奖励或地形配置存在差异')
                  : tr('缺少配置证据')}{' '}
              · {tr('请勿直接按奖励高低排名')}
            </summary>
            {configWarnings.slice(0, 10).map((x) => (
              <div key={x.key}>{privateText(x.key)}</div>
            ))}
            <a
              href="#config-diff"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('compare-evidence')?.scrollIntoView();
              }}
            >
              {tr('查看配置差异')}
            </a>
          </details>
        )}
      {error && <ErrorNotice>{privateText(error)}</ErrorNotice>}
      <div className="comparison-workspace">
        <div>
          {tag && runs.length > 0 ? (
            <LazyChart
              smoothingKey="compare"
              runs={runs}
              curves={curves}
              title={comparisonTitle(current!)}
              tag={tag}
              hidden={hidden}
              highlighted={highlighted}
              {...options}
              axis={alignment === 'native' ? options.axis : alignment === 'elapsed' ? 'time' : 'step'}
              windowSpan={alignment === 'native' ? options.windowSpan : undefined}
            />
          ) : runs.length ? (
            <Card>
              <EmptyState
                icon="compare"
                title={
                  missing
                    ? tr('所选指标不可用')
                    : runs.some((r) => !tagLists[r.id])
                      ? tr('加载中')
                      : tr('没有可用指标')
                }
              >
                {missing && privateText(requested)}
              </EmptyState>
            </Card>
          ) : (
            <Card>
              <EmptyState icon="compare" title={tr('选择要对比的 Run')}>
                {tr('点击右上方“选择 Run”，或在总览中勾选多个实验。')}
              </EmptyState>
            </Card>
          )}
          <div className="comparison-note">
            <Icon name="eye" />
            <span>{tr('点击实验名称高亮曲线。跨框架对比时请核对单位和统计方式。')}</span>
          </div>
        </div>
        <Card className="comparison-legend">
          <header>
            <strong>{tr('对比 Run')}</strong>
            <span className="mono tiny">{runs.length}</span>
          </header>
          {runs.length ? (
            runs.map((run) => (
              <div
                className={`legend-row ${hidden.includes(run.id) ? 'is-hidden' : ''} ${highlighted === run.id ? 'is-highlighted' : ''}`}
                key={run.id}
                style={{ '--run-color': paints.get(run.id) } as React.CSSProperties}
                data-run-id={run.id}
              >
                <button
                  className="legend-name"
                  onClick={() => setHighlighted((old) => (old === run.id ? null : run.id))}
                  aria-pressed={highlighted === run.id}
                  title={tr('高亮 {0}', { 0: run.name })}
                >
                  <span className="run-color" style={{ background: paints.get(run.id) }} />
                  <span>
                    <span className="legend-server">{privateText(run.server)}</span>
                    <strong>{runLabel(run)}</strong>
                    {!current?.byRun.has(run.id) ? (
                      <span>{tr('缺少该指标')}</span>
                    ) : (
                      alignment !== 'native' && !project(run) && <span>{tr('缺少对齐依据')}</span>
                    )}
                    <DiffChips rows={diffs} run={run.id} baseline={baseline} />
                  </span>
                </button>
                <label
                  className="legend-visibility"
                  title={hidden.includes(run.id) ? tr('显示曲线') : tr('隐藏曲线')}
                >
                  <input
                    type="checkbox"
                    aria-label={tr('显示 {0}/{1}', { 0: run.server, 1: run.name })}
                    checked={!hidden.includes(run.id)}
                    onChange={() =>
                      setHidden((old) =>
                        old.includes(run.id) ? old.filter((id) => id !== run.id) : [...old, run.id],
                      )
                    }
                  />
                  <Icon name={hidden.includes(run.id) ? 'eyeOff' : 'eye'} />
                </label>
              </div>
            ))
          ) : (
            <p className="legend-empty">{tr('还没有选中的 Run')}</p>
          )}
          {highlighted && (
            <Button
              variant="ghost"
              size="sm"
              className="clear-highlight"
              onClick={() => setHighlighted(null)}
            >
              {tr('取消高亮')}
            </Button>
          )}
        </Card>
      </div>
      <Baseline
        curves={curves.filter((c) => !hidden.includes(c.run.id))}
        base={baseline}
        select={setBaseline}
        caution={!!configError || mixedStage || configWarnings.length > 0}
        axis={alignment === 'native' ? options.axis : alignment === 'elapsed' ? 'time' : 'step'}
        windowSpan={alignment === 'native' ? options.windowSpan : undefined}
      />
      <div id="compare-evidence" />
      <ConfigDiff
        rows={diffs}
        runs={runs}
        baseline={baseline}
        setBaseline={setBaseline}
        error={configError}
      />
    </>
  );
}
