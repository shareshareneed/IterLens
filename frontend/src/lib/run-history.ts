import type { Run } from './api';

export type EndedScope = 'completed' | 'stopped';
const endedStates = new Set(['completed', 'paused', 'failed', 'finished']);
const timestamp = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

export function endedStatus(run: Run): string | null {
  const status = run.status === 'offline' ? run.last_known_status : run.status;
  return status && endedStates.has(status) ? status : null;
}

export function endRecord(run: Run) {
  const status = endedStatus(run);
  const stateTime = status && status !== 'finished' ? timestamp(run.state_time) : null;
  return { time: stateTime ?? timestamp(run.last_event_time), reported: stateTime !== null };
}

export function endedRuns(runs: Run[], scope: EndedScope, now: number, days: number | null = null) {
  return runs
    .filter((run) => {
      const status = endedStatus(run),
        time = endRecord(run).time;
      return (
        status !== null &&
        (scope === 'completed' ? status === 'completed' : status !== 'completed') &&
        (days === null || (time !== null && now - time <= days * 86400))
      );
    })
    .sort(
      (a, b) =>
        (endRecord(b).time ?? -Infinity) - (endRecord(a).time ?? -Infinity) || a.id.localeCompare(b.id),
    );
}

// Call with a privacy-filtered path so hidden intermediate directories stay hidden.
export function runContext(path: string) {
  return path.replace(/\\/g, '/').split('/').filter(Boolean).slice(-4).join(' / ');
}

let prefixes: string[] = [];
export let objectives: Record<string, string> = {};
export function configureExperiments(config: {
  experiment_prefixes?: string[];
  objectives?: Record<string, string>;
}) {
  prefixes = config.experiment_prefixes || [];
  objectives = config.objectives || {};
}

// Only derive a label from the visible, already redacted path.
export function experimentName(path: string, stage: string, id: string) {
  const project = path.match(/(?:^|\/)([^/]+)_20\d{6}\/runs\//)?.[1];
  const prefix = prefixes.find((p) => project?.startsWith(p));
  if (project && prefix && !path.includes('***')) {
    return (
      project
        .slice(prefix.length)
        .replace(/_T\d+$/, '')
        .replace(/_/g, ' · ') || stage
    );
  }
  return path.includes('***') ? stage + ' · ' + id.slice(0, 6) : stage;
}
