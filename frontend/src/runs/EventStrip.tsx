import { useLab, evidenceVersion } from '@/analysis/lab';
import { summarizeScreen } from '@/analysis/paired';
import { number } from '@/lib/display';
import type { Run } from '@/lib/api';
import { privateText } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';

export function EventStrip({ run, step, set }: { run: Run; step?: number; set: (n: number) => void }) {
  const { data, error } = useLab(run.id, evidenceVersion(run));
  if (error) return <p role="alert">{privateText(error)}</p>;
  if (!data) return <small>{tr('加载中')}</small>;
  const screens = Object.values(data.screens || {}).flatMap((s) =>
    'episodes' in s ? [summarizeScreen(s)] : [],
  );
  const events = [
    ...data.changes.flatMap((c) =>
      c.step == null
        ? []
        : [
            {
              step: c.step,
              text:
                tr('配置快照') +
                ' v' +
                c.version +
                (c.fields.length ? ' · ' + privateText(c.fields.slice(0, 4).join(', ')) : ''),
              route: '/config',
            },
          ],
    ),
    ...(data.gaps || []).map((g) => ({
      step: g.step,
      text: tr('日志间隔') + ' ' + number(g.seconds / 60, 1) + ' min',
      route: '/lab',
    })),
    ...(data.resume?.completed_updates != null
      ? [{ step: data.resume.completed_updates, text: tr('断点恢复'), route: '/lab' }]
      : []),
    ...screens.map((s) => ({
      step: s.update,
      text: tr('开发筛查') + ' ' + s.wins + '/' + s.total,
      route: '/lab?view=1&screen=' + s.update + '&plan=' + s.protocol,
    })),
    ...(run.metadata?.checkpoint_steps || [])
      .filter((n) => !screens.some((s) => s.update === n))
      .map((n) => ({ step: n, text: tr('保存点'), route: '/lab' })),
  ].sort((a, b) => b.step - a.step);
  const cursor = step ?? events[0]?.step ?? 0;
  return (
    <div className="lab-bar event-strip">
      <label>
        {tr('事件')}{' '}
        <select
          value=""
          onChange={(e) => {
            if (e.target.value) set(+e.target.value);
          }}
        >
          <option value="">{tr('选择事件或点击曲线')}</option>
          {events.map((e, i) => (
            <option key={i} value={e.step}>
              u{e.step} · {e.text}
            </option>
          ))}
        </select>
      </label>
      {step != null && <b>Step {number(step)}</b>}
      {['/config', '/lab?', '/lab'].map((route) => {
        const e = events.find(
          (e) => e.step <= cursor && (route === '/lab' ? e.route === route : e.route.startsWith(route)),
        );
        return (
          e && (
            <a key={route} href={'#/run/' + run.id + e.route}>
              u{e.step} · {e.text} ↗
            </a>
          )
        );
      })}
      <small>{tr('显示所选轮次及之前的最近记录，配置轮次为估计值。')}</small>
    </div>
  );
}
