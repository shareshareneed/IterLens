import { translate as tr } from './i18n';
import type { MetricsProfile, Run, Tag } from './api';

export function matches(tag: string, patterns: string[] = []) {
  return patterns.some((pattern) =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')}$`,
      'i',
    ).test(tag),
  );
}
const commonMetrics = ['reward.mean', 'episode_length.mean', 'loss.policy', 'loss.value', 'loss.total'];
const overview =
  /^(Mean(?: total)? reward|Mean episode length|Train\/(?:mean_reward|task_reward|mean_episode_length))$/i;
export function pinned(tag: string, profile: MetricsProfile = {}) {
  return matches(tag, profile.pinned) || overview.test(tag) || /^Reward\//i.test(tag) || /loss/i.test(tag);
}
let duplicateSuffixes = ['/time'];
export function setDuplicateSuffixes(value: string[] | undefined) {
  if (value) duplicateSuffixes = value;
}
export function prepareTags(tags: Tag[], runRules: { duplicate_suffixes?: string[] }[] = []) {
  const suffixes = runRules.find((r) => r.duplicate_suffixes)?.duplicate_suffixes || duplicateSuffixes;
  const byTag = new Map(tags.map((t) => [t.tag, t]));
  return tags
    .filter((tag) => !tag.curriculum_superseded)
    .map((tag) => {
      const suffix = suffixes.find((s) => tag.tag.endsWith(s));
      const base = suffix ? byTag.get(tag.tag.slice(0, -suffix.length)) : undefined;
      return {
        ...tag,
        duplicate_of: base && (base.category || 'other') === (tag.category || 'other') ? base.tag : undefined,
      };
    });
}
export function coreMetric(item: Tag, profile: MetricsProfile = {}) {
  if (matches(item.tag, profile.hidden)) return false;
  if (item.curriculum?.level === null) return item.count > item.nonfinite_count;
  if (item.constant) return false;
  if (matches(item.tag, profile.pinned)) return true;
  if (
    item.duplicate_of ||
    /adam_steps|learning[_ /]?rate|optimizer.*(?:step|beta|eps|moment)/i.test(item.tag)
  )
    return false;
  return pinned(item.tag, profile) || commonMetrics.includes(item.canonical_key || '');
}
export function metricVisible(
  tag: string,
  profile: MetricsProfile = {},
  overrides: Record<string, boolean> = {},
  item?: Tag,
) {
  return overrides[tag] ?? coreMetric(item || { tag, count: 0, last_step: 0, nonfinite_count: 0 }, profile);
}
export function metricCategories(): Record<string, string> {
  return {
    reward: tr('奖励'),
    episode_length: tr('回合长度'),
    curriculum: tr('课程'),
    loss: tr('损失'),
    entropy: tr('熵'),
    lr: tr('学习率'),
    perf: tr('性能'),
    noise: tr('动作噪声'),
    other: tr('其他指标'),
  };
}
export function metricGroups(tags: Tag[], profile: MetricsProfile = {}) {
  const groups = Object.entries(metricCategories()).map(([id, title]) => ({ id, title, tags: [] as Tag[] }));
  for (const item of tags) {
    const category = coreMetric(item, profile)
      ? item.curriculum
        ? 'curriculum'
        : item.category ||
          (/loss/i.test(item.tag)
            ? 'loss'
            : /length/i.test(item.tag)
              ? 'episode_length'
              : /rew/i.test(item.tag)
                ? 'reward'
                : 'other')
      : 'other';
    (groups.find((g) => g.id === category) || groups[groups.length - 1]).tags.push(item);
  }
  return groups.filter((g) => g.tags.length);
}
export function curriculumMeanTag(tags: Tag[], terrain: string) {
  return (
    tags
      .filter((t) => t.curriculum?.terrain === terrain && t.curriculum.level == null)
      .sort((a, b) => b.last_step - a.last_step)[0] ??
    tags.find((t) => !t.curriculum_superseded && t.tag === `Curriculum/${terrain}/level_mean`)
  );
}
export function duration(value: number | undefined | null) {
  if (value == null || !Number.isFinite(value)) return '—';
  const seconds = Math.max(0, Math.round(value));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
export function readPreference<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

export function homePins(id: string): string[] {
  const v = readPreference<unknown>('tm.home.' + id, []);
  return Array.isArray(v)
    ? v.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 512).slice(0, 3)
    : [];
}

export type ComparisonMetric = {
  key: string;
  sample: Tag;
  byRun: Map<string, Tag>;
  priority: number;
};

export function comparisonMetrics(runs: Run[], lists: Record<string, Tag[]>, canonical: boolean) {
  const metrics = new Map<string, ComparisonMetric>();
  const saved = readPreference<string[]>('tm.favorites', []);
  const favorites = new Set(Array.isArray(saved) ? saved : []);
  for (const run of runs) {
    const pins = homePins(run.id);
    const primary = run.primary?.tag || run.summary?.distillation_loss?.tag || run.summary?.mean_reward?.tag;
    for (const item of lists[run.id] || []) {
      const key = canonical ? item.canonical_key || item.tag : item.tag;
      const metric = metrics.get(key) || { key, sample: item, byRun: new Map<string, Tag>(), priority: 0 };
      // Match the first series per run, even if several aliases share one canonical key.
      if (metric.byRun.has(run.id)) continue;
      metric.byRun.set(run.id, item);
      let priority = 0;
      if (item.tag === primary) priority = 5;
      else if (favorites.has(item.tag) || pins.includes(item.tag)) priority = 4;
      else if (!matches(item.tag, run.metrics_profile?.hidden)) {
        if (matches(item.tag, run.metrics_profile?.pinned)) priority = 3;
        else if (commonMetrics.includes(item.canonical_key || '')) priority = 2;
        else if (coreMetric(item, run.metrics_profile)) priority = 1;
      }
      metric.priority = Math.max(metric.priority, priority);
      metrics.set(key, metric);
    }
  }
  return [...metrics.values()].sort(
    (a, b) => b.byRun.size - a.byRun.size || b.priority - a.priority || a.key.localeCompare(b.key),
  );
}
