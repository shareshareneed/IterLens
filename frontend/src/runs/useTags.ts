import { useMemo } from 'react';
import { get, type Run, type Tag } from '@/lib/api';
import { prepareTags } from '@/lib/metrics';
import { useRead } from '@/lib/useRead';

type TagLists = Record<string, Tag[]>;
export function useTagLists(runs: Run[]) {
  return useRead<TagLists>(
    JSON.stringify(runs.map((r) => r.id)),
    runs.map((r) => r.data_version).join(','),
    async (signal, previous) => {
      const results = await Promise.allSettled(
        runs.map((r) => get<Tag[]>('/api/runs/' + r.id + '/tags', signal)),
      );
      const data: TagLists = {};
      const errors: string[] = [];
      results.forEach((result, index) => {
        const run = runs[index];
        if (result.status === 'fulfilled')
          data[run.id] = result.value.filter((t) => !t.curriculum_superseded);
        else {
          errors.push(run.name + ': ' + String(result.reason));
          data[run.id] = previous?.[run.id] ?? [];
        }
      });
      return { data, error: errors.join('; ') };
    },
  );
}
export function useTags(run: Run, relatedRuns: Run[] = []) {
  const { data, loading, error } = useTagLists([run, ...relatedRuns]);
  const tags = useMemo(() => {
    const unique = new Map<string, Tag>();
    for (const [run_id, tags] of Object.entries(data ?? {})) {
      for (const tag of tags) if (!unique.has(tag.tag)) unique.set(tag.tag, { ...tag, run_id });
    }
    return prepareTags([...unique.values()], run.metric_rules);
  }, [data, run.metric_rules]);
  return { loaded: !loading, tags, error };
}
