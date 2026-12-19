import {
  Copy,
  Flag,
  HardDrive,
  Headphones,
  Pause,
  Play,
  ShieldCheck,
  Square,
} from 'lucide-react';
import React, { useState } from 'react';
import { copyText, formatMarkersForCopy } from '../lib/copy';
import {
  formatBytes,
  formatDurationCompact,
  formatTimecode,
  formatTimestamp,
  shortFormatLabel,
} from '../lib/format';
import {
  MAX_FILE_DURATION_MINUTES,
  MAX_FILE_DURATION_MS,
  QUALITY_PRESETS,
  type AudioSettings,
  type RecorderState,
  type RecordingMarker,
  type RecordingMeta,
  type StorageInfo,
  type VisualizerMode,
} from '../types/audio';
import { LiveAudioCanvas } from './AudioCanvas';
import { PeakMeter } from './PeakMeter';

interface RecorderViewProps {
  settings: AudioSettings;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  devices: MediaDeviceInfo[];
  recorderState: RecorderState;
  isMicReady: boolean;
  isMonitorActive: boolean;
  elapsedMs: number;
  currentSizeBytes: number;
  chunkCount: number;
  sampleRate: number;
  markers: RecordingMarker[];
  levelDb: number;
  peakHoldDb: number;
  isClipping: boolean;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  storageInfo: StorageInfo;
  recentRecordings: RecordingMeta[];
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  onAddMarker: (label?: string) => void;
  onToggleMonitor: () => void;
  onRequestPersist: () => void;
  onOpenLibraryItem: (id: string) => void;
  onGoToLibrary: () => void;
  onNotify: (msg: string) => void;
}

