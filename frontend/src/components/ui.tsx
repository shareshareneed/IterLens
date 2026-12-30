import { translate as tr } from '@/lib/i18n';
import type { CSSProperties, ReactNode, SVGProps } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { states } from '@/lib/display';

const paths = {
  plus: <path d="M5 12h14M12 5v14" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />,
  library: <path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5" />,
  settings: (
    <>
      <path d="M4 7h16M4 17h16" />
      <circle cx="9" cy="7" r="3" />
      <circle cx="15" cy="17" r="3" />
    </>
  ),
  book: (
    <>
      <path d="M12 5v15M3 4h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z" />
    </>
  ),
  overview: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  chart: (
    <>
      <path d="M4 3v17h17" />
      <path d="m7 14 4-5 4 3 5-7" />
    </>
  ),
  compare: (
    <>
      <path d="M4 6h16M4 18h16M8 3v6M16 15v6M4 12h16" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  server: (
    <>
      <rect x="3" y="3" width="18" height="7" rx="2" />
      <rect x="3" y="14" width="18" height="7" rx="2" />
      <path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6" />
    </>
  ),
  gpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4" />
      <rect x="10" y="10" width="4" height="4" rx=".5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M6.2 6.5A8 8 0 0 1 20 12M4 12a8 8 0 0 0 13.8 5.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
    </>
  ),
  chevron: <path d="m9 5 7 7-7 7" />,
  arrow: (
    <>
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  warning: (
    <>
      <path d="m12 3 10 18H2L12 3Z" />
      <path d="M12 9v5m0 3h.01" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3 3 18 18M10.5 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-4 4.6M6 6.3A18 18 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 4.1-.7" />
    </>
  ),
  panel: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M5.5 8h1m-1 4h1m-1 4h1" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  dot: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  expand: (
    <>
      <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
    </>
  ),
  close: <path d="m6 6 12 12M6 18 18 6" />,
  offline: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m6 18 12-12" />
    </>
  ),
  pause: <path d="M8 5v14M16 5v14" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />,
  terrain: (
    <>
      <path d="M3 20h18M4 17l5-9 4 6 3-4 5 7" />
      <path d="M4 5h5M4 8h2" />
    </>
  ),
};
export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

const stateIcons: Partial<Record<string, keyof typeof paths>> = {
  stalled: 'warning',
  blocked: 'warning',
  no_events: 'warning',
  state_error: 'warning',
  queued: 'clock',
  paused: 'pause',
  completed: 'check',
  finished: 'stop',
  failed: 'close',
  offline: 'offline',
};

export function StatusChip({ state, label }: { state: string; label?: string }) {
  const icon = stateIcons[state];
  return (
    <Badge variant="outline" className={`status-chip status-${state}`}>
      {icon ? (
        <Icon name={icon} width="14" height="14" strokeWidth="2.3" />
      ) : (
        <span className="status-dot" />
      )}
      {tr(label || states[state] || state)}
    </Badge>
  );
}

export function AutoRefresh({ auto, setAuto }: { auto: boolean; setAuto: (v: boolean) => void }) {
  return (
    <label className="switch-label">
      <span className={`switch ${auto ? 'is-on' : ''}`}>
        <input
          type="checkbox"
          aria-label={tr('自动刷新')}
          checked={auto}
          onChange={(e) => setAuto(e.target.checked)}
        />
        <span />
      </span>
      {tr('自动刷新')}
    </label>
  );
}

export function EmptyState({
  title,
  children,
  icon = 'chart',
}: {
  title: string;
  children: ReactNode;
  icon?: keyof typeof paths;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden="true" className={`skeleton ${className}`} style={style} />;
}

export function SearchField({ children }: { children: ReactNode }) {
  return (
    <div className="search-field">
      <Icon name="search" />
      {children}
    </div>
  );
}

export function ErrorNotice({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return (
    <div className="error-notice" role="alert">
      <Icon name="warning" />
      <div>
        <strong>{tr('数据暂时无法读取')}</strong>
        <p>{children}</p>
      </div>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          {tr('重试')}
        </Button>
      )}
    </div>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  );
}
