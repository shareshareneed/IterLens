import { useId } from 'react';
import type { GPU } from '@/lib/api';
import { number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { identityCode } from '@/lib/privacy-model';

export function GpuChip({ gpu, server }: { gpu: GPU; server: string }) {
  const id = useId();
  const load = gpu.utilization;
  const value = load == null ? '—' : number(load) + '%';
  const name = privateText(server) + ' / GPU ' + gpu.index;
  function showServer() {
    const target = document.getElementById('server-' + identityCode(server));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  // Keep the same zero plane for every device. Missing samples have no illuminated layers.
  const height = Math.round(Math.min(100, Math.max(0, load ?? 0)) * 0.28);
  return (
    <button
      className="gpu-chip"
      onClick={showServer}
      aria-label={tr('查看服务器 {0}', { 0: name }) + ' · ' + tr('利用率') + ' ' + value}
    >
      <svg viewBox="0 0 152 116" aria-hidden="true">
        <defs>
          <linearGradient id={id + 'lid'} x2="1" y2=".7">
            <stop stopColor="var(--chip-edge)" />
            <stop offset=".56" stopColor="var(--chip-top)" />
            <stop offset="1" stopColor="var(--chip-base)" />
          </linearGradient>
          <linearGradient id={id + 'core'}>
            <stop stopColor="currentColor" stopOpacity=".68" />
            <stop offset=".5" stopColor="currentColor" />
            <stop offset=".52" stopColor="currentColor" stopOpacity=".66" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".3" />
          </linearGradient>
          <path id={id + 'rim'} d="M11 74 72 44Q76 42 80 44L141 74Q147 77 141 80L80 110Q76 112 72 110L11 80Q5 77 11 74Z" />
          <path id={id + 'edge'} d="M10 79.5 72 110Q76 112 80 110L142 79.5" fill="none" />
        </defs>
        <use href={'#' + id + 'rim'} y="3" fill="var(--chip-base)" stroke="var(--chip-edge)" />
        <use href={'#' + id + 'rim'} fill="var(--chip-base)" />
        {height > 0 && (
          <>
            <rect x="9" y={77 - height} width="134" height={height} fill="var(--chip-base)" />
            <path d={`M9 77 76 111 143 77v-${height}L76 ${111 - height} 9 ${77 - height}Z`} fill={'url(#' + id + 'core)'} />
            {Array.from({ length: Math.ceil(height / 5) }, (_, n) => (
              <use key={n} href={'#' + id + 'edge'} y={-5 * n} stroke="var(--chip-base)" strokeWidth="1.3" />
            ))}
          </>
        )}
        <g transform={`translate(0 ${-height})`}>
          <use href={'#' + id + 'rim'} y="-2" stroke="var(--chip-edge)" fill="var(--chip-base)" />
          <use href={'#' + id + 'rim'} y="-6" stroke="var(--chip-edge)" fill={'url(#' + id + 'lid)'} />
          <g transform="matrix(.82 .405 -.82 .405 76 36)">
            <rect x="11" y="11" width="64" height="64" rx="6" fill="var(--chip-base)" stroke="var(--chip-edge)" />
            <rect x="16" y="16" width="54" height="54" rx="4" fill={'url(#' + id + 'lid)'} />
            <path d="M10 7H76M10 79H76M7 10V76M79 10V76" stroke="var(--chip-base)" strokeDasharray="1.8 2" strokeWidth="4" />
            <path d="M20 22H40M20 26H31M46 62H66M54 58H66" stroke="var(--chip-base)" strokeWidth="2" />
            <text x="43" y="49" fill="var(--chip-ink)" fontSize="15" fontWeight="700" textAnchor="middle">GPU {gpu.index}</text>
          </g>
        </g>
      </svg>
      <span>{name}</span>
      <b>{value}</b>
    </button>
  );
}
