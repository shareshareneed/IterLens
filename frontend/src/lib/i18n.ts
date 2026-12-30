import { useSyncExternalStore } from 'react';
import translations from './en.json';
import { privateText } from './privacy';
export type Language = 'zh' | 'en';
let saved = !!localStorage.getItem('tm.language');
let language: Language = localStorage.getItem('tm.language') === 'en' ? 'en' : 'zh';
const listeners = new Set<() => void>();
export const getLanguage = () => language;
export function translate(key: string, values: Record<string, unknown> = {}) {
  const value = language === 'en' ? (translations as Record<string, string>)[key] || key : key;
  return privateText(value.replace(/\{(\d+)\}/g, (match, id) => (id in values ? String(values[id]) : match)));
}
export const t = translate;
function apply() {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.title = translate('IterLens · 迭镜');
  window.dispatchEvent(new Event('tm-language-change'));
  listeners.forEach((f) => f());
}
export function setLanguage(value: Language) {
  language = value === 'en' ? 'en' : 'zh';
  saved = true;
  localStorage.setItem('tm.language', language);
  apply();
}
export function configureLanguage(value: Language | undefined) {
  if (saved || !value) return;
  language = value === 'en' ? 'en' : 'zh';
  apply();
}
export function useLanguage() {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, getLanguage);
}
apply();
