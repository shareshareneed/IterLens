import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { Button } from '@/components/ui/button';
import type { Overview } from '@/lib/api';
import { translate as tr } from '@/lib/i18n';
import { privateText } from '@/lib/privacy';
import { exportDaily } from '@/overview/Health';
import { RunChoices } from '@/runs/RunPicker';

export const layouts = {
  classic: '图文侧栏',
  clear: '透明顶栏',
  tabs: '展开标签',
  right: '右侧竖轨',
  title: '图标与大标题',
} as const;
export type Layout = keyof typeof layouts;

export function useNavigation() {
  const [choice, select] = useState<Layout>(() => {
    const value = localStorage.getItem('tm.navigation') as Layout;
    return Object.prototype.hasOwnProperty.call(layouts, value) ? value : 'classic';
  });
  const [wide, resize] = useState(() => matchMedia('(min-width: 960px)').matches);
  useEffect(() => {
    const media = matchMedia('(min-width: 960px)');
    const change = () => resize(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return {
    layout: wide ? choice : ('classic' as const),
    choice,
    changeLayout(value: Layout) {
      localStorage.setItem('tm.navigation', value);
      select(value);
    },
  };
}

const links = [
  ['/', 'overview', '总览'],
  ['/runs', 'chart', 'Run 列表'],
  ['/compare', 'compare', '对比'],
  ['/models', 'library', '模型库'],
] as const;

export type NavigationProps = {
  route: string;
  overview?: Overview;
  count: number;
  replace: (ids: string[]) => void;
};

export function Navigation({ route, overview, count, replace }: NavigationProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, show] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [saving, busy] = useState(false);
  const [failure, setFailure] = useState('');
  const active = route.startsWith('/run') ? '/runs' : route === '/resources' ? '/' : route;
  async function save() {
    if (!overview || saving) return;
    busy(true);
    setFailure('');
    try {
      await exportDaily(overview);
    } catch (e) {
      setFailure(privateText(String(e)));
    } finally {
      busy(false);
    }
  }
  return (
    <aside className="navigation-rail">
      <a href="#/" className="lab-mark" aria-label={tr('IterLens · 迭镜')} title={tr('IterLens · 迭镜')}>
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path
            d="M3 17h5l4-10 7 18 4-11h6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </a>
      <nav aria-label={tr('主导航')}>
        {links.map(([url, icon, name]) => (
          <a
            key={url}
            href={'#' + url}
            aria-label={tr(name)}
            className={active === url ? 'active' : ''}
            aria-current={active === url ? 'page' : undefined}
          >
            <Icon name={icon} />
            <span>
              <span>{url === '/runs' ? 'Run' : tr(name)}</span>
            </span>
            {url === '/compare' && count > 0 && <b>{count}</b>}
          </a>
        ))}
      </nav>
      <div className="quick-actions">
        <button
          aria-label={tr('新建对比')}
          aria-haspopup="dialog"
          onClick={() => {
            setIds([]);
            show(true);
            dialog.current?.showModal();
          }}
        >
          <Icon name="plus" />
        </button>
        <button aria-label={tr('导出日报')} disabled={!overview || saving} aria-busy={saving} onClick={save}>
          <Icon name="download" />
        </button>
      </div>
      {failure && (
        <button className="export-error" onClick={() => setFailure('')}>
          <span role="alert">
            {tr('导出失败')} · {privateText(failure)} ×
          </span>
        </button>
      )}
      <div className="rail-bottom" title={tr('只读取远程数据，不控制训练')}>
        <Icon name="lock" />
        <span>{tr('只读')}</span>
      </div>
      <dialog className="new-compare" aria-labelledby="new-title" ref={dialog} onClose={() => show(false)}>
        <h2 id="new-title">{tr('新建对比')}</h2>
        {open && (
          <RunChoices
            open={open}
            selection={ids}
            toggle={(id) =>
              setIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]))
            }
          />
        )}
        <footer>
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            {tr('取消')}
          </Button>
          <Button
            disabled={ids.length < 2}
            onClick={() => {
              dialog.current?.close();
              replace(ids);
              location.hash = '/compare';
            }}
          >
            {tr(count ? '替换选择并对比' : '开始对比')} · {ids.length}
          </Button>
        </footer>
      </dialog>
    </aside>
  );
}
