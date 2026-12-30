import { useEffect, useRef, useState } from 'react';
import { get, type RunPage } from '@/lib/api';
import { useRead } from '@/lib/useRead';
import { Button } from '@/components/ui/button';
import { runColor, runLabel } from '@/lib/display';
import { translate as tr } from '@/lib/i18n';
import { privateText, registerIdentities, usePrivacy } from '@/lib/privacy';
import { ErrorNotice, Icon } from '@/components/ui';

type PickerProps = {
  selection: string[];
  toggle: (id: string) => void;
};

export function RunPicker(props: PickerProps) {
  const picker = useRef<HTMLDetailsElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    const menu = picker.current;
    if (!pickerOpen || !menu) return;
    const outside = (e: PointerEvent) => {
      if (!menu.contains(e.target as Node)) menu.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [pickerOpen]);
  return (
    <details ref={picker} className="run-picker" onToggle={(e) => setPickerOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="compare" />
        {tr('选择 Run')}
        <span className="mono">{props.selection.length}</span>
      </summary>
      <RunChoices {...props} open={pickerOpen} />
    </details>
  );
}

export function RunChoices({ selection, toggle, open }: PickerProps & { open: boolean }) {
  const privacy = usePrivacy();
  const [search, setSearch] = useState('');
  const [pickerOffset, setPickerOffset] = useState(0);
  const url = open
    ? '/api/run-list?masked=' + privacy + '&offset=' + pickerOffset + '&q=' + encodeURIComponent(search)
    : '';
  const { data: pickerPage, error, loading } = useRead(url, undefined, async (signal) => {
    const page = await get<RunPage>(url, signal);
    if (!signal.aborted) registerIdentities({ runs: page.runs, servers: [] });
    return { data: page };
  });
  if (!open) return null;
  return (
    <div className="run-picker-list">
      <input
        type="search"
        className="lab-input"
        placeholder={tr('搜索 Run')}
        aria-label={tr('搜索 Run')}
        value={privateText(search)}
        onChange={(e) => {
          setPickerOffset(0);
          setSearch(e.target.value);
        }}
      />
      {error && <ErrorNotice>{privateText(error)}</ErrorNotice>}
      {loading && <p role="status">{tr('加载中')}</p>}
      {pickerPage?.runs.map((run) => (
        <label className="check" key={run.id}>
          <input type="checkbox" checked={selection.includes(run.id)} onChange={() => toggle(run.id)} />
          <span className="run-color" style={{ background: runColor(run.id) }} />
          <span>
            {privateText(run.server)} · {run.id.slice(0, 6)}
            <strong>{runLabel(run)}</strong>
          </span>
        </label>
      ))}
      {pickerPage && (
        <div className="recent-runs-more">
          <Button
            variant="outline"
            size="sm"
            disabled={pickerOffset === 0}
            onClick={() => setPickerOffset(Math.max(0, pickerOffset - pickerPage.limit))}
          >
            {tr('上一页')}
          </Button>
          {pickerPage.filtered ? pickerPage.offset + 1 : 0}–{pickerPage.offset + pickerPage.runs.length} /{' '}
          {pickerPage.filtered}
          <Button
            variant="outline"
            size="sm"
            disabled={pickerOffset + pickerPage.limit >= pickerPage.filtered}
            onClick={() => setPickerOffset(pickerOffset + pickerPage.limit)}
          >
            {tr('下一页')}
          </Button>
        </div>
      )}
    </div>
  );
}
