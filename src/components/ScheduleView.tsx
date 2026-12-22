import { StatusTile } from './StatusTile';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileXls,
  Lightning,
  CheckCircle,
  Warning,
  MagnifyingGlass,
  ArrowUUpLeft,
  LockKeyOpen,
  ListChecks,
  X,
  CheckSquare,
  Square,
  PauseCircle,
  WarningCircle,
  Plus,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { RegisterFramePicker, RegisterFrameTag } from './RegisterFramePicker';
import {
  formatVnDateFull,
  getMachineTechnology,
  ROLES,
  TODAY,
} from '../data/seedData';
import { PrepRequest, WorkOrderType } from '../types/khungban';
import { exportScheduleToExcel } from '../utils/excelUtils';
import { FeatureIcon } from './FeatureIcon';
import { PageHeader } from './PageHeader';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import { KehoachMachineSchedule } from './KehoachMachineSchedule';
import { PlannedFramesPanels } from './PlannedFramesPanel';
import { EmptyFrameIllustration } from './ScreenMotif';
import { MachineFilterBar, matchesMachineSelection } from './MachineFilterBar';
import { getPermissions } from '../auth/permissions';
import { useFocusTrap } from '../motion/motionTokens';
import { getPrepPriority } from '../utils/prepSchedule';
import { stampIsoDate } from '../utils/demandScope';
import {
  getFramesByGroupSize,
  getItemizedFrames,
  getRepresentativeSharedRequest,
  groupRequestsByStyle,
  type StyleRequestGroup,
} from '../utils/scheduleGrouping';
import { extractChecklistFromKhungResponse, fetchKhungByRef, findKehoachAssignmentsForStyle, formatKehoachSizeSummary, getFrameApprovalVersion, getKehoachPlannedMachineLabel, getKehoachTechnology, isRequestListedOnDay, kehoachRequestDays, sortSizesNaturally } from '../services/kehoachApi';

/** Lệnh API chưa có mã khung: chưa biết bộ khung nào, chỉ đối chiếu file Phòng Bảng theo màu. */
function NoFrameCodeNote() {
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"
      title="API Kế hoạch chưa gắn mã khung cho hình in của lệnh này. Đã chụp hay chưa lấy theo file Phòng Bảng (tô xanh theo màu)."
    >
      <WarningCircle size={14} weight="fill" aria-hidden="true" />
      Không có mã khung
    </span>
  );
}

const COLORS_PREVIEW = 3;

interface ScheduleViewProps {
  onOpenAdHoc?: () => void;
}

