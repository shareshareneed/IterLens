import { useCallback, useEffect, useRef, useState } from 'react';
import type { Frame } from '@/lib/useRead';
import { get, type Overview } from '@/lib/api';
import { translate as tr } from '@/lib/i18n';
import { registerIdentities } from '@/lib/privacy';
export function useDashboard(recentDays: number | null, auto: boolean) {
  const [snapshot, setSnapshot] = useState<{ days: number | null; data: Overview; frame: Frame }>();
  const [failure, setFailure] = useState('');
  const pending = useRef<AbortController>();
  const lastRefresh = useRef(0);
  const refresh = useCallback(
    async (manual = false) => {
      pending.current?.abort();
      const request = (pending.current = new AbortController());
      lastRefresh.current = Date.now();
      try {
        const data = await get<Overview>(
          '/api/dashboard' + (recentDays === null ? '' : '?days=' + recentDays),
          request.signal,
        );
        if (request.signal.aborted) return;
        registerIdentities(data);
        setSnapshot((previous) => ({
          days: recentDays,
          data,
          frame: {
            tick: (previous?.frame.tick ?? 0) + 1,
            manual: (previous?.frame.manual ?? 0) + Number(manual),
          },
        }));
        setFailure('');
      } catch (error) {
        if (!request.signal.aborted) setFailure(tr('本地后端暂不可用：{0}', { 0: error }));
      } finally {
        if (pending.current === request) pending.current = undefined;
      }
    },
    [recentDays],
  );
  useEffect(() => {
    refresh();
    const note = () => refresh();
    window.addEventListener('tm-run-note', note);
    return () => {
      pending.current?.abort();
      window.removeEventListener('tm-run-note', note);
    };
  }, [refresh]);
  useEffect(() => {
    if (!auto) return;
    let dirty = false;
    const tick = () => {
      if (document.hidden || pending.current) return;
      if (dirty || Date.now() - lastRefresh.current >= 15000) {
        dirty = false;
        void refresh();
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    const stream = typeof EventSource === 'undefined' ? null : new EventSource('/api/stream');
    stream?.addEventListener('update', () => {
      dirty = true;
    });
    const resume = () => {
      if (document.hidden) return;
      dirty = true;
      tick();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      stream?.close();
    };
  }, [auto, refresh]);
  const reload = useCallback(() => refresh(true), [refresh]);
  useEffect(() => {
    window.addEventListener('tm-refresh', reload);
    return () => window.removeEventListener('tm-refresh', reload);
  }, [reload]);
  return {
    overview: snapshot?.data,
    frame: snapshot?.frame,
    ready: snapshot?.days === recentDays,
    refresh: reload,
    failure,
  };
}
