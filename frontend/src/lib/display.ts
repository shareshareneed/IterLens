import { privateText } from './privacy';
import { experimentName } from './run-history';
import { translate as tr } from './i18n';
import type { Run, Tag } from './api';
import { runIndex, runPaint } from './theme';
import { getLanguage } from './i18n';

export const number = (value: number | null | undefined, digits = 0) =>
  value == null
    ? '—'
    : value.toLocaleString(getLanguage() === 'en' ? 'en-US' : 'zh-CN', { maximumFractionDigits: digits });
export const metric = (value: number | null | undefined) => {
  if (value == null) return '—';
  if (value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e6)) return value.toExponential(3);
  return value.toLocaleString(getLanguage() === 'en' ? 'en-US' : 'zh-CN', { maximumFractionDigits: 4 });
};
export const date = (time: number | null) =>
  time == null
    ? tr('尚无采集')
    : new Date(time * 1000).toLocaleString(getLanguage() === 'en' ? 'en-US' : 'zh-CN');
export function ago(time: number | null, now: number) {
  if (time == null) return tr('尚无数据');
  const seconds = Math.max(0, Math.floor(now - time));
  return seconds < 60
    ? tr('{0} 秒前', { 0: seconds })
    : seconds < 3600
      ? tr('{0} 分钟前', { 0: Math.floor(seconds / 60) })
      : tr('{0} 小时前', { 0: Math.floor(seconds / 3600) });
}
export const states: Record<string, string> = {
  running: '运行中',
  stalled: '进展停滞',
  finished: '已停止写入',
  offline: '离线',
  no_events: '无数据',
  paused: '已暂停',
  failed: '异常停止',
  completed: '已完成',
  blocked: '等待修复／准入',
  queued: '排队中',
  unknown: '状态未知',
  state_error: '状态读取异常',
  unrecognized: '未识别',
};
const rawStateLabel = (run: Run) =>
  run.status === 'no_events'
    ? run.source_type === 'tfevents'
      ? tr('无 event')
      : tr('无日志')
    : states[run.status] || run.status;
export const stateLabel = (run: Run) =>
  tr(run.activity_only && run.status === 'running' ? '日志活跃' : rawStateLabel(run));
export const colorIndex = runIndex;
export const runColor = runPaint;
export const runLabel = (run: Pick<Run, 'path' | 'name' | 'id'>) =>
  experimentName(privateText(run.path), privateText(run.name), run.id);
export const identifiedRun = (run: Pick<Run, 'path' | 'name' | 'id'>) => {
  const label = runLabel(run),
    suffix = ' · ' + run.id.slice(0, 6);
  return label.endsWith(suffix) ? label : label + suffix;
};
export const seriesName = (run: Run) => `${run.server} / ${runLabel(run)} [${run.id.slice(0, 5)}]`;

export function chartTheme() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    surface: token('--bg-card'),
    sans: token('--font-sans'),
    text: token('--text-secondary'),
    muted: token('--text-tertiary'),
    grid: token('--chart-grid'),
    tooltipText: token('--tooltip-text'),
    tooltipBorder: token('--tooltip-border'),
    tooltipBg: token('--tooltip-bg'),
    panel: token('--bg-elevated'),
  };
}

export function metricTitle(tag: Tag, rawName?: string) {
  const name = rawName ?? (tag.label || tag.tag);
  const terrain = getLanguage() === 'zh' && tag.curriculum?.label_zh;
  if (tag.curriculum?.level === null) {
    const title = tr('{0} / 平均课程等级', { 0: terrain || tag.curriculum.terrain });
    return rawName ? title + ' · ' + name : title;
  }
  return terrain ? terrain + ' · ' + name : name;
}
