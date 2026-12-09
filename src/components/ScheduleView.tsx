import React, { useEffect, useRef, useState } from 'react';
import {
  FileXls,
  Lightning,
  CheckCircle,
  CalendarBlank,
  Warning,
  MagnifyingGlass,
  ArrowUUpLeft,
  LockKeyOpen,
  ListChecks,
  X,
  CheckSquare,
  Square,
  PauseCircle,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { PrepRequest, ShiftType, WorkOrderType } from '../types/khungban';
import { exportScheduleToExcel } from '../utils/excelUtils';
import { FeatureIcon } from './FeatureIcon';
import { EmptyFrameIllustration } from './ScreenMotif';
import { TodayShootSuggestions } from './TodayShootSuggestions';
import { getPermissions } from '../auth/permissions';
import { useFocusTrap } from '../motion/motionTokens';
import { getPrepPriority } from '../utils/prepSchedule';

interface ItemizedFrame {
  globalIndex: number;
  label: string;
}

interface FrameGroup {
  key: string;
  label: string;
  items: ItemizedFrame[];
}

function getFramesByGroupSize(req: PrepRequest): FrameGroup[] {
  if (req.selectedLayers.length === req.framesCount) {
    const groupsMap = new Map<string, ItemizedFrame[]>();
    let hasGsPrefix = false;
    req.selectedLayers.forEach((raw, idx) => {
      const match = raw.match(/^(GS\d+)\s*[·-]\s*(.+)$/i);
      if (match) {
        hasGsPrefix = true;
        const gKey = match[1].toUpperCase();
        const cleanLabel = match[2].trim();
        const arr = groupsMap.get(gKey) ?? [];
        arr.push({ globalIndex: idx, label: cleanLabel });
        groupsMap.set(gKey, arr);
      } else {
        const gKey = req.groupSize;
        const arr = groupsMap.get(gKey) ?? [];
        arr.push({ globalIndex: idx, label: raw });
        groupsMap.set(gKey, arr);
      }
    });
    if (hasGsPrefix && groupsMap.size > 1) {
      return Array.from(groupsMap.entries()).map(([key, items]) => ({
        key,
        label: key,
        items,
      }));
    }
    return [
      {
        key: req.groupSize,
        label: req.groupSize,
        items: req.selectedLayers.map((label, idx) => ({ globalIndex: idx, label })),
      },
    ];
  }

  const rangeMatch = req.groupSize.match(/GS(\d+)\s*-\s*GS(\d+)/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (end > start && end - start <= 10) {
      const gsKeys = Array.from({ length: end - start + 1 }, (_, i) => `GS${start + i}`);
      const baseCount = Math.floor(req.framesCount / gsKeys.length);
      const remainder = req.framesCount % gsKeys.length;
      const baseDesc = req.selectedLayers.join(' · ') || req.artworkCode;
      let cursor = 0;
      return gsKeys.map((gKey, gIdx) => {
        const count = baseCount + (gIdx < remainder ? 1 : 0);
        const items: ItemizedFrame[] = [];
        for (let i = 0; i < count; i++) {
          const num = String(i + 1).padStart(2, '0');
          items.push({
            globalIndex: cursor++,
            label: `Khung #${num} (${baseDesc})`,
          });
        }
        return { key: gKey, label: gKey, items };
      });
    }
  }

  const baseDesc = req.selectedLayers.join(' · ') || req.artworkCode;
  return [
    {
      key: req.groupSize,
      label: req.groupSize,
      items: Array.from({ length: req.framesCount }, (_, i) => ({
        globalIndex: i,
        label: `Khung #${String(i + 1).padStart(2, '0')} (${baseDesc})`,
      })),
    },
  ];
}

interface StyleRequestGroup {
  key: string;
  styleCode: string;
  shift?: ShiftType;
  customer: string;
  poNumber: string;
  machines: string[];
  requests: PrepRequest[];
  totalFrames: number;
  doneFrames: number;
  urgent: boolean;
  type: WorkOrderType;
  earliestNeededDate: string;
  earliestNeededTime?: string;
  earliestProdDate: string;
  allArtworkLocked: boolean;
  anyCancelled: boolean;
}

function groupRequestsByStyle(items: PrepRequest[], includeShift = false): StyleRequestGroup[] {
  const map = new Map<string, StyleRequestGroup>();
  for (const r of items) {
    const shift: ShiftType = r.plannedShift === 'CA_2' ? 'CA_2' : 'CA_1';
    const key = includeShift ? `${shift}::${r.styleCode}` : r.styleCode;
    const doneCount = r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        styleCode: r.styleCode,
        shift: includeShift ? shift : undefined,
        customer: r.customer,
        poNumber: r.poNumber,
        machines: r.machine ? [r.machine] : [],
        requests: [r],
        totalFrames: r.framesCount,
        doneFrames: doneCount,
        urgent: r.urgent,
        type: r.type,
        earliestNeededDate: r.neededDate,
        earliestNeededTime: r.neededTime,
        earliestProdDate: r.productionDate,
        allArtworkLocked: r.artworkLocked,
        anyCancelled: Boolean(r.orderCancelled),
      });
    } else {
      existing.requests.push(r);
      existing.totalFrames += r.framesCount;
      existing.doneFrames += doneCount;
      if (r.urgent) existing.urgent = true;
      if (r.type === 'AD_HOC' || (r.type === 'SAN_XUAT' && existing.type === 'MAU')) {
        existing.type = r.type;
      }
      if (r.neededDate && (!existing.earliestNeededDate || r.neededDate < existing.earliestNeededDate)) {
        existing.earliestNeededDate = r.neededDate;
        existing.earliestNeededTime = r.neededTime;
      }
      if (r.productionDate && (!existing.earliestProdDate || r.productionDate < existing.earliestProdDate)) {
        existing.earliestProdDate = r.productionDate;
      }
      if (!r.artworkLocked) existing.allArtworkLocked = false;
      if (r.orderCancelled) existing.anyCancelled = true;
      if (r.machine && !existing.machines.includes(r.machine)) {
        existing.machines.push(r.machine);
      }
    }
  }
  return Array.from(map.values());
}

