import { KpiStrip, ServerCard } from './Dashboard';
import { Health, SinceVisit } from './Health';
import { RecentRuns } from './RecentRuns';
import { RunCards } from './RunCards';
import { type Overview, type Server } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';
import { Icon } from '@/components/ui';

import { useNow } from '@/components/RelativeTime';

type Props = {
  overview: Overview;
  rangeInHeader: boolean;
  ready: boolean;
  failure: string;
  selection: string[];
  toggle: (id: string) => void;
  recentDays: number | null;
  setRecentDays: (v: number | null) => void;
  refresh: () => Promise<void>;
  setError: (v: string) => void;
};

export function OverviewPage({
  overview,
  ready,
  rangeInHeader,
  failure,
  selection,
  toggle,
  recentDays,
  setRecentDays,
  refresh,
  setError,
}: Props) {
  const now = useNow();
  const runs = overview.runs;
  const activeRuns = runs.filter((r) => r.status === 'running' && !r.server_hidden);
  const resources = overview.servers.filter((s) => !s.hidden);
  const retired = overview.servers.filter((s) => s.hidden);
  async function removeServer(server: Server) {
    if (
      !confirm(
        tr('从本地隐藏 {0} 并清理原始日志缓存？历史曲线保留，不影响远端训练。离线后重新上线会自动恢复。', {
          0: server.name,
        }),
      )
    )
      return;
    try {
      const result = await fetch(`/api/servers/${encodeURIComponent(server.name)}`, { method: 'DELETE' });
      if (!result.ok) throw new Error(await result.text());
      await refresh();
    } catch (e) {
      setError(tr('本地移除失败：{0}', { 0: e }));
    }
  }
  const lastCollected = Math.max(0, ...resources.map((s) => s.last_success || 0)) || null;

  function serverCard(server: Server) {
    return (
      <ServerCard
        key={identityCode(server.name)}
        server={server}
        runs={runs.filter((r) => r.server === server.name)}
        now={now}
        remove={() => removeServer(server)}
      />
    );
  }
  return (
    <>
      {(overview.total ?? runs.length) === 0 && (
        <Card className="first-run">
          <h2>{tr('接入自己的日志')}</h2>
          <p>{tr('在启动目录运行一条命令。确认来源后自动刷新，无需修改训练代码。')}</p>
          <div className="setup-grid">
            <div>
              {tr('本地日志')}
              <code>iterlens add /path/to/run</code>
            </div>
            <div>
              {tr('远程 SSH')}
              <code>{privateText('iterlens add user@host:/srv/training/run')}</code>
            </div>
            <div>
              {tr('演示工作区')}
              <code>iterlens demo</code>
            </div>
          </div>
          <a href="/#/guide/02-servers">{tr('查看完整接入说明')}</a>
        </Card>
      )}
      <KpiStrip
        overview={overview}
        now={now}
        last={lastCollected}
        running={activeRuns.length}
        refresh={refresh}
      />
      <Health data={overview} />
      {ready && <SinceVisit data={overview} />}
      <RunCards runs={activeRuns} servers={resources} selection={selection} toggle={toggle} now={now} />
      <RecentRuns
        rangeInHeader={rangeInHeader}
        ready={ready}
        failure={failure}
        runs={runs}
        selection={selection}
        toggle={toggle}
        now={now}
        days={recentDays}
        setDays={setRecentDays}
        counts={overview.recent_counts}
      />
      <div className="section-heading">
        <h2>{tr('计算资源')}</h2>
      </div>
      <div className="server-grid">{resources.map(serverCard)}</div>
      {retired.length > 0 && (
        <details className="archive-section offline-archive">
          <summary>
            <Icon name="chevron" />
            <h2>{tr('已离线服务器')}</h2>
            <span className="count-pill mono">{retired.length}</span>
            <span className="tiny muted">
              {tr('离线超过')}
              {overview.offline_hide_hours ?? 6}
              {tr('小时或已从本地移除，重新上线自动恢复')}
            </span>
          </summary>
          <div className="server-grid">{retired.map(serverCard)}</div>
        </details>
      )}
      <p className="workspace-note">
        <Icon name="lock" />
        {tr('状态表示日志写入活动；“已停止写入”不等于训练成功完成。离线时保留已采集数据。')}
      </p>
    </>
  );
}
