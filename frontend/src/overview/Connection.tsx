import type { Server } from '@/lib/api';
import { date } from '@/lib/display';
import { privateText } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { Icon } from '@/components/ui';

export const connection = (s: Server) => s.connection_state ?? (s.online ? 'online' : 'offline');

// A partial directory scan still contains fresh GPU and host samples.
export function hasLiveSample(s: Server) {
  return s.online && (connection(s) === 'online' || s.error_kind === 'source');
}

export function connectionSummary(servers: Server[] = []) {
  const visible = servers.filter((s) => !s.hidden);
  const retrying = visible.filter((s) => s.connection_state === 'reconnecting').length;
  return { visible, online: visible.filter(hasLiveSample), retrying };
}

export function runIssue(error: string) {
  if (error.startsWith('Parse:')) return tr('指标解析失败');
  if (error.startsWith('SSH:')) return tr('日志传输中断');
  if (error.startsWith('Cache:')) return tr('本地缓存读写失败');
  if (error.startsWith('Sync:')) return tr('日志同步失败');
}

export function connectionIssue(server: Server) {
  switch (connection(server)) {
    case 'offline': return tr('采集离线，远端进程状态待确认');
    case 'degraded': return server.error_kind === 'source'
      ? tr('部分日志目录读取失败，其他数据仍在更新')
      : tr('采集未完成，正在重试');
  }
}

export function ConnectionNotice({ server }: { server: Server }) {
  const state = connection(server);
  const message = state === 'reconnecting'
    ? tr('重连中 · 连续失败 {0}/3 次', { 0: server.failures })
    : connectionIssue(server);
  if (!message) return null;
  return (
    <div className="stale-notice" data-state={state} role="status">
      <Icon name={state === 'reconnecting' ? 'refresh' : 'warning'} />
      <span>
        {privateText(server.name)} · {message}
        {!hasLiveSample(server) && (server.last_success
          ? tr(' · 显示 {0} 的缓存数据', { 0: date(server.last_success) })
          : tr('，尚无成功采集'))}
      </span>
    </div>
  );
}
