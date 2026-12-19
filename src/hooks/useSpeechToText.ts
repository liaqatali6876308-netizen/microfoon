import { useCallback, useEffect, useRef, useState } from 'react';

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

interface UseSpeechToTextOptions {
  lang: string;
  onFinalText: (chunk: string) => void;
}

export function useSpeechToText({ lang, onFinalText }: UseSpeechToTextOptions) {
  const [isSupported, setIsSupported] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wantListeningRef = useRef(false);
  const fatalErrorRef = useRef(false);
  const retryCountRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const watchdogTimerRef = useRef<number | null>(null);
  const isStartingRef = useRef(false);
  const onFinalTextRef = useRef(onFinalText);
  const langRef = useRef(lang);

  onFinalTextRef.current = onFinalText;
  langRef.current = lang;

  useEffect(() => {
    setIsSupported(getSpeechRecognitionCtor() !== null);
  }, []);

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const clearWatchdog = () => {
    if (watchdogTimerRef.current !== null) {
      window.clearInterval(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  };

  const acquireWakeLock = useCallback(async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || wakeLockRef.current) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
    } catch {
      // Ignore if unsupported or denied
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

  const teardownInstance = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onstart = null;
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        // Ignore if already stopped
      }
      recognitionRef.current = null;
    }
    isStartingRef.current = false;
  }, []);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    fatalErrorRef.current = false;
    retryCountRef.current = 0;
    clearRestartTimer();
    clearWatchdog();
    teardownInstance();
    releaseWakeLock();
    setInterimText('');
    setIsReconnecting(false);
    setIsListening(false);
  }, [teardownInstance, releaseWakeLock]);

  const scheduleRestart = useCallback(
    (delayOverride?: number) => {
      if (!wantListeningRef.current || fatalErrorRef.current) return;
      clearRestartTimer();
      const attempt = retryCountRef.current;
      const delay =
        delayOverride ?? Math.min(2500, 180 + Math.pow(1.6, Math.min(attempt, 6)) * 120);
      restartTimerRef.current = window.setTimeout(() => {
        if (wantListeningRef.current && !fatalErrorRef.current) {
          startSessionRef.current();
        }
      }, delay);
    },
    []
  );

  const startSessionRef = useRef<() => void>(() => undefined);

  const startSession = useCallback(() => {
    if (!wantListeningRef.current || fatalErrorRef.current) return;
    if (isStartingRef.current || recognitionRef.current) return;

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setIsSupported(false);
      wantListeningRef.current = false;
      setIsListening(false);
      setIsReconnecting(false);
      setErrorMessage(
        'یہ براؤزر آواز سے لکھنے (Voice Typing) کو سپورٹ نہیں کرتا۔ براہ کرم Google Chrome، Microsoft Edge یا جدید Safari استعمال کریں۔'
      );
      return;
    }

    clearRestartTimer();
    isStartingRef.current = true;
    const rec = new Ctor();
    rec.lang = langRef.current;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      isStartingRef.current = false;
      retryCountRef.current = 0;
      setIsListening(true);
      setIsReconnecting(false);
      setErrorMessage(null);
      acquireWakeLock();
    };

    rec.onresult = (event) => {
      retryCountRef.current = 0;
      setIsReconnecting(false);
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += piece;
        } else {
          interim += piece;
        }
      }
      setInterimText(interim.trim());
      if (finalChunk.trim()) {
        onFinalTextRef.current(finalChunk.trim());
      }
    };

    rec.onerror = (event) => {
      const code = event.error;
      // Silence/abort are normal during continuous sessions — keep mic alive
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }

      if (code === 'not-allowed' || code === 'service-not-allowed') {
        fatalErrorRef.current = true;
        wantListeningRef.current = false;
        clearWatchdog();
        releaseWakeLock();
        setIsListening(false);
        setIsReconnecting(false);
        setInterimText('');
        setErrorMessage(
          'مائیکروفون کی اجازت بند ہے۔ براہ کرم براؤزر سیٹنگز میں مائیکروفون کی اجازت دیں اور دوبارہ کوشش کریں۔'
        );
        return;
      }

      if (code === 'audio-capture') {
        // Retry a few times in case Bluetooth/headset is briefly switching
        retryCountRef.current += 1;
        setIsReconnecting(true);
        setErrorMessage('مائیکروفون عارضی طور پر منقطع ہوا، دوبارہ جڑ رہا ہے...');
        return;
      }

      if (code === 'network') {
        // Never kill the mic on a transient network hiccup — retry automatically until user stops
        retryCountRef.current += 1;
        setIsReconnecting(true);
        setErrorMessage(
          'اسپیچ سروس سے رابطہ عارضی طور پر ٹوٹا ہے—مائیکروفون آن ہے، خودکار دوبارہ جڑ رہا ہے...'
        );
        return;
      }

      retryCountRef.current += 1;
      setIsReconnecting(true);
    };

    rec.onend = () => {
      recognitionRef.current = null;
      isStartingRef.current = false;
      setInterimText('');
      if (wantListeningRef.current && !fatalErrorRef.current) {
        // Auto-restart seamlessly — mic NEVER stops until the user taps Stop
        scheduleRestart();
      } else {
        setIsListening(false);
        setIsReconnecting(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      isStartingRef.current = false;
      if (wantListeningRef.current && !fatalErrorRef.current) {
        retryCountRef.current += 1;
        setIsReconnecting(true);
        scheduleRestart(500);
      }
    }
  }, [acquireWakeLock, releaseWakeLock, scheduleRestart]);

  startSessionRef.current = startSession;

  const ensureWatchdog = useCallback(() => {
    clearWatchdog();
    watchdogTimerRef.current = window.setInterval(() => {
      if (wantListeningRef.current && !fatalErrorRef.current) {
        if (!recognitionRef.current && !isStartingRef.current) {
          startSessionRef.current();
        }
        acquireWakeLock();
      }
    }, 3500);
  }, [acquireWakeLock]);

  const start = useCallback(() => {
    setErrorMessage(null);
    fatalErrorRef.current = false;
    retryCountRef.current = 0;
    wantListeningRef.current = true;
    setIsListening(true);
    setIsReconnecting(false);
    acquireWakeLock();
    startSessionRef.current();
    ensureWatchdog();
  }, [acquireWakeLock, ensureWatchdog]);

  const toggle = useCallback(() => {
    if (wantListeningRef.current || isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  // Resume automatically when returning to the tab or unlocking the phone
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && wantListeningRef.current && !fatalErrorRef.current) {
        acquireWakeLock();
        if (!recognitionRef.current && !isStartingRef.current) {
          scheduleRestart(150);
        }
      }
    };
    const handleOnline = () => {
      if (wantListeningRef.current && !fatalErrorRef.current && !recognitionRef.current) {
        retryCountRef.current = 0;
        scheduleRestart(150);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [acquireWakeLock, scheduleRestart]);

  // If language changes while listening, restart smoothly without turning mic off
  const prevLangRef = useRef(lang);
  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    if (!wantListeningRef.current) return;
    clearRestartTimer();
    teardownInstance();
    scheduleRestart(180);
  }, [lang, teardownInstance, scheduleRestart]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    isSupported,
    isListening,
    isReconnecting,
    interimText,
    errorMessage,
    clearError: () => setErrorMessage(null),
    start,
    stop,
    toggle,
  };
}
