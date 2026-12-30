import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Run } from '@/lib/api';
import { useData } from '@/lib/data';
import { date } from '@/lib/display';
import { translate as tr, useLanguage, type Language } from '@/lib/i18n';
import { privateText, registerConfigIdentities, privateValue as value } from '@/lib/privacy';
import { useEffect, useRef, useState } from 'react';
import { configHelp, isDistillation, rewardRows } from './config-help';
import { RunHeader } from './RunHeader';

export type Snapshot = {
  version: number;
  created_at: number;
  checked_at: number;
  files: {
    path: string;
    size: number;
    raw?: string;
    flat?: Record<string, unknown>;
    summary_only?: boolean;
    reason?: string;
    error?: string;
    raw_redacted?: boolean;
  }[];
  flat: Record<string, unknown>;
  sources?: Record<string, string>;
  cmdline: string | null;
  git: { commit?: string; branch?: string; title?: string; dirty_files?: number };
  resume: Record<string, unknown>;
  seed: Record<string, unknown>;
  environment: Record<string, unknown>;
  omitted_files?: number;
};
type History = {
  versions: { version: number; created_at: number; checked_at: number }[];
  current: Snapshot | null;
  note: { text: string; tags: string[] };
};
async function copy(text: string) {
  await navigator.clipboard.writeText(privateText(text));
}

