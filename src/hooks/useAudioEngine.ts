import { useCallback, useEffect, useRef, useState } from 'react';
import { appendChunk, createSession, finalizeSession, updateSessionMeta } from '../lib/db';
import { defaultRecordingTitle, getSupportedMimeType } from '../lib/format';
import {
  MAX_FILE_DURATION_MS,
  QUALITY_PRESETS,
  type ActiveSession,
  type AudioSettings,
  type RecorderState,
  type RecordingMarker,
  type RecordingMeta,
} from '../types/audio';

const CHUNK_TIMESLICE_MS = 4000; // Stream chunks to IndexedDB every 4s for unlimited length
const MAX_PEAK_SAMPLES = 240;

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface UseAudioEngineOptions {
  settings: AudioSettings;
  onRecordingSaved: (meta: RecordingMeta) => void;
  onStorageChanged: () => void;
  onLimitReached?: () => void;
}

export function useAudioEngine({
  settings,
  onRecordingSaved,
  onStorageChanged,
  onLimitReached,
}: UseAudioEngineOptions) {
  const [recorderState, setRecorderState] = useState<RecorderState>('idle');
  const [isMonitorActive, setIsMonitorActive] = useState(false);
  const [isMicReady, setIsMicReady] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [currentSizeBytes, setCurrentSizeBytes] = useState(0);
  const [chunkCount, setChunkCount] = useState(0);
  const [sampleRate, setSampleRate] = useState<number>(48000);
  const [markers, setMarkers] = useState<RecordingMarker[]>([]);
  const [levelDb, setLevelDb] = useState(-60);
  const [peakHoldDb, setPeakHoldDb] = useState(-60);
  const [isClipping, setIsClipping] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const lowCutRef = useRef<BiquadFilterNode | null>(null);
  const bassEqRef = useRef<BiquadFilterNode | null>(null);
  const midEqRef = useRef<BiquadFilterNode | null>(null);
  const trebleEqRef = useRef<BiquadFilterNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const limiterRef = useRef<DynamicsCompressorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const recordDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Session refs to prevent stale closures during multi-hour recordings
  const sessionIdRef = useRef<string | null>(null);
  const sessionTitleRef = useRef<string>('');
  const sessionStartTsRef = useRef<number>(0);
  const sessionMimeRef = useRef<string>('');
  const sessionBitrateRef = useRef<number>(64000);
  const accumulatedMsRef = useRef<number>(0);
  const segmentStartPerfRef = useRef<number>(0);
  const chunkIndexRef = useRef<number>(0);
  const sizeBytesRef = useRef<number>(0);
  const peaksRef = useRef<number[]>([]);
  const markersRef = useRef<RecordingMarker[]>([]);
  const pendingWritesRef = useRef<Promise<void>[]>([]);
  const peakHoldRef = useRef(-60);
  const lastPeakResetRef = useRef(0);
  const lastPeakSampleRef = useRef(0);
  const clipUntilRef = useRef(0);
  const limitTriggeredRef = useRef(false);
  const onLimitReachedRef = useRef(onLimitReached);
  onLimitReachedRef.current = onLimitReached;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list.filter((d) => d.kind === 'audioinput');
      setDevices(inputs);
    } catch {
      // Device enumeration can fail before permission; ignore silently
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    if (!navigator.mediaDevices?.addEventListener) return;
    navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  const applyDspParams = useCallback((nextSettings: AudioSettings) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;

    if (gainRef.current) {
      gainRef.current.gain.setTargetAtTime(nextSettings.gain, now, 0.02);
    }
    if (lowCutRef.current) {
      lowCutRef.current.frequency.setTargetAtTime(nextSettings.lowCutFilter ? 85 : 10, now, 0.02);
    }
    if (bassEqRef.current) {
      bassEqRef.current.gain.setTargetAtTime(nextSettings.eq.bass, now, 0.02);
    }
    if (midEqRef.current) {
      midEqRef.current.gain.setTargetAtTime(nextSettings.eq.mid, now, 0.02);
    }
    if (trebleEqRef.current) {
      trebleEqRef.current.gain.setTargetAtTime(nextSettings.eq.treble, now, 0.02);
    }
    if (limiterRef.current) {
      limiterRef.current.threshold.setTargetAtTime(nextSettings.limiter ? -3 : 0, now, 0.02);
      limiterRef.current.ratio.setTargetAtTime(nextSettings.limiter ? 16 : 1, now, 0.02);
    }
  }, []);

  useEffect(() => {
    applyDspParams(settings);
  }, [settings, applyDspParams]);

  const acquireWakeLock = useCallback(async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
    } catch {
      // Wake lock may be denied on desktop or low-battery mode
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Ignore release errors
      }
      wakeLockRef.current = null;
    }
  }, []);

  const tearDownAudioGraph = useCallback(() => {
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((t) => t.stop());
      rawStreamRef.current = null;
    }
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    lowCutRef.current = null;
    bassEqRef.current = null;
    midEqRef.current = null;
    trebleEqRef.current = null;
    gainRef.current = null;
    limiterRef.current = null;
    analyserRef.current = null;
    monitorGainRef.current = null;
    recordDestRef.current = null;
    setIsMicReady(false);
  }, []);

  const ensureMicReady = useCallback(
    async (forceReopen = false): Promise<boolean> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMessage('یہ براؤزر مائیکروفون ریکارڈنگ کو سپورٹ نہیں کرتا۔ براہ کرم Chrome، Edge یا Safari استعمال کریں۔');
        return false;
      }

      if (audioCtxRef.current && rawStreamRef.current && !forceReopen) {
        if (audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => undefined);
        }
        return true;
      }

      if (forceReopen) {
        tearDownAudioGraph();
      }

      const current = settingsRef.current;
      try {
        setErrorMessage(null);
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: current.echoCancellation,
          noiseSuppression: current.noiseSuppression,
          autoGainControl: current.autoGainControl,
          channelCount: 1,
        };
        if (current.deviceId && current.deviceId !== 'default') {
          audioConstraints.deviceId = { exact: current.deviceId };
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        } catch {
          // Fallback if saved deviceId is unplugged
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: current.echoCancellation,
              noiseSuppression: current.noiseSuppression,
              autoGainControl: current.autoGainControl,
            },
          });
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx({ latencyHint: 'interactive' });
        ctx.onstatechange = () => {
          if (
            ctx.state === 'suspended' &&
            (recorderRef.current?.state === 'recording' || (monitorGainRef.current?.gain.value ?? 0) > 0)
          ) {
            ctx.resume().catch(() => undefined);
          }
        };
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        const source = ctx.createMediaStreamSource(stream);

        const lowCut = ctx.createBiquadFilter();
        lowCut.type = 'highpass';
        lowCut.frequency.value = current.lowCutFilter ? 85 : 10;
        lowCut.Q.value = 0.707;

        const bass = ctx.createBiquadFilter();
        bass.type = 'lowshelf';
        bass.frequency.value = 120;
        bass.gain.value = current.eq.bass;

        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1000;
        mid.Q.value = 1.0;
        mid.gain.value = current.eq.mid;

        const treble = ctx.createBiquadFilter();
        treble.type = 'highshelf';
        treble.frequency.value = 4000;
        treble.gain.value = current.eq.treble;

        const gain = ctx.createGain();
        gain.gain.value = current.gain;

        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = current.limiter ? -3 : 0;
        limiter.knee.value = 6;
        limiter.ratio.value = current.limiter ? 16 : 1;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.12;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.78;

        const recordDest = ctx.createMediaStreamDestination();
        const monitorGain = ctx.createGain();
        monitorGain.gain.value = isMonitorActive ? 1 : 0;

        source.connect(lowCut);
        lowCut.connect(bass);
        bass.connect(mid);
        mid.connect(treble);
        treble.connect(gain);
        gain.connect(limiter);
        limiter.connect(analyser);
        analyser.connect(recordDest);
        limiter.connect(monitorGain);
        monitorGain.connect(ctx.destination);

        audioCtxRef.current = ctx;
        rawStreamRef.current = stream;
        sourceRef.current = source;
        lowCutRef.current = lowCut;
        bassEqRef.current = bass;
        midEqRef.current = mid;
        trebleEqRef.current = treble;
        gainRef.current = gain;
        limiterRef.current = limiter;
        analyserRef.current = analyser;
        monitorGainRef.current = monitorGain;
        recordDestRef.current = recordDest;

        setSampleRate(ctx.sampleRate);
        setIsMicReady(true);
        await refreshDevices();
        return true;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage('مائیکروفون کی اجازت بند ہے۔ براہ کرم براؤزر سیٹنگز میں مائیکروفون کی اجازت دیں اور دوبارہ کوشش کریں۔');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage('اس آلے پر کوئی مائیکروفون نہیں ملا۔ مائیکروفون لگا کر دوبارہ کوشش کریں۔');
        } else {
          setErrorMessage('مائیکروفون شروع نہیں ہو سکا۔ چیک کریں کہ کوئی دوسری ایپ اسے استعمال تو نہیں کر رہی۔');
        }
        return false;
      }
    },
    [isMonitorActive, refreshDevices, tearDownAudioGraph]
  );

  // Reopen stream when hardware constraint settings change while idle/monitoring
  const hardwareKey = `${settings.deviceId}|${settings.noiseSuppression}|${settings.echoCancellation}|${settings.autoGainControl}`;
  const prevHardwareKeyRef = useRef(hardwareKey);
  useEffect(() => {
    if (prevHardwareKeyRef.current === hardwareKey) return;
    prevHardwareKeyRef.current = hardwareKey;
    if (isMicReady && recorderState === 'idle') {
      ensureMicReady(true);
    }
  }, [hardwareKey, isMicReady, recorderState, ensureMicReady]);

  // Meter & elapsed timer animation loop
  useEffect(() => {
    let rafId = 0;
    const timeData = new Float32Array(1024);

    const tick = (now: number) => {
      if (analyserRef.current && (isMicReady || recorderState === 'recording' || isMonitorActive)) {
        analyserRef.current.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = timeData[i];
          const abs = Math.abs(v);
          if (abs > peak) peak = abs;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const db = rms > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        const peakDb = peak > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(peak))) : -60;

        setLevelDb(db);
        if (peakDb >= peakHoldRef.current) {
          peakHoldRef.current = peakDb;
          lastPeakResetRef.current = now;
          setPeakHoldDb(peakDb);
        } else if (now - lastPeakResetRef.current > 1800) {
          peakHoldRef.current = Math.max(db, peakHoldRef.current - 1.2);
          setPeakHoldDb(peakHoldRef.current);
        }

        if (peak >= 0.98) {
          clipUntilRef.current = now + 900;
          setIsClipping(true);
        } else if (now > clipUntilRef.current) {
          setIsClipping(false);
        }

        // Downsampled peak history for waveform preview during unlimited recordings
        if (recorderState === 'recording' && now - lastPeakSampleRef.current >= 160) {
          lastPeakSampleRef.current = now;
          const list = peaksRef.current;
          list.push(Number(Math.min(1, peak).toFixed(3)));
          if (list.length > MAX_PEAK_SAMPLES * 2) {
            const compressed: number[] = [];
            for (let i = 0; i < list.length; i += 2) {
              compressed.push(Math.max(list[i], list[i + 1] ?? 0));
            }
            peaksRef.current = compressed;
          }
        }
      } else {
        setLevelDb(-60);
        setPeakHoldDb(-60);
        setIsClipping(false);
      }

      if (recorderState === 'recording') {
        const nextElapsed =
          accumulatedMsRef.current + (performance.now() - segmentStartPerfRef.current);
        if (nextElapsed >= MAX_FILE_DURATION_MS) {
          setElapsedMs(MAX_FILE_DURATION_MS);
          if (!limitTriggeredRef.current) {
            limitTriggeredRef.current = true;
            onLimitReachedRef.current?.();
          }
        } else {
          setElapsedMs(nextElapsed);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isMicReady, isMonitorActive, recorderState]);

  const toggleMonitor = useCallback(async () => {
    if (isMonitorActive) {
      if (monitorGainRef.current && audioCtxRef.current) {
        monitorGainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.015);
      }
      setIsMonitorActive(false);
      return;
    }

    const ok = await ensureMicReady();
    if (!ok) return;
    if (monitorGainRef.current && audioCtxRef.current) {
      monitorGainRef.current.gain.setTargetAtTime(1, audioCtxRef.current.currentTime, 0.025);
    }
    setIsMonitorActive(true);
  }, [isMonitorActive, ensureMicReady]);

  const startRecording = useCallback(async () => {
    if (recorderState !== 'idle') return;
    const ok = await ensureMicReady();
    if (!ok || !recordDestRef.current) return;

    const preset = QUALITY_PRESETS.find((p) => p.id === settingsRef.current.quality) ?? QUALITY_PRESETS[1];
    const mimeType = getSupportedMimeType();
    const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    const title = defaultRecordingTitle(now);

    sessionIdRef.current = id;
    sessionTitleRef.current = title;
    sessionStartTsRef.current = now;
    sessionMimeRef.current = mimeType;
    sessionBitrateRef.current = preset.bitrate;
    accumulatedMsRef.current = 0;
    segmentStartPerfRef.current = performance.now();
    chunkIndexRef.current = 0;
    sizeBytesRef.current = 0;
    peaksRef.current = [];
    markersRef.current = [];
    pendingWritesRef.current = [];
    limitTriggeredRef.current = false;

    setElapsedMs(0);
    setCurrentSizeBytes(0);
    setChunkCount(0);
    setMarkers([]);
    setErrorMessage(null);

    const session: ActiveSession = {
      id,
      title,
      startedAt: now,
      durationMs: 0,
      sizeBytes: 0,
      mimeType,
      chunkCount: 0,
      sampleRate: audioCtxRef.current?.sampleRate ?? 48000,
      bitrate: preset.bitrate,
      peaks: [],
      markers: [],
      updatedAt: now,
    };
    await createSession(session);

    const options: MediaRecorderOptions = { audioBitsPerSecond: preset.bitrate };
    if (mimeType) {
      options.mimeType = mimeType;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(recordDestRef.current.stream, options);
    } catch {
      recorder = new MediaRecorder(recordDestRef.current.stream);
    }
    sessionMimeRef.current = recorder.mimeType || mimeType || 'audio/webm';

    recorder.ondataavailable = (event) => {
      if (!event.data || event.data.size === 0 || !sessionIdRef.current) return;
      const activeId = sessionIdRef.current;
      const idx = chunkIndexRef.current++;
      sizeBytesRef.current += event.data.size;
      const currentDur =
        accumulatedMsRef.current +
        (recorder.state === 'recording' ? performance.now() - segmentStartPerfRef.current : 0);

      setCurrentSizeBytes(sizeBytesRef.current);
      setChunkCount(chunkIndexRef.current);

      const writePromise = appendChunk(activeId, idx, event.data, {
        chunkCount: chunkIndexRef.current,
        sizeBytes: sizeBytesRef.current,
        durationMs: Math.max(0, Math.round(currentDur)),
        mimeType: sessionMimeRef.current,
        peaks: peaksRef.current.slice(-MAX_PEAK_SAMPLES),
        markers: markersRef.current,
      }).catch(() => {
        setErrorMessage('آلے کی میموری بھر چکی ہے یا دستیاب نہیں ہے۔ جگہ خالی کریں اور موجودہ ریکارڈنگ محفوظ کرنے کے لیے اسٹاپ کریں۔');
      });
      pendingWritesRef.current.push(writePromise);
      writePromise.finally(() => {
        pendingWritesRef.current = pendingWritesRef.current.filter((p) => p !== writePromise);
      });
    };

    recorderRef.current = recorder;
    recorder.start(CHUNK_TIMESLICE_MS);
    setRecorderState('recording');
    await acquireWakeLock();
  }, [recorderState, ensureMicReady, acquireWakeLock]);

  const pauseRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    recorder.pause();
    accumulatedMsRef.current += performance.now() - segmentStartPerfRef.current;
    setElapsedMs(accumulatedMsRef.current);
    setRecorderState('paused');
    if (sessionIdRef.current) {
      updateSessionMeta(sessionIdRef.current, {
        durationMs: Math.round(accumulatedMsRef.current),
      }).catch(() => undefined);
    }
  }, []);

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'paused') return;
    segmentStartPerfRef.current = performance.now();
    recorder.resume();
    setRecorderState('recording');
  }, []);

  const addMarker = useCallback((customLabel?: string) => {
    if (recorderState !== 'recording' && recorderState !== 'paused') return;
    const currentDur =
      recorderState === 'recording'
        ? accumulatedMsRef.current + (performance.now() - segmentStartPerfRef.current)
        : accumulatedMsRef.current;
    const nextIndex = markersRef.current.length + 1;
    const marker: RecordingMarker = {
      id: `mk_${Date.now()}_${nextIndex}`,
      timeMs: Math.max(0, Math.round(currentDur)),
      label: customLabel?.trim() || `مارکر ${nextIndex}`,
    };
    markersRef.current = [...markersRef.current, marker];
    setMarkers(markersRef.current);
    if (sessionIdRef.current) {
      updateSessionMeta(sessionIdRef.current, {
        markers: markersRef.current,
      }).catch(() => undefined);
    }
  }, [recorderState]);

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || (recorderState !== 'recording' && recorderState !== 'paused')) return;

    if (recorderState === 'recording') {
      accumulatedMsRef.current += performance.now() - segmentStartPerfRef.current;
    }
    const finalDurationMs = Math.max(100, Math.round(accumulatedMsRef.current));
    const activeId = sessionIdRef.current;
    setRecorderState('saving');

    await new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });

    // Wait for every streamed IndexedDB chunk write to flush cleanly
    await Promise.allSettled(pendingWritesRef.current);
    await releaseWakeLock();

    recorderRef.current = null;

    if (activeId && chunkIndexRef.current > 0) {
      // Normalize peaks into 96 clean preview bars
      const rawPeaks = peaksRef.current.length > 0 ? peaksRef.current : [0.15];
      const maxPeak = Math.max(0.05, ...rawPeaks);
      const targetBars = 96;
      const normalizedPeaks: number[] = [];
      for (let i = 0; i < targetBars; i++) {
        const start = Math.floor((i / targetBars) * rawPeaks.length);
        const end = Math.max(start + 1, Math.floor(((i + 1) / targetBars) * rawPeaks.length));
        let p = 0;
        for (let j = start; j < Math.min(rawPeaks.length, end); j++) {
          if (rawPeaks[j] > p) p = rawPeaks[j];
        }
        normalizedPeaks.push(Number((p / maxPeak).toFixed(3)));
      }

      const meta: RecordingMeta = {
        id: activeId,
        title: sessionTitleRef.current,
        createdAt: sessionStartTsRef.current,
        durationMs: finalDurationMs,
        sizeBytes: sizeBytesRef.current,
        mimeType: sessionMimeRef.current || 'audio/webm',
        chunkCount: chunkIndexRef.current,
        sampleRate: audioCtxRef.current?.sampleRate ?? 48000,
        bitrate: sessionBitrateRef.current,
        peaks: normalizedPeaks,
        markers: markersRef.current,
      };
      await finalizeSession(meta);
      onRecordingSaved(meta);
      onStorageChanged();
    }

    sessionIdRef.current = null;
    setRecorderState('idle');
    setElapsedMs(0);
    setCurrentSizeBytes(0);
    setChunkCount(0);
    setMarkers([]);
  }, [recorderState, releaseWakeLock, onRecordingSaved, onStorageChanged]);

  // Keep Wake Lock and AudioContext alive whenever returning to the app or unlocking phone
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (recorderState === 'recording' || isMonitorActive) {
          acquireWakeLock();
          if (audioCtxRef.current?.state === 'suspended') {
            audioCtxRef.current.resume().catch(() => undefined);
          }
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [recorderState, isMonitorActive, acquireWakeLock]);

  // Warn user only if actively recording and closing tab
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (recorderState === 'recording' || recorderState === 'paused') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recorderState]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      releaseWakeLock();
      tearDownAudioGraph();
    };
  }, [releaseWakeLock, tearDownAudioGraph]);

  return {
    recorderState,
    isMonitorActive,
    isMicReady,
    devices,
    errorMessage,
    clearError: () => setErrorMessage(null),
    elapsedMs,
    maxDurationMs: MAX_FILE_DURATION_MS,
    currentSizeBytes,
    chunkCount,
    sampleRate,
    markers,
    levelDb,
    peakHoldDb,
    isClipping,
    analyserRef,
    ensureMicReady,
    toggleMonitor,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    addMarker,
  };
}
