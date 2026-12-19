import {
  Check,
  Copy,
  Download,
  FileText,
  Flag,
  Mic,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  copyText,
  formatLibraryForCopy,
  formatMarkersForCopy,
  formatRecordingForCopy,
} from '../lib/copy';
import { getRecordingBlob } from '../lib/db';
import {
  extensionForMime,
  formatBytes,
  formatDurationCompact,
  formatTimestamp,
  sanitizeFilename,
  shortFormatLabel,
} from '../lib/format';
import { downloadTxtFile } from '../lib/textExport';
import { convertBlobToWav, triggerBlobDownload } from '../lib/wav';
import type { RecordingMarker, RecordingMeta } from '../types/audio';
import { SeekWaveformCanvas } from './AudioCanvas';

type SortMode = 'newest' | 'oldest' | 'longest' | 'largest';

interface LibraryViewProps {
  recordings: RecordingMeta[];
  initialSelectedId: string | null;
  onClearInitialSelected: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onUpdateMarkers: (id: string, markers: RecordingMarker[]) => Promise<void>;
  onUpdateNotes: (id: string, notes: string) => Promise<void>;
  onGoToRecorder: () => void;
  onNotify: (msg: string) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export const LibraryView: React.FC<LibraryViewProps> = ({
  recordings,
  initialSelectedId,
  onClearInitialSelected,
  onRename,
  onDelete,
  onUpdateMarkers,
  onUpdateNotes,
  onGoToRecorder,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('newest');
  const [expandedId, setExpandedId] = useState<string | null>(initialSelectedId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingWavId, setExportingWavId] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingBlob, setIsLoadingBlob] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    if (initialSelectedId) {
      setExpandedId(initialSelectedId);
      onClearInitialSelected();
    }
  }, [initialSelectedId, onClearInitialSelected]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, loadedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? recordings.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            (r.notes ?? '').toLowerCase().includes(q) ||
            r.markers.some((m) => m.label.toLowerCase().includes(q))
        )
      : [...recordings];

    list.sort((a, b) => {
      if (sort === 'oldest') return a.createdAt - b.createdAt;
      if (sort === 'longest') return b.durationMs - a.durationMs;
      if (sort === 'largest') return b.sizeBytes - a.sizeBytes;
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [recordings, query, sort]);

  const totalSize = useMemo(
    () => recordings.reduce((acc, r) => acc + r.sizeBytes, 0),
    [recordings]
  );
  const totalDurationMs = useMemo(
    () => recordings.reduce((acc, r) => acc + r.durationMs, 0),
    [recordings]
  );

  const ensureLoaded = async (rec: RecordingMeta): Promise<string | null> => {
    if (loadedId === rec.id && audioUrl) return audioUrl;
    setLibraryError(null);
    setIsLoadingBlob(true);
    try {
      const blob = await getRecordingBlob(rec.id, rec.mimeType);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const nextUrl = URL.createObjectURL(blob);
      setAudioUrl(nextUrl);
      setLoadedId(rec.id);
      setCurrentTimeSec(0);
      setAudioDurationSec(rec.durationMs / 1000);
      return nextUrl;
    } catch {
      setLibraryError('اس ریکارڈنگ کو لوڈ نہیں کیا جا سکا۔');
      return null;
    } finally {
      setIsLoadingBlob(false);
    }
  };

  const handleExpand = async (rec: RecordingMeta) => {
    if (expandedId === rec.id) {
      audioRef.current?.pause();
      setIsPlaying(false);
      setExpandedId(null);
      return;
    }
    audioRef.current?.pause();
    setIsPlaying(false);
    setExpandedId(rec.id);
    setConfirmDeleteId(null);
    setNotesDrafts((prev) => ({
      ...prev,
      [rec.id]: prev[rec.id] ?? rec.notes ?? '',
    }));
    await ensureLoaded(rec);
  };

  const handlePlayToggle = async (rec: RecordingMeta) => {
    if (loadedId !== rec.id || !audioUrl) {
      const url = await ensureLoaded(rec);
      if (!url) return;
      setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.playbackRate = playbackRate;
          audioRef.current.play().catch(() => undefined);
        }
      }, 40);
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      await el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const handleSeek = (ratio: number, rec: RecordingMeta) => {
    const dur =
      audioDurationSec > 0 && Number.isFinite(audioDurationSec)
        ? audioDurationSec
        : rec.durationMs / 1000;
    const nextTime = ratio * dur;
    setCurrentTimeSec(nextTime);
    if (audioRef.current && loadedId === rec.id) {
      audioRef.current.currentTime = nextTime;
    }
  };

  const handleJumpToMarker = async (rec: RecordingMeta, timeMs: number) => {
    if (loadedId !== rec.id || !audioUrl) {
      const url = await ensureLoaded(rec);
      if (!url) return;
    }
    const targetSec = timeMs / 1000;
    setCurrentTimeSec(targetSec);
    setTimeout(() => {
      if (audioRef.current) {
        audioRef.current.currentTime = targetSec;
        audioRef.current.playbackRate = playbackRate;
        audioRef.current.play().catch(() => undefined);
      }
    }, 30);
  };

  const handleAddPlaybackMarker = async (rec: RecordingMeta) => {
    const timeMs = Math.max(0, Math.round(currentTimeSec * 1000));
    const next: RecordingMarker = {
      id: `mk_${Date.now()}_${rec.markers.length + 1}`,
      timeMs,
      label: `مارکر ${rec.markers.length + 1}`,
    };
    await onUpdateMarkers(rec.id, [...rec.markers, next]);
    onNotify('مارکر شامل کر دیا گیا۔');
  };

  const handleCopyRecording = async (rec: RecordingMeta) => {
    const currentNotes = notesDrafts[rec.id] ?? rec.notes ?? '';
    const ok = await copyText(formatRecordingForCopy({ ...rec, notes: currentNotes }));
    onNotify(ok ? 'ریکارڈنگ کا پورا مواد کاپی ہو گیا۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleDownloadTextFile = (rec: RecordingMeta) => {
    const currentNotes = notesDrafts[rec.id] ?? rec.notes ?? '';
    const content = formatRecordingForCopy({ ...rec, notes: currentNotes });
    downloadTxtFile(rec.title, content, rec.createdAt);
    onNotify('ٹیکسٹ فائل (.txt) ڈاؤن لوڈ ہو گئی۔');
  };

  const handleCopyMarkers = async (rec: RecordingMeta) => {
    const ok = await copyText(formatMarkersForCopy(rec.markers));
    onNotify(ok ? 'تمام مارکرز کاپی ہو گئے۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleCopyNotes = async (rec: RecordingMeta) => {
    const text = (notesDrafts[rec.id] ?? rec.notes ?? '').trim();
    if (!text) {
      onNotify('کاپی کرنے کے لیے پہلے نوٹس لکھیں۔');
      return;
    }
    const ok = await copyText(text);
    onNotify(ok ? 'نوٹس کاپی ہو گئے۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleSaveNotes = async (rec: RecordingMeta) => {
    const text = notesDrafts[rec.id] ?? rec.notes ?? '';
    await onUpdateNotes(rec.id, text);
    onNotify('نوٹس محفوظ ہو گئے۔');
  };

  const handleCopyAll = async () => {
    const hydrated = filtered.map((rec) => ({
      ...rec,
      notes: notesDrafts[rec.id] ?? rec.notes ?? '',
    }));
    const ok = await copyText(formatLibraryForCopy(hydrated));
    onNotify(ok ? 'تمام ریکارڈنگز کا مواد کاپی ہو گیا۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleDownloadOriginal = async (rec: RecordingMeta) => {
    try {
      const blob = await getRecordingBlob(rec.id, rec.mimeType);
      const ext = extensionForMime(blob.type || rec.mimeType);
      triggerBlobDownload(blob, `${sanitizeFilename(rec.title)}.${ext}`);
    } catch {
      setLibraryError('فائل ڈاؤن لوڈ نہیں ہو سکی۔');
    }
  };

  const handleDownloadWav = async (rec: RecordingMeta) => {
    setLibraryError(null);
    setExportingWavId(rec.id);
    try {
      const blob = await getRecordingBlob(rec.id, rec.mimeType);
      const wavBlob = await convertBlobToWav(blob);
      triggerBlobDownload(wavBlob, `${sanitizeFilename(rec.title)}.wav`);
    } catch {
      setLibraryError('WAV میں تبدیل نہیں ہو سکی۔ براہ کرم اصل فائل ڈاؤن لوڈ کریں۔');
    } finally {
      setExportingWavId(null);
    }
  };

  const handleShare = async (rec: RecordingMeta) => {
    try {
      const blob = await getRecordingBlob(rec.id, rec.mimeType);
      const ext = extensionForMime(blob.type || rec.mimeType);
      const file = new File([blob], `${sanitizeFilename(rec.title)}.${ext}`, {
        type: blob.type || rec.mimeType,
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: rec.title, files: [file] });
      } else {
        triggerBlobDownload(blob, file.name);
      }
    } catch {
      // User cancelled native share sheet
    }
  };

  const handleConfirmDelete = async (id: string) => {
    if (loadedId === id) {
      audioRef.current?.pause();
      setIsPlaying(false);
      setLoadedId(null);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    if (expandedId === id) setExpandedId(null);
    setConfirmDeleteId(null);
    await onDelete(id);
  };

  return (
    <div className="space-y-6">
      {/* Hidden shared audio element for active recording playback */}
      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setAudioDurationSec(d);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
      />

      {/* Library header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F1F5F9]">
            لائبریری
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8] tabular-nums">
            {recordings.length} {recordings.length === 1 ? 'ریکارڈنگ' : 'ریکارڈنگز'}
            <span className="mx-2" aria-hidden="true">·</span>
            کل دورانیہ <span dir="ltr" className="font-mono">{formatDurationCompact(totalDurationMs)}</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono">{formatBytes(totalSize)}</span>
          </p>
        </div>

        {recordings.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56 sm:flex-none">
              <Search
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="تلاش کریں..."
                aria-label="ریکارڈنگز تلاش کریں"
                className="w-full min-h-[42px] rounded-md border border-[#262B36] bg-[#13161C] pr-9 pl-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              aria-label="ترتیب دیں"
              className="min-h-[42px] rounded-md border border-[#262B36] bg-[#13161C] px-3 text-sm text-[#E2E8F0] focus:border-[#F59E0B] focus:outline-none"
            >
              <option value="newest">تازہ ترین</option>
              <option value="oldest">پرانی پہلے</option>
              <option value="longest">سب سے لمبی</option>
              <option value="largest">بڑی فائل</option>
            </select>

            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#F59E0B] transition-colors hover:border-[#F59E0B] whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>سب کاپی کریں</span>
            </button>
          </div>
        )}
      </div>

      {libraryError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
          <span>{libraryError}</span>
          <button
            type="button"
            onClick={() => setLibraryError(null)}
            aria-label="پیغام بند کریں"
            className="text-[#FCA5A5] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Empty state */}
      {recordings.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#262B36] bg-[#13161C] px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#262B36] bg-[#0B0D11] text-[#94A3B8]">
            <Mic className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-5 font-display text-lg font-semibold text-[#F1F5F9]">
            ابھی کوئی ریکارڈنگ نہیں ہے
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-[#94A3B8]">
            آپ کی ہر ریکارڈنگ مکمل طور پر آپ کے آلے پر محفوظ رہے گی اور فی فائل حد 300 منٹ (5 گھنٹے) ہے۔
          </p>
          <button
            type="button"
            onClick={onGoToRecorder}
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#0B0D11] transition-colors hover:bg-[#FBBF24]"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>ریکارڈنگ شروع کریں</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[#262B36] bg-[#13161C] px-6 py-12 text-center text-sm text-[#94A3B8]">
          "{query}" سے ملتی جلتی کوئی ریکارڈنگ نہیں ملی۔
        </div>
      ) : (
        <div className="divide-y divide-[#262B36] rounded-xl border border-[#262B36] bg-[#13161C]">
          {filtered.map((rec) => {
            const isExpanded = expandedId === rec.id;
            const isCurrent = loadedId === rec.id;
            const durSec =
              isCurrent && audioDurationSec > 0 && Number.isFinite(audioDurationSec)
                ? audioDurationSec
                : Math.max(0.1, rec.durationMs / 1000);
            const progress = isCurrent ? Math.min(1, currentTimeSec / durSec) : 0;
            const draftNotes = notesDrafts[rec.id] ?? rec.notes ?? '';

            return (
              <article key={rec.id} className="transition-colors">
                {/* Summary row */}
                <div className="flex items-center gap-3 px-4 py-4 sm:px-6">
                  <button
                    type="button"
                    onClick={() => (isExpanded ? handlePlayToggle(rec) : handleExpand(rec))}
                    aria-label={isCurrent && isPlaying ? `${rec.title} روکیں` : `${rec.title} چلائیں`}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      isCurrent && isPlaying
                        ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0D11]'
                        : 'border-[#262B36] bg-[#0B0D11] text-[#F1F5F9] hover:border-[#F59E0B] hover:text-[#F59E0B]'
                    }`}
                  >
                    {isCurrent && isPlaying ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-[1px]" aria-hidden="true" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    {editingId === rec.id ? (
                      <form
                        className="flex items-center gap-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await onRename(rec.id, editTitle);
                          setEditingId(null);
                        }}
                      >
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          autoFocus
                          className="min-h-[36px] flex-1 rounded-md border border-[#F59E0B] bg-[#0B0D11] px-2.5 text-sm text-[#F1F5F9] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="نام محفوظ کریں"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-[#F59E0B] text-[#0B0D11]"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="منسوخ کریں"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#262B36] text-[#94A3B8]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleExpand(rec)}
                        className="block w-full text-right"
                      >
                        <h3 className="truncate text-sm font-semibold text-[#F1F5F9]">
                          {rec.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] tabular-nums">
                          <span>{formatTimestamp(rec.createdAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr" className="font-mono">{shortFormatLabel(rec.mimeType)}</span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr" className="font-mono">{formatBytes(rec.sizeBytes)}</span>
                          {rec.markers.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#38BDF8]">
                                {rec.markers.length} مارکر
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    )}
                  </div>

                  <span dir="ltr" className="font-mono text-sm text-[#CBD5E1] tabular-nums shrink-0">
                    {formatDurationCompact(rec.durationMs)}
                  </span>
                </div>

                {/* Expanded waveform, notes & copy/action tray */}
                {isExpanded && (
                  <div className="space-y-4 border-t border-[#262B36]/80 bg-[#0F1217] px-4 py-5 sm:px-6">
                    <div className="space-y-2">
                      {isLoadingBlob && !isCurrent ? (
                        <div className="flex h-20 items-center justify-center rounded-lg border border-[#262B36] bg-[#0B0D11] text-xs text-[#94A3B8]">
                          آواز لوڈ ہو رہی ہے...
                        </div>
                      ) : (
                        <div dir="ltr" className="rounded-lg border border-[#262B36] bg-[#0B0D11] px-3 py-2">
                          <SeekWaveformCanvas
                            peaks={rec.peaks}
                            progress={progress}
                            durationMs={durSec * 1000}
                            markers={rec.markers}
                            onSeek={(ratio) => handleSeek(ratio, rec)}
                          />
                        </div>
                      )}

                      <div dir="ltr" className="flex items-center justify-between font-mono text-xs text-[#94A3B8] tabular-nums">
                        <span>{formatDurationCompact(isCurrent ? currentTimeSec * 1000 : 0)}</span>
                        <span>{formatDurationCompact(durSec * 1000)}</span>
                      </div>
                    </div>

                    {/* Playback controls */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSeek(Math.min(1, (currentTimeSec + 10) / durSec), rec)}
                          aria-label="10 سیکنڈ آگے جائیں"
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-[#262B36] bg-[#13161C] text-[#CBD5E1] hover:border-[#475569] hover:text-[#F1F5F9]"
                        >
                          <RotateCw className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlayToggle(rec)}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#F59E0B] px-4 text-sm font-semibold text-[#0B0D11] hover:bg-[#FBBF24]"
                        >
                          {isCurrent && isPlaying ? (
                            <Pause className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Play className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>{isCurrent && isPlaying ? 'روکیں' : 'چلائیں'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSeek(Math.max(0, (currentTimeSec - 10) / durSec), rec)}
                          aria-label="10 سیکنڈ پیچھے جائیں"
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-[#262B36] bg-[#13161C] text-[#CBD5E1] hover:border-[#475569] hover:text-[#F1F5F9]"
                        >
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddPlaybackMarker(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#CBD5E1] hover:border-[#38BDF8] hover:text-[#38BDF8] whitespace-nowrap shrink-0"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>مارکر لگائیں</span>
                        </button>
                      </div>

                      <div dir="ltr" className="flex items-center gap-1 rounded-md border border-[#262B36] bg-[#13161C] p-1">
                        {SPEED_OPTIONS.map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => setPlaybackRate(spd)}
                            className={`min-h-[30px] rounded px-2 font-mono text-xs tabular-nums transition-colors ${
                              playbackRate === spd
                                ? 'bg-[#262B36] text-[#F1F5F9]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {spd}×
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Markers jump list */}
                    {rec.markers.length > 0 && (
                      <div className="space-y-2 border-t border-[#262B36]/80 pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-[#94A3B8]">ٹائم مارکرز</span>
                          <button
                            type="button"
                            onClick={() => handleCopyMarkers(rec)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>مارکرز کاپی کریں</span>
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rec.markers.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => handleJumpToMarker(rec, m.timeMs)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-2.5 text-xs text-[#CBD5E1] transition-colors hover:border-[#38BDF8] hover:text-[#F1F5F9] tabular-nums"
                            >
                              <Flag className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                              <span dir="ltr" className="font-mono">{formatDurationCompact(m.timeMs)}</span>
                              <span className="text-[#94A3B8]">{m.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Notes / Mawad section with copy & offline save */}
                    <div className="space-y-2 border-t border-[#262B36]/80 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`notes-${rec.id}`}
                          className="text-xs font-medium text-[#94A3B8]"
                        >
                          نوٹس / تحریر (مواد)
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyNotes(rec)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24]"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>مواد کاپی کریں</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveNotes(rec)}
                            className="inline-flex min-h-[28px] items-center rounded border border-[#262B36] bg-[#13161C] px-2.5 text-xs font-medium text-[#E2E8F0] hover:border-[#F59E0B]"
                          >
                            محفوظ کریں
                          </button>
                        </div>
                      </div>
                      <textarea
                        id={`notes-${rec.id}`}
                        rows={3}
                        value={draftNotes}
                        onChange={(e) =>
                          setNotesDrafts((prev) => ({ ...prev, [rec.id]: e.target.value }))
                        }
                        onBlur={() => {
                          if (draftNotes !== (rec.notes ?? '')) {
                            onUpdateNotes(rec.id, draftNotes);
                          }
                        }}
                        placeholder="یہاں اس ریکارڈنگ کے نوٹس یا تحریر لکھیں..."
                        className="w-full rounded-md border border-[#262B36] bg-[#0B0D11] px-3 py-2 text-sm leading-relaxed text-[#F1F5F9] placeholder-[#64748B] focus:border-[#F59E0B] focus:outline-none"
                      />
                    </div>

                    {/* File actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#262B36]/80 pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyRecording(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-3 text-xs font-semibold text-[#F59E0B] hover:bg-[#F59E0B]/20 whitespace-nowrap shrink-0"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>پورا مواد کاپی کریں</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadTextFile(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#F59E0B] whitespace-nowrap shrink-0"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>TXT فائل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadOriginal(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>ڈاؤن لوڈ ({shortFormatLabel(rec.mimeType)})</span>
                        </button>
                        <button
                          type="button"
                          disabled={exportingWavId === rec.id}
                          onClick={() => handleDownloadWav(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{exportingWavId === rec.id ? 'تبدیل ہو رہا ہے...' : 'WAV ڈاؤن لوڈ'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShare(rec)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] whitespace-nowrap shrink-0"
                        >
                          <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>شیئر کریں</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(rec.id);
                            setEditTitle(rec.title);
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] whitespace-nowrap shrink-0"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>نام بدلیں</span>
                        </button>
                      </div>

                      {confirmDeleteId === rec.id ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-[#FCA5A5]">ہمیشہ کے لیے ختم کریں؟</span>
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(rec.id)}
                            className="inline-flex min-h-[36px] items-center rounded-md bg-[#EF4444] px-3 text-xs font-semibold text-white hover:bg-[#DC2626]"
                          >
                            حذف کریں
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-[36px] items-center rounded-md border border-[#262B36] px-2.5 text-xs text-[#CBD5E1]"
                          >
                            نہیں
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(rec.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444]/60 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>حذف کریں</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
