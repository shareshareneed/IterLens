import React, { useState } from 'react';
import { Notifications } from '@/overview/Health';
import { connectionSummary } from '@/overview/Connection';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { setLanguage, translate as tr } from '@/lib/i18n';
import { setPrivacy } from '@/lib/privacy';
import { setMode } from '@/lib/theme';
import { Icon } from '@/components/ui';

import { QuickSearch } from '@/runs/Workspace';
import { Navigation, type Layout, type NavigationProps } from './Navigation';
type FrameProps = NavigationProps & {
  layout: Layout;
  range?: React.ReactNode;
  title: string;
  dark: boolean;
  privacy: boolean;
  language: string;
  refresh: () => void;
  children: React.ReactNode;
};

export function Shell({
  route,
  layout,
  range,
  replace,
  title,
  overview,
  count,
  dark,
  privacy,
  language,
  refresh,
  children,
}: FrameProps) {
  const home = route === '/';
  const top = layout === 'clear' || layout === 'tabs';
  const nav = <Navigation route={route} overview={overview} count={count} replace={replace} />;
  const { visible, online, retrying } = connectionSummary(overview?.servers);
  const [density, setDensity] = useState(() =>
    localStorage.getItem('tm.density') === 'compact' ? 'compact' : 'standard',
  );
  return (
    <div className="app-shell" data-density={density} data-nav={layout}>
      {!top && nav}
      <div className="main-shell">
        <header className={home ? 'workspace-header overview-header' : 'workspace-header'}>
          {top ? (
            nav
          ) : home ? (
            <>
              <div className="overview-title">
                <h1>{title}</h1>
                {range || (
                  <span>
                    <Icon name="lock" />
                    {tr('远程只读')}
                  </span>
                )}
              </div>
              <QuickSearch expanded />
            </>
          ) : (
            <div className="workspace-breadcrumb">
              <span>{tr('IterLens · 迭镜')}</span>
              <span className="breadcrumb-slash">/</span>
              <strong>{title}</strong>
              {range}
              <Badge variant="outline" className="readonly-badge">
                {tr('远程只读')}
              </Badge>
            </div>
          )}
          <div className="header-actions">
            {(!home || top) && <QuickSearch />}
            <label className="switch-label privacy-toggle">
              <span className={`switch ${privacy ? 'is-on' : ''}`}>
                <input
                  type="checkbox"
                  aria-label={tr('隐私模式')}
                  checked={privacy}
                  onChange={(e) => setPrivacy(e.target.checked)}
                />
                <span />
              </span>
              <span className="privacy-label">{tr('隐私模式')}</span>
            </label>
            <a
              className="header-link"
              href="/#/guide"
              aria-current={route.startsWith('/guide') ? 'page' : undefined}
              aria-label={tr('使用说明')}
              title={tr('使用说明')}
            >
              <Icon name="book" />
              <span>{tr('说明')}</span>
            </a>
            <a
              className="header-link"
              href="#/appearance"
              aria-current={route === '/appearance' ? 'page' : undefined}
              aria-label={tr('外观设置')}
              title={tr('外观设置')}
            >
              <Icon name="settings" />
              <span>{tr('外观')}</span>
            </a>
            <select
              aria-label={tr('界面语言')}
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'zh' | 'en')}
            >
              <option value="zh">{tr('中文')}</option>
              <option value="en">English</option>
            </select>
            {!home && (
              <span className="header-health">
                <span
                  className={`status-dot ${online.length && online.length === visible.length ? 'healthy' : ''}`}
                />
                {overview
                  ? tr('{0}/{1} 台在线', { 0: online.length, 1: visible.length })
                  : tr('连接中')}
                {!!retrying && <> · {tr('{0} 台重连中', { 0: retrying })}</>}
              </span>
            )}
            {!home && (
              <Button variant="outline" size="sm" onClick={refresh} aria-label={tr('刷新数据')}>
                <Icon name="refresh" />
                <span className="refresh-label">{tr('刷新')}</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr('切换主题')}
              title={tr('切换主题')}
              onClick={() => setMode(dark ? 'light' : 'dark')}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </Button>
          </div>
        </header>
        <main>
          {top && home && (
            <div className="overview-title">
              <h1>{title}</h1>
              <span>
                <Icon name="lock" />
                {tr('远程只读')}
              </span>
            </div>
          )}
          {children}
        </main>
        <footer className="workspace-footer">
          <span>{tr('IterLens · 迭镜')}</span>
          <button
            onClick={() => {
              const next = density === 'compact' ? 'standard' : 'compact';
              setDensity(next);
              localStorage.setItem('tm.density', next);
            }}
          >
            {tr(density === 'compact' ? '标准显示' : '紧凑显示')}
          </button>
          {overview && <Notifications data={overview} />}
          <span>{tr('本地采集 · 远程只读')}</span>
        </footer>
      </div>
    </div>
  );
}
