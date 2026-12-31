import { lazy, Suspense, useEffect, useState } from 'react';
import { useChartOptions } from '@/charts/ChartControls';
import { DashboardSkeleton } from '@/overview/Dashboard';
import { ConnectionNotice } from '@/overview/Connection';
import { OverviewPage } from '@/overview/OverviewPage';
import { useNavigation } from './Navigation';
import { RecentRange } from '@/overview/RecentRuns';
import { Shell } from './Shell';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { useRunData, useSelection } from './monitor';
import { useDashboard } from './useDashboard';
import { RefreshContext } from '@/lib/useRead';
import { usePreferences } from './preferences';
import { privateText, usePrivacy } from '@/lib/privacy';
import { pageTitle, useRoute } from './route';
import { useTheme } from '@/lib/theme';
import { EmptyState, ErrorNotice, PageHeading, Skeleton } from '@/components/ui';

const Resources = lazy(() => import('@/overview/Resources'));
const RunConfiguration = lazy(() => import('@/runs/ConfigView'));
const RunList = lazy(() => import('@/runs/RunList'));
const Compare = lazy(() => import('@/runs/Compare'));
const LabView = lazy(() => import('@/analysis/LabView'));
const RunDetail = lazy(() => import('@/runs/RunDetail'));
const Curriculum = lazy(() => import('@/runs/Curriculum'));
const Appearance = lazy(() => import('./Appearance'));
const ModelLibrary = lazy(() => import('@/analysis/ModelLibrary'));
const Guide = lazy(() => import('./Guide'));

export default function App() {
  const { rawRoute, route } = useRoute();
  const preferencesReady = usePreferences();
  const dark = useTheme().mode === 'dark';
  const privacy = usePrivacy();
  const language = useLanguage();
  const [auto, setAuto] = useState(true);
  useEffect(() => setAuto(true), [rawRoute]);
  const [recentDays, setRecentDays] = useState<number | null>(() => {
    const saved = localStorage.getItem('tm.recent-days');
    if (saved === 'null') return null;
    return [1, 7, 30].includes(Number(saved)) ? Number(saved) : 7;
  });
  const { overview, ready, refresh, failure, frame } = useDashboard(recentDays, auto);
  const [routePath, search] = route.split('?');
  const days = new URLSearchParams(search).get('days');

  const { layout, choice, changeLayout } = useNavigation();
  const { selection, toggle, replace } = useSelection(rawRoute, route);
  const {
    detailRuns,
    selected,
    current,
    error,
    setError,
    waiting,
    frame: detailFrame,
  } = useRunData(route, selection, overview, frame);
  const lastCollected =
    Math.max(0, ...(overview?.servers.filter((s) => !s.hidden).map((s) => s.last_success || 0) || [])) ||
    null;
  const rangeInHeader = layout === 'title';
  const { range, ...chartOptions } = useChartOptions({
    rangeInHeader,
    rawRoute,
    preferenceKey: current?.id || (route === '/compare' ? 'compare' : 'overview'),
    dark,
    last: current?.last_event_time || lastCollected,
    auto,
    setAuto,
    refresh,
  });

  if (!preferencesReady)
    return (
      <div className="app-shell">
        <DashboardSkeleton />
      </div>
    );

  return (
    <Shell
      replace={replace}
      layout={layout}
      range={
        rangeInHeader &&
        (route === '/' ? (
          <RecentRange days={recentDays} setDays={setRecentDays} compact />
        ) : route === '/compare' || (current && !/\/(lab|config)$/.test(route)) ? (
          range
        ) : null)
      }
      route={route}
      title={pageTitle(route, current)}
      overview={overview}
      count={selection.length}
      privacy={privacy}
      language={language}
      dark={dark}
      refresh={refresh}
    >
      <RefreshContext.Provider value={detailFrame ?? { tick: 0, manual: 0 }}>
        {overview?.demo && (
          <div className="demo-banner">
            <span className="status-dot" />
            <strong>IterLens</strong> {tr('演示工作区')}
            <span>{tr('本地 mock 数据，不代表真实训练结果')}</span>
            <a href="#/models">{tr('体验模型选优')} →</a>
            <a href="#/guide/01-quick-start">{tr('接入自己的日志')} →</a>
          </div>
        )}
        {(failure || error) && <ErrorNotice retry={refresh}>{privateText(failure || error)}</ErrorNotice>}
        {overview?.servers
          .filter((s) => s.name === current?.server || selected.some((r) => r.server === s.name))
          .map((s) => <ConnectionNotice key={s.name} server={s} />)}
        {!overview && !failure && !error && !route.startsWith('/guide') && route !== '/appearance' && (
          <DashboardSkeleton />
        )}
        {route.startsWith('/guide') && (
          <Suspense fallback={<Skeleton className="chart-skeleton" />}>
            <Guide route={route} />
          </Suspense>
        )}
        {route === '/appearance' && (
          <Suspense fallback={<Skeleton className="chart-skeleton" />}>
            <Appearance layout={choice} changeLayout={changeLayout} runs={detailRuns} />
          </Suspense>
        )}
        {overview && route === '/' && (
          <OverviewPage
            rangeInHeader={rangeInHeader}
            overview={overview}
            ready={ready}
            failure={failure}
            selection={selection}
            toggle={toggle}
            recentDays={recentDays}
            setRecentDays={setRecentDays}
            refresh={refresh}
            setError={setError}
          />
        )}
        <Suspense fallback={<DashboardSkeleton />}>
          {overview && route === '/models' && <ModelLibrary overview={overview} />}
          {overview && route === '/resources' && <Resources data={overview} />}
          {overview && route.startsWith('/runs') && (
            <>
              <PageHeading
                title={tr('全部 Run')}
                description={tr('筛选实验，进入单次训练，或选择多个 Run 比较同一指标。')}
              />
              <RunList
                key={rawRoute}
                overview={overview}
                selection={selection}
                toggle={toggle}
                initialSince={days && ['1', '7', '30'].includes(days) ? days : 'all'}
                initialScope={
                  routePath === '/runs/completed'
                    ? 'completed'
                    : routePath === '/runs/stopped'
                      ? 'stopped'
                      : 'all'
                }
              />
            </>
          )}
          {overview &&
            route.startsWith('/run/') &&
            (current ? (
              route.endsWith('/lab') ? (
                <LabView key={rawRoute} run={current} />
              ) : route.endsWith('/config') ? (
                <RunConfiguration key={current.id} run={current} />
              ) : route.endsWith('/curriculum') ? (
                <Curriculum key={rawRoute} run={current} {...chartOptions} />
              ) : (
                <RunDetail
                  relatedRuns={detailRuns.filter(
                    (r) => r.server === current.server && r.path === current.path && r.id !== current.id,
                  )}
                  key={rawRoute}
                  run={current}
                  {...chartOptions}
                />
              )
            ) : waiting ? (
              <DashboardSkeleton />
            ) : (
              <EmptyState title={tr('未找到这个 Run')}>
                {tr('请从')}
                <a href="#/runs">{tr('Run 列表')}</a>
                {tr('重新选择，或检查当前服务器配置。')}
              </EmptyState>
            ))}
          {overview && route === '/compare' && (
            <Compare
              key={rawRoute}
              selection={selection}
              runs={selected}
              toggle={toggle}
              {...chartOptions}
            />
          )}
        </Suspense>
      </RefreshContext.Provider>
    </Shell>
  );
}
