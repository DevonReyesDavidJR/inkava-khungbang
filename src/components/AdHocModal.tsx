import React, { useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import {
  Siren,
  X,
  CheckCircle,
  MagnifyingGlass,
  CheckSquare,
  Square,
  Warning,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { FACTORY_MACHINE_GROUPS, getMachineTechnologies, TODAY } from '../data/seedData';
import { DemandOrder } from '../types/khungban';
import { MOTION, useFocusTrap, useReducedMotion } from '../motion/motionTokens';

gsap.registerPlugin(useGSAP);

interface AdHocModalProps {
  open: boolean;
  onClose: () => void;
}

const AD_HOC_REASONS = [
  'Khung rách giữa ca',
  'Khung hỏng / Tụt độ căng',
  'Kiểm phát hiện thiếu',
  'Đổi rập phút chót',
  'Mẫu gấp',
  'Đổi kế hoạch máy',
];

interface StyleOption {
  styleCode: string;
  customer: string;
  techs: string[];
  demands: DemandOrder[];
  totalFrames: number;
}

interface SelectableFrame {
  key: string;
  demand: DemandOrder;
  groupSize: string;
  techLabel: string;
  label: string;
}

function buildFramesForDemands(list: DemandOrder[]): SelectableFrame[] {
  const frames: SelectableFrame[] = [];
  for (const dm of list) {
    const techLabel = getMachineTechnologies(dm.machine).join(' / ');
    for (const gs of dm.groupSizes) {
      const layers =
        gs.colorLayers.length > 0
          ? gs.colorLayers
          : Array.from({ length: Math.max(1, gs.framesRequired) }, (_, i) => `Khung #${String(i + 1).padStart(2, '0')}`);
      layers.forEach((layer, idx) => {
        const displayLabel = gs.groupSize && !layer.includes(gs.groupSize) ? `${gs.groupSize} · ${layer}` : layer;
        frames.push({
          key: `${dm.id}::${gs.id}::${idx}`,
          demand: dm,
          groupSize: gs.groupSize,
          techLabel,
          label: displayLabel,
        });
      });
    }
  }
  return frames;
}

function defaultUrgentTime(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const AdHocModal: React.FC<AdHocModalProps> = ({ open, onClose }) => {
  const { createAdHocRequest, demands } = useKhungBan();
  const [searchStyle, setSearchStyle] = useState('');
  const [selectedStyleCode, setSelectedStyleCode] = useState('');
  const [selectedFrameKeys, setSelectedFrameKeys] = useState<Record<string, boolean>>({});
  const [manualFrameName, setManualFrameName] = useState('');
  const [manualMachine, setManualMachine] = useState('Oval');
  const [manualCount, setManualCount] = useState(1);
  const [adHocReason, setAdHocReason] = useState(AD_HOC_REASONS[0]);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useFocusTrap(open, dialogRef, onClose);

  useGSAP(
    () => {
      if (!open || !dialogRef.current) return;
      if (reducedMotion) {
        gsap.set(dialogRef.current, { opacity: 1, scale: 1, y: 0, clearProps: 'transform,opacity' });
        return;
      }
      gsap.fromTo(
        dialogRef.current,
        { opacity: 0, scale: 0.97, y: 8 },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: MOTION.DURATION_MODAL,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform',
        }
      );
    },
    { scope: dialogRef, dependencies: [open, reducedMotion], revertOnUpdate: true }
  );

  const styleOptions = useMemo<StyleOption[]>(() => {
    const map = new Map<string, StyleOption>();
    for (const d of demands) {
      if (d.orderCancelled) continue;
      const key = d.styleCode.trim();
      const techs = getMachineTechnologies(d.machine);
      const frames = d.groupSizes.reduce((s, g) => s + Math.max(1, g.colorLayers.length || g.framesRequired || 1), 0);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          styleCode: key,
          customer: d.customer,
          techs: [...techs],
          demands: [d],
          totalFrames: frames,
        });
      } else {
        existing.demands.push(d);
        existing.totalFrames += frames;
        techs.forEach((t) => {
          if (!existing.techs.includes(t)) existing.techs.push(t);
        });
      }
    }
    return Array.from(map.values());
  }, [demands]);

  const filteredStyles = useMemo(() => {
    const q = searchStyle.trim().toLowerCase();
    if (!q) return styleOptions;
    return styleOptions.filter(
      (s) =>
        s.styleCode.toLowerCase().includes(q) ||
        s.customer.toLowerCase().includes(q) ||
        s.techs.some((t) => t.toLowerCase().includes(q))
    );
  }, [styleOptions, searchStyle]);

  const activeStyle = useMemo(
    () => styleOptions.find((s) => s.styleCode === selectedStyleCode) ?? null,
    [styleOptions, selectedStyleCode]
  );

  const styleFrames = useMemo(
    () => (activeStyle ? buildFramesForDemands(activeStyle.demands) : []),
    [activeStyle]
  );

  const tickedFrames = useMemo(
    () => styleFrames.filter((f) => Boolean(selectedFrameKeys[f.key])),
    [styleFrames, selectedFrameKeys]
  );

  if (!open) return null;

  const isManualMode = !activeStyle && selectedStyleCode.trim().length > 0;
  const isDamagedReason = /hỏng|rách|tụt/i.test(adHocReason);
  const effectiveCount = activeStyle ? tickedFrames.length : isManualMode ? Math.max(1, manualCount) : 0;
  const canSubmit = Boolean(selectedStyleCode.trim()) && effectiveCount > 0;

  const handleSelectStyle = (code: string) => {
    setSelectedStyleCode(code);
    setSelectedFrameKeys({});
    setManualFrameName('');
    setManualCount(1);
  };

  const toggleAllFrames = () => {
    if (tickedFrames.length === styleFrames.length) {
      setSelectedFrameKeys({});
    } else {
      const next: Record<string, boolean> = {};
      styleFrames.forEach((f) => {
        next[f.key] = true;
      });
      setSelectedFrameKeys(next);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const neededTime = defaultUrgentTime();

    if (activeStyle) {
      // Group ticked frames by demand so multi-tech styles keep exact machine & artwork metadata
      const byDemand = new Map<string, SelectableFrame[]>();
      for (const f of tickedFrames) {
        const list = byDemand.get(f.demand.id) ?? [];
        list.push(f);
        byDemand.set(f.demand.id, list);
      }
      for (const [, frames] of byDemand) {
        const dm = frames[0].demand;
        const uniqueGroups = Array.from(new Set(frames.map((f) => f.groupSize))).join(', ');
        createAdHocRequest({
          styleCode: dm.styleCode,
          poNumber: dm.poNumber || 'GẤP',
          customer: dm.customer,
          artworkCode: dm.artworkCode,
          machine: dm.machine,
          groupSize: uniqueGroups || dm.groupSizes[0]?.groupSize || 'Gấp',
          selectedLayers: frames.map((f) => f.label),
          framesCount: frames.length,
          neededDate: TODAY,
          neededTime,
          urgent: true,
          adHocReason,
        });
      }
    } else {
      createAdHocRequest({
        styleCode: selectedStyleCode.trim(),
        poNumber: 'GẤP',
        customer: 'Nội bộ',
        artworkCode: manualFrameName.trim() || selectedStyleCode.trim(),
        machine: manualMachine,
        groupSize: manualFrameName.trim() || 'Khung gấp',
        selectedLayers: [manualFrameName.trim() || `${manualCount} khung cần căng lại`],
        framesCount: Math.max(1, manualCount),
        neededDate: TODAY,
        neededTime,
        urgent: true,
        adHocReason,
      });
    }

    setSearchStyle('');
    setSelectedStyleCode('');
    setSelectedFrameKeys({});
    setManualFrameName('');
    setManualCount(1);
    onClose();
  };

  return (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adhoc-modal-title"
    >
      <div
        ref={dialogRef}
        className="ink-modal-in w-full max-w-xl overflow-hidden rounded-t-2xl sm:rounded-2xl border border-ink-border bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-ink-border bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <Siren size={20} weight="fill" aria-hidden="true" />
            </div>
            <div>
              <h2 id="adhoc-modal-title" className="text-base font-bold text-ink-charcoal">
                Đề nghị căng khung gấp
              </h2>
              <p className="text-xs text-ink-muted">
                Chọn mã hàng · Tích khung cần căng lại · Chọn lý do rồi gửi ngay sang Phòng bản
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-ink-well hover:text-ink-charcoal"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[82vh] space-y-4 overflow-y-auto px-5 py-4">
          {/* Step 1: Choose Style Code */}
          <div className="space-y-2">
            <label htmlFor="adhoc-style-search" className="block text-xs font-bold text-ink-charcoal">
              1. Chọn mã hàng *
            </label>
            <div className="relative">
              <MagnifyingGlass
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="adhoc-style-search"
                type="text"
                value={searchStyle}
                onChange={(e) => setSearchStyle(e.target.value)}
                placeholder="Tìm mã hàng hoặc khách hàng..."
                className="h-10 w-full rounded-lg border border-ink-border bg-white pl-9 pr-3 text-sm text-ink-charcoal"
              />
            </div>

            <div className="max-h-32 overflow-y-auto rounded-lg border border-ink-border bg-ink-paper/50 p-2">
              {filteredStyles.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {filteredStyles.map((s) => {
                    const isPicked = selectedStyleCode === s.styleCode;
                    return (
                      <button
                        key={s.styleCode}
                        type="button"
                        onClick={() => handleSelectStyle(s.styleCode)}
                        className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                          isPicked
                            ? 'border-ink-cobalt bg-ink-cobalt text-white font-semibold'
                            : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                        }`}
                      >
                        <span className="font-mono font-bold">{s.styleCode}</span>
                        <span className={`ml-1.5 ${isPicked ? 'text-blue-100' : 'text-ink-muted'}`}>
                          ({s.techs.join(' + ')} · {s.totalFrames}k)
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 px-1 py-1 text-xs text-ink-muted">
                  <span>Không thấy mã &ldquo;{searchStyle.trim()}&rdquo; trong KHSX.</span>
                  {searchStyle.trim() && (
                    <button
                      type="button"
                      onClick={() => handleSelectStyle(searchStyle.trim())}
                      className="shrink-0 rounded-md bg-ink-cobalt px-2.5 py-1 text-xs font-bold text-white hover:bg-ink-cobalt-hover"
                    >
                      Dùng mã này
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Step 2: Select Frames to Re-stretch */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink-charcoal">
                2. Chọn khung cần căng lại *
              </span>
              {activeStyle && styleFrames.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllFrames}
                  className="text-xs font-semibold text-ink-cobalt hover:underline"
                >
                  {tickedFrames.length === styleFrames.length
                    ? 'Bỏ chọn tất cả'
                    : `Chọn tất cả (${styleFrames.length} khung)`}
                </button>
              )}
            </div>

            {!selectedStyleCode ? (
              <div className="rounded-lg border border-dashed border-ink-border bg-ink-paper/40 px-4 py-5 text-center text-xs text-ink-muted">
                Vui lòng chọn mã hàng ở bước 1 để hiện danh sách khung.
              </div>
            ) : activeStyle ? (
              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-ink-border bg-white">
                {styleFrames.map((frame, idx) => {
                  const checked = Boolean(selectedFrameKeys[frame.key]);
                  return (
                    <button
                      key={frame.key}
                      type="button"
                      aria-pressed={checked}
                      onClick={() =>
                        setSelectedFrameKeys((prev) => ({
                          ...prev,
                          [frame.key]: !prev[frame.key],
                        }))
                      }
                      className={`flex min-h-[44px] w-full items-center gap-3 px-3.5 py-2 text-left text-xs transition-colors ${
                        checked ? 'bg-red-50/75 text-red-950' : 'hover:bg-ink-paper'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare size={18} weight="fill" className="shrink-0 text-red-600" aria-hidden="true" />
                      ) : (
                        <Square size={18} className="shrink-0 text-slate-400" aria-hidden="true" />
                      )}
                      <span className="font-mono text-[11px] font-bold text-ink-muted w-6 shrink-0 tabular-nums">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className={`min-w-0 flex-1 break-words ${checked ? 'font-semibold' : 'font-medium'}`}>
                        {frame.label}
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {frame.techLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_170px_90px]">
                <input
                  type="text"
                  value={manualFrameName}
                  onChange={(e) => setManualFrameName(e.target.value)}
                  placeholder="Tên khung / màu cần căng lại (vd: Trắng lót, Màu 1...)"
                  className="h-10 rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal"
                />
                <select
                  value={manualMachine}
                  onChange={(e) => setManualMachine(e.target.value)}
                  aria-label="Chọn bộ máy in"
                  className="h-10 rounded-lg border border-ink-border bg-white px-2.5 text-xs font-semibold text-ink-charcoal"
                >
                  {FACTORY_MACHINE_GROUPS.map((g) => (
                    <option key={g.id} value={g.label}>
                      {g.label} ({g.machines.join(', ')})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={manualCount}
                  onChange={(e) => setManualCount(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="Số khung cần căng lại"
                  className="h-10 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm font-bold text-ink-charcoal"
                />
              </div>
            )}
          </div>

          {/* Step 3: Select Reason */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-ink-charcoal">3. Lý do căng gấp *</span>
            <div className="flex flex-wrap gap-1.5">
              {AD_HOC_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={adHocReason === r}
                  onClick={() => setAdHocReason(r)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    adHocReason === r
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            {isDamagedReason && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                <Warning size={15} weight="fill" className="shrink-0 text-amber-700" aria-hidden="true" />
                Khung hỏng sẽ tự động xếp vào kho và gửi thông báo chờ hủy sang Phòng bản.
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-ink-border pt-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-ink-border bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-ink-well"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-600 px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-45"
            >
              <CheckCircle size={16} weight="bold" aria-hidden="true" />
              Gửi đề nghị căng gấp{effectiveCount > 0 ? ` (${effectiveCount} khung)` : ''}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
