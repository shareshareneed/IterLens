import { useState } from 'react';
import { translate as tr } from '@/lib/i18n';
import { usePrivacy } from '@/lib/privacy';
import type { ChartOptions } from '@/charts/LazyChart';

export function viewParams(hash = location.hash) {
  const q = hash.split('?view=')[1];
  return new URLSearchParams(q?.startsWith('1&') && q.length < 24000 ? q.slice(2) : '');
}
export function viewNumber(name: string, fallback: number, low = 0, high = 100) {
  const raw = viewParams().get(name);
  return raw && Number.isFinite(+raw) && +raw >= low && +raw <= high ? +raw : fallback;
}
type Fields = Record<string, string | string[] | number | boolean | undefined | null>;
export function AnalysisLink({
  fields,
  options,
}: {
  fields: Fields;
  options?: Omit<ChartOptions, 'controls'>;
}) {
  const privateMode = usePrivacy();
  const [notice, tell] = useState('');
  const [url, show] = useState('');
  if (privateMode) return null;
  async function copy() {
    const q = new URLSearchParams({ view: '1' });
    for (const [k, v] of Object.entries({
      ...fields,
      ...(options && {
        axis: options.axis,
        ema: options.smoothing,
        clip: options.clipExtremes,
        points: options.maxPoints,
        recent: !!options.windowSpan,
      }),
    })) {
      if (v == null) continue;
      for (const item of Array.isArray(v) ? v : [v]) q.append(k, String(item));
    }
    if (options)
      document.querySelectorAll<HTMLElement>('[data-zoom-range]').forEach((el) => {
        const tag = el.closest<HTMLElement>('[data-tag]')?.dataset.tag;
        if (tag && el.dataset.zoomRange) q.set('zoom.' + tag, el.dataset.zoomRange);
      });
    const link = location.origin + location.pathname + location.hash.split('?')[0] + '?' + q;
    if (link.length > 23000) {
      tell('链接过长，请减少所选指标');
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      tell('链接已复制');
      show('');
    } catch {
      show(link);
      tell('请复制下方链接');
    }
    setTimeout(() => tell(''), 3200);
  }
  return (
    <span className="view-link">
      <button type="button" onClick={copy}>
        {tr('复制分析链接')}
      </button>
      {notice && <span role="status">{tr(notice)}</span>}
      {url && (
        <input aria-label={tr('分析链接')} value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
      )}
    </span>
  );
}
