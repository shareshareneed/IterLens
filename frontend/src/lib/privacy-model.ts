/** Presentation redaction only. It does not secure API responses or change source identities. */
export function identityCode(value: string) {
  let hash = 2166136261;
  for (const c of value) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16).slice(0, 5);
}
export function maskIP(value: string) {
  return value
    .replace(/\b(?:[a-f0-9]{0,4}:){2,}[a-f0-9]{0,4}\b/gi, (ip) => {
      try {
        new URL(`http://[${ip}]/`);
        return 'ip-***';
      } catch {
        return ip;
      }
    })
    .replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, (s, a, b, c, d) =>
      [a, b, c, d].every((x) => +x <= 255) ? `${a}.${b}.***.**` : s,
    );
}
export function maskPath(value: string) {
  if (/^\/(?:api|guide|docs)(?:\/|$|[?#])/.test(value)) return value;
  const parts = value.split('/').filter(Boolean);
  if (!parts.length) return '/';
  if ((parts[0] === '***' && parts.length <= 3) || (parts[1] === '***' && parts.length <= 4)) return value;
  if (parts[0] === 'home' && parts.length > 1) parts[1] = '***';
  const prefix =
    parts.length > 2 &&
    ['root', 'home', 'data', 'data2', 'data3', 'srv', 'opt', 'tmp', 'mnt', 'var'].includes(parts[0])
      ? '/' + parts[0]
      : '';
  const tail = parts.slice(Math.max(prefix ? 1 : 0, parts.length - 2));
  return `${prefix}/***/${tail.join('/')}`;
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function makeRedactor(hosts: string[], paths: string[] = [], users: string[] = []) {
  const secrets = [...new Set(hosts.filter((x) => x && x !== 'local'))].sort((a, b) => b.length - a.length);
  const hostPattern = secrets.length ? new RegExp(secrets.map(escape).join('|'), 'g') : null;
  const names = [...new Set(users.filter(Boolean))];
  const userPattern = names.length
    ? new RegExp(`(?<![\\w/])(?:${names.map(escape).join('|')})(?![\\w])`, 'g')
    : null;
  const knownPaths = [...new Set(paths.filter((x) => x.startsWith('/')))].sort((a, b) => b.length - a.length);
  return function redact(input: string): string {
    let value = String(input);
    if (value.includes('/'))
      for (const path of knownPaths) if (value.includes(path)) value = value.split(path).join(maskPath(path));
    if (hostPattern)
      value = value.replace(hostPattern, (s) =>
        /^\d+\.\d+\.\d+\.\d+$/.test(s) ? maskIP(s) : `host-***-${identityCode(s)}`,
      );
    value = value.replace(/\b(?:https?|ssh):\/\/[^\s<>"'`]+/g, (url) => {
      try {
        const u = new URL(url);
        return `${u.protocol}//${u.hostname.includes('***') ? u.hostname : maskIP(u.hostname) !== u.hostname ? maskIP(u.hostname) : 'host-***-' + identityCode(u.hostname)}${u.port ? ':' + u.port : ''}${u.pathname === '/' ? '' : maskPath(u.pathname)}${u.search ? '?***' : ''}${u.hash ? '#***' : ''}`;
      } catch {
        return '[***]';
      }
    });
    value = value.replace(
      /[\w.+-]+@([\w.-]+)/g,
      (_s, host) => `***@${maskIP(host) !== host ? maskIP(host) : 'host-***-' + identityCode(host)}`,
    );
    if (userPattern) value = value.replace(userPattern, '***');
    value = maskIP(value);
    value = value.replace(/\b(?=[a-z0-9.-]*[a-z])(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi, (host) =>
      /\.(?:com|net|org|cn|io|ai|dev|cloud|edu|gov|local|internal)$/i.test(host)
        ? `host-***-${identityCode(host)}`
        : host,
    );
    value = value.replace(/(?<![\w/*.-])\/(?![/*#])[^\s<>"'`,;()\[\]{}]+/g, (path) => maskPath(path));
    return value;
  };
}
export function redactDeep(value: unknown, redact: (text: string) => string, field = ''): unknown {
  if (typeof value === 'string')
    return /(?:^|_)(?:user|username|owner|hostname|host|ip|address)$/i.test(field.split(/[./]/).pop() || '')
      ? maskIP(value) !== value
        ? maskIP(value)
        : '***'
      : redact(value);
  if (Array.isArray(value)) return value.map((x) => redactDeep(x, redact, field));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [redact(k), redactDeep(v, redact, k)]));
  return value;
}
