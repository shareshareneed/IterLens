import { useEffect, useState } from 'react';
import type { Overview } from '@/lib/api';
import { get, type Run, type RunPage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ago, date, metric, number, runColor, runLabel, stateLabel, states } from '@/lib/display';
import { t, translate as tr } from '@/lib/i18n';
import { privateText, registerIdentities, usePrivacy } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';
import { ReleasedBadge } from '@/overview/RecentRuns';
import { useNow } from '@/components/RelativeTime';
import { endRecord, runContext, type EndedScope } from '@/lib/run-history';
import { RunGpu } from '@/overview/RunCards';
import Sparkline from '@/components/Sparkline';
import { EmptyState, ErrorNotice, Icon, SearchField, Skeleton, StatusChip } from '@/components/ui';

import { Star, useShelf } from './Workspace';
export default function RunList({
  overview,
  selection,
  toggle,
  initialSince,
  initialScope = 'all',
}: {
  overview: Overview;
  selection: string[];
  toggle: (id: string | string[]) => void;
  initialSince: string;
  initialScope?: 'all' | EndedScope;
}) {
  const now = useNow();
  const [hash] = useState(location.hash);
  const [key] = useState(
    () => history.state?.tmList || 'tm.list.' + performance.timeOrigin + '.' + performance.now(),
  );
  const [saved] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) || '{}') || {};
    } catch {
      return {};
    }
  });
  const [query, setQuery] = useState<string>(saved.query || '');
  const [status, setStatus] = useState<string>(saved.status || 'all');
  const [server, setServer] = useState<string>(saved.server || 'all'),
    [since, setSince] = useState<string>(saved.since || initialSince);
  const [scope, setScope] = useState<'all' | EndedScope>(saved.scope || initialScope);
  const [sort, setSort] = useState<string>(saved.sort || 'recent');
  const shelf = useShelf(),
    privacy = usePrivacy();
  const [chosen, choose] = useState<string>(saved.bucket || '');
  const bucket =
    chosen === 'stars' ||
    (!privacy &&
      (chosen === 'recent' || Object.values(shelf.groups).some((group) => 'g:' + group === chosen)))
      ? chosen
      : '';
  useEffect(() => {
    if (chosen !== bucket) choose('');
  }, [chosen, bucket]);
  const ids =
    bucket === 'stars'
      ? shelf.stars
      : bucket === 'recent' && !privacy
        ? shelf.recent
        : bucket && !privacy
          ? Object.keys(shelf.groups).filter((k) => 'g:' + shelf.groups[k] === bucket)
          : null;
  const filters = JSON.stringify([privacy, bucket, ids, scope, query, status, server, since, sort]);
  const [position, setPosition] = useState({ key: filters, offset: Number(saved.offset) || 0 });
  const offset = position.key === filters ? position.offset : 0;
  const [page, setPage] = useState<RunPage>();
  const [listError, setListError] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const requestKey = filters + ':' + offset;
  useEffect(() => {
    if (location.hash !== hash) return;
    if (history.state?.tmList !== key) history.replaceState({ ...history.state, tmList: key }, '');
    sessionStorage.setItem(
      key,
      JSON.stringify({ scope, query, status, server, sort, since, bucket, offset }),
    );
  }, [key, requestKey]);
  useEffect(() => {
    if (loadedKey !== requestKey) return;
    const scrollKey = key + '.scroll';
    window.scrollTo(0, Number(sessionStorage.getItem(scrollKey)) || 0);
    const save = () => sessionStorage.setItem(scrollKey, String(window.scrollY));
    window.addEventListener('scroll', save);
    return () => {
      window.removeEventListener('scroll', save);
    };
  }, [key, loadedKey, requestKey]);
  const servers = overview.servers.map((s) => s.name);
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({
      scope,
      q: query,
      status,
      server,
      sort,
      offset: String(offset),
      masked: String(privacy),
    });
    if (ids) params.set('include', ids.join(','));
    if (bucket === 'recent' && sort === 'recent') params.set('sort', 'saved');
    if (since !== 'all') params.set('days', since);
    const timer = setTimeout(
      () =>
        get<RunPage>('/api/run-list?' + params, abort.signal)
          .then((value) => {
            if (abort.signal.aborted) return;
            registerIdentities({ runs: value.runs, servers: overview.servers });
            setPage(value);
            setLoadedKey(requestKey);
            setListError('');
            if (offset >= value.filtered && offset > 0)
              setPosition({
                key: filters,
                offset: Math.max(0, Math.ceil(value.filtered / value.limit) - 1) * value.limit,
              });
          })
          .catch((error) => {
            if (!abort.signal.aborted) setListError(String(error));
          }),
      query ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [requestKey, overview.time]);
  const filtered = loadedKey === requestKey ? page?.runs || [] : [];
  const total = page?.total ?? overview.total ?? 0;
  const eventTime = (r: Run) => (scope === 'all' ? r.last_event_time : endRecord(r).time);
  const all = filtered.length > 0 && filtered.every((r) => selection.includes(r.id));
  return (
    <section className="run-section">
      <div className="section-heading">
        <h2>
          {tr('实验 Run')}
          <span className="count-pill mono">{total}</span>
        </h2>
        <div className="run-section-actions">
          {selection.length > 0 && (
            <span className="tiny muted">
              {tr('已选')}
              <b className="mono">{selection.length}</b>
            </span>
          )}
          {selection.length >= 2 ? (
            <Button asChild size="sm">
              <a href="#/compare">
                <Icon name="compare" />
                {tr('对比所选')}
              </a>
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled>
              <Icon name="compare" />
              {tr('选择 Run 对比')}
            </Button>
          )}
        </div>
      </div>
      <div className="run-scope-tabs list-scope-tabs" role="group" aria-label={tr('Run 范围')}>
        {(['all', 'completed', 'stopped'] as const).map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={scope === value}
            onClick={() => {
              setScope(value);
              setStatus('all');
            }}
          >
            {tr(value === 'all' ? '全部 Run' : value === 'completed' ? '已完成' : '暂停／异常／停写')}
          </button>
        ))}
        <select aria-label={tr('项目与收藏')} value={bucket} onChange={(e) => choose(e.target.value)}>
          <option value="">{tr('全部项目')}</option>
          <option value="stars">
            ★ {tr('收藏实验')} · {shelf.stars.length}
          </option>
          {!privacy && <option value="recent">{tr('最近访问')}</option>}
          {!privacy &&
            [...new Set(Object.values(shelf.groups))].map((x) => (
              <option key={x} value={'g:' + x}>
                {x}
              </option>
            ))}
        </select>
      </div>
      <Card className="run-table-card">
        <div className="run-filters">
          <button
            type="button"
            onClick={() => {
              choose('');
              setQuery('');
              setStatus('all');
              setServer('all');
              setSince(initialSince);
              setScope(initialScope);
              setSort('recent');
              setPosition({ key: '', offset: 0 });
            }}
          >
            {tr('重置筛选')}
          </button>
          <SearchField>
            <Input
              type="search"
              aria-label={tr('搜索 Run')}
              placeholder={tr('搜索名称、路径或实验说明…')}
              value={privateText(query)}
              onChange={(e) => setQuery(e.target.value)}
            />
          </SearchField>
          <label className="status-filter">
            {tr('状态')}
            <select aria-label={tr('按状态筛选')} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">{tr('全部状态')}</option>
              {Object.entries(states).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('服务器')}
            <select
              aria-label={tr('按服务器筛选')}
              value={server === 'all' ? 'all' : identityCode(server)}
              onChange={(e) =>
                setServer(
                  e.target.value === 'all'
                    ? 'all'
                    : servers.find((x) => identityCode(x) === e.target.value) || 'all',
                )
              }
            >
              <option value="all">{tr('全部服务器')}</option>
              {servers.map((name) => (
                <option key={name} value={identityCode(name)}>
                  {privateText(name)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('更新时间')}
            <select aria-label={tr('按时间筛选')} value={since} onChange={(e) => setSince(e.target.value)}>
              <option value="all">{tr('全部时间')}</option>
              <option value="1">{tr('最近24小时')}</option>
              <option value="7">{tr('最近7天')}</option>
              <option value="30">{tr('最近30天')}</option>
            </select>
          </label>
          <label>
            {tr('排序')}
            <select aria-label={tr('Run 排序')} value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">{tr(scope === 'all' ? '最近活动优先' : '最近结束优先')}</option>
              <option value="name">{tr('名称')}</option>
            </select>
          </label>
          <span className="filter-count mono">
            {loadedKey === requestKey ? page?.filtered : '—'} / {total}
          </span>
        </div>
        <div className="run-table" role="table" aria-label={tr('训练 Run 列表')}>
          <div className="run-table-heading run-grid" role="row">
            <div role="columnheader">
              <input
                type="checkbox"
                aria-label={tr('选择本页全部 Run')}
                disabled={!filtered.length}
                checked={all}
                onChange={() => toggle(filtered.map((r) => r.id))}
              />
            </div>
            <div role="columnheader">{tr('Run / 最新指标')}</div>
            <div role="columnheader">{tr('服务器')}</div>
            <div role="columnheader">{tr('状态')}</div>
            <div role="columnheader" className="right-align">
              {tr('最新 Step')}
            </div>
            <div role="columnheader">{tr('主指标趋势')}</div>
            <div role="columnheader" className="right-align">
              {tr(scope === 'all' ? '日志更新' : '结束记录')}
            </div>
          </div>
          <div role="rowgroup">
            {filtered.map((run) => {
              const value =
                run.primary ||
                run.summary?.distillation_loss ||
                run.summary?.mean_reward ||
                run.summary?.mean_episode_length ||
                run.latest.find((v) => /reward|loss/i.test(v.tag)) ||
                run.latest[0];
              return (
                <div
                  className={`run-row run-grid ${selection.includes(run.id) ? 'is-selected' : ''}`}
                  key={run.id}
                  role="row"
                >
                  <div role="cell">
                    <input
                      type="checkbox"
                      aria-label={tr('对比 {0}/{1}', { 0: privateText(run.server), 1: runLabel(run) })}
                      checked={selection.includes(run.id)}
                      onChange={() => toggle(run.id)}
                    />
                  </div>
                  <div className="run-name-cell" role="cell">
                    <div className="run-name">
                      <Star run={run} active={shelf.stars.includes(run.id)} />
                      <span className="run-color" style={{ background: runColor(run.id) }} />
                      <a href={`#/run/${run.id}`} title={privateText(run.path)}>
                        {runLabel(run)}
                      </a>
                    </div>
                    <div className="run-history-context" title={privateText(run.path)}>
                      {runContext(privateText(run.path))}
                    </div>
                    {run.note?.text && (
                      <p className="run-list-note" title={privateText(run.note.text)}>
                        {privateText(run.note.text)}
                      </p>
                    )}
                    <div className="run-subline">
                      <code>{run.source_type || 'tfevents'}</code>
                      <ReleasedBadge run={run} />
                      <span className="mono" title={run.id}>
                        {run.id.slice(0, 6)}
                      </span>
                      {value && (
                        <span className="run-latest" title={privateText(value.tag)}>
                          {privateText(value.tag)} <b className="mono">{metric(value.value)}</b>{' '}
                          {run.primary?.step != null && ' · u' + run.primary.step}
                        </span>
                      )}
                      {run.error && (
                        <span className="error-text" title={privateText(run.error)}>
                          {tr('读取异常')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="run-server-cell" role="cell">
                    {privateText(run.server)} <RunGpu run={run} />
                  </div>
                  <div className="run-status-cell" role="cell">
                    <StatusChip state={run.status} label={stateLabel(run)} />
                  </div>
                  <div role="cell" className="run-step mono right-align">
                    {number(run.latest_step ?? run.last_step)}
                  </div>
                  <div role="cell" className="run-trend">
                    <Sparkline run={run} />
                  </div>
                  <div role="cell" className="run-updated right-align" title={date(eventTime(run))}>
                    {ago(eventTime(run), now)}
                    {scope !== 'all' && (
                      <small>{tr(endRecord(run).reported ? '状态记录' : '最后日志')}</small>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {listError && <ErrorNotice>{privateText(listError)}</ErrorNotice>}
        {loadedKey !== requestKey && !listError && <Skeleton className="chart-skeleton" />}
        {loadedKey === requestKey && page && page.filtered > page.limit && (
          <div className="recent-runs-more">
            <span className="mono">
              {offset + 1}–{offset + filtered.length} / {page.filtered}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setPosition({ key: filters, offset: Math.max(0, offset - page.limit) })}
            >
              {tr('上一页')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + page.limit >= page.filtered}
              onClick={() => setPosition({ key: filters, offset: offset + page.limit })}
            >
              {tr('下一页')}
            </Button>
          </div>
        )}
        {loadedKey === requestKey && filtered.length === 0 && (
          <EmptyState icon="search" title={total ? tr('没有符合条件的 Run') : tr('尚未发现训练目录')}>
            {total
              ? tr('调整搜索词或切换状态筛选。')
              : tr('检查 config.yaml 中的目录 glob、SSH 别名与读取权限。')}
          </EmptyState>
        )}
      </Card>
    </section>
  );
}
