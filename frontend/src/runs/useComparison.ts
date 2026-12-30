import { get, type Run } from '@/lib/api';
import { useRead } from '@/lib/useRead';
import { useTagLists } from './useTags';
import { translate as tr } from '@/lib/i18n';
import { registerConfigIdentities } from '@/lib/privacy';
import type { ConfigRow } from './config-model';
import type { Lab } from '@/analysis/lab';

// Sampling rates and origins change with the configuration, not with every training step.
export function useComparison(runs: Run[]) {
  const tags = useTagLists(runs);
  const ids = runs.map((r) => r.id).join(',');
  const limited = runs.length > 20;
  const versions = runs.map((r) => r.config_version).join(',');
  const configs = useRead<ConfigRow[]>(limited || runs.length < 2 ? '' : ids, versions, async (signal) => {
    const { rows } = await get<{ rows: ConfigRow[] }>(
      '/api/compare/config?run_ids=' + runs.map((r) => encodeURIComponent(r.id)).join(','),
      signal,
    );
    if (!signal.aborted)
      registerConfigIdentities(
        Object.fromEntries(
          rows.flatMap((row) => Object.entries(row.values).map(([id, v]) => [id + '.' + row.key, v])),
        ),
      );
    return { data: rows };
  });
  const origins = useRead<Record<string, Lab>>(limited ? '' : ids, versions, async (signal) => {
    const result = await Promise.allSettled(
      runs.map((r) => get<Lab>('/api/runs/' + r.id + '/lab?details=false', signal)),
    );
    const data: Record<string, Lab> = {};
    for (const [index, item] of result.entries())
      if (item.status === 'fulfilled') data[runs[index].id] = item.value;
    return { data, error: result.some((r) => r.status === 'rejected') ? tr('无法读取起点配置') : '' };
  });
  return {
    ids,
    tagLists: tags.data ?? {},
    metadata: origins.data ?? {},
    error: [tags.error, origins.error].filter(Boolean).join(' · '),
    diffs: configs.data ?? [],
    configError: limited ? tr('配置对比最多支持 20 项，曲线仍可查看') : (configs.error ?? ''),
  };
}
