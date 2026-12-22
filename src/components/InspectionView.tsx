import { countStyles, getInspectionWeekRange, getOpenShootKeys, getWeekPlannedStyles, inInspectionScope, isGroupSizeWaitingShoot, isUnchecked, styleKey } from '../utils/demandScope';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle,
  Wrench,
  Warning,
  MagnifyingGlass,
  LockKeyOpen,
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
import { FrameWarehouseView } from './FrameWarehouseView';
import { EmptyFrameIllustration } from './ScreenMotif';
import { MachineFilterBar, matchesMachineSelection } from './MachineFilterBar';
import { RegisterFramePicker } from './RegisterFramePicker';
import { getRegisterFrame } from '../utils/registerFrame';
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

function getGroupStatus(
  group: StyleDemandGroup,
  openShootKeys: Set<string>
): {
  label: string;
  cls: string;
  kind: 'DONE' | 'WAITING_SHOOT' | 'UNCHECKED';
} {
  const activeDemands = group.demands.filter((d) => !d.orderCancelled);
  const pairs = activeDemands.flatMap((d) => d.groupSizes.map((g) => ({ d, g })));
  const needCheckCount = pairs.filter(
    ({ d, g }) => g.inspectionStatus === 'CHUA_KIEM' && !isGroupSizeWaitingShoot(d, g, openShootKeys)
  ).length;
  const waitingShootCount = pairs.filter(({ d, g }) => isGroupSizeWaitingShoot(d, g, openShootKeys)).length;
  if (needCheckCount > 0) {
    return {
      label: pairs.length > 1 ? `Cần kiểm (${needCheckCount}/${pairs.length})` : 'Cần kiểm kho',
      cls: 'bg-amber-100 text-amber-950 border border-amber-200',
      kind: 'UNCHECKED',
    };
  }
  if (waitingShootCount > 0) {
    return {
      label: pairs.length > 1 ? `Đang chờ chụp (${waitingShootCount}/${pairs.length})` : 'Đang chờ chụp',
      cls: 'bg-ink-cobalt-soft text-ink-cobalt',
      kind: 'WAITING_SHOOT',
    };
  }
  return { label: 'Đủ khung', cls: 'bg-emerald-100 text-emerald-900', kind: 'DONE' };
}

