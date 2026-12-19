import React, { useEffect, useRef } from 'react';
import type { RecordingMarker, VisualizerMode } from '../types/audio';

interface LiveCanvasProps {
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  mode: VisualizerMode;
  active: boolean;
  isRecording: boolean;
  className?: string;
}

export const LiveAudioCanvas: React.FC<LiveCanvasProps> = ({
  analyserRef,
  mode,
  active,
  isRecording,
  className = 'h-48 w-full',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldBarsRef = useRef<Float32Array>(new Float32Array(56));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const timeBuf = new Uint8Array(1024);
    const freqBuf = new Uint8Array(1024);
    const barCount = 56;
    const accent = isRecording ? '#EF4444' : '#F59E0B';

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: rect.width, h: rect.height };
    };

    let dims = resize();
    const ro = new ResizeObserver(() => {
      dims = resize();
    });
    ro.observe(canvas);

    const drawGrid = (w: number, h: number) => {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = Math.round((h / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let i = 1; i < 8; i++) {
        const x = Math.round((w / 8) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    };

    const draw = () => {
      const { w, h } = dims;
      ctx.clearRect(0, 0, w, h);
      drawGrid(w, h);

      const analyser = analyserRef.current;

      if (mode === 'oscilloscope') {
        const midY = h / 2;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(w, midY);
        ctx.stroke();

        if (!analyser || !active) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(w, midY);
          ctx.stroke();
        } else {
          analyser.getByteTimeDomainData(timeBuf);
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          const slice = w / timeBuf.length;
          for (let i = 0; i < timeBuf.length; i++) {
            const v = (timeBuf[i] - 128) / 128;
            const y = midY + v * (h * 0.44);
            const x = i * slice;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      } else {
        const gap = 3;
        const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);
        const peaks = peakHoldBarsRef.current;

        if (analyser && active) {
          analyser.getByteFrequencyData(freqBuf);
        }

        for (let i = 0; i < barCount; i++) {
          // Logarithmic bin mapping for natural voice/music frequency spacing
          const normStart = Math.pow(i / barCount, 1.8);
          const normEnd = Math.pow((i + 1) / barCount, 1.8);
          const b0 = Math.floor(normStart * freqBuf.length * 0.65);
          const b1 = Math.max(b0 + 1, Math.floor(normEnd * freqBuf.length * 0.65));

          let energy = 0;
          if (analyser && active) {
            for (let b = b0; b < Math.min(freqBuf.length, b1); b++) {
              if (freqBuf[b] > energy) energy = freqBuf[b];
            }
          }
          const level = energy / 255;
          if (level > peaks[i]) peaks[i] = level;
          else peaks[i] = Math.max(0, peaks[i] - 0.014);

          const x = i * (barW + gap);
          const barH = Math.max(2, level * (h - 14));
          ctx.fillStyle = level > 0.88 ? '#EF4444' : active ? accent : '#334155';
          ctx.fillRect(x, h - barH - 4, barW, barH);

          if (peaks[i] > 0.03) {
            const py = h - peaks[i] * (h - 14) - 6;
            ctx.fillStyle = '#F1F5F9';
            ctx.fillRect(x, py, barW, 2);
          }
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [analyserRef, mode, active, isRecording]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-label={mode === 'oscilloscope' ? 'لائیو آواز کی لہر' : 'لائیو فریکوئنسی اسپیکٹرم'}
    />
  );
};

interface SeekWaveformProps {
  peaks: number[];
  progress: number; // 0..1
  durationMs: number;
  markers: RecordingMarker[];
  onSeek: (ratio: number) => void;
  className?: string;
}

export const SeekWaveformCanvas: React.FC<SeekWaveformProps> = ({
  peaks,
  progress,
  durationMs,
  markers,
  onSeek,
  className = 'h-20 w-full cursor-pointer',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const bars = peaks.length > 0 ? peaks : Array.from({ length: 72 }, () => 0.2);
      const gap = 2;
      const barW = Math.max(2, (w - gap * (bars.length - 1)) / bars.length);
      const midY = h / 2;

      for (let i = 0; i < bars.length; i++) {
        const amp = Math.max(0.08, Math.min(1, bars[i]));
        const barH = amp * (h - 18);
        const x = i * (barW + gap);
        const barRatio = (i + 0.5) / bars.length;
        ctx.fillStyle = barRatio <= progress ? '#F59E0B' : '#334155';
        ctx.beginPath();
        ctx.roundRect(x, midY - barH / 2, barW, barH, 1.5);
        ctx.fill();
      }

      // Draw marker vertical hairlines
      if (durationMs > 0) {
        for (const m of markers) {
          const mx = Math.max(0, Math.min(w, (m.timeMs / durationMs) * w));
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(mx - 1, 0, 2, h);
          ctx.beginPath();
          ctx.arc(mx, 4, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Playhead line
      const px = Math.max(0, Math.min(w - 2, progress * w));
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(px, 0, 2, h);
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [peaks, progress, durationMs, markers]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className={className}
      role="slider"
      tabIndex={0}
      aria-label="آڈیو پلے بیک پوزیشن"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onSeek(Math.min(1, progress + 0.05));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onSeek(Math.max(0, progress - 0.05));
        }
      }}
    />
  );
};
