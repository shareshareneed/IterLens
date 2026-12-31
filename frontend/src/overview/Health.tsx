import { useEffect, useMemo, useState } from 'react';
import { get, type Overview } from '@/lib/api';
import { connectionIssue, hasLiveSample, runIssue } from './Connection';
import { ago, date, metric, number, runLabel, states } from '@/lib/display';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { download, useData } from '@/lib/data';
import { readPreference } from '@/lib/metrics';
import { privateText, usePrivacyRevision } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';

type Finding = {
  key: string;
  name: string;
  message: string;
  time?: number | null;
  id?: string;
  urgent?: boolean;
  history?: boolean;
  transferred?: boolean;
  hint?: boolean;
  href?: string;
  related?: Finding[];
};
export const reasons: Record<string, string> = {
  stale: '远端日志仍更新，主指标落后超过 10 分钟',
  spike: '损失绝对值超过前 100 次均值的 5 倍且超过 6 个标准差',
  invalid_loss: '损失出现非有限值',
  nonfinite: '主指标近 100 条出现 NaN 或 Inf',
  slow: '近 100 个采样间隔耗时较前段上升超过 40%',
  regression: '相邻两个 500 条窗口均值恶化超过前段绝对值的 15%',
  save: '未发现新的编号保存点，间隔超过近期典型值两倍',
};
export function issues(data: Overview) {
  const list: Finding[] = [];
  const stale = new Set(data.servers.filter((s) => !hasLiveSample(s)).map((s) => s.name));
  for (const r of data.attention || []) {
    const old = !r.time || data.time - r.time > 86400;
    list.push({
      id: r.id,
      transferred: !!r.successor,
      hint: !!r.handoff_hint && !r.successor,
      href: r.successor ? '#/run/' + r.successor.id + '/lab' : '#/run/' + r.id + '/lab',
      key: r.id + r.status + r.time,
      name: runLabel(r),
      message: r.successor
        ? tr(r.status === 'stalled' ? '旧阶段停滞，后继已推进' : '已交接') +
          ' · u' +
          r.successor.step +
          ' → ' +
          runLabel(r.successor)
        : r.status === 'handoff'
          ? tr('清单授权的学生阶段在同组仍未出现，核对交接')
          : tr(states[r.status] || r.status) + (r.handoff_hint ? ' · ' + tr('备注提到交接，待核实') : ''),
      time: r.time,
      urgent: ['failed', 'stalled', 'state_error'].includes(r.status),
      history: !!r.successor || old || (r.status === 'paused' && (!r.time || data.time - r.time > 3600)),
    });
  }
  for (const r of data.runs.filter((r) => r.status === 'running' && !r.server_hidden)) {
    if (stale.has(r.server)) continue;
    const signal = (code: string, text: string, urgent = false, tags: string[] = []) =>
      list.push({
        key: r.id + code,
        id: r.id,
        name: runLabel(r),
        message: text,
        href:
          '#/run/' +
          r.id +
          (tags.length
            ? '?view=1&' + new URLSearchParams(tags.map((t) => ['tile', t]))
            : code === 'save'
              ? '/lab'
              : code === 'slow'
                ? '/perf'
                : ''),
        time: r.last_event_time,
        urgent,
      });
    for (const s of r.pulse?.signals || [])
      signal(
        s.startsWith('plateau') ? s : s.split(' · ')[0],
        reasons[s]
          ? tr(reasons[s])
          : s.startsWith('plateau')
            ? tr('低等级均值波动小于 0.05，检查课程调度') + ' · ' + s
            : tr('专项累计记录偏低，复核判据') + ' · ' + s,
        s === 'nonfinite',
        s.startsWith('plateau · ')
          ? [s.slice('plateau · '.length)]
          : s.includes(' · ')
            ? ['success_rate', 'episodes'].map((k) => s.split(' · ')[0] + '/' + k)
            : ['invalid_loss', 'spike'].includes(s) && r.pulse?.loss_tag
              ? [r.pulse.loss_tag]
              : ['regression', 'nonfinite', 'stale'].includes(s) && r.primary
                ? [r.primary.tag]
                : [],
      );
    if (r.error) {
      const cause = r.error
        .replace(/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?Z?|\b\d\d:\d\d:\d\d\b/g, '#')
        .replace(/\b(retries|attempt|count|retry)\s*[:=#]?\s*\d+\b/gi, '$1 #');
      signal('read.' + identityCode(cause), runIssue(r.error) || privateText(r.error), true);
    }
    const gap = Math.max(300, 5 * data.poll_interval_sec);
    if (r.last_event_time && data.time - r.last_event_time > gap)
      signal('silent', tr('远端日志超过预期时间未更新'), true);
    else if (r.ingested_at && r.last_event_time && r.last_event_time - r.ingested_at > gap)
      signal('lag', tr('日志仍在更新，本地入库落后超过五分钟'));
  }
  for (const server of data.servers.filter((s) => !s.hidden)) {
    const name = privateText(server.name);
    const warn = (code: string, message: string) =>
      list.push({
        name,
        key: identityCode(server.name) + code,
        message,
        time: server.last_success,
        urgent: true,
      });
    const message = connectionIssue(server);
    if (message) warn(server.error_kind || 'offline', message);
    if (hasLiveSample(server)) {
      if (server.gpu_error) warn('gpu', tr('GPU 采集异常'));
      if ((server.host?.available_gib ?? Infinity) < 5) warn('mem', tr('可用内存低于 5 GiB'));
      const remaining = server.host?.disk_hours;
      if ((server.host?.disk_gib ?? Infinity) < 10 || (remaining ?? Infinity) < 24) {
        const free = tr('采样盘剩余 {0} GiB', { 0: number(server.host?.disk_gib, 2) });
        warn(
          'disk' + (server.host?.disk_device || ''),
          free +
            (remaining != null && remaining < 24
              ? ' · ' + tr('预计约 {0} 小时耗尽', { 0: number(remaining, 1) })
              : ''),
        );
      }
      for (const g of server.gpus)
        if (g.memory_total && g.memory_used != null && g.memory_used / g.memory_total > 0.98)
          warn('vram' + g.index, 'GPU ' + g.index + ' · ' + tr('显存占用超过 98%'));
    }
  }
  return list.sort(
    (a, b) =>
      Number(!!a.hint) - Number(!!b.hint) ||
      Number(!!b.urgent) - Number(!!a.urgent) ||
      (b.time || 0) - (a.time || 0),
  );
}

type Daily = {
  time: number;
  completed: number;
  stopped: number;
  rows: {
    id: string;
    path: string;
    name: string;
    status: string;
    avg?: number;
    prior?: number;
    start: number;
    end: number;
    reset: boolean;
    tests?: string[];
    first: number;
    latest: number;
  }[];
};
function report(data: Overview, day: Daily) {
  const rows = day.rows.map((p) => {
    const r = data.runs.find((r) => r.id === p.id),
      v = r?.pulse;
    const mean = p.status ? p.avg : v?.avg,
      prior = p.status ? p.prior : v?.prior;
    return [
      runLabel(r || p),
      tr(states[p.status || r?.status || ''] || p.status || r?.status || '—'),
      p.start + ' → ' + p.end,
      p.reset ? tr('发现回退') : number(p.end - p.start),
      number(v?.seconds, 2),
      metric(mean),
      mean != null && prior != null ? metric(mean - prior) : '—',
      v?.finish ? date(v.finish) : '—',
      p.tests?.join(', ') || '—',
      v?.signals.map((s) => tr(reasons[s] || s)).join(' · ') || '—',
    ];
  });
  const title =
    tr('近 24 小时') +
    ' · ' +
    date(day.time) +
    ' · ' +
    tr('已完成') +
    ' ' +
    day.completed +
    ' · ' +
    tr('暂停／异常／停写') +
    ' ' +
    day.stopped;
  const table = [
    [
      '实验',
      '状态',
      '观测 Step',
      '推进',
      '秒 / Step',
      '近 500 均值',
      '均值变化',
      '预计完成',
      '独测文件更新',
      '关注项',
    ].map((v) => tr(v)),
    ...rows,
  ];
  return {
    title,
    table,
    save: () =>
      download(
        'daily.md',
        [
          title,
          '',
          ...table.map(
            (row, i) =>
              row.map((v) => privateText(v).split('|').join('/')).join(' | ') +
              (i ? '' : '\n' + row.map(() => '---').join(' | ')),
          ),
          ...issues(data)
            .filter((v) => !v.history)
            .map((v) => '\n- ' + privateText(v.name + ' · ' + v.message)),
        ].join('\n'),
        'text/markdown',
      ),
  };
}

export async function exportDaily(data: Overview) {
  report(data, await get<Daily>('/api/digest')).save();
}

function Digest({ data, open }: { data: Overview; open: boolean }) {
  const { data: day, error } = useData<Daily>(open ? '/api/digest' : '', Math.floor(data.time / 300));
  if (!open) return null;
  if (!day) return <p>{error || tr('加载中')}</p>;
  const { title, table, save } = report(data, day);
  return (
    <div>
      <p>{title}</p>
      <div className="lab-scroll">
        <table>
          <tbody>
            {table.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{privateText(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-bar">
        <span>
          {tr('按近 24 小时主指标的覆盖区间统计。速度与预计完成仅供在训项参考。独测文件使用修改时间。')}
        </span>
        <button onClick={save}>{tr('导出日报')}</button>
      </div>
    </div>
  );
}
export function Health({ data }: { data: Overview }) {
  const [archive, show] = useState(false);
  const [topic, choose] = useState('');
  const [open, setOpen] = useState(false);
  const [day, daily] = useState(false);
  const [ack, setAck] = useState<string[]>(() => {
    const a = readPreference<string[]>('tm.ack', []);
    return Array.isArray(a) ? a : [];
  });
  const language = useLanguage(),
    revision = usePrivacyRevision();
  const all = useMemo(() => issues(data), [data, language, revision]);
  useEffect(() => {
    setAck((prev) =>
      prev.some((key) => !all.some((a) => a.key === key))
        ? prev.filter((key) => all.some((a) => a.key === key))
        : prev,
    );
  }, [all]);
  const live = all.filter((a) => !a.history && !ack.includes(a.key));
  const groups = new Map<string, Finding>();
  for (const a of live) {
    const k = a.id || a.name;
    const entry = groups.get(k);
    if (entry) entry.related!.push(a);
    else groups.set(k, { ...a, related: [] });
  }
  const active = [...groups.values()].map((a) => ({
    ...a,
    urgent: a.urgent || a.related?.some((r) => r.urgent),
  }));
  const running = data.runs.filter((r) => r.status === 'running' && !r.server_hidden);
  const tested = running.filter((r) => r.metadata?.screen);
  const shifts = running
    .filter((r) => r.pulse?.avg != null && r.pulse.prior != null)
    .sort(
      (a, b) =>
        Number(b.pulse!.signals.includes('regression')) - Number(a.pulse!.signals.includes('regression')),
    );

  const backlog = all.filter((a) => a.history || ack.includes(a.key));
  const visible = archive ? backlog : active;
  const topics = new Map<string, number>();
  for (const a of visible)
    if (a.history || a.message.length < 24) topics.set(a.message, (topics.get(a.message) || 0) + 1);
  function toggle(key: string, related: Finding[] = []) {
    const next = ack.includes(key)
      ? ack.filter((k) => k !== key)
      : [...ack, key, ...related.map((a) => a.key)];
    setAck(next);
    localStorage.setItem('tm.ack', JSON.stringify(next));
  }
  return (
    <section
      className="health"
      data-level={active.some((a) => a.urgent) ? 'urgent' : active.length ? 'info' : 'clear'}
    >
      <details className="progress-notes">
        <summary>
          {tr('研究进展')}
          {shifts.length > 0 && <span> · {tr('近 500 条对前 500 条')}</span>}
        </summary>
        <div className="checkpoint-brief">
          {!shifts.length && !tested.length && (
            <span className="insufficient">{tr('等待足够的主指标样本')}</span>
          )}
          {shifts.slice(0, 3).map((r) => (
            <a
              key={r.id}
              href={'#/run/' + r.id + '?view=1&tile=' + encodeURIComponent(r.primary!.tag)}
              title={privateText(r.primary!.tag)}
            >
              {runLabel(r)} · {tr('均值变化')} {metric(r.pulse!.avg! - r.pulse!.prior!)}
              {r.pulse!.signals.includes('regression') ? ' ⚠' : ''}
            </a>
          ))}
          {tested.slice(0, 2).map((r) => (
            <a key={'screen' + r.id} href={'#/run/' + r.id + '/lab'}>
              {runLabel(r)} · {tr('开发筛查')} u{r.metadata!.screen!.update} · {r.metadata!.screen!.wins}/
              {r.metadata!.screen!.total}
            </a>
          ))}
        </div>
      </details>
      <div className="lab-bar">
        <button
          aria-expanded={open && !archive}
          onClick={() => {
            setOpen(archive || !open);
            show(false);
            choose('');
          }}
        >
          <b>
            {tr('需要关注')} · {active.length}
            {live.length > active.length ? ' / ' + live.length + tr('条') : ''}
          </b>
        </button>
        {!open && (
          <span className="brief">
            {active.length ? active[0].name + ' · ' + active[0].message : tr('当前没有未确认的活跃提醒')}
          </span>
        )}
        <button
          aria-expanded={open && archive}
          onClick={() => {
            show(!archive);
            setOpen(true);
            choose('');
          }}
        >
          {tr('历史与已确认')} {backlog.length}
        </button>
        <button onClick={() => daily(!day)} aria-expanded={day}>
          {tr('训练日报')}
        </button>
        <a href="#/resources">{tr('资源历史')} →</a>
      </div>
      {open && (
        <div className="finding-list">
          <p className="muted">
            {tr('异常只作提示。暂停超过 1 小时、无时间或超过 24 小时的记录单列，不代表当前故障。')}
          </p>
          {archive && (
            <div className="lab-bar">
              <button aria-pressed={!topic} onClick={() => choose('')}>
                {tr('全部')}
              </button>
              {[...topics].map(([k, n]) => (
                <button key={k} aria-pressed={topic === k} onClick={() => choose(k)}>
                  {k} · {n}
                </button>
              ))}
            </div>
          )}
          {visible
            .filter((a) => !archive || !topic || a.message === topic)
            .map((a) => (
              <div className="finding" key={a.key}>
                <i className={a.urgent ? 'danger' : ''} />
                <a href={a.href || '#/resources'}>{a.name}</a>
                <div className="diagnosis">
                  {[a, ...(a.related || [])].map((v) => (
                    <a key={v.key} href={v.href || '#/resources'}>
                      {v.message} ↗
                    </a>
                  ))}
                </div>
                <time>{a.time ? ago(a.time, data.time) : tr('时间未记录')}</time>
                <button onClick={() => toggle(a.key, a.related)}>
                  {tr(
                    ack.includes(a.key)
                      ? '取消确认'
                      : a.hint
                        ? '确认交接'
                        : a.related?.length
                          ? '确认本组'
                          : '确认',
                  )}
                </button>
              </div>
            ))}
        </div>
      )}
      <Digest open={day} data={data} />
    </section>
  );
}

export function Notifications({ data }: { data: Overview }) {
  const [on, enable] = useState(localStorage.getItem('tm.notifications') === 'yes');
  const [status, message] = useState('');
  useEffect(() => {
    const active = issues(data).filter((a) => !a.history);
    const saved = readPreference<string[]>('tm.ack', []);
    const keys = active.map((a) => a.key);
    const before = readPreference<string[]>('tm.alerts', []);
    const fresh = active.filter((a) => !Array.isArray(before) || !before.includes(a.key));
    const resolved = Array.isArray(before) ? before.filter((key) => !keys.includes(key)) : [];
    localStorage.setItem('tm.alerts', JSON.stringify(keys));
    if (Array.isArray(saved) && saved.some((k) => resolved.includes(k)))
      localStorage.setItem('tm.ack', JSON.stringify(saved.filter((k) => !resolved.includes(k))));
    if (!on || !('Notification' in window) || Notification.permission !== 'granted') return;
    const dateKey = new Date().toDateString();
    const morning = new Date().getHours() >= 8 && localStorage.getItem('tm.morning') !== dateKey;
    if (morning || fresh.length || resolved.length) {
      try {
        new Notification(tr(morning ? '训练日报' : '训练提醒'), {
          body:
            tr('需要关注') +
            ' ' +
            active.length +
            ' · ' +
            tr('新增') +
            ' ' +
            fresh.length +
            ' · ' +
            tr('已退出关注') +
            ' ' +
            resolved.length,
          tag: 'tm-health',
        });
        if (morning) localStorage.setItem('tm.morning', dateKey);
      } catch {
        message(tr('该浏览器无法发送通知'));
      }
    }
  }, [data, on]);
  return (
    <button
      className="notify"
      title={tr('需保持页面打开并自动刷新。每天 8 点后首次刷新提醒，不显示服务器信息。')}
      onClick={async () => {
        let ok = false;
        try {
          ok = !on && 'Notification' in window && (await Notification.requestPermission()) === 'granted';
        } catch {
          ok = false;
        }
        message(!on && !ok ? tr('未获通知权限') : '');
        enable(ok);
        localStorage.setItem('tm.notifications', ok ? 'yes' : 'no');
      }}
    >
      {status || tr(on ? '通知已开启' : '开启本地通知')}
    </button>
  );
}

type Visit = {
  time: number;
  runs: Record<string, { step?: number | null; status: string; steps: number[]; tests: number[] }>;
};
function snapshot(data: Overview): Visit {
  return {
    time: data.time,
    runs: Object.fromEntries(
      data.runs.map((r) => [
        r.id,
        {
          step: r.metadata?.iteration ?? r.pulse?.step ?? r.latest_step,
          status: r.status,
          steps: r.metadata?.checkpoint_steps || [],
          tests: r.metadata?.screen?.measured || [],
        },
      ]),
    ),
  };
}
export function SinceVisit({ data }: { data: Overview }) {
  const key = 'tm.visit.v1.' + (data.demo ? 'demo' : 'live');
  const [before, change] = useState(() => readPreference<Visit | null>(key, null));
  const now = useMemo(() => snapshot(data), [data]);
  useEffect(() => {
    if (!now.time || !Object.keys(now.runs).length || document.hidden) return;
    const old = readPreference<Visit | null>(key, null);
    if (!old?.time || old.time < now.time) {
      try {
        localStorage.setItem(key, JSON.stringify(now));
      } catch {
        /* Storage unavailable in a private tab. */
      }
    }
  }, [now, key]);
  if (!before?.runs || !Number.isFinite(before.time) || before.time > now.time) return null;
  let updates = 0,
    saves = 0,
    tests = 0;
  const changes = data.runs.flatMap((r) => {
    const old = before.runs[r.id],
      n = now.runs[r.id],
      text: string[] = [];
    if (!old || !Array.isArray(old.steps) || !Array.isArray(old.tests)) {
      if (r.status === 'running' || (r.state_time || 0) > before.time) text.push(tr('新出现在总览'));
    } else {
      if (n.status !== old.status)
        text.push(tr(states[old.status] || old.status) + ' → ' + tr(states[r.status] || r.status));
      if (n.step != null && old.step != null && n.step !== old.step) {
        text.push('u' + number(old.step) + ' → u' + number(n.step));
        if (n.step > old.step) updates += n.step - old.step;
        else text.push(tr('发现回退'));
      }
      const added = n.steps.filter((x) => !old.steps?.includes(x));
      const evaluated = n.tests.filter((x) => !old.tests?.includes(x));
      saves += added.length;
      tests += evaluated.length;
      if (added.length) text.push(tr('保存点') + ' +' + added.length);
      if (evaluated.length) text.push(tr('开发筛查') + ' +' + evaluated.length);
    }
    return text.length
      ? [
          <a key={r.id} href={'#/run/' + r.id + '/lab'}>
            {runLabel(r)}　{text.join(' · ')} ↗
          </a>,
        ]
      : [];
  });
  if (!changes.length) return null;
  return (
    <details className="visit">
      <summary>
        {tr('自上次查看以来')}　{tr('推进')} {number(updates)} · {tr('保存点')} +{saves} · {tr('开发筛查')} +
        {tests}
      </summary>
      {changes}
      <div className="lab-bar">
        <small>
          {date(before.time)} · {tr('仅统计两次总览均可见的记录。各阶段分别计数，筛查仅统计已接入协议。')}
        </small>
        <button onClick={() => change(now)}>{tr('从现在开始统计')}</button>
      </div>
    </details>
  );
}
