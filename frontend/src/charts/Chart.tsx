import { color as paint } from 'echarts/core';
import { useEffect, useRef } from 'react';
import { viewParams } from '@/components/AnalysisLink';
import { AnalysisTools } from './AnalysisTools';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { curriculumSeries } from '@/runs/config-model';
import { chartTheme, metric, number, runLabel } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { barGradient, compactTick, meanFill, zoomSlider } from './plot-options';
import type { Scalars } from '@/lib/api';
import { privateText, usePrivacy } from '@/lib/privacy';
import { curriculumMeanColor, getTheme, runPaint } from '@/lib/theme';
import { Icon, Skeleton } from '@/components/ui';

import { useChartData, type ChartProps, type Curve } from './useChartData';
import { useChartInstance } from './useChartInstance';
export type { Curve } from './useChartData';
const EMPTY: string[] = [];
function color(row: Curve) {
  if (row.color) return row.color;
  if (row.category === 'curriculum' && row.unit === 'level')
    return curriculumMeanColor(getTheme(), row.run.id);
  return runPaint(row.run.id);
}
function barItem(row: Curve & { values: Scalars }) {
  const ink = color(row);
  return {
    value: latest(row.values.points).value,
    itemStyle: { color: barGradient(ink, getTheme()) },
    emphasis: { itemStyle: { color: ink } },
  };
}
function bandFill(ink: string) {
  return { color: ink, opacity: getTheme().preset === 'contrast' ? 0.8 : 0.38 };
}
const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const precise = (value: number | null) => (value == null ? '—' : value.toPrecision(4));
function latest(points: (number | null)[][]) {
  let current: number | null = null;
  for (let i = points.length - 1; i >= 0; i--)
    if (points[i][1] !== null) {
      if (current === null) current = points[i][1];
      else return { value: current, previous: points[i][1] };
    }
  return { value: current, previous: null };
}
function atStep(points: (number | null)[][], x: number) {
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][0]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo < points.length && points[lo][0] === x ? points[lo][1] : null;
}

