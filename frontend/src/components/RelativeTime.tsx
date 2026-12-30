import { useEffect, useState } from 'react';
import { ago } from '@/lib/display';

export function useNow() {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNow(Date.now() / 1000);
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

export function RelativeTime({ value }: { value: number | null }) {
  return <>{ago(value, useNow())}</>;
}
