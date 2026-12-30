import type { Run } from '@/lib/api';
import type { CourseData } from './Course';
import { date, metric, number } from '@/lib/display';
import { reasons } from '@/overview/Health';
import { translate as tr } from '@/lib/i18n';
import { useLab } from '@/analysis/lab';
import { privateText } from '@/lib/privacy';

export function EvidenceLine({
  run,
  course = false,
  skills = [],
}: {
  run: Run;
  course?: boolean;
  skills?: CourseData['skills'];
}) {
  const { data, error } = useLab(run.id, run.config_version, false);
  const resume = data?.resume;
  const start = resume?.completed_updates;
  const note = run.curriculum?.note || '';
  const prior = note.match(/(?:从第?\s*|[uU])(\d+)\s*轮?\s*(?:继续|恢复|续训)/)?.[1];
  const sim = run.metadata?.simulator;
  const clash =
    (prior && start != null && Number(prior) !== start) ||
    (resume?.solver?.toLowerCase().includes('steel') && sim?.toLowerCase().includes('isaac'));
  const p = run.pulse;
  const log = run.telemetry || {};
  const pairs = Object.keys(log).filter(
    (k) =>
      (!skills.length || !k.startsWith('StairMix/')) &&
      k.endsWith('/success_rate') &&
      log[k.slice(0, -12) + 'episodes'],
  );
  const perf = location.hash.endsWith('/perf');
  const at = Object.entries(log).filter(([k]) => k.startsWith('Perf/'));
  const params = data?.parameters;
  const mix = (params?.stair_maneuver as { stair_mix?: { fixed_fraction?: number } })?.stair_mix
    ?.fixed_fraction;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {resume && (
        <a href={'#/run/' + run.id + '/lab'} className={'evidence' + (clash ? ' caution' : '')}>
          {clash ? tr('来源有差异，请核对') + ' · ' : ''}RESUME.json → u{start ?? '—'} ·{' '}
          {privateText(resume.solver || '—')}
          {prior && Number(prior) !== start ? '  /  ' + tr('课程说明') + ' u' + prior : ''}
          {sim ? '  /  ' + tr('日志推断') + ' ' + privateText(sim) : ''} ↗
        </a>
      )}
      {course && typeof mix === 'number' && mix >= 0 && mix <= 1 && (
        <p className="source-note">
          {tr('楼梯机动')} · {tr('配置比例')} · {tr('固定复习')} {number(mix * 100, 1)}% / {tr('动态课程')}{' '}
          {number((1 - mix) * 100, 1)}%
        </p>
      )}
      {course && Array.isArray(params?.pit_height_m) && (
        <details className="tasks">
          <summary>{tr('高台高度范围')} · cm</summary>
          <div className="lab-bar">
            {params.pit_height_m.map(([lo, hi], i) => (
              <span key={i}>
                L{i}　{number(lo * 100, 1)}–{number(hi * 100, 1)}
              </span>
            ))}
          </div>
        </details>
      )}
      {course && params && (
        <p className="source-note">
          {tr('配置范围')} · Gap {privateText(JSON.stringify(params.gap_width_m ?? '—'))} m · {tr('沟深')}{' '}
          {privateText(JSON.stringify(params.gap_depth_m ?? '—'))} m · {tr('逐级几何以配置实证为准')} ·{' '}
          {privateText(params.terrain_revision)}
        </p>
      )}
      {!course && p?.signals.length ? (
        <details className="signal-line">
          <summary>
            {tr('需要关注')} · {p.signals.length}　{privateText(tr(reasons[p.signals[0]] || p.signals[0]))}
          </summary>
          {p.signals.map((x) => (
            <p key={x}>{privateText(tr(reasons[x] || x))}</p>
          ))}
        </details>
      ) : null}
      {pairs.length > 0 && (
        <details className="tasks">
          <summary>
            {tr('专项训练统计')} · {pairs.length}　{tr('训练日志，不等于独立测评')}
          </summary>
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr('任务 / 采样方式')}</th>
                  <th>Step</th>
                  <th>n</th>
                  <th>{tr('成功率')}</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((key) => {
                  const a = log[key],
                    b = log[key.slice(0, -12) + 'episodes'];
                  const name = key
                    .slice(0, -13)
                    .replace('/fixed', ' / ' + tr('固定复习'))
                    .replace('/progressive', ' / ' + tr('动态课程'));
                  return (
                    <tr key={key}>
                      <td>{privateText(name)}</td>
                      <td>{a.step}</td>
                      <td>{a.step === b.step ? number(b.value) : '—'}</td>
                      <td>{a.value == null ? '—' : number(100 * a.value, 4) + '%'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {perf && (
        <section className="lab-card">
          <div className="lab-bar">
            <h2>{tr('训练性能')}</h2>
            <a href="#/resources">{tr('资源历史')} →</a>
          </div>
          <div className="perf-grid">
            {[
              [tr('近 100 个间隔'), number(p?.seconds, 3) + ' s/Step'],
              [tr('前 100 个间隔'), number(p?.priorSeconds, 3) + ' s/Step'],
              [tr('预计完成'), p?.finish ? date(p.finish) : '—'],
              ...at.map(([k, a]) => [privateText(k), metric(a.value) + ' · u' + a.step]),
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <p className="muted">
            {tr('速度按主指标日志时间差估算。采集、更新、吞吐和保存耗时仅展示日志中已记录的项目。')}
          </p>
        </section>
      )}
    </>
  );
}
