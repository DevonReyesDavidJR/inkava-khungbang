import { countStyles, inInspectionScope, styleKey } from '../utils/demandScope';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  CheckCircle,
  Wrench,
  Warning,
  MagnifyingGlass,
  LockKeyOpen,
  CheckFat,
  Siren,
  ListChecks,
  X,
  CheckSquare,
  Square,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import {
  buildWeekDays,
  formatVnDateFull,
  getMachineTechnologies,
  TODAY,
} from '../data/seedData';
import { DemandOrder, GroupSizeDemand } from '../types/khungban';
import { getPermissions } from '../auth/permissions';
import { useFocusTrap } from '../motion/motionTokens';
import { FeatureIcon } from './FeatureIcon';
import { PageHeader } from './PageHeader';
import { EmptyFrameIllustration } from './ScreenMotif';
import { MachineFilterBar, matchesMachineSelection } from './MachineFilterBar';
import { KehoachMachineSchedule } from './KehoachMachineSchedule';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import { findKehoachAssignmentsForStyle, formatKehoachSizeSummary, projectKehoachDemandForSearch, sortSizesNaturally, syncDemandMachineWithKehoach } from '../services/kehoachApi';

interface InspectionFrameItem {
  key: string;
  demandId: string;
  gsId: string;
  groupSize: string;
  label: string;
}

interface StyleDemandGroup {
  key: string;
  styleCode: string;
  demands: DemandOrder[];
  machines: string[];
  customers: string[];
  artworkCodes: string[];
  earliestDate: string;
  allArtworkLocked: boolean;
  allCancelled: boolean;
}

function groupDemandsByStyle(demands: DemandOrder[], techName: string): StyleDemandGroup[] {
  const map = new Map<string, StyleDemandGroup>();
  for (const d of demands) {
    const styleKey = d.styleCode.trim().normalize('NFC').toUpperCase();
    const key = `${techName}::${styleKey}`;
    const targetDate = d.productionDate || d.neededDate || '';
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        styleCode: d.styleCode,
        demands: [d],
        machines: d.machine ? [d.machine] : [],
        customers: d.customer ? [d.customer] : [],
        artworkCodes: d.artworkCode ? [d.artworkCode] : [],
        earliestDate: targetDate,
        allArtworkLocked: d.artworkLocked,
        allCancelled: Boolean(d.orderCancelled),
      });
    } else {
      existing.demands.push(d);
      if (d.machine && !existing.machines.includes(d.machine)) existing.machines.push(d.machine);
      if (d.customer && !existing.customers.includes(d.customer)) existing.customers.push(d.customer);
      if (d.artworkCode && !existing.artworkCodes.includes(d.artworkCode)) existing.artworkCodes.push(d.artworkCode);
      if (targetDate && (!existing.earliestDate || targetDate < existing.earliestDate)) {
        existing.earliestDate = targetDate;
      }
      if (!d.artworkLocked) existing.allArtworkLocked = false;
      if (!d.orderCancelled) existing.allCancelled = false;
    }
  }
  return Array.from(map.values());
}

function buildGroupFrameItems(group: StyleDemandGroup): InspectionFrameItem[] {
  const items: InspectionFrameItem[] = [];
  for (const demand of group.demands) {
    if (demand.orderCancelled) continue;
    for (const gs of demand.groupSizes) {
      const layers =
        gs.colorLayers.length > 0
          ? gs.colorLayers
          : Array.from({ length: Math.max(1, gs.framesRequired) }, (_, idx) => `Khung #${String(idx + 1).padStart(2, '0')}`);
      layers.forEach((layer, idx) => {
        items.push({
          key: `${demand.id}::${gs.id}::${idx}`,
          demandId: demand.id,
          gsId: gs.id,
          groupSize: gs.groupSize,
          label: gs.groupSize && !layer.includes(gs.groupSize) ? `${gs.groupSize} · ${layer}` : layer,
        });
      });
    }
  }
  return items;
}

