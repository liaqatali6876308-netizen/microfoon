import {
  AlertCircle,
  BookmarkPlus,
  Copy,
  CornerDownLeft,
  Download,
  FileText,
  Mic,
  MicOff,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSpeechToText } from '../hooks/useSpeechToText';
import { copyText } from '../lib/copy';
import { formatTimestamp } from '../lib/format';
import {
  downloadDocFile,
  downloadSrtFile,
  downloadTxtFile,
  type TranscriptSegment,
} from '../lib/textExport';

interface SavedVoiceNote {
  id: string;
  title?: string;
  text: string;
  lang: string;
  createdAt: number;
}

const DRAFT_KEY = 'fieldmic_voice_draft_v1';
const TITLE_KEY = 'fieldmic_voice_title_v1';
const SAVED_NOTES_KEY = 'fieldmic_voice_notes_v1';
const LANG_KEY = 'fieldmic_voice_lang_v1';

const LANGUAGES = [
  { code: 'ur-PK', label: 'اردو (پاکستان)', dir: 'rtl' as const },
  { code: 'ur-IN', label: 'اردو (بھارت)', dir: 'rtl' as const },
  { code: 'hi-IN', label: 'ہندی', dir: 'ltr' as const },
  { code: 'en-US', label: 'انگریزی', dir: 'ltr' as const },
];

const URDU_PUNCTUATION = [
  { label: '۔', insert: '۔ ' },
  { label: '،', insert: '، ' },
  { label: '؟', insert: '؟ ' },
  { label: '!', insert: '! ' },
  { label: '—', insert: ' — ' },
];

function loadSavedNotes(): SavedVoiceNote[] {
  try {
    const raw = localStorage.getItem(SAVED_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedVoiceNote[]) : [];
  } catch {
    return [];
  }
}

interface VoiceTypingViewProps {
  onNotify: (msg: string) => void;
}

