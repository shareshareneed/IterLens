export type ConfigHelp = {
  zh: { label: string; description: string };
  en: { label: string; description: string };
  source: string;
  kind?: string;
  reward_name?: string;
};
let catalog: Record<string, ConfigHelp> = {};
let patterns: string[] = [];
export function configureConfigHelp(entries: Record<string, ConfigHelp>) {
  catalog = entries;
  patterns = Object.keys(entries).sort((a, b) => b.length - a.length);
}

export function configHelp(key: string, language: 'zh' | 'en') {
  const plain = key.replace(/^config\./, '');
  const term = plain.replace(/\.(?:weight|scale)$/, '');
  const rewardField =
    /(?:^|\.)(?:original_reward_terms|reward_scales|rewards\.scales)\.[^.]+$|(?:^|\.)(?:rewards|reward_terms)\.[^.]+\.(?:weight|scale)$/.test(
      plain,
    );
  const pattern = patterns.find(
    (p) =>
      (!rewardField || catalog[p].kind === 'reward') &&
      (plain === p || plain.endsWith('.' + p) || term === p || term.endsWith('.' + p)),
  );
  const help = pattern ? catalog[pattern] : undefined;
  return help
    ? { ...help[language], source: help.source, known: true }
    : {
        label: language === 'zh' ? '尚未收录说明' : 'Description not available',
        description:
          language === 'zh'
            ? '此字段尚无可靠定义，请结合所属模块的配置或源码确认；监控器不会根据名称推断其优化作用。'
            : 'No verified definition is available. Check the owning module; optimization behavior is not inferred from its name.',
        source: '',
        known: false,
      };
}

export function rewardRows(flat: Record<string, unknown>) {
  const selected = new Map<string, { name: string; key: string; weight: number; priority: number }>();
  for (const [key, value] of Object.entries(flat)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const plain = key.replace(/^config\./, '');
    const recorded = /^(?:run_metadata\.)?original_reward_terms\.([^.]+)$/.exec(plain);
    const scales = /^(?:(?:env|environment)\.)?(?:reward_scales|rewards\.scales)\.([^.]+)$/.exec(plain);
    const term = /^(?:(?:env|environment)\.)?(?:rewards|reward_terms)\.([^.]+)\.(?:weight|scale)$/.exec(
      plain,
    );
    const custom = catalog[plain]?.kind === 'reward' && /\.weight$/.test(plain) ? catalog[plain] : undefined;
    const name = recorded?.[1] || scales?.[1] || term?.[1] || custom?.reward_name;
    if (!name) continue;
    const priority = recorded ? 3 : custom ? 2 : 1;
    if (!selected.has(name) || selected.get(name)!.priority < priority)
      selected.set(name, { name, key, weight: value, priority });
  }
  return [...selected.values()];
}

export function isDistillation(flat: Record<string, unknown>) {
  return Object.entries(flat).some(
    ([key, value]) =>
      /^(?:config\.)?algorithm\.class_name$/.test(key) &&
      typeof value === 'string' &&
      /distill|dagger|supervised/i.test(value) &&
      !/ppo/i.test(value),
  );
}