function getItemizedFrames(req: PrepRequest): string[] {
  const groups = getFramesByGroupSize(req);
  if (groups.length === 1) {
    return groups[0].items.map((item) => item.label);
  }
  return groups.flatMap((g) => g.items.map((item) => `${g.label} · ${item.label}`));
}

export const ScheduleView: React.FC = () => {
  const {
    currentRole,
    requests,
    days,
    dayLoadSummaries,
    scheduleRequest,
    unscheduleRequest,
    savePartialProgress,
    markRequestDone,
  } = useKhungBan();

  const [viewMode, setViewMode] = useState<'WAITING' | 'BY_DAY'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'day' ? 'BY_DAY' : 'WAITING';
  });
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const paramDay = new URLSearchParams(window.location.search).get('day');
    if (paramDay && days.some((d) => d.date === paramDay)) return paramDay;
    return days[0]?.date ?? TODAY;
  });
  const [typeFilter, setTypeFilter] = useState<'ALL' | WorkOrderType>(() => {
    const t = new URLSearchParams(window.location.search).get('type');
    return t === 'SAN_XUAT' || t === 'MAU' || t === 'AD_HOC' ? t : 'ALL';
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (viewMode === 'BY_DAY') {
      params.set('tab', 'day');
      params.set('day', selectedDay);
    } else {
      params.delete('tab');
      params.delete('day');
    }
    if (typeFilter !== 'ALL') {
      params.set('type', typeFilter);
    } else {
      params.delete('type');
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [viewMode, selectedDay, typeFilter]);
  const [search, setSearch] = useState('');
  const [draftDateByReq, setDraftDateByReq] = useState<Record<string, string>>({});
  const [draftShiftByReq, setDraftShiftByReq] = useState<Record<string, ShiftType>>({});
  const [alertMsg, setAlertMsg] = useState<{ type: 'error' | 'warning' | 'success'; text: string } | null>(null);
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});
  const [confirmingGroup, setConfirmingGroup] = useState<StyleRequestGroup | null>(null);
  const [activeConfirmFilter, setActiveConfirmFilter] = useState<string>('ALL');
  const [checkedFrames, setCheckedFrames] = useState<Record<string, boolean>>({});
  const [partialNote, setPartialNote] = useState('');
  const confirmModalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(Boolean(confirmingGroup), confirmModalRef, () => setConfirmingGroup(null));

  const toggleExpandFrames = (reqId: string) => {
    setExpandedReqIds((prev) => ({ ...prev, [reqId]: !prev[reqId] }));
  };

  interface ModalFrameItem {
    key: string;
    reqId: string;
    reqStatus: PrepRequest['status'];
    groupKey: string;
    groupLabel: string;
    globalIndex: number;
    label: string;
  }

  const buildGroupModalItems = (group: StyleRequestGroup): ModalFrameItem[] => {
    const items: ModalFrameItem[] = [];
    for (const req of group.requests) {
      const subGroups = getFramesByGroupSize(req);
      for (const sg of subGroups) {
        const gKey = `${req.id}::${sg.key}`;
        for (const frame of sg.items) {
          items.push({
            key: `${req.id}::${frame.globalIndex}`,
            reqId: req.id,
            reqStatus: req.status,
            groupKey: gKey,
            groupLabel: sg.label,
            globalIndex: frame.globalIndex,
            label: sg.items.length === 1 ? `${sg.label} · ${frame.label}` : frame.label,
          });
        }
      }
    }
    return items;
  };

  const openConfirmGroupModal = (group: StyleRequestGroup, initialReqId?: string) => {
    const items = buildGroupModalItems(group);
    setConfirmingGroup(group);
    setActiveConfirmFilter(initialReqId ? `${initialReqId}::${group.requests.find((r) => r.id === initialReqId)?.groupSize ?? ''}` : 'ALL');
    const initialChecked: Record<string, boolean> = {};
    for (const req of group.requests) {
      const reqItems = items.filter((it) => it.reqId === req.id);
      if (req.status === 'DA_XONG') {
        reqItems.forEach((it) => {
          initialChecked[it.key] = true;
        });
      } else {
        const doneSet = new Set(req.completedFrameIndices ?? []);
        reqItems.forEach((it) => {
          if (doneSet.has(it.globalIndex)) initialChecked[it.key] = true;
        });
      }
    }
    setCheckedFrames(initialChecked);
    const firstNote = group.requests.find((r) => r.partialNote)?.partialNote ?? '';
    setPartialNote(firstNote);
  };

  const modalAllItems = confirmingGroup ? buildGroupModalItems(confirmingGroup) : [];
  const modalSubGroups = (() => {
    const map = new Map<string, { key: string; label: string; items: ModalFrameItem[] }>();
    for (const it of modalAllItems) {
      const ex = map.get(it.groupKey);
      if (!ex) map.set(it.groupKey, { key: it.groupKey, label: it.groupLabel, items: [it] });
      else ex.items.push(it);
    }
    return Array.from(map.values());
  })();
  const visibleModalItems =
    activeConfirmFilter === 'ALL'
      ? modalAllItems
      : modalAllItems.filter((it) => it.groupKey === activeConfirmFilter);
  const totalConfirmFrames = modalAllItems.length;
  const checkedCount = modalAllItems.filter((it) => Boolean(checkedFrames[it.key])).length;
  const allFramesChecked = totalConfirmFrames > 0 && checkedCount === totalConfirmFrames;
  const visibleCheckedCount = visibleModalItems.filter((it) => Boolean(checkedFrames[it.key])).length;
  const visibleAllChecked = visibleModalItems.length > 0 && visibleCheckedCount === visibleModalItems.length;

  const toggleVisibleModalFrames = () => {
    setCheckedFrames((prev) => {
      const next = { ...prev };
      visibleModalItems.forEach((item) => {
        if (item.reqStatus === 'DA_XONG') return;
        next[item.key] = !visibleAllChecked;
      });
      return next;
    });
  };

  const handleSavePartial = () => {
    if (!confirmingGroup || checkedCount === 0 || allFramesChecked) return;
    let completedReqs = 0;
    for (const req of confirmingGroup.requests) {
      if (req.status === 'DA_XONG') continue;
      const reqItems = modalAllItems.filter((it) => it.reqId === req.id);
      const checkedIdx = reqItems
        .filter((it) => Boolean(checkedFrames[it.key]))
        .map((it) => it.globalIndex);
      if (checkedIdx.length === reqItems.length && reqItems.length > 0) {
        markRequestDone(req.id);
        completedReqs += 1;
      } else if (checkedIdx.length > 0) {
        savePartialProgress(req.id, checkedIdx, partialNote);
      }
    }
    const remaining = Math.max(0, totalConfirmFrames - checkedCount);
    setAlertMsg({
      type: 'warning',
      text: `Xác nhận tạm mã ${confirmingGroup.styleCode}: đã duyệt ${checkedCount}/${totalConfirmFrames} khung${completedReqs > 0 ? ` (${completedReqs} bộ rập xong)` : ''}, còn thiếu ${remaining} khung.${partialNote.trim() ? ` Lý do: ${partialNote.trim()}.` : ''}`,
    });
    setConfirmingGroup(null);
  };

  const handleConfirmComplete = () => {
    if (!confirmingGroup || !allFramesChecked) return;
    for (const req of confirmingGroup.requests) {
      if (req.status !== 'DA_XONG') {
        markRequestDone(req.id);
      }
    }
    setAlertMsg({
      type: 'success',
      text: `Đã xác nhận hoàn tất đủ ${totalConfirmFrames}/${totalConfirmFrames} khung cho mã ${confirmingGroup.styleCode}.`,
    });
    setConfirmingGroup(null);
  };

  const perms = getPermissions(currentRole);
  const canManageSchedule = perms.canSchedulePrep;

  const matchesFilters = (r: (typeof requests)[number]) => {
    if (typeFilter !== 'ALL' && r.type !== typeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.styleCode.toLowerCase().includes(q) ||
      r.customer.toLowerCase().includes(q) ||
      r.poNumber.toLowerCase().includes(q) ||
      r.groupSize.toLowerCase().includes(q)
    );
  };

  const waitingList = requests
    .filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled && matchesFilters(r))
    .sort((a, b) => getPrepPriority(a) - getPrepPriority(b) || a.neededDate.localeCompare(b.neededDate));

  const waitingGroups = groupRequestsByStyle(waitingList, false);
  const waitingCount = requests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled).length;

  const dayList = requests
    .filter((r) => (r.status === 'DA_XEP' || r.status === 'DA_XONG') && r.plannedDate === selectedDay && matchesFilters(r))
    .sort(
      (a, b) =>
        (a.plannedShift ?? 'CA_1').localeCompare(b.plannedShift ?? 'CA_1') ||
        getPrepPriority(a) - getPrepPriority(b)
    );

  const dayGroups = groupRequestsByStyle(dayList, true);
  const currentDaySummary = dayLoadSummaries.find((d) => d.date === selectedDay);

  const handleAssignGroup = (group: StyleRequestGroup, defaultDate: string) => {
    const targetDate = draftDateByReq[group.key] || defaultDate;
    const targetShift = draftShiftByReq[group.key] || 'CA_1';
    let scheduledCount = 0;
    let lastWarning: string | undefined;
    let lastError: string | undefined;
    for (const req of group.requests) {
      const res = scheduleRequest(req.id, targetDate, targetShift);
      if (!res.ok) {
        lastError = res.error ?? 'Không thể xếp lịch.';
      } else {
        scheduledCount += 1;
        if (res.warning) lastWarning = res.warning;
      }
    }
    if (scheduledCount === 0 && lastError) {
      setAlertMsg({ type: 'error', text: lastError });
    } else if (lastWarning) {
      setAlertMsg({ type: 'warning', text: lastWarning });
    } else {
      setAlertMsg({
        type: 'success',
        text: `Đã xếp mã ${group.styleCode} (${group.totalFrames} khung) vào ngày ${formatVnDateFull(targetDate)} (${targetShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}).`,
      });
    }
  };

  const handleUnscheduleGroup = (group: StyleRequestGroup) => {
    for (const req of group.requests) {
      if (req.status !== 'DA_XONG') {
        unscheduleRequest(req.id);
      }
    }
  };

  const typeBadge = (t: WorkOrderType) => {
    if (t === 'SAN_XUAT') {
      return <span className="rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 text-[11px] font-bold text-ink-cobalt whitespace-nowrap">Sản xuất · ƯT1</span>;
    }
    if (t === 'MAU') {
      return <span className="rounded-[2px] bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-950 whitespace-nowrap">Mẫu · ƯT2</span>;
    }
    return <span className="rounded-[2px] bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-800 whitespace-nowrap">Đột xuất · Ưu tiên ngay</span>;
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <FeatureIcon name="schedule" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-charcoal">
              Bảng kế hoạch căng khung
            </h1>
            <p className="mt-0.5 text-sm text-ink-muted">
              Thứ tự ưu tiên: <strong>Đột xuất (ưu tiên ngay, không cần duyệt)</strong> → <strong>Sản xuất (Ưu tiên 1)</strong> → <strong>Mẫu (Ưu tiên 2)</strong>.
            </p>
          </div>
        </div>
        {perms.canExportSchedule && (
          <button
            type="button"
            onClick={() => exportScheduleToExcel(requests)}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[2px] border border-emerald-500 bg-emerald-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-100"
          >
            <FileXls size={17} weight="fill" aria-hidden="true" />
            Xuất Excel kế hoạch
          </button>
        )}
      </div>

      {alertMsg && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-[2px] border border-l-2 p-3.5 text-sm ${
            alertMsg.type === 'error'
              ? 'border-red-300 border-l-red-700 bg-red-50 text-red-900'
              : alertMsg.type === 'warning'
                ? 'border-amber-300 border-l-amber-600 bg-amber-50 text-amber-950'
                : 'border-emerald-300 border-l-emerald-700 bg-emerald-50 text-emerald-950'
          }`}
        >
          <Warning size={19} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="flex-1 font-medium">{alertMsg.text}</div>
          <button type="button" onClick={() => setAlertMsg(null)} className="text-xs font-bold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Live Today Shoot Suggestions linked from /api/public/khung-can-chup */}
      <TodayShootSuggestions />

      {/* Mode Switch + Filters */}
      <div className="flex flex-col gap-3 rounded-[2px] border border-ink-border bg-white p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-2 rounded-[2px] bg-ink-well p-1 sm:inline-flex">
          <button
            type="button"
            onClick={() => setViewMode('WAITING')}
            className={`min-h-[38px] min-w-0 truncate rounded-[2px] px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-3 ${
              viewMode === 'WAITING' ? 'bg-white text-ink-cobalt shadow-2xs' : 'text-zinc-700 hover:text-ink-charcoal'
            }`}
          >
            Việc cần xếp ({waitingCount})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('BY_DAY')}
            className={`min-h-[38px] min-w-0 truncate rounded-[2px] px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-3 ${
              viewMode === 'BY_DAY' ? 'bg-white text-ink-cobalt shadow-2xs' : 'text-zinc-700 hover:text-ink-charcoal'
            }`}
          >
            Kế hoạch ngày & ca
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:flex-initial">
            <label htmlFor="schedule-search" className="sr-only">
              Lọc theo mã hàng, PO hoặc khách hàng
            </label>
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="schedule-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc mã hàng, PO..."
              className="w-full rounded-[2px] border border-ink-border bg-ink-paper/50 py-2 pl-8 pr-3 text-base sm:w-44 sm:py-1.5 sm:text-xs"
            />
          </div>
          <div className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap">
            {(['ALL', 'SAN_XUAT', 'MAU', 'AD_HOC'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`min-h-[36px] min-w-0 truncate rounded-[2px] border px-2 py-1 text-xs font-semibold transition-colors sm:px-2.5 ${
                  typeFilter === t
                    ? 'border-ink-charcoal bg-ink-charcoal text-white'
                    : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : t === 'SAN_XUAT' ? 'SX' : t === 'MAU' ? 'Mẫu' : 'Đột xuất'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* VIEW 1: WAITING QUEUE */}
      {viewMode === 'WAITING' && (
        <section key={`waiting-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-[2px] border border-ink-border bg-white">
          {/* Mobile Cards (< md) - Grouped by Style Code */}
          <div className="divide-y divide-ink-border md:hidden">
            {waitingGroups.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-muted">
                <EmptyFrameIllustration compact />
                Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
              </div>
            ) : (
              waitingGroups.map((g) => {
                const defaultDate = days.some((d) => d.date === g.earliestNeededDate)
                  ? g.earliestNeededDate
                  : days[0].date;
                const isExpanded = Boolean(expandedReqIds[g.key]);
                const allLabels = g.requests.flatMap((req) =>
                  g.requests.length > 1 ? [`${req.groupSize}${req.framesCount > 1 ? ` (${req.framesCount})` : ''}`] : getItemizedFrames(req)
                );
                const visible = isExpanded ? allLabels : allLabels.slice(0, 4);
                return (
                  <div
                    key={g.key}
                    className={`p-3.5 space-y-2 border-l-2 ${
                      g.urgent ? 'border-l-red-700 bg-red-50/40' : 'border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {g.urgent && (
                          <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[11px] font-bold text-white">
                            <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                          </span>
                        )}
                        {typeBadge(g.type)}
                        <span className="font-mono text-base font-bold text-ink-charcoal break-all">{g.styleCode}</span>
                      </div>
                      <span className="font-mono text-sm font-bold text-ink-cobalt tabular-nums shrink-0">
                        {g.totalFrames} khung
                      </span>
                    </div>

                    <div className="text-xs text-ink-muted">
                      {g.customer} · {g.machines.join(', ')}
                      {g.requests.length > 1 && (
                        <span className="ml-1.5 font-mono font-semibold text-ink-charcoal">
                          ({g.requests.length} khung rập)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {visible.map((l, idx) => (
                        <span key={idx} className="max-w-full break-words rounded-[2px] bg-ink-well px-1.5 py-0.5 font-mono text-[11px] text-zinc-800">
                          {l}
                        </span>
                      ))}
                      {!isExpanded && allLabels.length > 4 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandFrames(g.key)}
                          className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt"
                        >
                          +{allLabels.length - 4} khung
                        </button>
                      )}
                      {isExpanded && allLabels.length > 4 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandFrames(g.key)}
                          className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600"
                        >
                          Thu gọn
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 text-xs">
                      <span>Lên máy: <strong className="font-mono">{formatVnDateFull(g.earliestProdDate) || '-'}</strong></span>
                      <span className="text-red-700">Cần khung: <strong className="font-mono">{formatVnDateFull(g.earliestNeededDate) || '-'} {g.earliestNeededTime ?? ''}</strong></span>
                    </div>

                    {canManageSchedule && (
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        <select
                          aria-label={`Chọn ngày căng cho ${g.styleCode}`}
                          value={draftDateByReq[g.key] || defaultDate}
                          onChange={(e) => setDraftDateByReq((p) => ({ ...p, [g.key]: e.target.value }))}
                          className="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-ink-border bg-white px-2 font-mono text-xs"
                        >
                          {dayLoadSummaries.map((d) => (
                            <option key={d.date} value={d.date}>
                              {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Chọn ca căng cho ${g.styleCode}`}
                          value={draftShiftByReq[g.key] || 'CA_1'}
                          onChange={(e) => setDraftShiftByReq((p) => ({ ...p, [g.key]: e.target.value as ShiftType }))}
                          className="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-ink-border bg-white px-2 text-xs"
                        >
                          <option value="CA_1">Ca 1</option>
                          <option value="CA_2">Ca 2</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAssignGroup(g, defaultDate)}
                          className="min-h-[44px] w-full rounded-[2px] bg-ink-cobalt px-3 py-2 text-sm font-bold text-white sm:col-span-2"
                        >
                          Xếp lịch ({g.totalFrames} khung)
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Compact Table (md+) - Grouped by Style Code, Zero Horizontal Scroll */}
          <div className="hidden md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs lg:text-sm">
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[32%]" />
                <col className="w-[14%]" />
                <col className="w-[30%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                  <th className="px-3 py-2.5">Mã hàng &amp; máy</th>
                  <th className="px-3 py-2.5">Các khung rập cần căng</th>
                  <th className="px-3 py-2.5">Hạn cần</th>
                  <th className="px-3 py-2.5 text-right">Xếp ngày &amp; ca</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {waitingGroups.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-ink-muted">
                      <EmptyFrameIllustration compact />
                      Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  waitingGroups.map((g) => {
                    const defaultDate = days.some((d) => d.date === g.earliestNeededDate)
                      ? g.earliestNeededDate
                      : days[0].date;
                    const shortType =
                      g.type === 'SAN_XUAT'
                        ? { label: 'SX', cls: 'bg-ink-cobalt-soft text-ink-cobalt' }
                        : g.type === 'MAU'
                          ? { label: 'Mẫu', cls: 'bg-amber-100 text-amber-950' }
                          : { label: 'Đột xuất', cls: 'bg-red-100 text-red-800' };
                    const isExpanded = Boolean(expandedReqIds[g.key]);
                    const allLabels = g.requests.flatMap((req) =>
                      g.requests.length > 1 ? [`${req.groupSize}${req.framesCount > 1 ? ` (${req.framesCount})` : ''}`] : getItemizedFrames(req)
                    );
                    const visible = isExpanded ? allLabels : allLabels.slice(0, 3);
                    return (
                      <tr key={g.key} className={g.urgent ? 'bg-red-50/50' : 'hover:bg-ink-paper/50'}>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1">
                            {g.urgent && (
                              <span className="inline-flex items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                              </span>
                            )}
                            <span className={`rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold ${shortType.cls}`}>
                              {shortType.label}
                            </span>
                            <span className="font-mono text-xs lg:text-sm font-bold text-ink-charcoal break-all">
                              {g.styleCode}
                            </span>
                          </div>
                          <div
                            title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
                            className="mt-1 truncate text-xs text-ink-muted"
                          >
                            {g.customer} · {g.machines.join(', ')}
                          </div>
                          {!g.allArtworkLocked && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                              <LockKeyOpen size={11} aria-hidden="true" /> Chưa chốt rập
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="shrink-0 rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-cobalt tabular-nums">
                                {g.totalFrames} khung
                              </span>
                              {g.requests.length > 1 && (
                                <span className="font-mono text-[11px] text-ink-muted">
                                  ({g.requests.length} mã rập)
                                </span>
                              )}
                              {allLabels.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandFrames(g.key)}
                                  className="text-[11px] font-semibold text-ink-cobalt hover:underline"
                                >
                                  {isExpanded ? 'Thu gọn' : `+${allLabels.length - 3}`}
                                </button>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {visible.map((l, idx) => (
                                <span
                                  key={idx}
                                  title={l}
                                  className="max-w-full truncate rounded-[2px] bg-ink-well px-1.5 py-0.5 font-mono text-[11px] text-zinc-800"
                                >
                                  {l}
                                </span>
                              ))}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-xs">
                          <div className="font-mono font-bold text-red-700 tabular-nums">
                            {formatVnDateFull(g.earliestNeededDate) || '-'} {g.earliestNeededTime ?? ''}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                            In: {formatVnDateFull(g.earliestProdDate) || '-'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-right">
                          {canManageSchedule ? (
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <select
                                aria-label={`Chọn ngày căng cho ${g.styleCode}`}
                                value={draftDateByReq[g.key] || defaultDate}
                                onChange={(e) => setDraftDateByReq((p) => ({ ...p, [g.key]: e.target.value }))}
                                className="h-8 min-w-0 max-w-[152px] flex-1 rounded-[2px] border border-ink-border bg-white px-1.5 font-mono text-[11px]"
                              >
                                {dayLoadSummaries.map((d) => (
                                  <option key={d.date} value={d.date}>
                                    {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label={`Chọn ca căng cho ${g.styleCode}`}
                                value={draftShiftByReq[g.key] || 'CA_1'}
                                onChange={(e) => setDraftShiftByReq((p) => ({ ...p, [g.key]: e.target.value as ShiftType }))}
                                className="h-8 w-[58px] shrink-0 rounded-[2px] border border-ink-border bg-white px-1 text-[11px]"
                              >
                                <option value="CA_1">Ca 1</option>
                                <option value="CA_2">Ca 2</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => handleAssignGroup(g, defaultDate)}
                                className="h-8 shrink-0 rounded-[2px] bg-ink-cobalt px-2.5 text-xs font-bold text-white transition-colors hover:bg-ink-cobalt-hover"
                              >
                                Xếp
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted">Chờ TT căng khung</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* VIEW 2: SCHEDULE BY DAY & SHIFT */}
      {viewMode === 'BY_DAY' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {dayLoadSummaries.map((d) => {
              const active = d.date === selectedDay;
              const isOver = d.over > 0;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedDay(d.date)}
                  className={`rounded-[2px] border p-3 text-left transition-colors ${
                    active
                      ? 'border-ink-cobalt bg-ink-cobalt-soft border-b-2'
                      : isOver
                        ? 'border-red-300 bg-red-50/40 hover:bg-red-50'
                        : 'border-ink-border bg-white hover:bg-ink-paper'
                  }`}
                >
                  <div className="text-xs font-bold text-ink-charcoal truncate">{d.label}</div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className={`font-mono text-base font-bold tabular-nums ${isOver ? 'text-red-700' : 'text-ink-cobalt'}`}>
                      {d.total}/{d.capacity}
                    </span>
                    <span className={`font-mono text-xs font-bold tabular-nums ${isOver ? 'text-red-700' : 'text-ink-muted'}`}>
                      {d.utilizationPct}%
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium">
                    {isOver ? (
                      <span className="text-red-700">Vượt {d.over} khung</span>
                    ) : (
                      <span className="text-emerald-800">Còn trống {d.under} khung</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {currentDaySummary && currentDaySummary.over > 0 && (
            <div className="flex items-center gap-2.5 rounded-[2px] border border-red-300 border-l-2 border-l-red-700 bg-red-50 px-4 py-3 text-xs sm:text-sm font-semibold text-red-900">
              <Warning size={19} weight="fill" className="shrink-0 text-red-700" aria-hidden="true" />
              Ngày {formatVnDateFull(currentDaySummary.date)} vượt năng lực {currentDaySummary.over} khung ({currentDaySummary.total}/{currentDaySummary.capacity}). Có thể trả bớt phiếu mẫu về hàng chờ hoặc trao đổi Kế hoạch dời lịch in.
            </div>
          )}

          <section key={`day-${selectedDay}-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-[2px] border border-ink-border bg-white">
            {/* Mobile Stacked Cards (< md) - Grouped by Style Code & Shift */}
            <div className="divide-y divide-ink-border md:hidden">
              {dayGroups.length === 0 ? (
                <div className="p-6 text-center text-sm text-ink-muted">
                  <EmptyFrameIllustration compact />
                  Chưa có phiếu nào được xếp vào ngày {formatVnDateFull(selectedDay)}.
                </div>
              ) : (
                dayGroups.map((g) => {
                  const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
                  const isPartial = !allDone && g.doneFrames > 0;
                  const firstPending = g.requests.find((req) => req.status !== 'DA_XONG');
                  const isExpanded = Boolean(expandedReqIds[g.key]);
                  const visibleReqs = isExpanded ? g.requests : g.requests.slice(0, 4);
                  return (
                    <div
                      key={g.key}
                      className={`p-3.5 space-y-2 border-l-2 ${
                        allDone
                          ? 'border-l-emerald-700 bg-emerald-50/30'
                          : isPartial
                            ? 'border-l-amber-500 bg-amber-50/30'
                            : 'border-l-ink-cobalt'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="shrink-0 rounded-[2px] bg-ink-well px-2 py-0.5 font-mono text-xs font-bold text-ink-charcoal">
                            {g.shift === 'CA_2' ? 'Ca 2' : 'Ca 1'}
                          </span>
                          {typeBadge(g.type)}
                          <span className="font-mono text-sm font-bold text-ink-charcoal break-all">{g.styleCode}</span>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-ink-charcoal tabular-nums">
                          {g.doneFrames}/{g.totalFrames} khung
                        </span>
                      </div>

                      <div className="text-xs text-ink-muted">
                        {g.customer} · {g.machines.join(', ')}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {visibleReqs.map((req) => {
                          const reqDone = req.status === 'DA_XONG';
                          const reqPart = !reqDone && (req.completedFrameIndices?.length ?? 0) > 0;
                          return (
                            <button
                              key={req.id}
                              type="button"
                              onClick={() =>
                                canManageSchedule && !reqDone
                                  ? openConfirmGroupModal(g)
                                  : toggleExpandFrames(g.key)
                              }
                              className={`inline-flex min-h-[32px] max-w-full items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-bold ${
                                reqDone
                                  ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                  : reqPart
                                    ? 'border-amber-400 bg-amber-100 text-amber-950'
                                    : 'border-ink-cobalt/35 bg-ink-cobalt-soft text-ink-cobalt'
                              }`}
                            >
                              <span className="truncate">
                                {reqDone ? '✓ ' : ''}
                                {req.groupSize}
                              </span>
                            </button>
                          );
                        })}
                        {!isExpanded && g.requests.length > 4 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandFrames(g.key)}
                            className="rounded-[2px] border border-ink-border bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt"
                          >
                            +{g.requests.length - 4} khung
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {allDone ? (
                          <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-900">
                            <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đã xong
                          </span>
                        ) : isPartial ? (
                          <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-1 text-xs font-bold text-amber-950">
                            <PauseCircle size={14} weight="fill" aria-hidden="true" /> Đang làm ({g.doneFrames}/{g.totalFrames})
                          </span>
                        ) : (
                          <span className="rounded-[2px] bg-ink-cobalt-soft px-2 py-1 text-xs font-bold text-ink-cobalt">
                            Đã xếp
                          </span>
                        )}

                        {canManageSchedule && firstPending && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openConfirmGroupModal(g)}
                              className={`inline-flex min-h-[38px] items-center gap-1 rounded-[2px] px-3 py-1.5 text-xs font-bold text-white ${
                                isPartial ? 'bg-amber-600' : 'bg-emerald-700'
                              }`}
                            >
                              <ListChecks size={15} weight="bold" aria-hidden="true" />
                              Kiểm &amp; xác nhận
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUnscheduleGroup(g)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700"
                            >
                              <ArrowUUpLeft size={14} aria-hidden="true" /> Đổi
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table (md+) - Grouped by Style Code & Shift, Zero Horizontal Scroll */}
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse text-left text-xs lg:text-sm">
                <colgroup>
                  <col className="w-[9%]" />
                  <col className="w-[22%]" />
                  <col className="w-[33%]" />
                  <col className="w-[14%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                    <th className="px-3 py-2.5">Ca</th>
                    <th className="px-3 py-2.5">Mã hàng &amp; máy</th>
                    <th className="px-3 py-2.5">Các khung rập</th>
                    <th className="px-3 py-2.5">Trạng thái</th>
                    <th className="px-3 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {dayGroups.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-ink-muted">
                        <EmptyFrameIllustration compact />
                        Chưa có phiếu nào được xếp vào ngày {formatVnDateFull(selectedDay)}.
                      </td>
                    </tr>
                  ) : (
                    dayGroups.map((g) => {
                      const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
                      const isPartial = !allDone && g.doneFrames > 0;
                      const firstPending = g.requests.find((req) => req.status !== 'DA_XONG');
                      const isExpanded = Boolean(expandedReqIds[g.key]);
                      const visibleReqs = isExpanded ? g.requests : g.requests.slice(0, 4);
                      const shortType =
                        g.type === 'SAN_XUAT'
                          ? { label: 'SX', cls: 'bg-ink-cobalt-soft text-ink-cobalt' }
                          : g.type === 'MAU'
                            ? { label: 'Mẫu', cls: 'bg-amber-100 text-amber-950' }
                            : { label: 'Đột xuất', cls: 'bg-red-100 text-red-800' };
                      return (
                        <tr
                          key={g.key}
                          className={
                            allDone
                              ? 'bg-emerald-50/35'
                              : isPartial
                                ? 'bg-amber-50/35'
                                : 'hover:bg-ink-paper/50'
                          }
                        >
                          <td className="px-3 py-2.5 align-middle">
                            <span className="inline-flex items-center gap-1 rounded-[2px] border border-ink-border bg-ink-paper px-2 py-0.5 font-mono text-xs font-bold text-ink-charcoal">
                              <CalendarBlank size={13} aria-hidden="true" />
                              {g.shift === 'CA_2' ? 'Ca 2' : 'Ca 1'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 align-middle">
                            <div className="flex flex-wrap items-center gap-1">
                              {g.urgent && (
                                <span className="rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">Khẩn</span>
                              )}
                              <span className={`rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold ${shortType.cls}`}>
                                {shortType.label}
                              </span>
                              <span className="font-mono text-xs lg:text-sm font-bold text-ink-charcoal break-all">
                                {g.styleCode}
                              </span>
                            </div>
                            <div
                              title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
                              className="mt-1 truncate text-xs text-ink-muted"
                            >
                              {g.customer} · {g.machines.join(', ')}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-middle">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span className="rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-cobalt tabular-nums">
                                {g.doneFrames}/{g.totalFrames} khung
                              </span>
                              {g.requests.length > 4 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandFrames(g.key)}
                                  className="text-[11px] font-semibold text-ink-cobalt hover:underline"
                                >
                                  {isExpanded ? 'Thu gọn' : `Xem đủ ${g.requests.length} khung`}
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {visibleReqs.map((req) => {
                                const reqDone = req.status === 'DA_XONG';
                                const reqPart = !reqDone && (req.completedFrameIndices?.length ?? 0) > 0;
                                return (
                                  <button
                                    key={req.id}
                                    type="button"
                                    onClick={() =>
                                      canManageSchedule && !reqDone
                                        ? openConfirmGroupModal(g)
                                        : toggleExpandFrames(g.key)
                                    }
                                    title={canManageSchedule && !reqDone ? `Kiểm & xác nhận ${req.groupSize}` : req.groupSize}
                                    className={`max-w-full truncate rounded-[2px] border px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                                      reqDone
                                        ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                        : reqPart
                                          ? 'border-amber-400 bg-amber-100 text-amber-950'
                                          : 'border-ink-cobalt/35 bg-ink-cobalt-soft text-ink-cobalt hover:bg-blue-100'
                                    }`}
                                  >
                                    {reqDone ? '✓ ' : ''}
                                    {req.groupSize}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-middle">
                            {allDone ? (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                                <CheckCircle size={13} weight="fill" aria-hidden="true" /> Đã xong
                              </span>
                            ) : isPartial ? (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                                <PauseCircle size={13} weight="fill" aria-hidden="true" /> {g.doneFrames}/{g.totalFrames}
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-[2px] bg-ink-cobalt-soft px-2 py-0.5 text-xs font-bold text-ink-cobalt">
                                Đã xếp
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right align-middle">
                            {canManageSchedule && firstPending && (
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openConfirmGroupModal(g)}
                                  className={`inline-flex h-8 items-center gap-1 rounded-[2px] px-2.5 text-xs font-bold text-white transition-colors ${
                                    isPartial
                                      ? 'bg-amber-600 hover:bg-amber-700'
                                      : 'bg-emerald-700 hover:bg-emerald-800'
                                  }`}
                                >
                                  <ListChecks size={14} weight="bold" aria-hidden="true" />
                                  Kiểm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUnscheduleGroup(g)}
                                  title="Trả các khung chưa xong của mã này về hàng chờ"
                                  className="inline-flex h-8 items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-ink-well"
                                >
                                  <ArrowUUpLeft size={13} aria-hidden="true" /> Đổi
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Frame Checklist Confirmation Modal for Screen Room Lead - Shows ALL Frames in Style Code */}
      {confirmingGroup && (
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-frames-title"
        >
          <div
            ref={confirmModalRef}
            className="ink-modal-in w-full max-w-lg overflow-hidden rounded-t-[2px] sm:rounded-[2px] border border-ink-border bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-ink-border bg-tech-bar px-4 py-3.5 text-white">
              <div className="min-w-0">
                <h2 id="confirm-frames-title" className="flex items-center gap-2 text-sm font-bold">
                  <FeatureIcon name="inspection" size="section" />
                  Kiểm &amp; duyệt tất cả khung ({confirmingGroup.styleCode})
                </h2>
                <p className="mt-0.5 truncate text-xs text-slate-300">
                  {confirmingGroup.customer} · {confirmingGroup.machines.join(', ')} · Tổng{' '}
                  <strong className="font-mono text-sky-400">{totalConfirmFrames} khung</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp xác nhận"
                onClick={() => setConfirmingGroup(null)}
                className="rounded-[2px] p-1.5 text-slate-400 hover:bg-tech-surface hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {modalSubGroups.length > 1 && (
              <div className="border-b border-ink-border bg-slate-50 px-4 py-2">
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Lọc theo khung rập">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeConfirmFilter === 'ALL'}
                    onClick={() => setActiveConfirmFilter('ALL')}
                    className={`inline-flex min-h-[32px] items-center gap-1 rounded-[2px] border px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                      activeConfirmFilter === 'ALL'
                        ? 'border-ink-cobalt bg-ink-cobalt text-white'
                        : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                    }`}
                  >
                    Tất cả ({checkedCount}/{totalConfirmFrames})
                  </button>
                  {modalSubGroups.map((sg) => {
                    const gDone = sg.items.filter((it) => Boolean(checkedFrames[it.key])).length;
                    const gFull = gDone === sg.items.length;
                    const isActive = activeConfirmFilter === sg.key;
                    return (
                      <button
                        key={sg.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveConfirmFilter(sg.key)}
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-[2px] border px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                          isActive
                            ? 'border-ink-cobalt bg-ink-cobalt text-white'
                            : gFull
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                        }`}
                      >
                        <span>{gFull ? '✓ ' : ''}{sg.label}</span>
                        <span className="tabular-nums">({gDone}/{sg.items.length})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2.5 text-xs">
              <span className="font-semibold text-ink-charcoal">
                Đã duyệt:{' '}
                <strong className="font-mono text-ink-cobalt tabular-nums">
                  {checkedCount}/{totalConfirmFrames}
                </strong>{' '}
                khung
              </span>
              <button
                type="button"
                onClick={toggleVisibleModalFrames}
                className="font-semibold text-ink-cobalt hover:underline"
              >
                {visibleAllChecked
                  ? 'Bỏ chọn đang xem'
                  : `Chọn tất cả (${visibleModalItems.length} khung)`}
              </button>
            </div>

            <div className="max-h-[45vh] divide-y divide-zinc-200 overflow-y-auto">
              {visibleModalItems.map((item, localIdx) => {
                const isChecked = Boolean(checkedFrames[item.key]);
                const lockedDone = item.reqStatus === 'DA_XONG';
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={lockedDone}
                    aria-pressed={isChecked}
                    onClick={() =>
                      setCheckedFrames((prev) => ({
                        ...prev,
                        [item.key]: !prev[item.key],
                      }))
                    }
                    className={`flex min-h-[46px] w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      lockedDone
                        ? 'bg-emerald-50/50 text-emerald-900 opacity-80'
                        : isChecked
                          ? 'bg-emerald-50/70 text-emerald-950'
                          : 'bg-white text-ink-charcoal hover:bg-ink-paper'
                    }`}
                  >
                    {isChecked ? (
                      <CheckSquare size={20} weight="fill" className="shrink-0 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Square size={20} className="shrink-0 text-slate-400" aria-hidden="true" />
                    )}
                    <span className="font-mono text-xs font-bold text-ink-muted w-6 shrink-0 tabular-nums">
                      #{String(localIdx + 1).padStart(2, '0')}
                    </span>
                    <span className={`min-w-0 flex-1 break-words text-[13px] ${isChecked ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                    {lockedDone && (
                      <span className="shrink-0 rounded-[2px] bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
                        Đã xong
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {!allFramesChecked && (
              <div className="border-t border-ink-border bg-amber-50/40 px-4 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label htmlFor="partial-pause-note" className="text-xs font-semibold text-ink-charcoal">
                    Ghi chú xác nhận tạm (khi bị gián đoạn)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {['Chèn đơn gấp', 'Chờ khung nhôm', 'Đổi ca'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPartialNote(preset)}
                        className="rounded-[2px] border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-950 hover:bg-amber-100"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="partial-pause-note"
                  type="text"
                  value={partialNote}
                  onChange={(e) => setPartialNote(e.target.value)}
                  placeholder="Vd: Chèn đơn gấp máy K3, chụp tiếp phần còn lại ca sau..."
                  className="h-9 w-full rounded-[2px] border border-ink-border bg-white px-3 text-xs text-ink-charcoal"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-border bg-ink-paper px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setConfirmingGroup(null)}
                className="min-h-[44px] rounded-[2px] border border-ink-border bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-ink-well"
              >
                Hủy
              </button>
              {!allFramesChecked && (
                <button
                  type="button"
                  disabled={checkedCount === 0}
                  onClick={handleSavePartial}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] bg-amber-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-700 disabled:bg-zinc-300 disabled:text-zinc-500"
                >
                  <PauseCircle size={16} weight="fill" aria-hidden="true" />
                  Xác nhận tạm ({checkedCount}/{totalConfirmFrames})
                </button>
              )}
              <button
                type="button"
                disabled={!allFramesChecked}
                onClick={handleConfirmComplete}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:bg-zinc-300 disabled:text-zinc-500"
              >
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                Xác nhận đã xong ({checkedCount}/{totalConfirmFrames})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
