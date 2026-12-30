import { useSyncExternalStore } from 'react';
import { makeRedactor, redactDeep } from './privacy-model';
import type { Overview, Run } from './api';
const KEY = 'tm.privacy';
let saved = localStorage.getItem(KEY) !== null,
  enabled = localStorage.getItem(KEY) === 'true';
let redact = makeRedactor([]),
  revision = 0;
const hosts = new Set<string>(),
  users = new Set<string>(),
  paths = new Set<string>();
function rebuild() {
  redact = makeRedactor([...hosts], [...paths], [...users]);
  announce();
}
export function registerConfigIdentities(values: Record<string, unknown>) {
  let changed = false;
  for (const [key, v] of Object.entries(values)) {
    if (typeof v !== 'string' || !v || v === '***' || v.length > 256 || v.includes('\n') || v.startsWith('/'))
      continue;
    const field = key.split(/[./]/).pop() || '';
    const target = /(?:^|_)(?:user|username|owner)$/i.test(field)
      ? users
      : /(?:^|_)(?:host|hostname|server|address|ip)$/i.test(field)
        ? hosts
        : null;
    if (target && !target.has(v)) {
      target.add(v);
      changed = true;
    }
  }
  if (changed) rebuild();
}
const listeners = new Set<() => void>();
function announce() {
  revision++;
  window.dispatchEvent(new Event('tm-privacy-change'));
  listeners.forEach((f) => f());
}
export const privacyEnabled = () => enabled;
export function setPrivacy(value: boolean) {
  enabled = value;
  saved = true;
  localStorage.setItem(KEY, String(value));
  announce();
}
export function configurePrivacy(value: boolean | undefined) {
  if (!saved && typeof value === 'boolean' && enabled !== value) {
    enabled = value;
    announce();
  }
}
export function registerIdentities(data: {
  runs: Pick<Run, 'path' | 'server' | 'id' | 'config_summary'>[];
  servers: Overview['servers'];
}) {
  registerConfigIdentities(
    Object.fromEntries(
      data.runs.flatMap((run) =>
        Object.entries(run.config_summary || {}).map(([key, v]) => [`${run.id}.${key}`, v]),
      ),
    ),
  );
  // Partial pages must never erase identities already masked elsewhere.
  const before = hosts.size + paths.size + users.size;
  for (const server of data.servers) {
    const [host, user] = server.ssh_host.split('@').reverse();
    hosts.add(server.name).add(server.ssh_host).add(host);
    if (user) users.add(user);
  }
  for (const run of data.runs) {
    hosts.add(run.server);
    paths.add(run.path);
  }
  if (before !== hosts.size + paths.size + users.size) rebuild();
}
export function privateText(value: unknown) {
  const text = String(value ?? '');
  return enabled ? redact(text) : text;
}
export function privateJSON(value: unknown, field = '') {
  return JSON.stringify(enabled ? redactDeep(value, redact, field) : value, null, 2);
}
export function usePrivacyRevision() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => revision,
  );
}
export function usePrivacy() {
  usePrivacyRevision();
  return enabled;
}

export const privateValue = (v: unknown, key = '') => privateJSON(v, key) ?? '—';
