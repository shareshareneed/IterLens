import { number } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';

import { coverage } from './evaluation';

type Props = {
  matrix: ReturnType<typeof coverage>;
  choice?: string;
  baseline: string;
  threshold?: number;
  page: number;
  showPage: (page: number) => void;
  onSelect: (split: string, terrain: string, name: string) => void;
};
export function CoverageMatrix({ matrix, choice, baseline, threshold, page, showPage, onSelect }: Props) {
  const pageSize = Math.max(1, Math.min(100, Math.floor(2000 / Math.max(1, matrix.tests.length))));
  const lastPage = Math.max(0, Math.ceil(matrix.models.length / pageSize) - 1);
  const start = Math.min(page, lastPage) * pageSize;
  return (
    <details open className="coverage">
      <summary>
        {tr('测评覆盖矩阵')}
        {' · '}
        {tr('{0} 个保存点 · {1} 项测评', { 0: matrix.models.length, 1: matrix.tests.length })}
      </summary>
      <p className="muted">
        {tr(
          '每列对照同组基线，变化为观测差值。降幅超过容许值记为退化。验收单独按通过率下限判断。无记录仅指当前筛选范围。',
        )}
      </p>
      {lastPage > 0 && (
        <div className="lab-bar">
          <button disabled={!start} onClick={() => showPage(Math.min(page, lastPage) - 1)}>
            {tr('上一页')}
          </button>
          <span>
            {Math.min(page, lastPage) + 1} / {lastPage + 1}
          </span>
          <button disabled={page >= lastPage} onClick={() => showPage(page + 1)}>
            {tr('下一页')}
          </button>
        </div>
      )}
      <div className="lab-scroll coverage-grid">
        <table>
          <thead>
            <tr>
              <th>{tr('保存点')}</th>
              {matrix.tests.map((col, i) => (
                <th key={i}>
                  {privateText(col.terrain)} <b>{col.split === 'test' ? tr('独立测试') : col.split}</b>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.models.slice(start, start + pageSize).map((name) => (
              <tr key={name} className={choice === name ? 'chosen' : ''}>
                <th scope="row">{privateText(name)}</th>
                {matrix.tests.map(({ split, terrain, cells }, i) => {
                  const cell = cells.get(name);
                  if (!cell)
                    return (
                      <td key={i}>
                        <small>{tr('无记录')}</small>
                      </td>
                    );
                  return (
                    <td key={i}>
                      <button data-result={cell.status} onClick={() => onSelect(split, terrain, name)}>
                        <strong>{tr(cell.status)}</strong> {cell.wins ?? '—'} / {cell.n}
                        {threshold != null && <small>{tr(cell.acceptance)}</small>}
                        {cell.delta != null && name !== baseline && (
                          <small>
                            {cell.delta > 0 ? '+' : ''}
                            {number(cell.delta, 2)} pp
                          </small>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>{tr('仅列当前协议已知项目和已发现编号。点击有记录的单元格查看该组评分与失败原因。')}</small>
    </details>
  );
}
