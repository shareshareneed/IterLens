import { useState } from 'react';
import type { Run, Tag } from '@/lib/api';
import { useData } from '@/lib/data';
import Board from './Board';
import { date, number } from '@/lib/display';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { privateJSON, privateText } from '@/lib/privacy';
import { IterationTime } from '@/components/IterationTime';
import { RelativeTime } from '@/components/RelativeTime';
import { EmptyState, ErrorNotice } from '@/components/ui';

import { Card } from '@/components/ui/card';

import { type ChartOptions } from '@/charts/LazyChart';

import { EvidenceLine } from './EvidenceLine';
import { RunHeader } from './RunHeader';
import { runIssue } from '@/overview/Connection';
import { useTags } from './useTags';
function MainMetric({ run, tags }: { run: Run; tags: Tag[] }) {
  const [tag, choose] = useState(run.primary?.custom ? run.primary.tag : '');
  const [direction, set] = useState(run.direction || 'observe');
  const [status, tell] = useState('');
  const [busy, wait] = useState(false);
  async function apply() {
    wait(true);
    try {
      const r = await fetch('/api/runs/' + run.id + '/primary', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag, direction }),
      });
      if (!r.ok) throw Error();
      if (!tag && run.metrics_profile?.primary) {
        choose(run.metrics_profile.primary);
        set(run.metrics_profile.direction || 'observe');
      }
      tell('已保存');
      window.dispatchEvent(new Event('tm-refresh'));
    } catch {
      tell('未保存，请核对指标');
    } finally {
      wait(false);
    }
  }
  return (
    <details className="metric-select">
      <summary>
        {tr('主指标')}　{privateText(run.primary?.tag || tr('选择主指标'))}{' '}
        {run.direction === 'max' ? '↑' : run.direction === 'min' ? '↓' : ''}
      </summary>
      <div className="lab-bar">
        <input
          list="run-tags"
          type="search"
          aria-label={tr('主指标')}
          value={privateText(tag)}
          placeholder={
            run.metrics_profile?.primary ? privateText(run.metrics_profile.primary) : tr('留空恢复自动')
          }
          onChange={(e) => {
            choose(e.target.value);
            set('observe');
            tell('');
          }}
        />
        <datalist id="run-tags">
          {tags
            .filter((t) => t.run_id === run.id)
            .map((t) => (
              <option key={t.tag} value={privateText(t.tag)} />
            ))}
        </datalist>
        <select
          aria-label={tr('指标方向')}
          disabled={!tag}
          value={direction}
          onChange={(e) => {
            set(e.target.value as typeof direction);
            tell('');
          }}
        >
          <option value="observe">{tr('仅观察')}</option>
          <option value="max">{tr('越高越好')}</option>
          <option value="min">{tr('越低越好')}</option>
        </select>
        <button disabled={busy} onClick={apply}>
          {tr('保存')}
        </button>
        <small role="status">{tr(status)}</small>
        <small>{tr('影响本监控服务的首页、趋势和退化提醒。清空后保存可恢复自动。')}</small>
      </div>
    </details>
  );
}
export default function RunDetail({
  run,
  controls,
  relatedRuns = [],
  ...options
}: { run: Run; relatedRuns?: Run[] } & ChartOptions) {
  useLanguage();
  const [merge, setMerge] = useState(false);
  const { tags, error, loaded } = useTags(run, merge ? relatedRuns : []);
  const issue = run.error && runIssue(run.error);
  return (
    <>
      <RunHeader run={run} />
      <div className="run-summary">
        <div>
          <span>{tr('最新迭代')}</span>
          <strong className="mono">
            {number(run.latest_step ?? run.last_step)}
            {run.metadata?.total_iterations != null && (
              <small> / {number(run.metadata.total_iterations)}</small>
            )}
          </strong>
        </div>
        <IterationTime run={run} />
        <div>
          <span>{tr('已采标量')}</span>
          <strong className="mono">{number(run.point_count)}</strong>
        </div>
        <div>
          <span>{tr('全部指标')}</span>
          <strong className="mono">{loaded ? tags.length : '…'}</strong>
        </div>
        <div>
          <span>{tr(run.local ? '本地日志写入' : '远端日志写入')}</span>
          <strong title={date(run.last_event_time)}>
            <RelativeTime value={run.last_event_time} />
          </strong>
        </div>
        <div>
          <span>{tr('本地标量入库')}</span>
          <strong title={date(run.ingested_at ?? null)}>
            <RelativeTime value={run.ingested_at ?? null} />
          </strong>
        </div>
      </div>
      <EvidenceLine run={run} />
      {loaded && !!tags.length && <MainMetric key={run.id} run={run} tags={tags} />}

      <details className="source-extra">
        <summary>{tr('数据来源')}</summary>
        <p className="source-note">
          {tr('日志识别或配置')} · Framework: {privateText(run.metadata?.framework || 'unknown')} · Simulator:{' '}
          {privateText(run.metadata?.simulator || '—')} · Git: {run.metadata?.git_commit?.slice(0, 12) || '—'}
        </p>
        {relatedRuns.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
            {tr('合并同目录其他数据源（')}
            {relatedRuns.length}）
          </label>
        )}
        {run.source_type === 'wandb' && (
          <p className="source-note">
            {tr('W&B本地读取支持summary及导出的JSONL；二进制.wandb历史需要先导出，不伪造历史曲线。')}
          </p>
        )}
        {run.status === 'unrecognized' && (
          <p className="source-note">
            {tr('未识别：')}
            {privateText(run.metadata?.detection?.reason)}。
            {privateText(run.metadata?.detection?.suggestions?.join('；'))}
          </p>
        )}
        {(run.plugin_pages || []).map((name) => (
          <PluginData key={name} run={run} name={name} />
        ))}
      </details>
      {controls}
      {run.source_type === 'textlog' && (
        <p className="source-note">{tr('文本时间轴使用采集时间近似；历史趋势建议按 Step 查看。')}</p>
      )}
      {error && <ErrorNotice>{privateText(error)}</ErrorNotice>}
      {run.error && (issue ? (
        <details className="source-note error-text">
          <summary>{issue}</summary>
          {privateText(run.error)}
        </details>
      ) : <ErrorNotice>{privateText(run.error)}</ErrorNotice>)}
      {!loaded ? (
        <p aria-busy>{tr('加载中')}</p>
      ) : !tags.length ? (
        <Card>
          <EmptyState title={error ? tr('指标读取失败') : tr('等待标量指标')}>
            {tr('下一次采集后自动更新；请检查日志目录与数据源配置。')}
          </EmptyState>
        </Card>
      ) : (
        <Board tags={tags} run={run} related={merge ? relatedRuns : []} options={options} />
      )}
    </>
  );
}

function PluginData({ run, name }: { run: Run; name: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, loading } = useData<unknown>(
    open ? `/api/runs/${run.id}/pages/${encodeURIComponent(name)}` : '',
    run.data_version,
  );
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {tr('插件数据：')}
        {privateText(name)}
      </summary>
      {error ? <p>{privateText(error)}</p> : <pre>{loading ? tr('等待读取') : privateJSON(data)}</pre>}
    </details>
  );
}
