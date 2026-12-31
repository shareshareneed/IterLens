export type GPU = {
  index: string;
  name: string;
  utilization: number | null;
  memory_used: number | null;
  memory_total: number | null;
  temperature: number | null;
};
export type Server = {
  local?: boolean;
  host?: {
    available_gib?: number;
    disk_gib?: number;
    disk_device?: string;
    disk_mount?: string;
    disk_root?: string;
    disk_hours?: number;
    disk_minutes?: number;
    disk_rate?: number;
    disk_trend?: string;
  };
  name: string;
  ssh_host: string;
  online: boolean;
  connection_state?: 'connecting' | 'online' | 'reconnecting' | 'offline' | 'degraded';
  failures?: number;
  error_kind?: 'network' | 'source' | 'collection' | null;
  last_success: number | null;
  error: string | null;
  gpu_error: string | null;
  gpus: GPU[];
  offline_since?: number | null;
  offline_seconds?: number;
  hidden?: boolean;
  hidden_reason?: string | null;
  removed_at?: number | null;
  run_count?: number;
  running_count?: number;
};
export type MetricsProfile = { pinned?: string[]; hidden?: string[]; primary?: string; direction?: 'min' | 'max' | 'observe' };
export type RunMetadata = {
  checkpoint_steps?: number[];
  screen?: { update: number; wins: number; total: number; q?: number; v?: number; measured: number[] };
  disk_device?: string;
  gpu_assignment?: { indices: number[]; source: 'compute' | 'visible' } | null;
  iteration?: number;
  total_iterations?: number;
  eta_seconds?: number;
  elapsed_seconds?: number;
  iteration_seconds?: number;
  iteration_compute_seconds?: number;
  iteration_wait_seconds?: number;
  iteration_timing_step?: number;
  updated_at?: number;
  framework?: string;
  simulator?: string | null;
  git_commit?: string | null;
  hyperparameters?: Record<string, unknown>;
  detection?: {
    recognized: boolean;
    reason?: string;
    suggestions?: string[];
    sources?: { source: string; confidence: number }[];
  };
};
type Passage = { step: number; passed: number; episodes: number };
export type Pulse = {
  loss_tag?: string;
  signals: string[];
  tag?: string;
  step?: number;
  wall?: number;
  samples?: number;
  avg?: number | null;
  prior?: number | null;
  seconds?: number;
  priorSeconds?: number;
  sd?: number;
  priorSd?: number;
  finish?: number;
};
export type Run = {
  local?: boolean;
  activity_only?: boolean;
  primary?: { tag: string; step: number | null; value: number | null; custom?: boolean };
  direction?: 'min' | 'max' | 'observe' | null;
  trend?: [number, number | null][];
  telemetry?: Record<string, { value: number | null; step: number }>;
  has_course?: boolean;
  origin?: { step: number; time: number };
  pulse?: Pulse;
  state_detail?: string;
  ingested_at?: number | null;
  state_time?: number | null;
  last_known_status?: string;
  config_version?: number | null;
  config_checked_at?: number | null;
  note?: { text: string; tags: string[] };
  config_summary?: Record<string, unknown>;
  summary_keys?: string[];
  diff_pinned?: string[];
  id: string;
  server: string;
  name: string;
  path: string;
  source_type: string; // Includes explicitly registered parser names.
  status: string;
  last_step: number | null;
  latest_step?: number | null;
  last_event_time: number | null;
  point_count: number;
  data_version: number;
  error: string | null;
  present: number;
  latest: { tag: string; step: number; value: number | null }[];
  metadata?: RunMetadata;
  metrics_profile?: MetricsProfile;
  curriculum?: { tag_pattern: string; note?: string } | null;
  server_hidden?: boolean;
  server_removed?: boolean;
  metric_rules?: { match?: string; duplicate_suffixes?: string[] }[];
  plugin_pages?: string[];
  summary?: {
    distillation_loss?: { tag: string; value: number | null };
    rod_hurdle?: Passage;
    stepping_stones?: Passage;
    mean_reward?: { tag: string; value: number | null };
    mean_episode_length?: { tag: string; value: number | null };
  };
};
export type Attention = Pick<Run, 'id' | 'name' | 'path' | 'server' | 'status'> & {
  time: number | null;
  handoff_hint?: boolean;
  successor?: Pick<Run, 'id' | 'name' | 'path' | 'server'> & { step: number };
};
export type Overview = {
  attention?: Attention[];
  servers: Server[];
  runs: Run[];
  time: number;
  demo: boolean;
  poll_interval_sec: number;
  offline_hide_hours?: number;
  total?: number;
  completed_24h?: number;
  recent_counts?: { completed: number; stopped: number };
};
export type RunPage = { runs: Run[]; total: number; filtered: number; offset: number; limit: number };
export type Tag = {
  constant?: boolean;
  tag: string;
  duplicate_of?: string;
  curriculum_superseded?: boolean;
  canonical_key?: string;
  category?: string;
  label?: string;
  run_id?: string;
  count: number;
  last_step: number;
  nonfinite_count: number;
  curriculum?: { terrain: string; label_zh?: string; level: number | null };
};
export type Point = [number, number | null, number];
export type Stats = {
  n: number;
  first: number;
  last: number;
  latest: number | null;
  previous: number | null;
  mean: number;
  std: number;
  min: number;
  max: number;
  p05: number;
  p50: number;
  p95: number;
  slope: number | null;
  avg100: number | null;
  avg500: number | null;
  prior500: number | null;
  relative: number | null;
  peak500: number | null;
  peakStep: number | null;
  low: number;
  high: number;
  clipped: number;
};
export type Scalars = {
  stats?: Stats | null;
  smooth?: (number | null)[];
  version?: string;
  unchanged?: boolean;
  append?: boolean;
  tag: string;
  total: number;
  nonfinite_count: number;
  points: Point[];
};

export async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timer = window.setTimeout(() => controller.abort(new Error('Request timed out')), 25000);
  try {
    const response = await fetch(path, { signal: controller.signal });
    if (response.status === 401) location.assign('/login');
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function ema(points: Point[], retention: number): Point[] {
  if (retention === 0) return points;
  let previous: number | null = null;
  return points.map(([step, value, wall]) => {
    if (value === null) {
      previous = null;
      return [step, null, wall];
    }
    previous = previous === null ? value : retention * previous + (1 - retention) * value;
    return [step, previous, wall];
  });
}
