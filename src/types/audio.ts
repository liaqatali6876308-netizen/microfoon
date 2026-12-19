export type AppView = 'recorder' | 'livemic' | 'voicetyping' | 'library';

export const MAX_FILE_DURATION_MINUTES = 300;
export const MAX_FILE_DURATION_MS = MAX_FILE_DURATION_MINUTES * 60 * 1000;

export type VisualizerMode = 'oscilloscope' | 'spectrum';

export type QualityPresetId = 'voice' | 'standard' | 'studio' | 'high';

export interface QualityPreset {
  id: QualityPresetId;
  label: string;
  bitrate: number;
  hint: string;
  approxMbPerHour: number;
}

export interface RecordingMarker {
  id: string;
  timeMs: number;
  label: string;
}

export interface RecordingMeta {
  id: string;
  title: string;
  createdAt: number;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  chunkCount: number;
  sampleRate: number;
  bitrate: number;
  peaks: number[];
  markers: RecordingMarker[];
  notes?: string;
}

export interface ActiveSession {
  id: string;
  title: string;
  startedAt: number;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  chunkCount: number;
  sampleRate: number;
  bitrate: number;
  peaks: number[];
  markers: RecordingMarker[];
  notes?: string;
  updatedAt: number;
}

export interface EQSettings {
  bass: number;   // dB -12 to +12 (120Hz lowshelf)
  mid: number;    // dB -12 to +12 (1000Hz peaking)
  treble: number; // dB -12 to +12 (4000Hz highshelf)
}

export interface AudioSettings {
  deviceId: string;
  quality: QualityPresetId;
  gain: number;              // 0 to 3.0 (300% boost)
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  lowCutFilter: boolean;     // 80Hz high-pass rumble cut
  limiter: boolean;          // DynamicsCompressor safety limiter
  eq: EQSettings;
}

export interface StorageInfo {
  usageBytes: number;
  quotaBytes: number;
  freeBytes: number;
  persisted: boolean;
  supported: boolean;
}

export type RecorderState = 'idle' | 'recording' | 'paused' | 'saving';

export const QUALITY_PRESETS: QualityPreset[] = [
  { id: 'voice', label: 'آواز', bitrate: 32000, hint: '32 kbps', approxMbPerHour: 14 },
  { id: 'standard', label: 'معیاری', bitrate: 64000, hint: '64 kbps', approxMbPerHour: 29 },
  { id: 'studio', label: 'اسٹوڈیو', bitrate: 128000, hint: '128 kbps', approxMbPerHour: 58 },
  { id: 'high', label: 'اعلیٰ', bitrate: 192000, hint: '192 kbps', approxMbPerHour: 86 },
];

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  deviceId: 'default',
  quality: 'standard',
  gain: 1.0,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: false,
  lowCutFilter: false,
  limiter: true,
  eq: { bass: 0, mid: 0, treble: 0 },
};
