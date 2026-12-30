import { AnalysisLink, viewParams } from '@/components/AnalysisLink';
import { useEffect, useMemo, useState } from 'react';
import { matches, metricVisible, readPreference, homePins } from '@/lib/metrics';
import type { Run, Tag } from '@/lib/api';
import { privateText } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { metricTitle } from '@/lib/display';
import { download } from '@/lib/data';
import { LazyChart, type ChartOptions } from '@/charts/LazyChart';

import { EventStrip } from './EventStrip';
import { presets } from './presets';

function catalog(tags: Tag[], run: Run) {
  const usable = tags.filter((t) => !t.duplicate_of && !matches(t.tag, run.metrics_profile?.hidden));
  const pick = (patterns: string[]) => [
    ...new Set(patterns.flatMap((p) => usable.filter((t) => matches(t.tag, [p])).map((t) => t.tag))),
  ];
  const core = pick([
    ...(run.metrics_profile?.pinned || []),
    'Train/mean_reward',
    'Mean reward',
    'Mean total reward',
    'Distillation/loss',
    'Train/mean_episode_length',
    'Mean episode length',
    'Loss/surrogate',
    'Loss/value',
    '*approx_kl',
    '*entropy',
    '*clip_fraction',
    usable.some((t) => t.tag === 'Perf/wall_fps') ? 'Perf/wall_fps' : 'Perf/total_fps',
    '*learning_rate',
  ]);
  const selected = usable.find((t) => t.tag === run.primary?.tag);
  const primary = usable
    .filter((t) =>
      ['reward.mean', 'episode_length.mean', 'loss.policy', 'loss.value', 'loss.total'].includes(
        t.canonical_key || '',
      ),
    )
    .map((t) => t.tag);
  const other = usable.filter((t) => metricVisible(t.tag, run.metrics_profile, {}, t)).map((t) => t.tag);
  const goals = pick(['*/success_rate', '*success_rate*', '*pass_rate*', '*eval*/return*']);
  return {
    只看核心: [
      ...new Set([
        ...(selected && run.primary?.custom ? [selected.tag] : []),
        ...core,
        ...primary,
        ...goals,
        ...other,
        ...usable.map((t) => t.tag),
      ]),
    ].slice(0, 8),
    任务表现: goals.slice(0, 16),
    ...Object.fromEntries(
      Object.entries(presets).map(([key, patterns]) => [key, pick(patterns).slice(0, 16)]),
    ),
  } as Record<string, string[]>;
}

type Layout = { tags: string[]; wide: string[] };
const valid = (v: Layout) =>
  v &&
  [v.tags, v.wide].every(
    (list) =>
      Array.isArray(list) &&
      list.length <= 5000 &&
      list.every((x) => typeof x === 'string' && x.length <= 1024),
  );
