import React, { useEffect, useRef, useState } from 'react';
import { Skeleton } from '@/components/ui';

export type ChartOptions = {
  dark: boolean;
  axis: 'step' | 'time';
  smoothing: number;
  clipExtremes: boolean | null;
  maxPoints: number;
  windowSpan?: number;
  controls: React.ReactNode;
};

const Chart = React.lazy(() => import('./Chart'));

export function LazyChart(props: React.ComponentProps<typeof Chart>) {
  const root = useRef<HTMLDivElement>(null),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        const el = root.current;
        if (!el || el.querySelector('.is-expanded, .analysis-tools[open]')) return;
        if (!entry.isIntersecting && el.querySelector('canvas')) el.style.minHeight = el.offsetHeight + 'px';
        if (entry.isIntersecting) el.style.removeProperty('min-height');
        setVisible(entry.isIntersecting);
      },
      { rootMargin: '480px' },
    );
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const placeholder = <Skeleton className="chart-skeleton" />;
  return (
    <div ref={root} className="lazy-chart">
      {visible ? (
        <React.Suspense fallback={placeholder}>
          <Chart {...props} />
        </React.Suspense>
      ) : (
        placeholder
      )}
    </div>
  );
}
