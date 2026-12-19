import {
  AlertCircle,
  BookmarkPlus,
  Copy,
  CornerDownLeft,
  Download,
  FileText,
  Mic,
  MicOff,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useSpeechToText } from './hooks/useSpeechToText';
import { copyText } from './lib/copy';
import { formatTimer, formatTimestamp } from './lib/format';
import { downloadDocFile, downloadTxtFile } from './lib/textExport';

const MAX_SESSION_MINUTES = 300;
const MAX_SESSION_MS = MAX_SESSION_MINUTES * 60 * 1000;

const DRAFT_KEY = 'fieldmic_stt_draft_v2';
const TITLE_KEY = 'fieldmic_stt_title_v2';
const LANG_KEY = 'fieldmic_stt_lang_v2';
const NOTES_KEY = 'fieldmic_stt_notes_v2';

interface SavedNote {
  id: string;
  title: string;
  text: string;
  lang: string;
  createdAt: number;
}

const LANGUAGES = [
  { code: 'ur-PK', label: 'اردو (پاکستان)', dir: 'rtl' as const },
  { code: 'ur-IN', label: 'اردو (بھارت)', dir: 'rtl' as const },
  { code: 'en-US', label: 'انگریزی', dir: 'ltr' as const },
  { code: 'hi-IN', label: 'ہندی', dir: 'ltr' as const },
];

const PUNCTUATION = [
  { label: '۔', insert: '۔ ' },
  { label: '،', insert: '، ' },
  { label: '؟', insert: '؟ ' },
  { label: '!', insert: '! ' },
];

