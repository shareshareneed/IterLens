import { layouts, type Layout } from './Navigation';
import { privateText, privateJSON } from '@/lib/privacy';
import { translate as tr } from '@/lib/i18n';
import { useMemo, useRef, useState } from 'react';
import type { Run } from '@/lib/api';
import {
  useTheme,
  setTheme,
  setToken,
  setMode,
  setRunPaint,
  runPaint,
  levelColor,
  highlightFill,
  type Theme,
  presetTheme,
  presetNames,
  themeVariant,
  colorGroups,
  parseTheme,
  contrastWarnings,
  accessiblePalette,
} from '@/lib/theme';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, StatusChip } from '@/components/ui';

const labels = {
  grove: ['Grove', '雾林绿'],
  flare: ['Flare', '燃橙'],
  volt: ['Volt', '荧光黄'],
  vector: ['Vector', '墨绿与银灰'],
  alloy: ['Alloy', '银灰正红'],
  frost: ['Frost', '冰白柠檬'],
  tide: ['Tide', '深海蓝'],
  clay: ['Clay', '陶土橙'],
  iris: ['Iris', '鸢尾紫'],
  glacier: ['Glacier', '冰川蓝'],
  aurora: ['Aurora', '冷色科技'],
  mono: ['Mono', '纯净中性'],
  solar: ['Solar', '温暖琥珀'],
  contrast: ['高对比', '清晰边界'],
};

function PresetPlot({ theme }: { theme: Theme }) {
  const { colors } = theme;
  return (
    <span className="preset-plot" style={{ background: colors['bg-page'] }} aria-hidden="true">
      <i style={{ background: highlightFill(theme) }} />
      <svg viewBox="0 0 180 64" preserveAspectRatio="none" style={{ background: colors['bg-card'] }}>
        <path d="M0 16H180M0 32H180M0 48H180" stroke={colors['chart-grid']} strokeWidth=".8" />
        <path
          d="M2 51 15 47 26 51 38 36 53 42 65 30 78 37 90 32 103 39 121 29 133 34 153 24 178 29"
          stroke={colors['chart-2']}
          fill="none"
          strokeWidth="1.7"
          strokeDasharray="4 3"
        />
        <path
          d="M2 41 13 43 25 32 36 36 50 25 68 31 81 20 91 22 104 15 116 19 130 11 142 17 157 10 173 12"
          stroke={colors.accent}
          fill="none"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <circle cx="173" cy="12" r="3.3" fill={colors.accent} />
      </svg>
    </span>
  );
}

