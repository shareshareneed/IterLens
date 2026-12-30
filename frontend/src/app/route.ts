import { useEffect, useLayoutEffect, useState } from 'react';
import { type Run } from '@/lib/api';
import { translate as tr } from '@/lib/i18n';

function readRoute() {
  return location.hash.slice(1) || (location.pathname.startsWith('/guide') ? '/guide' : '/');
}

export function useRoute() {
  const [rawRoute, setRoute] = useState(readRoute);
  const route = rawRoute.split('?view=')[0];
  useEffect(() => {
    const update = () => setRoute(readRoute());
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    addEventListener('hashchange', update);
    return () => {
      removeEventListener('hashchange', update);
      history.scrollRestoration = previous;
    };
  }, []);
  useLayoutEffect(() => {
    if (!route.startsWith('/guide')) window.scrollTo(0, 0);
  }, [route]);

  return { route, rawRoute };
}

export function pageTitle(route: string, current?: Run) {
  if (route.startsWith('/guide')) return tr('使用说明');
  if (route.startsWith('/runs')) return tr('全部 Run');
  if (route.endsWith('/lab')) return tr('测评与记录');
  if (route.endsWith('/perf')) return tr('训练性能');
  if (current) {
    if (route.endsWith('/config')) return tr('配置');
    if (route.endsWith('/curriculum')) return tr('课程 / 地形');
    return tr('Run 工作区');
  }
  switch (route) {
    case '/models':
      return tr('模型库');
    case '/resources':
      return tr('资源与性能');
    case '/appearance':
      return tr('外观');
    case '/compare':
      return tr('Run 对比');
    default:
      return tr('训练总览');
  }
}
