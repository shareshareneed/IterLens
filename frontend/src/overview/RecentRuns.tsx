import { useState } from 'react';
import type { Run } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ago, date, number, runColor, states } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { endedRuns, endedStatus, endRecord, runContext, type EndedScope } from '@/lib/run-history';
import { EmptyState, Icon, StatusChip } from '@/components/ui';

export function RecentRange({
  days,
  setDays,
  compact = false,
}: {
  days: number | null;
  setDays: (v: number | null) => void;
  compact?: boolean;
}) {
  return (
    <label className="recent-range">
      {tr(compact ? '最近结束' : '时间范围')}
      <select
        aria-label={tr('最近结束时间范围')}
        value={days ?? 'all'}
        onChange={(e) => {
          const value = e.target.value === 'all' ? null : Number(e.target.value);
          setDays(value);
          localStorage.setItem('tm.recent-days', JSON.stringify(value));
        }}
      >
        <option value="1">{tr('最近24小时')}</option>
        <option value="7">{tr('最近7天')}</option>
        <option value="30">{tr('最近30天')}</option>
        <option value="all">{tr('全部时间')}</option>
      </select>
    </label>
  );
}

export function RecentRuns({
  rangeInHeader,
  ready,
  failure,
  runs,
  selection,
  toggle,
  now,
  days,
  setDays,
  counts,
}: {
  rangeInHeader: boolean;
  ready: boolean;
  failure: string;
  runs: Run[];
  selection: string[];
  toggle: (id: string) => void;
  now: number;
  days: number | null;
  setDays: (value: number | null) => void;
  counts?: Record<EndedScope, number>;
}) {
  const [scope, setScope] = useState<EndedScope>('completed');
  // The backend already applied the window at snapshot time.
  const windowDays = counts ? null : days;
  const completed = endedRuns(runs, 'completed', now, windowDays);
  const stopped = endedRuns(runs, 'stopped', now, windowDays);
  const filtered = scope === 'completed' ? completed : stopped;
  const link = `#/runs/${scope}` + (days === null ? '' : '?days=' + days);
  const total = counts?.[scope] ?? filtered.length;
  return (
    <section className="recent-runs" aria-labelledby="recent-runs-heading">
      <div className="section-heading">
        <h2 id="recent-runs-heading">
          <Icon name="clock" />
          {tr('最近结束')}
          <span className="count-pill mono">{ready ? total : '…'}</span>
        </h2>
        <div className="run-section-actions">
          {!rangeInHeader && <RecentRange days={days} setDays={setDays} />}
          <Button asChild variant="outline" size="sm">
            <a href={link}>
              {tr('查看全部')}
              <Icon name="arrow" />
            </a>
          </Button>
        </div>
      </div>
      {!ready ? (
        <p role="status">{failure ? tr('读取失败') : tr('加载中')}</p>
      ) : (
        <>
          <div className="recent-controls">
            <div className="run-scope-tabs" role="group" aria-label={tr('结束类型')}>
              <button
                type="button"
                aria-pressed={scope === 'completed'}
                onClick={() => setScope('completed')}
              >
                {tr('已完成')}
                <span className="mono">{counts?.completed ?? completed.length}</span>
              </button>
              <button type="button" aria-pressed={scope === 'stopped'} onClick={() => setScope('stopped')}>
                {tr('暂停／异常／停写')}
                <span className="mono">{counts?.stopped ?? stopped.length}</span>
              </button>
            </div>
            <span className="tiny muted">{tr('按结束记录倒序；缺少结束时间时使用最后日志。')}</span>
          </div>
          <Card className="recent-runs-card">
            {!filtered.length ? (
              <EmptyState
                icon="clock"
                title={
                  scope === 'completed' ? tr('所选时间内暂无已完成训练') : tr('所选时间内暂无暂停或停止记录')
                }
              >
                {tr('可扩大时间范围，或在全部 Run 中查看历史记录。')}
              </EmptyState>
            ) : (
              <ol className="recent-run-list">
                {filtered.slice(0, 6).map((run) => {
                  const event = endRecord(run),
                    status = endedStatus(run)!,
                    step = run.metadata?.iteration ?? run.latest_step ?? run.last_step;
                  const recent = event.time !== null && now - event.time <= 86400;
                  return (
                    <li key={run.id} data-run-id={run.id} className={recent ? 'is-recent' : ''}>
                      <input
                        type="checkbox"
                        aria-label={tr('对比 {0}/{1}', { 0: run.server, 1: run.name })}
                        checked={selection.includes(run.id)}
                        onChange={() => toggle(run.id)}
                      />
                      <div className="recent-run-time">
                        <span>
                          {event.reported
                            ? tr(status === 'completed' ? '完成时间' : '停止状态时间')
                            : tr('最后日志')}
                        </span>
                        <strong>{ago(event.time, now)}</strong>
                        <time
                          className="mono"
                          dateTime={
                            event.time === null ? undefined : new Date(event.time * 1000).toISOString()
                          }
                        >
                          {event.time === null ? tr('时间未记录') : date(event.time)}
                        </time>
                      </div>
                      <div className="recent-run-identity">
                        <a href={`#/run/${run.id}`} title={privateText(run.path)}>
                          <span className="run-color" style={{ background: runColor(run.id) }} />
                          {runContext(privateText(run.path)) || privateText(run.name)}
                        </a>
                        <div className="recent-run-source">
                          <span>{privateText(run.server)}</span>
                          <span>{privateText(run.name)}</span>
                          <ReleasedBadge run={run} />
                          {run.status === 'offline' && <span>{tr('当前服务器离线')}</span>}
                        </div>
                        <p className="recent-run-note" title={privateText(run.note?.text || '')}>
                          {privateText(run.note?.text || tr('尚未添加实验说明'))}
                        </p>
                        {!!run.note?.tags.length && (
                          <div className="recent-run-tags">
                            {run.note.tags.slice(0, 4).map((tag) => (
                              <Badge variant="outline" key={tag}>
                                {privateText(tag)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="recent-run-result">
                        <StatusChip state={status} label={tr(states[status])} />
                        <span>{tr('最终进度')}</span>
                        <strong className="mono">
                          {number(step)}
                          {run.metadata?.total_iterations != null && (
                            <small> / {number(run.metadata.total_iterations)}</small>
                          )}
                        </strong>
                      </div>
                      <div className="recent-run-links">
                        <a href={`#/run/${run.id}`}>
                          {tr('查看曲线')}
                          <Icon name="arrow" />
                        </a>
                        <a href={`#/run/${run.id}/config`}>{tr('配置与说明')}</a>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {total > 6 && (
              <div className="recent-runs-more">
                <span>{tr('显示最近 {0} 项，共 {1} 项', { 0: 6, 1: total })}</span>
                <a href={link}>{tr('查看全部')}</a>
              </div>
            )}
          </Card>
        </>
      )}
    </section>
  );
}

export function ReleasedBadge({ run }: { run: Run }) {
  return run.server_hidden ? (
    <Badge
      variant="outline"
      className="released-badge"
      title={tr('本地隐藏标记；保留历史曲线，不控制远程实例。')}
    >
      {run.server_removed ? tr('已从本地移除') : tr('服务器已释放')}
    </Badge>
  ) : null;
}
