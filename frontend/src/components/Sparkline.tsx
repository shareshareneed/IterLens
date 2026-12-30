import { useId } from 'react';
import type { Run } from '@/lib/api';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { runColor } from '@/lib/display';
export default function Sparkline({ run, wide = false }: { run: Run; wide?: boolean }) {
  const gradient = useId();
  const points = run.trend || [];
  const values = points.map((p) => p[1]);
  const width = points.length ? points[points.length - 1][0] - points[0][0] : 0;
  const finite = values.filter((v): v is number => v !== null);
  const min = finite.length ? Math.min(...finite) : 0;
  const span = finite.length ? Math.max(...finite) - min || 1 : 1;
  const y = (value: number) => 24 - ((value - min) / span) * 20;
  const last = values[values.length - 1];
  let pen = false;
  const path = values
    .map((value, i) => {
      if (value === null) {
        pen = false;
        return '';
      }
      const command = pen ? 'L' : 'M';
      pen = true;
      return `${command}${(((points[i][0] - points[0][0]) / Math.max(1, width)) * 92 + 2).toFixed(1)} ${y(value).toFixed(1)}`;
    })
    .join(' ');

  const label = privateText(run.primary?.tag || '') + ' · ' + tr('主指标趋势');
  return (
    <div className="sparkline" title={label}>
      {finite.length > 1 ? (
        <svg viewBox="0 0 96 28" preserveAspectRatio="none" role="img" aria-label={label}>
          {wide && !values.includes(null) && (
            <>
              <defs>
                <linearGradient id={gradient} x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".24" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={path + ' L94 28 H2 Z'} fill={`url(#${gradient})`} />
            </>
          )}
          <path
            d={path}
            fill="none"
            stroke={wide ? 'currentColor' : runColor(run.id)}
            strokeWidth={wide ? 1.65 : 1.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <span className="muted tiny">{points.length ? tr('样本不足') : '—'}</span>
      )}
      {wide && width >= 1 && finite.length > 1 && last != null && (
        <i aria-hidden="true" style={{ top: (y(last) / 28) * 100 + '%' }} />
      )}
    </div>
  );
}
