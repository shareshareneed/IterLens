import { privateText, usePrivacy } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { Children, isValidElement, useEffect, useState, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useLanguage } from '@/lib/i18n';
import { Button } from '@/components/ui/button';

// Markdown is bundled from the same files rendered by GitHub; no runtime docs service.
const documents = import.meta.glob('../../../docs/{zh,en}/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
function chapters(language: string) {
  return Object.entries(documents)
    .filter(([p]) => p.includes(`/docs/${language}/`))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, text]) => ({
      slug: path.split('/').pop()!.replace(/\.md$/, ''),
      title: text.match(/^# (.+)$/m)?.[1] || path,
      text,
    }));
}
function textOf(children: ReactNode): string {
  return Children.toArray(children)
    .map((x) =>
      typeof x === 'string' || typeof x === 'number'
        ? String(x)
        : isValidElement<{ children?: ReactNode }>(x)
          ? textOf(x.props.children)
          : '',
    )
    .join('');
}
export function anchor(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}
function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(privateText(textOf(children)).replace(/\n$/, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="guide-code">
      <Button variant="ghost" size="sm" onClick={copy}>
        {copied ? tr('已复制') : error ? tr('复制失败，请手动选择') : tr('复制代码')}
      </Button>
      <pre>{children}</pre>
    </div>
  );
}
export default function Guide({ route }: { route: string }) {
  const privacy = usePrivacy();
  const language = useLanguage(),
    [search, setSearch] = useState('');
  const all = chapters(language).map((chapter) => ({
      ...chapter,
      title: privateText(chapter.title),
      text: privateText(chapter.text),
    })),
    [slug = '01-quick-start', fragment] = route.replace(/^\/guide\/?/, '').split('@');
  const current = all.find((c) => c.slug === slug) || all[0];
  const filtered = search.trim()
    ? all.filter((c) => (c.title + ' ' + c.text).toLowerCase().includes(search.trim().toLowerCase()))
    : all;
  const headings = (current?.text.match(/^#{2,3} .+$/gm) || []).map((line) => ({
    level: line.match(/^#+/)![0].length,
    title: line.replace(/^#+ /, ''),
  }));
  useEffect(() => {
    if (fragment)
      requestAnimationFrame(() =>
        document.getElementById(decodeURIComponent(fragment))?.scrollIntoView({ block: 'start' }),
      );
    else window.scrollTo(0, 0);
  }, [slug, fragment, language]);
  function heading(level: 2 | 3) {
    return ({ children }: { children?: ReactNode }) => {
      const id = anchor(textOf(children));
      return level === 2 ? (
        <h2 id={id}>
          {children}
          <a className="heading-anchor" href={`#/guide/${current.slug}@${id}`} aria-label={tr('章节链接')}>
            #
          </a>
        </h2>
      ) : (
        <h3 id={id}>
          {children}
          <a className="heading-anchor" href={`#/guide/${current.slug}@${id}`} aria-label={tr('章节链接')}>
            #
          </a>
        </h3>
      );
    };
  }
  return (
    <section className="guide-page">
      <div className="page-heading">
        <div>
          <h1>{tr('使用说明')}</h1>
          <p>{tr('从第一台服务器到跨框架实验对比。')}</p>
        </div>
        <label className="guide-search">
          <span>{tr('搜索文档')}</span>
          <input
            type="search"
            aria-label={tr('搜索文档')}
            placeholder={tr('搜索命令、格式或设置…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="guide-layout">
        <aside className="guide-navigation">
          <nav aria-label={tr('说明目录')}>
            {filtered.map((chapter) => (
              <div className="guide-nav-chapter" key={chapter.slug}>
                <a className={current.slug === chapter.slug ? 'active' : ''} href={`#/guide/${chapter.slug}`}>
                  {chapter.title}
                </a>
                {current.slug === chapter.slug && (
                  <div className="guide-toc">
                    {headings.map((h) => (
                      <a
                        key={h.title}
                        className={h.level === 3 ? 'subheading' : ''}
                        href={`#/guide/${current.slug}@${anchor(h.title)}`}
                      >
                        {h.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {!filtered.length && <p>{tr('没有匹配的章节。')}</p>}
          </nav>
        </aside>
        <article className="guide-article">
          {search && (
            <div className="guide-results">
              <strong>{tr('搜索结果')}</strong>
              {filtered.map((chapter) => {
                const index = chapter.text.toLowerCase().indexOf(search.toLowerCase());
                return (
                  <a key={chapter.slug} href={`#/guide/${chapter.slug}`}>
                    <b>{chapter.title}</b>
                    <span>
                      {chapter.text
                        .slice(Math.max(0, index - 35), Math.max(0, index) + 180)
                        .replace(/[#`]/g, '')}
                    </span>
                  </a>
                );
              })}
            </div>
          )}
          {current && (
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{
                h2: heading(2),
                h3: heading(3),
                pre: CodeBlock,
                a: ({ href, children }) => {
                  const target = href?.match(/(?:^|\/)([^/]+)\.md(?:#(.+))?$/);
                  return (
                    <a
                      href={
                        target
                          ? `#/guide/${target[1]}${target[2] ? '@' + target[2] : ''}`
                          : href?.startsWith('#')
                            ? `#/guide/${current.slug}@${href.slice(1)}`
                            : privacy && href && !href.startsWith('#')
                              ? undefined
                              : href
                      }
                    >
                      {children}
                    </a>
                  );
                },
              }}
            >
              {current.text}
            </Markdown>
          )}
        </article>
      </div>
    </section>
  );
}
