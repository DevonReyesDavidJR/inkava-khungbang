import React, { useState } from 'react';
import {
  CheckCircle,
  Wrench,
  Warning,
  MagnifyingGlass,
  LockKey,
  LockKeyOpen,
  CalendarPlus,
  ArrowsClockwise,
  CopySimple,
  Prohibit,
  CheckFat,
  Siren,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { buildWeekDays, formatVnDateFull, getMachineTechnology, TODAY } from '../data/seedData';
import { DemandOrder, GroupSizeDemand } from '../types/khungban';
import { getPermissions } from '../auth/permissions';
import { FeatureIcon } from './FeatureIcon';
import { EmptyFrameIllustration } from './ScreenMotif';
import { ConfirmDialog } from './ConfirmDialog';

export const InspectionView: React.FC = () => {
  const {
    currentRole,
    demands,
    requests,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    confirmFinalReadyAfterPrep,
      simulateKhsxChange,
  } = useKhungBan();

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'THIS_WEEK' | 'UNCHECKED' | 'NEED_PREP' | 'AWAITING_CONFIRM' | 'ALL'>('THIS_WEEK');
  const [selectedWeekDay, setSelectedWeekDay] = useState<string | null>(null);
  const [selectedTech, setSelectedTech] = useState<string>('ALL');
  const [cancelTarget, setCancelTarget] = useState<DemandOrder | null>(null);
  const [activeEditGs, setActiveEditGs] = useState<{ demandId: string; gsId: string } | null>(null);
  const [framesCount, setFramesCount] = useState(1);
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);
  const [neededDate, setNeededDate] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState('');
  const [frameInUseMachine, setFrameInUseMachine] = useState('');
  const [expectedReturnTime, setExpectedReturnTime] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);

  const perms = getPermissions(currentRole);
  const canInspect = perms.canInspectWarehouse;
  const isPlanner = perms.canEditKhsx;

  const openPrepPanel = (demand: DemandOrder, gs: GroupSizeDemand) => {
    setActiveEditGs({ demandId: demand.id, gsId: gs.id });
    setFramesCount(gs.framesToPrep > 0 ? gs.framesToPrep : 1);
    setSelectedLayers([]);
    setNeededDate(demand.neededDate);
    setUrgent(false);
    setNote(gs.inspectionNote ?? '');
    setFrameInUseMachine(gs.frameInUseAtMachine ?? '');
    setExpectedReturnTime(gs.expectedReturnTime ?? '');
    setFeedbackBanner(null);
  };

  const toggleLayer = (layer: string) => {
    setSelectedLayers((prev) => {
      const next = prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer];
      if (next.length > 0) setFramesCount(next.length);
      return next;
    });
  };

  const handleSendPrepRequest = (demand: DemandOrder, gs: GroupSizeDemand) => {
    if (!neededDate) return;
    const res = submitInspectionNeedPrep({
      demandId: demand.id,
      gsId: gs.id,
      framesCount,
      selectedLayers,
      neededDate,
      urgent,
      note: note.trim() || undefined,
      frameInUseAtMachine: frameInUseMachine.trim() || undefined,
      expectedReturnTime: expectedReturnTime.trim() || undefined,
    });
    setActiveEditGs(null);
    if (res.duplicateWarning) {
      setFeedbackBanner({
        type: 'warning',
        text: `Đã gửi phiếu ${res.requestId} cho Tổ trưởng căng khung. ${res.duplicateWarning}`,
      });
    } else {
      setFeedbackBanner({
        type: 'success',
        text: `Đã gửi yêu cầu căng ${framesCount} khung (${demand.styleCode} - ${gs.groupSize}) tới Tổ trưởng căng khung (${res.requestId}).`,
      });
    }
  };

  const scheduledDateSet = new Set(
    demands
      .filter((d) => !d.orderCancelled)
      .map((d) => d.productionDate || d.neededDate)
      .filter(Boolean)
  );
  const weekDays = buildWeekDays(TODAY, scheduledDateSet);
  const weekStart = weekDays[0]?.date ?? TODAY;
  const weekEnd = weekDays[weekDays.length - 1]?.date ?? TODAY;

  const isInThisWeek = (d: DemandOrder) => {
    const target = d.productionDate || d.neededDate;
    if (!target) return true;
    return target >= weekStart && target <= weekEnd;
  };

  const weeklyDemands = demands.filter((d) => !d.orderCancelled && isInThisWeek(d));

  const baseFilteredDemands = demands
    .filter((d) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.styleCode.toLowerCase().includes(q) ||
        d.customer.toLowerCase().includes(q) ||
        d.poNumber.toLowerCase().includes(q) ||
        d.machine.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (filterMode === 'THIS_WEEK') {
        if (d.orderCancelled || !isInThisWeek(d)) return false;
        if (selectedWeekDay) {
          return (d.productionDate || d.neededDate) === selectedWeekDay;
        }
        return true;
      }
      if (filterMode === 'UNCHECKED') return d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM');
      if (filterMode === 'NEED_PREP') return d.groupSizes.some((g) => g.inspectionStatus === 'CAN_CANH');
      if (filterMode === 'AWAITING_CONFIRM') return d.groupSizes.some((g) => g.awaitingFinalConfirm);
      return true;
    })
    .sort((a, b) => {
      const da = a.productionDate || a.neededDate || '9999-99-99';
      const db = b.productionDate || b.neededDate || '9999-99-99';
      return da.localeCompare(db) || a.styleCode.localeCompare(b.styleCode);
    });

  const techSummary = Array.from(
    baseFilteredDemands.reduce((map, d) => {
      const tech = getMachineTechnology(d.machine);
      map.set(tech, (map.get(tech) ?? 0) + 1);
      return map;
    }, new Map<string, number>())
  ).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const filteredDemands =
    selectedTech === 'ALL'
      ? baseFilteredDemands
      : baseFilteredDemands.filter((d) => getMachineTechnology(d.machine) === selectedTech);

  const groupedByTech = Array.from(
    filteredDemands.reduce((map, d) => {
      const tech = getMachineTechnology(d.machine);
      const arr = map.get(tech) ?? [];
      arr.push(d);
      map.set(tech, arr);
      return map;
    }, new Map<string, DemandOrder[]>())
  );

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <div className="flex items-start gap-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
        <FeatureIcon name="inspection" />
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-charcoal">
            Lịch SX tuần này &amp; kiểm khung tại kho
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted">
            Lịch tuần T2 - T7 ({formatVnDateFull(weekStart)} - {formatVnDateFull(weekEnd)}, nghỉ CN trừ khi tăng ca) từ Kế hoạch để chủ động đi kiểm khung và báo phòng bảng sớm.
          </p>
        </div>
      </div>

      {feedbackBanner && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
            feedbackBanner.type === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-emerald-300 bg-emerald-50 text-emerald-950'
          }`}
        >
          {feedbackBanner.type === 'warning' ? (
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          ) : (
            <CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          )}
          <div className="flex-1 font-medium">{feedbackBanner.text}</div>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="text-xs font-bold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Search & Filter bar */}
      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-3.5 shadow-2xs">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="inspection-search" className="sr-only">
              Tìm mã hàng, PO, khách hàng hoặc máy in
            </label>
            <MagnifyingGlass
              size={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="inspection-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã hàng, khách hàng, máy..."
              className="w-full rounded-lg border border-ink-border bg-ink-paper/50 py-2 pl-9 pr-3 text-base sm:text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'THIS_WEEK', label: `Tuần này (${weeklyDemands.length})` },
              { id: 'UNCHECKED', label: 'Chưa kiểm' },
              { id: 'NEED_PREP', label: 'Đã báo phòng bảng' },
              { id: 'AWAITING_CONFIRM', label: 'Chờ xác nhận đủ' },
              { id: 'ALL', label: 'Tất cả' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilterMode(f.id as typeof filterMode);
                  if (f.id !== 'THIS_WEEK') setSelectedWeekDay(null);
                }}
                className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filterMode === f.id
                    ? 'border-ink-cobalt bg-ink-cobalt text-white'
                    : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Weekly Production Strip (T2 - T7, CN only when scheduled overtime) */}
        {filterMode === 'THIS_WEEK' && (
          <div className={`grid grid-cols-2 gap-1.5 border-t border-ink-border pt-3 sm:grid-cols-3 ${weekDays.length === 7 ? 'lg:grid-cols-7' : 'lg:grid-cols-6'}`}>
            {weekDays.map((wd) => {
              const dayOrders = weeklyDemands.filter((d) => (d.productionDate || d.neededDate) === wd.date);
              const dayUnchecked = dayOrders.filter((d) =>
                d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
              ).length;
              const active = selectedWeekDay === wd.date;
              return (
                <button
                  key={wd.date}
                  type="button"
                  onClick={() => setSelectedWeekDay((prev) => (prev === wd.date ? null : wd.date))}
                  className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-ink-cobalt bg-ink-cobalt text-white'
                      : dayUnchecked > 0
                        ? 'border-amber-200 bg-amber-50/50 text-ink-charcoal hover:bg-amber-50'
                        : 'border-ink-border bg-ink-paper/50 text-ink-charcoal hover:bg-ink-well'
                  }`}
                >
                  <div className="truncate text-[11px] font-bold">{wd.shortLabel}</div>
                  <div className={`mt-0.5 font-mono text-[11px] tabular-nums ${active ? 'text-sky-100' : 'text-ink-muted'}`}>
                    {dayOrders.length} mã
                    {dayUnchecked > 0 && (
                      <span className={`ml-1 font-bold ${active ? 'text-amber-200' : 'text-amber-800'}`}>
                        · {dayUnchecked} chưa kiểm
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {/* Machine Technology Filter Pills */}
        {techSummary.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-ink-border pt-2.5">
            <span className="text-[11px] font-semibold text-ink-muted mr-1">Công nghệ in:</span>
            <button
              type="button"
              onClick={() => setSelectedTech('ALL')}
              className={`min-h-[32px] rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                selectedTech === 'ALL'
                  ? 'border-ink-charcoal bg-ink-charcoal text-white'
                  : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
              }`}
            >
              Tất cả ({baseFilteredDemands.length})
            </button>
            {techSummary.map(([tech, count]) => (
              <button
                key={tech}
                type="button"
                onClick={() => setSelectedTech((prev) => (prev === tech ? 'ALL' : tech))}
                className={`min-h-[32px] rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedTech === tech
                    ? 'border-ink-cobalt bg-ink-cobalt text-white'
                    : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                }`}
              >
                {tech} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Demand Orders grouped by Machine Technology */}
      <div className="space-y-5">
        {filteredDemands.length === 0 && demands.length === 0 && (
          <div className="rounded-[2px] border border-dashed border-ink-border bg-white p-8 text-center space-y-1.5">
            <EmptyFrameIllustration />
            <div className="text-sm font-semibold text-ink-charcoal">
              Chưa có mã hàng nào trong danh sách kiểm kho.
            </div>
            <p className="text-xs text-ink-muted">
              Admin nạp mã hàng từ mục <strong>API &amp; nhập dữ liệu</strong> để bắt đầu kiểm kho.
            </p>
          </div>
        )}
        {filteredDemands.length === 0 && demands.length > 0 && (
          <div className="rounded-[2px] border border-ink-border bg-white p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-ink-charcoal">
              Không tìm thấy mã hàng nào khớp bộ lọc hiện tại.
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilterMode('ALL');
                setSelectedTech('ALL');
                setSelectedWeekDay(null);
              }}
              className="rounded-[2px] border border-ink-border bg-ink-paper px-3.5 py-1.5 text-xs font-semibold text-ink-charcoal hover:bg-ink-well"
            >
              Xóa bộ lọc
            </button>
          </div>
        )}
        {groupedByTech.map(([techName, techDemands]) => {
          const techUnchecked = techDemands.filter((d) =>
            d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
          ).length;
          return (
            <section key={techName} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink-border bg-ink-well/70 px-3.5 py-2">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-ink-cobalt" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-ink-charcoal">{techName}</h2>
                  <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-ink-cobalt border border-ink-border">
                    {techDemands.length} mã
                  </span>
                </div>
                {techUnchecked > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    {techUnchecked} mã chưa kiểm
                  </span>
                )}
              </div>
              <div className="space-y-3">
                {techDemands.map((demand) => {
          const totalReq = demand.groupSizes.reduce((s, g) => s + g.framesRequired, 0);
          const totalNeedPrep = demand.groupSizes.reduce((s, g) => s + g.framesToPrep, 0);
          return (
            <article
              key={demand.id}
              className={`overflow-hidden rounded-xl border bg-white shadow-2xs ${
                demand.orderCancelled
                  ? 'border-zinc-300 opacity-75'
                  : demand.artworkChangedWarning
                    ? 'border-amber-500'
                    : 'border-ink-border'
              }`}
            >
              {/* Order Header */}
              <div className="flex flex-col gap-3 border-b border-ink-border bg-ink-paper px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-bold text-ink-charcoal">{demand.styleCode}</span>
                    <span className="rounded-[2px] bg-white border border-ink-border px-2 py-0.5 font-mono text-xs font-semibold text-ink-cobalt">
                      {demand.poNumber}
                    </span>
                    <span className="text-sm font-semibold text-zinc-800">{demand.customer}</span>
                    <span className="rounded-[2px] bg-ink-well px-2 py-0.5 text-xs font-medium text-zinc-800">
                      {demand.machine}
                    </span>
                    {demand.parallelMachines && (
                      <span className="rounded-[2px] bg-purple-100 px-2 py-0.5 text-xs font-bold text-purple-900">
                        Song song 2 máy (×2 bộ)
                      </span>
                    )}
                    {demand.orderCancelled && (
                      <span className="rounded-[2px] bg-red-700 px-2 py-0.5 text-xs font-bold text-white">
                        Đơn hàng đã hủy
                      </span>
                    )}
                    {!demand.artworkLocked && !demand.orderCancelled && (
                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                        <LockKeyOpen size={14} weight="fill" aria-hidden="true" /> Chưa chốt rập/artwork
                      </span>
                    )}
                    {demand.artworkChangedWarning && (
                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">
                        <Warning size={14} weight="fill" aria-hidden="true" /> Đổi phiên bản artwork ({demand.artworkVersion}) - Cần kiểm lại khung cũ
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                    <span>
                      Hình in: <strong className="text-ink-charcoal">{demand.artworkCode}</strong> ({demand.artworkVersion})
                    </span>
                    <span>
                      Lên máy: <strong className="font-mono text-ink-charcoal">{formatVnDateFull(demand.productionDate) || 'Chưa có lịch'} {demand.productionTime}</strong>
                    </span>
                    <span>
                      Ngày cần khung: <strong className="font-mono text-ink-cobalt">{formatVnDateFull(demand.neededDate) || 'Chưa xác định'}</strong>
                    </span>
                    {demand.quantity !== undefined && (
                      <span>
                        Số lượng: <strong className="font-mono text-ink-charcoal">{demand.quantity.toLocaleString('vi-VN')} áo</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 rounded-[2px] border border-ink-border bg-white px-3.5 py-2 text-right">
                  <div className="text-xs text-ink-muted">Tổng bộ khung</div>
                  <div className="font-mono text-sm font-bold text-ink-charcoal tabular-nums">
                    {totalReq} khung{' '}
                    {totalNeedPrep > 0 && (
                      <span className="text-amber-800">({totalNeedPrep} cần căng)</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Planner-only KHSX controls (collapsed by default to keep frame inspection clean) */}
              {isPlanner && !demand.orderCancelled && (
                <details className="border-b border-ink-border bg-ink-cobalt-soft/40 px-4 py-2 text-xs">
                  <summary className="cursor-pointer font-semibold text-ink-cobalt">
                    Điều chỉnh KHSX (dời lịch, đổi artwork, song song, hủy đơn)
                  </summary>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => simulateKhsxChange(demand.id, 'SHIFT_DATE')}
                      disabled={!demand.productionDate}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1 font-semibold text-ink-charcoal transition-colors hover:bg-ink-well disabled:opacity-50"
                    >
                      <CalendarPlus size={14} aria-hidden="true" /> Dời lịch +2 ngày
                    </button>
                    <button
                      type="button"
                      onClick={() => simulateKhsxChange(demand.id, 'CHANGE_ARTWORK')}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-950 transition-colors hover:bg-amber-50"
                    >
                      <ArrowsClockwise size={14} aria-hidden="true" /> Đổi bản artwork
                    </button>
                    <button
                      type="button"
                      onClick={() => simulateKhsxChange(demand.id, 'TOGGLE_PARALLEL')}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1 font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
                    >
                      <CopySimple size={14} aria-hidden="true" /> {demand.parallelMachines ? 'Tắt chạy song song' : 'Chạy song song 2 máy'}
                    </button>
                    {!demand.artworkLocked && (
                      <button
                        type="button"
                        onClick={() => simulateKhsxChange(demand.id, 'LOCK_ARTWORK')}
                        className="inline-flex items-center gap-1 rounded-[2px] border border-emerald-400 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
                      >
                        <LockKey size={14} aria-hidden="true" /> Chốt rập/artwork
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCancelTarget(demand)}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-700 transition-colors hover:bg-red-50"
                    >
                      <Prohibit size={14} aria-hidden="true" /> Hủy đơn hàng
                    </button>
                  </div>
                </details>
              )}

              {/* Group Size Rows */}
              <div className="divide-y divide-zinc-200/80">
                {demand.groupSizes.map((gs) => {
                  const isEditing = activeEditGs?.demandId === demand.id && activeEditGs?.gsId === gs.id;
                  const noteInputId = `note-${gs.id}`;
                  const machineInputId = `machine-${gs.id}`;
                  const returnInputId = `return-${gs.id}`;
                  const countInputId = `count-${gs.id}`;
                  const dateInputId = `date-${gs.id}`;
                  const partialReq = requests.find(
                    (req) =>
                      req.status !== 'DA_XONG' &&
                      (req.completedFrameIndices?.length ?? 0) > 0 &&
                      (req.demandOrderId
                        ? req.demandOrderId === demand.id && req.groupSizeId === gs.id
                        : req.styleCode === demand.styleCode && req.groupSize === gs.groupSize)
                  );
                  const partialDoneCount = partialReq?.completedFrameIndices?.length ?? 0;

                  return (
                    <div key={gs.id} className="px-4 py-3.5">
                      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-ink-charcoal">{gs.groupSize}</span>
                            <span className="rounded-[2px] bg-ink-well px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800">
                              Cần {gs.framesRequired} khung
                            </span>
                            {gs.inspectionStatus === 'CHUA_KIEM' && (
                              <span className="rounded-[2px] bg-zinc-200 px-2 py-0.5 text-xs font-semibold text-zinc-800">
                                Chưa kiểm tra
                              </span>
                            )}
                            {gs.inspectionStatus === 'DU_KHUNG' && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                                <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đủ khung (OK)
                              </span>
                            )}
                            {gs.inspectionStatus === 'CAN_CANH' && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                                <Wrench size={14} weight="fill" aria-hidden="true" /> Cần căng {gs.framesToPrep} khung
                              </span>
                            )}
                            {partialReq && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] border border-amber-400 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                                <Warning size={14} weight="fill" className="text-amber-700" aria-hidden="true" />
                                Khung chụp chưa xong ({partialDoneCount}/{partialReq.framesCount}) - chưa xác nhận đủ khung
                              </span>
                            )}
                            {gs.awaitingFinalConfirm && (
                              <span className="rounded-[2px] bg-ink-cobalt px-2 py-0.5 text-xs font-bold text-white">
                                Đã căng xong - chờ kiểm lại
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {gs.colorLayers.map((c) => (
                              <span key={c} className="max-w-full break-words rounded-[2px] border border-ink-border bg-ink-paper px-2 py-0.5 text-[11px] text-zinc-800">
                                {c}
                              </span>
                            ))}
                          </div>

                          {gs.frameInUseAtMachine && (
                            <div className="text-xs font-medium text-amber-900">
                              Khung đang dùng tại <strong>{gs.frameInUseAtMachine}</strong>
                              {gs.expectedReturnTime ? `, dự kiến trả lúc ${gs.expectedReturnTime}` : ''}
                            </div>
                          )}

                          {gs.inspectionNote && (
                            <div className="text-xs text-ink-muted">
                              Ghi chú ({gs.inspectedAt}, {gs.inspectedBy}): {gs.inspectionNote}
                            </div>
                          )}
                        </div>

                        {/* Action buttons - large touch targets >= 44px for tablet in warehouse */}
                        {!demand.orderCancelled && canInspect && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {gs.awaitingFinalConfirm ? (
                              <button
                                type="button"
                                onClick={() => confirmFinalReadyAfterPrep(demand.id, gs.id)}
                                className="inline-flex min-h-[44px] items-center gap-2 rounded-[2px] bg-emerald-700 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
                              >
                                <CheckFat size={18} weight="fill" aria-hidden="true" />
                                Kiểm thực tế & xác nhận đủ khung
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    markGroupSizeReady(demand.id, gs.id);
                                    setActiveEditGs(null);
                                  }}
                                  className={`inline-flex min-h-[44px] flex-1 sm:flex-initial sm:min-w-[126px] items-center justify-center gap-1.5 rounded-[2px] border px-3 sm:px-4 py-2 text-sm font-bold transition-colors ${
                                    gs.inspectionStatus === 'DU_KHUNG'
                                      ? 'border-emerald-700 bg-emerald-700 text-white'
                                      : 'border-emerald-400 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                                  }`}
                                >
                                  <CheckCircle size={18} weight="bold" aria-hidden="true" />
                                  Đủ khung
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openPrepPanel(demand, gs)}
                                  className={`inline-flex min-h-[44px] flex-1 sm:flex-initial sm:min-w-[156px] items-center justify-center gap-1.5 rounded-[2px] border px-3 sm:px-4 py-2 text-sm font-bold transition-colors ${
                                    isEditing
                                      ? 'border-ink-cobalt bg-ink-cobalt text-white'
                                      : 'border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100'
                                  }`}
                                >
                                  <Wrench size={18} weight="bold" aria-hidden="true" />
                                  Báo phòng bảng
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Inline Need-Prep Form */}
                      {isEditing && (
                        <div className="mt-3.5 rounded-[2px] border-2 border-ink-cobalt/40 bg-ink-cobalt-soft/45 p-4 space-y-3.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-ink-charcoal">
                              Báo thiếu / khung không đạt - gửi thẳng Tổ căng khung
                            </h4>
                            <button
                              type="button"
                              onClick={() => setActiveEditGs(null)}
                              className="text-xs font-semibold text-ink-muted hover:text-ink-charcoal"
                            >
                              Đóng
                            </button>
                          </div>

                          <div>
                            <div className="mb-1.5 text-xs font-semibold text-zinc-700">
                              Chọn màu / lớp in thiếu hoặc hư (tự cộng số khung):
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {gs.colorLayers.map((layer) => {
                                const active = selectedLayers.includes(layer);
                                return (
                                  <button
                                    key={layer}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => toggleLayer(layer)}
                                    className={`min-h-[42px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                      active
                                        ? 'border-ink-cobalt bg-ink-cobalt text-white'
                                        : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                                    }`}
                                  >
                                    {layer}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label htmlFor={countInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Số khung cần căng *
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-label="Giảm số khung"
                                  onClick={() => setFramesCount((c) => Math.max(1, c - 1))}
                                  className="flex h-11 w-11 items-center justify-center rounded-[2px] border border-ink-border bg-white text-lg font-bold text-ink-charcoal hover:bg-ink-well"
                                >
                                  −
                                </button>
                                <input
                                  id={countInputId}
                                  type="number"
                                  min={1}
                                  max={gs.framesRequired * 2}
                                  value={framesCount}
                                  onChange={(e) => setFramesCount(Math.max(1, Number(e.target.value)))}
                                  className="h-11 w-20 rounded-[2px] border border-ink-border bg-white text-center font-mono text-base font-bold"
                                />
                                <button
                                  type="button"
                                  aria-label="Tăng số khung"
                                  onClick={() => setFramesCount((c) => c + 1)}
                                  className="flex h-11 w-11 items-center justify-center rounded-[2px] border border-ink-border bg-white text-lg font-bold text-ink-charcoal hover:bg-ink-well"
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div>
                              <label htmlFor={dateInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Ngày cần khung *
                              </label>
                              <input
                                id={dateInputId}
                                type="date"
                                value={neededDate}
                                onChange={(e) => setNeededDate(e.target.value)}
                                className="h-11 w-full rounded-[2px] border border-ink-border bg-white px-3 font-mono text-sm"
                              />
                            </div>

                            <div className="flex items-end">
                              <label className="flex h-11 w-full items-center justify-between rounded-[2px] border border-red-300 bg-white px-3 text-xs font-bold text-red-800">
                                <span className="inline-flex items-center gap-1.5">
                                  <Siren size={16} weight="fill" className="text-red-700" aria-hidden="true" />
                                  Khẩn - Máy đang chờ
                                </span>
                                <input
                                  type="checkbox"
                                  checked={urgent}
                                  onChange={(e) => setUrgent(e.target.checked)}
                                  className="h-5 w-5 accent-red-700"
                                />
                              </label>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label htmlFor={noteInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Ghi chú / Lý do (tùy chọn)
                              </label>
                              <input
                                id={noteInputId}
                                type="text"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder='Ví dụ: Thiếu màu 3 trắng lót, khung bị rách góc'
                                className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label htmlFor={machineInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                  Đang ở máy khác
                                </label>
                                <input
                                  id={machineInputId}
                                  type="text"
                                  value={frameInUseMachine}
                                  onChange={(e) => setFrameInUseMachine(e.target.value)}
                                  placeholder="Ví dụ: OVAL 18M L1"
                                  className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                                />
                              </div>
                              <div>
                                <label htmlFor={returnInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                  Giờ dự kiến trả
                                </label>
                                <input
                                  id={returnInputId}
                                  type="text"
                                  value={expectedReturnTime}
                                  onChange={(e) => setExpectedReturnTime(e.target.value)}
                                  placeholder="Ví dụ: 17:00"
                                  className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveEditGs(null)}
                              className="min-h-[44px] rounded-[2px] border border-ink-border bg-white px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-ink-well"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendPrepRequest(demand, gs)}
                              disabled={!neededDate}
                              className="min-h-[44px] rounded-[2px] bg-ink-cobalt px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-50"
                            >
                              Gửi yêu cầu căng ({framesCount} khung)
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={cancelTarget ? `Hủy đơn hàng ${cancelTarget.styleCode}?` : 'Hủy đơn hàng?'}
        description={
          cancelTarget
            ? `Xác nhận hủy đơn ${cancelTarget.styleCode} (${cancelTarget.poNumber})? Các yêu cầu chưa căng sẽ được gỡ bỏ, khung đã căng giữ lại chờ duyệt hủy.`
            : ''
        }
        confirmLabel="Xác nhận hủy đơn"
        onConfirm={() => {
          if (cancelTarget) {
            simulateKhsxChange(cancelTarget.id, 'CANCEL_ORDER');
            setCancelTarget(null);
          }
        }}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
};
