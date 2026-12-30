import { useLayoutEffect, useMemo, useState } from 'react';
import { viewParams } from '@/components/AnalysisLink';
import { CatalogList, catalogOption } from './CatalogList';
import { ExperimentGoals } from './ExperimentGoals';
import { translate as tr } from '@/lib/i18n';
import { useData } from '@/lib/data';
import { type Study, evidenceVersion } from './lab';
import { ModelRank } from './ModelRank';
import { cohortKey, importedGroups, pairedGroups, type Cohort, type Inventory } from './models';
import { privateText, registerIdentities, usePrivacyRevision } from '@/lib/privacy';
import { runLabel } from '@/lib/display';
import { PageHeading } from '@/components/ui';

export default function ModelLibrary({ overview }: { overview: import('@/lib/api').Overview }) {
  // Checkpoint and evaluation changes invalidate the catalog. Ordinary scalar updates do not.
  const versionKey = overview.runs.map(evidenceVersion).sort().join('|') + '#' + overview.total;

  const rid = viewParams().get('run') || '';
  const plan = viewParams().get('plan');
  const ranking = !!rid || plan != null || viewParams().has('rank');
  const { data, error } = useData<{ runs: Inventory[]; omitted: number }>(
    ranking ? '/api/models' : '/api/models?summary=true',
    versionKey,
  );
  function select(id: string) {
    location.hash = id ? '#/models?view=1&run=' + encodeURIComponent(id) : '#/models?view=1&rank=1';
  }
  const [edits, update] = useState<Record<string, Study>>({});
  const runs = useMemo(
    () =>
      (data?.runs || []).map((r) =>
        edits[r.id]?.revision > (r.study.revision ?? 0) ? { ...r, study: edits[r.id] } : r,
      ),
    [data, edits],
  );
  const run = runs.find((r) => r.id === rid);
  const [version, bump] = useState(0);
  const [external, imported] = useState<Cohort[]>([]);
  const [notice, tell] = useState('');
  const [busy, wait] = useState(false);
  const [choice, pick] = useState('');
  const [query, search] = useState('');
  useLayoutEffect(() => {
    if (data) registerIdentities({ runs: data.runs, servers: [] });
  }, [data]);
  const groups = useMemo(
    () => (ranking ? [...external, ...pairedGroups(data?.runs || [])] : []),
    [ranking, data, external],
  );
  // Rebuild searchable text when the mask or the identities behind it change.
  const privacyRevision = usePrivacyRevision();
  const candidates = useMemo(() => {
    const priority = (r: Inventory) => (r.study.goals?.length ? 2 : Number(r.indexed || !!r.screens));
    return [...runs].sort((a, b) => priority(b) - priority(a)).map(catalogOption);
  }, [runs, privacyRevision]);
  const needle = query.trim().toLowerCase();
  const terms = needle.match(/[\p{L}\p{N}]+/gu) || [];
  const byId = new Map(runs.map((r) => [r.id, r]));
  const ordered = terms.length
    ? [...candidates].sort((a, b) => Number(b.fields[0] === needle) - Number(a.fields[0] === needle))
    : candidates;
  const matches = useMemo(
    () =>
      new Set(
        candidates.filter((r) => terms.every((t) => r.fields.some((v) => v.includes(t)))).map((r) => r.id),
      ),
    [candidates, needle],
  );
  useLayoutEffect(() => {
    pick('');
    if (plan != null) search('');
  }, [plan, ranking]);
  const included = (g: Cohort) => g.rows.some((m) => matches.has(m.run.id));
  const index = choice
    ? groups.findIndex((g) => cohortKey(g) === choice)
    : plan != null && !terms.length
      ? groups.findIndex((g) => g.protocol === plan)
      : -1;
  const current = groups[index];
  async function upload(files: File[]) {
    if (!files.length || !data) return;
    wait(true);
    try {
      if (files.length > 24 || files.reduce((n, f) => n + f.size, 0) > 8000000) throw Error();
      const groups = importedGroups(
        await Promise.all(files.map(async (f) => JSON.parse(await f.text()))),
        data.runs,
      );
      if (!groups.length || groups.some((g) => g.rows.length > 2000 || g.fields.length > 12)) throw Error();
      imported(groups);
      bump((v) => v + 1);
      pick(cohortKey(groups[0]));
      tell('');
    } catch {
      tell('导入失败，请检查实验编号、文件大小、指标方向、开发分组和重复样本。');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="model-library">
      <PageHeading title={tr('模型库')} />
      <div className="lab-bar">
        <input
          type="search"
          aria-label={tr('搜索模型')}
          placeholder={tr('搜索实验、说明、目标或结论')}
          value={query}
          onChange={(e) => {
            pick('');
            search(e.target.value);
          }}
        />
        <button
          aria-expanded={ranking}
          onClick={() => {
            location.hash = ranking ? '#/models' : '#/models?view=1&rank=1';
          }}
        >
          {tr(ranking ? '收起选模工具' : '选模工具')}
        </button>
        {ranking && (
          <label>
            {tr('选优范围')}
            <select aria-label={tr('选优范围')} value={rid} onChange={(e) => select(e.target.value)}>
              <option value="">{tr('全部实验 · 同协议排行')}</option>
              {rid && !run && <option value={rid}>{tr('未找到指定实验')}</option>}
              {ordered
                .filter((r) => r.id === rid || matches.has(r.id))
                .map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.title}
                  </option>
                ))}
            </select>
          </label>
        )}
        {ranking && !rid && (groups.length > 0 || plan != null) && (
          <label>
            {tr('测评组')}
            <select
              value={index}
              onChange={(e) => pick(groups[+e.target.value] ? cohortKey(groups[+e.target.value]) : '')}
            >
              <option value={-1} disabled={!!plan && !terms.length}>
                {tr(plan && !terms.length && index < 0 ? '未找到链接中的协议' : '选择同协议测评组')}
              </option>
              {groups.map(
                (g, i) =>
                  included(g) && (
                    <option value={i} key={i}>
                      {privateText(runLabel(g.rows[0].run))} · {privateText(g.protocol.slice(0, 10))} ·{' '}
                      {tr(g.source === 'local' ? '本次手动导入' : '开发筛查')} ·{' '}
                      {new Set(g.rows.map((r) => r.run.id)).size} Run · {g.rows.length} {tr('保存点')}
                    </option>
                  ),
              )}
            </select>
          </label>
        )}
        <button
          onClick={() => {
            window.dispatchEvent(new Event('tm-refresh'));
          }}
        >
          {tr('刷新模型库')}
        </button>
        {external.length > 0 && (
          <button
            onClick={() => {
              imported([]);
              bump((v) => v + 1);
              pick('');
              tell('');
            }}
          >
            {tr('清除本页导入')}
          </button>
        )}
      </div>
      {!data && !error && <p role="status">{tr('加载中')}</p>}
      {error && <p role="alert">{privateText(error)}</p>}
      {data && (
        <>
          {data.omitted > 0 && (
            <p role="alert">
              {tr('达到读取上限，部分测评记录未载入')} · {data.omitted}
            </p>
          )}
          {ranking && !rid && !current && (
            <p className="muted">{tr('选择一个实验设置目标，或在同一测评组内比较。也可导入开发集评分。')}</p>
          )}
          {run && (
            <ExperimentGoals
              key={[rid, version].join('-')}
              run={run}
              groups={groups}
              update={(study) => update((prev) => ({ ...prev, [run.id]: study }))}
            />
          )}
          {!rid && current && (
            <ModelRank key={version + cohortKey(current)} group={current} matches={matches} />
          )}
          {ranking && (
            <details className="lab-card">
              <summary>{tr('跨实验导入开发集评分')}</summary>
              <p>
                {tr(
                  '使用测评页的通用评分格式。可同时选择多个实验或指标文件，仅接受 dev。每个实验编号必须已登记。',
                )}
              </p>
              <small>{tr('最多 24 个文件，共 8 MB，每组最多 2,000 个模型、12 项指标。')}</small>
              <input
                aria-label={tr('导入多个评分文件')}
                type="file"
                multiple
                accept=".json"
                disabled={busy}
                onChange={(e) => {
                  upload(Array.from(e.target.files || []));
                  e.target.value = '';
                }}
              />
              {notice && <p role="alert">{tr(notice)}</p>}
            </details>
          )}
          <CatalogList
            runs={run ? [run] : ordered.map((c) => byId.get(c.id)!)}
            matches={run ? new Set([run.id]) : matches}
            select={
              ranking
                ? (id) => {
                    select(id);
                    document.querySelector('.model-library')?.scrollIntoView();
                  }
                : undefined
            }
          />
        </>
      )}
    </div>
  );
}
