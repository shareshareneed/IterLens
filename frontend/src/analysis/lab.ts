import { useData } from '@/lib/data';

export async function saveStudy(id: string, payload: Study): Promise<Study> {
  const result = await fetch('/api/runs/' + id + '/study', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!result.ok)
    throw Error(
      result.status === 409 ? '记录已在其他页面更新，请保留草稿并刷新核对' : '未保存，请核对字段和长度',
    );
  return result.json();
}

export type Episode = {
  protocol: string;
  split: string;
  model: string;
  terrain: string;
  seed: string;
  scene?: string;
  trial?: string;
  level: number;
  speed?: number;
  success: number;
  clean?: number;
  reason: string;
  width?: number;
  video?: string;
};
export type Lab = {
  study?: Study;
  suggested_targets?: string[];
  screens?: import('./paired').Screens;
  scores?: unknown;
  pace?: { tag: string; step: number; seconds: number };
  warning?: string;
  source?: string;
  parameters?: Record<string, unknown>;
  differences?: Record<string, unknown[]>;
  episodes?: Episode[];
  resume?: {
    checkpoint?: string;
    completed_updates?: number;
    solver?: string;
    sha256?: string;
    time?: number;
    optimizer_calls?: number;
  };
  branches?: (Lab['parents'][number] & { parent: string })[];
  unresolved?: boolean;
  parents: { id: string; path: string; server: string; name: string; step: number }[];
  changes: { version: number; time: number; fields: string[]; step?: number }[];
  gaps?: { time: number; step: number; seconds: number }[];
};
export function evidenceVersion(run: import('@/lib/api').Run) {
  const m = run.metadata;
  return JSON.stringify([run.id, run.config_version, run.primary?.tag, m?.screen, m?.checkpoint_steps]);
}
export function useLab(id: string, version?: string | number | null, details = true) {
  return useData<Lab>('/api/runs/' + id + '/lab?details=' + details, version ?? undefined);
}

export type Study = {
  revision: number;
  updated?: number;
  objective?: string;
  baseline?: string;
  changes?: string;
  expected?: string;
  conclusion?: string;
  next?: string;
  targets?: string[];
  goals?: import('./models').Goal[];
  keep?: number[];
  outcome?: 'open' | 'met' | 'partial' | 'missed';
};
