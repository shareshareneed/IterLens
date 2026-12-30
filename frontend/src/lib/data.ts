import { useRead } from './useRead';
import { get } from './api';
import { privateText } from './privacy';

export function useData<T>(url: string, version?: number | string) {
  const result = useRead<T>(url, version, async (signal) => ({ data: await get<T>(url, signal) }));
  return { ...result, error: result.error && privateText(result.error) };
}

export function download(name: string, content: string, kind = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: kind + ';charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function csv(rows: unknown[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const text =
              typeof value === 'number' ? String(value) : privateText(value).replace(/^(?=\s*[=+@-])/, "'");
            return '"' + text.replace(/"/g, '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
