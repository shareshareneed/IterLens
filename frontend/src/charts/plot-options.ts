import { color as paint } from 'echarts/core';
import type { chartTheme } from '@/lib/display';
import type { Theme } from '@/lib/theme-model';
import type { Point } from '@/lib/api';
export function compactTick(value: number) {
  const abs = Math.abs(value),
    scale = abs >= 1e9 ? 1e9 : abs >= 1e6 ? 1e6 : abs >= 1000 ? 1000 : 1;
  return `${Number((value / scale).toFixed(scale === 1 ? 2 : 1))}${scale === 1e9 ? 'G' : scale === 1e6 ? 'M' : scale === 1000 ? 'k' : ''}`;
}
export function quantileRange(points: Point[][]) {
  const finite = points.flatMap((row) =>
    row.flatMap((p) => (p[1] === null || !Number.isFinite(p[1]) ? [] : [p[1]])),
  );
  if (finite.length < 3) return null;
  finite.sort((a, b) => a - b);
  const q = (fraction: number) => {
    const i = (finite.length - 1) * fraction,
      a = Math.floor(i);
    return finite[a] + (finite[Math.ceil(i)] - finite[a]) * (i - a);
  };
  const low = q(0.01),
    high = q(0.99),
    margin = Math.max((high - low) * 0.08, Math.abs(low) * 0.01, 1e-9);
  const min = low - margin,
    max = high + margin,
    clipped = finite.filter((x) => x < min || x > max).length;
  return { min, max, clipped };
}
export const coreCurve = (category: string) => ['reward', 'episode_length', 'loss'].includes(category);
export function emaValue(run: string, category: string, _fallback: number) {
  try {
    const value = localStorage.getItem('tm.ema.' + run);
    if (value !== null && Number.isFinite(+value) && +value >= 0 && +value <= 0.98) return +value;
  } catch {}
  return coreCurve(category) ? 0.6 : 0;
}

function vertical(top: string, bottom: string) {
  return {
    type: 'linear' as const,
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom },
    ],
  };
}

export function barGradient(ink: string, { colors, mode, preset }: Theme) {
  const fade = preset === 'contrast' ? 0 : mode === 'dark' ? 0.3 : 0.08;
  const mix = [ink, colors['bg-card']];
  const gradient = vertical(ink, paint.lerp(fade, mix));
  gradient.colorStops.splice(1, 0, { offset: 0.035, color: paint.lerp(fade * 0.6, mix) });
  return gradient;
}

export function meanFill(ink: string) {
  return {
    origin: 'start' as const,
    color: vertical(paint.modifyAlpha(ink, 0.2), paint.modifyAlpha(ink, 0)),
  };
}

export function zoomSlider(theme: ReturnType<typeof chartTheme>) {
  return {
    type: 'slider' as const,
    height: 9,
    bottom: 5,
    borderColor: 'transparent',
    showDetail: false,
    showDataShadow: false,
    backgroundColor: paint.modifyAlpha(theme.muted, 0.1),
    fillerColor: paint.modifyAlpha(theme.muted, 0.16),
    handleSize: 15,
    handleStyle: { color: theme.muted, borderWidth: 0 },
    moveHandleSize: 4,
    moveHandleStyle: { color: paint.modifyAlpha(theme.muted, 0.32) },
    emphasis: { handleStyle: { color: theme.text } },
  };
}
