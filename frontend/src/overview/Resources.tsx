import { useMemo, useState } from 'react';
import type { GPU, Overview, Run, Server } from '@/lib/api';
import { date, number, runLabel } from '@/lib/display';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { useData } from '@/lib/data';
import { privacyEnabled, privateText } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';
import { ConnectionNotice, hasLiveSample } from './Connection';

type Host = {
  disk_device?: string;
  time: number;
  disk_root?: string;
  disk_gib?: number;
  available_gib?: number;
  gpus: GPU[];
};
function DiskEstimate({ server, runs }: { server: Server; runs: Run[] }) {
  const h = server.host;
  if (!hasLiveSample(server) || h?.disk_gib == null) return null;
  const affected = runs.filter(
    (r) =>
      r.status === 'running' &&
      r.server === server.name &&
      h.disk_device &&
      r.metadata?.disk_device === h.disk_device,
  );
  const low = h.disk_gib < 10 || (h.disk_hours ?? Infinity) < 24;
  return (
    <div className="disk-estimate" data-low={low}>
      <div className="lab-bar">
        <b>{tr('采样盘剩余 {0} GiB', { 0: number(h.disk_gib, 2) })}</b>
        {!privacyEnabled() && h.disk_mount && <code>{privateText(h.disk_mount)}</code>}
        {h.disk_device && (
          <span>
            {tr('设备号')} {privacyEnabled() ? identityCode(h.disk_device) : privateText(h.disk_device)}
          </span>
        )}
        {h.disk_hours != null ? (
          <>
            <strong>{tr('预计约 {0} 小时耗尽', { 0: number(h.disk_hours, 1) })}</strong>
            <span>
              {tr('近 {0} 分钟净消耗 {1} GiB/h', { 0: number(h.disk_minutes), 1: number(h.disk_rate, 3) })}
            </span>
          </>
        ) : (
          <span>
            {h.disk_trend ? tr('未观察到持续净消耗，暂不推算') : tr('连续采样不足 30 分钟，暂不推算')}
          </span>
        )}
      </div>
      <div className="lab-bar">
        {tr('同盘在训任务')}
        {affected.length ? (
          affected.map((r) => (
            <a key={r.id} href={'#/run/' + r.id + '/perf'}>
              {runLabel(r)}
            </a>
          ))
        ) : (
          <span>{tr('未确认同盘任务')}</span>
        )}
      </div>
    </div>
  );
}
function History({ s, time, runs }: { s: Server; time: number; runs: Run[] }) {
  const lang = useLanguage();
  const [hours, range] = useState(24);
  const { data, error } = useData<Host[]>(
    '/api/resources?server=' + encodeURIComponent(s.name) + '&hours=' + hours,
    Math.floor(time / 60),
  );
  const tracks = useMemo(() => {
    if (!data) return [];
    const ids = [...new Set(data.flatMap((x) => x.gpus.map((g) => g.index)))];
    return [
      [tr('可用内存') + ' GiB', data.map((x) => x.available_gib)] as const,
      [tr('文件系统可用') + ' GiB', data.map((x) => x.disk_gib)] as const,
      ...ids.flatMap((id) => {
        const readings = data.map((x) => x.gpus.find((g) => g.index === id));
        return [
          [`GPU ${id} · %`, readings.map((g) => g?.utilization)] as const,
          [`GPU ${id} · MiB`, readings.map((g) => g?.memory_used)] as const,
        ];
      }),
    ];
  }, [data, lang]);
  return (
    <section className="lab-card">
      <div className="lab-bar">
        <h2>{privateText(s.name)}</h2>
        <select aria-label={tr('时间范围')} value={hours} onChange={(e) => range(Number(e.target.value))}>
          {[1, 6, 24, 168].map((v) => (
            <option key={v} value={v}>
              {v} h
            </option>
          ))}
        </select>
        {!!data?.length && (
          <small>
            {date(data[0].time)} – {date(data[data.length - 1].time)}
          </small>
        )}
      </div>
      <ConnectionNotice server={s} />
      <DiskEstimate server={s} runs={runs} />
      {!privacyEnabled() && !!data?.length && (
        <p className="muted">
          {tr('最近采样目录')} · {privateText(data[data.length - 1].disk_root || '—')}
        </p>
      )}
      {!data?.length ? (
        <p>{error || tr('等待采样')}</p>
      ) : (
        <div className="tracks">
          {tracks.map(([name, values]) => {
            const top = Math.max(1, ...values.map((x) => x ?? 0));
            let d = '';
            values.forEach((value, i) => {
              if (value != null)
                d +=
                  (i &&
                  values[i - 1] != null &&
                  data[i].time - data[i - 1].time <= 120 &&
                  (name !== tr('文件系统可用') + ' GiB' ||
                    (data[i].disk_device || data[i].disk_root) ===
                      (data[i - 1].disk_device || data[i - 1].disk_root))
                    ? 'L'
                    : 'M') +
                  (
                    ((data[i].time - data[0].time) /
                      Math.max(60, data[data.length - 1].time - data[0].time)) *
                    260
                  ).toFixed(2) +
                  ' ' +
                  (54 - (value / top) * 48).toFixed(2);
            });
            return (
              <div key={name}>
                <span>{name}</span>
                <b>{number(values[values.length - 1], 1)}</b>
                <svg viewBox="0 0 260 56" role="img" aria-label={name}>
                  <path d={d} fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
export default function Resources({ data }: { data: Overview }) {
  return (
    <>
      <h1>{tr('资源与性能')}</h1>
      <p className="muted">
        {tr('每分钟保留最后一次采样，保存 7 天。磁盘对应首个发现目录所在的文件系统。低负载不代表空闲租约。')}
      </p>
      <p className="muted">
        {tr(
          '同一设备最近 6 小时内的净消耗用于估算。低于 10 GiB 或预计不足 24 小时提醒。同盘任务共享空间，无法据此归因写入量。',
        )}
      </p>
      <div className="lab-bar">
        {data.runs
          .filter((r) => r.status === 'running')
          .map((r) => (
            <a key={r.id} href={'#/run/' + r.id + '/perf'}>
              {runLabel(r)} · {number(r.pulse?.seconds, 2)} s/Step →
            </a>
          ))}
      </div>
      {data.servers
        .filter((s) => !s.hidden)
        .map((s) => (
          <History key={s.name} s={s} time={data.time} runs={data.runs} />
        ))}
    </>
  );
}