const layout = (tags: string[]): Layout => ({ tags, wide: [] });
export default function Board({
  tags,
  run,
  related,
  options,
}: {
  tags: Tag[];
  run: Run;
  related: Run[];
  options: Omit<ChartOptions, 'controls'>;
}) {
  const [events, inspect] = useState(false),
    [cursor, setCursor] = useState<number>();
  const perf = location.hash.split('?')[0].endsWith('/perf');
  const key = 'tm.board.v2.' + run.id + (perf ? '.perf' : ''),
    family = 'tm.board.default.' + run.name;
  useEffect(() => {
    const scrollKey = key + '.scroll';
    const remember = () => sessionStorage.setItem(scrollKey, String(window.scrollY));
    const frame = requestAnimationFrame(() => {
      const y = Number(sessionStorage.getItem(scrollKey));
      if (y > 0) window.scrollTo(0, y);
      window.addEventListener('scroll', remember, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', remember);
    };
  }, [key]);
  const [custom, setCustom] = useState<Layout | null>(() => {
    const share = viewParams();
    if (share.has('tile')) return { tags: [...new Set(share.getAll('tile'))], wide: share.getAll('wide') };
    const v =
      readPreference<Layout | null>(key, null) ?? (perf ? null : readPreference<Layout | null>(family, null));
    return v && valid(v) ? v : null;
  });
  const [templates, setTemplates] = useState<{ name: string; view: Layout }[]>(() => {
    const v = readPreference<any[]>('tm.boards', []);
    return Array.isArray(v) ? v.filter((t) => typeof t?.name === 'string' && valid(t.view)) : [];
  });
  const [search, setSearch] = useState(() => sessionStorage.getItem(key + '.search') || '');

  const [favorites, fav] = useState<string[]>(() => {
    const v = readPreference<string[]>('tm.favorites', []);
    return Array.isArray(v) ? v.filter((t) => typeof t === 'string') : [];
  });
  const [pins, pin] = useState(() => homePins(run.id));
  const [message, setMessage] = useState('');
  const [collapsed, collapse] = useState(() => sessionStorage.getItem(key + '.collapse') === 'yes');
  const available = useMemo(
    () => catalog(tags, run),
    [tags, run.metrics_profile, run.primary?.tag, run.primary?.custom],
  );
  const byName = useMemo(() => new Map(tags.map((t) => [t.tag, t])), [tags]);
  const legacy = useMemo(
    () =>
      readPreference<Record<string, boolean>>(
        'metrics-visible:' + (run.metrics_profile?.pinned?.includes('Distillation/*') ? run.id : run.name),
        {},
      ),
    [run],
  );
  const view = custom ?? layout(available[perf ? '训练性能' : '只看核心'] || []);
  const list = view.tags.filter((t) => byName.has(t));
  const save = (v: Layout) => {
    setCustom(v);
    localStorage.setItem(key, JSON.stringify(v));
    setMessage('');
  };
  const toggle = (tag: string) =>
    save({ ...view, tags: list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag] });
  function move(from: string, to: string) {
    if (from === to || !list.includes(from)) return;
    const next = list.filter((t) => t !== from);
    next.splice(list.indexOf(to), 0, from);
    save({ ...view, tags: next });
  }
  function template(name: string, v: Layout, remove = false) {
    const next = templates.filter((t) => t.name !== name);
    if (!remove) next.push({ name, view: v });
    localStorage.setItem('tm.boards', JSON.stringify(next));
    setTemplates(next);
    setMessage(remove ? tr('已删除') : tr('已保存'));
  }
  const filtered = useMemo(
    () =>
      tags.filter((t) =>
        privateText(t.tag + ' ' + metricTitle(t, t.tag))
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      ),
    [tags, search, document.documentElement.lang, privateText(run.path)],
  );
  const groups = new Map<string, Tag[]>();
  for (const item of filtered) {
    const key = item.tag.split('/')[0];
    const group = groups.get(key) || [];
    group.push(item);
    groups.set(key, group);
  }
  return (
    <section>
      <div className="lab-bar presets">
        <button
          aria-pressed={events}
          disabled={options.axis !== 'step'}
          title={tr('在 Step 轴查看')}
          onClick={() => inspect(!events)}
        >
          {tr('事件联动')}
        </button>
        {Object.entries(available)
          .filter(([, v]) => v.length)
          .map(([name, v]) => (
            <button
              key={name}
              type="button"
              aria-pressed={v.join('\n') === list.join('\n')}
              onClick={() => save(layout(v))}
            >
              {tr(name)}
            </button>
          ))}
        <button onClick={() => save(layout(favorites))}>☆ {tr('收藏')}</button>
        <AnalysisLink fields={{ tile: list, wide: view.wide }} options={options} />
        <details className="templates">
          <summary>{tr('看板管理')}</summary>
          <div className="template-menu">
            <button
              onClick={() => {
                const name = prompt(tr('模板名称'))?.trim();
                if (name && (!templates.some((t) => t.name === name) || confirm(tr('替换现有模板？'))))
                  template(name, view);
              }}
            >
              {tr('保存为模板')}
            </button>
            <button
              onClick={() => {
                localStorage.setItem(family, JSON.stringify(view));
                setMessage(tr('已设为同类型新实验默认'));
              }}
            >
              {tr('设为同类型默认')}
            </button>
            <button
              onClick={() => {
                localStorage.removeItem(family);
                setMessage(tr('已取消同类型默认'));
              }}
            >
              {tr('取消同类型默认')}
            </button>
            <button
              onClick={() =>
                download(
                  'board.json',
                  JSON.stringify({ tags: view.tags.map(privateText), wide: view.wide.map(privateText) }),
                  'application/json',
                )
              }
            >
              {tr('导出布局')}
            </button>
            <label>
              {tr('导入布局')}
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    if (file.size > 500000) throw Error();
                    const v = JSON.parse(await file.text());
                    if (!valid(v)) throw Error();
                    save({ tags: [...new Set<string>(v.tags)], wide: v.wide });
                  } catch {
                    setMessage(tr('布局格式无效'));
                  }
                }}
              />
            </label>
            {Object.keys(legacy).length > 0 && (
              <button
                onClick={() =>
                  save(
                    layout(
                      tags
                        .filter((t) => metricVisible(t.tag, run.metrics_profile, legacy, t))
                        .map((t) => t.tag),
                    ),
                  )
                }
              >
                {tr('载入旧版偏好')}
              </button>
            )}
            {templates.map((t) => (
              <div key={t.name}>
                <button onClick={() => save(t.view)}>{privateText(t.name)}</button>
                <button aria-label={tr('删除模板')} onClick={() => template(t.name, t.view, true)}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </details>
      </div>
      {message && <p role="status">{message}</p>}
      {events && options.axis === 'step' && <EventStrip run={run} step={cursor} set={setCursor} />}
      <div className={`detail-workspace ${collapsed ? 'tags-collapsed' : ''}`}>
        <aside className="tag-panel">
          <div className="tag-panel-heading">
            <strong>{tr('指标')}</strong>
            <span>
              {list.length} / {tags.length}
            </span>
            <button
              aria-label={tr('折叠指标导航')}
              onClick={() => {
                collapse(!collapsed);
                sessionStorage.setItem(key + '.collapse', collapsed ? 'no' : 'yes');
              }}
            >
              {collapsed ? '→' : '←'}
            </button>
          </div>
          <div className="tag-panel-body">
            <input
              type="search"
              className="lab-input"
              placeholder={tr('搜索指标…')}
              aria-label={tr('搜索 tag')}
              value={search}
              onChange={(e) => {
                sessionStorage.setItem(key + '.search', e.target.value);
                setSearch(e.target.value);
              }}
            />
            <div className="tag-actions">
              <button onClick={() => save(layout(filtered.map((t) => t.tag)))}>
                {search ? tr('仅看匹配') : tr('显示全部')}
              </button>
              <button onClick={() => save(layout([]))}>{tr('清空')}</button>
            </div>
            {search && (
              <p role="status">
                {tr('匹配')} {filtered.length}
              </p>
            )}
            {[...groups].map(([name, items]) => (
              <details
                key={name + !!search}
                className="tag-group"
                open={!!search || sessionStorage.getItem(key + '.' + name) === '1'}
                onToggle={(e) => {
                  if (!search) sessionStorage.setItem(key + '.' + name, e.currentTarget.open ? '1' : '0');
                }}
              >
                <summary>
                  {privateText(name)} · {items.length}
                </summary>
                {items.map((t) => (
                  <div className="tag-choice" key={t.tag}>
                    <label className="tag-item">
                      <input
                        type="checkbox"
                        checked={list.includes(t.tag)}
                        aria-label={tr('显示 {0}', { 0: privateText(t.tag) })}
                        onChange={() => toggle(t.tag)}
                      />
                      <span title={privateText(t.tag)}>{privateText(metricTitle(t, t.tag))}</span>
                    </label>
                    <button
                      aria-label={tr('收藏') + privateText(t.tag)}
                      aria-pressed={favorites.includes(t.tag)}
                      onClick={() => {
                        const next = favorites.includes(t.tag)
                          ? favorites.filter((x) => x !== t.tag)
                          : [...favorites, t.tag];
                        fav(next);
                        localStorage.setItem('tm.favorites', JSON.stringify(next));
                      }}
                    >
                      {favorites.includes(t.tag) ? '★' : '☆'}
                    </button>
                  </div>
                ))}
              </details>
            ))}
          </div>
        </aside>
        <div className="board-grid">
          {!list.length && <p>{tr('从左侧选择指标或切换看板')}</p>}
          {list.map((name, i) => {
            const item = byName.get(name)!,
              wide = view.wide.includes(name);
            return (
              <div
                key={name}
                className={wide ? 'board-cell wide' : 'board-cell'}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(e.dataTransfer.getData('text/plain'), name);
                }}
              >
                <div className="tile-tools">
                  <span draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', name)}>
                    ⠿
                  </span>
                  <button disabled={!i} aria-label={tr('前移')} onClick={() => move(name, list[i - 1])}>
                    ←
                  </button>
                  <button
                    disabled={i === list.length - 1}
                    aria-label={tr('后移')}
                    onClick={() => move(name, list[i + 1])}
                  >
                    →
                  </button>
                  <button
                    onClick={() =>
                      save({
                        ...view,
                        wide: wide ? view.wide.filter((x) => x !== name) : [...view.wide, name],
                      })
                    }
                  >
                    {wide ? tr('还原宽度') : tr('通栏')}
                  </button>
                  {(!item.run_id || item.run_id === run.id) && (
                    <button
                      aria-pressed={pins.includes(name)}
                      title={tr('最多固定三项指标到首页')}
                      onClick={() => {
                        const next = pins.includes(name) ? pins.filter((k) => k !== name) : [...pins, name];
                        if (next.length > 3) {
                          setMessage(tr('已固定三项，请先取消一项'));
                          return;
                        }
                        pin(next);
                        localStorage.setItem('tm.home.' + run.id, JSON.stringify(next));
                        setMessage(tr('已固定到首页') + ' · ' + next.length + '/3');
                      }}
                    >
                      {pins.includes(name) ? tr('取消固定') : tr('固定到首页')}
                    </button>
                  )}
                  <button aria-label={tr('移除指标')} onClick={() => toggle(name)}>
                    ×
                  </button>
                </div>
                <LazyChart
                  runs={[[run, ...related].find((r) => r.id === item.run_id) || run]}
                  title={privateText(metricTitle(item))}
                  tag={name}
                  category={item.category}
                  unit={item.curriculum?.level === null ? 'level' : item.curriculum ? 'count' : undefined}
                  probe={events && options.axis === 'step' && item.run_id === run.id ? setCursor : undefined}
                  cursorStep={
                    events && options.axis === 'step' && item.run_id === run.id ? cursor : undefined
                  }
                  linkGroup={run.id + ':' + options.axis}
                  {...options}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
