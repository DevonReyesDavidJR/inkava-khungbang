import React, { useRef, useState } from 'react';

/**
 * 14 discrete precision segments (each = 10% of capacity):
 * - Segments 0..9  = 0% -> 100% normal capacity
 * - Crisp vertical 100% milestone divider locked between segment 10 and 11 on EVERY row
 * - Segments 10..13 = 101% -> 140% overload zone
 */
export const LOAD_BAR_NORMAL_SEGMENTS = 10;
export const LOAD_BAR_OVER_SEGMENTS = 4;
export const LOAD_BAR_TOTAL_SEGMENTS = LOAD_BAR_NORMAL_SEGMENTS + LOAD_BAR_OVER_SEGMENTS;
export const LOAD_BAR_100_POS = (LOAD_BAR_NORMAL_SEGMENTS / LOAD_BAR_TOTAL_SEGMENTS) * 100; // 71.4286%
export const LOAD_BAR_THRESHOLD_LABEL = '100%';

interface TechLoadBarProps {
  dayLabel?: string;
  sanXuat: number;
  mau: number;
  adHoc: number;
  capacity: number;
  sampleCap?: number;
  utilizationPct: number;
  compact?: boolean;
}

interface TooltipCoords {
  left: number;
  top: number;
  placeBelow: boolean;
}