export const VoiceTypingView: React.FC<VoiceTypingViewProps> = ({ onNotify }) => {
  const [lang, setLang] = useState<string>(() => {
    try {
      return localStorage.getItem(LANG_KEY) || 'ur-PK';
    } catch {
      return 'ur-PK';
    }
  });
  const [fileTitle, setFileTitle] = useState<string>(() => {
    try {
      return localStorage.getItem(TITLE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [text, setText] = useState<string>(() => {
    try {
      return localStorage.getItem(DRAFT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [savedNotes, setSavedNotes] = useState<SavedVoiceNote[]>(loadSavedNotes);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Track real speech timestamps for timed .srt subtitle exports
  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const sessionStartRef = useRef<number | null>(null);
  const lastChunkEndRef = useRef<number>(0);

  const activeLang = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

  const appendFinalChunk = useCallback((chunk: string) => {
    const now = performance.now();
    if (sessionStartRef.current === null) {
      sessionStartRef.current = now;
      lastChunkEndRef.current = 0;
    }
    const endMs = Math.max(lastChunkEndRef.current + 900, Math.round(now - sessionStartRef.current));
    segmentsRef.current.push({
      startMs: lastChunkEndRef.current,
      endMs,
      text: chunk,
    });
    lastChunkEndRef.current = endMs;

    setText((prev) => {
      if (!prev) return chunk;
      const needsSpace = !/[\s\n]$/.test(prev);
      return `${prev}${needsSpace ? ' ' : ''}${chunk}`;
    });
  }, []);

  const speech = useSpeechToText({ lang, onFinalText: appendFinalChunk });

  useEffect(() => {
    if (speech.isListening && sessionStartRef.current === null) {
      sessionStartRef.current = performance.now();
      lastChunkEndRef.current = 0;
    }
  }, [speech.isListening]);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, text);
    } catch {
      // Ignore quota errors
    }
  }, [text]);

  useEffect(() => {
    try {
      localStorage.setItem(TITLE_KEY, fileTitle);
    } catch {
      // Ignore storage errors
    }
  }, [fileTitle]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_NOTES_KEY, JSON.stringify(savedNotes));
    } catch {
      // Ignore storage errors
    }
  }, [savedNotes]);

  const fullText = useMemo(() => {
    if (!speech.interimText) return text;
    if (!text) return speech.interimText;
    const needsSpace = !/[\s\n]$/.test(text);
    return `${text}${needsSpace ? ' ' : ''}${speech.interimText}`;
  }, [text, speech.interimText]);

  const wordCount = useMemo(() => {
    const trimmed = fullText.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [fullText]);

  const charCount = fullText.length;

  const handleInsert = (token: string) => {
    setText((prev) => `${prev}${token}`);
  };

  const handleCopy = async (content = fullText) => {
    const trimmed = content.trim();
    if (!trimmed) {
      onNotify('کاپی کرنے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    const ok = await copyText(trimmed);
    onNotify(ok ? 'تحریر کاپی ہو گئی۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleSaveNote = () => {
    const trimmed = fullText.trim();
    if (!trimmed) {
      onNotify('محفوظ کرنے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    const note: SavedVoiceNote = {
      id: `vt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: fileTitle.trim() || undefined,
      text: trimmed,
      lang,
      createdAt: Date.now(),
    };
    setSavedNotes((prev) => [note, ...prev]);
    onNotify('تحریر محفوظ ہو گئی۔');
  };

  const handleExportTxt = (content = fullText, title = fileTitle, ts = Date.now()) => {
    const trimmed = content.trim();
    if (!trimmed) {
      onNotify('فائل بنانے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    downloadTxtFile(title, trimmed, ts);
    onNotify('TXT ٹیکسٹ فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleExportDoc = (content = fullText, title = fileTitle, ts = Date.now()) => {
    const trimmed = content.trim();
    if (!trimmed) {
      onNotify('فائل بنانے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    downloadDocFile(title, trimmed, activeLang.dir, ts);
    onNotify('Word (.doc) فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleExportSrt = () => {
    const trimmed = fullText.trim();
    if (!trimmed) {
      onNotify('فائل بنانے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    downloadSrtFile(fileTitle, segmentsRef.current, trimmed);
    onNotify('SRT سب ٹائٹل فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleExportAllNotes = () => {
    if (savedNotes.length === 0) return;
    const combined = savedNotes
      .map((n, i) => {
        const heading = n.title?.trim() || `تحریر ${i + 1}`;
        return `${heading}\n${formatTimestamp(n.createdAt)}\n\n${n.text}`;
      })
      .join('\n\n──────────\n\n');
    downloadTxtFile('تمام-تحریریں', combined);
    onNotify('تمام تحریروں کی فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleShare = async () => {
    const trimmed = fullText.trim();
    if (!trimmed) {
      onNotify('شیئر کرنے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({
          title: fileTitle.trim() || 'فیلڈ مائیک تحریر',
          text: trimmed,
        });
      } else {
        await handleCopy(trimmed);
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const handleClear = () => {
    setText('');
    setFileTitle('');
    segmentsRef.current = [];
    sessionStartRef.current = null;
    lastChunkEndRef.current = 0;
    setConfirmClear(false);
    onNotify('تحریر صاف کر دی گئی۔');
  };

  const handleDeleteNote = (id: string) => {
    setSavedNotes((prev) => prev.filter((n) => n.id !== id));
    setConfirmDeleteId(null);
    onNotify('تحریر حذف کر دی گئی۔');
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Main Urdu Voice Typing Workspace */}
      <section className="space-y-5 rounded-xl border border-[#262B36] bg-[#13161C] p-5 sm:p-8 lg:col-span-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              آواز سے لکھیں
            </h1>
            <p className="mt-1 text-sm text-[#94A3B8]">
              بول کر اردو تحریر بنائیں اور ایک کلک میں TXT، Word یا SRT ٹیکسٹ فائل ڈاؤن لوڈ کریں۔
            </p>
          </div>

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="بولنے کی زبان منتخب کریں"
            className="min-h-[42px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 text-sm text-[#F1F5F9] focus:border-[#F59E0B] focus:outline-none"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        {/* Status / error banner */}
        {speech.errorMessage && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed">{speech.errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={speech.clearError}
              aria-label="پیغام بند کریں"
              className="text-[#FCA5A5] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {!speech.isSupported && !speech.errorMessage && (
          <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-sm text-[#FEF3C7]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span>
              اس براؤزر میں آواز سے لکھنے کی سہولت دستیاب نہیں۔ بہترین نتائج کے لیے Google Chrome یا Microsoft Edge استعمال کریں۔
            </span>
          </div>
        )}

        {/* Primary dictation button */}
        <div className="flex flex-col items-center justify-between gap-4 rounded-lg border border-[#262B36] bg-[#0B0D11] p-4 sm:flex-row">
          <div className="text-center sm:text-right">
            <div
              className={`text-sm font-semibold ${
                speech.isListening
                  ? speech.isReconnecting
                    ? 'text-[#F59E0B]'
                    : 'text-[#EF4444]'
                  : 'text-[#F1F5F9]'
              }`}
            >
              {speech.isListening
                ? speech.isReconnecting
                  ? '● مائیک آن ہے — دوبارہ جڑ رہا ہے...'
                  : '● مائیک مسلسل آن ہے — بولتے جائیں'
                : 'تیار · ایک کلک کریں، اپنی مرضی سے بند کریں'}
            </div>
            <div className="mt-0.5 text-xs text-[#94A3B8]">
              {speech.isListening
                ? 'مائیکروفون خود بخود بند نہیں ہوگا۔ جب مکمل ہو جائے تو روکیں دبائیں۔'
                : 'ایک بار شروع کرنے پر مائیک بند ہونے تک مسلسل چلتا رہے گا۔'}
            </div>
          </div>

          <button
            type="button"
            onClick={speech.toggle}
            disabled={!speech.isSupported}
            className={`inline-flex min-h-[52px] min-w-[190px] items-center justify-center gap-2.5 rounded-lg px-6 py-3 text-sm font-semibold transition-all duration-150 active:scale-[0.98] disabled:opacity-50 whitespace-nowrap shrink-0 ${
              speech.isListening
                ? 'bg-[#EF4444] text-white hover:bg-[#F87171]'
                : 'bg-[#F59E0B] text-[#0B0D11] hover:bg-[#FBBF24]'
            }`}
          >
            {speech.isListening ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{speech.isListening ? 'روکیں' : 'بولنا شروع کریں'}</span>
          </button>
        </div>

        {/* File name input */}
        <div className="space-y-1.5">
          <label htmlFor="voice-file-title" className="block text-xs font-medium text-[#94A3B8]">
            فائل کا نام (اختیاری)
          </label>
          <input
            id="voice-file-title"
            type="text"
            value={fileTitle}
            onChange={(e) => setFileTitle(e.target.value)}
            placeholder="مثلاً: میٹنگ نوٹس، لیکچر 1، خط..."
            className="w-full min-h-[42px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#F59E0B] focus:outline-none"
          />
        </div>

        {/* Live editable transcript box */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>تحریر (کاپی یا ترمیم کریں)</span>
            <span className="tabular-nums">
              {wordCount} الفاظ · {charCount} حروف
            </span>
          </div>

          <textarea
            dir={activeLang.dir}
            value={fullText}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            placeholder={
              activeLang.dir === 'rtl'
                ? 'یہاں آپ کی بولی ہوئی اردو تحریر نظر آئے گی... آپ خود بھی لکھ یا ترمیم کر سکتے ہیں۔'
                : 'Your spoken text will appear here...'
            }
            className="w-full rounded-lg border border-[#262B36] bg-[#0B0D11] p-4 text-base leading-[1.9] text-[#F1F5F9] placeholder-[#64748B] focus:border-[#F59E0B] focus:outline-none"
          />

          {speech.interimText && (
            <p className="text-xs text-[#F59E0B]">
              لکھا جا رہا ہے: <span className="text-[#FEF3C7]">{speech.interimText}</span>
            </p>
          )}
        </div>

        {/* Quick punctuation buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#64748B] ml-1">رموز:</span>
          {URDU_PUNCTUATION.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => handleInsert(p.insert)}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border border-[#262B36] bg-[#0F1217] px-3 text-sm font-semibold text-[#F1F5F9] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleInsert('\n')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#0F1217] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#F59E0B] hover:text-[#F1F5F9]"
          >
            <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>نئی سطر</span>
          </button>
        </div>

        {/* Text file export strip */}
        <div className="space-y-2.5 border-t border-[#262B36] pt-5">
          <span className="block text-xs font-medium text-[#94A3B8]">
            ٹیکسٹ فائل بنائیں اور ڈاؤن لوڈ کریں
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => handleExportTxt()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md bg-[#F59E0B] px-4 text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#FBBF24] whitespace-nowrap shrink-0"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>TXT فائل بنائیں</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportDoc()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md border border-[#262B36] bg-[#1C2028] px-4 text-sm font-medium text-[#F1F5F9] transition-colors hover:border-[#F59E0B] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Word (.doc)</span>
            </button>
            <button
              type="button"
              onClick={handleExportSrt}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md border border-[#262B36] bg-[#1C2028] px-4 text-sm font-medium text-[#F1F5F9] transition-colors hover:border-[#F59E0B] whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>SRT سب ٹائٹل</span>
            </button>
          </div>
        </div>

        {/* Copy / save / share / clear */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#262B36] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-4 text-xs font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/20 whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>کاپی کریں</span>
            </button>

            <button
              type="button"
              onClick={handleSaveNote}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-4 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#475569] whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>محفوظ کریں</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#475569] whitespace-nowrap shrink-0"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>شیئر</span>
            </button>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#FCA5A5]">سب صاف کریں؟</span>
              <button
                type="button"
                onClick={handleClear}
                className="min-h-[38px] rounded-md bg-[#EF4444] px-3 text-xs font-semibold text-white hover:bg-[#DC2626]"
              >
                جی ہاں
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[38px] rounded-md border border-[#262B36] px-2.5 text-xs text-[#CBD5E1]"
              >
                نہیں
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!text && !speech.interimText}
              onClick={() => setConfirmClear(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3.5 text-xs font-medium text-[#FCA5A5] transition-colors hover:border-[#EF4444]/60 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>صاف کریں</span>
            </button>
          )}
        </div>
      </section>

      {/* Saved voice notes column */}
      <aside className="space-y-4 rounded-xl border border-[#262B36] bg-[#13161C] p-6 lg:col-span-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">محفوظ تحریریں</h2>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              {savedNotes.length}
            </span>
          </div>

          {savedNotes.length > 0 && (
            <button
              type="button"
              onClick={handleExportAllNotes}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>سب کی فائل</span>
            </button>
          )}
        </div>

        {savedNotes.length === 0 ? (
          <p className="rounded-lg border border-[#262B36] bg-[#0B0D11] p-4 text-sm leading-relaxed text-[#94A3B8]">
            آپ جو بھی بول کر محفوظ کریں گے وہ یہاں جمع رہے گا تاکہ بعد میں کاپی، ترمیم یا TXT اور Word فائل کے طور پر ڈاؤن لوڈ کر سکیں۔
          </p>
        ) : (
          <div className="divide-y divide-[#262B36] border-y border-[#262B36]">
            {savedNotes.map((note) => (
              <article key={note.id} className="space-y-2.5 py-4">
                {note.title && (
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">{note.title}</h3>
                )}
                <p
                  dir={note.lang.startsWith('ur') ? 'rtl' : 'ltr'}
                  className="line-clamp-3 text-sm leading-relaxed text-[#E2E8F0]"
                >
                  {note.text}
                </p>
                <div className="text-[11px] text-[#64748B] tabular-nums">
                  {formatTimestamp(note.createdAt)}
                </div>

                {confirmDeleteId === note.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#FCA5A5]">حذف کریں؟</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      className="min-h-[32px] rounded bg-[#EF4444] px-2.5 text-xs font-semibold text-white"
                    >
                      ہاں
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[32px] rounded border border-[#262B36] px-2 text-xs text-[#CBD5E1]"
                    >
                      نہیں
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(note.text)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#262B36] bg-[#0B0D11] px-2.5 text-xs font-medium text-[#F59E0B] hover:border-[#F59E0B]"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>کاپی</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFileTitle(note.title || '');
                        setText(note.text);
                        onNotify('تحریر ایڈیٹر میں کھل گئی۔');
                      }}
                      className="inline-flex min-h-[34px] items-center rounded border border-[#262B36] bg-[#0B0D11] px-2.5 text-xs text-[#CBD5E1] hover:border-[#475569]"
                    >
                      کھولیں
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportTxt(note.text, note.title || '', note.createdAt)}
                      title="TXT فائل ڈاؤن لوڈ"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#262B36] bg-[#0B0D11] px-2 text-xs text-[#CBD5E1] hover:border-[#475569]"
                    >
                      <FileText className="h-3 w-3" aria-hidden="true" />
                      <span>TXT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportDoc(note.text, note.title || '', note.createdAt)}
                      title="Word فائل ڈاؤن لوڈ"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#262B36] bg-[#0B0D11] px-2 text-xs text-[#CBD5E1] hover:border-[#475569]"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>DOC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(note.id)}
                      aria-label="تحریر حذف کریں"
                      className="inline-flex min-h-[34px] items-center justify-center rounded border border-[#262B36] bg-[#0B0D11] px-2 text-xs text-[#FCA5A5] hover:border-[#EF4444]/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