export default function Appearance({
  runs,
  layout,
  changeLayout,
}: {
  runs: Run[];
  layout: Layout;
  changeLayout: (layout: Layout) => void;
}) {
  const theme = useTheme(),
    file = useRef<HTMLInputElement>(null),
    [message, setMessage] = useState(''),
    [picked, setPicked] = useState('');
  const chosen = runs.some((run) => run.id === picked) ? picked : runs[0]?.id || '';
  const variants = useMemo(() => presetNames.map((name) => themeVariant(name, theme.mode)), [theme]);
  const warnings = contrastWarnings(theme);
  function download() {
    const blob = new Blob([privateJSON(theme)], { type: 'application/json' }),
      url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `iterlens-${theme.preset}-${theme.mode}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function upload(input: File | undefined) {
    if (!input) return;
    try {
      if (input.size > 262144) throw Error('Theme file is too large');
      setTheme(parseTheme(JSON.parse(await input.text())));
      setMessage('主题已导入');
    } catch {
      setMessage('导入失败：需要有效的主题JSON与十六进制颜色。');
    }
    if (file.current) file.current.value = '';
  }
  return (
    <section className="appearance-page">
      <div className="page-heading">
        <div>
          <h1>{tr('外观')}</h1>
          <p>{tr('为你的实验工作区调整配色。所有改动即时预览，只保存在当前浏览器。')}</p>
        </div>
        <div className="appearance-actions">
          <Button variant="outline" onClick={download}>
            {tr('导出JSON')}
          </Button>
          <Button variant="outline" onClick={() => file.current?.click()}>
            {tr('导入JSON')}
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </div>
      </div>
      <div className="appearance-layout">
        <div className="appearance-options">
          <Card className="settings-section layout-settings">
            <div className="settings-heading">
              <h2>{tr('导航布局')}</h2>
              <span>{tr('窄屏自动适配')}</span>
            </div>
            <div role="group" aria-label={tr('导航布局')} className="layout-choices">
              {(Object.keys(layouts) as Layout[]).map((key) => (
                <button key={key} aria-pressed={layout === key} onClick={() => changeLayout(key)}>
                  <svg aria-hidden="true" viewBox="0 0 80 44">
                    <rect
                      x="1"
                      y="1"
                      width="78"
                      height="42"
                      rx="5"
                      fill="var(--bg-page)"
                      stroke="var(--border-strong)"
                    />
                    <path
                      d="M21 21h38M21 27h28M21 33h34"
                      stroke="currentColor"
                      strokeLinecap="round"
                      opacity=".32"
                      strokeWidth="2"
                    />
                    {key === 'clear' || key === 'tabs' ? (
                      <>
                        <rect
                          x="9"
                          y="6"
                          width={key === 'tabs' ? 18 : 13}
                          height="7"
                          rx="3.5"
                          fill="var(--accent-ink)"
                        />
                        <path
                          d={key === 'tabs' ? 'M32 9.5h1m7 0h1m7 0h1' : 'M29 9.5h8m6 0h8m6 0h8'}
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                      </>
                    ) : (
                      <>
                        <rect
                          x={key === 'right' ? 65 : 4}
                          y="4"
                          width={key === 'classic' ? 13 : 10}
                          height="36"
                          rx="3"
                          fill="var(--accent-ink)"
                          opacity={key === 'right' ? 1 : 0.3}
                        />
                        <path
                          d={key === 'right' ? 'M70 10v1m0 7v1m0 7v1' : 'M9 10v1m0 7v1m0 7v1'}
                          stroke={key === 'right' ? 'var(--bg-card)' : 'currentColor'}
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <rect
                          x="20"
                          y="8"
                          width={key === 'title' ? 27 : 18}
                          height={key === 'title' ? 6 : 3}
                          rx="1.5"
                          fill="currentColor"
                        />
                      </>
                    )}
                  </svg>
                  {tr(layouts[key])}
                </button>
              ))}
            </div>
          </Card>
          <Card className="settings-section">
            <div className="settings-heading">
              <h2>{tr('主题预设')}</h2>
              <label>
                {tr('模式')}
                <select
                  aria-label={tr('外观模式')}
                  value={theme.mode}
                  onChange={(e) => setMode(e.target.value as 'dark' | 'light')}
                >
                  <option value="dark">{tr('深色')}</option>
                  <option value="light">{tr('亮色')}</option>
                </select>
              </label>
            </div>
            <div className="preset-grid">
              {variants.map((variant) => {
                const name = variant.preset;
                const [title, description] = labels[name];
                return (
                  <button
                    key={name}
                    className="preset-option"
                    aria-pressed={theme.preset === name}
                    onClick={() => setTheme(variant)}
                  >
                    <PresetPlot theme={variant} />
                    <strong>{tr(title)}</strong>
                    <small>{tr(description)}</small>
                    {theme.preset === name && <Icon name="check" strokeWidth="2.6" />}
                  </button>
                );
              })}
            </div>
            <Button
              variant="ghost"
              onClick={() =>
                setTheme({ ...presetTheme(theme.preset, theme.mode), runColors: theme.runColors })
              }
            >
              {tr('重置为当前预设')}
            </Button>
          </Card>
          {Object.entries(colorGroups).map(([group, keys]) => (
            <Card className="settings-section" key={group}>
              <div className="settings-heading">
                <h2>{tr(group)}</h2>
                {keys.includes('chart-1') && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const colors = { ...theme.colors };
                      accessiblePalette[theme.mode].forEach((c, i) => (colors[`chart-${i + 1}`] = c));
                      setTheme({ ...theme, colors });
                    }}
                  >
                    {tr('色盲友好调色板')}
                  </Button>
                )}
              </div>
              <div className="token-grid">
                {keys.map((key) => (
                  <label className="color-token" key={key}>
                    <input
                      type="color"
                      aria-label={tr('颜色 {0}', { 0: key })}
                      value={theme.colors[key]}
                      onChange={(e) => setToken(key, e.target.value)}
                    />
                    <span>
                      <code>--{key}</code>
                      <small>{theme.colors[key]}</small>
                    </span>
                  </label>
                ))}
              </div>
            </Card>
          ))}
          <Card className="settings-section">
            <h2>{tr('固定Run颜色')}</h2>
            <p>{tr('默认由Run ID稳定映射到调色板，覆盖色在所有页面生效。')}</p>
            <div className="run-color-editor">
              <select
                aria-label={tr('选择Run颜色')}
                value={chosen}
                onChange={(e) => setPicked(e.target.value)}
              >
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {privateText(run.server)} / {privateText(run.name)}
                  </option>
                ))}
              </select>
              {chosen && (
                <>
                  <input
                    type="color"
                    aria-label={tr('Run覆盖颜色')}
                    value={runPaint(chosen)}
                    onChange={(e) => setRunPaint(chosen, e.target.value)}
                  />
                  <Button variant="ghost" onClick={() => setRunPaint(chosen, null)}>
                    {tr('恢复自动配色')}
                  </Button>
                </>
              )}
            </div>
          </Card>
        </div>
        <aside className="appearance-preview">
          <Card className="settings-section">
            <h2>{tr('实时预览')}</h2>
            <p>
              {tr(labels[theme.preset][0])} · {tr(theme.mode === 'dark' ? '深色' : '亮色')}
            </p>
            <div className="preview-reading mono">
              12,500 <small>/ 20,000</small>
            </div>
            <div className="meter progress-meter">
              <span style={{ width: '62.5%' }} />
            </div>
            <div className="preview-statuses">
              {['running', 'stalled', 'finished', 'offline'].map((state) => (
                <StatusChip key={state} state={state} />
              ))}
            </div>
            <h3>{tr('实验曲线')}</h3>
            <div className="palette-preview" aria-hidden="true">
              {Array.from({ length: 8 }, (_, i) => (
                <i key={i} style={{ background: theme.colors[`chart-${i + 1}`] }} />
              ))}
            </div>
            <h3>{tr('等级分布')}</h3>
            <div className="level-preview" aria-hidden="true">
              {[20, 34, 25, 42, 57, 39, 68, 52, 62, 44].map((height, i) => (
                <span key={i}>
                  <i style={{ height, background: levelColor(theme, i) }} />
                  {i}
                </span>
              ))}
            </div>
          </Card>
          <Card className="settings-section contrast-panel" role="status">
            <h2>{tr('对比度检查')}</h2>
            {warnings.length ? (
              <>
                <p>{tr('部分文字配色低于WCAG AA的4.5:1，仍可继续使用。')}</p>
                <ul>
                  {warnings.map((w) => (
                    <li key={w.fg + w.bg}>
                      <code>
                        {w.fg} / {w.bg}
                      </code>
                      <strong>{w.ratio.toFixed(2)}:1</strong>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{tr('检查的文字与背景组合均达到4.5:1。')}</p>
            )}
          </Card>
          {message && <p role="status">{tr(message)}</p>}
        </aside>
      </div>
    </section>
  );
}
