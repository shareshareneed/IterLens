import { Icon } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { get, type Run, type RunPage } from '@/lib/api';
import { runLabel, identifiedRun } from '@/lib/display';
import { privateText, registerIdentities, usePrivacy } from '@/lib/privacy';
import { readPreference } from '@/lib/metrics';
import { translate as tr } from '@/lib/i18n';

type Shelf = { stars: string[]; recent: string[]; groups: Record<string, string> };
const key = 'tm.workspace.v1';
function read(): Shelf {
  return readPreference(key, { stars: [], recent: [], groups: {} });
}
function save(v: Shelf) {
  localStorage.setItem(key, JSON.stringify(v));
  window.dispatchEvent(new Event(key));
}
export function useShelf() {
  const [s, set] = useState(read);
  useEffect(() => {
    const load = () => set(read());
    window.addEventListener(key, load);
    window.addEventListener('storage', load);
    return () => {
      window.removeEventListener(key, load);
      window.removeEventListener('storage', load);
    };
  }, []);
  return s;
}
export function Star({ run, active }: { run: Run; active: boolean }) {
  return (
    <button
      className="star-run"
      aria-label={tr('收藏实验') + ' ' + runLabel(run)}
      aria-pressed={active}
      title={tr('收藏实验')}
      onClick={() => {
        const s = read();
        save({ ...s, stars: active ? s.stars.filter((id) => id !== run.id) : [run.id, ...s.stars] });
      }}
    >
      {active ? '★' : '☆'}
    </button>
  );
}
export function Project({ run }: { run: Run }) {
  const s = useShelf(),
    privacy = usePrivacy();
  useEffect(() => {
    if (privacy) return;
    const v = read();
    if (v.recent[0] !== run.id)
      save({ ...v, recent: [run.id, ...v.recent.filter((x) => x !== run.id)].slice(0, 24) });
  }, [run.id, privacy]);
  return (
    <div className="project-line">
      <Star run={run} active={s.stars.includes(run.id)} />
      {!privacy && (
        <details>
          <summary>{privateText(s.groups[run.id] || tr('项目分组'))}</summary>
          <form
            key={run.id + s.groups[run.id]}
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('group')).trim();
              const v = read();
              if (name) v.groups[run.id] = name;
              else delete v.groups[run.id];
              save(v);
            }}
          >
            <input
              name="group"
              list="projects"
              defaultValue={s.groups[run.id] || ''}
              aria-label={tr('项目分组')}
              placeholder={tr('项目分组')}
              maxLength={48}
            />
            <datalist id="projects">
              {[...new Set(Object.values(s.groups))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </datalist>
            <button title={tr('仅本浏览器保存，留空移除')}>{tr('保存分组')}</button>
          </form>
        </details>
      )}
    </div>
  );
}
export function QuickSearch({ expanded = false }: { expanded?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, toggle] = useState(false),
    [query, set] = useState(''),
    [results, show] = useState<RunPage>(),
    [failed, fail] = useState(false);
  const { recent } = useShelf();
  const privacy = usePrivacy();
  const ids = recent.join(',');
  function launch() {
    ref.current?.showModal();
    toggle(true);
  }
  useEffect(() => {
    const hot = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        launch();
      }
    };
    window.addEventListener('keydown', hot);
    return () => window.removeEventListener('keydown', hot);
  }, []);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector('input')?.focus();
    show(undefined);
    fail(false);
    const c = new AbortController();
    const params = new URLSearchParams({ q: query, limit: '10', masked: String(privacy) });
    if (!query && ids && !privacy) {
      params.set('include', ids);
      params.set('sort', 'saved');
    }
    const timer = setTimeout(
      () =>
        get<RunPage>('/api/run-list?' + params, c.signal)
          .then((r) => {
            if (!c.signal.aborted) {
              registerIdentities({ runs: r.runs, servers: [] });
              show(r);
            }
          })
          .catch(() => {
            if (!c.signal.aborted) fail(true);
          }),
      120,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [open, query, ids, privacy]);
  return (
    <>
      <button
        className="find-launch"
        aria-label={tr('全局搜索')}
        aria-keyshortcuts="Control+k Meta+k"
        onClick={launch}
      >
        <Icon name="search" />
        {expanded && <span className="search-prompt">{tr('输入实验名、编号或多个关键词')}</span>}
        <span>Ctrl K</span>
      </button>
      <dialog
        ref={ref}
        aria-label={tr('全局搜索')}
        className="find-runs"
        onClose={() => {
          toggle(false);
          set('');
          show(undefined);
        }}
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
        onKeyDown={(e) => {
          const links = Array.from(ref.current!.querySelectorAll('input,a')) as HTMLElement[];
          const i = links.indexOf(e.target as HTMLElement);
          if (e.key === 'Enter' && i === 0 && !e.nativeEvent.isComposing) links[1]?.click();
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            links[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
          }
        }}
      >
        <div>
          <div className="lab-bar">
            <input
              type="search"
              maxLength={500}
              value={privateText(query)}
              placeholder={tr('输入实验名、编号或多个关键词')}
              aria-label={tr('搜索实验')}
              onChange={(e) => {
                show(undefined);
                set(e.target.value);
              }}
            />
            <button onClick={() => ref.current?.close()}>Esc</button>
          </div>
          <small>
            {failed
              ? tr('读取失败')
              : !results
                ? tr('加载中')
                : !query && ids && !privacy
                  ? tr('最近访问')
                  : tr('匹配实验') + ' · ' + results.filtered}
          </small>
          {results?.runs.map((r) => (
            <a key={r.id} href={'#/run/' + r.id} onClick={() => ref.current?.close()}>
              <b>{identifiedRun(r)}</b>
              <small>{privateText(r.server)}</small>
            </a>
          ))}
        </div>
      </dialog>
    </>
  );
}
