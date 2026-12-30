import type { Run } from '@/lib/api';
import { number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';

export function IterationTime({ run, link = false }: { run: Run; link?: boolean }) {
  const meta = run.metadata;
  const total = meta?.iteration_seconds;
  const compute = meta?.iteration_compute_seconds;
  const wait = meta?.iteration_wait_seconds;
  const step = meta?.iteration_timing_step;
  if (total == null && compute == null) return null;
  const label = tr(total == null ? '计算耗时' : '迭代耗时');
  return (
    <div className="iteration-time">
      {link && step != null ? <a href={`#/run/${run.id}/perf`}>{label} ↗</a> : <span>{label}</span>}
      <strong className="mono">{number(total ?? compute, 3)} {tr('s/轮')}</strong>
      {total != null && compute != null && (
        <span title={tr('计算包含采集和学习，等待为本轮主动让出的时间。总耗时还包括保存和日志等开销。')}>
          {tr('计算 {0} s', { 0: number(compute, 3) })}
          {wait != null && ' · ' + tr('等待 {0} s', { 0: number(wait, 3) })}
        </span>
      )}
      {step != null && step !== run.latest_step && <span>{tr('计时来自 Step {0}', { 0: number(step) })}</span>}
    </div>
  );
}
