import { useState } from 'react';
import type { Run } from '@/lib/api';
import { useData } from '@/lib/data';
import { privateText, usePrivacy } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { isSelection } from './decisions';

export function Selection({ run, revision }: { run: Run; revision: number }) {
  const url = run.plugin_pages?.includes('selection') ? '/api/runs/' + run.id + '/pages/selection' : '';
  const { data, error } = useData<unknown>(url, run.data_version + '/' + revision);
  if (!error && data == null) return null;
  if (error || !isSelection(data, run.id))
    return <p role="alert">{tr('外部选模结果不可用，请检查实验编号、开发集分组和格式。')}</p>;
  return (
    <section className="lab-card external-selection">
      <h2>
        {tr('外部选模')} · {privateText(data.objective)}
      </h2>
      <p>
        {tr('开发集')} · {privateText(data.protocol)}
      </p>
      {data.candidates.length === 0 && <p>{tr('没有符合目标的候选')}</p>}
      {data.candidates.map((c) => (
        <p key={c.step}>
          <b>Step {c.step}</b>　{privateText(c.reason)}
          {!run.metadata?.checkpoint_steps?.includes(c.step) && <span> · {tr('权重清单未确认')}</span>}
        </p>
      ))}
    </section>
  );
}

export function SelectionHelp({ run }: { run: Run }) {
  const privacy = usePrivacy();
  const [notice, tell] = useState('');
  const brief = [
    tr(
      '请按本实验的目标、指标方向和保护条件，用开发集选择保存点。用实际协议名替换示例，按优先级给出候选和实测理由，证据不足时返回空列表。',
    ),
    tr(
      '参考 examples/selection.py 和 docs/INTEGRATION.md，通过 selection 插件发布下列格式的报告。不要更改训练、权重或部署。',
    ),
    JSON.stringify(
      {
        version: 1,
        run_id: privacy ? 'RUN_ID' : run.id,
        split: 'dev',
        protocol: 'validation-v1',
        objective: tr('示例目标'),
        candidates: [{ step: 100, reason: tr('示例理由') }],
      },
      null,
      2,
    ),
  ].join('\n\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(brief);
      tell('已复制');
    } catch {
      tell('复制失败，请手动选择');
    }
  }
  return (
    <details>
      <summary>{tr('接入外部选模')}</summary>
      <p>{tr('把下面的说明和你的实验目标交给 Agent。面板按外部工具提供的顺序显示结果。')}</p>
      {!privacy && (
        <div className="lab-bar">
          <button onClick={copy}>{tr('复制给 Agent 的接入说明')}</button>
          {notice && <span role="status">{tr(notice)}</span>}
        </div>
      )}
      <pre>{brief}</pre>
    </details>
  );
}
