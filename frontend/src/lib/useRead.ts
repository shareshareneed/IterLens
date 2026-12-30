import { createContext, useContext, useEffect, useRef, useState } from 'react';

export type Frame = { tick: number; manual: number };
export const RefreshContext = createContext<Frame>({ tick: 0, manual: 0 });

type Result<T> = { data: T; error?: string };
type Response<T> = Partial<Result<T>> & { key: string; version: unknown; frame: Frame };

// A new query cancels the old one. While a read is in flight, newer versions coalesce
// into one follow-up so a slow endpoint can still finish during continuous training.
export function useRead<T>(
  key: string,
  version: unknown,
  read: (signal: AbortSignal, previous?: T) => Promise<Result<T>>,
) {
  const frame = useContext(RefreshContext);
  const pending = useRef<AbortController>();
  const [response, setResponse] = useState<Response<T>>();
  const current = key && response?.key === key ? response : undefined;

  useEffect(() => {
    setResponse((old) => (old?.key === key ? old : undefined));
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [key]);

  useEffect(() => {
    if (!key || pending.current) return;
    if (
      current &&
      current.version === version &&
      current.frame.manual === frame.manual &&
      (!current.error || current.frame.tick === frame.tick)
    )
      return;
    const request = new AbortController();
    pending.current = request;
    const finish = (result: Partial<Result<T>>) => {
      if (request.signal.aborted) return;
      pending.current = undefined;
      setResponse({ ...result, key, version, frame });
    };
    read(request.signal, current?.data).then(finish, (error) =>
      finish({ data: current?.data, error: String(error) }),
    );
  }, [key, version, frame, response]);

  return { data: current?.data, error: current?.error, loading: !!key && !current };
}
