import { formatBytes, formatDurationCompact, formatTimestamp, shortFormatLabel } from './format';
import type { RecordingMarker, RecordingMeta } from '../types/audio';

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below for restricted iframes / WebViews
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatMarkersForCopy(markers: RecordingMarker[]): string {
  if (markers.length === 0) return '';
  return markers
    .map((m) => `${formatDurationCompact(m.timeMs)} — ${m.label}`)
    .join('\n');
}

export function formatRecordingForCopy(rec: RecordingMeta): string {
  const lines = [
    `عنوان: ${rec.title}`,
    `تاریخ: ${formatTimestamp(rec.createdAt)}`,
    `دورانیہ: ${formatDurationCompact(rec.durationMs)}`,
    `فارمیٹ: ${shortFormatLabel(rec.mimeType)} · سائز: ${formatBytes(rec.sizeBytes)}`,
  ];

  if (rec.notes && rec.notes.trim()) {
    lines.push('');
    lines.push('نوٹس / تحریر:');
    lines.push(rec.notes.trim());
  }

  if (rec.markers.length > 0) {
    lines.push('');
    lines.push('ٹائم مارکرز:');
    lines.push(formatMarkersForCopy(rec.markers));
  }

  return lines.join('\n');
}

export function formatLibraryForCopy(recordings: RecordingMeta[]): string {
  if (recordings.length === 0) return 'ابھی کوئی ریکارڈنگ موجود نہیں ہے۔';
  return recordings.map((rec) => formatRecordingForCopy(rec)).join('\n\n──────────\n\n');
}