export default function Chart(props: ChartProps) {
  const {
    tag,
    axis,
    smoothingKey,
    category = 'other',
    linkGroup,
    hidden = EMPTY,
    highlighted = null,
    meanLevels,
    title,
    kind = 'line',
    percent = true,
    onPercentChange,
  } = props;
  const { probe, cursorStep } = props;
  const privacy = usePrivacy();
  const { data, plotted, range, axisName, calendar, zoomKey, showRaw, toggleRaw, error, loading } =
    useChartData(props);
  const { card, element, instance, legend, expanded, setExpanded } = useChartInstance(
    zoomKey,
    axis,
    kind,
    linkGroup,
  );
  useEffect(() => {
    const chart = instance.current;
    if (!probe || !chart) return;
    const zr = chart.getZr();
    function inspect(e: { offsetX: number; offsetY: number }) {
      const xy = [e.offsetX, e.offsetY];
      if (!chart?.containPixel({ gridIndex: 0 }, xy)) return;
      const x = chart.convertFromPixel({ gridIndex: 0 }, xy)?.[0];
      if (Number.isFinite(x)) probe?.(Math.round(x));
    }
    zr.on('click', inspect);
    return () => {
      if (!chart.isDisposed()) zr.off('click', inspect);
    };
  }, [probe, zoomKey, expanded]);
  const legendNames = useRef(new Map<string, string>());
  const priorHidden = useRef<string[]>([]);
  const label = title || tag;
  const mean = kind === 'line' && category === 'curriculum' && props.unit === 'level' && plotted.length === 1;
  useEffect(() => {
    const theme = chartTheme();
    const tooltipRows = plotted.map((row, index) => ({
      row,
      emphasis: kind === 'area' ? ` style="background:var(--band-${index},transparent)"` : '',
    }));
    if (kind === 'area') tooltipRows.reverse();
    const series =
      kind === 'bar'
        ? [
            {
              id: 'levels',
              type: 'bar' as const,
              name: tr('最新值'),
              barMaxWidth: 36,
              barWidth: '56%',
              itemStyle: { borderRadius: [4, 4, 0, 0] },
              label: {
                show: true,
                position: 'top' as const,
                distance: 8,
                color: theme.text,
                fontSize: 13,
                fontWeight: 550,
              },
              labelLayout: { hideOverlap: true },
              data: plotted.map(barItem),
            },
          ]
        : plotted.flatMap((row) => {
            const ink = color(row);
            const last = row.main[row.main.length - 1];
            const base = {
              name: privateText(row.name),
              type: 'line' as const,
              stack: kind === 'area' ? 'levels' : undefined,
              triggerLineEvent: kind === 'area',
              showSymbol: row.sparse,
              symbolSize: 5,
              step: row.sparse ? ('end' as const) : (false as const),
              sampling: kind === 'area' ? undefined : ('lttb' as const),
              animation: false,
              connectNulls: false,
              emphasis:
                kind === 'area'
                  ? { focus: 'series' as const, areaStyle: { opacity: 0.95 }, lineStyle: { width: 1.5 } }
                  : { disabled: true },
              blur: { areaStyle: { opacity: 0.17 }, lineStyle: { opacity: 0.25 } },
              itemStyle: { color: ink },
            };
            const main = {
              ...base,
              id: `${row.key}#main`,
              data: row.main,
              ...(probe
                ? {
                    markLine: {
                      silent: true,
                      symbol: 'none',
                      animation: false,
                      data: cursorStep == null ? [] : [{ xAxis: cursorStep }],
                      label: { position: 'insideEndTop' as const },
                      lineStyle: { color: theme.text },
                    },
                  }
                : {}),
              ...(kind === 'area' ? curriculumSeries(row.main) : {}),
              markPoint: mean
                ? {
                    silent: true,
                    symbol: 'circle',
                    symbolSize: 8,
                    label: { show: false },
                    itemStyle: { borderColor: theme.surface, borderWidth: 2 },
                    data: last?.[1] == null ? [] : [{ coord: last }],
                  }
                : undefined,
              areaStyle: kind === 'area' ? bandFill(ink) : mean ? meanFill(ink) : undefined,
              lineStyle:
                kind === 'area'
                  ? { color: ink, width: 1.2, opacity: 0.95 }
                  : {
                      color: ink,
                      width: mean ? 2 : 1.8,
                      cap: 'round' as const,
                      join: 'round' as const,
                    },
            };
            return row.rawOverlay
              ? [
                  {
                    ...base,
                    id: `${row.key}#raw`,
                    data: row.raw,
                    silent: true,
                    tooltip: { show: false },
                    lineStyle: { color: ink, width: 1, opacity: 0.28 },
                  },
                  main,
                ]
              : [main];
          });
    const showLegend = kind !== 'bar' && data.length > 1 && (smoothingKey !== 'compare' || expanded);
    instance.current?.setOption(
      {
        animation: false,
        textStyle: { color: theme.text, fontFamily: theme.sans },
        grid: {
          top: showLegend ? 48 : kind === 'bar' ? 32 : 16,
          right: 20,
          left: kind === 'bar' ? 40 : 60,
          bottom: 60,
        },
        legend: {
          show: showLegend,
          type: 'scroll',
          top: 4,
          left: 12,
          right: 12,
          data: data.map((row) => privateText(row.name)),
          textStyle: { color: theme.text, fontFamily: theme.sans, fontSize: 13 },
          icon: 'roundRect',
          itemWidth: 11,
          itemHeight: 11,
          itemGap: 16,
          pageIconColor: theme.text,
          pageIconInactiveColor: theme.grid,
          pageTextStyle: { color: theme.muted },
        },
        tooltip: {
          trigger: 'axis',
          confine: true,
          renderMode: 'html',
          transitionDuration: 0,
          hideDelay: 0,
          axisPointer: {
            type: kind === 'bar' ? 'shadow' : kind === 'area' ? 'line' : 'cross',
            shadowStyle: { color: paint.modifyAlpha(theme.muted, 0.09) },
            snap: true,
            lineStyle: { color: theme.muted, width: 1, type: 'dashed' },
            crossStyle: { color: theme.muted, width: 1 },
            label: { backgroundColor: theme.panel, color: theme.text, fontFamily: theme.sans, fontSize: 12 },
          },
          backgroundColor: theme.tooltipBg,
          borderColor: theme.tooltipBorder,
          borderWidth: 1,
          padding: [8, 12],
          extraCssText: 'max-height:65vh;overflow:auto;box-shadow:none;',
          textStyle: { color: theme.tooltipText, fontFamily: theme.sans, fontSize: 13 },
          formatter: (input: unknown) => {
            const params = (Array.isArray(input) ? input : [input]) as {
              axisValue: number | string;
              value: number | [number, number | null];
              name: string;
            }[];
            if (!params.length) return '';
            if (kind === 'bar')
              return `${escape(privateText(params[0].name))} &nbsp; <b>${metric(typeof params[0].value === 'number' ? params[0].value : null)}</b> ${tr('个样本')}`;
            const x = Number(params[0].axisValue),
              heading = calendar ? new Date(x).toLocaleString() : `${escape(axisName)} ${number(x, 3)}`;
            return (
              `<div class="tooltip-title">${escape(heading)}</div>` +
              tooltipRows
                .filter(({ row }) => legend.current[privateText(row.name)] !== false)
                .map(({ row, emphasis }) => {
                  const value = atStep(row.main, x);
                  const text =
                    kind === 'area' && value != null ? metric(value) + (percent ? '%' : '') : precise(value);
                  return `<div class="tooltip-row"${emphasis}><span style="background:${color(row)}"></span><span>${escape(privateText(row.name))}</span><b>${text}</b></div>`;
                })
                .join('')
            );
          },
        },
        xAxis:
          kind === 'bar'
            ? {
                type: 'category',
                data: plotted.map((row) => privateText(row.name)),
                axisTick: { show: false },
                axisLine: { show: false },
                axisLabel: { color: theme.muted, fontSize: 12, margin: 12, hideOverlap: true },
              }
            : {
                type: calendar ? 'time' : 'value',
                scale: true,
                name: axisName,
                nameLocation: 'middle',
                nameGap: 26,
                axisLine: { show: false },
                axisTick: { show: false },
                ...(kind === 'area' || mean ? { min: 'dataMin', max: 'dataMax' } : {}),
                splitLine: { show: false },
                axisLabel: {
                  hideOverlap: true,
                  showMaxLabel: false,
                  formatter: axis === 'step' ? compactTick : undefined,
                  color: theme.muted,
                  fontSize: 12,
                },
                axisPointer: { snap: true },
              },
        yAxis: {
          type: 'value',
          min: kind === 'area' ? 0 : (range?.min ?? null),
          max: kind === 'area' && percent ? 100 : (range?.max ?? null),
          scale: kind !== 'bar',
          splitNumber: 4,
          interval: kind === 'area' && percent ? 25 : undefined,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: theme.grid, type: 'dashed', width: 1 } },
          axisLabel: {
            color: theme.muted,
            fontSize: 12,
            formatter: (v: number) =>
              kind === 'area' && percent
                ? v + '%'
                : Math.abs(v) >= 10000
                  ? v.toExponential(1)
                  : String(Number(v.toPrecision(4))),
          },
        },
        dataZoom: [{ type: 'inside', filterMode: 'filter', throttle: 50 }, zoomSlider(theme)],
        series,
      },
      { replaceMerge: ['series'], lazyUpdate: true },
    );
    const saved = viewParams().get('zoom.' + tag) || sessionStorage.getItem(zoomKey);
    if (saved && !element.current?.dataset.zoomRange) {
      const [start, end] = saved.split(':').map(Number);
      if (start >= 0 && end > start && end <= 100)
        instance.current?.dispatchAction({ type: 'dataZoom', start, end });
    }
  }, [
    plotted,
    mean,
    axis,
    kind,
    range,
    privacy,
    percent,
    zoomKey,
    axisName,
    cursorStep,
    probe,
    smoothingKey,
    expanded,
  ]);
  // Theme changes patch paint only: never refetch scalars, recreate charts or rebuild point arrays.
  useEffect(() => {
    const repaint = () => {
      const chart = instance.current;
      if (!chart || chart.isDisposed()) return;
      const theme = chartTheme();
      const lineSeries = plotted.flatMap((row) =>
        (row.rawOverlay ? ['raw', 'main'] : ['main']).map((layer) => ({
          id: `${row.key}#${layer}`,
          itemStyle: { color: color(row) },
          lineStyle: { color: color(row) },
          ...(kind === 'area' ? { areaStyle: bandFill(color(row)) } : {}),
          ...(mean && layer === 'main'
            ? {
                areaStyle: meanFill(color(row)),
                markPoint: { itemStyle: { borderColor: theme.surface } },
              }
            : {}),
        })),
      );
      chart.setOption(
        {
          textStyle: { color: theme.text, fontFamily: theme.sans },
          tooltip: {
            backgroundColor: theme.tooltipBg,
            borderColor: theme.tooltipBorder,
            textStyle: { color: theme.tooltipText },
            axisPointer: {
              lineStyle: { color: theme.muted },
              crossStyle: { color: theme.muted },
              shadowStyle: { color: paint.modifyAlpha(theme.muted, 0.09) },
              label: { backgroundColor: theme.panel, color: theme.text },
            },
          },
          legend: {
            textStyle: { color: theme.text },
            pageIconColor: theme.text,
            pageIconInactiveColor: theme.grid,
            pageTextStyle: { color: theme.muted },
          },
          xAxis: { name: kind === 'bar' ? '' : axisName, axisLabel: { color: theme.muted } },
          yAxis: { splitLine: { lineStyle: { color: theme.grid } }, axisLabel: { color: theme.muted } },
          dataZoom: [{ type: 'inside' }, zoomSlider(theme)],
          series:
            kind === 'bar'
              ? [
                  {
                    id: 'levels',
                    name: tr('最新值'),
                    label: { color: theme.text },
                    data: plotted.map(barItem),
                  },
                ]
              : lineSeries,
        },
        { lazyUpdate: true },
      );
    };
    window.addEventListener('tm-theme-change', repaint);
    window.addEventListener('tm-language-change', repaint);
    return () => {
      window.removeEventListener('tm-theme-change', repaint);
      window.removeEventListener('tm-language-change', repaint);
    };
  }, [plotted, kind, axisName, mean]);
  const names = data.map((row) => row.key).join(',');
  useEffect(() => {
    const selected: Record<string, boolean> = {};
    data.forEach((row) => {
      const previousName = legendNames.current.get(row.key) || privateText(row.name);
      const changed = hidden.includes(row.run.id) !== priorHidden.current.includes(row.run.id);
      selected[privateText(row.name)] =
        changed || legend.current[previousName] === undefined
          ? !hidden.includes(row.run.id)
          : legend.current[previousName];
      legendNames.current.set(row.key, privateText(row.name));
    });
    legend.current = selected;
    priorHidden.current = hidden;
    instance.current?.setOption({ legend: { selected } });
  }, [hidden, names, axis, privacy]);
  useEffect(() => {
    if (kind !== 'line' || smoothingKey !== 'compare') return;
    instance.current?.setOption(
      {
        series: plotted.flatMap((row) =>
          (row.rawOverlay ? ['raw', 'main'] : ['main']).map((layer) => ({
            id: `${row.key}#${layer}`,
            lineStyle: {
              opacity: (layer === 'raw' ? 0.28 : 1) * (highlighted && highlighted !== row.run.id ? 0.15 : 1),
            },
          })),
        ),
      },
      { lazyUpdate: true },
    );
  }, [highlighted, plotted, smoothingKey, kind]);
  const count = data.reduce((n, row) => n + row.values.points.length, 0),
    total = data.reduce((n, row) => n + row.values.total, 0),
    invalid = data.reduce((n, row) => n + row.values.nonfinite_count, 0);
  const focus =
    data.find(
      (row) =>
        row.run.id === highlighted &&
        legend.current[privateText(row.name)] !== false &&
        !hidden.includes(row.run.id),
    ) || data.find((row) => !hidden.includes(row.run.id) && legend.current[privateText(row.name)] !== false);
  const focusPlot = plotted.find((row) => row.key === focus?.key);
  const exact = focus?.values.stats;
  const summary = exact
    ? { value: exact.latest, previous: exact.previous }
    : kind === 'area' && focusPlot
      ? latest(focusPlot.main)
      : focus
        ? latest(focus.values.points)
        : { value: null, previous: null };
  const delta = summary.value !== null && summary.previous !== null ? summary.value - summary.previous : null;
  const parts = privateText(label).split('/');
  return (
    <div className="chart-slot">
      {expanded && (
        <div className="chart-modal-backdrop" onClick={() => setExpanded(false)} aria-hidden="true" />
      )}
      <Card
        ref={card}
        className={`chart-card ${expanded ? 'is-expanded' : ''}`}
        role={expanded ? 'dialog' : undefined}
        aria-modal={expanded ? true : undefined}
        aria-label={expanded ? tr('{0} 大图', { 0: label }) : undefined}
        data-kind={kind}
        data-percent={kind === 'area' ? String(percent) : undefined}
        data-tag={privateText(tag)}
        data-points={count}
        data-visible-curves={data.filter((row) => legend.current[privateText(row.name)] !== false).length}
        data-series-count={
          kind === 'bar' ? data.length : plotted.reduce((n, row) => n + (row.rawOverlay ? 2 : 1), 0)
        }
        data-clipped={range?.clipped || 0}
        data-sparse={plotted.some((row) => row.sparse)}
      >
        <div className="chart-heading">
          <div className="chart-title">
            <span className="chart-family">
              {parts.length > 1 ? parts.slice(0, -1).join(' / ') : tr('指标')}
            </span>
            <h3 title={privateText(label)}>{parts[parts.length - 1]}</h3>
          </div>
          {onPercentChange && (
            <label className="curriculum-scale">
              <input
                type="checkbox"
                checked={!percent}
                onChange={(e) => onPercentChange(!e.target.checked)}
              />
              {tr('显示原始数量')}
            </label>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="chart-expand"
            data-close-chart={expanded ? true : undefined}
            aria-label={expanded ? tr('关闭大图') : tr('放大图表 {0}', { 0: label })}
            onClick={() => setExpanded(!expanded)}
          >
            <Icon name={expanded ? 'close' : 'expand'} />
          </Button>
        </div>
        <div className="chart-stats">
          <span className="tiny muted">
            {kind === 'bar'
              ? tr('已采样地形等级')
              : kind === 'area' || (category === 'curriculum' && data.length > 1)
                ? `${tr('最新值')} ${privateText(focusPlot?.name || '')}`
                : focus && smoothingKey === 'compare'
                  ? tr('最新值') + ' · ' + runLabel(focus.run)
                  : tr('最新值')}
          </span>
          <strong className="mono" data-latest={summary.value ?? ''}>
            {loading && !data.length ? (
              <Skeleton style={{ width: 100, height: 24 }} />
            ) : kind === 'bar' ? (
              number(data.length)
            ) : (
              metric(summary.value)
            )}
          </strong>
          {kind !== 'bar' &&
            (category === 'curriculum' || data.some((row) => row.category === 'curriculum')) && (
              <span className="tiny muted">
                {kind === 'area'
                  ? percent
                    ? '%'
                    : tr('个样本')
                  : focusPlot?.unit === 'count'
                    ? tr('个样本')
                    : focusPlot?.unit === 'level'
                      ? tr('地形等级')
                      : tr('课程值')}
              </span>
            )}
          {kind !== 'bar' && (
            <span className="metric-delta mono">
              {delta === null
                ? tr('尚无前一点')
                : tr('较前一点') + ` Δ ${delta > 0 ? '+' : ''}${metric(delta)}`}
            </span>
          )}
          {(range?.clipped || 0) > 0 && (
            <span className="clip-badge" title={tr('量程使用1%–99%分位；原始数据保留。')}>
              {tr('超出各自分位范围')}: {range!.clipped}
            </span>
          )}
          {expanded && <span className="tiny muted">{tr('滚轮与底部滑条缩放 · Esc 关闭')}</span>}
        </div>
        {error && (
          <p className="chart-error" role="alert">
            {tr('读取失败：')}
            {privateText(error)}
          </p>
        )}
        {invalid > 0 && (
          <p className="chart-warning">
            {invalid}
            {tr('个 NaN / Inf 显示为断点')}
          </p>
        )}
        {!loading && !error && !total && (
          <p className="empty-chart">{tr('该指标暂无数据，其他曲线仍正常显示。')}</p>
        )}
        {loading && !data.length && (
          <div className="chart-loading">
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        )}
        <div
          ref={element}
          className="chart"
          role="img"
          aria-label={tr(kind === 'bar' ? '{0} 柱状图，支持滚轮缩放和拖动' : '{0} 曲线，支持滚轮缩放和拖动', {
            0: label,
          })}
        />
        {kind === 'line' && !meanLevels && (
          <AnalysisTools
            key={zoomKey}
            chart={instance}
            axis={axis}
            axisName={axisName}
            title={label}
            rows={plotted.filter(
              (row) => !hidden.includes(row.run.id) && legend.current[privateText(row.name)] !== false,
            )}
          />
        )}
        <footer className="chart-footer">
          {kind === 'line' && plotted.some((row) => row.strength > 0) && (
            <button aria-pressed={showRaw} onClick={() => toggleRaw(!showRaw)}>
              {tr(showRaw ? '隐藏原始线' : '显示原始线')}
            </button>
          )}
          {kind === 'bar' && (
            <span>
              {tr('最新快照 step')}{' '}
              {number(Math.max(0, ...data.flatMap((row) => row.values.points.map((p) => p[0]))))}
            </span>
          )}
          <span className="mono">
            {number(count)} / {number(total)}
            {tr('点')}
            {focus?.values.points.length && kind === 'line'
              ? ' · u' + focus.values.points[focus.values.points.length - 1][0]
              : ''}
          </span>
          <span>
            {loading
              ? tr('更新中')
              : plotted.some((row) => row.strength > 0) && kind === 'line'
                ? tr(showRaw ? '原始值 + EMA {0}' : 'EMA {0}', {
                    0: [...new Set(plotted.map((row) => row.strength.toFixed(2)))].join('/'),
                  })
                : tr('原始值')}
          </span>
        </footer>
      </Card>
    </div>
  );
}
