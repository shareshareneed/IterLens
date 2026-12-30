import { type Run } from '@/lib/api';
import { runColor, runLabel, stateLabel } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { RunGpu } from '@/overview/RunCards';
import { Icon, StatusChip } from '@/components/ui';

import { Project } from './Workspace';
export function RunHeader({ run }: { run: Run }) {
  const page = location.hash.split('?')[0].split('/')[3] || '';
  const tabs = [
    ['', tr('训练指标')],
    ['perf', tr('训练性能')],
    ...(run.curriculum ? [['curriculum', tr('课程 / 地形')]] : []),
    ['lab', tr('测评与记录')],
    ['config', tr('配置')],
  ];
  const active = ['perf', 'curriculum', 'lab', 'config'].includes(page) ? page : '';
  return (
    <>
      <a className="back-link" href="#/runs">
        {tr('全部 Run')}
      </a>
      <div className="run-detail-heading">
        <div>
          <div className="run-identity">
            <span style={{ background: runColor(run.id) }} className="run-color" />
            {privateText(run.server)}
            <RunGpu run={run} />
            <span className="source-label mono">
              {privateText(run.name)} · {run.source_type}
            </span>
          </div>
          <div className="heading-line">
            <h1>{runLabel(run)}</h1>
            <Project run={run} />
          </div>
          <details className="run-note-brief">
            <summary>{tr('实验详情')}</summary>
            <p className="run-path mono">{privateText(run.path)}</p>
            {run.note?.text && <p>{privateText(run.note.text)}</p>}
            {run.note?.tags.length ? <p>{privateText(run.note.tags.join(' · '))}</p> : null}
          </details>
        </div>
        <StatusChip state={run.status} label={stateLabel(run)} />
      </div>
      <nav className="run-tabs" aria-label={tr('Run 页面')}>
        {tabs.map(([slug, title]) => (
          <a
            key={slug}
            className={active === slug ? 'active' : ''}
            href={'#/run/' + run.id + (slug ? '/' + slug : '')}
          >
            {slug === 'curriculum' && <Icon name="terrain" />}
            {title}
          </a>
        ))}
      </nav>
    </>
  );
}