export default function RunConfiguration({ run }: { run: Run }) {
  const language = useLanguage();
  const [version, setVersion] = useState('latest');
  const [fileIndex, setFile] = useState(0),
    [raw, setRaw] = useState(false),
    [search, setSearch] = useState(''),
    [message, setMessage] = useState('');
  const [note, setNote] = useState(run.note?.text || ''),
    [tags, setTags] = useState(run.note?.tags.join(', ') || '');
  const noteEdited = useRef(false);
  const endpoint = '/api/runs/' + run.id + '/config';
  const { data: history, error: historyError } = useData<History>(
    version === 'latest' ? endpoint : endpoint + '?version=' + version,
    JSON.stringify([run.config_version, run.config_checked_at, run.note]),
  );
  const active = history?.current;
  const { data: before, error: priorError } = useData<History>(
    active && active.version > 1 ? endpoint + '?version=' + (active.version - 1) : '',
  );
  const prior = before?.current;
  useEffect(() => {
    if (!history) return;
    if (active)
      registerConfigIdentities(
        Object.fromEntries(
          [active.flat, active.environment, ...active.files.map((file) => file.flat || {})].flatMap(
            (fields, i) => Object.entries(fields).map(([key, v]) => [i + '.' + key, v]),
          ),
        ),
      );
    if (!noteEdited.current) {
      setNote(history.note.text);
      setTags(history.note.tags.join(', '));
    }
  }, [history, active]);
  const current = history?.current,
    file = current?.files[Math.min(fileIndex, (current?.files.length || 1) - 1)];
  const previous = prior?.files.find((f) => f.path === file?.path)?.flat || {};
  const flat = file?.flat || {};
  const keys = [...new Set([...Object.keys(flat), ...Object.keys(previous)])];
  const sections = new Map<string, string[]>();
  keys
    .filter((key) => {
      const help = configHelp(key, language);
      return privateText(key + ' ' + value(flat[key], key) + ' ' + help.label + ' ' + help.description)
        .toLowerCase()
        .includes(search.toLowerCase());
    })
    .forEach((key) => {
      const section = key.split('.')[0];
      sections.set(section, [...(sections.get(section) || []), key]);
    });
  const changeCount =
    current && prior
      ? [...new Set([...Object.keys(current.flat), ...Object.keys(prior.flat)])].filter(
          (key) =>
            JSON.stringify(current.flat[key]) !== JSON.stringify(prior.flat[key]) ||
            key in current.flat !== key in prior.flat,
        ).length
      : 0;
  async function save() {
    try {
      const response = await fetch(`/api/runs/${run.id}/note`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: note,
          tags: tags
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        }),
      });
      if (!response.ok) throw Error(await response.text());
      noteEdited.current = false;
      setMessage(tr('备注已保存'));
      window.dispatchEvent(new Event('tm-run-note'));
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function copied(text: string) {
    try {
      await copy(text);
      setMessage(tr('已复制'));
    } catch {
      setMessage(tr('复制失败，请手动选择'));
    }
  }
  const info = (items: Record<string, unknown>) =>
    Object.entries(items || {}).map(([key, v]) => (
      <div key={key}>
        <span>{privateText(key)}</span>
        <code>{value(v, key)}</code>
      </div>
    ));
  return (
    <>
      <RunHeader run={run} />
      {(historyError || priorError) && <p role="alert">{privateText(historyError || priorError)}</p>}
      <div className="config-page">
        <div className="config-toolbar">
          <label>
            {tr('配置版本')}{' '}
            <select
              aria-label={tr('配置版本')}
              value={version}
              onChange={(e) => {
                setVersion(e.target.value);
                setFile(0);
              }}
            >
              <option value="latest">{tr('当前版本')}</option>
              {history?.versions.map((item) => (
                <option key={item.version} value={String(item.version)}>
                  v{item.version} · {date(item.created_at)}
                </option>
              ))}
            </select>
          </label>
          <span>
            {current ? `v${current.version} · ` : ''}
            {tr('最近检查')} {current ? date(current.checked_at) : '—'}
            {prior && (
              <>
                {' '}
                · {tr('相对上一版本变化')} {changeCount} {tr('项')}
              </>
            )}
          </span>
        </div>
        {!current ? (
          <Card className="settings-section">{tr('尚未采集配置；首次采集或远端恢复连接后自动更新。')}</Card>
        ) : (
          <>
            <div className="config-summary-grid">
              <Card className="config-summary command">
                <h2>{tr('启动命令')}</h2>
                <pre>{privateText(current.cmdline) || tr('未获取')}</pre>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!current.cmdline}
                  onClick={() => copied(current.cmdline || '')}
                >
                  {tr('复制命令')}
                </Button>
              </Card>
              <Card className="config-summary">
                <h2>Git</h2>
                <strong className="mono">{privateText(current.git?.commit?.slice(0, 12) || '—')}</strong>
                <p>
                  {privateText(current.git?.branch || '')} · {tr('未提交文件')}{' '}
                  {current.git?.dirty_files ?? '—'}
                </p>
                <p>{privateText(current.git?.title || '')}</p>
              </Card>
              <Card className="config-summary">
                <h2>{tr('续训来源')}</h2>
                <div className="config-kv">{info(current.resume)}</div>
                {!Object.keys(current.resume || {}).length && '—'}
              </Card>
              <Card className="config-summary">
                <h2>Seed / {tr('环境快照')}</h2>
                <div className="config-kv">{info({ ...current.seed, ...current.environment })}</div>
              </Card>
            </div>
            <RewardConfiguration snapshot={current} />
            <Card className="config-files">
              <div className="config-toolbar">
                <input
                  type="search"
                  aria-label={tr('搜索配置')}
                  placeholder={tr('搜索配置键、值或中文说明')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="config-view-toggle">
                  <Button size="sm" variant={!raw ? 'default' : 'outline'} onClick={() => setRaw(false)}>
                    {tr('解析')}
                  </Button>
                  <Button size="sm" variant={raw ? 'default' : 'outline'} onClick={() => setRaw(true)}>
                    {tr('原文')}
                  </Button>
                </div>
              </div>
              <nav className="config-file-tabs" aria-label={tr('配置文件')}>
                {current.files.map((item, i) => (
                  <button
                    key={item.path}
                    className={i === fileIndex ? 'active' : ''}
                    onClick={() => setFile(i)}
                    title={privateText(item.path)}
                  >
                    {privateText(item.path)}
                  </button>
                ))}
              </nav>
              {!file ? (
                <p>{tr('未发现配置文件；可在监控配置中指定 config_files。')}</p>
              ) : (
                <>
                  <p className="source-note">
                    {privateText(file.path)} · {(file.size / 1024).toFixed(1)} KiB
                    {file.summary_only && (
                      <>
                        {' '}
                        · {tr('仅摘要')}：{privateText(file.reason)}
                      </>
                    )}
                    {file.error && (
                      <>
                        {' '}
                        · {tr('解析失败，保留安全原文')}：{privateText(file.error)}
                      </>
                    )}
                  </p>
                  {raw && file.raw_redacted && (
                    <p className="source-note">{tr('原文已安全处理（脱敏或结构限额），未保存敏感明文。')}</p>
                  )}
                  {raw ? (
                    <pre className="config-raw">{privateText(file.raw) || tr('仅摘要，未读取原文')}</pre>
                  ) : (
                    <div className="config-tree">
                      {[...sections].map(([section, members]) => (
                        <details key={section} open={!!search}>
                          <summary>
                            {privateText(section)}{' '}
                            <span>
                              {members.length} {tr('项')}
                            </span>
                          </summary>
                          <table>
                            <thead>
                              <tr>
                                <th>{tr('配置键')}</th>
                                <th>{tr('配置值')}</th>
                                <th>{tr('参数说明')}</th>
                                <th>{tr('操作')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {members.map((key) => {
                                const changed =
                                  !!prior &&
                                  (JSON.stringify(flat[key]) !== JSON.stringify(previous[key]) ||
                                    key in flat !== key in previous);
                                return (
                                  <tr key={key} className={changed ? 'config-changed' : ''}>
                                    <th>
                                      {privateText(key)}
                                      {changed && <small>{tr('已变化')}</small>}
                                    </th>
                                    <td>
                                      <code>{key in flat ? value(flat[key], key) : tr('缺失')}</code>
                                    </td>
                                    <td className="config-description">
                                      <Explanation name={key} language={language} />
                                    </td>
                                    <td className="config-copy">
                                      <Button variant="ghost" size="sm" onClick={() => copied(key)}>
                                        {tr('复制键')}
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => copied(value(flat[key], key))}
                                      >
                                        {tr('复制值')}
                                      </Button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </details>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!!current.omitted_files && <p>{tr('已达到配置探测上限，额外匹配未继续枚举。')}</p>}
            </Card>
          </>
        )}
        <Card className="config-note-editor">
          <h2>{tr('本地备注')}</h2>
          <label>
            {tr('备注')}
            <input
              aria-label={tr('备注')}
              maxLength={500}
              value={privateText(note)}
              onChange={(e) => {
                noteEdited.current = true;
                setNote(e.target.value);
              }}
            />
          </label>
          <label>
            {tr('标签（逗号分隔）')}
            <input
              aria-label={tr('标签（逗号分隔）')}
              value={privateText(tags)}
              onChange={(e) => {
                noteEdited.current = true;
                setTags(e.target.value);
              }}
            />
          </label>
          <Button onClick={save}>{tr('保存备注')}</Button>
          <small>{tr('仅保存到监控器本地数据库，不修改训练文件。')}</small>
        </Card>
        {message && <p role="status">{privateText(message)}</p>}
      </div>
    </>
  );
}

function Explanation({ name, language }: { name: string; language: Language }) {
  const help = configHelp(name, language);
  return (
    <div className={`config-explanation ${help.known ? '' : 'is-unknown'}`}>
      <strong>{privateText(help.label)}</strong>
      <p>{privateText(help.description)}</p>
      {help.source && (
        <span>
          {tr('说明依据')}：{privateText(help.source)}
        </span>
      )}
    </div>
  );
}

function RewardConfiguration({ snapshot }: { snapshot: Snapshot }) {
  const language = useLanguage(),
    rows = rewardRows(snapshot.flat);
  return (
    <Card className="config-rewards">
      <h2>
        {tr('奖励函数配置')}{' '}
        <small>
          {rows.length} {tr('项')}
        </small>
      </h2>
      <p className="source-note">
        {tr(
          '权重乘以原始奖励项；正负方向还取决于函数值，0表示该项直接加权贡献为0。不能跨函数直接比较权重大小，实际贡献还受dt、门控和裁剪影响。',
        )}
      </p>
      {isDistillation(snapshot.flat) && (
        <p className="config-objective-note">
          {tr(
            '当前算法为蒸馏或监督训练：环境奖励记录不等于实际优化目标，请同时查看动作、潜变量等监督损失配置。',
          )}
        </p>
      )}
      {!rows.length ? (
        <p>{tr('此快照未保存可识别的奖励权重，不代表没有奖励；可用config_files补充实际保存的奖励配置。')}</p>
      ) : (
        <div className="config-reward-scroll">
          <table>
            <thead>
              <tr>
                <th>{tr('奖励项')}</th>
                <th>{tr('记录权重')}</th>
                <th>{tr('作用与生效条件')}</th>
                <th>{tr('记录来源')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name} data-reward-key={row.name}>
                  <th>
                    <code>{privateText(row.name)}</code>
                  </th>
                  <td>
                    <code>{value(row.weight)}</code>
                  </td>
                  <td>
                    <Explanation name={row.key} language={language} />
                  </td>
                  <td>
                    {privateText(snapshot.sources?.[row.key] || tr('未记录来源'))}
                    <small>
                      <code>{privateText(row.key)}</code>
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
