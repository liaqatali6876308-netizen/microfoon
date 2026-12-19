import { sanitizeFilename } from './format';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function defaultStamp(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function resolveName(title: string, ts: number): string {
  const trimmed = title.trim();
  if (trimmed) return sanitizeFilename(trimmed);
  return `urdu-text-${defaultStamp(ts)}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadTxtFile(title: string, content: string, ts = Date.now()): void {
  const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${resolveName(title, ts)}.txt`);
}

export function downloadDocFile(
  title: string,
  content: string,
  dir: 'rtl' | 'ltr' = 'rtl',
  ts = Date.now()
): void {
  const heading = title.trim() || 'اردو تحریر';
  const paragraphs = content
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p>&nbsp;</p>'))
    .join('\n');

  const html = `<!doctype html>
<html lang="${dir === 'rtl' ? 'ur' : 'en'}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(heading)}</title>
<style>
  body {
    font-family: "Vazirmatn", "Segoe UI", Tahoma, Arial, sans-serif;
    direction: ${dir};
    text-align: ${dir === 'rtl' ? 'right' : 'left'};
    line-height: 1.9;
    font-size: 13pt;
    color: #111827;
    margin: 2cm;
  }
  h1 {
    font-size: 18pt;
    margin-bottom: 12pt;
    border-bottom: 1px solid #d1d5db;
    padding-bottom: 6pt;
  }
  p { margin: 0 0 8pt 0; }
</style>
</head>
<body>
  <h1>${escapeHtml(heading)}</h1>
  ${paragraphs}
</body>
</html>`;

  const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' });
  triggerDownload(blob, `${resolveName(title, ts)}.doc`);
}