export const RecorderView: React.FC<RecorderViewProps> = ({
  settings,
  onUpdateSettings,
  devices,
  recorderState,
  isMicReady,
  isMonitorActive,
  elapsedMs,
  currentSizeBytes,
  chunkCount,
  sampleRate,
  markers,
  levelDb,
  peakHoldDb,
  isClipping,
  analyserRef,
  storageInfo,
  recentRecordings,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onAddMarker,
  onToggleMonitor,
  onRequestPersist,
  onOpenLibraryItem,
  onGoToLibrary,
  onNotify,
}) => {
  const [vizMode, setVizMode] = useState<VisualizerMode>('oscilloscope');

  const isActive = recorderState === 'recording' || recorderState === 'paused';
  const isRecording = recorderState === 'recording';
  const isSaving = recorderState === 'saving';

  const activePreset =
    QUALITY_PRESETS.find((p) => p.id === settings.quality) ?? QUALITY_PRESETS[1];

  const usagePct =
    storageInfo.supported && storageInfo.quotaBytes > 0
      ? Math.min(100, (storageInfo.usageBytes / storageInfo.quotaBytes) * 100)
      : 0;

  const handleCopyTimecode = async () => {
    const ok = await copyText(formatTimecode(elapsedMs, true));
    onNotify(ok ? 'وقت کاپی ہو گیا۔' : 'کاپی نہیں ہو سکا۔');
  };

  const handleCopyLiveMarkers = async () => {
    const ok = await copyText(formatMarkersForCopy(markers));
    onNotify(ok ? 'تمام مارکرز کاپی ہو گئے۔' : 'کاپی نہیں ہو سکا۔');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Main recording stage */}
        <section className="space-y-6 rounded-xl border border-[#262B36] bg-[#13161C] p-5 sm:p-8 lg:col-span-8">
          {/* Header line */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
              <span
                className={
                  isRecording
                    ? 'font-semibold text-[#EF4444]'
                    : recorderState === 'paused'
                    ? 'font-semibold text-[#F59E0B]'
                    : 'text-[#94A3B8]'
                }
              >
                {isRecording
                  ? '● ریکارڈنگ جاری ہے'
                  : recorderState === 'paused'
                  ? '❚❚ روکا گیا'
                  : isSaving
                  ? 'محفوظ ہو رہا ہے...'
                  : 'تیار · ریکارڈ کرنے کے لیے دبا دیں'}
              </span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums">{(sampleRate / 1000).toFixed(1)} kHz</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums">{activePreset.hint}</span>
            </div>

            <div className="flex items-center gap-1 rounded-md border border-[#262B36] bg-[#0B0D11] p-1">
              <button
                type="button"
                onClick={() => setVizMode('oscilloscope')}
                className={`min-h-[32px] rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  vizMode === 'oscilloscope'
                    ? 'bg-[#1C2028] text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                آواز کی لہر
              </button>
              <button
                type="button"
                onClick={() => setVizMode('spectrum')}
                className={`min-h-[32px] rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  vizMode === 'spectrum'
                    ? 'bg-[#1C2028] text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                اسپیکٹرم
              </button>
            </div>
          </div>

          {/* Dominant timecode */}
          <div className="py-2 text-center">
            <div className="inline-flex items-center gap-3">
              <div
                dir="ltr"
                className="font-mono text-[clamp(2.5rem,7vw,4.75rem)] font-semibold leading-none tracking-tight text-[#F1F5F9] tabular-nums"
                aria-live="off"
              >
                {formatTimecode(elapsedMs, true)}
              </div>
              {elapsedMs > 0 && (
                <button
                  type="button"
                  onClick={handleCopyTimecode}
                  title="وقت کاپی کریں"
                  aria-label="وقت کاپی کریں"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#262B36] bg-[#0B0D11] text-[#94A3B8] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[#94A3B8] tabular-nums">
              <span>
                {isActive
                  ? `${formatBytes(currentSizeBytes)} آلے پر محفوظ`
                  : 'آواز براہ راست آپ کے آلے پر محفوظ ہوتی ہے'}
              </span>
              {isActive ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{chunkCount} حصے محفوظ</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>فی فائل حد: {MAX_FILE_DURATION_MINUTES} منٹ (5 گھنٹے)</span>
                </>
              )}
            </div>

            {isActive && (
              <div className="mx-auto mt-4 max-w-md space-y-1.5">
                <div dir="ltr" className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C2028]">
                  <div
                    className="h-full rounded-full bg-[#EF4444] transition-all duration-200"
                    style={{
                      width: `${Math.min(100, (elapsedMs / MAX_FILE_DURATION_MS) * 100)}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#64748B] tabular-nums">
                  <span>فی فائل حد: {MAX_FILE_DURATION_MINUTES} منٹ</span>
                  <span>
                    باقی وقت:{' '}
                    <span dir="ltr" className="font-mono text-[#CBD5E1]">
                      {formatTimecode(Math.max(0, MAX_FILE_DURATION_MS - elapsedMs), false)}
                    </span>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Visualizer canvas */}
          <div className="rounded-lg border border-[#262B36] bg-[#0B0D11] p-3 sm:p-4">
            <LiveAudioCanvas
              analyserRef={analyserRef}
              mode={vizMode}
              active={isMicReady || isActive || isMonitorActive}
              isRecording={isRecording}
              className="h-40 w-full sm:h-48"
            />
          </div>

          {/* Peak meter */}
          <PeakMeter levelDb={levelDb} peakHoldDb={peakHoldDb} isClipping={isClipping} />

          {/* Transport controls */}
          <div className="flex items-center justify-center gap-4 border-t border-[#262B36] pt-6 sm:gap-6">
            {isActive ? (
              <>
                <button
                  type="button"
                  onClick={() => (isRecording ? onPauseRecording() : onResumeRecording())}
                  disabled={isSaving}
                  aria-label={isRecording ? 'ریکارڈنگ روکیں' : 'ریکارڈنگ جاری رکھیں'}
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-[#262B36] bg-[#1C2028] text-[#F1F5F9] transition-all duration-150 hover:border-[#475569] hover:bg-[#262B36] active:scale-95 disabled:opacity-50"
                >
                  {isRecording ? (
                    <Pause className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Play className="h-5 w-5 translate-x-[1px]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onStopRecording}
                  disabled={isSaving}
                  aria-label="ریکارڈنگ بند کر کے محفوظ کریں"
                  className="flex h-20 w-20 items-center justify-center rounded-full bg-[#EF4444] text-white transition-all duration-150 hover:bg-[#F87171] active:scale-95 disabled:opacity-50"
                >
                  <Square className="h-7 w-7 fill-current" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onAddMarker()}
                  disabled={isSaving}
                  aria-label="ٹائم مارکر لگائیں"
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-[#262B36] bg-[#1C2028] text-[#F1F5F9] transition-all duration-150 hover:border-[#F59E0B] hover:text-[#F59E0B] active:scale-95 disabled:opacity-50"
                >
                  <Flag className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onToggleMonitor}
                  disabled={isSaving}
                  title={isMonitorActive ? 'لائیو سننا بند کریں' : 'آواز لائیو سنیں'}
                  className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                    isMonitorActive
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                      : 'border-[#262B36] bg-[#1C2028] text-[#CBD5E1] hover:border-[#475569] hover:text-[#F1F5F9]'
                  }`}
                >
                  <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isMonitorActive ? 'مانیٹر آن' : 'لائیو سنیں'}</span>
                </button>

                <button
                  type="button"
                  onClick={onStartRecording}
                  disabled={isSaving}
                  aria-label="ریکارڈنگ شروع کریں"
                  className="flex h-20 w-20 items-center justify-center rounded-full border-[5px] border-[#262B36] bg-[#EF4444] transition-all duration-150 hover:scale-[1.03] hover:bg-[#F87171] active:scale-95 disabled:opacity-50"
                >
                  <span className="h-6 w-6 rounded-full bg-white" />
                </button>

                <div className="hidden sm:block text-xs text-[#64748B] w-[128px] text-center">
                  شارٹ کٹ: <kbd className="rounded border border-[#262B36] bg-[#0B0D11] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">Space</kbd>
                </div>
              </>
            )}
          </div>

          {/* Active recording markers */}
          {markers.length > 0 && (
            <div className="border-t border-[#262B36] pt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[#94A3B8]">
                  مارکرز ({markers.length})
                </span>
                <button
                  type="button"
                  onClick={handleCopyLiveMarkers}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F59E0B] hover:text-[#FBBF24]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>مارکرز کاپی کریں</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {markers.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1] tabular-nums"
                  >
                    <Flag className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                    <span dir="ltr" className="font-mono">{formatDurationCompact(m.timeMs)}</span>
                    <span className="text-[#64748B]">{m.label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right studio controls & storage inspector */}
        <aside className="space-y-6 rounded-xl border border-[#262B36] bg-[#13161C] p-6 lg:col-span-4">
          {/* Input source */}
          <div className="space-y-2">
            <label htmlFor="rec-mic-select" className="block text-xs font-medium text-[#94A3B8]">
              مائیکروفون ان پٹ
            </label>
            <select
              id="rec-mic-select"
              value={settings.deviceId}
              disabled={isActive}
              onChange={(e) => onUpdateSettings({ deviceId: e.target.value })}
              className="w-full min-h-[44px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#F59E0B] focus:outline-none disabled:opacity-60"
            >
              <option value="default">سسٹم کا ڈیفالٹ مائیکروفون</option>
              {devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `مائیکروفون ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          {/* Quality preset */}
          <div className="space-y-2.5 border-t border-[#262B36] pt-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#94A3B8]">ریکارڈنگ کوالٹی</span>
              <span dir="ltr" className="font-mono text-[#CBD5E1] tabular-nums">
                ~{activePreset.approxMbPerHour} MB/hr
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#262B36] bg-[#0B0D11] p-1">
              {QUALITY_PRESETS.map((preset) => {
                const selected = settings.quality === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isActive}
                    onClick={() => onUpdateSettings({ quality: preset.id })}
                    className={`min-h-[44px] rounded-md px-2 py-1.5 text-center transition-colors disabled:opacity-60 ${
                      selected
                        ? 'bg-[#1C2028] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{preset.label}</span>
                    <span dir="ltr" className="block font-mono text-[10px] text-[#64748B] tabular-nums">
                      {preset.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Gain boost */}
          <div className="space-y-2 border-t border-[#262B36] pt-5">
            <div className="flex items-center justify-between">
              <label htmlFor="rec-gain" className="text-xs font-medium text-[#94A3B8]">
                ان پٹ آواز (Gain)
              </label>
              <span dir="ltr" className="font-mono text-xs font-semibold text-[#F59E0B] tabular-nums">
                {Math.round(settings.gain * 100)}%
              </span>
            </div>
            <input
              id="rec-gain"
              type="range"
              min={0}
              max={3}
              step={0.05}
              value={settings.gain}
              onChange={(e) => onUpdateSettings({ gain: parseFloat(e.target.value) })}
              className="studio-slider"
            />
          </div>

          {/* Signal processing toggles */}
          <div className="space-y-2.5 border-t border-[#262B36] pt-5">
            <span className="block text-xs font-medium text-[#94A3B8]">آواز کی صفائی</span>
            {(
              [
                { key: 'noiseSuppression', label: 'شور میں کمی' },
                { key: 'echoCancellation', label: 'ایکو کنٹرول' },
                { key: 'lowCutFilter', label: 'ہوا اور گونج فلٹر (85 Hz)' },
                { key: 'limiter', label: 'آواز پھٹنے سے بچاؤ (لمیٹر)' },
              ] as const
            ).map((opt) => {
              const checked = settings[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => onUpdateSettings({ [opt.key]: !checked })}
                  className="flex w-full min-h-[42px] items-center justify-between rounded-md border border-[#262B36] bg-[#0F1217] px-3 py-2 text-right text-sm text-[#E2E8F0] transition-colors hover:border-[#3B4252]"
                >
                  <span>{opt.label}</span>
                  <span
                    dir="ltr"
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ${
                      checked ? 'bg-[#F59E0B]' : 'bg-[#262B36]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-[#0B0D11] transition-transform duration-150 ${
                        checked ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Local storage capacity */}
          <div className="space-y-3 border-t border-[#262B36] pt-5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#94A3B8]">
                <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                آلے کی اسٹوریج
              </span>
              <span dir="ltr" className="font-mono text-[#E2E8F0] tabular-nums">
                {storageInfo.supported
                  ? `${formatBytes(storageInfo.freeBytes)} free`
                  : 'لامحدود'}
              </span>
            </div>

            {storageInfo.supported && storageInfo.quotaBytes > 0 && (
              <div className="space-y-1.5">
                <div dir="ltr" className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C2028]">
                  <div
                    className="h-full rounded-full bg-[#F59E0B] transition-all duration-300"
                    style={{ width: `${Math.max(1.5, usagePct)}%` }}
                  />
                </div>
                <div dir="ltr" className="flex justify-between font-mono text-[10px] text-[#64748B] tabular-nums">
                  <span>{formatBytes(storageInfo.usageBytes)} used</span>
                  <span>{formatBytes(storageInfo.quotaBytes)} total</span>
                </div>
              </div>
            )}

            {storageInfo.supported && !storageInfo.persisted && (
              <button
                type="button"
                onClick={onRequestPersist}
                className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-md border border-[#262B36] bg-[#0F1217] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#F59E0B] hover:text-[#F1F5F9]"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
                <span>ریکارڈنگز کو خودکار ڈیلیٹ ہونے سے محفوظ کریں</span>
              </button>
            )}
            {storageInfo.persisted && (
              <p className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
                <span>مستقل اسٹوریج محفوظ کر دیا گیا ہے۔</span>
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Recent takes strip */}
      {recentRecordings.length > 0 && (
        <section className="space-y-3 border-t border-[#262B36] pt-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">حالیہ ریکارڈنگز</h2>
            <button
              type="button"
              onClick={onGoToLibrary}
              className="text-sm font-medium text-[#F59E0B] transition-colors hover:text-[#FBBF24]"
            >
              لائبریری کھولیں
            </button>
          </div>

          <div className="divide-y divide-[#262B36] border-y border-[#262B36]">
            {recentRecordings.slice(0, 4).map((rec) => (
              <button
                key={rec.id}
                type="button"
                onClick={() => onOpenLibraryItem(rec.id)}
                className="flex w-full min-h-[60px] items-center justify-between gap-4 py-3 text-right transition-colors hover:bg-[#13161C] px-2 -mx-2 rounded-md"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#F1F5F9]">{rec.title}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#64748B] tabular-nums">
                    <span>{formatTimestamp(rec.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono">{shortFormatLabel(rec.mimeType)}</span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono">{formatBytes(rec.sizeBytes)}</span>
                  </div>
                </div>
                <span dir="ltr" className="font-mono text-sm text-[#CBD5E1] tabular-nums shrink-0">
                  {formatDurationCompact(rec.durationMs)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
