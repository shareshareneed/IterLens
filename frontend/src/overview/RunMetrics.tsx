import type { Run } from '@/lib/api';
import { useData } from '@/lib/data';
import { metric, number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { homePins } from '@/lib/metrics';
import { privateText } from '@/lib/privacy';
import { objectives } from '@/lib/run-history';
import { useState } from 'react';

export function Focus({ run }: { run: Run }) {
  const [pins, set] = useState(() => homePins(run.id));
  const screen = !pins.length && run.metadata?.screen;
  const defaults = Object.keys(objectives);
  const tags = (pins.length ? pins : defaults.slice(0, 12)).filter((t) => t !== run.primary?.tag);
  const query = new URLSearchParams();
  tags.forEach((t) => query.append('tag', t));
  query.set('version', String(run.data_version));
  const { data: custom, error } = useData<NonNullable<Run['telemetry']>>(
    pins.length && tags.some((t) => !defaults.slice(0, 12).includes(t))
      ? '/api/runs/' + run.id + '/focus?' + query
      : '',
  );
  const data = { ...run.telemetry, ...custom };
  const visible = tags.filter((k) => pins.length || data?.[k]).slice(0, 3);
  if (!pins.length && !screen && !visible.length && !error) return null;
  return (
    <section className="focus-strip">
      {(screen || pins.length > 0) && (
        <header>
          <a href={'#/run/' + run.id + (screen ? '/lab' : '')}>
            {screen ? tr('开发筛查') + ' · u' + screen.update : tr('已固定到首页')} ↗
          </a>
          {pins.length > 0 && (
            <button
              onClick={() => {
                set([]);
                localStorage.removeItem('tm.home.' + run.id);
              }}
            >
              {tr('恢复自动')}
            </button>
          )}
        </header>
      )}
      {error ? (
        <small>{privateText(error)}</small>
      ) : (
        <dl>
          {screen ? (
            <>
              <div>
                <dt>{tr('越障完成')}</dt>
                <dd>
                  {screen.wins} / {screen.total}
                </dd>
              </div>
              <div>
                <dt>{tr('位置超限帧')}</dt>
                <dd>{number(screen.q)}</dd>
              </div>
              <div>
                <dt>{tr('速度超限帧')}</dt>
                <dd>{number(screen.v)}</dd>
              </div>
            </>
          ) : (
            visible.map((k) => {
              const point = data?.[k],
                name = objectives[k] ? tr(objectives[k]) : privateText(k.split('/').slice(-2).join('/'));
              return (
                <div key={k} title={privateText(k) + (point ? ' · u' + point.step : '')}>
                  <dt>{name}</dt>
                  <dd>
                    {point?.value != null && k.endsWith('/success_rate')
                      ? number(point.value * 100, 2) + '%'
                      : k.endsWith('_fps')
                        ? number(point?.value)
                        : metric(point?.value)}
                  </dd>
                </div>
              );
            })
          )}
        </dl>
      )}
    </section>
  );
}

function StudentMetrics({ run }: { run: Run }) {
  const summary = run.summary!;
  return (
    <>
      <div className="active-run-metrics">
        {(['stepping_stones', 'rod_hurdle'] as const).map((key) => {
          const stat = summary[key];
          return (
            <div
              key={key}
              title={stat ? tr('训练累计含教师示范，更新到第 {0} 轮', { 0: number(stat.step) }) : undefined}
            >
              <span>{tr(key === 'rod_hurdle' ? '细杆 · 训练累计无碰通过' : '梅花桩 · 训练累计通过')}</span>
              <strong className="mono">
                {stat?.episodes ? number((stat.passed / stat.episodes) * 100, 2) + '%' : '—'}
              </strong>
              {stat && (
                <span className="mono">
                  {number(stat.passed)} / {number(stat.episodes)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <small className="muted">{tr('训练统计含教师示范环境')}</small>
    </>
  );
}

export function RunMetrics({ run }: { run: Run }) {
  const summary = run.summary;
  return (
    <>
      {run.primary && (run.primary.custom || (!summary?.mean_reward && !summary?.distillation_loss)) ? (
        <div className="active-run-metrics">
          <div>
            <span>
              {privateText(run.primary.tag)}{' '}
              {run.direction === 'min' ? '↓' : run.direction === 'max' ? '↑' : ''}
            </span>
            <strong>{metric(run.primary.value)}</strong>
          </div>
        </div>
      ) : summary?.distillation_loss ? (
        <StudentMetrics run={run} />
      ) : (
        summary &&
        Object.keys(summary).length > 0 && (
          <div className="active-run-metrics">
            <div>
              <span>{tr('平均奖励')}</span>
              <strong className="mono">{metric(summary.mean_reward?.value)}</strong>
            </div>
            <div>
              <span>{tr('平均回合长度')}</span>
              <strong className="mono">{metric(summary.mean_episode_length?.value)}</strong>
            </div>
          </div>
        )
      )}
    </>
  );
}
