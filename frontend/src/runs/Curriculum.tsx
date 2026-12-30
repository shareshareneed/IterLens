import { useRef, useState } from 'react';
import { viewNumber, viewParams } from '@/components/AnalysisLink';
import { type Run, type Tag } from '@/lib/api';
import type { Curve } from '@/charts/Chart';
import { CourseProgress, LevelMap, orderTerrains, TerrainBrief, type CourseData } from './Course';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { useData } from '@/lib/data';
import { curriculumMeanTag } from '@/lib/metrics';
import { privateText } from '@/lib/privacy';
import { levelColor, useTheme } from '@/lib/theme';
import { EmptyState, ErrorNotice, Icon } from '@/components/ui';

import { LazyChart, type ChartOptions } from '@/charts/LazyChart';

import { EvidenceLine } from './EvidenceLine';
import { RunHeader } from './RunHeader';
import { useTags } from './useTags';
export default function Curriculum({ run, controls, ...options }: { run: Run } & ChartOptions) {
  const theme = useTheme();
  const [compared, compare] = useState<string[]>(() => [...new Set(viewParams().getAll('vs'))]);
  const { data, error: courseError } = useData<CourseData>(
    '/api/runs/' + run.id + '/levels?analysis=true',
    run.data_version,
  );
  const language = useLanguage();
  const { tags, error } = useTags(run);
  const [percent, setPercent] = useState(() => viewParams().get('stack') !== 'false');
  const [terrainOnly, setTerrain] = useState(
    () => viewParams().get('terrain') || sessionStorage.getItem('tm.terrain.' + run.id) || '',
  );
  const selector = useRef<HTMLSelectElement>(null);
  const detail = useRef<HTMLDetailsElement>(null);

  const [order, sort] = useState(() => Math.floor(viewNumber('order', 0, 0, 5)));
  const original = new Map<string, Tag[]>();
  tags
    .filter((t) => t.curriculum)
    .forEach((tag) => {
      const name = tag.curriculum!.terrain;
      original.set(name, [...(original.get(name) || []), tag]);
    });
  const groups = orderTerrains(original, data?.levels, order);
  const names = [...groups.keys()];
  const means = new Map(names.map((name) => [name, curriculumMeanTag(tags, name)]));
  const available = new Set(names.filter((name) => means.get(name)));
  const checked = compared.filter((name) => available.has(name));
  const overlay: Curve[] = checked.map((name, i) => ({
    run,
    tag: means.get(name)!.tag,
    category: 'curriculum',
    unit: 'level',
    color: theme.colors['chart-' + (i + 1)] ?? `hsl(${(i * 137.5) % 360},65%,${options.dark ? 70 : 36}%)`,
    name: language === 'zh' ? groups.get(name)![0].curriculum?.label_zh || name : name,
  }));
  const selected = groups.has(terrainOnly) ? terrainOnly : [...original.keys()][0];
  const index = names.indexOf(selected);
  function choose(name: string) {
    sessionStorage.setItem('tm.terrain.' + run.id, name);
    setTerrain(name);
  }
  function showCurves(name: string) {
    choose(name);
    requestAnimationFrame(() => {
      if (detail.current) detail.current.open = true;
      selector.current?.focus({ preventScroll: true });
      selector.current?.closest('nav')?.scrollIntoView({ block: 'start' });
    });
  }
  function backToMap() {
    const row = document.querySelector<HTMLButtonElement>(
      '#terrain-map button[aria-controls="terrain-curves"][aria-pressed="true"]',
    );
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  return (
    <>
      <RunHeader run={run} />
      {groups.size > 0 && (
        <LevelMap
          order={order}
          sort={sort}
          options={options}
          stack={percent}
          run={run}
          groups={groups}
          data={data?.levels}
          error={courseError}
          selected={selected}
          choose={showCurves}
          compared={checked}
          compare={compare}
          available={available}
        />
      )}
      {overlay.length >= 2 && (
        <section className="terrain-compare" id="terrain-compare" tabIndex={-1}>
          <div className="lab-bar">
            {overlay.map((c, i) => (
              <button
                key={c.tag}
                onClick={() => compare(checked.filter((_, j) => j !== i))}
                aria-label={tr('移除对比 {0}', { 0: c.name })}
              >
                <i style={{ background: c.color }} />
                {privateText(c.name)} <Icon name="close" width={12} height={12} />
              </button>
            ))}
            <button onClick={backToMap}>{tr('返回等级分布')}</button>
          </div>
          <LazyChart
            runs={[run]}
            tag={overlay[0].tag}
            curves={overlay}
            category="curriculum"
            unit="level"
            title={tr('地形对比 / 平均课程等级')}
            linkGroup={`${run.id}:curriculum:${options.axis}`}
            {...options}
          />
        </section>
      )}
      {data && <CourseProgress data={data} groups={groups} />}
      <EvidenceLine run={run} course skills={data?.skills} />
      <p className="source-note">
        {tr('课程值来自训练日志，不等于独立评测通过率。各颜色对应日志中的等级；缺失快照不补零。')}
      </p>
      {run.plugin_pages?.includes('curriculum') && run.curriculum?.note && (
        <p className="source-note">{privateText(run.curriculum.note)}</p>
      )}
      {groups.size > 0 && (
        <nav className="lab-bar terrain-nav" aria-label={tr('地形曲线')}>
          <label htmlFor="terrain-choice">
            <Icon name="terrain" />
            {tr('切换地形')}
          </label>
          <select
            id="terrain-choice"
            ref={selector}
            aria-controls="terrain-curves"
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            {[...groups].map(([name, members]) => (
              <option key={name} value={name}>
                {privateText(language === 'zh' ? members[0].curriculum?.label_zh || name : name)}
              </option>
            ))}
          </select>
          <span className="terrain-pager">
            <button
              aria-label={tr('上一个地形')}
              title={tr('上一个地形')}
              disabled={!index}
              onClick={() => choose(names[index - 1])}
            >
              <Icon name="chevron" />
            </button>
            <span>
              {index + 1} / {groups.size}
            </span>
            <button
              aria-label={tr('下一个地形')}
              title={tr('下一个地形')}
              disabled={index === names.length - 1}
              onClick={() => choose(names[index + 1])}
            >
              <Icon name="chevron" />
            </button>
          </span>
          <button className="terrain-back" onClick={backToMap}>
            <Icon name="arrow" width={15} height={15} />
            {tr('返回等级分布')}
          </button>
        </nav>
      )}
      {controls}
      {(error || run.error) && <ErrorNotice>{privateText(error || run.error)}</ErrorNotice>}
      {!run.curriculum ? (
        <EmptyState title={tr('尚未配置课程指标')}>
          {tr('请为该 Run 配置 curriculum.tag_pattern 后重启本地监控器。')}
        </EmptyState>
      ) : !groups.size ? (
        <EmptyState title={tr('尚未匹配到课程指标')}>
          {tr('检查 tag_pattern 是否与实际 tag 一致，或等待下一次采集。')}
        </EmptyState>
      ) : (
        [...groups]
          .filter(([key]) => key === selected)
          .map(([terrain, members]) => {
            members.sort((a, b) => (a.curriculum!.level ?? -1) - (b.curriculum!.level ?? -1));
            const title = language === 'zh' ? members[0].curriculum?.label_zh || terrain : terrain;
            const levelMembers = members.filter((t) => t.curriculum!.level != null);
            const levels = levelMembers.map((t) => t.curriculum!.level!);
            const snapshotStep = levelMembers.length
              ? Math.min(...levelMembers.map((t) => t.last_step))
              : null;
            const liveStep = run.latest_step ?? run.last_step;
            const curves: Curve[] = levelMembers.map((t, i) => ({
              run,
              tag: t.tag,
              name: `LV${levels[i]}`,
              category: 'curriculum',
              unit: 'count',
              color: levelColor(theme, levels[i]),
            }));
            const meanTag = means.get(terrain);
            return (
              <section
                className="metric-section curriculum-section"
                id="terrain-curves"
                key={terrain}
                data-terrain={terrain}
                data-snapshot-step={snapshotStep}
              >
                <details ref={detail} open>
                  <summary className="curriculum-heading">
                    <Icon name="chevron" />
                    <h2>{privateText(title)}</h2>
                    {title !== terrain && <small className="terrain-id mono">{privateText(terrain)}</small>}
                  </summary>
                  {snapshotStep != null && (
                    <p className="source-note curriculum-snapshot-status">
                      {tr('等级分布快照：外循环 {0}；最新训练：外循环 {1}。', {
                        0: snapshotStep,
                        1: liveStep ?? '—',
                      })}
                      {liveStep != null &&
                        liveStep > snapshotStep &&
                        tr(' 相差 {0} 轮，曲线随课程日志快照更新。', { 0: liveStep - snapshotStep })}
                    </p>
                  )}
                  {levels.length === 0 && (
                    <p className="source-note">
                      {tr('仅有平均等级，没有各等级维度；本图展示单条曲线，无法据此还原等级分布。')}
                    </p>
                  )}
                  {(meanTag || levels.length > 0) && (
                    <div className="curriculum-mean">
                      <LazyChart
                        category="curriculum"
                        unit="level"
                        runs={[run]}
                        tag={meanTag?.tag ?? terrain}
                        curves={meanTag ? undefined : curves}
                        meanLevels={meanTag ? undefined : levels}
                        title={tr('{0} / 平均课程等级', { 0: title })}
                        linkGroup={`${run.id}:curriculum:${options.axis}`}
                        {...options}
                      />
                      <TerrainBrief snapshot={data?.levels[terrain]} />
                    </div>
                  )}
                  {levels.length > 0 && (
                    <div className="curriculum-grid">
                      <LazyChart
                        kind="area"
                        percent={percent}
                        onPercentChange={setPercent}
                        runs={[run]}
                        tag={members[0].tag}
                        curves={curves}
                        title={tr('{0} / 等级趋势', { 0: title })}
                        linkGroup={`${run.id}:curriculum:${options.axis}`}
                        {...options}
                      />
                      <LazyChart
                        runs={[run]}
                        tag={members[0].tag}
                        curves={curves}
                        kind="bar"
                        title={tr('{0} / 最近快照各等级对比', { 0: title })}
                        {...options}
                      />
                    </div>
                  )}
                </details>
              </section>
            );
          })
      )}
    </>
  );
}
