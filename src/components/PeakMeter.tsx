import React from 'react';

interface PeakMeterProps {
  levelDb: number;
  peakHoldDb: number;
  isClipping: boolean;
}

const DB_TICKS = [-60, -48, -36, -24, -12, -6, 0];

function dbToPercent(db: number): number {
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

export const PeakMeter: React.FC<PeakMeterProps> = ({ levelDb, peakHoldDb, isClipping }) => {
  const fillPct = dbToPercent(levelDb);
  const holdPct = dbToPercent(peakHoldDb);

  const segments = 32;
  const activeSegments = Math.round((fillPct / 100) * segments);
  const holdSegment = Math.min(segments - 1, Math.round((holdPct / 100) * segments));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#94A3B8]">آواز کی سطح</span>
        <div className="flex items-center gap-3 font-mono tabular-nums" dir="ltr">
          {isClipping && (
            <span className="font-sans font-semibold text-[#EF4444]">زیادہ شور</span>
          )}
          <span className="text-[#E2E8F0]">
            {levelDb <= -59.5 ? '-∞' : levelDb.toFixed(1)} dBFS
          </span>
        </div>
      </div>

      <div
        dir="ltr"
        className="grid gap-[3px]"
        style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
        role="meter"
        aria-label="مائیکروفون آواز کی سطح"
        aria-valuemin={-60}
        aria-valuemax={0}
        aria-valuenow={Math.round(levelDb)}
      >
        {Array.from({ length: segments }).map((_, i) => {
          const isLit = i < activeSegments;
          const isHold = i === holdSegment && peakHoldDb > -58;
          const segPct = ((i + 1) / segments) * 100;
          let color = 'bg-[#1C2028]';
          if (isLit || isHold) {
            if (segPct > 90) color = 'bg-[#EF4444]';
            else if (segPct > 72) color = 'bg-[#F59E0B]';
            else color = 'bg-[#E2E8F0]';
          }
          return (
            <div
              key={i}
              className={`h-3 rounded-[2px] transition-colors duration-75 ${color}`}
            />
          );
        })}
      </div>

      <div
        dir="ltr"
        className="flex items-center justify-between font-mono text-[10px] text-[#64748B] tabular-nums"
      >
        {DB_TICKS.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </div>
  );
};
