import { useState } from 'react';
import { translate as tr } from '@/lib/i18n';
import { privateText, usePrivacy } from '@/lib/privacy';
import { date, runLabel } from '@/lib/display';
import type { Run } from '@/lib/api';
import { download } from '@/lib/data';
import { saveStudy, type Study, type Lab } from './lab';

const labels = {
  objective: '研究目标',
  baseline: '基线模型',
  changes: '核心改动',
  expected: '预期改善',
  conclusion: '研究结论',
  next: '后续计划',
};
export const outcomes = { open: '待复核', met: '达到预期', partial: '部分达到', missed: '未达预期' };
const keys = Object.keys(labels) as (keyof typeof labels)[];
const split = (s: string) =>
  s
    .split(/[,，\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
export function studyNotes(study: Study) {
  return [
    ...keys.filter((k) => study[k]).map((k) => '**' + tr(labels[k]) + '**　' + privateText(study[k]!)),
    ...(study.goals || []).map(
      (g) =>
        tr('选优目标') +
        ' · ' +
        privateText(g.name) +
        ' · ' +
        privateText(g.metrics.map((m) => m.name).join(' › ')),
    ),
    tr('人工结论') + ' · ' + tr(outcomes[study.outcome || 'open']),
    tr('必测项目') + ' · ' + privateText(study.targets?.join(', ') || '—'),
    tr('建议保留的轮次') + ' · ' + (study.keep?.join(', ') || '—'),
  ].join('\n\n');
}

export function ResearchRecord({ run, lab, reload }: { run: Run; lab: Lab; reload: () => void }) {
  const privacy = usePrivacy();
  const study = lab.study || { revision: 0 };
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState('');
  const [revision, begin] = useState(0);
  async function save(form: HTMLFormElement) {
    const fields = new FormData(form);
    const text = (key: string) => String(fields.get(key) || '').trim();
    const keep = split(text('keep'));
    if (keep.some((v) => !/^\d{1,10}$/.test(v))) return tell('保留轮次请填写数字，用逗号分隔');
    setBusy(true);
    try {
      const payload = {
        revision,
        ...Object.fromEntries(keys.map((k) => [k, text(k)])),
        outcome: text('outcome') as Study['outcome'],
        targets: split(text('targets')),
        keep: keep.map(Number),
      };
      await saveStudy(run.id, payload);
      edit(false);
      tell('已保存至本机监控数据库');
      reload();
    } catch (e) {
      tell(e instanceof Error && !(e instanceof TypeError) ? e.message : '未保存，请检查连接');
    } finally {
      setBusy(false);
    }
  }
  function report() {
    const lines = [
      '# ' + runLabel(run),
      'Run ' + run.id + ' · ' + date(Date.now() / 1000),
      studyNotes(study),
      '## ' + tr('实验继承'),
      ...lab.parents.map((p) => runLabel(p) + ' · ' + p.step),
      '## ' + tr('配置快照'),
      ...lab.changes.map(
        (c) => date(c.time) + ' · ' + (c.step ?? '—') + ' · ' + privateText(c.fields.join(', ')),
      ),
    ];
    download('study-' + run.id + '.md', lines.join('\n\n'), 'text/markdown');
  }
  return (
    <section className="lab-card research-record">
      <div className="lab-bar">
        <h2>{tr('研究记录')}</h2>
        <span>
          {tr(outcomes[study.outcome || 'open'])}
          {study.updated ? ' · ' + date(study.updated) : ''}
        </span>
        {!editing && !privacy && (
          <button
            onClick={() => {
              begin(study.revision);
              edit(true);
              tell('');
            }}
          >
            {tr('编辑研究记录')}
          </button>
        )}
        {privacy && <span>{tr('隐私模式下仅查看')}</span>}
        <button onClick={report}>{tr('导出研究记录')}</button>
      </div>
      {editing && !privacy ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget);
          }}
        >
          <div className="research-form">
            {keys.map((k) => (
              <label key={k}>
                {tr(labels[k])}
                <textarea name={k} maxLength={1000} defaultValue={study[k]} />
              </label>
            ))}
            <label>
              {tr('必测项目')}
              <input
                name="targets"
                placeholder={tr('项目 ID，用逗号分隔')}
                defaultValue={study.targets?.join(', ') || lab.suggested_targets?.join(', ')}
              />
            </label>
            <label>
              {tr('建议保留的轮次')}
              <input name="keep" placeholder="1000, 1250" defaultValue={study.keep?.join(', ')} />
            </label>
          </div>
          <div className="lab-bar">
            <label>
              {tr('人工结论')}
              <select name="outcome" defaultValue={study.outcome || 'open'}>
                {Object.entries(outcomes).map(([k, label]) => (
                  <option key={k} value={k}>
                    {tr(label)}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy} type="submit">
              {tr('保存研究记录')}
            </button>
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                edit(false);
                tell('');
              }}
            >
              {tr('取消')}
            </button>
            <small>{tr('只记录意向，不锁定或删除任何权重。')}</small>
          </div>
        </form>
      ) : (
        <>
          {study.revision > 0 ? (
            <dl className="facts">
              {keys.map(
                (k) =>
                  study[k] && (
                    <div key={k}>
                      <dt>{tr(labels[k])}</dt>
                      <dd>{privateText(study[k])}</dd>
                    </div>
                  ),
              )}
              {!!study.goals?.length && (
                <div>
                  <dt>{tr('选优目标')}</dt>
                  <dd>{privateText(study.goals.map((g) => g.name).join(' · '))}</dd>
                </div>
              )}
              <div>
                <dt>{tr('必测项目')}</dt>
                <dd>{privateText(study.targets?.join(', ') || '—')}</dd>
              </div>
              <div>
                <dt>{tr('建议保留的轮次')}</dt>
                <dd>{study.keep?.join(', ') || '—'}</dd>
              </div>
            </dl>
          ) : (
            <small>{tr('可记录基线、改动、必测项目与结论，独立于训练配置。')}</small>
          )}
        </>
      )}
      {message && <div role="status">{tr(message)}</div>}
    </section>
  );
}

export function TargetCheck({
  targets,
  counts,
  hint,
}: {
  targets: string[];
  counts: Map<string, number>;
  hint: boolean;
}) {
  if (!targets.length) return null;
  return (
    <div className="target-check">
      <b>{tr(hint ? '名称提示 · 待确认' : '必测项目')}</b>
      {targets.map((t) => (
        <span key={t} data-missing={!counts.has(t)}>
          {privateText(t)} ·{' '}
          {counts.has(t) ? tr('已覆盖 {0} 项', { 0: counts.get(t) }) : tr('当前方案未覆盖')}
        </span>
      ))}
      <small>{tr('仅核对项目名称。覆盖范围和样本量仍需复核。')}</small>
    </div>
  );
}
