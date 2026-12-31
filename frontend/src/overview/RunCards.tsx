import { IterationTime } from '@/components/IterationTime';
import Sparkline from '@/components/Sparkline';
import { Icon, StatusChip } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Run, Server } from '@/lib/api';
import { hasLiveSample, runIssue } from './Connection';
import { ago, date, metric, number, stateLabel } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { duration } from '@/lib/metrics';
import { privateJSON, privateText } from '@/lib/privacy';
import { experimentName } from '@/lib/run-history';

import { Focus, RunMetrics } from './RunMetrics';

export function RunProgress({ run, now }: { run: Run; now: number }) {
  const meta = run.metadata || {},
    current = meta.iteration;
  const total = meta.total_iterations && meta.total_iterations > 0 ? meta.total_iterations : null;
  const percent =
    total && current != null ? Math.min(100, Math.max(0, Math.floor((current * 1000) / total) / 10)) : null;
  const eta =
    meta.eta_seconds == null
      ? null
      : Math.max(
          0,
          meta.eta_seconds -
            (run.status === 'running' && meta.updated_at ? Math.max(0, now - meta.updated_at) : 0),
        );
  if (total == null && eta == null && meta.elapsed_seconds == null) return <IterationTime run={run} link />;
  return (
    <div className="run-progress">
      <div className="progress-caption">
        {total && (
          <strong>
            {number(current)} <span>/ {number(total)}</span>
          </strong>
        )}
        {eta != null && <span>ETA {duration(eta)}</span>}
        {percent != null && <b>{percent}%</b>}
      </div>
      {total && (
        <div
          className="meter progress-meter"
          role="progressbar"
          aria-label={tr('{0} 迭代进度', { 0: run.name })}
          aria-valuenow={current == null ? undefined : Math.min(total, Math.max(0, current))}
          aria-valuemax={total}
          aria-valuemin={0}
        >
          {percent != null && <span style={{ width: percent + '%' }} />}
        </div>
      )}
      <IterationTime run={run} link />
      {meta.elapsed_seconds != null && (
        <span className="elapsed-caption">
          {tr('已用')}
          <b className="mono">{duration(meta.elapsed_seconds)}</b>
        </span>
      )}
    </div>
  );
}

export function RunGpu({ run }: { run: Run }) {
  if (run.status !== 'running') return null;
  const gpu = run.metadata?.gpu_assignment;
  if (!gpu?.indices.length) return <span className="run-gpu">{tr('GPU 待确认')}</span>;
  const actual = gpu.source === 'compute';
  const text = gpu.indices.map((i) => 'GPU ' + i).join(' / ');
  return (
    <span
      className="run-gpu mono"
      title={tr(actual ? '训练进程使用的物理 GPU' : '根据训练进程可见的设备 UUID 或单卡掩码匹配物理卡号')}
    >
      {actual ? text : tr('可见 {0}', { 0: text })}
    </span>
  );
}

