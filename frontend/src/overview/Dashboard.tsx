import { endedRuns } from '@/lib/run-history';
import { useState } from 'react';
import { privateText } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';
import { readPreference } from '@/lib/metrics';
import { translate as tr } from '@/lib/i18n';
import { type Overview, type Run, type Server } from '@/lib/api';
import { ago, date, number } from '@/lib/display';
import { Icon, StatusChip, Skeleton } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GpuChip } from './GpuChip';
import { connection, ConnectionNotice, connectionSummary } from './Connection';

const labels = { online: '在线', connecting: '连接中', reconnecting: '重连中', degraded: '采集异常', offline: '离线' };

export function KpiStrip({
  overview,
  now,
  last,
  running,
  refresh,
}: {
  overview: Overview;
  now: number;
  last: number | null;
  running: number;
  refresh: () => void;
}) {
  const { visible, online, retrying } = connectionSummary(overview.servers);
  const gpus = online.flatMap((s) => s.gpus.map((g) => ({ g, s })));
  const loads = gpus.flatMap(({ g }) => g.utilization == null ? [] : [g.utilization]);
  const mean = loads.length ? loads.reduce((sum, value) => sum + value, 0) / loads.length : null;
  const low = gpus.filter(
    ({ s, g }) =>
      g.utilization != null &&
      g.utilization < 10 &&
      g.memory_total &&
      g.memory_used != null &&
      g.memory_used < g.memory_total * 0.1 &&
      !overview.runs.some(
        (r) =>
          r.server === s.name &&
          r.status === 'running' &&
          r.metadata?.gpu_assignment?.indices.includes(Number(g.index)),
      ),
  );
  const completed = overview.completed_24h ?? endedRuns(overview.runs, 'completed', now, 1).length;
  const source = tr(
    online.length && online.every((s) => s.local)
      ? '本地日志'
      : online.some((s) => s.local)
        ? '本地与远程采集'
        : 'SSH 只读采集',
  );
  const gpuHint = tr('负载与显存均低于 10% · 租约未知');
  return (
    <div className="kpi-strip">
      <Card className="overview-activity">
        <div className="kpi" title={tr('按日志写入活动统计')}>
          <span><Icon name="chart" />{tr('活跃实验')}</span>
          <strong>{number(running)} <small>/ {number(overview.total ?? overview.runs.length)}</small></strong>
        </div>
        <a className="kpi" href="#/runs/completed?days=1">
          {tr('近 24 小时完成')} <b>{number(completed)}</b><Icon name="chevron" />
        </a>
      </Card>
      <Card className="overview-servers">
        <a className="kpi" href="#/resources" title={source} data-offline={visible.some((s) => connection(s) === 'offline')}>
          <span><Icon name="server" />{tr('服务器在线')}<Icon name="chevron" /></span>
          <strong>{online.length} <small>/ {visible.length}</small></strong>
          {!!retrying && <div>{tr('{0} 台重连中', { 0: retrying })}</div>}
        </a>
        <div className="kpi-sync">
          <div>
            <span>{tr('最近采集')} · {tr('每 {0} 秒', { 0: overview.poll_interval_sec })}</span>
            <div><b>{last ? new Date(last * 1000).toLocaleTimeString(undefined, { hour12: false }) : '—'}</b> {ago(last, now)}</div>
          </div>
          <Button variant="outline" size="icon" onClick={refresh} title={tr('刷新数据')} aria-label={tr('刷新数据')}>
            <Icon name="refresh" />
          </Button>
        </div>
      </Card>
      <Card className="overview-devices">
        <a className="kpi" href="#/resources">
          <span><Icon name="gpu" />{tr('平均 GPU 利用率')}<Icon name="chevron" /></span>
          <strong>{mean == null ? '—' : <>{number(mean, 1)}<small>%</small></>}</strong>
          {gpus.length ? (
            <div title={gpuHint}>
              {tr('低负载 GPU')} <b>{low.length} / {gpus.length}</b>
              <span className="sr-only">{gpuHint}</span>
            </div>
          ) : <div>{tr('等待设备信息；日志采集仍可独立工作。')}</div>}
        </a>
        {!!gpus.length && (
          <div className="gpu-deck" role="group" aria-label={tr('GPU 利用率')}>
            {gpus.map(({ s, g }) => (
              <GpuChip key={s.name + ':' + g.index} server={s.name} gpu={g} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function ServerCard({
  server,
  runs,
  now,
  remove,
}: {
  server: Server;
  runs: Run[];
  now: number;
  remove: () => void;
}) {
  const key = 'tm.gpu-view.' + identityCode(server.name);
  const state = connection(server);
  const [view, setView] = useState<string | null>(() => readPreference(key, null));
  const compact = (view || (server.gpus.length >= 4 ? 'compact' : 'detailed')) === 'compact';
  function toggleView() {
    const value = compact ? 'detailed' : 'compact';
    setView(value);
    localStorage.setItem(key, value);
  }
  return (
    <Card
      className={`server-card ${state === 'offline' ? 'is-offline' : ''}`}
      id={'server-' + identityCode(server.name)}
      tabIndex={-1}
      aria-label={privateText(server.name)}
    >
      <header className="server-title">
        <span className="server-icon">
          <Icon name="server" />
        </span>
        <div>
          <h3>{privateText(server.name)}</h3>
          <span className="server-host mono">
            {server.ssh_host === 'local' ? 'local / mock' : privateText(server.ssh_host)}
          </span>
        </div>
        <div className="server-actions">
          <Button variant="ghost" size="sm" aria-label={tr('GPU显示模式')} onClick={toggleView}>
            {compact ? tr('详细') : tr('紧凑')}
          </Button>
          <StatusChip
            state={state === 'online' ? 'running' : state === 'offline' ? 'offline' : 'queued'}
            label={tr(labels[state])}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={remove}
            aria-label={tr('移除服务器 {0}', { 0: server.name })}
          >
            {tr('移除')}
          </Button>
        </div>
      </header>
      <ConnectionNotice server={server} />
      <div className={`gpu-list ${compact ? 'gpu-compact' : ''}`}>
        {server.gpus.map((gpu) =>
          compact ? (
            <div className="gpu-compact-row" key={gpu.index}>
              <span className="mono">GPU {gpu.index}</span>
              <div>
                <span className="compact-caption">
                  {tr('利用率')} <b>{number(gpu.utilization)}%</b>
                </span>
                <div className="meter">
                  <span style={{ width: `${Math.min(100, gpu.utilization || 0)}%` }} />
                </div>
              </div>
              <div>
                <span className="compact-caption">
                  {tr('显存')}{' '}
                  <b>
                    {number(gpu.memory_used === null ? null : gpu.memory_used / 1024, 1)} /{' '}
                    {number(gpu.memory_total === null ? null : gpu.memory_total / 1024, 1)} GiB
                  </b>
                </span>
                <div className="meter memory">
                  <span
                    style={{
                      width: `${gpu.memory_total ? Math.min(100, ((gpu.memory_used || 0) / gpu.memory_total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
              <span
                className={`temperature mono ${(gpu.temperature || 0) >= 80 ? 'is-hot' : (gpu.temperature || 0) >= 70 ? 'is-warm' : ''}`}
              >
                {number(gpu.temperature)}°C
              </span>
            </div>
          ) : (
            <div className="gpu-row" key={gpu.index}>
              <div className="gpu-heading">
                <span className="gpu-index mono">GPU {gpu.index}</span>
                <strong title={privateText(gpu.name)}>
                  {privateText(gpu.name.replace('NVIDIA GeForce ', ''))}
                </strong>
                <span
                  title={tr('温度提示：70°C 为琥珀色，80°C 为红色')}
                  className={`temperature mono ${(gpu.temperature || 0) >= 80 ? 'is-hot' : (gpu.temperature || 0) >= 70 ? 'is-warm' : ''}`}
                >
                  {number(gpu.temperature)}
                  <small>°C</small>
                </span>
              </div>
              <div className="gpu-meters">
                <div
                  className="gpu-dial"
                  role="progressbar"
                  aria-label={tr('GPU {0} 利用率', { 0: gpu.index })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={gpu.utilization ?? undefined}
                >
                  <svg viewBox="0 0 80 80" aria-hidden="true">
                    <circle className="dial-track" cx="40" cy="40" r="33" />
                    <circle
                      className="dial-value"
                      cx="40"
                      cy="40"
                      r="33"
                      pathLength="100"
                      strokeDasharray={`${Math.min(100, Math.max(0, gpu.utilization || 0))} 100`}
                    />
                  </svg>
                  <div>
                    <strong className="mono">
                      {number(gpu.utilization)}
                      <small>%</small>
                    </strong>
                    <span>{tr('利用率')}</span>
                  </div>
                </div>
                <div>
                  <div className="meter-caption">
                    <span>{tr('显存')}</span>
                    <strong className="mono">
                      {number(gpu.memory_used === null ? null : gpu.memory_used / 1024, 1)}
                      <small>
                        {' '}
                        / {number(gpu.memory_total === null ? null : gpu.memory_total / 1024, 1)} GiB
                      </small>
                    </strong>
                  </div>
                  <div className="meter memory">
                    <span
                      style={{
                        width: `${gpu.memory_total ? Math.min(100, ((gpu.memory_used || 0) / gpu.memory_total) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ),
        )}
      </div>
      {!server.gpus.length && (
        <p className="server-message">
          {privateText(server.gpu_error) || tr('等待设备信息；日志采集仍可独立工作。')}
        </p>
      )}
      {server.error && (
        <details className="server-message">
          <summary>{tr('采集诊断')}</summary>
          {privateText(server.error)}
        </details>
      )}
      {server.gpu_error && server.gpus.length > 0 && (
        <p className="server-message error-text">{privateText(server.gpu_error)}</p>
      )}
      <footer className="server-footer">
        <span>
          <b className="mono">{server.run_count ?? runs.length}</b>
          {tr('个 Run')}
          <span className="separator" />
          <b className="mono">{server.running_count ?? runs.filter((r) => r.status === 'running').length}</b>
          {tr('个在写入')}
        </span>
        <span title={date(server.last_success)}>{ago(server.last_success, now)}</span>
      </footer>
    </Card>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" role="status" aria-label={tr('正在加载训练数据')}>
      <Skeleton className="skeleton-kpis" />
      <div className="server-grid">
        <Skeleton className="server-skeleton" />
        <Skeleton className="server-skeleton" />
      </div>
      <Skeleton className="table-skeleton" />
    </div>
  );
}
