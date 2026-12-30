import { BarChart, LineChart } from 'echarts/charts';
import {
  MarkLineComponent,
  MarkPointComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { LabelLayout } from 'echarts/features';
import { useEffect, useRef, useState } from 'react';
import { viewParams } from '@/components/AnalysisLink';

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  LabelLayout,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
  CanvasRenderer,
]);
const linked = new Map<string, Set<echarts.ECharts>>();

export function useChartInstance(zoomKey: string, axis: string, kind: string, linkGroup?: string) {
  const element = useRef<HTMLDivElement>(null),
    card = useRef<HTMLDivElement>(null);
  const instance = useRef<echarts.ECharts>();
  const [expanded, setExpanded] = useState(false);
  const legend = useRef<Record<string, boolean>>({});
  const [, updateLegend] = useState(0);
  useEffect(() => {
    if (!expanded) return;
    const clearHover = () => {
      const charts = linkGroup ? linked.get(linkGroup) : [instance.current];
      for (const chart of charts || []) {
        if (!chart || chart.isDisposed()) continue;
        delete chart.getDom().dataset.linkedX;
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' }, { silent: true });
        chart.dispatchAction({ type: 'hideTip' }, { silent: true });
      }
    };
    clearHover();
    const previous = document.activeElement as HTMLElement | null,
      overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    card.current?.querySelector<HTMLButtonElement>('[data-close-chart]')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExpanded(false);
      }
      if (e.key !== 'Tab') return;
      const nodes = [
        ...(card.current?.querySelectorAll<HTMLElement>(
          'button, a, input, select, summary, [tabindex="0"]',
        ) || []),
      ].filter((n) => n.offsetParent !== null);
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      clearHover();
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, [expanded]);
  useEffect(() => {
    if (!element.current) return;
    delete element.current.dataset.zoomRange;
    const chart = echarts.init(element.current, undefined, { renderer: 'canvas' });
    instance.current = chart;
    let band = '';
    const clearBand = () => {
      if (band) chart.getDom().style.removeProperty(band);
      band = '';
    };
    if (kind === 'area') {
      // Moving vertically between bands doesn't refresh the axis tooltip.
      chart.on('mouseover', 'series.line', (event: unknown) => {
        clearBand();
        band = '--band-' + (event as { seriesIndex: number }).seriesIndex;
        chart.getDom().style.setProperty(band, 'color-mix(in srgb, var(--tooltip-text) 14%, transparent)');
      });
      chart.on('mouseout', clearBand);
      chart.on('globalout', clearBand);
    }
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(element.current);
    document.fonts.ready.then(() => {
      if (!chart.isDisposed()) chart.resize();
    });
    chart.on('legendselectchanged', (event: unknown) => {
      legend.current = (event as { selected: Record<string, boolean> }).selected;
      updateLegend((v) => v + 1);
    });
    chart.on('datazoom', (event: unknown) => {
      const payload = event as { start?: number; end?: number; batch?: { start?: number; end?: number }[] };
      const zoom = payload.batch?.[0] || payload;
      if (zoom.start != null && zoom.end != null) {
        chart.getDom().dataset.zoomRange = `${zoom.start}:${zoom.end}`;
        if (!viewParams().has('axis')) sessionStorage.setItem(zoomKey, `${zoom.start}:${zoom.end}`);
      }
    });
    let frame = 0;
    if (linkGroup && kind !== 'bar') {
      const peers = linked.get(linkGroup) || new Set<echarts.ECharts>();
      linked.set(linkGroup, peers);
      peers.add(chart);
      chart.on('updateAxisPointer', (event: unknown) => {
        const value = (event as { axesInfo?: { axisDim: string; value: number }[] }).axesInfo?.find(
          (a) => a.axisDim === 'x',
        )?.value;
        if (value === undefined || document.querySelector('.chart-card.is-expanded')) return;
        chart.getDom().dataset.linkedX = String(value);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (document.querySelector('.chart-card.is-expanded')) return;
          peers.forEach((other) => {
            if (other === chart || other.isDisposed()) return;
            const x = other.convertToPixel({ xAxisIndex: 0 }, value) as number;
            other.getDom().dataset.linkedX = String(value);
            // Linked charts share the crosshair, not floating tooltip panels.
            other.dispatchAction(
              {
                type: 'updateAxisPointer',
                currTrigger: 'mousemove',
                x,
                y: other.getHeight() / 2,
                axesInfo: [{ axisDim: 'x', axisIndex: 0, value }],
                tooltipOption: { showContent: false },
              },
              { silent: true },
            );
            other.dispatchAction({ type: 'hideTip' }, { silent: true });
          });
        });
      });
      chart.getZr().on('globalout', () => {
        cancelAnimationFrame(frame);
        peers.forEach((other) => {
          if (other.isDisposed()) return;
          delete other.getDom().dataset.linkedX;
          other.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' }, { silent: true });
          other.dispatchAction({ type: 'hideTip' });
        });
      });
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      if (linkGroup) {
        const peers = linked.get(linkGroup);
        peers?.delete(chart);
        if (!peers?.size) linked.delete(linkGroup);
      }
      clearBand();
      chart.dispose();
      instance.current = undefined;
    };
  }, [axis, linkGroup, kind, zoomKey]);
  return { card, element, instance, legend, expanded, setExpanded };
}