function getGroupStatus(group: StyleDemandGroup): {
  label: string;
  cls: string;
  kind: 'DONE' | 'AWAITING' | 'NEED_PREP' | 'UNCHECKED';
} {
  const allGs = group.demands.filter((d) => !d.orderCancelled).flatMap((d) => d.groupSizes);
  if (allGs.some((g) => g.awaitingFinalConfirm)) {
    return { label: 'Chờ xác nhận đủ', cls: 'bg-ink-cobalt text-white', kind: 'AWAITING' };
  }
  const needPrepCount = allGs.reduce((s, g) => s + (g.inspectionStatus === 'CAN_CANH' ? g.framesToPrep : 0), 0);
  const uncheckedCount = allGs.filter((g) => g.inspectionStatus === 'CHUA_KIEM').length;
  if (needPrepCount > 0) {
    return { label: `Đã báo phòng bảng (${needPrepCount})`, cls: 'bg-ink-cobalt-soft text-ink-cobalt', kind: 'NEED_PREP' };
  }
  if (uncheckedCount > 0) {
    return { label: `Chưa kiểm (${uncheckedCount}/${allGs.length})`, cls: 'bg-amber-100 text-amber-900', kind: 'UNCHECKED' };
  }
  return { label: 'Đủ khung', cls: 'bg-emerald-100 text-emerald-900', kind: 'DONE' };
}

