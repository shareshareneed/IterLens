import { Button } from '@/components/ui/button';
import { type Run } from '@/lib/api';
import { runLabel } from '@/lib/display';
import { translate as tr, useLanguage } from '@/lib/i18n';
import { privateText, privateValue as value } from '@/lib/privacy';
import { useMemo, useState } from 'react';
import { configHelp } from './config-help';
import { changes, differs, diffText, ratio, type ConfigRow } from './config-model';

import { download as saveFile } from '@/lib/data';
export function ConfigDiff({
  runs,
  rows,
  baseline,
  setBaseline,
  error,
}: {
  runs: Run[];
  rows: ConfigRow[];
  baseline: string;
  setBaseline: (id: string) => void;
  error: string;
}) {
  const [all, setAll] = useState(false);
  const selected = useMemo(() => rows.filter((row) => all || row.different), [rows, all]);
  const sections = new Map<string, ConfigRow[]>();
  selected.forEach((row) => sections.set(row.section, [...(sections.get(row.section) || []), row]));
  function download(kind: 'csv' | 'md') {
    const text = privateText(
      diffText(
        selected,
        runs.map((r) => ({ id: r.id, name: runLabel(r) })),
        value,
        tr('缺失'),
        kind,
      ),
    );
    saveFile('config-diff.' + kind, text, kind === 'csv' ? 'text/csv' : 'text/markdown');
  }
  return (
    <section className="config-diff">
      <div className="section-heading">
        <h2>{tr('训练配置差异')}</h2>
        <div className="config-diff-actions">
          <label>
            {tr('基准 Run')}{' '}
            <select
              aria-label={tr('基准 Run')}
              value={baseline}
              onChange={(e) => setBaseline(e.target.value)}
            >
              {runs.map((run) => (
                <option value={run.id} key={run.id}>
                  {runLabel(run)}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            {tr('显示全部配置')}
          </label>
          <Button variant="outline" size="sm" onClick={() => download('csv')}>
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => download('md')}>
            Markdown
          </Button>
        </div>
      </div>
      {error && <p role="alert">{privateText(error)}</p>}
      <div className="config-diff-scroll">
        <table>
          <thead>
            <tr>
              <th>{tr('配置键')}</th>
              {runs.map((run) => (
                <th key={run.id} className={run.id === baseline ? 'config-baseline' : ''}>
                  {runLabel(run)}
                  {run.id === baseline && <small>{tr('基准')}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...sections].map(([section, members]) => (
              <ConfigSection
                key={section}
                section={section}
                members={members}
                runs={runs}
                baseline={baseline}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!selected.length && <p>{rows.length ? tr('配置一致') : tr('尚无可比较的配置快照')}</p>}
    </section>
  );
}
function ConfigSection({
  section,
  members,
  runs,
  baseline,
}: {
  section: string;
  members: ConfigRow[];
  runs: Run[];
  baseline: string;
}) {
  const language = useLanguage();
  return (
    <>
      <tr className="config-section-row">
        <th colSpan={runs.length + 1}>{privateText(section)}</th>
      </tr>
      {members.map((row) => {
        const help = configHelp(row.key, language);
        return (
          <tr key={row.key}>
            <th title={privateText(help.description)}>
              {privateText(row.key)}
              {help.known && <small>{privateText(help.label)}</small>}
            </th>
            {runs.map((run) => {
              const multiple = ratio(row, run.id, baseline);
              return (
                <td key={run.id} className={differs(row, run.id, baseline) ? 'config-changed' : ''}>
                  <code>{row.present[run.id] ? value(row.values[run.id], row.key) : tr('缺失')}</code>
                  {multiple !== null && <small className="config-ratio">×{multiple.toFixed(2)}</small>}
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );
}
export function DiffChips({ rows, run, baseline }: { rows: ConfigRow[]; run: string; baseline: string }) {
  const items = changes(rows, run, baseline, value, tr('缺失'));
  return items.length ? (
    <div className="diff-chips" title={privateText(items.join('\n'))}>
      {items.slice(0, 3).map((item) => (
        <span key={item}>{privateText(item)}</span>
      ))}
    </div>
  ) : null;
}
