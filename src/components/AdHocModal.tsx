import React, { useMemo, useState } from 'react';
import { useKhungBan } from '../store/useKhungBanStore';
import { FACTORY_MACHINE_GROUPS, getMachineTechnologies, TODAY } from '../data/seedData';
import { DemandOrder } from '../types/khungban';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput, FrameLabel } from './Dialog';
import { isDamagedFrameText } from '../utils/screenRoomTick';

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
  const isDamagedReason = isDamagedFrameText(adHocReason);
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
    <Dialog
      width="md"
      title="Báo căng khung gấp"
      subtitle="Phòng Bảng nhận thông báo ngay khi gửi."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={dialogBtn.secondary}>Hủy</button>
          <button type="submit" form="adhoc-form" disabled={!canSubmit} className={`${canSubmit ? dialogBtn.danger : dialogBtn.primary} flex-1 sm:flex-none`}>
            {canSubmit ? `Gửi báo gấp ${effectiveCount} khung` : selectedStyleCode.trim() ? 'Chọn khung cần căng' : 'Chọn mã hàng'}
          </button>
        </>
      }
    >
      <form id="adhoc-form" onSubmit={handleSubmit} className="space-y-5 px-4 pb-5 sm:px-5">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-ink-charcoal">Mã hàng</h3>
          {selectedStyleCode ? (
            <div className="flex min-h-14 items-center gap-3 rounded-lg border-2 border-ink-accent px-3.5 py-1.5">
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-base font-semibold text-ink-charcoal">{selectedStyleCode}</span>
                <span className="block text-xs text-ink-muted">
                  {activeStyle ? [activeStyle.customer, activeStyle.techs.join(' và '), `${activeStyle.totalFrames} khung`].filter(Boolean).join(', ') : 'Mã không có trong kế hoạch, nhập khung bên dưới'}
                </span>
              </span>
              <button type="button" onClick={() => handleSelectStyle('')} className={dialogBtn.link}>Đổi mã</button>
            </div>
          ) : (
            <>
              <input
                type="search"
                aria-label="Tìm mã hàng hoặc khách hàng"
                value={searchStyle}
                onChange={(e) => setSearchStyle(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                placeholder="Tìm mã hoặc khách hàng"
                className={dialogInput}
              />
              <div className="max-h-56 overflow-y-auto rounded-lg border border-ink-border">
                {filteredStyles.map((s) => (
                  <button
                    key={s.styleCode}
                    type="button"
                    onClick={() => handleSelectStyle(s.styleCode)}
                    className="flex min-h-12 w-full items-center gap-3 border-b border-ink-border px-3.5 py-1.5 text-left text-sm last:border-b-0 hover:bg-ink-well"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="font-semibold text-ink-charcoal">{s.styleCode}</span>
                      <span className="ml-2 text-ink-muted">{s.customer}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-muted">{s.techs.join(', ')}, {s.totalFrames} khung</span>
                  </button>
                ))}
                {filteredStyles.length === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-sm text-ink-muted">
                    <span>{searchStyle.trim() ? `Không thấy mã ${searchStyle.trim()} trong kế hoạch.` : 'Chưa có mã nào trong kế hoạch. Nhập mã cần báo.'}</span>
                    {searchStyle.trim() && (
                      <button type="button" onClick={() => handleSelectStyle(searchStyle.trim())} className={dialogBtn.secondary}>Dùng mã này</button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {selectedStyleCode && (
          <section className="space-y-1">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink-charcoal">Khung cần căng lại</h3>
              {activeStyle && styleFrames.length > 0 && (
                <button type="button" onClick={toggleAllFrames} className={dialogBtn.link}>
                  {tickedFrames.length === styleFrames.length ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                </button>
              )}
            </div>
            {activeStyle ? (
              <div className="max-h-72 overflow-y-auto rounded-lg border border-ink-border">
                {styleFrames.map((frame) => {
                  const checked = Boolean(selectedFrameKeys[frame.key]);
                  return (
                    <label key={frame.key} className={`flex min-h-13 cursor-pointer items-center gap-3 border-b border-ink-border px-3.5 py-1.5 last:border-b-0 ${checked ? 'bg-ink-well' : 'hover:bg-ink-paper'}`}>
                      <input
                        type="checkbox"
                        className={dialogCheckbox}
                        checked={checked}
                        onChange={() => setSelectedFrameKeys((prev) => ({ ...prev, [frame.key]: !prev[frame.key] }))}
                      />
                      <FrameLabel label={frame.label} />
                      <span className="shrink-0 text-xs text-ink-muted">{frame.techLabel}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem_6rem]">
                <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                  <span className="block">Tên khung hoặc màu</span>
                  <input type="text" value={manualFrameName} onChange={(e) => setManualFrameName(e.target.value)} placeholder="Vd: trắng lót" className={dialogInput} />
                </label>
                <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                  <span className="block">Máy in</span>
                  <select value={manualMachine} onChange={(e) => setManualMachine(e.target.value)} className={dialogInput}>
                    {FACTORY_MACHINE_GROUPS.map((g) => (
                      <option key={g.id} value={g.label}>{g.label} ({g.machines.join(', ')})</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                  <span className="block">Số khung</span>
                  <input type="number" min={1} max={50} value={manualCount} onChange={(e) => setManualCount(Math.max(1, Number(e.target.value) || 1))} className={dialogInput} />
                </label>
              </div>
            )}
          </section>
        )}

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-ink-charcoal">Lý do</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AD_HOC_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={adHocReason === r}
                onClick={() => setAdHocReason(r)}
                className={`min-h-12 rounded-lg border px-2 py-1.5 text-sm font-medium transition-colors ${
                  adHocReason === r ? 'border-ink-accent bg-ink-accent text-white' : 'border-slate-300 bg-white text-ink-charcoal hover:bg-ink-well'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          {isDamagedReason && <p role="status" className="text-xs text-ink-muted">Gửi xong, app tạo phiếu hủy cho khung hỏng để chờ duyệt.</p>}
        </section>
      </form>
    </Dialog>
  );
};