export const ScheduleView: React.FC<ScheduleViewProps> = () => {
  const {
    currentRole,
    requests,
    kehoachAssignments,
    realtimeSync,
    days,
    dayLoadSummaries,
    scheduleRequest,
    unscheduleRequest,
    savePartialProgress,
    addExtraShotFrame,
    removeExtraShotFrame,
    markRequestDone,
    reopenRequest,
    enrichRequestChecklist,
  } = useKhungBan();

  const [viewMode, setViewMode] = useState<'WAITING' | 'BY_DAY'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'waiting' ? 'WAITING' : 'BY_DAY';
  });
  const [showBacklog, setShowBacklog] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const paramDay = new URLSearchParams(window.location.search).get('day');
    if (paramDay === 'WEEK') return 'WEEK';
    if (paramDay && days.some((d) => d.date === paramDay)) return paramDay;
    return 'WEEK';
  });
  const [typeFilter, setTypeFilter] = useState<'ALL' | WorkOrderType>(() => {
    const t = new URLSearchParams(window.location.search).get('type');
    return t === 'SAN_XUAT' || t === 'MAU' || t === 'AD_HOC' ? t : 'ALL';
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (viewMode === 'WAITING') {
      params.set('tab', 'waiting');
      params.delete('day');
    } else {
      params.delete('tab');
      params.set('day', selectedDay);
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
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [machineFilter, setMachineFilter] = useState<string>('ALL');
  const hasActiveFilters = Boolean(search.trim() || typeFilter !== 'ALL' || techFilter !== 'ALL' || machineFilter !== 'ALL');
  const clearAllFilters = () => {
    setSearch('');
    setTypeFilter('ALL');
    setTechFilter('ALL');
    setMachineFilter('ALL');
  };
  const [draftDateByReq, setDraftDateByReq] = useState<Record<string, string>>({});
  const [alertMsg, setAlertMsg] = useState<{ type: 'error' | 'warning' | 'success'; text: string } | null>(null);
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});
  const [confirmingGroup, setConfirmingGroup] = useState<StyleRequestGroup | null>(null);
  const [selectedConfirmSize, setSelectedConfirmSize] = useState<string>('ALL');
  const [enrichingChecklist, setEnrichingChecklist] = useState(false);
  const [mergedPrintLabel, setMergedPrintLabel] = useState<string | null>(null);
  const [frameList, setFrameList] = useState<{ group?: StyleRequestGroup; ref: string } | null>(null);
  const [checkedFrames, setCheckedFrames] = useState<Record<string, boolean>>({});
  const [partialNote, setPartialNote] = useState('');
  const [partialNoteInitial, setPartialNoteInitial] = useState('');
  const [extraCode, setExtraCode] = useState('');
  const [extraNote, setExtraNote] = useState('');
  const confirmModalRef = useRef<HTMLDivElement | null>(null);

  const closeApproval = useCallback(() => {
    setConfirmingGroup(null);
    setMergedPrintLabel(null);
    setEnrichingChecklist(false);
  }, []);
  useFocusTrap(Boolean(confirmingGroup), confirmModalRef, closeApproval);
  const closeFrameList = useCallback(() => setFrameList(null), []);
  const searchedAssignments = useMemo(() => findKehoachAssignmentsForStyle(kehoachAssignments, search), [kehoachAssignments, search]);
  const frameListGroup = frameList?.group;
  const [openColorGroups, setOpenColorGroups] = useState<Set<string>>(() => new Set());

  const assignmentsIndex = useMemo(() => {
    const byReqId = new Map<string, typeof kehoachAssignments>();
    for (const a of kehoachAssignments) {
      if (!a.requestId) continue;
      const list = byReqId.get(a.requestId);
      if (list) list.push(a); else byReqId.set(a.requestId, [a]);
    }
    const byStyle = new Map<string, typeof kehoachAssignments>();
    const getByStyle = (code: string) => {
      let hit = byStyle.get(code);
      if (!hit) {
        hit = findKehoachAssignmentsForStyle(kehoachAssignments, code);
        byStyle.set(code, hit);
      }
      return hit;
    };
    return { byReqId, getByStyle };
  }, [kehoachAssignments]);

  /**
   * Mã màu cần chụp của một nhóm, lấy từ lệnh in API: màu nằm trong trường model của lệnh, gắn với hình in (TLKT).
   * Mỗi màu một TLKT nên số khung tính riêng theo mã khung × hình in; chỉ tính hình in có lệnh chạy.
   */
  const groupColors = (group: StyleRequestGroup) => {
    let list = group.requests.flatMap((r) => assignmentsIndex.byReqId.get(r.id) ?? []);
    if (!list.length) {
      const tech = getKehoachTechnology(group.machineTech);
      list = group.styleCodes
        .flatMap((code) => assignmentsIndex.getByStyle(code))
        .filter((a) => !tech || a.technology === tech);
    }
    const names = new Map<string, string>();
    for (const a of list) for (const m of a.models ?? []) if (m.name && !names.has(m.model)) names.set(m.model, m.name);
    const byColor = new Map<string, { days: Set<string>; machines: Set<string>; prints: Set<string>; sets: Map<string, number> }>();
    const add = (color: string, a: (typeof list)[number], print?: { printId: number; print: string; soKhung: number | null }) => {
      const c = byColor.get(color) ?? { days: new Set<string>(), machines: new Set<string>(), prints: new Set<string>(), sets: new Map<string, number>() };
      c.days.add(a.day);
      if (a.machine) c.machines.add(a.machine);
      if (print) {
        c.prints.add(`${print.print} #${print.printId}`);
        // Một màu một bộ khung trên mỗi mã khung, dù có nhiều hình in cùng màu.
        if (!c.sets.has(a.frameCode ?? '')) c.sets.set(a.frameCode ?? '', print.soKhung ?? 0);
      }
      byColor.set(color, c);
    };
    for (const a of list) {
      const running = (a.printGroups ?? []).filter((pg) => !a.jobPrintIds?.length || a.jobPrintIds.includes(pg.printId));
      const withColor = running.filter((pg) => pg.colors?.length);
      if (withColor.length) withColor.forEach((pg) => pg.colors!.forEach((color) => add(color, a, pg)));
      else (a.models ?? []).forEach((m) => add(m.model, a));
    }
    return Array.from(byColor.entries()).map(([color, c]) => ({
      color,
      name: names.get(color) ?? null,
      days: Array.from(c.days).sort(),
      machines: Array.from(c.machines).sort(),
      prints: Array.from(c.prints),
      frames: Array.from(c.sets.values()).reduce((s, n) => s + n, 0),
    })).sort((x, y) => (x.days[0] ?? '').localeCompare(y.days[0] ?? '') || x.color.localeCompare(y.color));
  };

  const renderColors = (group: StyleRequestGroup) => {
    const colors = groupColors(group);
    if (!colors.length) return null;
    const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    const open = openColorGroups.has(group.key);
    const shown = open ? colors : colors.slice(0, COLORS_PREVIEW);
    return (
      <p className="mt-1 text-xs leading-5 text-ink-muted">
        <span className="font-medium">Màu: </span>
        {shown.map((c, i) => (
          <span
            key={c.color}
            title={`Màu ${c.color}${c.name ? ` (${c.name})` : ''}${c.prints.length ? ` · Hình in ${c.prints.join(', ')}` : ''}${c.frames ? ` · ${c.frames} khung theo API` : ''} · lên máy ${c.days.map(dm).join(', ')}${c.machines.length ? ` (${c.machines.join(', ')})` : ''}`}
            className="tabular-nums"
          >
            {i > 0 && ', '}
            <span className="font-medium text-ink-charcoal">{c.color}{c.name ? ` ${c.name}` : ''}</span>
            {` (${c.days.map(dm).join(', ')}${c.frames ? ` · ${c.frames} khung` : ''})`}
          </span>
        ))}
        {colors.length > COLORS_PREVIEW && (
          <button
            type="button"
            onClick={() => setOpenColorGroups((prev) => {
              const next = new Set(prev);
              if (next.has(group.key)) next.delete(group.key); else next.add(group.key);
              return next;
            })}
            className="ml-1 font-medium text-ink-cobalt hover:underline"
          >
            {open ? 'Thu gọn' : `+${colors.length - COLORS_PREVIEW} màu`}
          </button>
        )}
      </p>
    );
  };

  const renderSeasonBadge = (group: StyleRequestGroup) => {
    const seasons = Array.from(
      new Set(group.requests.map((r) => r.kehoachSeason?.trim()).filter((s): s is string => Boolean(s)))
    ).sort();
    if (seasons.length === 0) return null;
    return (
      <span
        title={`Mùa ${seasons.join(', ')}`}
        className="whitespace-nowrap rounded-md border border-ink-border bg-ink-paper px-1.5 py-0.5 text-xs font-medium text-ink-charcoal"
      >
        {seasons.join(', ')}
      </span>
    );
  };

  /** Hiển thị người và thời gian xác nhận (đã xong hoặc xác nhận tạm) trên thẻ, bảng và popup duyệt. */
  const renderConfirmationMeta = (group: StyleRequestGroup) => {
    const doneReqs = group.requests.filter((r) => r.status === 'DA_XONG' && (r.completedBy || r.completedAt));
    if (doneReqs.length > 0 && group.doneFrames >= group.totalFrames && group.totalFrames > 0) {
      const by = Array.from(new Set(doneReqs.map((r) => r.completedBy).filter(Boolean))).join(', ');
      const at = doneReqs.map((r) => r.completedAt).filter(Boolean).sort().reverse()[0];
      return (
        <p className="mt-0.5 text-xs text-emerald-800">
          Xác nhận xong: <strong className="font-medium">{by || '—'}</strong>
          {at ? <span className="tabular-nums"> · {at}</span> : null}
        </p>
      );
    }
    const partialReqs = group.requests.filter((r) => r.status !== 'DA_XONG' && (r.partialUpdatedBy || r.partialUpdatedAt));
    if (partialReqs.length > 0) {
      const by = Array.from(new Set(partialReqs.map((r) => r.partialUpdatedBy).filter(Boolean))).join(', ');
      const at = partialReqs.map((r) => r.partialUpdatedAt).filter(Boolean).sort().reverse()[0];
      return (
        <p className="mt-0.5 text-xs text-amber-900">
          Xác nhận tạm: <strong className="font-medium">{by || '—'}</strong>
          {at ? <span className="tabular-nums"> · {at}</span> : null}
        </p>
      );
    }
    return null;
  };

  /** Phiếu có khung bị bỏ tích sau khi đã duyệt: khung đó tính lại là chưa chụp. */
  const renderEditedBadge = (group: StyleRequestGroup) => {
    const edited = group.requests.filter((r) => r.screenEditedAt);
    if (!edited.length) return null;
    const pending = group.requests.reduce((sum, r) => sum + (r.status === 'DA_XONG' ? 0 : r.framesCount - (r.completedFrameIndices?.length ?? 0)), 0);
    const who = edited.map((r) => `${r.screenEditedBy ?? 'Không rõ'} lúc ${r.screenEditedAt}`).join('; ');
    return (
      <span
        title={`Đã chỉnh sửa duyệt: ${who}. Khung bỏ tích tính là chưa chụp, hệ thống không tự tích lại theo file Phòng Bảng.`}
        className="rounded-lg border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-950"
      >
        Đã chỉnh sửa{pending > 0 ? ` · ${pending} khung chưa chụp` : ''}
      </span>
    );
  };

  const renderStyleCode = (group: StyleRequestGroup) => {
    const isExpanded = Boolean(expandedReqIds[`styles::${group.key}`]);
    const visibleCodes = isExpanded ? group.styleCodes : group.styleCodes.slice(0, 4);
    const hiddenCount = group.styleCodes.length - visibleCodes.length;
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        {visibleCodes.map((code, idx) => (
          <React.Fragment key={code}>
            {idx > 0 && <span className="text-ink-muted">/</span>}
            <button
              type="button"
              aria-label={`Xem danh sách khung mã ${code}`}
              aria-haspopup="dialog"
              onClick={() => setFrameList({ group, ref: code })}
              className="max-w-full break-all text-left tabular-nums text-sm font-semibold text-ink-cobalt underline decoration-ink-cobalt/35 underline-offset-2 hover:decoration-ink-cobalt"
            >
              {code}
            </button>
          </React.Fragment>
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => toggleExpandFrames(`styles::${group.key}`)}
            className="rounded-md bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt hover:bg-ink-cobalt-soft"
          >
            +{hiddenCount} mã
          </button>
        )}
        {isExpanded && group.styleCodes.length > 4 && (
          <button
            type="button"
            onClick={() => toggleExpandFrames(`styles::${group.key}`)}
            className="text-xs font-medium text-ink-muted hover:underline"
          >
            Thu gọn
          </button>
        )}
        {group.styleCodes.length > 1 && (
          <span className="rounded-md bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt">
            Chung khung ({group.styleCodes.length} mã)
          </span>
        )}
        {group.sizeVariants.length > 1 && (
          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950">
            {group.sizeVariants.length} size
          </span>
        )}
      </span>
    );
  };

  const toggleExpandFrames = (reqId: string) => {
    setExpandedReqIds((prev) => ({ ...prev, [reqId]: !prev[reqId] }));
  };

  interface ModalFrameItem {
    key: string;
    reqId: string;
    reqStatus: PrepRequest['status'];
    globalIndex: number;
    label: string;
    /** Tiêu đề nhóm (mã khung · màu · hình in) để chia mục trong hộp duyệt. */
    section?: string;
  }

  // Approval happens on the system; API only pulls data, never blocks approval of loaded requests.
  const approvalUnavailable = (req: PrepRequest) => req.framesCount <= 0;

  const buildGroupModalItems = (group: StyleRequestGroup, sizeFilter = 'ALL'): ModalFrameItem[] => {
    const items: ModalFrameItem[] = [];
    if (group.sizeVariants.length > 1) {
      const targetVariants = sizeFilter === 'ALL'
        ? group.sizeVariants
        : group.sizeVariants.filter((v) => v.frameCode === sizeFilter);
      for (const variant of targetVariants) {
        const activeReqs = variant.requests.filter((req) => !req.orderCancelled && !approvalUnavailable(req));
        if (!activeReqs.length) continue;
        const rep = getRepresentativeSharedRequest(activeReqs);
        const subGroups = getFramesByGroupSize(rep);
        for (const sg of subGroups) {
          for (const frame of sg.items) {
            items.push({
              key: `${rep.id}::${frame.globalIndex}`,
              reqId: rep.id,
              reqStatus: rep.status,
              globalIndex: frame.globalIndex,
              label: frame.label,
              section: sg.label === rep.groupSize ? variant.sizeTag : `${variant.sizeTag} · ${sg.label.slice(rep.groupSize.length + 3)}`,
            });
          }
        }
      }
      return items;
    }
    const activeReqs = group.requests.filter((req) => !req.orderCancelled && !approvalUnavailable(req));
    // For shared code khung groups (multiple REFs using 1 physical frame set), show the physical frames ONCE.
    const sourceReqs = group.sharedFrameCode && activeReqs.length > 1
      ? [getRepresentativeSharedRequest(activeReqs)]
      : activeReqs;
    for (const req of sourceReqs) {
      const subGroups = getFramesByGroupSize(req);
      for (const sg of subGroups) {
        for (const frame of sg.items) {
          items.push({
            key: `${req.id}::${frame.globalIndex}`,
            reqId: req.id,
            reqStatus: req.status,
            globalIndex: frame.globalIndex,
            label: frame.label,
            section: sg.label,
          });
        }
      }
    }
    return items;
  };

  const openConfirmGroupModal = (group: StyleRequestGroup, initialSize = 'ALL') => {
    const defaultSize =
      initialSize !== 'ALL'
        ? initialSize
        : group.sizeVariants.length > 1
          ? (group.sizeVariants.find((v) => v.doneFrames < v.totalFrames)?.frameCode ?? group.sizeVariants[0].frameCode)
          : 'ALL';
    setSelectedConfirmSize(defaultSize);
    const items = buildGroupModalItems(group, 'ALL');
    setConfirmingGroup(group);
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
    setPartialNoteInitial(firstNote);
    setMergedPrintLabel(null);

    // Auto-enrich fallback items (e.g. merged-print frames like 347853 ORBIT+TRIBORD AQUA where khung-can-chup returns soKhung=null)
    const fallbackReqs = group.requests.filter(
      (r) => !r.orderCancelled && r.status !== 'DA_XONG' && r.frameApprovalKeys?.some((k) => k.startsWith('KCC-FALLBACK:'))
    );
    const tech = getKehoachTechnology(group.machineTech);
    if (fallbackReqs.length > 0 && tech) {
      setEnrichingChecklist(true);
      const season = fallbackReqs[0]?.kehoachSeason;
      const frameCode = fallbackReqs[0]?.groupSize;
      const colorDays = fallbackReqs[0]?.kehoachColorDays ?? {};
      const colors = Object.keys(colorDays).sort((a, b) => colorDays[a].localeCompare(colorDays[b]));
      void fetchKhungByRef(group.styleCode, season)
        .then((resp) => {
          const enriched = extractChecklistFromKhungResponse(resp, tech, season, frameCode, colors);
          if (!enriched) return;
          const patch = {
            framesCount: enriched.keys.length,
            selectedLayers: enriched.labels,
            frameApprovalKeys: enriched.keys,
            artworkCode: enriched.printName,
            kehoachChecklistFrom: `khung-ref:v2:${enriched.printId}`,
          };
          const fallbackIds = fallbackReqs.map((r) => r.id);
          enrichRequestChecklist(fallbackIds, patch);
          if (enriched.isMergedPrint) {
            setMergedPrintLabel(enriched.printName);
          }
          const idSet = new Set(fallbackIds);
          setConfirmingGroup((prev) => {
            if (!prev || prev.key !== group.key) return prev;
            const nextReqs = prev.requests.map((r) => (idSet.has(r.id) ? { ...r, ...patch } : r));
            return {
              ...prev,
              requests: nextReqs,
              totalFrames: prev.sharedFrameCode ? patch.framesCount : nextReqs.reduce((s, r) => s + r.framesCount, 0),
            };
          });
        })
        .catch(() => {
          // Keep fallback checklist if /khung lookup fails
        })
        .finally(() => setEnrichingChecklist(false));
    }
  };

  const modalAllItems = confirmingGroup ? buildGroupModalItems(confirmingGroup, selectedConfirmSize) : [];
  const totalConfirmFrames = modalAllItems.length;
  const checkedCount = modalAllItems.filter((it) => Boolean(checkedFrames[it.key])).length;
  const scopedConfirmRequests = confirmingGroup
    ? confirmingGroup.sizeVariants.length > 1 && selectedConfirmSize !== 'ALL'
      ? confirmingGroup.sizeVariants.find((v) => v.frameCode === selectedConfirmSize)?.requests ?? []
      : confirmingGroup.requests
    : [];
  const missingChecklists = scopedConfirmRequests.filter((req) =>
    !req.orderCancelled && req.status !== 'DA_XONG' && approvalUnavailable(req));
  const editableRequests = scopedConfirmRequests.filter((req) =>
    !req.orderCancelled && req.status !== 'DA_XONG' && !approvalUnavailable(req));
  const allFramesChecked = totalConfirmFrames > 0 && checkedCount === totalConfirmFrames && missingChecklists.length === 0;
  const allAvailableChecked = totalConfirmFrames > 0 && checkedCount === totalConfirmFrames;
  // Khung dùng để chốt "Hoàn tất thực tế" cho từng phiếu chưa xong: khung của chính phiếu, hoặc của phiếu đại diện
  // (nhóm dùng chung bộ khung / cùng size) khi hộp duyệt chỉ hiện khung của phiếu đại diện.
  const actualSourceItems = (req: PrepRequest): ModalFrameItem[] => {
    const own = modalAllItems.filter((it) => it.reqId === req.id);
    if (own.length || !confirmingGroup) return own;
    const variant = confirmingGroup.sizeVariants.length > 1
      ? confirmingGroup.sizeVariants.find((v) => v.requests.some((r) => r.id === req.id))
      : undefined;
    const peerIds = new Set((variant?.requests ?? (confirmingGroup.sharedFrameCode ? confirmingGroup.requests : [])).map((r) => r.id));
    return modalAllItems.filter((it) => peerIds.has(it.reqId));
  };
  const actualCheckedCount = new Set(
    editableRequests.flatMap((req) => actualSourceItems(req).filter((it) => Boolean(checkedFrames[it.key])).map((it) => it.key))
  ).size;
  const canSavePartial = editableRequests.length > 0 && (checkedCount > 0 ||
    editableRequests.some((req) => (req.completedFrameIndices?.length ?? 0) > 0));

  const toggleAllModalFrames = () => {
    setCheckedFrames((prev) => {
      const next = { ...prev };
      modalAllItems.forEach((item) => {
        if (item.reqStatus === 'DA_XONG') return;
        next[item.key] = !allAvailableChecked;
      });
      return next;
    });
  };

  const checkCurrentApproval = () => {
    const stillCurrent = editableRequests.every((expected) => {
      const current = requests.find((req) => req.id === expected.id);
      return current && !current.orderCancelled && current.status === expected.status &&
        getFrameApprovalVersion(current) === getFrameApprovalVersion(expected) &&
        JSON.stringify(current.completedFrameIndices ?? []) === JSON.stringify(expected.completedFrameIndices ?? []);
    });
    if (!stillCurrent) {
      setAlertMsg({ type: 'warning', text: 'Danh sách hoặc tiến độ duyệt khung vừa cập nhật. Mở lại checklist để kiểm tra bản mới nhất.' });
      closeApproval();
    }
    return stillCurrent;
  };

  const handleSavePartial = () => {
    if (!confirmingGroup || !canSavePartial || allFramesChecked || !checkCurrentApproval()) return;
    let completedReqs = 0;
    const isSharedGroup = Boolean(confirmingGroup.sharedFrameCode && confirmingGroup.requests.length > 1);
    const sharedCheckedIdx = isSharedGroup
      ? modalAllItems.filter((it) => Boolean(checkedFrames[it.key])).map((it) => it.globalIndex)
      : [];
    for (const req of editableRequests) {
      const reqItems = isSharedGroup ? modalAllItems : modalAllItems.filter((it) => it.reqId === req.id);
      const checkedIdx = isSharedGroup
        ? sharedCheckedIdx.filter((idx) => idx < req.framesCount)
        : reqItems.filter((it) => Boolean(checkedFrames[it.key])).map((it) => it.globalIndex);
      if (checkedIdx.length === reqItems.length && reqItems.length > 0) {
        markRequestDone(req.id, getFrameApprovalVersion(req));
        completedReqs += 1;
      } else if (checkedIdx.length > 0 || (req.completedFrameIndices?.length ?? 0) > 0) {
        savePartialProgress(req.id, checkedIdx, partialNote, getFrameApprovalVersion(req));
      }
    }
    const remaining = Math.max(0, totalConfirmFrames - checkedCount);
    const missing = missingChecklists.length ? ` ${missingChecklists.length} bộ khung chưa có danh sách chi tiết.` : '';
    setAlertMsg({
      type: 'warning',
      text: `Xác nhận tạm ${confirmingGroup.sharedFrameCode || confirmingGroup.styleCode}: đã duyệt ${checkedCount}/${totalConfirmFrames} khung${completedReqs > 0 ? ` (${completedReqs} bộ rập xong)` : ''}. Còn ${remaining} khung trong danh sách.${missing}${partialNote.trim() ? ` Lý do: ${partialNote.trim()}.` : ''}`,
    });
    closeApproval();
  };

  // Phiếu đã xong mà bị bỏ tích khung nào thì mở lại (sửa duyệt).
  const editedDoneRequests = scopedConfirmRequests.filter((req) => req.status === 'DA_XONG' && !req.orderCancelled &&
    modalAllItems.some((it) => it.reqId === req.id && !checkedFrames[it.key]));
  const handleSaveDoneEdits = () => {
    if (!confirmingGroup || editedDoneRequests.length === 0) return;
    for (const req of editedDoneRequests) {
      const keep = modalAllItems.filter((it) => it.reqId === req.id && checkedFrames[it.key]).map((it) => it.globalIndex);
      reopenRequest(req.id, keep);
    }
    setAlertMsg({
      type: 'warning',
      text: `Đã sửa duyệt ${confirmingGroup.sharedFrameCode || confirmingGroup.styleCode}: mở lại ${editedDoneRequests.length} bộ khung. Hệ thống sẽ không tự tích lại theo file Phòng Bảng cho các bộ này.`,
    });
    closeApproval();
  };

  const handleConfirmActualComplete = () => {
    if (!confirmingGroup || actualCheckedCount <= 0 || allFramesChecked || !editableRequests.length || !checkCurrentApproval()) return;
    const indicesById: Record<string, number[]> = {};
    for (const req of editableRequests) {
      indicesById[req.id] = actualSourceItems(req)
        .filter((it) => Boolean(checkedFrames[it.key]) && it.globalIndex < req.framesCount)
        .map((it) => it.globalIndex);
    }
    const toFinish = editableRequests.filter((req) => indicesById[req.id].length > 0);
    const skipped = editableRequests.length - toFinish.length;
    // Lý do chỉ lấy khi người dùng tự nhập, không lấy ghi chú tạm cũ đã điền sẵn khi mở hộp duyệt.
    const note = partialNote.trim();
    const actualNote = note && note !== partialNoteInitial.trim() ? note : undefined;
    for (const req of toFinish) {
      markRequestDone(req.id, getFrameApprovalVersion(req), {
        checkedIndices: indicesById[req.id],
        siblingIndices: indicesById,
        actualNote,
      });
    }
    const label = confirmingGroup.styleCodes.length > 1
      ? `${confirmingGroup.sharedFrameCode} (${confirmingGroup.styleCodes.length} mã dùng chung)`
      : `mã ${confirmingGroup.styleCode}`;
    setAlertMsg({
      type: skipped > 0 ? 'warning' : 'success',
      text: `Đã xác nhận hoàn tất thực tế ${actualCheckedCount} khung cho ${label} (API ghi ${totalConfirmFrames} khung).` +
        (skipped > 0 ? ` ${skipped} phiếu chưa tích khung nào nên vẫn để mở.` : ''),
    });
    closeApproval();
  };

  const handleConfirmComplete = () => {
    if (!confirmingGroup || !allFramesChecked || !editableRequests.length || !checkCurrentApproval()) return;
    for (const req of editableRequests) {
      markRequestDone(req.id, getFrameApprovalVersion(req));
    }
    const label = confirmingGroup.styleCodes.length > 1
      ? `${confirmingGroup.sharedFrameCode} (${confirmingGroup.styleCodes.length} mã dùng chung)`
      : `mã ${confirmingGroup.styleCode}`;
    setAlertMsg({
      type: 'success',
      text: `Đã xác nhận hoàn tất đủ ${totalConfirmFrames}/${totalConfirmFrames} khung cho ${label}.`,
    });
    closeApproval();
  };

  const perms = getPermissions(currentRole);
  const isSampleTeam = currentRole === 'SAMPLE_TEAM';
  const canManageSchedule = perms.canSchedulePrep;
  const canConfirmFrames = perms.canConfirmPrep;
  const canReschedule = perms.canReschedulePlan;

  const visibleRequests = isSampleTeam
    ? requests.filter((r) => r.type === 'MAU' || r.createdBy === ROLES.SAMPLE_TEAM.userName)
    : requests;

  // Always prefer live Planning API machine/technology over stale values (e.g. old "Bàn" moved to "Oval (OV18)")
  // and hide obsolete uncompleted KCC-REQ rows no longer in the live Planning API.
  const syncedRequests = useMemo(() => {
    if (!kehoachAssignments.length) return visibleRequests;
    return visibleRequests
      .filter((request) => {
        if (
          !realtimeSync.error &&
          request.id.startsWith('KCC-REQ:') &&
          request.status !== 'DA_XONG' &&
          !kehoachAssignments.some((entry) => entry.requestId === request.id)
        ) {
          return false;
        }
        return true;
      })
      .map((request) => {
      const byRequestId = request.id.startsWith('KCC-REQ:')
        ? kehoachAssignments.filter((entry) => entry.requestId === request.id)
        : [];
      const byStyle = byRequestId.length
        ? byRequestId
        : findKehoachAssignmentsForStyle(kehoachAssignments, request.styleCode);
      if (!byStyle.length) return request;
      const currentTech = getKehoachTechnology(request.machine);
      const sameTech = currentTech ? byStyle.filter((entry) => entry.technology === currentTech) : [];
      // Có công nghệ rõ thì chỉ lấy lịch cùng công nghệ, không mượn lịch của công nghệ khác.
      const allChosen = currentTech ? sameTech : byStyle;
      if (!allChosen.length) return request;
      // Máy của đúng ngày phiếu đang xếp (mã khung chạy nhiều máy theo ngày khác nhau).
      const onDay = request.plannedDate ? allChosen.filter((entry) => entry.day === request.plannedDate) : [];
      const chosen = onDay.length ? onDay : allChosen;
      const liveMachine = getKehoachPlannedMachineLabel(chosen);
      if (!liveMachine) return request;
      return {
        ...request,
        machine: liveMachine,
        productionDate: chosen[0]?.day || request.productionDate,
      };
    });
  }, [visibleRequests, kehoachAssignments, realtimeSync.error]);

  const scopedRequests = searchedAssignments.length ? syncedRequests.flatMap((request) => {
    const byReqId = request.id.startsWith('KCC-REQ:')
      ? searchedAssignments.filter((entry) => entry.requestId === request.id)
      : [];
    const byStyle = byReqId.length
      ? byReqId
      : findKehoachAssignmentsForStyle(searchedAssignments, request.styleCode);
    if (!byStyle.length) {
      return request.type === 'SAN_XUAT' ? [] : [request];
    }
    const technology = getKehoachTechnology(request.machine);
    const sameTech = technology ? byStyle.filter((entry) => entry.technology === technology) : [];
    const assignments = technology ? sameTech : byStyle;
    const first = assignments[0];
    if (!first) return request.type === 'SAN_XUAT' ? [] : [request];
    return [{
      ...request,
      styleCode: first.ref || request.styleCode,
      machine: getKehoachPlannedMachineLabel(assignments) || request.machine || 'Chưa gán máy',
      productionDate: first.day || request.productionDate,
    }];
  }) : syncedRequests;

  const matchesFilters = (r: (typeof requests)[number]) => {
    if (!isSampleTeam && typeFilter !== 'ALL' && r.type !== typeFilter) return false;
    if (!matchesMachineSelection(r.machine, techFilter, machineFilter)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    if (searchedAssignments.length && r.type === 'SAN_XUAT') return true;
    return (
      r.styleCode.toLowerCase().includes(q) ||
      r.customer.toLowerCase().includes(q) ||
      r.poNumber.toLowerCase().includes(q) ||
      r.groupSize.toLowerCase().includes(q) ||
      r.machine.toLowerCase().includes(q) ||
      (r.note ?? '').toLowerCase().includes(q)
    );
  };

  const styleTechMap = useMemo(() => scopedRequests
    .filter((r) => !r.orderCancelled)
    .reduce((map, r) => {
      const live = assignmentsIndex.getByStyle(r.styleCode);
      const set = map.get(r.styleCode) ?? new Set<string>();
      if (live.length) live.forEach((assignment) => { if (assignment.technologyLabel) set.add(assignment.technologyLabel); });
      else set.add(getMachineTechnology(r.machine));
      map.set(r.styleCode, set);
      return map;
    }, new Map<string, Set<string>>()), [scopedRequests, assignmentsIndex]);

  const activeTechCountMap = scopedRequests
    .filter((r) => !r.orderCancelled && (isSampleTeam || Boolean(r.kehoachLate) === showBacklog))
    .reduce((map, r) => {
      const tech = getMachineTechnology(r.machine);
      map.set(tech, (map.get(tech) ?? 0) + 1);
      return map;
    }, new Map<string, number>());

  const waitingList = scopedRequests
    .filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled && matchesFilters(r))
    .sort((a, b) => getPrepPriority(a) - getPrepPriority(b) || a.neededDate.localeCompare(b.neededDate));

  const waitingGroups = groupRequestsByStyle(waitingList, false);
  const waitingCount = scopedRequests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled).length;

  const weekDateSet = new Set(dayLoadSummaries.map((d) => d.date));
  const weekTotalFrames = isSampleTeam
    ? scopedRequests.filter((r) => !r.orderCancelled).reduce((s, r) => s + r.framesCount, 0)
    : dayLoadSummaries.reduce((s, d) => s + d.plannedRemaining, 0); // mỗi khung tính một lần, không cộng dồn qua các ngày chạy

  const backlogTotal = dayLoadSummaries.reduce((s, d) => s + d.backlog, 0);

  const inDay = (r: (typeof scopedRequests)[number], day: string, backlog: boolean) => {
    if (day !== 'WEEK') {
      // Cùng quy tắc với số ở menu và thanh ngày (isRequestListedOnDay); đội mẫu xem cả phiếu đã xong.
      if (isSampleTeam) return !r.orderCancelled && (r.plannedDate || r.neededDate) === day;
      return isRequestListedOnDay(r, day, kehoachRequestDays(kehoachAssignments, r), backlog);
    }
    if (isSampleTeam) return !r.orderCancelled;
    if (r.status !== 'DA_XEP' || r.orderCancelled || Boolean(r.kehoachLate) !== backlog) return false;
    if (!r.plannedDate || weekDateSet.has(r.plannedDate)) return true;
    return Boolean(realtimeSync.from && realtimeSync.to && r.plannedDate >= realtimeSync.from && r.plannedDate <= realtimeSync.to);
  };

  const dayList = scopedRequests
    .filter((r) => matchesFilters(r) && inDay(r, selectedDay, showBacklog))
    .sort(
      (a, b) =>
        (a.plannedDate || '9999-99-99').localeCompare(b.plannedDate || '9999-99-99') ||
        getPrepPriority(a) - getPrepPriority(b) ||
        a.styleCode.localeCompare(b.styleCode)
    );

  const dayGroups = groupRequestsByStyle(dayList, false);

  // Lịch sử: khung đã xong trong ngày đang xem (tuần thì lấy hôm nay). Chỉ để xem/sửa duyệt, không tính vào số khung cần chụp.
  const historyDay = selectedDay === 'WEEK' ? TODAY : selectedDay;
  const historyList = isSampleTeam ? [] : scopedRequests.filter((r) => {
    if (r.status !== 'DA_XONG' || r.orderCancelled || !matchesFilters(r)) return false;
    return stampIsoDate(r.completedAt ?? '') === historyDay;
  }).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '') || a.styleCode.localeCompare(b.styleCode));
  const historyGroups = groupRequestsByStyle(historyList, false);

  const handleAssignGroup = (group: StyleRequestGroup, defaultDate: string) => {
    const targetDate = draftDateByReq[group.key] || defaultDate;
    let scheduledCount = 0;
    let lastWarning: string | undefined;
    let lastError: string | undefined;
    for (const req of group.requests) {
      const res = scheduleRequest(req.id, targetDate, 'CA_1');
      if (!res.ok) {
        lastError = res.error ?? 'Không thể xếp lịch.';
      } else {
        scheduledCount += 1;
        if (res.warning) lastWarning = res.warning;
      }
    }
    if (scheduledCount === 0 && lastError) {
      setAlertMsg({ type: 'error', text: lastError });
    } else if (lastError) {
      setAlertMsg({ type: 'warning', text: `Đã xếp ${scheduledCount}/${group.requests.length} bộ khung. ${lastError}` });
    } else if (lastWarning) {
      setAlertMsg({ type: 'warning', text: lastWarning });
    } else {
      setAlertMsg({
        type: 'success',
        text: `Đã xếp mã ${group.styleCode} (${group.totalFrames} khung) vào ngày ${formatVnDateFull(targetDate)}.`,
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

  const handleMoveGroupDate = (group: StyleRequestGroup, targetDate: string) => {
    if (!targetDate || targetDate === selectedDay) return;
    let moved = 0;
    let lastError: string | undefined;
    for (const req of group.requests) {
      if (req.status === 'DA_XONG') continue;
      const res = scheduleRequest(req.id, targetDate, 'CA_1');
      if (res.ok) moved += 1;
      else lastError = res.error;
    }
    if (moved > 0) {
      setAlertMsg({
        type: 'success',
        text: `Đã dời lịch mã ${group.styleCode} (${moved} bộ khung) sang ngày ${formatVnDateFull(targetDate)}.`,
      });
    } else if (lastError) {
      setAlertMsg({ type: 'error', text: lastError });
    }
  };

  const isGroupOverdue = (g: StyleRequestGroup, allDone: boolean) =>
    !allDone &&
    g.requests.some((r) => {
      if (r.status === 'DA_XONG') return false;
      const d = r.plannedDate || r.neededDate;
      return Boolean((d && d < TODAY) || r.kehoachLate);
    });

  const typeBadge = (t: WorkOrderType) => {
    if (t === 'SAN_XUAT') {
      return <span className="rounded-lg bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt whitespace-nowrap">SX</span>;
    }
    if (t === 'MAU') {
      return <span className="rounded-lg bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950 whitespace-nowrap">Mẫu</span>;
    }
    return <span className="rounded-lg bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800 whitespace-nowrap">Đột xuất</span>;
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <PageHeader icon="schedule" title={isSampleTeam ? 'Đề nghị mẫu' : 'Kế hoạch chụp'}>
          {perms.canExportSchedule && (
            <button
              type="button"
              onClick={() => exportScheduleToExcel(requests, undefined, realtimeSync.error ? [] : kehoachAssignments)}
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-emerald-500 bg-emerald-50 px-3.5 py-2 text-xs sm:text-sm font-medium text-emerald-950 transition-colors hover:bg-emerald-100"
            >
              <FileXls size={17} weight="fill" aria-hidden="true" />
              Xuất Excel
            </button>
          )}
      </PageHeader>

      {alertMsg && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border border-l-2 p-3.5 text-sm ${
            alertMsg.type === 'error'
              ? 'border-red-300 border-l-red-700 bg-red-50 text-red-900'
              : alertMsg.type === 'warning'
                ? 'border-amber-300 border-l-amber-600 bg-amber-50 text-amber-950'
                : 'border-emerald-300 border-l-emerald-700 bg-emerald-50 text-emerald-950'
          }`}
        >
          <Warning size={19} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="flex-1 font-medium">{alertMsg.text}</div>
          <button type="button" onClick={() => setAlertMsg(null)} className="text-xs font-medium underline">
            Đóng
          </button>
        </div>
      )}

      {/* Sample Team waiting for API state: keep clean, show options only after API data arrives */}
      {isSampleTeam && scopedRequests.length === 0 ? (
        <section className="rounded-xl border border-dashed border-ink-border bg-white p-8 text-center space-y-2 shadow-2xs">
          <EmptyFrameIllustration compact />
          <div className="text-sm font-semibold text-ink-charcoal">
            Chưa có dữ liệu đề nghị mẫu từ API
          </div>
          <p className="mx-auto max-w-md text-xs text-ink-muted">
            Các tùy chọn lọc, danh sách mã mẫu và trạng thái xác nhận từ Phòng bản sẽ tự động hiển thị sau khi Admin kết nối và đồng bộ API Phát Triển Mẫu.
          </p>
        </section>
      ) : (
        <>
      {/* Mode Switch + Filters */}
      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-3.5 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {canManageSchedule ? (
          <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-ink-well p-1 sm:inline-flex">
            <button
              type="button"
              onClick={() => setViewMode('BY_DAY')}
              className={`min-h-10 sm:min-h-9 min-w-0 truncate rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'BY_DAY' ? 'bg-white text-ink-cobalt shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
              }`}
            >
              Lịch chụp theo ngày
            </button>
            <button
              type="button"
              onClick={() => setViewMode('WAITING')}
              className={`min-h-10 sm:min-h-9 min-w-0 truncate rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'WAITING' ? 'bg-white text-ink-cobalt shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
              }`}
            >
              Chờ xếp ({waitingCount})
            </button>
          </div>
        ) : (
          <div className="text-xs font-medium text-ink-muted">
            {isSampleTeam ? 'Đề nghị mẫu từ API hệ thống' : 'Lịch chụp từ Phòng Kế hoạch & Tổ SX'}
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:flex-initial">
            <label htmlFor="schedule-search" className="sr-only">
              Lọc theo mã hàng, PO hoặc khách hàng
            </label>
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              id="schedule-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc mã hàng, PO..."
              className="w-full rounded-lg border border-ink-border bg-ink-paper/50 py-2 pl-8 pr-8 text-base sm:w-48 sm:py-1.5 sm:text-xs"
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
          {!isSampleTeam && (
            <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:gap-1.5">
              {(['ALL', 'SAN_XUAT', 'MAU', 'AD_HOC'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`min-h-10 sm:min-h-9 min-w-0 truncate rounded-lg border px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                    typeFilter === t
                      ? 'border-ink-charcoal bg-ink-charcoal text-white'
                      : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
                  }`}
                >
                  {t === 'ALL' ? 'Tất cả' : t === 'SAN_XUAT' ? 'SX' : t === 'MAU' ? 'Mẫu' : 'Đột xuất'}
                </button>
              ))}
            </div>
          )}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well"
            >
              <X size={13} aria-hidden="true" /> Xóa lọc
            </button>
          )}
        </div>
        </div>
        <MachineFilterBar
          selectedTech={techFilter}
          onSelectTech={setTechFilter}
          selectedMachine={machineFilter}
          onSelectMachine={setMachineFilter}
          countsByTech={activeTechCountMap}
          className="border-t border-ink-border pt-2.5"
        />
      </div>

      {!isSampleTeam && <KehoachMachineSchedule
        assignments={searchedAssignments.length ? searchedAssignments : kehoachAssignments}
        search={search}
        from={realtimeSync.from}
        to={realtimeSync.to}
        lastSyncAt={realtimeSync.lastSyncAt}
        stale={Boolean(realtimeSync.error)}
        onOpen={(ref) => setFrameList({ ref })}
      />}

      {!isSampleTeam && <PlannedFramesPanels
        search={search}
        tech={techFilter}
        machine={machineFilter}
        syncing={realtimeSync.loading}
        onOpen={(ref) => setFrameList({ ref })}
      />}

      {/* VIEW 1: WAITING QUEUE (Planner & Admin only) */}
      {canManageSchedule && viewMode === 'WAITING' && (
        <section key={`waiting-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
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
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white">
                            <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                          </span>
                        )}
                        {typeBadge(g.type)}
                        {renderStyleCode(g)}
{renderEditedBadge(g)}
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {g.machineTech}
                        </span>
                        {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                          <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt">
                            Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-semibold text-ink-cobalt tabular-nums shrink-0">
                        {g.totalFrames} khung
                      </span>
                    </div>

                    <div className="text-xs text-ink-muted">
                      {g.customer} · {g.machines.join(', ')}
                      {g.requests.length > 1 && (
                        <span className="ml-1.5 tabular-nums font-semibold text-ink-charcoal">
                          ({g.requests.length} khung rập)
                        </span>
                      )}
                    </div>
                    {renderColors(g)}

                    <div className="flex flex-wrap gap-1">
                      {visible.map((l, idx) => (
                        <span key={idx} className="max-w-full break-words rounded-lg bg-ink-well px-1.5 py-0.5 tabular-nums text-xs text-slate-800">
                          {l}
                        </span>
                      ))}
                      {!isExpanded && allLabels.length > 4 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandFrames(g.key)}
                          className="rounded-lg border border-ink-border bg-white px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt"
                        >
                          +{allLabels.length - 4} khung
                        </button>
                      )}
                      {isExpanded && allLabels.length > 4 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandFrames(g.key)}
                          className="rounded-lg border border-ink-border bg-white px-1.5 py-0.5 text-xs font-medium text-slate-600"
                        >
                          Thu gọn
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 text-xs">
                      <span>Lên máy: <strong className="tabular-nums">{formatVnDateFull(g.earliestProdDate) || '-'}</strong></span>
                      <span className="text-red-700">Cần khung: <strong className="tabular-nums">{formatVnDateFull(g.earliestNeededDate) || '-'} {g.earliestNeededTime ?? ''}</strong></span>
                    </div>

                    {canManageSchedule && (
                      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                        <select
                          aria-label={`Chọn ngày căng cho ${g.styleCode}`}
                          value={draftDateByReq[g.key] || defaultDate}
                          onChange={(e) => setDraftDateByReq((p) => ({ ...p, [g.key]: e.target.value }))}
                          className="min-h-9 w-full min-w-0 max-w-full flex-1 rounded-lg border border-ink-border bg-white px-2 tabular-nums text-xs"
                        >
                          {dayLoadSummaries.map((d) => (
                            <option key={d.date} value={d.date}>
                              {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAssignGroup(g, defaultDate)}
                          className="min-h-11 w-full shrink-0 rounded-lg bg-ink-cobalt px-4 py-2 text-sm font-semibold text-white sm:w-auto"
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
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-medium text-slate-700">
                  <th className="px-3 py-2.5">Mã hàng &amp; máy</th>
                  <th className="px-3 py-2.5">Các khung rập cần căng</th>
                  <th className="px-3 py-2.5">Hạn cần</th>
                  <th className="px-3 py-2.5 text-right">Xếp ngày</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-border">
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
                              <span className="inline-flex items-center gap-0.5 rounded-lg bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white">
                                <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                              </span>
                            )}
                            <span className={`rounded-lg px-1.5 py-0.5 text-xs font-medium ${shortType.cls}`}>
                              {shortType.label}
                            </span>
                            {renderStyleCode(g)}
{renderEditedBadge(g)}
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                              {g.machineTech}
                            </span>
                            {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                              <span
                                title={`Mã ${g.styleCode} có ${styleTechMap.get(g.styleCode)?.size} công nghệ in: ${Array.from(styleTechMap.get(g.styleCode) ?? []).join(', ')}`}
                                className="rounded-md bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt"
                              >
                                Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                              </span>
                            )}
                          </div>
                          <div
                            title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
                            className="mt-1 truncate text-xs text-ink-muted"
                          >
                            {g.customer} · {g.machines.join(', ')}
                          </div>
                          {renderColors(g)}
                          {!g.allArtworkLocked && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded-lg bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950">
                              <LockKeyOpen size={11} aria-hidden="true" /> Chưa chốt rập
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="shrink-0 rounded-lg bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt tabular-nums">
                                {g.totalFrames} khung
                              </span>
                              {g.requests.length > 1 && (
                                <span className="tabular-nums text-xs text-ink-muted">
                                  ({g.requests.length} mã rập)
                                </span>
                              )}
                              {allLabels.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandFrames(g.key)}
                                  className="text-xs font-medium text-ink-cobalt hover:underline"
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
                                  className="max-w-full truncate rounded-lg bg-ink-well px-1.5 py-0.5 tabular-nums text-xs text-slate-800"
                                >
                                  {l}
                                </span>
                              ))}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-xs">
                          <div className="font-semibold text-red-700 tabular-nums">
                            {formatVnDateFull(g.earliestNeededDate) || '-'} {g.earliestNeededTime ?? ''}
                          </div>
                          <div className="mt-0.5 text-xs text-ink-muted tabular-nums">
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
                                className="h-9 min-w-0 max-w-[164px] flex-1 rounded-lg border border-ink-border bg-white px-1.5 tabular-nums text-xs"
                              >
                                {dayLoadSummaries.map((d) => (
                                  <option key={d.date} value={d.date}>
                                    {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleAssignGroup(g, defaultDate)}
                                className="h-9 shrink-0 rounded-lg bg-ink-cobalt px-3 text-xs font-medium text-white transition-colors hover:bg-ink-cobalt-hover"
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

      {/* VIEW 2: SCHEDULE BY DAY / FULL WEEK (1 WEEK T2-T7) */}
      {(!canManageSchedule || viewMode === 'BY_DAY') && (
        <div className="space-y-3">
          {/* 1-Week Selector: Cả tuần + T2..T7 */}
          <div className="chip-row sm:grid sm:grid-cols-4 sm:gap-2 lg:grid-cols-7">
            <button
              type="button"
              onClick={() => setSelectedDay('WEEK')}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                selectedDay === 'WEEK'
                  ? 'border-ink-cobalt bg-ink-cobalt text-white shadow-xs'
                  : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-paper'
              }`}
            >
              <span className="truncate text-xs font-medium">Cả tuần</span>
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${
                  selectedDay === 'WEEK' ? 'bg-white/20 text-white' : 'bg-ink-cobalt-soft text-ink-cobalt'
                }`}
              >
                {weekTotalFrames}
              </span>
            </button>
            {dayLoadSummaries.map((d) => {
              const active = d.date === selectedDay;
              const isPastPending = d.date < TODAY && d.remaining > 0;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedDay(d.date)}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors sm:px-2.5 ${
                    active
                      ? isPastPending
                        ? 'border-red-700 bg-red-700 text-white shadow-xs'
                        : 'border-ink-cobalt bg-ink-cobalt text-white shadow-xs'
                      : isPastPending
                        ? 'border-red-300 bg-red-50/75 text-red-900 hover:bg-red-50'
                        : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-paper'
                  }`}
                >
                  <span className="truncate text-xs font-medium tabular-nums">
                    {d.date === TODAY ? 'Hôm nay' : `${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${d.date}T00:00:00`).getDay()]} ${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`}
                  </span>
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : isPastPending
                          ? 'bg-red-100 text-red-800'
                          : 'bg-ink-cobalt-soft text-ink-cobalt'
                    }`}
                  >
                    {d.remaining}
                  </span>
                </button>
              );
            })}
          </div>

          {!isSampleTeam && (backlogTotal > 0 || showBacklog) && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-ink-border bg-white px-3 py-2 text-xs">
              <button
                type="button"
                aria-pressed={showBacklog}
                onClick={() => setShowBacklog((v) => !v)}
                className={`min-h-9 rounded-lg border px-3 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-cobalt ${
                  showBacklog ? 'border-amber-600 bg-amber-100 text-amber-950' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                }`}
              >
                Tồn từ trước · {backlogTotal} khung
              </button>
              <span className="text-ink-muted">
                {showBacklog
                  ? 'Đang xem lệnh API đánh dấu trễ. Các khung này không tính vào tải trong ngày.'
                  : 'Lệnh API đánh dấu trễ và dồn sang hôm nay, đã tách khỏi số trong ngày.'}
              </span>
            </div>
          )}

          <section key={`day-${selectedDay}-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
            {/* Mobile Stacked Cards (< md) - Clean Confirmation View */}
            <div className="divide-y divide-ink-border md:hidden">
              {dayGroups.length === 0 ? (
                <div className="p-6 text-center text-sm text-ink-muted">
                  <EmptyFrameIllustration compact />
                  <p>
                    {hasActiveFilters
                      ? 'Không có khung nào khớp bộ lọc hiện tại.'
                      : `Chưa có khung nào được xếp ${selectedDay === 'WEEK' ? 'trong tuần này' : `vào ngày ${formatVnDateFull(selectedDay)}`}.`}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="mt-3 inline-flex min-h-9 items-center gap-1 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-cobalt hover:bg-ink-paper"
                    >
                      <X size={13} aria-hidden="true" /> Xóa bộ lọc
                    </button>
                  )}
                </div>
              ) : (
                dayGroups.map((g) => {
                  const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
                  const isOverdue = isGroupOverdue(g, allDone);
                  const isPartial = !allDone && g.doneFrames > 0;
                  const firstPending = g.requests.find((req) => req.status !== 'DA_XONG');
                  const isExpanded = Boolean(expandedReqIds[g.key]);
                  const uniqueFrameReqs = g.sharedFrameCode
                    ? [getRepresentativeSharedRequest(g.requests)]
                    : g.requests;
                  const visibleReqs = isExpanded ? uniqueFrameReqs : uniqueFrameReqs.slice(0, 4);
                  return (
                    <div
                      key={g.key}
                      className={`p-3.5 space-y-2 border-l-2 ${
                        allDone
                          ? 'border-l-emerald-700 bg-emerald-50/30'
                          : isOverdue
                            ? 'border-l-red-600 bg-red-50/45'
                            : isPartial
                              ? 'border-l-amber-500 bg-amber-50/30'
                              : 'border-l-ink-cobalt'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {isOverdue && (
                            <span className="rounded-lg bg-red-600 px-1.5 py-0.5 text-xs font-medium text-white whitespace-nowrap">
                              Tồn ngày trước
                            </span>
                          )}
                          {typeBadge(g.type)}
                          {renderStyleCode(g)}
{renderEditedBadge(g)}
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            {g.machineTech}
                          </span>
                          {renderSeasonBadge(g)}
                          {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                            <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt">
                              Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                            </span>
                          )}
                        </div>
                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${isOverdue ? 'text-red-700' : 'text-ink-cobalt'}`}>
                          {g.doneFrames}/{g.totalFrames} khung
                        </span>
                      </div>

                      <div className="text-xs text-ink-muted">
                        {selectedDay === 'WEEK' && g.requests[0]?.plannedDate && (
                          <span className={`mr-1.5 tabular-nums font-semibold ${isOverdue ? 'text-red-700' : 'text-ink-cobalt'}`}>
                            [{formatVnDateFull(g.requests[0].plannedDate)}]
                          </span>
                        )}
                        {g.customer} · {g.machines.join(', ')}
                      </div>
                      {renderColors(g)}
                      {renderConfirmationMeta(g)}

                      <div className="flex flex-wrap gap-1">
                        {g.sizeVariants.length > 1 ? (
                          <>
                            <span className="rounded-lg bg-ink-well px-1.5 py-0.5 tabular-nums text-xs font-medium text-slate-800">
                              {g.sizeFamilyBase}
                            </span>
                            {g.sizeVariants.map((v) => {
                              const vDone = v.doneFrames >= v.totalFrames && v.totalFrames > 0;
                              return (
                                <button
                                  key={v.frameCode}
                                  type="button"
                                  onClick={() => canConfirmFrames && openConfirmGroupModal(g, v.frameCode)}
                                  className={`rounded-lg px-1.5 py-0.5 tabular-nums text-xs font-medium transition-colors ${
                                    vDone
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : 'bg-amber-50 text-amber-950 border border-amber-200 hover:bg-amber-100'
                                  }`}
                                >
                                  {vDone ? <StatusTile status="done" className="mr-1" /> : null}{v.sizeTag} ({v.doneFrames}/{v.totalFrames})
                                </button>
                              );
                            })}
                          </>
                        ) : (
                          <>
                            {visibleReqs.map((req) => {
                              const reqDone = req.status === 'DA_XONG';
                              const sizeLabel = formatKehoachSizeSummary(req.nhomSize, req.sizes);
                              return (
                                <React.Fragment key={req.id}>
                                  {!req.kehoachNoFrameCode && <span
                                    className={`max-w-full truncate rounded-lg px-1.5 py-0.5 tabular-nums text-xs font-medium ${
                                      reqDone
                                        ? 'bg-emerald-100 text-emerald-900'
                                        : 'bg-ink-well text-slate-800'
                                    }`}
                                  >
                                    {reqDone ? <StatusTile status="done" className="mr-1" /> : null}
                                    {req.groupSize}
                                  </span>}
                                  {sizeLabel && (
                                    <span className="rounded-lg bg-ink-cobalt-soft border border-ink-border px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                                      Size: {sizeLabel}
                                    </span>
                                  )}
                                </React.Fragment>
                              );
                            })}
                            {!isExpanded && uniqueFrameReqs.length > 4 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandFrames(g.key)}
                                className="rounded-lg border border-ink-border bg-white px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt"
                              >
                                +{uniqueFrameReqs.length - 4} khung
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {g.requests.some((r) => r.kehoachNoFrameCode) && <NoFrameCodeNote />}
                        {g.type !== 'AD_HOC' && <RegisterFrameTag refCodes={g.styleCodes} />}
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1.5">
                        {allDone ? (
                          <span className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900">
                            <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đã xong
                          </span>
                        ) : canConfirmFrames && firstPending ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openConfirmGroupModal(g)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 py-2 text-xs font-semibold text-white"
                            >
                              <ListChecks size={16} weight="bold" aria-hidden="true" />
                              Kiểm &amp; duyệt
                            </button>
                            {canManageSchedule && (
                              <button
                                type="button"
                                onClick={() => handleUnscheduleGroup(g)}
                                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-ink-border bg-white px-3 py-2 text-xs font-medium text-slate-700"
                              >
                                <ArrowUUpLeft size={14} aria-hidden="true" /> Đổi
                              </button>
                            )}
                          </>
                        ) : canReschedule && firstPending ? (
                          <div className="flex w-full items-center gap-2">
                            <select
                              aria-label={`Dời ngày chụp mã ${g.styleCode}`}
                              value={draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY}
                              onChange={(e) => setDraftDateByReq((p) => ({ ...p, [`move:${g.key}`]: e.target.value }))}
                              className="min-h-11 min-w-0 flex-1 rounded-lg border border-ink-border bg-white px-2.5 tabular-nums text-xs"
                            >
                              {dayLoadSummaries.map((d) => (
                                <option key={d.date} value={d.date}>
                                  {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={(draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY) === g.requests[0]?.plannedDate}
                              onClick={() => handleMoveGroupDate(g, draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY)}
                              className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-ink-cobalt px-3.5 text-xs font-medium text-white disabled:opacity-45"
                            >
                              Dời ngày
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table (md+) - Clean 3-Column Full-Day Confirmation Schedule */}
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse text-left text-xs lg:text-sm">
                <colgroup>
                  <col className="w-[36%]" />
                  <col className="w-[40%]" />
                  <col className="w-[24%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-ink-border bg-ink-paper text-xs font-medium text-slate-700">
                    <th className="px-3 py-2.5">Mã hàng &amp; máy</th>
                    <th className="px-3 py-2.5">Khung cần chụp</th>
                    <th className="px-3 py-2.5 text-right">Xác nhận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-border">
                  {dayGroups.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-sm text-ink-muted">
                        <EmptyFrameIllustration compact />
                        <p>
                          {hasActiveFilters
                            ? 'Không có khung nào khớp bộ lọc hiện tại.'
                            : `Chưa có khung nào được xếp ${selectedDay === 'WEEK' ? 'trong tuần này' : `vào ngày ${formatVnDateFull(selectedDay)}`}.`}
                        </p>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={clearAllFilters}
                            className="mt-3 inline-flex min-h-9 items-center gap-1 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-cobalt hover:bg-ink-paper"
                          >
                            <X size={13} aria-hidden="true" /> Xóa bộ lọc
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    dayGroups.map((g) => {
                      const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
                      const isOverdue = isGroupOverdue(g, allDone);
                      const isPartial = !allDone && g.doneFrames > 0;
                      const firstPending = g.requests.find((req) => req.status !== 'DA_XONG');
                      const isExpanded = Boolean(expandedReqIds[g.key]);
                      const uniqueFrameReqs = g.sharedFrameCode
                        ? [getRepresentativeSharedRequest(g.requests)]
                        : g.requests;
                      const visibleReqs = isExpanded ? uniqueFrameReqs : uniqueFrameReqs.slice(0, 5);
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
                              : isOverdue
                                ? 'bg-red-50/45 hover:bg-red-50/70'
                                : isPartial
                                  ? 'bg-amber-50/35'
                                  : 'hover:bg-ink-paper/50'
                          }
                        >
                          <td className={`px-3 py-2.5 align-middle ${isOverdue ? 'border-l-2 border-l-red-600' : ''}`}>
                            <div className="flex flex-wrap items-center gap-1">
                              {isOverdue && (
                                <span className="rounded-lg bg-red-600 px-1.5 py-0.5 text-xs font-medium text-white whitespace-nowrap">
                                  Tồn ngày trước
                                </span>
                              )}
                              {g.urgent && (
                                <span className="rounded-lg bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white">Khẩn</span>
                              )}
                              <span className={`rounded-lg px-1.5 py-0.5 text-xs font-medium ${shortType.cls}`}>
                                {shortType.label}
                              </span>
                              {renderStyleCode(g)}
{renderEditedBadge(g)}
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                                {g.machineTech}
                              </span>
                              {renderSeasonBadge(g)}
                              {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                                <span
                                  title={`Mã ${g.styleCode} có ${styleTechMap.get(g.styleCode)?.size} công nghệ in: ${Array.from(styleTechMap.get(g.styleCode) ?? []).join(', ')}`}
                                  className="rounded-md bg-ink-cobalt-soft px-1.5 py-0.5 text-xs font-medium text-ink-cobalt"
                                >
                                  Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                                </span>
                              )}
                            </div>
                            <div
                              title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
                              className="mt-1 truncate text-xs text-ink-muted"
                            >
                              {selectedDay === 'WEEK' && g.requests[0]?.plannedDate && (
                                <span className={`mr-1.5 tabular-nums font-semibold ${isOverdue ? 'text-red-700' : 'text-ink-cobalt'}`}>
                                  [{formatVnDateFull(g.requests[0].plannedDate)}]
                                </span>
                              )}
                              {g.customer} · {g.machines.join(', ')}
                            </div>
                            {renderColors(g)}
                            {renderConfirmationMeta(g)}
                          </td>
                          <td className="px-3 py-2.5 align-middle">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span className={`rounded-lg px-1.5 py-0.5 text-xs font-medium tabular-nums ${isOverdue ? 'bg-red-100 text-red-800' : 'bg-ink-cobalt-soft text-ink-cobalt'}`}>
                                {g.doneFrames}/{g.totalFrames} khung
                              </span>
                              {g.requests.length > 5 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandFrames(g.key)}
                                  className="text-xs font-medium text-ink-cobalt hover:underline"
                                >
                                  {isExpanded ? 'Thu gọn' : `+${g.requests.length - 5} khung`}
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {g.sizeVariants.length > 1 ? (
                                <>
                                  <span className="rounded-lg bg-ink-well px-1.5 py-0.5 tabular-nums text-xs font-medium text-slate-800">
                                    {g.sizeFamilyBase}
                                  </span>
                                  {g.sizeVariants.map((v) => {
                                    const vDone = v.doneFrames >= v.totalFrames && v.totalFrames > 0;
                                    return (
                                      <button
                                        key={v.frameCode}
                                        type="button"
                                        title={`Bấm để duyệt riêng ${v.frameCode}`}
                                        onClick={() => canConfirmFrames && openConfirmGroupModal(g, v.frameCode)}
                                        className={`rounded-lg px-1.5 py-0.5 tabular-nums text-xs font-medium transition-colors ${
                                          vDone
                                            ? 'bg-emerald-100 text-emerald-900'
                                            : 'border border-amber-200 bg-amber-50 text-amber-950 hover:bg-amber-100'
                                        }`}
                                      >
                                        {vDone ? <StatusTile status="done" className="mr-1" /> : null}{v.sizeTag} ({v.doneFrames}/{v.totalFrames})
                                      </button>
                                    );
                                  })}
                                </>
                              ) : (
                                visibleReqs.map((req) => {
                                  const reqDone = req.status === 'DA_XONG';
                                  const sizeLabel = formatKehoachSizeSummary(req.nhomSize, req.sizes);
                                  return (
                                    <React.Fragment key={req.id}>
                                      {!req.kehoachNoFrameCode && <span
                                        title={req.groupSize}
                                        className={`max-w-full truncate rounded-lg px-1.5 py-0.5 tabular-nums text-xs font-medium ${
                                          reqDone
                                            ? 'bg-emerald-100 text-emerald-900'
                                            : 'bg-ink-well text-slate-800'
                                        }`}
                                      >
                                        {reqDone ? <StatusTile status="done" className="mr-1" /> : null}
                                        {req.groupSize}
                                      </span>}
                                      {sizeLabel && (
                                        <span className="rounded-lg border border-ink-border bg-ink-cobalt-soft px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-cobalt">
                                          Size: {sizeLabel}
                                        </span>
                                      )}
                                    </React.Fragment>
                                  );
                                })
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right align-middle">
                            {g.requests.some((r) => r.kehoachNoFrameCode) && <div className="mb-1 flex justify-end"><NoFrameCodeNote /></div>}
                            {g.type !== 'AD_HOC' && <div className="mb-1"><RegisterFrameTag refCodes={g.styleCodes} /></div>}
                            {allDone ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900">
                                <CheckCircle size={13} weight="fill" aria-hidden="true" /> Đã xong
                              </span>
                            ) : canConfirmFrames && firstPending ? (
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openConfirmGroupModal(g)}
                                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white transition-colors ${
                                    'bg-ink-cobalt hover:bg-ink-cobalt-hover'
                                  }`}
                                >
                                  <ListChecks size={14} weight="bold" aria-hidden="true" />
                                  Kiểm &amp; duyệt
                                </button>
                                {canManageSchedule && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnscheduleGroup(g)}
                                    title="Trả các khung chưa xong của mã này về hàng chờ"
                                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-ink-border bg-white px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-ink-well"
                                  >
                                    <ArrowUUpLeft size={13} aria-hidden="true" /> Đổi
                                  </button>
                                )}
                              </div>
                            ) : canReschedule && firstPending ? (
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                <select
                                  aria-label={`Dời ngày chụp mã ${g.styleCode}`}
                                  value={draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY}
                                  onChange={(e) => setDraftDateByReq((p) => ({ ...p, [`move:${g.key}`]: e.target.value }))}
                                  className="h-9 min-w-0 max-w-[144px] flex-1 rounded-lg border border-ink-border bg-white px-1.5 tabular-nums text-xs"
                                >
                                  {dayLoadSummaries.map((d) => (
                                    <option key={d.date} value={d.date}>
                                      {formatVnDateFull(d.date)} ({d.total}/{d.capacity})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={(draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY) === g.requests[0]?.plannedDate}
                                  onClick={() => handleMoveGroupDate(g, draftDateByReq[`move:${g.key}`] || g.requests[0]?.plannedDate || days[0]?.date || TODAY)}
                                  className="inline-flex h-9 shrink-0 items-center rounded-lg bg-ink-cobalt px-2.5 text-xs font-medium text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
                                >
                                  Dời ngày
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-ink-muted tabular-nums">
                                {g.doneFrames}/{g.totalFrames}
                              </span>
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

          {historyGroups.length > 0 && (
            <section aria-labelledby="history-title" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-border bg-ink-paper px-3 py-2.5">
                <h3 id="history-title" className="text-sm font-semibold text-ink-charcoal">
                  Đã chụp {historyDay === TODAY ? 'hôm nay' : `ngày ${formatVnDateFull(historyDay)}`}
                  <span className="ml-2 text-xs font-normal text-ink-muted tabular-nums">
                    {historyGroups.length} mã · {historyGroups.reduce((s2, g) => s2 + g.totalFrames, 0)} khung
                  </span>
                </h3>
                <span className="text-xs text-ink-muted">Không tính vào số khung cần chụp · bấm để xem hoặc sửa duyệt</span>
              </header>
              <ul className="divide-y divide-ink-border">
                {historyGroups.map((g) => {
                  const by = Array.from(new Set(g.requests.map((r) => r.completedBy).filter(Boolean)));
                  const at = g.requests.map((r) => r.completedAt).filter(Boolean).sort().reverse()[0];
                  return (
                    <li key={`hist-${g.key}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">
                            <CheckCircle size={11} weight="fill" aria-hidden="true" /> Đã xong
                          </span>
                          {renderStyleCode(g)}
{renderEditedBadge(g)}
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{g.machineTech}</span>
                          <span className="text-xs text-ink-muted tabular-nums">
                            {g.totalFrames} khung · {Array.from(new Set(g.requests.map((r) => r.groupSize))).join(', ')}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-muted" title={by.join(' · ')}>
                          {at ? `${at} · ` : ''}{by.join(' · ') || 'Đã xác nhận'}
                        </p>
                        {renderColors(g)}
                      </div>
                      <button
                        type="button"
                        onClick={() => openConfirmGroupModal(g)}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-cobalt hover:bg-ink-cobalt-soft"
                      >
                        {canConfirmFrames ? 'Xem / sửa duyệt' : 'Xem chi tiết'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
        </>
      )}

      {frameList && (
        <KehoachFrameListDialog
          key={frameList.ref}
          styleCode={frameList.ref}
          samples={frameListGroup?.requests.filter((request) => request.type === 'MAU').map((request) => ({
            customer: request.customer, technology: request.machine, neededDate: request.neededDate,
          }))}
          onClose={closeFrameList}
        />
      )}

      {/* Frame Checklist Confirmation Modal for Screen Room Lead - Shows ALL Frames in Style Code */}
      {confirmingGroup && createPortal(
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-frames-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeApproval();
          }}
        >
          <div
            ref={confirmModalRef}
            className="ink-modal-in flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-ink-border bg-white shadow-2xl sm:rounded-2xl"
          >
            <div className="flex max-h-[38dvh] items-start justify-between gap-2 overflow-y-auto border-b border-ink-border bg-white px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h2 id="confirm-frames-title" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-charcoal">
                  <FeatureIcon name="inspection" size="section" />
                  <span>Kiểm &amp; duyệt khung ({confirmingGroup.sizeFamilyBase || (confirmingGroup.styleCodes.length > 1 ? confirmingGroup.sharedFrameCode : confirmingGroup.styleCode)})</span>
                  <span className="rounded-md bg-ink-cobalt-soft px-2 py-0.5 text-xs font-medium text-ink-cobalt">
                    {confirmingGroup.machineTech}
                  </span>
                  {renderSeasonBadge(confirmingGroup)}
                </h2>
                <p className="mt-0.5 truncate text-xs text-ink-muted">
                  {confirmingGroup.customer} · {confirmingGroup.machines.join(', ')} · Tổng{' '}
                  <strong className="tabular-nums text-ink-cobalt">{totalConfirmFrames} khung</strong>
                </p>
                {renderColors(confirmingGroup)}
                {renderConfirmationMeta(confirmingGroup)}
                {confirmingGroup.requests.some((r) => r.screenEditedAt) && (
                  <p className="mt-1 text-xs text-amber-950">
                    {renderEditedBadge(confirmingGroup)}{' '}
                    {confirmingGroup.requests.filter((r) => r.screenEditedAt).map((r) => `${r.groupSize}: sửa bởi ${r.screenEditedBy ?? 'không rõ'} lúc ${r.screenEditedAt}`).join(' · ')}
                  </p>
                )}
                {(styleTechMap.get(confirmingGroup.styleCode)?.size ?? 0) > 1 && (
                  <p className="mt-1 text-xs font-medium text-ink-cobalt">
                    Đa công nghệ ({Array.from(styleTechMap.get(confirmingGroup.styleCode) ?? []).join(' + ')}) - đang duyệt riêng bộ khung {confirmingGroup.machineTech}.
                  </p>
                )}
                {confirmingGroup.type !== 'AD_HOC' && (() => {
                  const groupReqIds = new Set(confirmingGroup.requests.map((r) => r.id));
                  const styleKey = confirmingGroup.styleCode.trim().toUpperCase();
                  const sharedOthers = syncedRequests.filter(
                    (r) =>
                      !groupReqIds.has(r.id) &&
                      r.status !== 'DA_XONG' &&
                      !r.orderCancelled &&
                      r.type !== 'AD_HOC' &&
                      getMachineTechnology(r.machine) === confirmingGroup.machineTech &&
                      (r.styleCode.trim().toUpperCase() === styleKey ||
                        (confirmingGroup.sharedFrameCode && r.groupSize.trim().toUpperCase() === confirmingGroup.sharedFrameCode.toUpperCase()) ||
                        (r.note ?? '').toUpperCase().includes(styleKey))
                  ).length;
                  const hasMultipleStyles = confirmingGroup.styleCodes.length > 1;
                  const hasSharedNote = confirmingGroup.requests.some((r) => (r.note ?? '').includes('Chung khung:'));
                  if (!hasMultipleStyles && sharedOthers === 0 && !hasSharedNote) return null;
                  return (
                    <p className="mt-1 text-xs font-medium text-ink-cobalt">
                      {hasMultipleStyles
                        ? `Dùng chung bộ khung ${confirmingGroup.sharedFrameCode} cho ${confirmingGroup.styleCodes.length} mã (${confirmingGroup.styleCodes.join(', ')}) - chỉ cần xác nhận 1 lần`
                        : `Cùng mã/bộ khung (${confirmingGroup.machineTech}) chỉ cần xác nhận 1 lần`}
                      {sharedOthers > 0 ? ` · tự đồng bộ thêm ${sharedOthers} lệnh ở ngày khác` : ''} (trừ khi SX báo hỏng khung).
                    </p>
                  );
                })()}
                {enrichingChecklist && (
                  <p role="status" className="mt-1 text-xs font-medium text-ink-cobalt">
                    Đang tra cứu chi tiết khung gộp từ API…
                  </p>
                )}
                {mergedPrintLabel && (
                  <p className="mt-1 text-xs font-medium text-emerald-800">
                    Khung gộp (2 hình in trên 1 bộ khung): <span className="tabular-nums">{mergedPrintLabel}</span>
                  </p>
                )}
                {(() => {
                  const allNhom = Array.from(
                    new Set(scopedConfirmRequests.flatMap((r) => r.nhomSize ?? []).filter(Boolean))
                  );
                  const allSizes = sortSizesNaturally(scopedConfirmRequests.flatMap((r) => r.sizes ?? []));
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
                aria-label="Đóng hộp xác nhận (Esc)"
                title="Đóng (Esc)"
                onClick={closeApproval}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
              >
                <kbd className="hidden rounded border border-ink-border bg-ink-paper px-1.5 py-0.5 text-[11px] font-medium text-ink-muted sm:inline">Esc</kbd>
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {confirmingGroup.sizeVariants.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-border bg-amber-50/50 px-4 py-2 text-xs">
                <span className="font-semibold text-amber-950">Chọn size cần duyệt:</span>
                <button
                  type="button"
                  onClick={() => setSelectedConfirmSize('ALL')}
                  className={`rounded-lg px-2 py-1 tabular-nums text-xs font-medium transition-colors ${
                    selectedConfirmSize === 'ALL'
                      ? 'bg-ink-cobalt text-white'
                      : 'border border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                  }`}
                >
                  Tất cả ({confirmingGroup.sizeVariants.length} size)
                </button>
                {confirmingGroup.sizeVariants.map((v) => {
                  const vDone = v.doneFrames >= v.totalFrames && v.totalFrames > 0;
                  const active = selectedConfirmSize === v.frameCode;
                  return (
                    <button
                      key={v.frameCode}
                      type="button"
                      onClick={() => setSelectedConfirmSize(v.frameCode)}
                      className={`rounded-lg px-2 py-1 tabular-nums text-xs font-medium transition-colors ${
                        active
                          ? 'bg-ink-cobalt text-white'
                          : vDone
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'border border-amber-300 bg-white text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {vDone ? <StatusTile status="done" className="mr-1" /> : null}{v.sizeTag} ({v.doneFrames}/{v.totalFrames})
                    </button>
                  );
                })}
              </div>
            )}

            {confirmingGroup.type !== 'AD_HOC' && (
              <div className="flex flex-col gap-1 border-b border-ink-border px-4 py-2">
                {Array.from(new Set(confirmingGroup.styleCodes.map((c) => c.trim()).filter(Boolean))).map((code) => (
                  <RegisterFramePicker
                    key={code}
                    refCode={code}
                    readOnly={!canConfirmFrames}
                    title={confirmingGroup.styleCodes.length > 1 ? `Khung rập mã ${code}` : 'Khung rập'}
                  />
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2.5 text-xs">
              <span className="font-semibold text-ink-charcoal">
                Đã duyệt:{' '}
                <strong className="text-ink-cobalt tabular-nums">
                  {checkedCount}/{totalConfirmFrames}
                </strong>{' '}
                khung
              </span>
              <button
                type="button"
                onClick={toggleAllModalFrames}
                disabled={!editableRequests.length}
                className="tap-target font-semibold text-ink-cobalt hover:underline disabled:opacity-50"
              >
                {allAvailableChecked
                  ? 'Bỏ chọn tất cả'
                  : `Chọn tất cả (${totalConfirmFrames} khung)`}
              </button>
            </div>

            {missingChecklists.length > 0 && (
              <p role="status" className="border-b border-ink-border bg-amber-50 px-4 py-2 text-xs text-amber-950">
                API chưa xác nhận lịch máy hoặc chưa có chi tiết khớp số khung cho {missingChecklists.map((req) => req.groupSize).join(', ')}.
              </p>
            )}
            <div className="min-h-0 divide-y divide-ink-border overflow-y-auto">
              {modalAllItems.map((item, localIdx) => {
                const isChecked = Boolean(checkedFrames[item.key]);
                const isDoneItem = item.reqStatus === 'DA_XONG';
                const lockedDone = isDoneItem && !canConfirmFrames;
                const sectionItems = item.section ? modalAllItems.filter((it) => it.section === item.section) : [];
                const showSection = Boolean(item.section) && modalAllItems.some((it) => it.section !== item.section) &&
                  (localIdx === 0 || modalAllItems[localIdx - 1].section !== item.section);
                return (
                  <React.Fragment key={item.key}>
                  {showSection && (
                    <div className="sticky top-0 z-10 flex items-baseline justify-between gap-2 bg-ink-cobalt-soft px-4 py-1.5 text-xs font-medium text-ink-cobalt">
                      <span className="min-w-0 break-words">{item.section}</span>
                      <span className="shrink-0 tabular-nums">
                        {sectionItems.filter((it) => checkedFrames[it.key]).length}/{sectionItems.length} khung
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={lockedDone}
                    aria-pressed={isChecked}
                    onClick={() =>
                      setCheckedFrames((prev) => ({
                        ...prev,
                        [item.key]: !prev[item.key],
                      }))
                    }
                    className={`flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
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
                      <Square size={20} className="shrink-0 text-ink-muted" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium text-ink-muted w-6 shrink-0 tabular-nums">
                      #{String(localIdx + 1).padStart(2, '0')}
                    </span>
                    <span className={`min-w-0 flex-1 break-words text-sm ${isChecked ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                    {!isDoneItem && !isChecked && requests.find((r) => r.id === item.reqId)?.screenEditedAt && (
                      <span className="shrink-0 rounded-lg bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950">Chưa chụp</span>
                    )}
                    {isDoneItem && (
                      <span className={`shrink-0 rounded-lg px-1.5 py-0.5 text-xs font-medium ${isChecked ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>
                        {isChecked ? 'Đã xong' : 'Bỏ tích'}
                      </span>
                    )}
                  </button>
                  </React.Fragment>
                );
              })}
            </div>

            {!allFramesChecked && editableRequests.length > 0 && (
              <div className="border-t border-ink-border bg-amber-50/40 px-4 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label htmlFor="partial-pause-note" className="text-xs font-medium text-ink-charcoal">
                    Ghi chú xác nhận tạm (khi bị gián đoạn)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {['Chèn đơn gấp', 'Chờ khung nhôm', 'Chờ bản in'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPartialNote(preset)}
                        className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-950 hover:bg-amber-100"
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
                  placeholder="Vd: Chèn đơn gấp máy K3, chụp tiếp phần còn lại sau..."
                  className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal"
                />
              </div>
            )}

            {(() => {
              // confirmingGroup là bản chụp lúc mở hộp: lấy phiếu mới nhất để thấy ngay mã vừa thêm/xóa.
              const liveReqs = scopedConfirmRequests
                .map((r) => requests.find((x) => x.id === r.id) ?? r)
                .filter((r) => !r.orderCancelled);
              const target = liveReqs[0];
              const extras = liveReqs.flatMap((r) => (r.extraShotFrames ?? []).map((f) => ({ ...f, reqId: r.id })));
              const dropped = [...new Set(liveReqs.flatMap((r) => r.droppedShotKeys ?? []))];
              if (!target || (!canConfirmFrames && extras.length === 0 && dropped.length === 0)) return null;
              const submitExtra = () => {
                if (!extraCode.trim()) return;
                addExtraShotFrame(target.id, extraCode, extraNote);
                setExtraCode('');
                setExtraNote('');
              };
              return (
                <div className="space-y-2 border-t border-ink-border px-4 py-3">
                  {dropped.length > 0 && (
                    <p role="status" className="rounded-lg border border-amber-300 border-l-2 border-l-amber-600 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      Kế hoạch đã bỏ {dropped.length} khung đã chụp: {dropped.join(', ')}
                    </p>
                  )}
                  <p className="text-xs font-medium text-ink-charcoal">Chụp ngoài kế hoạch</p>
                  {extras.length > 0 && (
                    <ul className="space-y-1">
                      {extras.map((f) => (
                        <li key={`${f.reqId}:${f.code}`} className="flex items-center justify-between gap-2 rounded-lg bg-ink-well px-2.5 py-1.5 text-xs">
                          <span className="min-w-0 text-ink-charcoal">
                            <span className="font-semibold tabular-nums">{f.code}</span>
                            {f.note && <span className="text-ink-muted"> · {f.note}</span>}
                            <span className="text-ink-muted"> · {f.by} · {f.at}</span>
                          </span>
                          {canConfirmFrames && (
                            <button
                              type="button"
                              onClick={() => removeExtraShotFrame(f.reqId, f.code)}
                              aria-label={`Xóa mã ${f.code}`}
                              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-white hover:text-red-700"
                            >
                              <X size={14} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canConfirmFrames && (
                    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <div className="space-y-1">
                        <label htmlFor="extra-shot-code" className="text-xs text-ink-muted">Mã khung</label>
                        <input id="extra-shot-code" type="text" value={extraCode} onChange={(e) => setExtraCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitExtra(); } }} placeholder="Vd: 131K_DB2C_AW" className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal" />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="extra-shot-note" className="text-xs text-ink-muted">Ghi chú</label>
                        <input id="extra-shot-note" type="text" value={extraNote} onChange={(e) => setExtraNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitExtra(); } }} placeholder="Vd: chụp thay khung hỏng" className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal" />
                      </div>
                      <button type="button" disabled={!extraCode.trim()} onClick={submitExtra} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-cobalt hover:bg-ink-cobalt-soft disabled:opacity-50">
                        <Plus size={14} aria-hidden="true" /> Thêm
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-2 border-t border-ink-border bg-ink-paper px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex sm:flex-wrap sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={closeApproval}
                className="min-h-11 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-ink-well"
              >
                Hủy
              </button>
              {editedDoneRequests.length > 0 && (
                <button
                  type="button"
                  onClick={handleSaveDoneEdits}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-cobalt-hover"
                >
                  Lưu sửa duyệt ({editedDoneRequests.length} bộ)
                </button>
              )}
              {!allFramesChecked && editableRequests.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={!canSavePartial}
                    onClick={handleSavePartial}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-cobalt-hover disabled:bg-slate-300 disabled:text-slate-500"
                  >
                    <PauseCircle size={16} weight="fill" aria-hidden="true" />
                    Xác nhận tạm ({checkedCount}/{totalConfirmFrames})
                  </button>
                  <button
                    type="button"
                    disabled={actualCheckedCount <= 0}
                    onClick={handleConfirmActualComplete}
                    title="Chốt hoàn tất theo đúng số khung thực tế đã chụp (vd K3 chỉ chụp 2 khung thay vì 4 khung theo công thức mực)"
                    className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100 disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-400 sm:col-span-1"
                  >
                    <CheckCircle size={16} weight="fill" aria-hidden="true" />
                    Hoàn tất thực tế ({actualCheckedCount} khung)
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={!allFramesChecked || !editableRequests.length}
                onClick={handleConfirmComplete}
                className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-ink-cobalt-hover disabled:bg-slate-300 disabled:text-slate-500 sm:col-span-1"
              >
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                Xác nhận đã xong ({checkedCount}/{totalConfirmFrames})
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