export const InspectionView: React.FC = () => {
  const {
    currentRole,
    demands,
    kehoachAssignments,
    realtimeSync,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    confirmFinalReadyAfterPrep,
  } = useKhungBan();

  const [search, setSearch] = useState('');
  const [frameListRef, setFrameListRef] = useState<string | null>(null);
  const closeFrameList = useCallback(() => setFrameListRef(null), []);
  const [filterMode, setFilterMode] = useState<'THIS_WEEK' | 'UNCHECKED' | 'NEED_PREP' | 'AWAITING_CONFIRM' | 'ALL'>('THIS_WEEK');
  const [selectedWeekDay, setSelectedWeekDay] = useState<string | null>(null);
  const [selectedTech, setSelectedTech] = useState<string>('ALL');
  const [selectedMachine, setSelectedMachine] = useState<string>('ALL');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);

  // Popup checklist state (matches ScheduleView modal workflow, grouped by styleCode for single-pass approval)
  const [inspectingGroup, setInspectingGroup] = useState<StyleDemandGroup | null>(null);
  const [inspectingTech, setInspectingTech] = useState<string>('');
  const [checkedOkMap, setCheckedOkMap] = useState<Record<string, boolean>>({});
  const [neededDate, setNeededDate] = useState(TODAY);
  const [urgent, setUrgent] = useState(false);
  const [frameDamaged, setFrameDamaged] = useState(false);
  const [note, setNote] = useState('');
  const modalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(Boolean(inspectingGroup), modalRef, () => setInspectingGroup(null));

  const perms = getPermissions(currentRole);
  const canInspect = perms.canInspectWarehouse;

  const openInspectModal = (group: StyleDemandGroup, techLabel?: string) => {
    const items = buildGroupFrameItems(group);
    const initialChecked: Record<string, boolean> = {};
    for (const demand of group.demands) {
      if (demand.orderCancelled) continue;
      for (const gs of demand.groupSizes) {
        const gsItems = items.filter((it) => it.demandId === demand.id && it.gsId === gs.id);
        if (gs.inspectionStatus === 'DU_KHUNG' || gs.awaitingFinalConfirm) {
          gsItems.forEach((it) => {
            initialChecked[it.key] = true;
          });
        }
      }
    }
    setInspectingGroup(group);
    setInspectingTech(techLabel || getMachineTechnologies(group.machines[0] || '')[0]);
    setCheckedOkMap(initialChecked);
    setNeededDate(group.earliestDate || TODAY);
    setUrgent(false);
    setFrameDamaged(false);
    const firstNote = group.demands.flatMap((d) => d.groupSizes).find((g) => g.inspectionNote)?.inspectionNote ?? '';
    setNote(firstNote);
    setFeedbackBanner(null);
  };

  const modalItems = inspectingGroup ? buildGroupFrameItems(inspectingGroup) : [];
  const totalModalFrames = modalItems.length;
  const checkedCount = modalItems.filter((it) => Boolean(checkedOkMap[it.key])).length;
  const missingCount = Math.max(0, totalModalFrames - checkedCount);
  const allChecked = totalModalFrames > 0 && checkedCount === totalModalFrames;

  const toggleAllModalFrames = () => {
    setCheckedOkMap(() => {
      if (allChecked) return {};
      const next: Record<string, boolean> = {};
      modalItems.forEach((it) => {
        next[it.key] = true;
      });
      return next;
    });
  };

  const handleConfirmAllReady = () => {
    if (!inspectingGroup || !allChecked) return;
    let totalSets = 0;
    for (const demand of inspectingGroup.demands) {
      if (demand.orderCancelled) continue;
      for (const gs of demand.groupSizes) {
        if (gs.awaitingFinalConfirm) {
          confirmFinalReadyAfterPrep(demand.id, gs.id);
        } else {
          markGroupSizeReady(demand.id, gs.id);
        }
        totalSets += 1;
      }
    }
    setFeedbackBanner({
      type: 'success',
      text: `Đã xác nhận đủ toàn bộ ${totalModalFrames}/${totalModalFrames} khung (${totalSets} bộ khung) tại kho cho mã ${inspectingGroup.styleCode}.`,
    });
    setInspectingGroup(null);
  };

  const handleReportMissingFrames = () => {
    if (!inspectingGroup || missingCount === 0) return;
    let readyGroups = 0;
    let prepGroups = 0;
    let totalPrepFrames = 0;
    let dupWarning: string | undefined;

    for (const demand of inspectingGroup.demands) {
      if (demand.orderCancelled) continue;
      for (const gs of demand.groupSizes as GroupSizeDemand[]) {
        const gsItems = modalItems.filter((it) => it.demandId === demand.id && it.gsId === gs.id);
        const missingItems = gsItems.filter((it) => !checkedOkMap[it.key]);
        if (missingItems.length === 0) {
          if (gs.awaitingFinalConfirm) {
            confirmFinalReadyAfterPrep(demand.id, gs.id);
          } else if (gs.inspectionStatus !== 'DU_KHUNG') {
            markGroupSizeReady(demand.id, gs.id);
          }
          readyGroups += 1;
        } else {
          const res = submitInspectionNeedPrep({
            demandId: demand.id,
            gsId: gs.id,
            framesCount: missingItems.length,
            selectedLayers: missingItems.map((m) => m.label),
            neededDate: neededDate || TODAY,
            urgent,
            frameDamaged,
            note: note.trim() || undefined,
          });
          prepGroups += 1;
          totalPrepFrames += missingItems.length;
          if (res.duplicateWarning) dupWarning = res.duplicateWarning;
        }
      }
    }

    setFeedbackBanner({
      type: dupWarning ? 'warning' : 'success',
      text: `Đã kiểm mã ${inspectingGroup.styleCode}: báo phòng bảng căng ${totalPrepFrames} khung thiếu/hỏng (${prepGroups} bộ)${readyGroups > 0 ? `, ${readyGroups} bộ đủ khung` : ''}${frameDamaged ? ' - Đã tự động xếp khung hỏng vào kho chờ hủy bên Phòng bản' : ''}.${dupWarning ? ` ${dupWarning}` : ''}`,
    });
    setInspectingGroup(null);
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

  const syncedDemands = useMemo(
    () => (kehoachAssignments.length ? demands.map((d) => syncDemandMachineWithKehoach(d, kehoachAssignments)) : demands),
    [demands, kehoachAssignments]
  );
  const scopedAll = syncedDemands.filter((d) => inInspectionScope(d, weekStart));

  const searchedAssignments = useMemo(() => findKehoachAssignmentsForStyle(kehoachAssignments, search), [kehoachAssignments, search]);
  const scopedDemands = searchedAssignments.length ? syncedDemands.flatMap((demand) => {
    const projected = projectKehoachDemandForSearch(demand, searchedAssignments, search);
    return projected ? [projected] : [];
  }) : syncedDemands;

  // Bắt đầu thu thập từ tuần này: khung của lịch trước đầu tuần coi như đã xác nhận, không đưa vào danh sách kiểm.
  // Từ tuần này trở đi, khung nào vào lịch Kế hoạch thì mới được kiểm và bổ sung dần.
  const baseFilteredDemands = scopedDemands
    .filter((d) => {
      const target = d.productionDate || d.neededDate;
      if (target && target < weekStart) return false;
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

  // Current API assignments take precedence over the technology on an older warehouse record.
  const styleTechMap = scopedDemands
    .filter((d) => !d.orderCancelled)
    .reduce((map, d) => {
      const set = map.get(d.styleCode) ?? new Set<string>();
      const current = findKehoachAssignmentsForStyle(kehoachAssignments, d.styleCode);
      const technologies = current.length ? current.map((entry) => entry.technologyLabel).filter(Boolean) : getMachineTechnologies(d.machine);
      technologies.forEach((technology) => set.add(technology));
      map.set(d.styleCode, set);
      return map;
    }, new Map<string, Set<string>>());

  const techCountMap = (() => {
    const sets = new Map<string, Set<string>>();
    for (const d of baseFilteredDemands) {
      for (const tech of getMachineTechnologies(d.machine)) {
        const set = sets.get(tech) ?? new Set<string>();
        set.add(styleKey(d.styleCode));
        sets.set(tech, set);
      }
    }
    return new Map(Array.from(sets, ([tech, set]) => [tech, set.size] as [string, number]));
  })();

  const filteredDemands = baseFilteredDemands.filter((d) =>
    matchesMachineSelection(d.machine, selectedTech, selectedMachine)
  );

  const groupedByTech = Array.from(
    filteredDemands.reduce((map, d) => {
      const techs =
        selectedTech === 'ALL' ? getMachineTechnologies(d.machine) : [selectedTech];
      techs.forEach((tech) => {
        const arr = map.get(tech) ?? [];
        if (!arr.some((x) => x.id === d.id)) arr.push(d);
        map.set(tech, arr);
      });
      return map;
    }, new Map<string, DemandOrder[]>())
  );

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <PageHeader icon="inspection" title="Kiểm kho khung" meta={`Lịch sản xuất T2–T7, ${formatVnDateFull(weekStart)} – ${formatVnDateFull(weekEnd)}`} />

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
          <button type="button" onClick={() => setFeedbackBanner(null)} className="text-xs font-medium underline">
            Đóng
          </button>
        </div>
      )}

      {/* Search + Filters + Weekly Strip + Machine Tech Pills */}
      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-3.5 shadow-2xs">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="inspection-search" className="sr-only">
              Tìm mã hàng, khách hàng hoặc máy in
            </label>
            <MagnifyingGlass
              size={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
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
          <div className="chip-row">
            {[
              { id: 'THIS_WEEK', label: `Tuần này (${countStyles(weeklyDemands)})` },
              { id: 'UNCHECKED', label: `Chưa kiểm (${countStyles(scopedAll.filter((d) => d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')))})` },
              { id: 'NEED_PREP', label: `Đã báo phòng bảng (${countStyles(scopedAll.filter((d) => d.groupSizes.some((g) => g.inspectionStatus === 'CAN_CANH')))})` },
              { id: 'AWAITING_CONFIRM', label: `Chờ xác nhận đủ (${countStyles(scopedAll.filter((d) => d.groupSizes.some((g) => g.awaitingFinalConfirm)))})` },
              { id: 'ALL', label: `Tất cả (${countStyles(scopedAll)})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilterMode(f.id as typeof filterMode);
                  if (f.id !== 'THIS_WEEK') setSelectedWeekDay(null);
                }}
                className={`min-h-10 sm:min-h-9 rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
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

        {filterMode === 'THIS_WEEK' && (
          <div
            className={`chip-row border-t border-ink-border pt-3 sm:grid sm:grid-cols-3 sm:gap-2 ${
              weekDays.length === 7 ? 'lg:grid-cols-7' : 'lg:grid-cols-6'
            }`}
          >
            {weekDays.map((wd) => {
              const dayOrders = weeklyDemands.filter((d) => (d.productionDate || d.neededDate) === wd.date);
              const dayUnchecked = countStyles(dayOrders.filter((d) =>
                d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
              ));
              const active = selectedWeekDay === wd.date;
              return (
                <button
                  key={wd.date}
                  type="button"
                  onClick={() => setSelectedWeekDay((prev) => (prev === wd.date ? null : wd.date))}
                  className={`min-h-11 rounded-lg border px-3 py-2 text-left transition-colors sm:px-2.5 ${
                    active
                      ? 'border-ink-cobalt bg-ink-cobalt text-white'
                      : dayUnchecked > 0
                        ? 'border-amber-200 bg-amber-50/50 text-ink-charcoal hover:bg-amber-50'
                        : 'border-ink-border bg-ink-paper/50 text-ink-charcoal hover:bg-ink-well'
                  }`}
                >
                  <div className="truncate text-xs font-medium">{wd.shortLabel}</div>
                  <div className={`mt-0.5 text-xs tabular-nums ${active ? 'text-white/70' : 'text-ink-muted'}`}>
                    {countStyles(dayOrders)} mã
                    {dayUnchecked > 0 && (
                      <span className={`ml-1 font-semibold ${active ? 'text-amber-200' : 'text-amber-800'}`}>
                        · {dayUnchecked} chưa kiểm
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <MachineFilterBar
          selectedTech={selectedTech}
          onSelectTech={setSelectedTech}
          selectedMachine={selectedMachine}
          onSelectMachine={setSelectedMachine}
          countsByTech={techCountMap}
          totalCount={countStyles(baseFilteredDemands)}
          className="border-t border-ink-border pt-2.5"
        />
      </div>

      {searchedAssignments.length > 0 && <KehoachMachineSchedule
        assignments={searchedAssignments}
        search={search}
        from={realtimeSync.from}
        to={realtimeSync.to}
        lastSyncAt={realtimeSync.lastSyncAt}
        stale={Boolean(realtimeSync.error)}
        onOpen={setFrameListRef}
      />}
      {frameListRef && <KehoachFrameListDialog key={frameListRef} styleCode={frameListRef} onClose={closeFrameList} />}

      {/* Compact List Grouped by Printing Machine Technology */}
      <div className="space-y-4">
        {filteredDemands.length === 0 && demands.length === 0 && (
          <div className="rounded-xl border border-dashed border-ink-border bg-white p-8 text-center space-y-1.5">
            <EmptyFrameIllustration />
            <div className="text-sm font-semibold text-ink-charcoal">
              Chưa có mã hàng nào trong danh sách kiểm kho.
            </div>
          </div>
        )}

        {filteredDemands.length === 0 && demands.length > 0 && (
          <div className="rounded-xl border border-ink-border bg-white p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-ink-charcoal">
              Không tìm thấy mã hàng nào khớp bộ lọc hiện tại.
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilterMode('ALL');
                setSelectedTech('ALL');
                setSelectedMachine('ALL');
                setSelectedWeekDay(null);
              }}
              className="rounded-lg border border-ink-border bg-ink-paper px-3.5 py-1.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well"
            >
              Xem tất cả mã
            </button>
          </div>
        )}

        {groupedByTech.map(([techName, techDemands]) => {
          const styleGroups = groupDemandsByStyle(techDemands, techName);
          const techUnchecked = styleGroups.filter((g) =>
            g.demands.some((d) => d.groupSizes.some((gs) => gs.inspectionStatus === 'CHUA_KIEM'))
          ).length;

          return (
            <section
              key={techName}
              className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper/75 px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink-charcoal">{techName}</h2>
                  <span className="rounded-md border border-ink-border bg-white px-2 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                    {styleGroups.length} mã
                  </span>
                </div>
                {techUnchecked > 0 && (
                  <span className="rounded-md bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                    {techUnchecked} mã chưa kiểm
                  </span>
                )}
              </div>

              <div className="divide-y divide-ink-border">
                {styleGroups.map((group) => {
                  const totalFrames = buildGroupFrameItems(group).length;
                  const activeGs = group.demands.filter((d) => !d.orderCancelled).flatMap((d) => d.groupSizes);
                  const totalSets = activeGs.length;
                  const groupSizeSummary = formatKehoachSizeSummary(
                    activeGs.flatMap((g) => g.nhomSize ?? []),
                    activeGs.flatMap((g) => g.sizes ?? [])
                  );
                  const status = getGroupStatus(group);
                  const allTechsForStyle = Array.from(styleTechMap.get(group.styleCode) ?? []);
                  const isMultiTech = allTechsForStyle.length > 1;
                  return (
                    <div
                      key={group.key}
                      className={`flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                        group.allCancelled ? 'opacity-60' : 'hover:bg-ink-paper/50'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Xem chi tiết khung mã ${group.styleCode}`}
                            aria-haspopup="dialog"
                            onClick={() => setFrameListRef(group.styleCode)}
                            className="text-left tabular-nums text-sm sm:text-base font-semibold text-ink-cobalt underline decoration-ink-cobalt/35 underline-offset-2 hover:decoration-ink-cobalt"
                          >
                            {group.styleCode}
                          </button>
                          <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt tabular-nums">
                            {totalFrames} khung
                          </span>
                          {groupSizeSummary && (
                            <span className="rounded-md border border-ink-border bg-ink-cobalt-soft px-2 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                              Size: {groupSizeSummary}
                            </span>
                          )}
                          {totalSets > 1 && (
                            <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                              {totalSets} bộ khung · duyệt 1 lần
                            </span>
                          )}
                          <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${status.cls}`}>
                            {status.label}
                          </span>
                          {isMultiTech && (
                            <span
                              title={`Mã này chạy ${allTechsForStyle.length} công nghệ: ${allTechsForStyle.join(', ')}`}
                              className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt"
                            >
                              {allTechsForStyle.length} công nghệ ({allTechsForStyle.join(' · ')})
                            </span>
                          )}
                          {!group.allArtworkLocked && !group.allCancelled && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950">
                              <LockKeyOpen size={11} aria-hidden="true" /> Chưa chốt rập
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                          <span className="truncate font-medium text-slate-700">
                            {group.customers.join(' / ')} · {group.machines.join(', ')}
                          </span>
                          <span>
                            Lên máy:{' '}
                            <strong className="tabular-nums text-ink-charcoal">
                              {formatVnDateFull(group.earliestDate) || 'Chưa gắn ngày'}
                            </strong>
                          </span>
                          {group.artworkCodes.length > 0 && (
                            <span className="truncate max-w-[240px]">{group.artworkCodes.join(' / ')}</span>
                          )}
                        </div>
                        {(() => {
                          const inspected = activeGs.filter((g) => g.inspectedBy || g.inspectedAt);
                          if (inspected.length === 0) return null;
                          const by = Array.from(new Set(inspected.map((g) => g.inspectedBy).filter(Boolean))).join(', ');
                          const at = inspected.map((g) => g.inspectedAt).filter(Boolean).sort().reverse()[0];
                          return (
                            <p className={`text-xs ${status.kind === 'DONE' ? 'text-emerald-800' : 'text-ink-muted'}`}>
                              Xác nhận kiểm: <strong className="font-medium text-ink-charcoal">{by || '—'}</strong>
                              {at ? <span className="tabular-nums"> · {at}</span> : null}
                            </p>
                          );
                        })()}
                      </div>

                      {!group.allCancelled && canInspect && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openInspectModal(group, techName)}
                            className={`inline-flex min-h-11 sm:min-h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-medium transition-colors ${
                              status.kind === 'AWAITING'
                                ? 'bg-ink-cobalt text-white hover:bg-ink-cobalt-hover'
                                : status.kind === 'DONE'
                                  ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                  : 'bg-ink-cobalt text-white hover:bg-ink-cobalt-hover'
                            }`}
                          >
                            {status.kind === 'AWAITING' ? (
                              <>
                                <CheckFat size={14} weight="fill" aria-hidden="true" />
                                Xác nhận đủ khung
                              </>
                            ) : status.kind === 'DONE' ? (
                              <>
                                <CheckCircle size={14} weight="fill" aria-hidden="true" />
                                Xem / kiểm lại
                              </>
                            ) : (
                              <>
                                <ListChecks size={15} weight="bold" aria-hidden="true" />
                                Kiểm khung{totalSets > 1 ? ` (${totalSets} bộ)` : ''}
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Checklist Popup Modal (Same clean UX as Screen Room confirmation popup) */}
      {inspectingGroup && (
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-modal-title"
        >
          <div
            ref={modalRef}
            className="ink-modal-in w-full max-w-lg overflow-hidden rounded-t-2xl sm:rounded-2xl border border-ink-border bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-ink-border bg-white px-5 py-4">
              <div className="min-w-0">
                <h2 id="inspect-modal-title" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-charcoal">
                  <FeatureIcon name="inspection" size="section" />
                  <span>Kiểm khung tại kho ({inspectingGroup.styleCode})</span>
                  {inspectingTech && (
                    <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt">
                      {inspectingTech}
                    </span>
                  )}
                </h2>
                <p className="mt-0.5 truncate text-xs text-ink-muted">
                  {inspectingGroup.customers.join(' / ')} · {inspectingGroup.machines.join(', ')} · Tổng{' '}
                  <strong className="tabular-nums text-ink-cobalt">{totalModalFrames} khung</strong>
                </p>
                {(styleTechMap.get(inspectingGroup.styleCode)?.size ?? 0) > 1 && (
                  <p className="mt-1 text-xs font-medium text-ink-cobalt">
                    Đa công nghệ ({Array.from(styleTechMap.get(inspectingGroup.styleCode) ?? []).join(' + ')}) - đang kiểm loại khung của {inspectingTech}.
                  </p>
                )}
                {(() => {
                  const inspected = inspectingGroup.demands
                    .filter((d) => !d.orderCancelled)
                    .flatMap((d) => d.groupSizes)
                    .filter((g) => g.inspectedBy || g.inspectedAt);
                  if (inspected.length === 0) return null;
                  const by = Array.from(new Set(inspected.map((g) => g.inspectedBy).filter(Boolean))).join(', ');
                  const at = inspected.map((g) => g.inspectedAt).filter(Boolean).sort().reverse()[0];
                  return (
                    <p className="mt-1 text-xs text-emerald-800">
                      Xác nhận gần nhất: <strong className="font-medium">{by || '—'}</strong>
                      {at ? <span className="tabular-nums"> · {at}</span> : null}
                    </p>
                  );
                })()}
                {(() => {
                  const activeGs = inspectingGroup.demands.filter((d) => !d.orderCancelled).flatMap((d) => d.groupSizes);
                  const allNhom = Array.from(new Set(activeGs.flatMap((g) => g.nhomSize ?? []).filter(Boolean)));
                  const allSizes = sortSizesNaturally(activeGs.flatMap((g) => g.sizes ?? []));
                  if (allNhom.length === 0 && allSizes.length === 0) return null;
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs">
                      {allNhom.length > 0 && (
                        <span className="rounded-md border border-ink-border bg-ink-cobalt-soft px-1.5 py-0.5 tabular-nums font-semibold text-ink-cobalt">
                          Nhóm size lệnh: {allNhom.join(', ')}
                        </span>
                      )}
                      {allSizes.length > 0 && (
                        <span className="inline-flex flex-wrap items-center gap-1 text-slate-700">
                          <span className="font-semibold">Đủ size ({allSizes.length}):</span>
                          {allSizes.map((sz) => (
                            <span
                              key={sz}
                              className="rounded-md bg-slate-100 px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-charcoal"
                            >
                              {sz}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              <button
                type="button"
                aria-label="Đóng hộp kiểm khung"
                onClick={() => setInspectingGroup(null)}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper px-5 py-2.5 text-xs">
              <span className="font-semibold text-ink-charcoal">
                Đạt tại kho:{' '}
                <strong className="text-emerald-700 tabular-nums">
                  {checkedCount}/{totalModalFrames}
                </strong>{' '}
                khung
                {missingCount > 0 && (
                  <span className="ml-1.5 tabular-nums text-amber-800">
                    (thiếu {missingCount})
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={toggleAllModalFrames}
                className="font-semibold text-ink-cobalt hover:underline"
              >
                {allChecked ? 'Bỏ tích tất cả' : `Tích đủ tất cả (${totalModalFrames} khung)`}
              </button>
            </div>

            <div className="max-h-[46vh] divide-y divide-ink-border overflow-y-auto">
              {modalItems.map((item, idx) => {
                const isOk = Boolean(checkedOkMap[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={isOk}
                    onClick={() =>
                      setCheckedOkMap((prev) => ({
                        ...prev,
                        [item.key]: !prev[item.key],
                      }))
                    }
                    className={`flex min-h-11 w-full items-center gap-3 px-5 py-2.5 text-left text-sm transition-colors ${
                      isOk ? 'bg-emerald-50/70 text-emerald-950' : 'bg-white text-ink-charcoal hover:bg-ink-paper'
                    }`}
                  >
                    {isOk ? (
                      <CheckSquare size={20} weight="fill" className="shrink-0 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Square size={20} className="shrink-0 text-ink-muted" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium text-ink-muted w-6 shrink-0 tabular-nums">
                      #{String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className={`min-w-0 flex-1 break-words text-sm ${isOk ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${
                        isOk ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {isOk ? 'Đủ' : 'Thiếu / Cần căng'}
                    </span>
                  </button>
                );
              })}
            </div>

            {missingCount > 0 && (
              <div className="border-t border-ink-border bg-amber-50/45 px-5 py-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label htmlFor="inspect-needed-date" className="mb-1 block text-xs font-medium text-slate-700">
                      Ngày cần khung
                    </label>
                    <input
                      id="inspect-needed-date"
                      type="date"
                      value={neededDate}
                      onChange={(e) => setNeededDate(e.target.value)}
                      className="h-9 w-full rounded-lg border border-ink-border bg-white px-2.5 tabular-nums text-xs"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex h-9 w-full items-center justify-between rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700">
                      <span className="inline-flex items-center gap-1.5">
                        <Siren size={14} weight="fill" aria-hidden="true" />
                        Khẩn - Máy chờ
                      </span>
                      <input
                        type="checkbox"
                        checked={urgent}
                        onChange={(e) => setUrgent(e.target.checked)}
                        className="h-4 w-4 accent-red-600"
                      />
                    </label>
                  </div>
                </div>
                <label className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-950">
                  <span>Khung cũ bị hỏng / rách (tự động xếp kho chờ hủy bên Phòng bản)</span>
                  <input
                    type="checkbox"
                    checked={frameDamaged}
                    onChange={(e) => setFrameDamaged(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-amber-700"
                  />
                </label>
                <input
                  type="text"
                  aria-label="Ghi chú gửi phòng bảng"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ghi chú gửi phòng bảng (vd: rách lụa, hỏng khung, thiếu màu trắng lót...)"
                  className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 border-t border-ink-border bg-ink-paper px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:px-5">
              <button
                type="button"
                onClick={() => setInspectingGroup(null)}
                className="min-h-11 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-ink-well sm:min-h-9"
              >
                Hủy
              </button>
              {allChecked ? (
                <button
                  type="button"
                  onClick={handleConfirmAllReady}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-ink-cobalt-hover sm:min-h-9"
                >
                  <CheckCircle size={16} weight="fill" aria-hidden="true" />
                  Xác nhận đủ tất cả ({totalModalFrames}/{totalModalFrames})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleReportMissingFrames}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-ink-cobalt-hover sm:min-h-9"
                >
                  <Wrench size={15} weight="bold" aria-hidden="true" />
                  Báo phòng bảng thiếu {missingCount} khung
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
