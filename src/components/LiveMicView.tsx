import { AlertTriangle, Disc, Headphones, Mic, RotateCcw } from 'lucide-react';
import React from 'react';
import type { AudioSettings, EQSettings, RecorderState } from '../types/audio';
import { LiveAudioCanvas } from './AudioCanvas';
import { PeakMeter } from './PeakMeter';

interface LiveMicViewProps {
  settings: AudioSettings;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  onUpdateEQ: (patch: Partial<EQSettings>) => void;
  onResetEQ: () => void;
  devices: MediaDeviceInfo[];
  isMonitorActive: boolean;
  isMicReady: boolean;
  recorderState: RecorderState;
  levelDb: number;
  peakHoldDb: number;
  isClipping: boolean;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  onToggleMonitor: () => void;
  onStartRecording: () => void;
  onGoToRecorder: () => void;
}

export const LiveMicView: React.FC<LiveMicViewProps> = ({
  settings,
  onUpdateSettings,
  onUpdateEQ,
  onResetEQ,
  devices,
  isMonitorActive,
  isMicReady,
  recorderState,
  levelDb,
  peakHoldDb,
  isClipping,
  analyserRef,
  onToggleMonitor,
  onStartRecording,
  onGoToRecorder,
}) => {
  const gainPct = Math.round(settings.gain * 100);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Main live output stage */}
      <section className="space-y-6 rounded-xl border border-[#262B36] bg-[#13161C] p-6 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              لائیو مائیکروفون
            </h1>
            <p className="mt-1 text-sm text-[#94A3B8]">
              اپنی آواز بغیر انٹرنیٹ براہ راست ہیڈفون یا اسپیکر پر بلند کریں۔
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (recorderState === 'idle') {
                onStartRecording();
              }
              onGoToRecorder();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#262B36] bg-[#1C2028] px-4 py-2 text-sm font-medium text-[#F1F5F9] transition-colors hover:border-[#3B4252] hover:bg-[#232834] whitespace-nowrap shrink-0"
          >
            <Disc className="h-4 w-4 text-[#EF4444]" aria-hidden="true" />
            <span>{recorderState === 'idle' ? 'آواز ریکارڈ کریں' : 'ریکارڈنگ دیکھیں'}</span>
          </button>
        </div>

        {/* Feedback caution */}
        <div className="flex items-start gap-3 rounded-lg border border-[#262B36] bg-[#0F1217] p-4 text-sm text-[#CBD5E1]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
          <p className="leading-relaxed">
            سیٹی یا گونج سے بچنے کے لیے ہیڈفون استعمال کریں یا اسپیکر کا رخ مائیکروفون سے دور رکھیں۔ 100% سے زیادہ آواز بڑھاتے وقت حفاظتی لمیٹر آن رکھیں۔
          </p>
        </div>

        {/* Spectrum viewport */}
        <div className="rounded-lg border border-[#262B36] bg-[#0B0D11] p-4">
          <div className="mb-3 flex items-center justify-between text-xs text-[#94A3B8]">
            <span>فریکوئنسی ڈسپلے</span>
            <span className={isMonitorActive ? 'font-medium text-[#F59E0B]' : 'text-[#64748B]'}>
              {isMonitorActive ? 'آؤٹ پٹ جاری ہے' : 'خاموش'}
            </span>
          </div>
          <LiveAudioCanvas
            analyserRef={analyserRef}
            mode="spectrum"
            active={isMicReady || isMonitorActive || recorderState !== 'idle'}
            isRecording={recorderState === 'recording'}
            className="h-44 w-full"
          />
        </div>

        <PeakMeter levelDb={levelDb} peakHoldDb={peakHoldDb} isClipping={isClipping} />

        {/* Primary monitor toggle */}
        <div className="flex flex-col items-center justify-between gap-4 border-t border-[#262B36] pt-6 sm:flex-row">
          <div className="text-center sm:text-right">
            <div className="text-sm font-semibold text-[#F1F5F9]">
              {isMonitorActive ? 'لائیو مائیک آن ہے' : 'لائیو آؤٹ پٹ بند ہے'}
            </div>
            <div className="mt-0.5 text-xs text-[#94A3B8]">
              {isMonitorActive
                ? 'آواز براہ راست بغیر انٹرنیٹ آؤٹ پٹ پر جا رہی ہے۔'
                : 'اپنی آواز اسپیکر یا ہیڈفون پر سننے کے لیے بٹن دبائیں۔'}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMonitor}
            className={`inline-flex min-h-[52px] min-w-[200px] items-center justify-center gap-2.5 rounded-lg px-6 py-3 text-sm font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 ${
              isMonitorActive
                ? 'bg-[#F59E0B] text-[#0B0D11] hover:bg-[#FBBF24]'
                : 'bg-[#F1F5F9] text-[#0B0D11] hover:bg-white'
            }`}
          >
            {isMonitorActive ? (
              <Headphones className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isMonitorActive ? 'لائیو مائیک بند کریں' : 'لائیو مائیک شروع کریں'}</span>
          </button>
        </div>
      </section>

      {/* Right tone & boost console */}
      <aside className="space-y-6 rounded-xl border border-[#262B36] bg-[#13161C] p-6 lg:col-span-4">
        <div className="space-y-2">
          <label htmlFor="live-mic-device" className="block text-xs font-medium text-[#94A3B8]">
            مائیکروفون منتخب کریں
          </label>
          <select
            id="live-mic-device"
            value={settings.deviceId}
            onChange={(e) => onUpdateSettings({ deviceId: e.target.value })}
            className="w-full min-h-[44px] rounded-md border border-[#262B36] bg-[#0B0D11] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#F59E0B] focus:outline-none"
          >
            <option value="default">سسٹم کا ڈیفالٹ مائیکروفون</option>
            {devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `مائیکروفون ${i + 1}`}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2 border-t border-[#262B36] pt-5">
          <div className="flex items-center justify-between">
            <label htmlFor="live-gain" className="text-xs font-medium text-[#94A3B8]">
              مائیک بوسٹ (آواز بڑھائیں)
            </label>
            <span dir="ltr" className="font-mono text-sm font-semibold text-[#F59E0B] tabular-nums">
              {gainPct}%
            </span>
          </div>
          <input
            id="live-gain"
            type="range"
            min={0}
            max={3}
            step={0.05}
            value={settings.gain}
            onChange={(e) => onUpdateSettings({ gain: parseFloat(e.target.value) })}
            className="studio-slider"
          />
          <div dir="ltr" className="flex justify-between font-mono text-[10px] text-[#64748B] tabular-nums">
            <span>0%</span>
            <span>100%</span>
            <span>200%</span>
            <span>300%</span>
          </div>
        </div>

        <div className="space-y-4 border-t border-[#262B36] pt-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium text-[#94A3B8]">آواز ایکولائزر (3 بینڈ)</h2>
            <button
              type="button"
              onClick={onResetEQ}
              className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] transition-colors hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>ری سیٹ</span>
            </button>
          </div>

          {(
            [
              { key: 'bass', label: 'بیس (Bass · 120 Hz)' },
              { key: 'mid', label: 'مڈ (Mid · 1 kHz)' },
              { key: 'treble', label: 'ٹریبل (Treble · 4 kHz)' },
            ] as const
          ).map((band) => {
            const val = settings.eq[band.key];
            return (
              <div key={band.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={`eq-${band.key}`} className="text-[#CBD5E1]">
                    {band.label}
                  </label>
                  <span dir="ltr" className="font-mono text-[#E2E8F0] tabular-nums">
                    {val > 0 ? `+${val}` : val} dB
                  </span>
                </div>
                <input
                  id={`eq-${band.key}`}
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={val}
                  onChange={(e) => onUpdateEQ({ [band.key]: parseInt(e.target.value, 10) })}
                  className="studio-slider"
                />
              </div>
            );
          })}
        </div>

        <div className="space-y-3 border-t border-[#262B36] pt-5">
          <h2 className="text-xs font-medium text-[#94A3B8]">حفاظتی سیٹنگز</h2>
          {(
            [
              {
                key: 'limiter',
                label: 'حفاظتی لمیٹر',
                hint: 'تیز آواز پر پھٹنے سے بچاتا ہے',
              },
              {
                key: 'lowCutFilter',
                label: 'ہوا اور شور فلٹر (85 Hz)',
                hint: 'ہلکی گونج اور جھٹکے کم کرتا ہے',
              },
              {
                key: 'echoCancellation',
                label: 'ایکو کنٹرول',
                hint: 'اسپیکر کی گونج روکتا ہے',
              },
              {
                key: 'noiseSuppression',
                label: 'شور میں کمی',
                hint: 'پنکھے یا کمرے کی آواز کم کرتا ہے',
              },
            ] as const
          ).map((item) => {
            const checked = settings[item.key];
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => onUpdateSettings({ [item.key]: !checked })}
                className="flex w-full min-h-[48px] items-center justify-between gap-3 rounded-lg border border-[#262B36] bg-[#0F1217] px-3.5 py-2.5 text-right transition-colors hover:border-[#3B4252]"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[#F1F5F9]">{item.label}</span>
                  <span className="block text-xs text-[#64748B] truncate">{item.hint}</span>
                </span>
                <span
                  dir="ltr"
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
                    checked ? 'bg-[#F59E0B]' : 'bg-[#262B36]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-[#0B0D11] transition-transform duration-150 ${
                      checked ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
