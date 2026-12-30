import { useState } from 'react';
import type { Run } from '@/lib/api';
import { usePrivacy } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';

import { SelectionHelp } from './Selection';
import { Scores } from './DecisionPanel';
import { readScores } from './decisions';
import { parseEpisodes } from './evaluation';
import { type Episode, type Lab } from './lab';

import { Results } from './EvaluationResults';
const example = {
  protocol: 'stair-v1',
  model: 'u01000',
  split: 'test',
  terrain: 'stairup',
  level: 8,
  speed: 0.7,
  seed: '1',
  scene: 'sha256',
  success: 1,
  clean: 1,
  reason: '',
  video: 'run.mp4',
};

export function Evaluations({ lab, run }: { lab: Lab; run: Run }) {
  const [local, set] = useState<{ episodes?: Episode[]; scores?: ReturnType<typeof readScores> }>();
  const [busy, wait] = useState(false);
  const steps = run.metadata?.checkpoint_steps || [];
  const runId = usePrivacy() ? 'RUN_ID' : run.id;
  let scores = local?.scores;
  let unavailable = false;
  if (!local && lab.scores != null) {
    try {
      scores = readScores(lab.scores, run.id);
    } catch {
      unavailable = true;
    }
  }
  const [error, invalid] = useState(false);
  const rows = local ? local.episodes : lab.episodes;
  const hasScreens = Object.keys(lab.screens || {}).length > 0;
  return (
    <section className="lab-card">
      {local || scores || rows?.length || !hasScreens ? (
        <div className="lab-bar">
          <h2>{tr('保存点测评')}</h2>
          <span>
            {local
              ? tr('本次手动导入')
              : scores
                ? tr('插件评分')
                : rows?.length
                  ? 'episodes.csv · protocol.json'
                  : tr('暂无匹配的测评记录')}
          </span>
          {local && <button onClick={() => set(undefined)}>{tr('恢复自动读取')}</button>}
        </div>
      ) : null}
      {unavailable && <p role="alert">{tr('插件评分未通过校验')}</p>}
      {scores && <Scores saved={steps} data={scores} lab={lab} runId={run.id} />}
      {!!rows?.length && (
        <Results
          key={local ? 'local' + rows[0].protocol : rows[0].protocol}
          episodes={rows}
          lab={lab}
          runId={run.id}
          local={!!local}
          steps={run.metadata?.checkpoint_steps || []}
        />
      )}
      {!scores && !rows?.length && !hasScreens && !!run.metadata?.checkpoint_steps?.length && (
        <details className="coverage">
          <summary>
            {tr('测评覆盖矩阵')}
            {' · '}
            {tr('已发现 {0} 个保存点，缺少测评项目清单', { 0: run.metadata.checkpoint_steps.length })}
          </summary>
          <p>{run.metadata.checkpoint_steps.map((step) => 'u' + String(step).padStart(5, '0')).join('　')}</p>
          <small>{tr('缺少逐回合记录，无法判定通过或退化。')}</small>
        </details>
      )}
      <div className="lab-bar">
        <a href={'#/models?view=1&run=' + run.id}>{tr('按实验目标选优')} ↗</a>
      </div>
      <details>
        <summary>{tr('导入测评 JSON · 仅本页有效')}</summary>
        <p>
          {tr(
            '通用评分按样本等权取均值。每个文件只放一个协议、一项指标和一个分组，所有保存点使用相同样本 ID。',
          )}
        </p>
        <pre>
          {JSON.stringify(
            {
              run_id: runId,
              protocol: 'validation-v1',
              metric: 'error',
              direction: 'min',
              split: 'dev',
              scores: [
                { step: 100, case: 'A', value: 0.31 },
                { step: 200, case: 'A', value: 0.26 },
              ],
            },
            null,
            2,
          )}
        </pre>
        <p>{tr('direction 可选 min 或 max，split 可选 dev 或 test。')}</p>
        <details>
          <summary>{tr('逐回合格式')}</summary>
          <p>{tr('必须匹配当前实验 ID。按 dev1、dev2、test 分组。每个布局与随机种子组合只记录一次。')}</p>
          <pre>{JSON.stringify({ run_id: runId, episodes: [example] }, null, 2)}</pre>
        </details>
        <input
          type="file"
          aria-label={tr('导入测评 JSON')}
          disabled={busy}
          accept=".json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            e.target.value = '';
            wait(true);
            try {
              if (f.size > 8000000) throw Error();
              const data = JSON.parse(await f.text());
              if (data?.scores !== undefined && data?.episodes !== undefined) throw Error();
              set(
                data?.scores !== undefined
                  ? { scores: readScores(data, run.id) }
                  : { episodes: parseEpisodes(data, run.id) },
              );
              invalid(false);
            } catch {
              invalid(true);
            } finally {
              wait(false);
            }
          }}
        />
        {error && (
          <p role="alert">{tr('文件过大、样本不匹配、重复记录或实验 ID、格式有误。保留之前的数据。')}</p>
        )}
      </details>
      <SelectionHelp run={run} />
    </section>
  );
}
