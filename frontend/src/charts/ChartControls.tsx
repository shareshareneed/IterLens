import { useEffect, useState } from 'react';
import { viewNumber, viewParams } from '@/components/AnalysisLink';
import { Button } from '@/components/ui/button';
import { date } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { readPreference } from '@/lib/metrics';
import { AutoRefresh, Icon } from '@/components/ui';

import type { ChartOptions } from './LazyChart';
import { RelativeTime } from '@/components/RelativeTime';

type Controls = {
  rangeInHeader: boolean;
  rawRoute: string;
  preferenceKey: string;
  dark: boolean;
  last: number | null;
  auto: boolean;
  setAuto: (value: boolean) => void;
  refresh: () => void;
};

export function useChartOptions({
  rangeInHeader,
  rawRoute,
  preferenceKey,
  dark,
  last,
  auto,
  setAuto,
  refresh,
}: Controls): ChartOptions & { range: JSX.Element } {
  const shared = viewParams(rawRoute);
  const [axis, setAxis] = useState<'step' | 'time'>('step');
  const [smoothing, setSmoothing] = useState(0.6);
  const [clipExtremes, setClipExtremes] = useState<boolean | null>(null);
  const [maxPoints, setMaxPoints] = useState(10000);
  const [recentWindow, setRecentWindow] = useState(false);
  const windowSpan = recentWindow ? (axis === 'step' ? 1000 : 900) : undefined;
  useEffect(() => {
    const clip = shared.get('clip');
    setSmoothing(viewNumber('ema', readPreference('tm.ema.' + preferenceKey, 0.6), 0, 0.98));
    setClipExtremes(
      shared.has('axis')
        ? clip == null
          ? null
          : clip === 'true'
        : readPreference('tm.clip.' + preferenceKey, null),
    );
    if (shared.has('axis')) {
      setAxis(shared.get('axis') === 'time' ? 'time' : 'step');
      setRecentWindow(shared.get('recent') === 'true');
      const points = Number(shared.get('points'));
      setMaxPoints([2000, 10000, 100000].includes(points) ? points : 10000);
    }
  }, [preferenceKey, rawRoute]);
  function changeEMA(value: number) {
    setSmoothing(value);
    localStorage.setItem('tm.ema.' + preferenceKey, String(value));
  }
  function changeClipping(value: boolean | null) {
    setClipExtremes(value);
    localStorage.setItem('tm.clip.' + preferenceKey, String(value));
  }
  const range = (
    <label>
      {tr('查看范围')}
      <select
        value={recentWindow ? 'recent' : 'all'}
        onChange={(e) => setRecentWindow(e.target.value === 'recent')}
      >
        <option value="all">{tr('全程')}</option>
        <option value="recent">{axis === 'step' ? tr('最近 1,000 Step') : tr('最近 15 分钟')}</option>
      </select>
    </label>
  );
  const controls = (
    <div className="chart-toolbar">
      <div className="toolbar-fields">
        <label>
          {tr('横轴')}
          <select
            aria-label={tr('横轴')}
            value={axis}
            onChange={(e) => setAxis(e.target.value as 'step' | 'time')}
          >
            <option value="step">Step</option>
            <option value="time">{tr('绝对时间')}</option>
          </select>
        </label>
        {!rangeInHeader && range}
        <label className="ema-control">
          EMA
          <input
            aria-label={tr('EMA 平滑')}
            type="range"
            min="0"
            max="0.98"
            step="0.02"
            value={smoothing}
            onChange={(e) => changeEMA(Number(e.target.value))}
          />
          <output className="mono">{smoothing.toFixed(2)}</output>
        </label>
        <label className="check">
          {tr('纵轴量程')}
          <select
            aria-label={tr('纵轴量程')}
            value={String(clipExtremes)}
            onChange={(e) => changeClipping(e.target.value === 'null' ? null : e.target.value === 'true')}
          >
            <option value="null">{tr('自动')}</option>
            <option value="false">{tr('完整量程')}</option>
            <option value="true">{tr('忽略极端值')}</option>
          </select>
        </label>
        <label>
          {tr('点数')}
          <select
            aria-label={tr('点数上限')}
            value={maxPoints}
            onChange={(e) => setMaxPoints(Number(e.target.value))}
          >
            <option value={2000}>2,000</option>
            <option value={10000}>10,000</option>
            <option value={100000}>100,000</option>
          </select>
        </label>
      </div>
      <div className="toolbar-live">
        <span className="updated-label" title={date(last)}>
          <Icon name="clock" />
          {tr('上次更新')}
          <RelativeTime value={last} />
        </span>
        <AutoRefresh auto={auto} setAuto={setAuto} />
        <Button variant="ghost" size="icon" aria-label={tr('刷新曲线')} onClick={refresh}>
          <Icon name="refresh" />
        </Button>
      </div>
    </div>
  );

  return { dark, axis, smoothing, clipExtremes, maxPoints, windowSpan, controls, range };
}