export function RunCards({
  runs,
  servers,
  selection,
  toggle,
  now,
}: {
  runs: Run[];
  servers: Server[];
  selection: string[];
  toggle: (id: string) => void;
  now: number;
}) {
  return (
    <section className="active-runs">
      <div className="section-heading">
        <h2>
          {tr('活跃实验')}
          <span className="count-pill mono">{runs.length}</span>
        </h2>
        <div className="run-section-actions">
          <Button asChild variant="outline" size="sm">
            <a href="#/runs">
              {tr('全部实验')}
              <Icon name="arrow" />
            </a>
          </Button>
          {selection.length >= 2 && (
            <a href="#/compare">
              {tr('对比所选（')}
              {selection.length}）
            </a>
          )}
        </div>
      </div>
      {!runs.length ? (
        <p className="no-active-runs">
          {tr('当前没有正在运行的训练')}
          <span>{tr('已结束的训练可在下方“最近结束”中查看。')}</span>
        </p>
      ) : (
        <div className="active-run-grid">
          {runs.map((run) => {
            const host = servers.find((s) => s.name === run.server);
            const cached = host && !hasLiveSample(host) && host.last_success;
            const sampleTime = cached || now;
            const path = privateText(run.path),
              stage = privateText(run.name);
            const name = experimentName(path, stage, run.id);
            const step = run.latest_step ?? run.last_step;
            const loss = !run.primary?.custom && run.summary?.distillation_loss;
            return (
              <Card className="active-run-card" key={run.id} data-run-id={run.id}>
                <header>
                  <input
                    type="checkbox"
                    aria-label={tr('对比 {0}/{1}', { 0: run.server, 1: name })}
                    checked={selection.includes(run.id)}
                    onChange={() => toggle(run.id)}
                  />
                  <a href={`#/run/${run.id}`} title={path}>
                    {name}
                  </a>
                  {host?.connection_state === 'reconnecting'
                    ? <StatusChip state="queued" label={tr('重连中')} />
                    : <StatusChip state={run.status} label={stateLabel(run)} />}
                </header>
                <div className="active-run-source" title={run.source_type}>
                  {name !== stage && !name.startsWith(stage + ' · ') && <span>{stage}</span>}
                  <span>{privateText(run.server)}</span>
                  {cached && <span>{tr('上次采集 {0}', { 0: date(cached) })}</span>}
                  <RunGpu run={run} />
                </div>
                <RunProgress run={run} now={sampleTime} />
                <RunMetrics run={run} />
                <div className="trend-caption">
                  {loss && (
                    <span>
                      {tr('蒸馏损失')} {metric(loss.value)}
                    </span>
                  )}
                  {step != null && (step !== run.metadata?.iteration || !run.metadata?.total_iterations) && (
                    <span>Step {number(step)}</span>
                  )}
                </div>
                {run.primary ? (
                  <a className="metric-trace" href={`#/run/${run.id}`} aria-label={tr('查看曲线') + ' · ' + name}>
                    <Sparkline run={run} wide />
                  </a>
                ) : (
                  <a className="empty-trace" href={'#/run/' + run.id}>
                    <Icon name="chart" />
                    {tr('选择主指标')}
                    <Icon name="arrow" />
                  </a>
                )}
                <div className="pulse-key">
                  {run.primary && (
                    <span>
                      {run.pulse?.samples != null && run.pulse.samples < 1000
                        ? tr('已记录 {0} 条', { 0: run.pulse.samples })
                        : tr('近 1000 Step')}
                      {run.pulse?.step != null &&
                        run.metadata?.iteration != null &&
                        run.metadata.iteration - run.pulse.step > 5 && (
                          <span className="metric-lag">
                            {' · '}{tr('指标落后 {0} 轮', { 0: run.metadata.iteration - run.pulse.step })}
                          </span>
                        )}
                    </span>
                  )}
                  {run.pulse?.finish && run.primary && run.metadata?.eta_seconds == null && (
                    <span title={tr('按最近 100 个采样间隔估算，未扣除暂停')}>
                      {tr('预计')}{' '}
                      {new Date(run.pulse.finish * 1000).toLocaleString([], {
                        hourCycle: 'h23',
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {duration(Math.max(0, run.pulse.finish - sampleTime))}
                    </span>
                  )}
                </div>
                <Focus run={run} />
                <div className="pulse-links">
                  <a href={`#/run/${run.id}/lab`}>{tr('测评与记录')}</a>
                  {run.has_course && <a href={`#/run/${run.id}/curriculum`}>{tr('课程')}</a>}
                  <a href={`#/run/${run.id}`}>{tr('查看曲线')} <Icon name="arrow" /></a>
                </div>
                <footer>
                  {run.pulse ||
                  run.note?.text ||
                  run.note?.tags.length ||
                  Object.keys(run.config_summary || {}).length ? (
                    <details>
                      <summary>
                        <Icon name="chevron" />
                        {tr('统计与说明')}
                      </summary>
                      {run.pulse && run.primary && (
                        <div className="pulse-key">
                          {run.pulse.step != null && <span>Step {number(run.pulse.step)}</span>}
                          {run.pulse.seconds != null && (
                            <span>{tr('近 100 个间隔')} · {number(run.pulse.seconds, 2)} s/Step</span>
                          )}
                          <span title={tr('最近 500 条与前 500 条均值之差')}>
                            {tr('均值 500')} <b>{metric(run.pulse.avg)}</b>{' '}
                            {run.pulse.avg != null && run.pulse.prior != null && (
                              <>Δ {metric(run.pulse.avg - run.pulse.prior)}</>
                            )}
                          </span>
                          {run.pulse.sd != null && run.pulse.priorSd != null && (
                            <span title={tr('标准差变化 · 前 500 → 近 500')}>
                              σ {number(run.pulse.priorSd, 2)} → {number(run.pulse.sd, 2)}
                            </span>
                          )}
                        </div>
                      )}
                      <p className="run-note-line">
                        {privateText(run.note?.text)}
                        {run.note?.tags.map((tag) => (
                          <span key={tag}>{privateText(tag)}</span>
                        ))}
                      </p>
                      {Object.keys(run.config_summary || {}).length > 0 && (
                        <div className="run-config-summary">
                          {Object.entries(run.config_summary || {}).map(([key, value]) => (
                            <span key={key} title={privateText(key)}>
                              {privateText(key)} <b>{privateJSON(value, key)}</b>
                            </span>
                          ))}
                        </div>
                      )}
                    </details>
                  ) : (
                    <span>{run.source_type}</span>
                  )}
                  <time title={date(run.last_event_time)}>{ago(run.last_event_time, now)}</time>
                </footer>
                {run.error && <p className="error-text tiny">{runIssue(run.error) || privateText(run.error)}</p>}
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