function loadSavedNotes(): SavedNote[] {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedNote[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [lang, setLang] = useState<string>(() => {
    try {
      return localStorage.getItem(LANG_KEY) || 'ur-PK';
    } catch {
      return 'ur-PK';
    }
  });
  const [title, setTitle] = useState<string>(() => {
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
  const [savedNotes, setSavedNotes] = useState<SavedNote[]>(loadSavedNotes);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const accumulatedMsRef = useRef(0);
  const segmentStartRef = useRef<number | null>(null);
  const limitReachedRef = useRef(false);
  const textRef = useRef(text);
  const titleRef = useRef(title);
  textRef.current = text;
  titleRef.current = title;

  const activeLang = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const onOfflineReady = () => {
      showToast('ایپ آف لائن کھلنے کے لیے تیار ہو چکی ہے۔');
    };
    window.addEventListener('fieldmic:offline-ready', onOfflineReady);
    return () => window.removeEventListener('fieldmic:offline-ready', onOfflineReady);
  }, [showToast]);

  const appendFinalText = useCallback((chunk: string) => {
    setText((prev) => {
      if (!prev) return chunk;
      const needsSpace = !/[\s\n]$/.test(prev);
      return `${prev}${needsSpace ? ' ' : ''}${chunk}`;
    });
  }, []);

  const speech = useSpeechToText({ lang, onFinalText: appendFinalText });

  const saveCurrentNote = useCallback(
    (content: string, customTitle: string, silent = false) => {
      const trimmed = content.trim();
      if (!trimmed) {
        if (!silent) showToast('محفوظ کرنے کے لیے پہلے کچھ بولیں یا لکھیں۔');
        return;
      }
      const note: SavedNote = {
        id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: customTitle.trim(),
        text: trimmed,
        lang,
        createdAt: Date.now(),
      };
      setSavedNotes((prev) => [note, ...prev]);
      if (!silent) showToast('تحریر محفوظ ہو گئی۔');
    },
    [lang, showToast]
  );

  // Track elapsed speaking time with strict 500-minute cap
  useEffect(() => {
    if (speech.isListening) {
      if (segmentStartRef.current === null) {
        segmentStartRef.current = performance.now();
      }
      const interval = window.setInterval(() => {
        if (segmentStartRef.current === null) return;
        const total = accumulatedMsRef.current + (performance.now() - segmentStartRef.current);
        if (total >= MAX_SESSION_MS) {
          setElapsedMs(MAX_SESSION_MS);
          if (!limitReachedRef.current) {
            limitReachedRef.current = true;
            accumulatedMsRef.current = MAX_SESSION_MS;
            segmentStartRef.current = null;
            speech.stop();
            showToast('300 منٹ پورے ہو گئے—تحریر محفوظ کر دی گئی ہے۔');
            saveCurrentNote(textRef.current, titleRef.current, true);
          }
        } else {
          setElapsedMs(total);
        }
      }, 250);
      return () => window.clearInterval(interval);
    }

    if (segmentStartRef.current !== null) {
      accumulatedMsRef.current += performance.now() - segmentStartRef.current;
      segmentStartRef.current = null;
      setElapsedMs(Math.min(MAX_SESSION_MS, accumulatedMsRef.current));
    }
  }, [speech.isListening, speech.stop, saveCurrentNote, showToast]);

  // Persist draft, title, language, and saved notes locally
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, text);
    } catch {
      // Ignore storage errors
    }
  }, [text]);

  useEffect(() => {
    try {
      localStorage.setItem(TITLE_KEY, title);
    } catch {
      // Ignore storage errors
    }
  }, [title]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(savedNotes));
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
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [fullText]);

  const handleToggleMic = () => {
    if (!speech.isListening && elapsedMs >= MAX_SESSION_MS) {
      accumulatedMsRef.current = 0;
      setElapsedMs(0);
      limitReachedRef.current = false;
    }
    speech.toggle();
  };

  const handleCopy = async (content = fullText) => {
    const trimmed = content.trim();
    if (!trimmed) {
      showToast('کاپی کرنے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    const ok = await copyText(trimmed);
    showToast(ok ? 'تحریر کاپی ہو گئی۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleDownloadTxt = (content = fullText, customTitle = title, ts = Date.now()) => {
    const trimmed = content.trim();
    if (!trimmed) {
      showToast('فائل بنانے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    downloadTxtFile(customTitle, trimmed, ts);
    showToast('TXT فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleDownloadDoc = (content = fullText, customTitle = title, ts = Date.now()) => {
    const trimmed = content.trim();
    if (!trimmed) {
      showToast('فائل بنانے کے لیے پہلے کچھ بولیں یا لکھیں۔');
      return;
    }
    downloadDocFile(customTitle, trimmed, activeLang.dir, ts);
    showToast('Word فائل ڈاؤن لوڈ ہو گئی۔');
  };

  const handleClear = () => {
    speech.stop();
    setText('');
    setTitle('');
    accumulatedMsRef.current = 0;
    segmentStartRef.current = null;
    limitReachedRef.current = false;
    setElapsedMs(0);
    setConfirmClear(false);
    showToast('تحریر صاف کر دی گئی۔');
  };

  const handleDeleteNote = (id: string) => {
    setSavedNotes((prev) => prev.filter((n) => n.id !== id));
    setConfirmDeleteId(null);
    showToast('تحریر حذف ہو گئی۔');
  };

  const progressPct = Math.min(100, (elapsedMs / MAX_SESSION_MS) * 100);
  const remainingMs = Math.max(0, MAX_SESSION_MS - elapsedMs);

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F1F5F9]">
      {/* Simple Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#262B36] bg-[#0B0D11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-4 px-4 sm:px-6">
          <span className="font-display text-lg font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0">
            فیلڈ مائیک
          </span>
          <PWAInstallButton />
        </div>
      </header>

      {/* Single simple Speech-to-Text screen */}
      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-16 pt-6 sm:px-6">
        <section className="space-y-6 rounded-xl border border-[#262B36] bg-[#13161C] p-5 sm:p-7">
          {/* Heading + language selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#F1F5F9]">
                بول کر لکھیں
              </h1>
              <p className="mt-0.5 text-sm text-[#94A3B8]">
                سادہ Speech to Text · فی فائل حد {MAX_SESSION_MINUTES} منٹ
              </p>
            </div>

            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              aria-label="زبان منتخب کریں"
              className="min-h-[42px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 text-sm text-[#F1F5F9] focus:border-[#F59E0B] focus:outline-none"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          {/* 500-minute timer + single tap microphone button */}
          <div className="flex flex-col items-center gap-5 rounded-lg border border-[#262B36] bg-[#0B0D11] p-6 text-center">
            <div className="space-y-2 w-full max-w-sm">
              <div
                dir="ltr"
                className="font-mono text-4xl font-semibold tracking-tight text-[#F1F5F9] tabular-nums sm:text-5xl"
              >
                {formatTimer(elapsedMs)}
              </div>

              <div dir="ltr" className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C2028]">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    speech.isListening ? 'bg-[#EF4444]' : 'bg-[#F59E0B]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-[#94A3B8] tabular-nums">
                <span>حد: {MAX_SESSION_MINUTES} منٹ</span>
                <span>
                  باقی: <span dir="ltr" className="font-mono text-[#CBD5E1]">{formatTimer(remainingMs)}</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleMic}
              disabled={!speech.isSupported}
              className={`inline-flex min-h-[60px] min-w-[230px] items-center justify-center gap-3 rounded-full px-8 py-3.5 text-base font-semibold transition-all duration-150 active:scale-[0.98] disabled:opacity-50 whitespace-nowrap shrink-0 ${
                speech.isListening
                  ? 'bg-[#EF4444] text-white hover:bg-[#F87171]'
                  : 'bg-[#F59E0B] text-[#0B0D11] hover:bg-[#FBBF24]'
              }`}
            >
              {speech.isListening ? (
                <MicOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Mic className="h-5 w-5" aria-hidden="true" />
              )}
              <span>{speech.isListening ? 'مائیک بند کریں' : 'بولنا شروع کریں'}</span>
            </button>

            <p className="text-xs text-[#94A3B8]">
              {speech.isListening
                ? speech.isReconnecting
                  ? 'مائیک آن ہے — دوبارہ جڑ رہا ہے...'
                  : 'مائیک مسلسل آن ہے — 300 منٹ سے پہلے خود بند نہیں ہوگا'
                : 'ایک بار دبائیں اور بولتے جائیں، 300 منٹ سے پہلے مائیک خود بند نہیں ہوگا۔'}
            </p>
          </div>

          {/* Error notice */}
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
                یہ براؤزر Speech to Text کو سپورٹ نہیں کرتا۔ براہ کرم Google Chrome یا Microsoft Edge استعمال کریں۔
              </span>
            </div>
          )}

          {/* Optional file name */}
          <div className="space-y-1.5">
            <label htmlFor="note-title" className="block text-xs font-medium text-[#94A3B8]">
              فائل کا نام (اختیاری)
            </label>
            <input
              id="note-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثلاً: میٹنگ، لیکچر، خط..."
              className="w-full min-h-[42px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          {/* Live text output */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>تحریر</span>
              <span className="tabular-nums">{wordCount} الفاظ · {fullText.length} حروف</span>
            </div>

            <textarea
              dir={activeLang.dir}
              value={fullText}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              placeholder={
                activeLang.dir === 'rtl'
                  ? 'یہاں آپ کی بولی ہوئی تحریر خود بخود لکھی جائے گی...'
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

          {/* Quick Urdu punctuation */}
          <div className="flex flex-wrap items-center gap-2">
            {PUNCTUATION.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setText((prev) => `${prev}${p.insert}`)}
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border border-[#262B36] bg-[#0F1217] px-3 text-sm font-semibold text-[#F1F5F9] hover:border-[#F59E0B] hover:text-[#F59E0B]"
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setText((prev) => `${prev}\n`)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#0F1217] px-3 text-xs font-medium text-[#CBD5E1] hover:border-[#F59E0B]"
            >
              <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>نئی سطر</span>
            </button>
          </div>

          {/* Simple action buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#262B36] pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#F59E0B] px-5 text-sm font-semibold text-[#0B0D11] hover:bg-[#FBBF24] whitespace-nowrap shrink-0"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>کاپی کریں</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadTxt()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#1C2028] px-4 text-xs font-medium text-[#F1F5F9] hover:border-[#F59E0B] whitespace-nowrap shrink-0"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>TXT فائل</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadDoc()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#1C2028] px-4 text-xs font-medium text-[#F1F5F9] hover:border-[#F59E0B] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Word فائل</span>
              </button>

              <button
                type="button"
                onClick={() => saveCurrentNote(fullText, title)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#1C2028] px-4 text-xs font-medium text-[#F1F5F9] hover:border-[#F59E0B] whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                <span>محفوظ کریں</span>
              </button>
            </div>

            {confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#FCA5A5]">سب صاف کریں؟</span>
                <button
                  type="button"
                  onClick={handleClear}
                  className="min-h-[38px] rounded-md bg-[#EF4444] px-3 text-xs font-semibold text-white"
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
                disabled={!text && !speech.interimText && elapsedMs === 0}
                onClick={() => setConfirmClear(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#262B36] px-3.5 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444]/60 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>صاف کریں</span>
              </button>
            )}
          </div>
        </section>

        {/* Saved texts list */}
        {savedNotes.length > 0 && (
          <section className="space-y-3 rounded-xl border border-[#262B36] bg-[#13161C] p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">محفوظ تحریریں</h2>
              <span className="font-mono text-xs text-[#64748B] tabular-nums">
                {savedNotes.length}
              </span>
            </div>

            <div className="divide-y divide-[#262B36] border-t border-[#262B36]">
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
                          setTitle(note.title);
                          setText(note.text);
                          showToast('تحریر اوپر کھل گئی۔');
                        }}
                        className="inline-flex min-h-[34px] items-center rounded border border-[#262B36] bg-[#0B0D11] px-2.5 text-xs text-[#CBD5E1] hover:border-[#475569]"
                      >
                        کھولیں
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadTxt(note.text, note.title, note.createdAt)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#262B36] bg-[#0B0D11] px-2.5 text-xs text-[#CBD5E1] hover:border-[#475569]"
                      >
                        <FileText className="h-3 w-3" aria-hidden="true" />
                        <span>TXT</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadDoc(note.text, note.title, note.createdAt)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#262B36] bg-[#0B0D11] px-2.5 text-xs text-[#CBD5E1] hover:border-[#475569]"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>DOC</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(note.id)}
                        aria-label="حذف کریں"
                        className="inline-flex min-h-[34px] items-center justify-center rounded border border-[#262B36] bg-[#0B0D11] px-2 text-xs text-[#FCA5A5] hover:border-[#EF4444]/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Action toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 rounded-md border border-[#262B36] bg-[#1C2028] px-4 py-2.5 text-xs font-medium text-[#F1F5F9]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