export const InspectionView: React.FC<{ initialTab?: 'FRAMES' | 'RAP' | 'STORE' }> = ({ initialTab = 'FRAMES' }) => {
  const {
    currentRole,
    demands,
    requests,
    registerFrames,
    kehoachAssignments,
    realtimeSync,
    markGroupSizeReady,
    submitInspectionNeedPrep,
  } = useKhungBan();

  const [inspectionTab, setInspectionTab] = useState<'FRAMES' | 'RAP' | 'STORE'>(initialTab);
  const canSeeStore = getPermissions(currentRole).allowedTabs.includes('warehouse');
  const [search, setSearch] = useState('');
  const [frameListRef, setFrameListRef] = useState<string | null>(null);
  const closeFrameList = useCallback(() => setFrameListRef(null), []);
  const [filterMode, setFilterMode] = useState<'THIS_WEEK' | 'UNCHECKED' | 'WAITING_SHOOT' | 'DONE'>('THIS_WEEK');
  const [showDoneSection, setShowDoneSection] = useState(false);
  const [showDoneRapSection, setShowDoneRapSection] = useState(false);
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
        markGroupSizeReady(demand.id, gs.id);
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
          if (gs.inspectionStatus !== 'DU_KHUNG' || gs.awaitingFinalConfirm) {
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
  const { weekStart, weekEnd } = getInspectionWeekRange();
  const weekPlannedStyles = useMemo(
    () => getWeekPlannedStyles(kehoachAssignments, weekStart, weekEnd),
    [kehoachAssignments, weekStart, weekEnd]
  );

  const isInThisWeek = (d: DemandOrder) => inInspectionScope(d, weekStart, weekEnd, weekPlannedStyles);

  const weeklyDemands = demands.filter(isInThisWeek);

  const syncedDemands = useMemo(
    () => (kehoachAssignments.length ? demands.map((d) => syncDemandMachineWithKehoach(d, kehoachAssignments)) : demands),
    [demands, kehoachAssignments]
  );
  const scopedAll = syncedDemands.filter((d) => inInspectionScope(d, weekStart, weekEnd, weekPlannedStyles));

  const searchedAssignments = useMemo(() => findKehoachAssignmentsForStyle(kehoachAssignments, search), [kehoachAssignments, search]);
  const scopedDemands = searchedAssignments.length ? syncedDemands.flatMap((demand) => {
    const projected = projectKehoachDemandForSearch(demand, searchedAssignments, search);
    return projected ? [projected] : [];
  }) : syncedDemands;

  const openShootKeys = useMemo(() => getOpenShootKeys(requests), [requests]);
  const isDemandWaitingShoot = useCallback(
    (d: DemandOrder) => d.groupSizes.some((g) => isGroupSizeWaitingShoot(d, g, openShootKeys)),
    [openShootKeys]
  );
  const isDemandDone = useCallback(
    (d: DemandOrder) =>
      d.groupSizes.length > 0 &&
      d.groupSizes.every((g) => g.inspectionStatus === 'DU_KHUNG' && !isGroupSizeWaitingShoot(d, g, openShootKeys)),
    [openShootKeys]
  );

  const hasActiveFilters = Boolean(search.trim() || selectedTech !== 'ALL' || selectedMachine !== 'ALL' || selectedWeekDay || filterMode !== 'THIS_WEEK');
  const clearAllFilters = () => {
    setSearch('');
    setFilterMode('THIS_WEEK');
    setSelectedTech('ALL');
    setSelectedMachine('ALL');
    setSelectedWeekDay(null);
  };

  // Chỉ thu thập trong tuần hiện tại (T2→CN) và khớp mã đang có lịch sản xuất tuần này.
  const baseFilteredDemands = scopedDemands
    .filter((d) => {
      if (!inInspectionScope(d, weekStart, weekEnd, weekPlannedStyles)) return false;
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
      if (filterMode === 'UNCHECKED') return isUnchecked(d, openShootKeys);
      if (filterMode === 'WAITING_SHOOT') return isDemandWaitingShoot(d);
      if (filterMode === 'DONE') return isDemandDone(d);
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

  const rapStyles = useMemo(() => {
    const byStyle = new Map<string, { styleCode: string; customers: Set<string>; machines: Set<string>; earliestDate: string }>();
    for (const d of scopedAll) {
      if (d.orderCancelled) continue;
      const key = styleKey(d.styleCode);
      const cur = byStyle.get(key) ?? {
        styleCode: d.styleCode,
        customers: new Set<string>(),
        machines: new Set<string>(),
        earliestDate: d.productionDate || d.neededDate || '',
      };
      if (d.customer) cur.customers.add(d.customer);
      if (d.machine) cur.machines.add(d.machine);
      const dt = d.productionDate || d.neededDate || '';
      if (dt && (!cur.earliestDate || dt < cur.earliestDate)) cur.earliestDate = dt;
      byStyle.set(key, cur);
    }
    return Array.from(byStyle.values())
      .map((item) => {
        const rec = getRegisterFrame(registerFrames, item.styleCode);
        const needRap = !rec || rec.status === 'CHUA_CO';
        return {
          styleCode: item.styleCode,
          customers: Array.from(item.customers),
          machines: Array.from(item.machines),
          earliestDate: item.earliestDate,
          rec,
          needRap,
        };
      })
      .sort((a, b) => (a.earliestDate || '9999').localeCompare(b.earliestDate || '9999') || a.styleCode.localeCompare(b.styleCode));
  }, [scopedAll, registerFrames]);

  const rapNeedTotal = rapStyles.filter((s) => s.needRap).length;
  const frameNeedTotal = countStyles(scopedAll.filter((d) => isUnchecked(d, openShootKeys)));
  const rapBaseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rapStyles.filter((s) => {
      if (selectedWeekDay && s.earliestDate !== selectedWeekDay) return false;
      if (!q) return true;
      return (
        s.styleCode.toLowerCase().includes(q) ||
        s.customers.some((c) => c.toLowerCase().includes(q)) ||
        s.machines.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [rapStyles, search, selectedWeekDay]);

  const rapTechCountMap = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    for (const s of rapBaseFiltered) {
      const techs = new Set(s.machines.flatMap((m) => getMachineTechnologies(m)));
      for (const tech of techs) {
        const set = sets.get(tech) ?? new Set<string>();
        set.add(styleKey(s.styleCode));
        sets.set(tech, set);
      }
    }
    return new Map(Array.from(sets, ([tech, set]) => [tech, set.size] as [string, number]));
  }, [rapBaseFiltered]);

  const filteredRapStyles = useMemo(() => {
    if (selectedTech === 'ALL' && selectedMachine === 'ALL') return rapBaseFiltered;
    return rapBaseFiltered.filter((s) =>
      s.machines.some((m) => matchesMachineSelection(m, selectedTech, selectedMachine))
    );
  }, [rapBaseFiltered, selectedTech, selectedMachine]);

  return (
    <div className="w-full min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <PageHeader icon="inspection" title="Kiểm kho khung" meta={`Lịch sản xuất tuần ${formatVnDateFull(weekStart)} – ${formatVnDateFull(weekEnd)}`}>
        <div role="tablist" aria-label="Phân mục kiểm kho" className="grid grid-cols-2 gap-1 rounded-[10px] bg-ink-well p-1 sm:inline-flex">
          <button
            type="button"
            role="tab"
            aria-selected={inspectionTab === 'FRAMES'}
            onClick={() => setInspectionTab('FRAMES')}
            className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-[6px] px-3 py-1 text-xs font-medium transition-colors ${
              inspectionTab === 'FRAMES' ? 'bg-white text-ink-cobalt shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
            }`}
          >
            Kiểm khung
            {frameNeedTotal > 0 && (
              <span className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${inspectionTab === 'FRAMES' ? 'bg-amber-100 text-amber-950' : 'bg-white/70 text-ink-charcoal'}`}>
                {frameNeedTotal}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inspectionTab === 'RAP'}
            onClick={() => setInspectionTab('RAP')}
            className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-[6px] px-3 py-1 text-xs font-medium transition-colors ${
              inspectionTab === 'RAP' ? 'bg-white text-ink-cobalt shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
            }`}
          >
            Kiểm rập
            {rapNeedTotal > 0 && (
              <span className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${inspectionTab === 'RAP' ? 'bg-amber-100 text-amber-950' : 'bg-white/70 text-ink-charcoal'}`}>
                {rapNeedTotal}
              </span>
            )}
          </button>
          {canSeeStore && (
            <button
              type="button"
              role="tab"
              aria-selected={inspectionTab === 'STORE'}
              onClick={() => setInspectionTab('STORE')}
              className={`col-span-2 inline-flex min-h-9 items-center justify-center gap-1.5 rounded-[6px] px-3 py-1 text-xs font-medium transition-colors sm:col-span-1 ${
                inspectionTab === 'STORE' ? 'bg-white text-ink-cobalt shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
              }`}
            >
              Kho khung
            </button>
          )}
        </div>
      </PageHeader>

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

      {inspectionTab === 'STORE' ? <FrameWarehouseView /> : (<>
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
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã hàng, khách hàng, máy..."
              className="w-full rounded-lg border border-ink-border bg-ink-paper/50 py-2 pl-9 pr-8 text-base sm:text-sm"
            />
            {search && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => setSearch('')}
                className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          {inspectionTab === 'FRAMES' ? (
          <div className="chip-row items-center">
            {[
              { id: 'THIS_WEEK', label: `Cả tuần (${countStyles(weeklyDemands)})` },
              { id: 'UNCHECKED', label: `Cần kiểm kho (${frameNeedTotal})` },
              { id: 'WAITING_SHOOT', label: `Đang chờ chụp (${countStyles(scopedAll.filter(isDemandWaitingShoot))})` },
              { id: 'DONE', label: `Đủ khung (${countStyles(scopedAll.filter(isDemandDone))})` },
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
                    ? f.id === 'UNCHECKED'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : f.id === 'DONE'
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-ink-cobalt bg-ink-cobalt text-white'
                    : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                }`}
              >
                {f.label}
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex min-h-10 sm:min-h-9 items-center gap-1 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well"
              >
                <X size={13} aria-hidden="true" /> Xóa lọc
              </button>
            )}
          </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="rounded-md bg-amber-100 px-2.5 py-1 font-medium text-amber-950 tabular-nums">
                Chưa có rập: {filteredRapStyles.filter((s) => s.needRap).length} mã
              </span>
              <span className="rounded-md bg-emerald-100 px-2.5 py-1 font-medium text-emerald-900 tabular-nums">
                Đã đủ rập: {filteredRapStyles.filter((s) => !s.needRap).length} mã
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well"
                >
                  <X size={13} aria-hidden="true" /> Xóa lọc
                </button>
              )}
            </div>
          )}
        </div>

        {(inspectionTab === 'RAP' || filterMode === 'THIS_WEEK') && (
          <div
            className={`chip-row border-t border-ink-border pt-3 sm:grid sm:grid-cols-3 sm:gap-2 ${
              weekDays.length === 7 ? 'lg:grid-cols-7' : 'lg:grid-cols-6'
            }`}
          >
            {weekDays.map((wd) => {
              const isRap = inspectionTab === 'RAP';
              const dayOrders = isRap
                ? rapStyles.filter((s) => s.earliestDate === wd.date)
                : weeklyDemands.filter((d) => (d.productionDate || d.neededDate) === wd.date);
              const dayTotal = isRap ? dayOrders.length : countStyles(dayOrders as DemandOrder[]);
              const dayPending = isRap
                ? (dayOrders as typeof rapStyles).filter((s) => s.needRap).length
                : countStyles((dayOrders as DemandOrder[]).filter((d) => isUnchecked(d, openShootKeys)));
              const active = selectedWeekDay === wd.date;
              return (
                <button
                  key={wd.date}
                  type="button"
                  onClick={() => setSelectedWeekDay((prev) => (prev === wd.date ? null : wd.date))}
                  className={`min-h-11 rounded-lg border px-3 py-2 text-left transition-colors sm:px-2.5 ${
                    active
                      ? 'border-ink-cobalt bg-ink-cobalt text-white shadow-xs'
                      : dayPending > 0
                        ? 'border-amber-300 bg-amber-50/60 text-ink-charcoal hover:bg-amber-50'
                        : 'border-ink-border bg-ink-paper/50 text-ink-charcoal hover:bg-ink-well'
                  }`}
                >
                  <div className="truncate text-xs font-medium">{wd.shortLabel}</div>
                  <div className={`mt-0.5 text-xs tabular-nums ${active ? 'text-white/80' : 'text-ink-muted'}`}>
                    {dayTotal} mã
                    {dayPending > 0 && (
                      <span className={`ml-1 font-semibold ${active ? 'text-amber-200' : 'text-amber-800'}`}>
                        · {dayPending} {isRap ? 'chưa rập' : 'cần kiểm'}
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
          countsByTech={inspectionTab === 'RAP' ? rapTechCountMap : techCountMap}
          totalCount={inspectionTab === 'RAP' ? rapBaseFiltered.length : countStyles(baseFilteredDemands)}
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

      {/* Dedicated Register Frame (Rập) Inspection Tab */}
      {inspectionTab === 'RAP' ? (
        <div className="space-y-4">
          {(() => {
            const needRapList = filteredRapStyles.filter((s) => s.needRap);
            const doneRapList = filteredRapStyles.filter((s) => !s.needRap);
            const renderRapRow = (item: (typeof filteredRapStyles)[number]) => {
              const shortDate = item.earliestDate ? `${item.earliestDate.slice(8, 10)}/${item.earliestDate.slice(5, 7)}` : '';
              return (
                <div
                  key={item.styleCode}
                  className={`flex flex-col gap-2 border-l-2 px-3.5 py-2.5 lg:flex-row lg:items-center lg:justify-between ${
                    item.needRap
                      ? 'border-l-amber-500 bg-amber-50/25 hover:bg-amber-50/45'
                      : 'border-l-emerald-600 bg-emerald-50/15 hover:bg-emerald-50/35'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Xem chi tiết khung mã ${item.styleCode}`}
                        aria-haspopup="dialog"
                        onClick={() => setFrameListRef(item.styleCode)}
                        className="tap-target text-left tabular-nums text-sm font-semibold text-ink-cobalt underline decoration-ink-cobalt/35 underline-offset-2 hover:decoration-ink-cobalt"
                      >
                        {item.styleCode}
                      </button>
                      {shortDate && (
                        <span className="text-xs font-medium tabular-nums text-ink-charcoal">
                          · In {shortDate}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-ink-muted">
                      {item.customers.join(' / ')} · {item.machines.join(', ')}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <RegisterFramePicker refCode={item.styleCode} readOnly={!canInspect} title="Rập" />
                  </div>
                </div>
              );
            };

            if (filteredRapStyles.length === 0) {
              return (
                <div className="rounded-xl border border-ink-border bg-white p-8 text-center text-sm text-ink-muted">
                  Không có mã hàng nào trong lịch tuần này khớp bộ lọc.
                </div>
              );
            }

            const needRapByTech = Array.from(
              needRapList.reduce((map, item) => {
                const techs = selectedTech === 'ALL'
                  ? Array.from(new Set(item.machines.flatMap((m) => getMachineTechnologies(m))))
                  : [selectedTech];
                for (const tech of techs.length ? techs : ['Khác']) {
                  const arr = map.get(tech) ?? [];
                  if (!arr.some((x) => x.styleCode === item.styleCode)) arr.push(item);
                  map.set(tech, arr);
                }
                return map;
              }, new Map<string, typeof needRapList>())
            );

            return (
              <>
                {needRapList.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm font-medium text-emerald-900">
                    Tất cả {doneRapList.length} mã theo bộ lọc hiện tại đã có khung rập.
                  </div>
                ) : (
                  needRapByTech.map(([techName, items]) => (
                    <section key={techName} className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper/75 px-3.5 py-2">
                        <div className="flex items-center gap-2">
                          <h2 className="text-sm font-semibold text-ink-charcoal">{techName}</h2>
                          <span className="rounded-md border border-ink-border bg-white px-2 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                            {items.length} mã
                          </span>
                        </div>
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium tabular-nums text-amber-950">
                          {items.length} chưa có rập
                        </span>
                      </div>
                      <div className="divide-y divide-ink-border">
                        {items.map(renderRapRow)}
                      </div>
                    </section>
                  ))
                )}

                {doneRapList.length > 0 && (
                  <section className="overflow-hidden rounded-xl border border-emerald-200 bg-white shadow-2xs">
                    <button
                      type="button"
                      aria-expanded={showDoneRapSection}
                      onClick={() => setShowDoneRapSection((v) => !v)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 bg-emerald-50/55 px-4 py-2.5 text-left transition-colors hover:bg-emerald-50"
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-950">
                        <CheckCircle size={16} weight="fill" className="text-emerald-700" aria-hidden="true" />
                        Đã đủ khung rập
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium tabular-nums text-emerald-900">
                          {doneRapList.length} mã
                        </span>
                      </span>
                      <span className="text-xs font-medium text-emerald-800">
                        {showDoneRapSection ? 'Thu gọn' : 'Mở xem'}
                      </span>
                    </button>
                    {showDoneRapSection && (
                      <div className="divide-y divide-ink-border border-t border-emerald-200">
                        {doneRapList.map(renderRapRow)}
                      </div>
                    )}
                  </section>
                )}
              </>
            );
          })()}
        </div>
      ) : (
      /* Compact List Grouped by Printing Machine Technology */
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
              onClick={clearAllFilters}
              className="rounded-lg border border-ink-border bg-ink-paper px-3.5 py-1.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well"
            >
              Xem cả tuần
            </button>
          </div>
        )}

        {(() => {
          const renderStyleRow = (group: StyleDemandGroup, techName: string, showTechPill = false) => {
            const totalFrames = buildGroupFrameItems(group).length;
            const activeGs = group.demands.filter((d) => !d.orderCancelled).flatMap((d) => d.groupSizes);
            const groupSizeSummary = formatKehoachSizeSummary(
              activeGs.flatMap((g) => g.nhomSize ?? []),
              activeGs.flatMap((g) => g.sizes ?? [])
            );
            const status = getGroupStatus(group, openShootKeys);
            const inspected = activeGs.filter((g) => g.inspectedBy || g.inspectedAt);
            const verifiedBy = inspected.length ? Array.from(new Set(inspected.map((g) => g.inspectedBy).filter(Boolean))).join(', ') : '';
            const verifiedAt = inspected.length ? inspected.map((g) => g.inspectedAt).filter(Boolean).sort().reverse()[0] : '';
            const shortDate = group.earliestDate ? `${group.earliestDate.slice(8, 10)}/${group.earliestDate.slice(5, 7)}` : '';
            return (
              <div
                key={`${techName}::${group.key}`}
                className={`flex flex-col gap-2 border-l-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                  group.allCancelled
                    ? 'border-l-transparent opacity-60'
                    : status.kind === 'UNCHECKED'
                      ? 'border-l-amber-500 bg-amber-50/25 hover:bg-amber-50/45'
                      : status.kind === 'DONE'
                        ? 'border-l-emerald-600 bg-emerald-50/15 hover:bg-emerald-50/35'
                        : 'border-l-ink-cobalt hover:bg-ink-paper/50'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Xem chi tiết khung mã ${group.styleCode}`}
                      aria-haspopup="dialog"
                      onClick={() => setFrameListRef(group.styleCode)}
                      className="tap-target text-left tabular-nums text-sm font-semibold text-ink-cobalt underline decoration-ink-cobalt/35 underline-offset-2 hover:decoration-ink-cobalt"
                    >
                      {group.styleCode}
                    </button>
                    {showTechPill && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                        {techName}
                      </span>
                    )}
                    <span className="rounded-md bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt tabular-nums">
                      {totalFrames} khung
                    </span>
                    {groupSizeSummary && (
                      <span className="rounded-md border border-ink-border bg-white px-1.5 py-0.5 tabular-nums text-xs text-ink-charcoal">
                        {groupSizeSummary}
                      </span>
                    )}
                    <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${status.cls}`}>
                      {status.label}
                    </span>
                    {shortDate && (
                      <span className="text-xs font-medium tabular-nums text-ink-charcoal">
                        · In {shortDate}
                      </span>
                    )}
                    {!group.allArtworkLocked && !group.allCancelled && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950">
                        <LockKeyOpen size={11} aria-hidden="true" /> Chưa chốt rập
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                    <span className="truncate font-medium text-slate-700">
                      {group.customers.join(' / ')} · {group.machines.join(', ')}
                    </span>
                    {status.kind === 'DONE' && (verifiedBy || verifiedAt) && (
                      <span className="text-emerald-800">
                        · {verifiedBy || 'Đủ khung'}{verifiedAt ? ` (${verifiedAt})` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {!group.allCancelled && canInspect && (
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => openInspectModal(group, techName)}
                      className={`inline-flex min-h-10 sm:min-h-8 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        status.kind === 'UNCHECKED'
                          ? 'bg-ink-cobalt text-white hover:bg-ink-cobalt-hover'
                          : status.kind === 'DONE'
                            ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                            : 'border border-ink-border bg-white text-ink-cobalt hover:bg-ink-paper'
                      }`}
                    >
                      {status.kind === 'UNCHECKED' ? (
                        <>
                          <ListChecks size={14} weight="bold" aria-hidden="true" />
                          Kiểm khung
                        </>
                      ) : status.kind === 'DONE' ? (
                        <>
                          <CheckCircle size={14} weight="fill" aria-hidden="true" />
                          Kiểm lại
                        </>
                      ) : (
                        <>Xem</>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          };

          const separateDone = filterMode !== 'DONE';
          const doneEntries: Array<{ techName: string; group: StyleDemandGroup }> = [];
          const activeSections = groupedByTech
            .map(([techName, techDemands]) => {
              const allGroups = groupDemandsByStyle(techDemands, techName);
              const active: StyleDemandGroup[] = [];
              for (const g of allGroups) {
                const st = getGroupStatus(g, openShootKeys);
                if (separateDone && st.kind === 'DONE') {
                  doneEntries.push({ techName, group: g });
                } else {
                  active.push(g);
                }
              }
              // Ưu tiên "Cần kiểm kho" lên trên, rồi theo ngày lên máy trong tuần.
              active.sort((a, b) => {
                const sa = getGroupStatus(a, openShootKeys).kind === 'UNCHECKED' ? 0 : 1;
                const sb = getGroupStatus(b, openShootKeys).kind === 'UNCHECKED' ? 0 : 1;
                return sa - sb || (a.earliestDate || '9999').localeCompare(b.earliestDate || '9999') || a.styleCode.localeCompare(b.styleCode);
              });
              return { techName, groups: active };
            })
            .filter((sec) => sec.groups.length > 0);

          return (
            <>
              {activeSections.length === 0 && doneEntries.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm font-medium text-emerald-900">
                  Tất cả {doneEntries.length} mã theo bộ lọc hiện tại đã đủ khung.
                </div>
              )}

              {activeSections.map(({ techName, groups }) => {
                const techUnchecked = groups.filter((g) => getGroupStatus(g, openShootKeys).kind === 'UNCHECKED').length;
                return (
                  <section
                    key={techName}
                    className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper/75 px-3.5 py-2">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-ink-charcoal">{techName}</h2>
                        <span className="rounded-md border border-ink-border bg-white px-2 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                          {groups.length} mã
                        </span>
                      </div>
                      {techUnchecked > 0 && (
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950">
                          {techUnchecked} cần kiểm
                        </span>
                      )}
                    </div>
                    <div className="divide-y divide-ink-border">
                      {groups.map((group) => renderStyleRow(group, techName))}
                    </div>
                  </section>
                );
              })}

              {doneEntries.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-emerald-200 bg-white shadow-2xs">
                  <button
                    type="button"
                    aria-expanded={showDoneSection}
                    onClick={() => setShowDoneSection((v) => !v)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 bg-emerald-50/55 px-4 py-2.5 text-left transition-colors hover:bg-emerald-50"
                  >
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-950">
                      <CheckCircle size={16} weight="fill" className="text-emerald-700" aria-hidden="true" />
                      Đã kiểm đủ khung
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium tabular-nums text-emerald-900">
                        {doneEntries.length} mã
                      </span>
                    </span>
                    <span className="text-xs font-medium text-emerald-800">
                      {showDoneSection ? 'Thu gọn' : 'Mở xem'}
                    </span>
                  </button>
                  {showDoneSection && (
                    <div className="divide-y divide-ink-border border-t border-emerald-200">
                      {doneEntries.map(({ techName, group }) => renderStyleRow(group, techName, true))}
                    </div>
                  )}
                </section>
              )}
            </>
          );
        })()}
      </div>
      )}
      </>)}

      {/* Checklist Popup Modal (Same clean UX as Screen Room confirmation popup) */}
      {inspectingGroup && createPortal(
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectingGroup(null);
          }}
        >
          <div
            ref={modalRef}
            className="ink-modal-in flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-ink-border bg-white shadow-2xl"
          >
            <div className="flex max-h-[38dvh] items-start justify-between gap-2 overflow-y-auto border-b border-ink-border bg-white px-4 py-3.5 sm:px-5 sm:py-4">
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
                className="tap-target font-semibold text-ink-cobalt hover:underline"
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
        </div>,
        document.body
      )}
    </div>
  );
};
