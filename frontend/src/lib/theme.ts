import { useSyncExternalStore } from 'react';
import {
  accentInk,
  highlightFill,
  offlineMark,
  presetNames,
  presetTheme,
  parseTheme,
  type Theme,
  type Preset,
  type Mode,
} from './theme-model';
export * from './theme-model';
const KEY = 'tm.theme.v1';
let saved = !!localStorage.getItem('theme');
let current: Theme = (() => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      saved = true;
      return parseTheme(JSON.parse(raw));
    }
  } catch {}
  return presetTheme('aurora', localStorage.getItem('theme') === 'light' ? 'light' : 'dark');
})();
const listeners = new Set<() => void>();
export function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = current.mode;
  root.dataset.preset = current.preset;
  root.style.colorScheme = current.mode;
  for (const [key, color] of Object.entries(current.colors)) root.style.setProperty(`--${key}`, color);
  root.style.setProperty('--accent-ink', accentInk(current));
  root.style.setProperty('--offline-mark', offlineMark(current));
  const hex = current.colors.accent;
  const fill = highlightFill(current);
  root.style.setProperty('--highlight', fill);
  root.style.setProperty('--on-highlight', fill === hex ? 'var(--on-accent)' : 'var(--text-primary)');
  root.style.setProperty(
    '--accent-rgb',
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' '),
  );
  window.dispatchEvent(new Event('tm-theme-change'));
}
export function setTheme(value: Theme) {
  current = parseTheme(value);
  saved = true;
  localStorage.setItem(KEY, JSON.stringify(current));
  localStorage.setItem(`tm.theme.variant.${current.preset}.${current.mode}`, JSON.stringify(current));
  localStorage.setItem('theme', current.mode);
  applyTheme();
  listeners.forEach((f) => f());
}
export function configureDefault(value: { preset?: Preset; mode?: Mode } | undefined) {
  if (saved || !value) return;
  current = presetTheme(
    value.preset && presetNames.includes(value.preset) ? value.preset : 'aurora',
    value.mode === 'light' ? 'light' : 'dark',
  );
  applyTheme();
  listeners.forEach((f) => f());
}
export const getTheme = () => current;
export function useTheme() {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, getTheme);
}
export function setToken(key: string, color: string) {
  setTheme({ ...current, colors: { ...current.colors, [key]: color } });
}
export function themeVariant(preset: Preset, mode: Mode): Theme {
  if (current.preset === preset && current.mode === mode) return current;
  try {
    const stored = localStorage.getItem(`tm.theme.variant.${preset}.${mode}`);
    if (stored) {
      const next = parseTheme(JSON.parse(stored));
      if (next.preset === preset && next.mode === mode) return { ...next, runColors: current.runColors };
    }
  } catch {}
  return { ...presetTheme(preset, mode), runColors: current.runColors };
}
export function setMode(mode: Mode) {
  setTheme(themeVariant(current.preset, mode));
}
export function runIndex(id: string) {
  let hash = 2166136261;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return (hash >>> 0) % 8;
}
export function runPaint(id: string) {
  return current.runColors[id] || current.colors[`chart-${runIndex(id) + 1}`];
}
export function setRunPaint(id: string, color: string | null) {
  const runColors = { ...current.runColors };
  if (color) runColors[id] = color;
  else delete runColors[id];
  setTheme({ ...current, runColors });
}
applyTheme();
