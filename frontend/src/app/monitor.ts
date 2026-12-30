import React, { useEffect, useState } from 'react';
import { viewParams } from '@/components/AnalysisLink';
import { get, type Overview, type Run } from '@/lib/api';
import { translate as tr } from '@/lib/i18n';
import { registerIdentities } from '@/lib/privacy';
import { useRead, type Frame } from '@/lib/useRead';

export function useSelection(rawRoute: string, route: string) {
  const shared = viewParams(rawRoute);
  const [localSelection, setLocalSelection] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem('selected-runs') || '[]');
      return Array.isArray(ids) ? [...new Set<string>(ids.filter((id) => typeof id === 'string' && id))] : [];
    } catch {
      return [];
    }
  });
  const [linked, setLinked] = useState<{ route: string; ids: string[] }>();
  const sharedRuns = route === '/compare' && shared.has('run');
  const selection = React.useMemo(
    () =>
      !sharedRuns
        ? localSelection
        : linked?.route === rawRoute
          ? linked.ids
          : [
              ...new Set(
                viewParams(rawRoute)
                  .getAll('run')
                  .filter((id) => /^[a-zA-Z0-9_-]{1,100}$/.test(id)),
              ),
            ].slice(0, 100),
    [localSelection, rawRoute, linked, sharedRuns],
  );
  useEffect(() => {
    localStorage.setItem('selected-runs', JSON.stringify(localSelection));
  }, [localSelection]);
  const toggle = (target: string | string[]) => {
    const page = new Set(typeof target === 'string' ? [target] : target);
    const ids = [...page].every((id) => selection.includes(id))
      ? selection.filter((id) => !page.has(id))
      : [...new Set([...selection, ...page])];
    if (sharedRuns) setLinked({ route: rawRoute, ids });
    else setLocalSelection(ids);
  };

  return { selection, toggle, replace: setLocalSelection };
}

async function readSelection(ids: string[], signal: AbortSignal) {
  const rows: Run[] = [];
  // The selection endpoint accepts at most 100 IDs.
  for (let i = 0; i < ids.length; i += 100) {
    const params = new URLSearchParams();
    for (const id of ids.slice(i, i + 100)) params.append('id', id);
    rows.push(...(await get<Run[]>('/api/run-selection?' + params, signal)));
  }
  return rows;
}

export function useRunData(route: string, selection: string[], overview?: Overview, frame?: Frame) {
  const [actionError, setError] = useState('');
  const runId = route.startsWith('/run/') ? route.split('/')[2] : '';
  const appearance = route === '/appearance';
  const key = appearance
    ? 'appearance'
    : !overview
      ? ''
      : runId
        ? 'run:' + runId
        : route === '/compare'
          ? 'compare:' + JSON.stringify(selection)
          : '';
  const { data, error, loading } = useRead(
    key,
    appearance ? (frame?.manual ?? 0) : frame?.tick,
    async (signal) => {
      const runs = appearance
        ? await get<Run[]>('/api/runs', signal)
        : runId
          ? await get<Run[]>('/api/run-selection?related=true&id=' + encodeURIComponent(runId), signal)
          : await readSelection(selection, signal);
      if (!signal.aborted) registerIdentities({ runs, servers: overview?.servers || [] });
      return { data: { runs, frame } };
    },
  );
  useEffect(() => setError(''), [key]);
  const detailRuns = data?.runs ?? [];
  const selected = React.useMemo(() => {
    if (route !== '/compare' || !data) return [];
    const byId = new Map(data.runs.map((run) => [run.id, run]));
    return selection.flatMap((id) => byId.get(id) || []);
  }, [route, selection, data]);

  return {
    detailRuns,
    selected,
    current: detailRuns.find((run) => run.id === runId),
    error: error ? tr('本地后端暂不可用：{0}', { 0: error }) : actionError,
    setError,
    waiting: loading,
    frame: data?.frame ?? frame,
  };
}
