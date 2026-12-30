import { useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { privateText, usePrivacyRevision } from '@/lib/privacy';
import { metricTitle } from '@/lib/display';
import { objectives } from '@/lib/run-history';
import { metricCategories, type ComparisonMetric } from '@/lib/metrics';

const names: Record<string, string> = {
  'reward.mean': '平均奖励',
  'episode_length.mean': '平均回合长度',
  'loss.policy': '策略损失',
  'loss.value': '价值损失',
  'loss.total': '总损失',
};
export function comparisonTitle({ key, sample }: ComparisonMetric) {
  const label = objectives[sample.tag] || names[sample.canonical_key || ''];
  return typeof label === 'string' && label
    ? tr(label)
    : privateText(
        sample.curriculum || (sample.label !== sample.tag && sample.label) ? metricTitle(sample) : key,
      );
}

export function MetricPicker({
  metrics,
  tag,
  total,
  select,
}: {
  metrics: ComparisonMetric[];
  tag: string;
  total: number;
  select: (key: string) => void;
}) {
  const [open, toggle] = useState(false);
  const [query, search] = useState('');
  const [shared, restrict] = useState(false);
  const [category, group] = useState('');
  const [limit, show] = useState(30);
  const results = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const language = useLanguage();
  const mask = usePrivacyRevision();
  const categories = metricCategories();
  const options = useMemo(
    () =>
      metrics.map((m) => {
        const title = comparisonTitle(m);
        const kind = m.sample.category || 'other';
        const terms = [
          title,
          m.key,
          kind,
          categories[kind],
          m.sample.canonical_key,
          ...Array.from(m.byRun.values(), (t) => t.tag),
        ].join(' ');
        return { ...m, title, kind, text: privateText(terms).toLowerCase() };
      }),
    [metrics, language, mask],
  );
  const common = options.filter((m) => m.byRun.size === total);
  const current = options.find((m) => m.key === tag);
  const quick = common.filter((m) => m.priority >= 2).slice(0, 4);
  if (current && !quick.includes(current)) quick.splice(3, 1, current);
  const words = query.trim().toLowerCase().split(/\s+/);
  const filtered = (shared ? common : options).filter(
    (m) => (!category || category === m.kind) && words.every((word) => m.text.includes(word)),
  );
  function close(key?: string) {
    if (key) select(key);
    if (open) button.current?.focus();
    toggle(false);
    search('');
    show(30);
  }
  return (
    <div
      className="metric-picker"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') close();
      }}
    >
      <div className="lab-bar">
        <strong>{tr('对比指标')}</strong>
        {quick.map((m) => (
          <button
            key={m.key}
            title={privateText(m.key)}
            aria-pressed={tag === m.key}
            onClick={() => close(m.key)}
          >
            {quick.some((other) => other.key !== m.key && other.title === m.title)
              ? privateText(m.key)
              : m.title}
          </button>
        ))}
        <button
          className="browse-metrics"
          ref={button}
          aria-expanded={open}
          onClick={() => (open ? close() : toggle(true))}
        >
          <Icon name="search" /> {tr('查找指标')} · {options.length}
        </button>
        {current && current.byRun.size < total && (
          <span>{tr('仅 {0} / {1} 个实验有此指标', { 0: current.byRun.size, 1: total })}</span>
        )}
      </div>
      {open && (
        <section className="metric-browser">
          <div className="lab-bar">
            <input
              type="search"
              autoFocus
              aria-label={tr('搜索指标')}
              placeholder={tr('输入名称或多个关键词，用空格分隔')}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                show(30);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                if (filtered.length === 1) close(filtered[0].key);
                else results.current?.querySelector('button')?.focus();
              }}
            />
            <select
              aria-label={tr('指标类别')}
              value={category}
              onChange={(e) => {
                group(e.target.value);
                show(30);
              }}
            >
              <option value="">{tr('全部类别')}</option>
              {[...new Set(options.map((m) => m.kind))].map((k) => (
                <option key={k} value={k}>
                  {categories[k] || privateText(k)}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={shared}
                onChange={(e) => {
                  restrict(e.target.checked);
                  show(30);
                }}
              />
              {tr('仅共同指标')} · {common.length}
            </label>
            <span role="status">{tr('匹配 {0} 项', { 0: filtered.length })}</span>
          </div>
          <div ref={results} className="metric-results" key={[category, shared, query].join('/')}>
            {filtered.slice(0, limit).map((m) => (
              <button key={m.key} onClick={() => close(m.key)} aria-pressed={m.key === tag}>
                <span>
                  {m.title}
                  {m.title !== privateText(m.key) && <code>{privateText(m.key)}</code>}
                </span>
                <span>
                  {m.byRun.size} / {total}
                </span>
              </button>
            ))}
            {limit < filtered.length && <button onClick={() => show(limit + 30)}>{tr('显示更多')}</button>}
            {!filtered.length && (
              <button
                onClick={() => {
                  search('');
                  group('');
                  restrict(false);
                }}
              >
                {tr('没有匹配项，清除筛选')}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
