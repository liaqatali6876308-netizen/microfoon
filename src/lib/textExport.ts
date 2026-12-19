import { sanitizeFilename } from './format';
import { triggerBlobDownload } from './wav';

export interface TranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
}

function defaultFileStamp(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export function resolveTextFilename(customTitle: string, ts = Date.now()): string {
  const trimmed = customTitle.trim();
  if (trimmed) return sanitizeFilename(trimmed);
  return `urdu-text-${defaultFileStamp(ts)}`;
}

function formatSrtTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3600000);
  const minutes = Math.floor((safe % 3600000) / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(
    2,
    '0'
  )}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadTxtFile(title: string, content: string, ts = Date.now()): void {
  const filename = `${resolveTextFilename(title, ts)}.txt`;
  // UTF-8 BOM guarantees proper Urdu rendering in Windows Notepad, Android, and desktop editors
  const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

export function downloadDocFile(
  title: string,
  content: string,
  dir: 'rtl' | 'ltr' = 'rtl',
  ts = Date.now()
): void {
  const filename = `${resolveTextFilename(title, ts)}.doc`;
  const heading = title.trim() || 'فیلڈ مائیک تحریر';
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
    font-family: "Noto Naskh Arabic", "Vazirmatn", "Segoe UI", Tahoma, Arial, sans-serif;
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
  p {
    margin: 0 0 8pt 0;
  }
</style>
</head>
<body>
  <h1>${escapeHtml(heading)}</h1>
  ${paragraphs}
</body>
</html>`;

  const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

export function downloadSrtFile(
  title: string,
  segments: TranscriptSegment[],
  fallbackText: string,
  ts = Date.now()
): void {
  const filename = `${resolveTextFilename(title, ts)}.srt`;
  let list = segments.filter((s) => s.text.trim().length > 0);

  if (list.length === 0) {
    const lines = fallbackText
      .split(/\r?\n|۔/)
      .map((l) => l.trim())
      .filter(Boolean);
    list = lines.map((line, i) => ({
      startMs: i * 4000,
      endMs: (i + 1) * 4000,
      text: line,
    }));
  }

  const srt = list
    .map(
      (seg, i) =>
        `${i + 1}\n${formatSrtTime(seg.startMs)} --> ${formatSrtTime(
          Math.max(seg.startMs + 800, seg.endMs)
        )}\n${seg.text.trim()}`
    )
    .join('\n\n');

  const blob = new Blob(['\uFEFF' + srt], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}
