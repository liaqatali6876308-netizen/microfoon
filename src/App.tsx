import {
  AlertCircle,
  Disc,
  FolderOpen,
  Headphones,
  Type,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LibraryView } from './components/LibraryView';
import { LiveMicView } from './components/LiveMicView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RecorderView } from './components/RecorderView';
import { VoiceTypingView } from './components/VoiceTypingView';
import { useAudioEngine } from './hooks/useAudioEngine';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  computeWaveformPeaks,
  deleteRecording,
  discardSession,
  finalizeSession,
  getOrphanedSessions,
  getRecordingBlob,
  getStorageInfo,
  listRecordings,
  renameRecording,
  requestPersistentStorage,
  updateRecordingMarkers,
  updateRecordingNotes,
} from './lib/db';
import { formatBytes, formatDurationCompact } from './lib/format';
import {
  DEFAULT_AUDIO_SETTINGS,
  type ActiveSession,
  type AppView,
  type AudioSettings,
  type EQSettings,
  type RecordingMarker,
  type RecordingMeta,
  type StorageInfo,
} from './types/audio';

const SETTINGS_STORAGE_KEY = 'fieldmic_settings_v1';

function loadSavedSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      ...DEFAULT_AUDIO_SETTINGS,
      ...parsed,
      eq: {
        ...DEFAULT_AUDIO_SETTINGS.eq,
        ...(parsed.eq ?? {}),
      },
    };
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('recorder');
  const [settings, setSettings] = useState<AudioSettings>(loadSavedSettings);
  const [recordings, setRecordings] = useState<RecordingMeta[]>([]);
  const [orphanedSession, setOrphanedSession] = useState<ActiveSession | null>(null);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageInfo>({
    usageBytes: 0,
    quotaBytes: 0,
    freeBytes: 0,
    persisted: false,
    supported: false,
  });
  const [toast, setToast] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const handleOfflineReady = () => {
      showToast('ایپ مکمل آف لائن استعمال کے لیے محفوظ ہو چکی ہے۔');
    };
    window.addEventListener('fieldmic:offline-ready', handleOfflineReady);
    return () => window.removeEventListener('fieldmic:offline-ready', handleOfflineReady);
  }, [showToast]);

  const refreshStorage = useCallback(async () => {
    const info = await getStorageInfo();
    setStorageInfo(info);
  }, []);

  const loadInitialData = useCallback(async () => {
    try {
      const [recs, orphans] = await Promise.all([listRecordings(), getOrphanedSessions()]);
      setRecordings(recs);
      setOrphanedSession(orphans[0] ?? null);
    } catch {
      // IndexedDB unavailable in restricted incognito context
    }
    await refreshStorage();
  }, [refreshStorage]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues for small settings object
    }
  }, [settings]);

  const handleRecordingSaved = useCallback(
    (meta: RecordingMeta) => {
      setRecordings((prev) => [meta, ...prev]);
      showToast(`"${meta.title}" محفوظ ہو گئی۔`);
    },
    [showToast]
  );

  const handleLimitReached = useCallback(() => {
    showToast('300 منٹ (5 گھنٹے) کی حد پوری ہو گئی، فائل خودکار محفوظ ہو رہی ہے۔');
    window.dispatchEvent(new CustomEvent('fieldmic:auto-stop'));
  }, [showToast]);

  const engine = useAudioEngine({
    settings,
    onRecordingSaved: handleRecordingSaved,
    onStorageChanged: refreshStorage,
    onLimitReached: handleLimitReached,
  });

  useEffect(() => {
    const onAutoStop = () => {
      engine.stopRecording();
    };
    window.addEventListener('fieldmic:auto-stop', onAutoStop);
    return () => window.removeEventListener('fieldmic:auto-stop', onAutoStop);
  }, [engine]);

  const updateSettings = useCallback((patch: Partial<AudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateEQ = useCallback((patch: Partial<EQSettings>) => {
    setSettings((prev) => ({ ...prev, eq: { ...prev.eq, ...patch } }));
  }, []);

  const resetEQ = useCallback(() => {
    setSettings((prev) => ({ ...prev, eq: { bass: 0, mid: 0, treble: 0 } }));
  }, []);

  const handleRequestPersist = useCallback(async () => {
    const granted = await requestPersistentStorage();
    await refreshStorage();
    showToast(
      granted
        ? 'مستقل اسٹوریج آن ہو گیا ہے۔'
        : 'براؤزر نے عام اسٹوریج موڈ رکھا ہے۔ اہم ریکارڈنگز ڈاؤن لوڈ کر لیں۔'
    );
  }, [refreshStorage, showToast]);

  const handleRecoverOrphan = useCallback(async () => {
    if (!orphanedSession) return;
    try {
      const blob = await getRecordingBlob(orphanedSession.id, orphanedSession.mimeType);
      const peaks =
        orphanedSession.peaks.length >= 16
          ? orphanedSession.peaks
          : await computeWaveformPeaks(blob, 96);

      const meta: RecordingMeta = {
        id: orphanedSession.id,
        title: `${orphanedSession.title} (بحال شدہ)`,
        createdAt: orphanedSession.startedAt,
        durationMs: Math.max(1000, orphanedSession.durationMs),
        sizeBytes: blob.size || orphanedSession.sizeBytes,
        mimeType: orphanedSession.mimeType || blob.type || 'audio/webm',
        chunkCount: orphanedSession.chunkCount,
        sampleRate: orphanedSession.sampleRate || 48000,
        bitrate: orphanedSession.bitrate || 64000,
        peaks,
        markers: orphanedSession.markers ?? [],
      };
      await finalizeSession(meta);
      setRecordings((prev) => [meta, ...prev]);
      setOrphanedSession(null);
      await refreshStorage();
      showToast('ادھوری ریکارڈنگ بحال کر دی گئی۔');
    } catch {
      showToast('ریکارڈنگ بحال نہیں ہو سکی۔');
    }
  }, [orphanedSession, refreshStorage, showToast]);

  const handleDiscardOrphan = useCallback(async () => {
    if (!orphanedSession) return;
    await discardSession(orphanedSession.id);
    setOrphanedSession(null);
    await refreshStorage();
  }, [orphanedSession, refreshStorage]);

  const handleRename = useCallback(async (id: string, title: string) => {
    const updated = await renameRecording(id, title);
    if (updated) {
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
    }
  }, []);

  const handleDelete = useCallback(
    async (id: string) => {
      await deleteRecording(id);
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      await refreshStorage();
      showToast('ریکارڈنگ حذف کر دی گئی۔');
    },
    [refreshStorage, showToast]
  );

  const handleUpdateMarkers = useCallback(async (id: string, markers: RecordingMarker[]) => {
    const updated = await updateRecordingMarkers(id, markers);
    if (updated) {
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
    }
  }, []);

  const handleUpdateNotes = useCallback(async (id: string, notes: string) => {
    const updated = await updateRecordingNotes(id, notes);
    if (updated) {
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
    }
  }, []);

  // Keyboard shortcuts when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping) return;

      if (e.code === 'Space' && view === 'recorder') {
        e.preventDefault();
        if (engine.recorderState === 'idle') {
          engine.startRecording();
        } else if (engine.recorderState === 'recording') {
          engine.pauseRecording();
        } else if (engine.recorderState === 'paused') {
          engine.resumeRecording();
        }
      } else if (
        e.key.toLowerCase() === 'm' &&
        (engine.recorderState === 'recording' || engine.recorderState === 'paused')
      ) {
        e.preventDefault();
        engine.addMarker();
        showToast('مارکر شامل کر دیا گیا۔');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, engine, showToast]);

  const navItems: { id: AppView; label: string; icon: typeof Disc }[] = [
    { id: 'recorder', label: 'ریکارڈر', icon: Disc },
    { id: 'livemic', label: 'لائیو مائیک', icon: Headphones },
    { id: 'voicetyping', label: 'آواز سے لکھیں', icon: Type },
    { id: 'library', label: 'لائبریری', icon: FolderOpen },
  ];

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F1F5F9]">
      {/* Top Bar Contract: 3 clean single-row zones */}
      <header className="sticky top-0 z-30 border-b border-[#262B36] bg-[#0B0D11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setView('recorder')}
            className="font-display text-lg font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0"
          >
            فیلڈ مائیک
          </button>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            aria-label="بنیادی نیویگیشن"
          >
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`relative py-4 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {item.label}
                  {item.id === 'library' && recordings.length > 0 && (
                    <span dir="ltr" className="mr-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                      {recordings.length}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F59E0B]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main workspace */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-12">
        {/* Error notice */}
        {engine.errorMessage && (
          <div
            role="alert"
            className="mb-6 flex items-start justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{engine.errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={engine.clearError}
              aria-label="پیغام بند کریں"
              className="text-[#FCA5A5] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Crash recovery banner */}
        {orphanedSession && (
          <div className="mb-6 flex flex-col gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-[#FEF3C7]">
              <strong className="font-semibold">ادھوری ریکارڈنگ مل گئی ہے</strong>
              <span className="mx-2 text-[#F59E0B]" aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {formatDurationCompact(orphanedSession.durationMs)} ({formatBytes(orphanedSession.sizeBytes)})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRecoverOrphan}
                className="min-h-[40px] rounded-md bg-[#F59E0B] px-4 text-xs font-semibold text-[#0B0D11] hover:bg-[#FBBF24]"
              >
                بحال کریں
              </button>
              <button
                type="button"
                onClick={handleDiscardOrphan}
                className="min-h-[40px] rounded-md border border-[#262B36] bg-[#13161C] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white"
              >
                ختم کریں
              </button>
            </div>
          </div>
        )}

        {view === 'recorder' && (
          <RecorderView
            settings={settings}
            onUpdateSettings={updateSettings}
            devices={engine.devices}
            recorderState={engine.recorderState}
            isMicReady={engine.isMicReady}
            isMonitorActive={engine.isMonitorActive}
            elapsedMs={engine.elapsedMs}
            currentSizeBytes={engine.currentSizeBytes}
            chunkCount={engine.chunkCount}
            sampleRate={engine.sampleRate}
            markers={engine.markers}
            levelDb={engine.levelDb}
            peakHoldDb={engine.peakHoldDb}
            isClipping={engine.isClipping}
            analyserRef={engine.analyserRef}
            storageInfo={storageInfo}
            recentRecordings={recordings}
            onStartRecording={engine.startRecording}
            onPauseRecording={engine.pauseRecording}
            onResumeRecording={engine.resumeRecording}
            onStopRecording={engine.stopRecording}
            onAddMarker={engine.addMarker}
            onToggleMonitor={engine.toggleMonitor}
            onRequestPersist={handleRequestPersist}
            onOpenLibraryItem={(id) => {
              setSelectedLibraryId(id);
              setView('library');
            }}
            onGoToLibrary={() => setView('library')}
            onNotify={showToast}
          />
        )}

        {view === 'livemic' && (
          <LiveMicView
            settings={settings}
            onUpdateSettings={updateSettings}
            onUpdateEQ={updateEQ}
            onResetEQ={resetEQ}
            devices={engine.devices}
            isMonitorActive={engine.isMonitorActive}
            isMicReady={engine.isMicReady}
            recorderState={engine.recorderState}
            levelDb={engine.levelDb}
            peakHoldDb={engine.peakHoldDb}
            isClipping={engine.isClipping}
            analyserRef={engine.analyserRef}
            onToggleMonitor={engine.toggleMonitor}
            onStartRecording={engine.startRecording}
            onGoToRecorder={() => setView('recorder')}
          />
        )}

        <div className={view === 'voicetyping' ? '' : 'hidden'}>
          <VoiceTypingView onNotify={showToast} />
        </div>

        {view === 'library' && (
          <LibraryView
            recordings={recordings}
            initialSelectedId={selectedLibraryId}
            onClearInitialSelected={() => setSelectedLibraryId(null)}
            onRename={handleRename}
            onDelete={handleDelete}
            onUpdateMarkers={handleUpdateMarkers}
            onUpdateNotes={handleUpdateNotes}
            onGoToRecorder={() => setView('recorder')}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Non-intrusive offline indicator */}
      {!isOnline && (
        <div className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-md border border-[#F59E0B]/40 bg-[#13161C] px-3 py-1.5 text-xs font-medium text-[#FEF3C7] md:bottom-4">
          <WifiOff className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
          <span>آف لائن موڈ — ریکارڈنگ اور پلے بیک جاری ہے</span>
        </div>
      )}

      {/* Action toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-4 z-40 rounded-md border border-[#262B36] bg-[#1C2028] px-4 py-2.5 text-xs font-medium text-[#F1F5F9] md:bottom-4"
        >
          {toast}
        </div>
      )}

      {/* Mobile thumb-zone bottom tab bar */}
      <nav
        aria-label="موبائل نیویگیشن"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#262B36] bg-[#0B0D11]/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid h-16 grid-cols-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#F59E0B]' : 'text-[#94A3B8]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
