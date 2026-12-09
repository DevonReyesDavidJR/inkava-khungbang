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
import { TODAY } from '../data/seedData';
import { PrepRequest, ShiftType, WorkOrderType } from '../types/khungban';
import { exportScheduleToExcel } from '../utils/excelUtils';
import { FeatureIcon } from './FeatureIcon';
import { EmptyFrameIllustration } from './ScreenMotif';
import { TodayShootSuggestions } from './TodayShootSuggestions';
import { getPermissions } from '../auth/permissions';
import { useFocusTrap } from '../motion/motionTokens';
import { getPrepPriority, getVietnamDate, suggestPrepSchedule } from '../utils/prepSchedule';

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
    applySuggestedSchedule,
    unscheduleRequest,
    savePartialProgress,
    markRequestDone,
  } = useKhungBan();

  const [viewMode, setViewMode] = useState<'WAITING' | 'BY_DAY'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'day' ? 'BY_DAY' : 'WAITING';
  });
  const [showSuggestion, setShowSuggestion] = useState(false);
  const [suggestedShift, setSuggestedShift] = useState<ShiftType>('CA_1');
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
  const [confirmingReq, setConfirmingReq] = useState<PrepRequest | null>(null);
  const [activeConfirmGroupKey, setActiveConfirmGroupKey] = useState<string>('');
  const [checkedFrames, setCheckedFrames] = useState<Record<number, boolean>>({});
  const [partialNote, setPartialNote] = useState('');
  const confirmModalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(Boolean(confirmingReq), confirmModalRef, () => setConfirmingReq(null));

  const toggleExpandFrames = (reqId: string) => {
    setExpandedReqIds((prev) => ({ ...prev, [reqId]: !prev[reqId] }));
  };

  const openConfirmModal = (req: PrepRequest, initialGroupKey?: string) => {
    const groups = getFramesByGroupSize(req);
    setConfirmingReq(req);
    setActiveConfirmGroupKey(initialGroupKey && groups.some((g) => g.key === initialGroupKey) ? initialGroupKey : groups[0]?.key ?? '');
    const initialChecked: Record<number, boolean> = {};
    (req.completedFrameIndices ?? []).forEach((idx) => {
      initialChecked[idx] = true;
    });
    setCheckedFrames(initialChecked);
    setPartialNote(req.partialNote ?? '');
  };

  const confirmGroups = confirmingReq ? getFramesByGroupSize(confirmingReq) : [];
  const activeConfirmGroup =
    confirmGroups.find((g) => g.key === activeConfirmGroupKey) ?? confirmGroups[0] ?? null;
  const totalConfirmFrames = confirmGroups.reduce((sum, g) => sum + g.items.length, 0);
  const checkedIndices = confirmGroups
    .flatMap((g) => g.items.map((item) => item.globalIndex))
    .filter((idx) => Boolean(checkedFrames[idx]));
  const checkedCount = checkedIndices.length;
  const allFramesChecked = totalConfirmFrames > 0 && checkedCount === totalConfirmFrames;

  const activeGroupCheckedCount = activeConfirmGroup
    ? activeConfirmGroup.items.filter((item) => Boolean(checkedFrames[item.globalIndex])).length
    : 0;
  const activeGroupAllChecked =
    Boolean(activeConfirmGroup) &&
    activeConfirmGroup.items.length > 0 &&
    activeGroupCheckedCount === activeConfirmGroup.items.length;

  const toggleActiveGroupFrames = () => {
    if (!activeConfirmGroup) return;
    setCheckedFrames((prev) => {
      const next = { ...prev };
      activeConfirmGroup.items.forEach((item) => {
        next[item.globalIndex] = !activeGroupAllChecked;
      });
      return next;
    });
  };

  const handleSavePartial = () => {
    if (!confirmingReq || checkedCount === 0 || allFramesChecked) return;
    const remaining = Math.max(0, confirmingReq.framesCount - checkedCount);
    savePartialProgress(confirmingReq.id, checkedIndices, partialNote);
    setAlertMsg({
      type: 'warning',
      text: `Xác nhận tạm mã ${confirmingReq.styleCode} (${confirmingReq.groupSize}): khung chụp chưa xong, chưa xác nhận đủ khung (${checkedCount}/${confirmingReq.framesCount} khung, còn thiếu ${remaining} khung).${partialNote.trim() ? ` Lý do: ${partialNote.trim()}.` : ''}`,
    });
    setConfirmingReq(null);
  };

  const handleConfirmComplete = () => {
    if (!confirmingReq || !allFramesChecked) return;
    markRequestDone(confirmingReq.id);
    setAlertMsg({
      type: 'success',
      text: `Đã xác nhận hoàn tất đủ ${confirmingReq.framesCount}/${confirmingReq.framesCount} khung cho mã ${confirmingReq.styleCode} (${confirmingReq.groupSize}).`,
    });
    setConfirmingReq(null);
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

  const waitingCount = requests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled).length;
  const suggestion = showSuggestion && canManageSchedule
    ? suggestPrepSchedule(requests, dayLoadSummaries, getVietnamDate())
    : null;
  const requestsById = new Map(suggestion ? requests.map((request) => [request.id, request]) : []);

  const dayList = requests
    .filter((r) => (r.status === 'DA_XEP' || r.status === 'DA_XONG') && r.plannedDate === selectedDay && matchesFilters(r))
    .sort(
      (a, b) =>
        (a.plannedShift ?? 'CA_1').localeCompare(b.plannedShift ?? 'CA_1') ||
        getPrepPriority(a) - getPrepPriority(b)
    );

  const currentDaySummary = dayLoadSummaries.find((d) => d.date === selectedDay);

  const handleApplySuggestion = () => {
    if (!suggestion?.assignments.length) return;
    if (!applySuggestedSchedule(suggestion.assignments, suggestedShift)) {
      setAlertMsg({ type: 'error', text: 'Lịch đã thay đổi. Kiểm tra lại đề xuất trước khi áp dụng.' });
      return;
    }
    setAlertMsg({ type: 'success', text: `Đã xếp lịch cho ${suggestion.assignments.length} phiếu căng khung.` });
    setSelectedDay(suggestion.assignments[0].date);
    setViewMode('BY_DAY');
    setShowSuggestion(false);
  };

  const handleAssign = (reqId: string, defaultDate: string) => {
    const targetDate = draftDateByReq[reqId] || defaultDate;
    const targetShift = draftShiftByReq[reqId] || 'CA_1';
    const res = scheduleRequest(reqId, targetDate, targetShift);
    if (!res.ok) {
      setAlertMsg({ type: 'error', text: res.error ?? 'Không thể xếp lịch.' });
    } else if (res.warning) {
      setAlertMsg({ type: 'warning', text: res.warning });
    } else {
      setAlertMsg({
        type: 'success',
        text: `Đã xếp phiếu ${reqId} vào ngày ${targetDate} (${targetShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}).`,
      });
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
          {canManageSchedule && waitingCount > 0 && (
            <button
              type="button"
              aria-expanded={showSuggestion}
              aria-controls="schedule-suggestion"
              onClick={() => setShowSuggestion((visible) => !visible)}
              className="min-h-10 rounded-[2px] bg-ink-cobalt px-3 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
            >
              {showSuggestion ? 'Đóng đề xuất' : 'Đề xuất lịch cho toàn bộ phiếu'}
            </button>
          )}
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
          <div className="flex flex-wrap gap-1">
            {(['ALL', 'SAN_XUAT', 'MAU', 'AD_HOC'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`min-h-[36px] rounded-[2px] border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  typeFilter === t
                    ? 'border-ink-charcoal bg-ink-charcoal text-white'
                    : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : t === 'SAN_XUAT' ? 'Sản xuất' : t === 'MAU' ? 'Mẫu' : 'Đột xuất'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {suggestion && (
        <section id="schedule-suggestion" aria-labelledby="schedule-suggestion-title" className="min-w-0 max-w-full overflow-hidden space-y-3 rounded-[2px] border border-ink-border bg-white p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="schedule-suggestion-title" className="flex items-center gap-2 text-base font-bold text-ink-charcoal">
                <FeatureIcon name="schedule" size="section" />
                Đề xuất lịch căng khung
              </h2>
              <p className="text-sm text-ink-muted">
                {suggestion.assignments.length} phiếu có ngày đề xuất · {suggestion.unassigned.length} phiếu cần xử lý
              </p>
            </div>
            {suggestion.assignments.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs font-semibold text-ink-charcoal">
                  Ca áp dụng
                  <select
                    value={suggestedShift}
                    onChange={(event) => setSuggestedShift(event.target.value as ShiftType)}
                    className="h-10 rounded-[2px] border border-ink-border bg-white px-2 text-sm"
                  >
                    <option value="CA_1">Ca 1</option>
                    <option value="CA_2">Ca 2</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleApplySuggestion}
                  className="min-h-10 rounded-[2px] bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Áp dụng lịch đề xuất
                </button>
              </div>
            )}
          </div>
          {suggestion.days.length === 0 && (
            <p className="text-sm text-amber-900">Chưa có ngày năng lực nào từ hôm nay trong bảng kế hoạch.</p>
          )}
          {suggestion.assignments.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-ink-well text-xs text-ink-charcoal">
                  <tr>
                    <th scope="col" className="px-2.5 py-2">Ngày đề xuất</th>
                    <th scope="col" className="px-2.5 py-2">Mã hàng / Phiếu</th>
                    <th scope="col" className="px-2.5 py-2">Hạn cần khung</th>
                    <th scope="col" className="px-2.5 py-2 text-right">Số khung</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-border">
                  {suggestion.assignments.map(({ requestId, date }) => {
                    const request = requestsById.get(requestId);
                    if (!request) return null;
                    return (
                      <tr key={requestId}>
                        <td className="whitespace-nowrap px-2.5 py-2 font-mono">{date}</td>
                        <td className="px-2.5 py-2"><strong>{request.styleCode}</strong> · {requestId}</td>
                        <td className="whitespace-nowrap px-2.5 py-2 font-mono">{request.neededDate} {request.neededTime}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums">{request.framesCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-ink-border pt-2 text-xs text-ink-muted">
                {suggestion.days.map((day) => <span key={day.date}>{day.date} · {day.total}/{day.capacity} khung</span>)}
              </div>
            </div>
          )}
          {suggestion.unassigned.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-amber-900">Xem phiếu chưa có lịch</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-charcoal">
                {suggestion.unassigned.map(({ requestId, styleCode, reason }, index) => (
                  <li key={`${requestId}-${index}`}><strong>{styleCode} · {requestId}</strong> · {reason}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* VIEW 1: WAITING QUEUE */}
      {viewMode === 'WAITING' && (
        <section key={`waiting-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-[2px] border border-ink-border bg-white">
          {/* Mobile Cards (< md) */}
          <div className="divide-y divide-ink-border md:hidden">
            {waitingList.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-muted">
                <EmptyFrameIllustration compact />
                Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
              </div>
            ) : (
              waitingList.map((r) => {
                const defaultDate = days.some((d) => d.date === r.neededDate) ? r.neededDate : days[0].date;
                return (
                  <div
                    key={r.id}
                    className={`p-4 space-y-2.5 border-l-2 ${
                      r.urgent ? 'border-l-red-700 bg-red-50/40' : 'border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.urgent && (
                          <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[11px] font-bold text-white">
                            <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                          </span>
                        )}
                        {typeBadge(r.type)}
                        <span className="font-mono text-base font-bold text-ink-charcoal">{r.styleCode}</span>
                      </div>
                      <span className="font-mono text-base font-bold text-ink-cobalt tabular-nums shrink-0">
                        {r.framesCount} khung
                      </span>
                    </div>

                    <div className="text-xs text-ink-muted">
                      {r.customer}, <span className="font-mono">{r.poNumber}</span>, {r.machine} · <strong>{r.groupSize}</strong>
                    </div>

                    {(() => {
                      const frames = getItemizedFrames(r);
                      const isExpanded = Boolean(expandedReqIds[r.id]);
                      const visible = isExpanded ? frames : frames.slice(0, 4);
                      return (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1">
                            {visible.map((l, idx) => (
                              <span key={idx} className="max-w-full break-words rounded-[2px] bg-ink-well px-1.5 py-0.5 text-[11px] text-zinc-800">
                                {l}
                              </span>
                            ))}
                            {!isExpanded && frames.length > 4 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandFrames(r.id)}
                                className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt"
                              >
                                +{frames.length - 4} khung
                              </button>
                            )}
                            {isExpanded && frames.length > 4 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandFrames(r.id)}
                                className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600"
                              >
                                Thu gọn
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap gap-x-4 text-xs">
                      <span>Lên máy: <strong className="font-mono">{r.productionDate}</strong></span>
                      <span className="text-red-700">Cần khung: <strong className="font-mono">{r.neededDate} {r.neededTime ?? ''}</strong></span>
                    </div>

                    {r.note && <p className="text-xs text-zinc-600">{r.note}</p>}

                    {canManageSchedule && (
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        <select
                          aria-label={`Chọn ngày căng cho ${r.styleCode}`}
                          value={draftDateByReq[r.id] || defaultDate}
                          onChange={(e) => setDraftDateByReq((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-ink-border bg-white px-2 font-mono text-xs"
                        >
                          {dayLoadSummaries.map((d) => (
                            <option key={d.date} value={d.date}>
                              {d.date} ({d.total}/{d.capacity})
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Chọn ca căng cho ${r.styleCode}`}
                          value={draftShiftByReq[r.id] || 'CA_1'}
                          onChange={(e) => setDraftShiftByReq((p) => ({ ...p, [r.id]: e.target.value as ShiftType }))}
                          className="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-ink-border bg-white px-2 text-xs"
                        >
                          <option value="CA_1">Ca 1</option>
                          <option value="CA_2">Ca 2</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAssign(r.id, defaultDate)}
                          className="min-h-[44px] w-full rounded-[2px] bg-ink-cobalt px-3 py-2 text-sm font-bold text-white sm:col-span-2"
                        >
                          Xếp lịch ({r.framesCount} khung)
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Sharp Table (md+) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                  <th className="px-4 py-3 whitespace-nowrap">Mã hàng & máy in</th>
                  <th className="px-4 py-3">Group size & màu/lớp in</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Số khung</th>
                  <th className="px-4 py-3 whitespace-nowrap">Lịch lên máy & ngày cần</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Xếp ngày & ca dự kiến</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {waitingList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-ink-muted">
                      <EmptyFrameIllustration compact />
                      Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  waitingList.map((r) => {
                    const defaultDate = days.some((d) => d.date === r.neededDate) ? r.neededDate : days[0].date;
                    return (
                      <tr key={r.id} className={r.urgent ? 'bg-red-50/50' : 'hover:bg-ink-paper/50'}>
                        <td className="px-4 py-3.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {r.urgent && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">
                                <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                              </span>
                            )}
                            {typeBadge(r.type)}
                            <span className="font-mono text-sm font-bold text-ink-charcoal whitespace-nowrap">{r.styleCode}</span>
                          </div>
                          <div className="mt-1 text-[13px] text-ink-muted">
                            {r.customer}, <span className="font-mono">{r.poNumber}</span>, {r.machine}
                          </div>
                          {!r.artworkLocked && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-950 whitespace-nowrap">
                              <LockKeyOpen size={12} aria-hidden="true" /> Chưa chốt rập/artwork
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          {(() => {
                            const frames = getItemizedFrames(r);
                            const isExpanded = Boolean(expandedReqIds[r.id]);
                            const visible = isExpanded ? frames : frames.slice(0, 4);
                            return (
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[13px] font-bold text-ink-charcoal">{r.groupSize}</span>
                                  {frames.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandFrames(r.id)}
                                      className="text-xs font-semibold text-ink-cobalt hover:underline"
                                    >
                                      {isExpanded ? 'Thu gọn' : `Xem đủ ${frames.length} khung`}
                                    </button>
                                  )}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {visible.map((l, idx) => (
                                    <span key={idx} className="rounded-[2px] bg-ink-well px-2 py-0.5 text-xs text-zinc-800 whitespace-nowrap">
                                      {l}
                                    </span>
                                  ))}
                                  {!isExpanded && frames.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandFrames(r.id)}
                                      className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-xs font-semibold text-ink-cobalt hover:bg-ink-cobalt-soft"
                                    >
                                      +{frames.length - 4} khung
                                    </button>
                                  )}
                                </div>
                                {r.note && <div className="mt-1 text-xs text-ink-muted">{r.note}</div>}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3.5 text-right align-middle font-mono text-base font-bold text-ink-cobalt tabular-nums whitespace-nowrap">
                          {r.framesCount}
                        </td>
                        <td className="px-4 py-3.5 align-middle text-[13px] whitespace-nowrap">
                          <div>
                            Lên máy: <strong className="font-mono">{r.productionDate}</strong>
                          </div>
                          <div className="mt-0.5 text-red-700">
                            Cần khung: <strong className="font-mono">{r.neededDate} {r.neededTime ?? ''}</strong>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                          {canManageSchedule ? (
                            <div className="inline-flex items-center gap-1.5">
                              <select
                                aria-label={`Chọn ngày căng cho ${r.styleCode}`}
                                value={draftDateByReq[r.id] || defaultDate}
                                onChange={(e) => setDraftDateByReq((p) => ({ ...p, [r.id]: e.target.value }))}
                                className="h-9 rounded-[2px] border border-ink-border bg-white px-2 font-mono text-xs"
                              >
                                {dayLoadSummaries.map((d) => (
                                  <option key={d.date} value={d.date}>
                                    {d.date} ({d.total}/{d.capacity})
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label={`Chọn ca căng cho ${r.styleCode}`}
                                value={draftShiftByReq[r.id] || 'CA_1'}
                                onChange={(e) => setDraftShiftByReq((p) => ({ ...p, [r.id]: e.target.value as ShiftType }))}
                                className="h-9 rounded-[2px] border border-ink-border bg-white px-2 text-xs"
                              >
                                <option value="CA_1">Ca 1</option>
                                <option value="CA_2">Ca 2</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => handleAssign(r.id, defaultDate)}
                                className="h-9 rounded-[2px] bg-ink-cobalt px-3.5 text-xs font-bold text-white transition-colors hover:bg-ink-cobalt-hover whitespace-nowrap"
                              >
                                Xếp lịch
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted">Chờ Tổ trưởng căng khung xếp</span>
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
              Ngày {currentDaySummary.date} vượt năng lực {currentDaySummary.over} khung ({currentDaySummary.total}/{currentDaySummary.capacity}). Có thể trả bớt phiếu mẫu về hàng chờ hoặc trao đổi Kế hoạch dời lịch in.
            </div>
          )}

          <section key={`day-${selectedDay}-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-[2px] border border-ink-border bg-white">
            {/* Mobile Stacked Cards (< md) */}
            <div className="divide-y divide-ink-border md:hidden">
              {dayList.length === 0 ? (
                <div className="p-6 text-center text-sm text-ink-muted">
                  <EmptyFrameIllustration compact />
                  Chưa có phiếu nào được xếp vào ngày {selectedDay}.
                </div>
              ) : (
                dayList.map((r) => {
                  const partialDoneCount = r.completedFrameIndices?.length ?? 0;
                  const isPartial = r.status !== 'DA_XONG' && partialDoneCount > 0;
                  return (
                  <div
                    key={r.id}
                    className={`p-4 space-y-2 border-l-2 ${
                      r.status === 'DA_XONG'
                        ? 'border-l-emerald-700 bg-emerald-50/30'
                        : isPartial
                          ? 'border-l-amber-500 bg-amber-50/30'
                          : 'border-l-ink-cobalt'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="shrink-0 rounded-[2px] bg-ink-well px-2 py-0.5 font-mono text-xs font-bold text-ink-charcoal">
                          {r.plannedShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}
                        </span>
                        {typeBadge(r.type)}
                        <span className="font-mono text-sm font-bold text-ink-charcoal break-all">{r.styleCode}</span>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-bold text-ink-charcoal tabular-nums">
                        {r.framesCount} khung
                      </span>
                    </div>

                    <div className="text-xs text-ink-muted">
                      {r.customer}, {r.poNumber}, {r.machine} · <strong>{r.groupSize}</strong>
                    </div>
                    {(() => {
                      const groups = getFramesByGroupSize(r);
                      const frames = getItemizedFrames(r);
                      const doneSet = new Set(r.completedFrameIndices ?? []);
                      const isExpanded = Boolean(expandedReqIds[r.id]);
                      const visible = isExpanded ? frames : frames.slice(0, 3);
                      return (
                        <div className="space-y-1.5">
                          {groups.length > 1 && (
                            <div className="space-y-1">
                              <div className="text-[11px] font-semibold text-zinc-600">
                                Chọn nhóm size để kiểm khung ({groups.length} nhóm):
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {groups.map((g) => {
                                  const gDone =
                                    r.status === 'DA_XONG'
                                      ? g.items.length
                                      : g.items.filter((item) => doneSet.has(item.globalIndex)).length;
                                  const gFull = gDone === g.items.length;
                                  const gPart = gDone > 0 && !gFull;
                                  return (
                                    <button
                                      key={g.key}
                                      type="button"
                                      onClick={() =>
                                        canManageSchedule && r.status !== 'DA_XONG'
                                          ? openConfirmModal(r, g.key)
                                          : toggleExpandFrames(r.id)
                                      }
                                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-[2px] border px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                                        gFull
                                          ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                          : gPart
                                            ? 'border-amber-400 bg-amber-100 text-amber-950'
                                            : 'border-ink-cobalt/40 bg-ink-cobalt-soft text-ink-cobalt'
                                      }`}
                                    >
                                      {gFull ? '✓ ' : ''}
                                      {g.label} ({gDone}/{g.items.length})
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-600">
                            <span>Danh sách khung ({frames.length} khung)</span>
                            {frames.length > 3 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandFrames(r.id)}
                                className="font-semibold text-ink-cobalt"
                              >
                                {isExpanded ? 'Thu gọn' : `Xem đủ ${frames.length} khung`}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {visible.map((f, idx) => {
                              const frameDone = r.status === 'DA_XONG' || doneSet.has(idx);
                              return (
                                <span
                                  key={idx}
                                  className={`max-w-full break-words rounded-[2px] px-1.5 py-0.5 text-[11px] ${
                                    frameDone
                                      ? 'bg-emerald-100 font-semibold text-emerald-900'
                                      : 'bg-ink-well text-zinc-800'
                                  }`}
                                >
                                  {frameDone ? '✓ ' : ''}
                                  {f}
                                </span>
                              );
                            })}
                            {!isExpanded && frames.length > 3 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandFrames(r.id)}
                                className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt"
                              >
                                +{frames.length - 3} khung
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {isPartial && (
                      <div className="flex items-start gap-1.5 rounded-[2px] border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-950">
                        <Warning size={14} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                        <span>
                          <strong>Khung chụp chưa xong, chưa xác nhận đủ khung</strong> (còn thiếu {r.framesCount - partialDoneCount} khung)
                          {r.partialNote ? ` - ${r.partialNote}` : ''}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {r.status === 'DA_XONG' ? (
                        <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-900">
                          <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đã xong ({r.completedAt})
                        </span>
                      ) : isPartial ? (
                        <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-1 text-xs font-bold text-amber-950">
                          <PauseCircle size={14} weight="fill" aria-hidden="true" /> Chưa đủ khung ({partialDoneCount}/{r.framesCount})
                        </span>
                      ) : (
                        <span className="rounded-[2px] bg-ink-cobalt-soft px-2 py-1 text-xs font-bold text-ink-cobalt">
                          Đã xếp
                        </span>
                      )}

                      {canManageSchedule && r.status !== 'DA_XONG' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openConfirmModal(r)}
                            className={`inline-flex min-h-[40px] items-center gap-1 rounded-[2px] px-3 py-1.5 text-xs font-bold text-white ${
                              isPartial ? 'bg-amber-600' : 'bg-emerald-700'
                            }`}
                          >
                            <ListChecks size={15} weight="bold" aria-hidden="true" />
                            {isPartial ? `Kiểm tiếp (${partialDoneCount}/${r.framesCount})` : 'Kiểm & xác nhận'}
                          </button>
                          <button
                            type="button"
                            onClick={() => unscheduleRequest(r.id)}
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700"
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

            {/* Desktop Table (md+) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                    <th className="px-4 py-3 whitespace-nowrap">Ca</th>
                    <th className="px-4 py-3 whitespace-nowrap">Mã hàng & máy in</th>
                    <th className="px-4 py-3">Group size & màu/lớp in</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Số khung</th>
                    <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {dayList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-ink-muted">
                        <EmptyFrameIllustration compact />
                        Chưa có phiếu nào được xếp vào ngày {selectedDay}.
                      </td>
                    </tr>
                  ) : (
                    dayList.map((r) => {
                      const partialDoneCount = r.completedFrameIndices?.length ?? 0;
                      const isPartial = r.status !== 'DA_XONG' && partialDoneCount > 0;
                      return (
                      <tr
                        key={r.id}
                        className={
                          r.status === 'DA_XONG'
                            ? 'bg-emerald-50/35'
                            : isPartial
                              ? 'bg-amber-50/35'
                              : 'hover:bg-ink-paper/50'
                        }
                      >
                        <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-ink-border bg-ink-paper px-2.5 py-1 font-mono text-xs font-bold text-ink-charcoal whitespace-nowrap">
                            <CalendarBlank size={14} aria-hidden="true" />
                            {r.plannedShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {r.urgent && (
                              <span className="rounded-[2px] bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">Khẩn</span>
                            )}
                            {typeBadge(r.type)}
                            <span className="font-mono text-sm font-bold text-ink-charcoal whitespace-nowrap">{r.styleCode}</span>
                            {r.orderCancelled && (
                              <span className="rounded-[2px] bg-zinc-700 px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">
                                Đơn đã hủy
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[13px] text-ink-muted">
                            {r.customer}, {r.poNumber}, {r.machine}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          {(() => {
                            const groups = getFramesByGroupSize(r);
                            const frames = getItemizedFrames(r);
                            const doneSet = new Set(r.completedFrameIndices ?? []);
                            const isExpanded = Boolean(expandedReqIds[r.id]);
                            const visible = isExpanded ? frames : frames.slice(0, 3);
                            return (
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[13px] font-bold text-ink-charcoal">{r.groupSize}</span>
                                  {frames.length > 3 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandFrames(r.id)}
                                      className="text-xs font-semibold text-ink-cobalt hover:underline"
                                    >
                                      {isExpanded ? 'Thu gọn' : `Xem đủ ${frames.length} khung`}
                                    </button>
                                  )}
                                </div>
                                {groups.length > 1 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {groups.map((g) => {
                                      const gDone =
                                        r.status === 'DA_XONG'
                                          ? g.items.length
                                          : g.items.filter((item) => doneSet.has(item.globalIndex)).length;
                                      const gFull = gDone === g.items.length;
                                      const gPart = gDone > 0 && !gFull;
                                      return (
                                        <button
                                          key={g.key}
                                          type="button"
                                          onClick={() =>
                                            canManageSchedule && r.status !== 'DA_XONG'
                                              ? openConfirmModal(r, g.key)
                                              : toggleExpandFrames(r.id)
                                          }
                                          title={
                                            canManageSchedule && r.status !== 'DA_XONG'
                                              ? `Mở kiểm bộ khung riêng của ${g.label}`
                                              : undefined
                                          }
                                          className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-xs font-bold transition-colors ${
                                            gFull
                                              ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                              : gPart
                                                ? 'border-amber-400 bg-amber-100 text-amber-950'
                                                : 'border-ink-cobalt/40 bg-ink-cobalt-soft text-ink-cobalt hover:bg-blue-100'
                                          }`}
                                        >
                                          {gFull ? '✓ ' : ''}
                                          {g.label} ({gDone}/{g.items.length})
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {visible.map((f, i) => {
                                    const frameDone = r.status === 'DA_XONG' || doneSet.has(i);
                                    return (
                                      <span
                                        key={i}
                                        className={`rounded-[2px] px-1.5 py-0.5 text-xs ${
                                          frameDone
                                            ? 'bg-emerald-100 font-semibold text-emerald-900'
                                            : 'bg-ink-well text-zinc-800'
                                        }`}
                                      >
                                        {frameDone ? '✓ ' : ''}
                                        {f}
                                      </span>
                                    );
                                  })}
                                  {!isExpanded && frames.length > 3 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandFrames(r.id)}
                                      className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-xs font-semibold text-ink-cobalt hover:bg-ink-cobalt-soft"
                                    >
                                      +{frames.length - 3} khung
                                    </button>
                                  )}
                                </div>
                                {isPartial && (
                                  <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-[2px] border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-950">
                                    <Warning size={14} weight="fill" className="shrink-0 text-amber-700" aria-hidden="true" />
                                    <span>
                                      Khung chụp chưa xong, chưa xác nhận đủ khung (còn thiếu {r.framesCount - partialDoneCount} khung)
                                      {r.partialNote ? ` - ${r.partialNote}` : ''}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3.5 text-right align-middle font-mono text-base font-bold text-ink-charcoal tabular-nums whitespace-nowrap">
                          {r.framesCount}
                        </td>
                        <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                          {r.status === 'DA_XONG' ? (
                            <span className="inline-flex items-center gap-1.5 rounded-[2px] bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-900 whitespace-nowrap">
                              <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đã xong ({r.completedAt})
                            </span>
                          ) : isPartial ? (
                            <span className="inline-flex items-center gap-1.5 rounded-[2px] bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-950 whitespace-nowrap">
                              <PauseCircle size={14} weight="fill" aria-hidden="true" /> Chưa đủ khung ({partialDoneCount}/{r.framesCount})
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-[2px] bg-ink-cobalt-soft px-2.5 py-1 text-xs font-bold text-ink-cobalt whitespace-nowrap">
                              Đã xếp
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                          {canManageSchedule && r.status !== 'DA_XONG' && (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openConfirmModal(r)}
                                className={`inline-flex h-9 items-center gap-1.5 rounded-[2px] px-3 text-xs font-bold text-white transition-colors whitespace-nowrap ${
                                  isPartial
                                    ? 'bg-amber-600 hover:bg-amber-700'
                                    : 'bg-emerald-700 hover:bg-emerald-800'
                                }`}
                              >
                                <ListChecks size={15} weight="bold" aria-hidden="true" />
                                {isPartial ? `Kiểm tiếp (${partialDoneCount}/${r.framesCount})` : 'Kiểm & xác nhận'}
                              </button>
                              <button
                                type="button"
                                onClick={() => unscheduleRequest(r.id)}
                                title="Trả về hàng chờ xếp để chuyển ngày khác"
                                className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-ink-border bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-ink-well whitespace-nowrap"
                              >
                                <ArrowUUpLeft size={14} aria-hidden="true" /> Đổi lịch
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

      {/* Frame Checklist Confirmation Modal for Screen Room Lead */}
      {confirmingReq && (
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
              <div>
                <h2 id="confirm-frames-title" className="flex items-center gap-2 text-sm font-bold">
                  <FeatureIcon name="inspection" size="section" />
                  Kiểm & xác nhận từng khung ({confirmingReq.styleCode})
                </h2>
                <p className="mt-0.5 text-xs text-slate-300">
                  {confirmingReq.customer} · {confirmingReq.machine} · Tổng{' '}
                  <strong className="font-mono text-sky-400">{confirmingReq.framesCount} khung</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp xác nhận"
                onClick={() => setConfirmingReq(null)}
                className="rounded-[2px] p-1.5 text-slate-400 hover:bg-tech-surface hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {confirmGroups.length > 1 && (
              <div className="border-b border-ink-border bg-slate-50 px-4 py-2.5">
                <div className="mb-1.5 text-[11px] font-semibold text-zinc-600">
                  Chọn nhóm size của mã {confirmingReq.styleCode} ({confirmGroups.length} nhóm - mỗi nhóm có bộ khung riêng):
                </div>
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Chọn nhóm size">
                  {confirmGroups.map((g) => {
                    const gDone = g.items.filter((item) => Boolean(checkedFrames[item.globalIndex])).length;
                    const gFull = gDone === g.items.length;
                    const gPart = gDone > 0 && !gFull;
                    const isActive = activeConfirmGroup?.key === g.key;
                    return (
                      <button
                        key={g.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveConfirmGroupKey(g.key)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[2px] border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                          isActive
                            ? 'border-ink-cobalt bg-ink-cobalt text-white'
                            : gFull
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                              : gPart
                                ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                                : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                        }`}
                      >
                        <span>{g.label}</span>
                        <span
                          className={`rounded-[2px] px-1.5 py-0.5 text-[11px] tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : gFull
                                ? 'bg-emerald-200/80 text-emerald-950'
                                : gPart
                                  ? 'bg-amber-200/80 text-amber-950'
                                  : 'bg-ink-well text-zinc-700'
                          }`}
                        >
                          {gFull ? '✓ ' : ''}
                          {gDone}/{g.items.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2.5 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-ink-charcoal">
                  {confirmGroups.length > 1 && activeConfirmGroup ? `Bộ ${activeConfirmGroup.label}: ` : 'Đã kiểm: '}
                  <strong className="font-mono text-ink-cobalt tabular-nums">
                    {activeGroupCheckedCount}/{activeConfirmGroup?.items.length ?? 0}
                  </strong>{' '}
                  khung
                </span>
                {confirmGroups.length > 1 && (
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    (Tổng mã: {checkedCount}/{totalConfirmFrames})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={toggleActiveGroupFrames}
                className="font-semibold text-ink-cobalt hover:underline"
              >
                {activeGroupAllChecked
                  ? confirmGroups.length > 1 && activeConfirmGroup
                    ? `Bỏ chọn ${activeConfirmGroup.label}`
                    : 'Bỏ chọn tất cả'
                  : confirmGroups.length > 1 && activeConfirmGroup
                    ? `Chọn đủ ${activeConfirmGroup.label} (${activeConfirmGroup.items.length} khung)`
                    : `Chọn tất cả (${totalConfirmFrames} khung)`}
              </button>
            </div>

            <div className="max-h-[40vh] divide-y divide-zinc-200 overflow-y-auto">
              {(activeConfirmGroup?.items ?? []).map((item, localIdx) => {
                const isChecked = Boolean(checkedFrames[item.globalIndex]);
                return (
                  <button
                    key={item.globalIndex}
                    type="button"
                    aria-pressed={isChecked}
                    onClick={() =>
                      setCheckedFrames((prev) => ({
                        ...prev,
                        [item.globalIndex]: !prev[item.globalIndex],
                      }))
                    }
                    className={`flex min-h-[46px] w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      isChecked ? 'bg-emerald-50/70 text-emerald-950' : 'bg-white text-ink-charcoal hover:bg-ink-paper'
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
                    <span className={`flex-1 text-[13px] ${isChecked ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </span>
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
                onClick={() => setConfirmingReq(null)}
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