export const TechLoadBar: React.FC<TechLoadBarProps> = ({
  dayLabel,
  sanXuat,
  mau,
  adHoc,
  capacity,
  sampleCap,
  utilizationPct,
  compact = false,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const total = sanXuat + mau + adHoc;
  const isOver = total > capacity;
  const over = Math.max(0, total - capacity);
  const under = Math.max(0, capacity - total);

  const safeCap = Math.max(1, capacity);
  const sxPctExact = (sanXuat / safeCap) * 100;
  const mauPctExact = (mau / safeCap) * 100;
  const adPctExact = (adHoc / safeCap) * 100;

  const sxEnd = sxPctExact;
  const mauEnd = sxPctExact + mauPctExact;
  const totalEnd = sxPctExact + mauPctExact + adPctExact;

  const sxPct = Math.round(sxPctExact);
  const mauPct = Math.round(mauPctExact);
  const adPct = Math.round(adPctExact);

  const openTooltip = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const placeBelow = rect.top < 190;
    const centerX = rect.left + rect.width / 2;
    const clampedX = Math.max(140, Math.min(window.innerWidth - 140, centerX));
    setCoords({
      left: clampedX,
      top: placeBelow ? rect.bottom + 8 : rect.top - 8,
      placeBelow,
    });
  };

  const closeTooltip = () => setCoords(null);

  // Determine the two-tone fill color of each 10% segment
  const renderSegment = (index: number, isOverloadZone: boolean) => {
    const segStart = index * 10;
    const fillRatio = Math.max(0, Math.min(1, (totalEnd - segStart) / 10));
    const segMid = segStart + Math.min(5, Math.max(0.5, totalEnd - segStart));

    let topClass = 'bg-[#1d4ed8]';
    let bottomClass = 'bg-[#143a6e]';

    if (isOverloadZone) {
      topClass = 'bg-red-500';
      bottomClass = 'bg-red-700';
    } else if (segMid > mauEnd) {
      topClass = 'bg-red-500';
      bottomClass = 'bg-red-700';
    } else if (segMid > sxEnd) {
      topClass = 'bg-amber-400';
      bottomClass = 'bg-amber-600';
    }

    return (
      <span
        key={index}
        className={`relative flex-1 overflow-hidden rounded-lg ${
          compact ? 'h-3' : 'h-3.5'
        } ${isOverloadZone ? 'bg-red-100/80 ring-1 ring-inset ring-red-200/80' : 'bg-slate-200/90'}`}
      >
        {fillRatio > 0 && (
          <span
            className={`capacity-bar-fill absolute inset-y-0 left-0 flex flex-col ${isOverloadZone ? 'ink-overload-pulse' : ''}`}
            style={{ width: `${Math.round(fillRatio * 100)}%` }}
          >
            <span className={`h-1/2 w-full ${topClass}`} />
            <span className={`h-1/2 w-full ${bottomClass}`} />
          </span>
        )}
      </span>
    );
  };

  return (
    <div className="flex items-center gap-3">
      {/* 14-Segment Discrete Precision Bar with Fixed 100% Milestone Divider */}
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={openTooltip}
        onMouseLeave={closeTooltip}
        onFocus={openTooltip}
        onBlur={closeTooltip}
        onClick={() => (coords ? closeTooltip() : openTooltip())}
        aria-label={`Chi tiết tải${dayLabel ? ` ${dayLabel}` : ''}: ${total}/${capacity} khung (${utilizationPct}%)`}
        className="group relative flex flex-1 items-center gap-1 py-1 text-left"
      >
        {/* 0% -> 100% (10 equal segments) */}
        <span className="flex flex-[10] items-center gap-[3px]">
          {Array.from({ length: LOAD_BAR_NORMAL_SEGMENTS }, (_, i) => renderSegment(i, false))}
        </span>

        {/* Fixed 100% Milestone Vertical Bar — always aligned identically across every row */}
        <span
          aria-hidden="true"
          className={`w-[2px] shrink-0 transition-colors ${
            compact ? 'h-4' : 'h-5'
          } ${isOver ? 'bg-red-700' : 'bg-slate-900 group-hover:bg-ink-cobalt'}`}
        />

        {/* 101% -> 140% Overload Zone (4 equal segments) */}
        <span className="flex flex-[4] items-center gap-[3px]">
          {Array.from({ length: LOAD_BAR_OVER_SEGMENTS }, (_, i) =>
            renderSegment(LOAD_BAR_NORMAL_SEGMENTS + i, true)
          )}
        </span>
      </button>

      {/* Clean Tabular Percentage Readout */}
      <span
        className={`inline-flex w-12 shrink-0 items-center justify-center rounded-lg py-0.5 font-mono text-xs font-semibold tabular-nums ${
          isOver
            ? 'bg-red-600 text-white'
            : utilizationPct >= 90
              ? 'bg-amber-100 text-amber-900'
              : 'text-slate-700'
        }`}
      >
        {utilizationPct}%
      </span>

      {/* Floating Viewport-Safe HUD Tooltip */}
      {coords && (
        <div
          role="tooltip"
          style={{
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            transform: coords.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
          }}
          className="pointer-events-none fixed z-50 w-64 rounded-lg border border-slate-700 bg-[#080c14] p-3 text-xs text-slate-100 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
            <span className="font-semibold text-white">{dayLabel || 'Chi tiết tải'}</span>
            <span
              className={`rounded-lg px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                isOver ? 'bg-red-600 text-white' : 'bg-emerald-600/25 text-emerald-300'
              }`}
            >
              {isOver ? `Vượt ${over} khung` : `Trống ${under} khung`}
            </span>
          </div>

          <div className="space-y-1.5 font-mono tabular-nums">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
                <span className="h-2 w-2 bg-blue-500" /> Sản xuất
              </span>
              <span className="font-semibold text-white">
                {sanXuat} khung <span className="text-slate-400">({sxPct}%)</span>
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
                <span className="h-2 w-2 bg-amber-400" /> Mẫu
                {sampleCap !== undefined && mau > sampleCap && (
                  <span className="text-[11px] font-semibold text-amber-400">(vượt {sampleCap})</span>
                )}
              </span>
              <span className="font-semibold text-white">
                {mau} khung <span className="text-slate-400">({mauPct}%)</span>
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
                <span className="h-2 w-2 bg-red-500" /> Đột xuất
              </span>
              <span className="font-semibold text-white">
                {adHoc} khung <span className="text-slate-400">({adPct}%)</span>
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-slate-800 pt-2 text-[11px]">
            <span className="text-slate-400">
              Mốc 100%: <strong className="font-mono text-white">{capacity}</strong> khung
            </span>
            <span className={`font-mono font-semibold ${isOver ? 'text-red-400' : 'text-sky-400'}`}>
              {total}/{capacity}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
