import { StatusTile, WORK_TYPE_TONE } from './StatusTile';
import { DayStrip, dayTitle } from './DayStrip';
import React, { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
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
  CaretDown,
  WarningCircle,
  WarningOctagon,
  Plus,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { RegisterFramePicker, RegisterFrameTag } from './RegisterFramePicker';
import {
  formatVnDateFull,
  formatVnDateShort,
  getMachineTechnology,
  isNextWeek,
  ROLES,
  TODAY,
} from '../data/seedData';
import { PrepRequest, WorkOrderType } from '../types/khungban';
import { exportScheduleToExcel } from '../utils/excelUtils';
import { PageHeader } from './PageHeader';
import { WorkIncidentStrip } from './WorkIncidentStrip';
import { ErrorReportDialog, type ErrorReportTarget } from './ErrorReportDialog';
import { OffPlanNoteControl } from './OffPlanNoteControl';
import { offPlanInfo } from '../utils/offPlanNotes';
import { ErrorReportList } from './ErrorReportList';
import { SupportRequestPanel, SupportTag } from './SupportRequestPanel';
import { openSupportLinks } from '../utils/supportRequests';
import { errorReportText, errorReportsForCodes, openErrorReports, SIDE_LABEL } from '../utils/errorReports';
import { registerFrameKey, registerSetKey, registerSets } from '../utils/registerFrame';
import { ShotsNotInPlan } from './ShotsNotInPlan';
import { BacklogMenu } from './BacklogMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { backlogRequests, backlogSince } from '../utils/backlog';
import { workIncidents } from '../utils/workIncidents';
import { initialScheduleDay } from '../utils/scheduleDay';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import { EmptyFrameIllustration } from './ScreenMotif';
import { MachineFilterBar, matchesMachineSelection } from './MachineFilterBar';
import { getPermissions } from '../auth/permissions';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput, FrameLabel, FrameSpecHeader, NextWeekTag } from './Dialog';
import { getPrepPriority, shootTier } from '../utils/prepSchedule';
import { stampIsoDate } from '../utils/demandScope';
import { sharesFrameSet } from '../utils/frameSet';
import {
  getFramesByGroupSize,
  getItemizedFrames,
  getRepresentativeSharedRequest,
  groupRequestsByStyle,
  groupSplitText,
  mergedSizeSets,
  realFrameCount,
  sizeTickState,
  colorTwins,
  twinSavings,
  type StyleRequestGroup,
} from '../utils/scheduleGrouping';
import { extractChecklistFromKhungResponse, fetchKhungByRef, findKehoachAssignmentsForStyle, formatKehoachSizeSummary, frameSplitText, getFrameApprovalVersion, getKehoachPlannedMachineLabel, getKehoachTechnology, isRequestListedOnDay, kehoachFrameColors, kehoachRequestDays, sortSizesNaturally } from '../services/kehoachApi';

/** Khóa khung đã lưu dạng ["1/1","LÓT ĐEN","1500",…]:1 đổi thành chữ đọc được; mã khung thường giữ nguyên. */
function shotKeyLabel(key: string): string {
  const parts = key.match(/\[.*\]/)?.[0];
  if (!parts) return key;
  try {
    const [film, ink, mesh] = JSON.parse(parts) as string[];
    return [ink, film && `film ${film}`, mesh && `lụa ${mesh}`].filter(Boolean).join(', ') || key;
  } catch {
    return key;
  }
}

/**
 * Lệnh API chưa có mã khung cho công nghệ đang xếp in. Nếu cùng hình in đã có khung ở công nghệ khác thì ghi rõ,
 * để không hiểu nhầm là mã hàng chưa có khung nào (vd. 125452 OLAIAN: có khung Bàn, lịch xếp Oval).
 */
function NoFrameCodeNote({ requests }: { requests: PrepRequest[] }) {
  const notes = requests.filter((r) => r.kehoachNoFrameCode);
  const machines = Array.from(new Set(notes.map((r) => r.machine.split(' (')[0]).filter(Boolean)));
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"
      title="API Kế hoạch chưa gắn mã khung cho công nghệ đang xếp in. Đã chụp hay chưa lấy theo file Phòng Bảng (tô xanh theo màu)."
    >
      <WarningCircle size={14} weight="fill" aria-hidden="true" />
      {machines.length ? `Chưa có khung ${machines.join(', ')}` : 'Không có mã khung'}
    </span>
  );
}

/** Khung cùng hình in đã có ở công nghệ khác ("Bàn: 236B_G2_ND 4.3MM, …"): hiện thành chip mã khung ở cột Khung cần chụp. */
function OtherMachineFrames({ requests }: { requests: PrepRequest[] }) {
  const lines = Array.from(new Set(requests.filter((r) => r.kehoachNoFrameCode).flatMap((r) => r.kehoachOtherMachineFrames ?? [])));
  if (!lines.length) return null;
  return (
    <div className="mt-1 space-y-1">
      {lines.map((line) => {
        const cut = line.indexOf(': ');
        const machine = cut > 0 ? line.slice(0, cut) : '';
        const codes = (cut > 0 ? line.slice(cut + 2) : line).split(', ').filter(Boolean);
        return (
          <div key={line} className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
            <span>Đã có khung{machine ? ` ${machine}` : ''}:</span>
            {codes.map((code) => (
              <span key={code} className="rounded-md bg-ink-well px-1.5 py-0.5 font-mono text-xs text-slate-800">{code}</span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const COLORS_PREVIEW = 3;

/** Mỗi loại một khối riêng, đúng thứ tự của shootTier. */
const LIST_KINDS: { type: WorkOrderType; label: string; dot: string }[] = [
  { type: 'AD_HOC', label: 'Hỗ trợ / đột xuất', dot: 'bg-red-700' },
  { type: 'SAN_XUAT', label: 'Kế hoạch', dot: WORK_TYPE_TONE.SAN_XUAT.dot },
  { type: 'MAU', label: 'Mẫu', dot: WORK_TYPE_TONE.MAU.dot },
];

interface ScheduleViewProps {
  onOpenAdHoc?: () => void;
}

const PAUSE_REASONS = ['Chèn đơn gấp', 'Chờ khung nhôm', 'Chờ bản in'];

export const ScheduleView: React.FC<ScheduleViewProps> = () => {
  const {
    currentRole,
    requests,
    disposals,
    kehoachAssignments,
    realtimeSync,
    days,
    dayLoadSummaries,
    scheduleRequest,
    unscheduleRequest,
    removeFromBacklog,
    savePartialProgress,
    addExtraShotFrame,
    removeExtraShotFrame,
    markRequestDone,
    reopenRequest,
    enrichRequestChecklist,
    errorReports,
    resolveErrorReport,
    supportRequests,
  } = useKhungBan();
  const [errorTarget, setErrorTarget] = useState<ErrorReportTarget | null>(null);

  const [viewMode, setViewMode] = useState<'WAITING' | 'BY_DAY'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'waiting' ? 'WAITING' : 'BY_DAY';
  });
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [removingGroup, setRemovingGroup] = useState<StyleRequestGroup | null>(null);
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const paramDay = new URLSearchParams(window.location.search).get('day');
    return initialScheduleDay(paramDay, days.map((d) => d.date), TODAY);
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
  // Mã được chọn từ thẻ việc phát sinh: cuộn tới và khoanh viền vài giây, không lọc các mã khác.
  const [focusCode, setFocusCode] = useState<string | null>(null);
  useEffect(() => {
    if (!focusCode) return;
    const row = [...document.querySelectorAll<HTMLElement>('[data-style-code]')]
      .find((el) => el.dataset.styleCode === focusCode && el.offsetParent !== null);
    row?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    const t = window.setTimeout(() => setFocusCode(null), 6000);
    return () => window.clearTimeout(t);
  }, [focusCode]);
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
  // Thông báo thành công tự đóng; cảnh báo và lỗi ở lại tới khi bấm Đóng.
  useEffect(() => {
    if (alertMsg?.type !== 'success') return;
    const t = window.setTimeout(() => setAlertMsg(null), 6000);
    return () => window.clearTimeout(t);
  }, [alertMsg]);
  const [expandedReqIds, setExpandedReqIds] = useState<Record<string, boolean>>({});
  const [confirmingGroup, setConfirmingGroup] = useState<StyleRequestGroup | null>(null);
  // Mã khung của size đang mở danh sách khung trong hộp duyệt.
  const [openSize, setOpenSize] = useState<string | null>(null);
  // Bộ size vừa tích "Gộp khung" (các mã khung nối lại): đổi size đang chọn thì tự hết tích.
  const [mergeKey, setMergeKey] = useState<string | null>(null);
  /** Các màu Phòng Bảng chọn dùng chung khung trùng film; dưới 2 màu là không dùng chung. */
  const [sharedColors, setSharedColors] = useState<string[]>([]);
  const [enrichingChecklist, setEnrichingChecklist] = useState(false);
  const [mergedPrintLabel, setMergedPrintLabel] = useState<string | null>(null);
  const [frameList, setFrameList] = useState<{ group?: StyleRequestGroup; ref: string } | null>(null);
  const [checkedFrames, setCheckedFrames] = useState<Record<string, boolean>>({});
  const [partialNote, setPartialNote] = useState('');
  const [partialNoteInitial, setPartialNoteInitial] = useState('');
  const [extraCode, setExtraCode] = useState('');
  const [extraNote, setExtraNote] = useState('');

  const closeApproval = useCallback(() => {
    setConfirmingGroup(null);
    setMergedPrintLabel(null);
    setEnrichingChecklist(false);
  }, []);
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
    // Phiếu Kế hoạch không còn thì không có lịch của chính nó; lấy theo mã hàng sẽ nhầm sang PO khác.
    if (!list.length && !group.requests.some((r) => r.kehoachGone)) {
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
            className="ml-1 font-medium text-ink-accent hover:underline"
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
        className="whitespace-nowrap text-xs text-ink-muted"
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

  /** Phòng Bảng đã tô xanh nhưng app chưa tự tích được: nói rõ vì sao, để tích tay. */
  const renderTickNotes = (group: StyleRequestGroup) => {
    const notes = [...new Set(group.requests.flatMap((r) => (r.status !== 'DA_XONG' && r.screenTickNote ? [r.screenTickNote] : [])))];
    return notes.map((note) => <p key={note} className="mt-0.5 break-words text-xs text-amber-900">{note}. Cần tích tay.</p>);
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

  /** Các size đã chụp chung 1 bộ và số khung thật; số khung từng size vẫn giữ nguyên. */
  const renderMergedSizes = (group: StyleRequestGroup) => {
    const sets = mergedSizeSets(group.sizeVariants);
    if (!sets.length) return null;
    const tag = (code: string) => group.sizeVariants.find((v) => v.frameCode === code)?.sizeTag ?? code;
    const real = realFrameCount(Object.fromEntries(group.sizeVariants.map((v) => [v.frameCode, v.doneFrames])), sets);
    return (
      <span className="w-full text-xs text-ink-muted">
        Chung bộ {sets.map((set) => set.map(tag).join(' + ')).join('; ')}. Đã chụp {real} khung thật.
      </span>
    );
  };

  /** Size cùng group không còn phiếu vì Kế hoạch báo đã chụp hoặc không cần chụp: vẫn ghi ra cho đủ. */
  const renderClosedSizes = (group: StyleRequestGroup) => {
    const list = [...new Set(group.requests.flatMap((r) => r.kehoachClosedSizes ?? []).map((s) => `${s.size} (${s.label})`))];
    return list.length ? <p className="mt-0.5 text-xs text-ink-muted">Size cùng group: {list.join(', ')}.</p> : null;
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
              className="max-w-full break-all text-left tabular-nums text-base font-semibold text-ink-accent underline decoration-ink-accent/35 underline-offset-2 hover:decoration-ink-accent"
            >
              {code}
            </button>
          </React.Fragment>
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => toggleExpandFrames(`styles::${group.key}`)}
            className="rounded-md bg-ink-accent-soft px-1.5 py-0.5 text-xs font-medium text-ink-accent hover:bg-ink-accent-soft"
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
          <span className="text-xs text-ink-muted">
            Chung khung ({group.styleCodes.length} mã)
          </span>
        )}
        {group.sizeVariants.length > 1 && (
          <span className="text-xs text-ink-muted">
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
    /** Mã khung của size chứa khung này (chỉ có khi nhóm chia theo size). */
    frameCode?: string;
  }

  // Approval happens on the system; API only pulls data, never blocks approval of loaded requests.
  const approvalUnavailable = (req: PrepRequest) => req.framesCount <= 0;

  const buildGroupModalItems = (group: StyleRequestGroup): ModalFrameItem[] => {
    const items: ModalFrameItem[] = [];
    if (group.sizeVariants.length > 1) {
      for (const variant of group.sizeVariants) {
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
              frameCode: variant.frameCode,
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

  const openConfirmGroupModal = (group: StyleRequestGroup, startSize?: string) => {
    setOpenSize(startSize ?? group.sizeVariants.find((v) => v.doneFrames < v.totalFrames)?.frameCode ?? null);
    setMergeKey(null);
    setSharedColors(group.requests.find((r) => r.sharedColors)?.sharedColors ?? []);
    const items = buildGroupModalItems(group);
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

  const modalAllItems = confirmingGroup ? buildGroupModalItems(confirmingGroup) : [];
  const totalConfirmFrames = modalAllItems.length;
  const checkedCount = modalAllItems.filter((it) => Boolean(checkedFrames[it.key])).length;
  const scopedConfirmRequests = confirmingGroup?.requests ?? [];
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

  // Nhóm chia theo size: xác nhận riêng các size đã tích đủ khung, size chưa tích để nguyên. Có size vừa tích dở thì dùng "Lưu tạm".
  const sizeVariants = confirmingGroup && confirmingGroup.sizeVariants.length > 1 ? confirmingGroup.sizeVariants : [];
  const tickStateOf = (req: PrepRequest) => sizeTickState(actualSourceItems(req).map((it) => it.key), checkedFrames);
  const fullSizeRequests = sizeVariants.length ? editableRequests.filter((req) => tickStateOf(req) === 'all') : [];
  // Size chụp dở từ trước mà lần này không đổi ô tích nào thì để nguyên, vẫn xác nhận được các size đã đủ.
  const ticksUnchanged = (req: PrepRequest) => {
    const ticked = actualSourceItems(req).filter((it) => checkedFrames[it.key]).map((it) => it.globalIndex);
    const saved = new Set(req.completedFrameIndices ?? []);
    return ticked.length === saved.size && ticked.every((i) => saved.has(i));
  };
  const canConfirmSizes = !allFramesChecked && fullSizeRequests.length > 0 &&
    editableRequests.every((req) => tickStateOf(req) === 'all' || ticksUnchanged(req));
  const fullSizeIds = new Set(fullSizeRequests.map((req) => req.id));
  const fullSizeTags = sizeVariants.filter((v) => v.requests.some((req) => fullSizeIds.has(req.id))).map((v) => v.sizeTag);
  const openSizeTags = sizeVariants.filter((v) => v.requests.some((req) => req.status !== 'DA_XONG' && !fullSizeIds.has(req.id))).map((v) => v.sizeTag);
  const canFinish = editableRequests.length > 0 && (allFramesChecked || canConfirmSizes);
  // Gộp khung: chỉ khi các size sắp xác nhận đều đủ khung. App không tự đoán, Phòng Bảng tự tích.
  const fullSizeCodes = sizeVariants.filter((v) => v.requests.some((req) => fullSizeIds.has(req.id))).map((v) => v.frameCode);
  const canMergeSizes = canFinish && fullSizeCodes.length > 1;
  const mergeSizes = canMergeSizes && mergeKey === fullSizeCodes.join('|');
  const confirmedSets = mergedSizeSets(sizeVariants);
  // Khung trùng film giữa các màu: app chỉ đề xuất, Phòng Bảng chọn màu nào dùng chung.
  const modalReqIds = new Set(modalAllItems.map((it) => it.reqId));
  const twinGroups = (colors?: string[]) => scopedConfirmRequests.filter((r) => modalReqIds.has(r.id))
    .map((r) => ({ req: r, groups: colorTwins(r, colors) }));
  const suggestedTwins = twinGroups();
  const twinColors = [...new Set(suggestedTwins.flatMap(({ req, groups }) => groups.flat().map((i) => kehoachFrameColors(req.selectedLayers[i])!.join(', '))))];
  const activeTwins = sharedColors.length > 1 ? twinGroups(sharedColors) : [];
  const chosenColors = activeTwins.some((t) => t.groups.length) ? sharedColors : undefined;
  const twinKeys = new Map<string, string[]>(activeTwins.flatMap(({ req, groups }) => groups.flatMap((g) => g.map((i) => [`${req.id}::${i}`, g.map((x) => `${req.id}::${x}`)] as const))));
  const withTwins = (keys: string[]): string[] => [...new Set(keys.flatMap((k) => twinKeys.get(k) ?? [k]))];
  /** Đổi màu dùng chung: khung trùng của màu vừa thêm được tích theo; màu vừa bỏ thì gỡ dấu tích theo, trừ khung đã lưu là chụp riêng. */
  const changeSharedColors = (colors: string[]) => {
    const next = { ...checkedFrames };
    for (const { req, groups } of activeTwins) {
      if (req.status === 'DA_XONG') continue;
      for (const g of groups) for (const i of g.slice(1)) {
        if (req.sharedColors || !req.completedFrameIndices?.includes(i)) next[`${req.id}::${i}`] = false;
      }
    }
    for (const { req, groups } of colors.length > 1 ? twinGroups(colors) : []) {
      for (const g of groups) if (g.some((i) => next[`${req.id}::${i}`])) for (const i of g) next[`${req.id}::${i}`] = true;
    }
    setCheckedFrames(next);
    setSharedColors(colors);
  };
  /** Đếm khung phải chụp: các khung dùng chung tính một lần. */
  const countFrames = (keys: string[]) => new Set(keys.map((k) => twinKeys.get(k)?.[0] ?? k)).size;
  const keysOf = (items: ModalFrameItem[], onlyTicked = false) => items.filter((it) => !onlyTicked || checkedFrames[it.key]).map((it) => it.key);
  const needFrames = countFrames(keysOf(modalAllItems));
  const shotFrames = countFrames(keysOf(modalAllItems, true));
  const actualFrames = countFrames(editableRequests.flatMap((req) => keysOf(actualSourceItems(req), true)));
  const fullSizeFrames = countFrames(fullSizeRequests.flatMap((req) => keysOf(actualSourceItems(req))));
  const suggestedNeed = totalConfirmFrames - suggestedTwins.reduce((n, t) => n + twinSavings(t.groups), 0);
  // Gộp size chụp chung một bộ thì số khung thực chụp còn ít hơn nữa.
  const realCheckedFrames = !sizeVariants.length ? shotFrames : realFrameCount(
    Object.fromEntries(sizeVariants.map((v) => [v.frameCode, countFrames(keysOf(modalAllItems.filter((it) => it.frameCode === v.frameCode), true))])),
    mergeSizes ? [...confirmedSets, fullSizeCodes] : confirmedSets
  );
  /** Khung chung: ghi rõ màu nào chụp, màu nào dùng lại. */
  const twinNote = (item: ModalFrameItem) => {
    const twins = twinKeys.get(item.key);
    if (!twins) return undefined;
    const layers = scopedConfirmRequests.find((r) => r.id === item.reqId)?.selectedLayers ?? [];
    const colorOf = (key: string) => kehoachFrameColors(layers[Number(key.slice(item.reqId.length + 2))] ?? '')?.join(', ') ?? '';
    return twins[0] === item.key ? `Dùng chung cho màu ${sizeNames(twins.slice(1).map(colorOf))}` : `Dùng khung của màu ${colorOf(twins[0])}`;
  };
  const sizeNames = (tags: string[]) => tags.length < 2 ? tags.join('') : `${tags.slice(0, -1).join(', ')} và ${tags[tags.length - 1]}`;

  // Tích hoặc bỏ tích hết khung của một size. Phiếu đã xong không đổi ở đây, muốn sửa thì bỏ tích từng khung.
  const toggleFrames = (items: ModalFrameItem[]) => {
    const keys = items.filter((it) => it.reqStatus !== 'DA_XONG').map((it) => it.key);
    setCheckedFrames((prev) => {
      const tick = sizeTickState(keys, prev) !== 'all';
      return { ...prev, ...Object.fromEntries(withTwins(keys).map((k) => [k, tick])) };
    });
  };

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
        markRequestDone(req.id, getFrameApprovalVersion(req), undefined, undefined, chosenColors);
        completedReqs += 1;
      } else if (checkedIdx.length > 0 || (req.completedFrameIndices?.length ?? 0) > 0) {
        savePartialProgress(req.id, checkedIdx, partialNote, getFrameApprovalVersion(req), chosenColors);
      }
    }
    const remaining = Math.max(0, needFrames - shotFrames);
    const missing = missingChecklists.length ? ` ${missingChecklists.length} bộ khung chưa có danh sách chi tiết.` : '';
    setAlertMsg({
      type: 'warning',
      text: `Xác nhận tạm ${confirmingGroup.sharedFrameCode || confirmingGroup.styleCode}: đã duyệt ${shotFrames}/${needFrames} khung${completedReqs > 0 ? ` (${completedReqs} bộ rập xong)` : ''}. Còn ${remaining} khung trong danh sách.${missing}${partialNote.trim() ? ` Lý do: ${partialNote.trim()}.` : ''}`,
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
      }, undefined, chosenColors);
    }
    const label = confirmingGroup.styleCodes.length > 1
      ? `${confirmingGroup.sharedFrameCode} (${confirmingGroup.styleCodes.length} mã dùng chung)`
      : `mã ${confirmingGroup.styleCode}`;
    setAlertMsg({
      type: skipped > 0 ? 'warning' : 'success',
      text: `Đã duyệt hoàn tất thực tế ${actualFrames} khung cho ${label} (cần ${needFrames} khung).` +
        (skipped > 0 ? ` ${skipped} phiếu chưa tích khung nào nên vẫn để mở.` : ''),
    });
    closeApproval();
  };

  const handleConfirmComplete = () => {
    if (!confirmingGroup || !canFinish || !checkCurrentApproval()) return;
    for (const req of allFramesChecked ? editableRequests : fullSizeRequests) {
      markRequestDone(req.id, getFrameApprovalVersion(req), undefined, mergeSizes ? fullSizeCodes : undefined, chosenColors);
    }
    const mergedNote = mergeSizes ? ` Size ${sizeNames(fullSizeTags)} chụp chung 1 bộ khung.` : '';
    const label = confirmingGroup.styleCodes.length > 1
      ? `${confirmingGroup.sharedFrameCode} (${confirmingGroup.styleCodes.length} mã dùng chung)`
      : `mã ${confirmingGroup.styleCode}`;
    setAlertMsg({
      type: 'success',
      text: allFramesChecked
        ? `Đã duyệt đủ ${needFrames}/${needFrames} khung cho ${label}.${mergedNote}`
        : `Đã duyệt size ${fullSizeTags.join(', ')} (${fullSizeFrames} khung) cho ${label}. Còn size ${openSizeTags.join(', ')} chưa xong.${mergedNote}`,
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
          !(request.kehoachLate && request.kehoachDueDays) && // hàng tồn vẫn hiện khi Kế hoạch thôi xếp máy
          !kehoachAssignments.some((entry) => entry.requestId === request.id)
        ) {
          return false;
        }
        return true;
      })
      .map((request) => {
      if (request.type === 'MAU') return request; // máy của mẫu theo đề nghị, không theo lệnh sản xuất cùng ref
      const byRequestId = request.id.startsWith('KCC-REQ:')
        ? kehoachAssignments.filter((entry) => entry.requestId === request.id)
        : [];
      // Phiếu API chỉ lấy máy của đúng mã khung, không lấy máy của mã khung khác cùng mã hàng.
      const byStyle = request.id.startsWith('KCC-REQ:')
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
      machine: (byReqId.length || !request.id.startsWith('KCC-REQ:') ? getKehoachPlannedMachineLabel(assignments) : '') || request.machine || 'Chưa gán máy',
      productionDate: first.day || request.productionDate,
    }];
  }) : syncedRequests;

  const matchesFilters = (r: (typeof requests)[number], byAssignment = true) => {
    if (!isSampleTeam && typeFilter !== 'ALL' && r.type !== typeFilter) return false;
    if (!matchesMachineSelection(r.machine, techFilter, machineFilter)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    if (byAssignment && searchedAssignments.length && r.type === 'SAN_XUAT') return true;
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
    .filter((r) => !r.orderCancelled && (isSampleTeam || !r.kehoachLate))
    .reduce((map, r) => {
      const tech = getMachineTechnology(r.machine);
      map.set(tech, (map.get(tech) ?? 0) + 1);
      return map;
    }, new Map<string, number>());

  // Phiếu nằm trong đề nghị chụp hỗ trợ đang mở: gắn nhãn và lên đầu danh sách.
  const supportLinks = openSupportLinks(supportRequests, requests);
  const supportByReq = new Map(supportLinks.map((l) => [l.requestId, l.sr] as const));
  const byTier = (a: PrepRequest, b: PrepRequest) => shootTier(a, supportByReq) - shootTier(b, supportByReq);

  const waitingList = scopedRequests
    .filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled && !r.kehoachLate && matchesFilters(r))
    .sort((a, b) => byTier(a, b) || getPrepPriority(a) - getPrepPriority(b) || a.neededDate.localeCompare(b.neededDate));

  // Tách loại trước khi nhóm mã, để phiếu hỗ trợ không gộp chung hàng với phiếu kế hoạch dùng cùng khung.
  const splitByKind = (list: PrepRequest[]) => LIST_KINDS
    .map((k) => ({ ...k, groups: groupRequestsByStyle(list.filter((r) => r.type === k.type), false) }))
    .filter((k) => k.groups.length > 0);

  const waitingSections = splitByKind(waitingList);
  const waitingCount = scopedRequests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled && !r.kehoachLate).length;

  const weekDateSet = new Set(dayLoadSummaries.map((d) => d.date));
  const weekTotalFrames = isSampleTeam
    ? scopedRequests.filter((r) => !r.orderCancelled).reduce((s, r) => s + r.framesCount, 0)
    : dayLoadSummaries.reduce((s, d) => s + d.plannedRemaining, 0); // mỗi khung tính một lần, không cộng dồn qua các ngày chạy

  // Tìm mã trong hàng tồn theo chữ trên phiếu, vì phiếu Kế hoạch không còn thì không có trong lịch API.
  const backlogSections = isSampleTeam ? [] : splitByKind(backlogRequests(syncedRequests, TODAY).filter((r) => matchesFilters(r, false)).sort(byTier));
  const backlogGroups = backlogSections.flatMap((k) => k.groups);
  const weekPlanned = dayLoadSummaries.reduce((s, d) => s + d.total, 0);

  const inDay = (r: (typeof scopedRequests)[number], day: string) => {
    if (day !== 'WEEK') {
      // Cùng quy tắc với số ở menu và thanh ngày (isRequestListedOnDay); đội mẫu xem cả phiếu đã xong.
      if (isSampleTeam) return !r.orderCancelled && (r.plannedDate || r.neededDate) === day;
      return isRequestListedOnDay(r, day, kehoachRequestDays(kehoachAssignments, r));
    }
    if (isSampleTeam) return !r.orderCancelled;
    if (r.status !== 'DA_XEP' || r.orderCancelled || r.kehoachLate) return false;
    if (!r.plannedDate || weekDateSet.has(r.plannedDate)) return true;
    return Boolean(realtimeSync.from && realtimeSync.to && r.plannedDate >= realtimeSync.from && r.plannedDate <= realtimeSync.to);
  };

  /** Khung đang được đề nghị chụp hỗ trợ, để Phòng Bảng biết chụp khung nào trước trong bộ. */
  const isSupportFrame = (item: ModalFrameItem) => {
    const key = requests.find((r) => r.id === item.reqId)?.frameApprovalKeys?.[item.globalIndex];
    return supportLinks.some((l) => l.requestId === item.reqId && (!l.keys || l.keys.includes(key ?? '')));
  };

  const dayList = scopedRequests
    .filter((r) => matchesFilters(r) && inDay(r, selectedDay))
    .sort(
      (a, b) =>
        byTier(a, b) ||
        (a.plannedDate || '9999-99-99').localeCompare(b.plannedDate || '9999-99-99') ||
        getPrepPriority(a) - getPrepPriority(b) ||
        a.styleCode.localeCompare(b.styleCode)
    );

  const daySections = splitByKind(dayList);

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
      return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${WORK_TYPE_TONE.SAN_XUAT.tag}`}>SX</span>;
    }
    if (t === 'MAU') {
      return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${WORK_TYPE_TONE.MAU.tag}`}>Mẫu</span>;
    }
    return <span className="text-xs font-medium text-red-800 whitespace-nowrap">Đột xuất</span>;
  };

  const FOCUS_ROW = 'bg-amber-50 shadow-[inset_0_0_0_2px_var(--color-ink-charcoal)]';
  const ALERT_TAG = 'rounded-md bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-inset ring-red-200 whitespace-nowrap';
  const ERROR_TAG = 'min-w-0 break-words rounded-md bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-inset ring-red-200';
  const overdueLabel = (g: StyleRequestGroup) => {
    const since = g.requests.filter((q) => q.status !== 'DA_XONG').map(backlogSince).sort()[0];
    if (!since || since >= TODAY) return 'Tồn';
    return `Tồn từ ${formatVnDateShort(since)} (${Math.round((Date.parse(TODAY) - Date.parse(since)) / 86_400_000)} ngày)`;
  };
  // Chỉ một số size bị Kế hoạch bỏ thì ghi rõ size, vì nút Bỏ chỉ bỏ các size đó.
  const goneLabel = (g: StyleRequestGroup) => {
    if (!g.requests.some((q) => q.kehoachGone)) return '';
    const sizes = g.sizeVariants.filter((v) => v.requests.some((q) => q.kehoachGone)).map((v) => v.sizeTag);
    return `Kế hoạch không còn${sizes.length && sizes.length < g.sizeVariants.length ? ` size ${sizes.join(', ')}` : ''}`;
  };
  // Nhãn đầu dòng dùng chung cho hàng chờ và lịch theo ngày, cả điện thoại lẫn máy tính.
  const renderRowTags = (g: StyleRequestGroup, isOverdue: boolean) => {
    const techs = Array.from(styleTechMap.get(g.styleCode) ?? []);
    return (
      <>
        {[...new Set(g.requests.flatMap((q) => supportByReq.get(q.id) ?? []))].map((sr) => <SupportTag key={sr.id} request={sr} />)}
        {isOverdue && <span className={ALERT_TAG}>{overdueLabel(g)}</span>}
        {goneLabel(g) && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{goneLabel(g)}</span>}
        {g.urgent && (
          <span className={`inline-flex items-center gap-1 ${ALERT_TAG}`}>
            <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
          </span>
        )}
        {typeBadge(g.type)}
        {renderStyleCode(g)}
        {renderEditedBadge(g)}
        {renderErrorTags(g)}
        <span className="text-xs text-ink-muted">{g.machineTech}</span>
        {renderSeasonBadge(g)}
        {techs.length > 1 && (
          <span title={`Mã ${g.styleCode} có ${techs.length} công nghệ in: ${techs.join(', ')}`} className="text-xs text-ink-muted">
            Đa công nghệ: {techs.join(' + ')}
          </span>
        )}
      </>
    );
  };

  const renderErrorTags = (g: StyleRequestGroup) => errorReportsForCodes(errorReports, g.styleCodes).map((r) => (
    <span key={r.id} title={r.note} className={ERROR_TAG}>Đang báo lỗi: {errorReportText(r)}</span>
  ));

  /** Cùng quyền với xác nhận khung: Phòng Bảng và Admin. */
  const renderErrorButton = (g: StyleRequestGroup) => canConfirmFrames && (
    <button
      type="button"
      aria-label={`Báo lỗi mã ${g.styleCode}`}
      aria-haspopup="dialog"
      onClick={() => setErrorTarget({
        scope: 'CODE',
        day: g.requests[0]?.plannedDate || g.earliestNeededDate || TODAY,
        codes: g.styleCodes,
        totalFrames: g.totalFrames,
        sizes: g.sizeVariants.map((v) => ({ frameCode: v.frameCode, label: v.sizeTag, frames: v.totalFrames })),
      })}
      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-50 md:min-h-9"
    >
      <WarningOctagon size={14} aria-hidden="true" /> Báo lỗi
    </button>
  );

  /** Bỏ lọc rồi chuyển tới chỗ mã đang nằm: chờ xếp, cả tuần, hoặc hàng tồn. */
  const goToCode = (code: string, waiting: boolean, backlog: boolean) => {
    clearAllFilters();
    if (waiting && !backlog && canManageSchedule) setViewMode('WAITING');
    else {
      setViewMode('BY_DAY');
      setSelectedDay('WEEK');
      if (backlog) setBacklogOpen(true);
    }
    setFocusCode(null);
    window.setTimeout(() => setFocusCode(code), 0);
  };
  const requestsOfCode = (ref: string) => requests.filter((r) => !r.orderCancelled && registerFrameKey(r.styleCode) === registerFrameKey(ref));

  /** Các mã khung Kế hoạch không còn trả về trong nhóm. */
  const goneRequests = (g: StyleRequestGroup) => g.requests.filter((q) => q.kehoachGone);
  const renderRemoveButton = (g: StyleRequestGroup) => (
    <button
      type="button"
      aria-label={`Bỏ mã ${g.styleCode} khỏi tồn`}
      title="Bỏ các khung Kế hoạch không còn khỏi danh sách tồn"
      onClick={() => setRemovingGroup(g)}
      className="inline-flex min-h-11 items-center rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-ink-well md:min-h-9"
    >
      Bỏ
    </button>
  );

  // Một mã hàng trong danh sách chụp: thẻ trên điện thoại, dòng bảng trên máy tính. Danh sách ngày và hàng tồn dùng chung.
  const renderCard = (g: StyleRequestGroup, backlog = false) => {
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
              ? 'border-l-red-600'
              : isPartial
                ? 'border-l-amber-500 bg-amber-50/30'
                : 'border-l-ink-accent'
        } scroll-mt-24 ${focusCode === g.styleCode ? FOCUS_ROW : ''}`}
        data-style-code={g.styleCode}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {renderRowTags(g, isOverdue)}
          </div>
          <span className={`shrink-0 text-sm font-semibold tabular-nums text-ink-charcoal`}>
            {g.doneFrames}/{g.totalFrames} khung
            {groupSplitText(g) && <span className="block text-right text-xs font-normal text-ink-muted">{groupSplitText(g)}</span>}
          </span>
        </div>

        <div className="text-xs text-ink-muted">
          {!backlog && selectedDay === 'WEEK' && g.requests[0]?.plannedDate && (
            <span className={`mr-1.5 tabular-nums font-semibold text-ink-charcoal`}>
              [{formatVnDateFull(g.requests[0].plannedDate)}]
            </span>
          )}
          {g.customer} · {g.machines.join(', ')}
        </div>
        {renderColors(g)}
        {renderConfirmationMeta(g)}
        {renderTickNotes(g)}
        {renderClosedSizes(g)}

        <div className="flex flex-wrap gap-1">
          {g.sizeVariants.length > 1 ? (
            <>
              <span className="rounded-md bg-ink-well px-1.5 py-0.5 font-mono text-xs text-ink-charcoal">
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
              {renderMergedSizes(g)}
            </>
          ) : (
            <>
              {visibleReqs.map((req) => {
                const reqDone = req.status === 'DA_XONG';
                const sizeLabel = formatKehoachSizeSummary(req.nhomSize, req.sizes);
                return (
                  <React.Fragment key={req.id}>
                    {!req.kehoachNoFrameCode && <span
                      className={`max-w-full truncate rounded-md px-1.5 py-0.5 font-mono text-xs ${
                        reqDone
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-ink-well text-slate-800'
                      }`}
                    >
                      {reqDone ? <StatusTile status="done" className="mr-1" /> : null}
                      {req.groupSize}
                    </span>}
                    {sizeLabel && (
                      <span className="rounded-lg bg-ink-accent-soft border border-ink-border px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-accent">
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
                  className="rounded-lg border border-ink-border bg-white px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-accent"
                >
                  +{uniqueFrameReqs.length - 4} khung
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {g.requests.some((r) => r.kehoachNoFrameCode) && <NoFrameCodeNote requests={g.requests} />}
          {g.type !== 'AD_HOC' && <RegisterFrameTag sets={registerSets(g.requests)} />}
        </div>
        <OtherMachineFrames requests={g.requests} />
        <div className="flex items-center justify-end gap-2 pt-1.5">
          {allDone ? (
            <>
            <span className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900">
              <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đã xong
            </span>
            {renderErrorButton(g)}
            </>
          ) : canConfirmFrames && firstPending ? (
            <>
              <button
                type="button"
                onClick={() => openConfirmGroupModal(g)}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-ink-accent px-3.5 py-2 text-xs font-semibold text-white"
              >
                <ListChecks size={16} weight="bold" aria-hidden="true" />
                Kiểm &amp; duyệt
              </button>
              {renderErrorButton(g)}
              {goneRequests(g).length > 0 && renderRemoveButton(g)}
{canManageSchedule && (!backlog || g.requests.every((q) => !q.id.startsWith('KCC-REQ:') && q.status === 'DA_XEP')) && (
                <button
                  type="button"
                  onClick={() => handleUnscheduleGroup(g)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-ink-border bg-white px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <ArrowUUpLeft size={14} aria-hidden="true" /> Đổi
                </button>
              )}
            </>
          ) : canReschedule && firstPending && !g.requests.some((q) => q.kehoachGone) ? (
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
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-ink-accent px-3.5 text-xs font-medium text-white disabled:opacity-45"
              >
                Dời ngày
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const renderRow = (g: StyleRequestGroup, backlog = false) => {
    const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
    const isOverdue = isGroupOverdue(g, allDone);
    const isPartial = !allDone && g.doneFrames > 0;
    const firstPending = g.requests.find((req) => req.status !== 'DA_XONG');
    const isExpanded = Boolean(expandedReqIds[g.key]);
    const uniqueFrameReqs = g.sharedFrameCode
      ? [getRepresentativeSharedRequest(g.requests)]
      : g.requests;
    const visibleReqs = isExpanded ? uniqueFrameReqs : uniqueFrameReqs.slice(0, 5);
    return (
      <tr
        key={g.key}
        data-style-code={g.styleCode}
        className={`scroll-mt-24 ${
          allDone
            ? 'bg-emerald-50/35'
            : isOverdue
              ? 'hover:bg-ink-paper/50'
              : isPartial
                ? 'bg-amber-50/35'
                : 'hover:bg-ink-paper/50'
        } ${focusCode === g.styleCode ? FOCUS_ROW : ''}`}
      >
        <td className={`px-3 py-2.5 align-middle ${isOverdue ? 'border-l-2 border-l-red-600' : ''}`}>
          <div className="flex flex-wrap items-center gap-1">
            {renderRowTags(g, isOverdue)}
          </div>
          <div
            title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
            className="mt-1 truncate text-sm text-ink-muted"
          >
            {!backlog && selectedDay === 'WEEK' && g.requests[0]?.plannedDate && (
              <span className={`mr-1.5 tabular-nums font-semibold text-ink-charcoal`}>
                [{formatVnDateFull(g.requests[0].plannedDate)}]
              </span>
            )}
            {g.customer} · {g.machines.join(', ')}
          </div>
          {renderColors(g)}
          {renderConfirmationMeta(g)}
          {renderTickNotes(g)}
          {renderClosedSizes(g)}
        </td>
        <td className="px-3 py-2.5 align-middle">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="rounded-lg px-1.5 py-0.5 text-sm font-semibold tabular-nums bg-ink-well text-ink-charcoal">
              {g.doneFrames}/{g.totalFrames} khung
            </span>
            {groupSplitText(g) && <span className="text-xs tabular-nums text-ink-muted">{groupSplitText(g)}</span>}
            {g.requests.length > 5 && (
              <button
                type="button"
                onClick={() => toggleExpandFrames(g.key)}
                className="text-xs font-medium text-ink-accent hover:underline"
              >
                {isExpanded ? 'Thu gọn' : `+${g.requests.length - 5} khung`}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {g.sizeVariants.length > 1 ? (
              <>
                <span className="rounded-md bg-ink-well px-1.5 py-0.5 font-mono text-xs text-ink-charcoal">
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
                {renderMergedSizes(g)}
              </>
            ) : (
              visibleReqs.map((req) => {
                const reqDone = req.status === 'DA_XONG';
                const sizeLabel = formatKehoachSizeSummary(req.nhomSize, req.sizes);
                return (
                  <React.Fragment key={req.id}>
                    {!req.kehoachNoFrameCode && <span
                      title={req.groupSize}
                      className={`max-w-full truncate rounded-md px-1.5 py-0.5 font-mono text-xs ${
                        reqDone
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-ink-well text-slate-800'
                      }`}
                    >
                      {reqDone ? <StatusTile status="done" className="mr-1" /> : null}
                      {req.groupSize}
                    </span>}
                    {sizeLabel && (
                      <span className="tabular-nums text-xs text-ink-muted">
                        Size: {sizeLabel}
                      </span>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </div>
          <OtherMachineFrames requests={g.requests} />
        </td>
        <td className="px-3 py-2.5 text-right align-middle">
          {g.requests.some((r) => r.kehoachNoFrameCode) && <div className="mb-1"><NoFrameCodeNote requests={g.requests} /></div>}
          {g.type !== 'AD_HOC' && <div className="mb-1"><RegisterFrameTag sets={registerSets(g.requests)} /></div>}
          {allDone ? (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900">
              <CheckCircle size={13} weight="fill" aria-hidden="true" /> Đã xong
            </span>
            {renderErrorButton(g)}
            </div>
          ) : canConfirmFrames && firstPending ? (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => openConfirmGroupModal(g)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white transition-colors ${
                  'bg-ink-accent hover:bg-ink-accent-hover'
                }`}
              >
                <ListChecks size={14} weight="bold" aria-hidden="true" />
                Kiểm &amp; duyệt
              </button>
              {renderErrorButton(g)}
              {goneRequests(g).length > 0 && renderRemoveButton(g)}
{canManageSchedule && (!backlog || g.requests.every((q) => !q.id.startsWith('KCC-REQ:') && q.status === 'DA_XEP')) && (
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
          ) : canReschedule && firstPending && !g.requests.some((q) => q.kehoachGone) ? (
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
                className="inline-flex h-9 shrink-0 items-center rounded-lg bg-ink-accent px-2.5 text-xs font-medium text-white hover:bg-ink-accent-hover disabled:opacity-45"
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
  };

  const openErrors = openErrorReports(errorReports);
  const errorSummary = (['KE_HOACH', 'PHONG_BAN'] as const).flatMap((side) => {
    const n = openErrors.filter((r) => r.side === side).length;
    return n ? [`${n} bên ${SIDE_LABEL[side]}`] : [];
  });
  const dayErrors = openErrors.filter((r) => r.scope === 'DAY' && (selectedDay === 'WEEK' ? days.some((d) => d.date === r.day) : r.day === selectedDay));

  const kindTitle = (k: (typeof daySections)[number]) => (
    <>
      <span aria-hidden="true" className={`mr-2 inline-block size-2.5 rounded-[2px] ${k.dot}`} />
      {k.label}
      <span className="ml-2 text-xs font-normal tabular-nums text-ink-muted">
        {new Set(k.groups.flatMap((g) => g.styleCodes)).size} mã · {k.groups.reduce((n, g) => n + g.doneFrames, 0)}/{k.groups.reduce((n, g) => n + g.totalFrames, 0)} khung đã chụp
      </span>
    </>
  );
  const kindCard = (k: (typeof daySections)[number]) => <h3 className="bg-ink-paper px-4 py-2 text-sm font-semibold text-ink-charcoal">{kindTitle(k)}</h3>;
  const kindRow = (k: (typeof daySections)[number], cols: number) => (
    <tr className="bg-ink-paper"><th scope="rowgroup" colSpan={cols} className="px-4 py-2 text-left text-sm font-semibold text-ink-charcoal">{kindTitle(k)}</th></tr>
  );

  const TABLE_HEAD = (
    <>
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
    </>
  );

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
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

      {!isSampleTeam && <SupportRequestPanel canAnswer={canConfirmFrames} canSend={perms.canCreateAdHoc} onConfirm={openConfirmGroupModal} />}

      <WorkIncidentStrip
        incidents={workIncidents(requests, disposals, TODAY)}
        canOpenDisposal={perms.allowedTabs.includes('disposal')}
        onOpenDisposal={() => { window.location.hash = '#disposal'; }}
        onGoToCode={(item) => goToCode(item.code, item.waiting, item.backlog)}
        errors={errorReports?.length ? {
          count: openErrorReports(errorReports).length,
          summary: errorSummary,
          panel: (
            <ErrorReportList
              reports={errorReports}
              canResolve={canConfirmFrames}
              hasCode={(ref) => requestsOfCode(ref).length > 0}
              onResolve={resolveErrorReport}
              onGoToCode={(ref) => {
                const reqs = requestsOfCode(ref);
                goToCode(reqs[0].styleCode, reqs.every((r) => r.status === 'CHO_XEP'), backlogRequests(reqs, TODAY).length > 0);
              }}
            />
          ),
        } : undefined}
      />

      {errorTarget && (
        <ErrorReportDialog
          target={errorTarget}
          days={days.map((d) => d.date)}
          onClose={() => setErrorTarget(null)}
          onSent={(text) => { setErrorTarget(null); setAlertMsg({ type: 'success', text }); }}
        />
      )}

      {alertMsg && (
        <div
          role="status"
          className={`fixed inset-x-3 top-3 z-[100] mx-auto flex max-h-[60vh] max-w-xl items-start gap-2.5 overflow-y-auto rounded-lg border border-l-4 p-3.5 text-sm shadow-lg ${
            alertMsg.type === 'error'
              ? 'border-red-300 border-l-red-700 bg-red-50 text-red-900'
              : alertMsg.type === 'warning'
                ? 'border-amber-300 border-l-amber-600 bg-amber-50 text-amber-950'
                : 'border-emerald-300 border-l-emerald-700 bg-emerald-50 text-emerald-950'
          }`}
        >
          {alertMsg.type === 'success'
            ? <CheckCircle size={19} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            : <Warning size={19} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />}
          <div className="min-w-0 flex-1 break-words font-medium">{alertMsg.text}</div>
          <button type="button" onClick={() => setAlertMsg(null)} className="tap-target text-xs font-medium underline">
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
      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {canManageSchedule ? (
          <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-ink-well p-1 sm:inline-flex">
            <button
              type="button"
              onClick={() => setViewMode('BY_DAY')}
              className={`min-h-10 sm:min-h-9 min-w-0 truncate rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'BY_DAY' ? 'bg-white text-ink-accent shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
              }`}
            >
              Lịch chụp theo ngày
            </button>
            <button
              type="button"
              onClick={() => setViewMode('WAITING')}
              className={`min-h-10 sm:min-h-9 min-w-0 truncate rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'WAITING' ? 'bg-white text-ink-accent shadow-xs' : 'text-slate-600 hover:text-ink-charcoal'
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
                  {(t === 'SAN_XUAT' || t === 'MAU') && <span aria-hidden="true" className={`mr-1.5 inline-block size-2 rounded-[2px] align-middle ${WORK_TYPE_TONE[t].dot}`} />}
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

      {/* VIEW 1: WAITING QUEUE (Planner & Admin only) */}
      {canManageSchedule && viewMode === 'WAITING' && (
        <section key={`waiting-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
          {/* Mobile Cards (< md) - Grouped by Style Code */}
          <div className="divide-y divide-ink-border md:hidden">
            {waitingSections.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-muted">
                <EmptyFrameIllustration compact />
                Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
              </div>
            ) : (
              waitingSections.map((k) => <Fragment key={k.type}>{kindCard(k)}{k.groups.map((g) => {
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
                    data-style-code={g.styleCode}
                    className={`p-3.5 space-y-2 border-l-2 scroll-mt-24 ${
                      g.urgent ? 'border-l-red-700' : 'border-l-transparent'
                    } ${focusCode === g.styleCode ? FOCUS_ROW : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {renderRowTags(g, false)}
                      </div>
                      <span className="text-sm font-semibold text-ink-accent tabular-nums shrink-0">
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
                          className="rounded-lg border border-ink-border bg-white px-1.5 py-0.5 tabular-nums text-xs font-medium text-ink-accent"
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
                          className="min-h-11 w-full shrink-0 rounded-lg bg-ink-accent px-4 py-2 text-sm font-semibold text-white sm:w-auto"
                        >
                          Xếp lịch ({g.totalFrames} khung)
                        </button>
                        {renderErrorButton(g)}
                      </div>
                    )}
                  </div>
                );
              })}</Fragment>)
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
                {waitingSections.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-ink-muted">
                      <EmptyFrameIllustration compact />
                      Không có yêu cầu nào đang chờ xếp theo bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  waitingSections.map((k) => <Fragment key={k.type}>{kindRow(k, 4)}{k.groups.map((g) => {
                    const defaultDate = days.some((d) => d.date === g.earliestNeededDate)
                      ? g.earliestNeededDate
                      : days[0].date;
                    const isExpanded = Boolean(expandedReqIds[g.key]);
                    const allLabels = g.requests.flatMap((req) =>
                      g.requests.length > 1 ? [`${req.groupSize}${req.framesCount > 1 ? ` (${req.framesCount})` : ''}`] : getItemizedFrames(req)
                    );
                    const visible = isExpanded ? allLabels : allLabels.slice(0, 3);
                    return (
                      <tr key={g.key} data-style-code={g.styleCode} className={`scroll-mt-24 hover:bg-ink-paper/50 ${focusCode === g.styleCode ? FOCUS_ROW : ''}`}>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1">
                            {renderRowTags(g, false)}
                          </div>
                          <div
                            title={`${g.customer} · ${g.poNumber} · ${g.machines.join(', ')}`}
                            className="mt-1 truncate text-sm text-ink-muted"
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
                              <span className="shrink-0 rounded-lg bg-ink-accent-soft px-1.5 py-0.5 text-xs font-medium text-ink-accent tabular-nums">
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
                                  className="text-xs font-medium text-ink-accent hover:underline"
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
                                className="h-9 shrink-0 rounded-lg bg-ink-accent px-3 text-xs font-medium text-white transition-colors hover:bg-ink-accent-hover"
                              >
                                Xếp
                              </button>
                              {renderErrorButton(g)}
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted">Chờ TT căng khung</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}</Fragment>)
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* VIEW 2: SCHEDULE BY DAY / FULL WEEK (1 WEEK T2-T7) */}
      {(!canManageSchedule || viewMode === 'BY_DAY') && (
        <div className="space-y-3">
          {/* Một thanh ngày chung với Kiểm kho khung */}
          <DayStrip
            label="Chọn ngày chụp"
            selected={selectedDay}
            onSelect={setSelectedDay}
            items={[
              { key: 'WEEK', title: 'Cả tuần', count: isSampleTeam ? `${weekTotalFrames} khung` : `${weekPlanned - weekTotalFrames}/${weekPlanned} đã chụp` },
              ...dayLoadSummaries.map((d) => {
                const isPastPending = d.date < TODAY && d.remaining > 0;
                return {
                  key: d.date,
                  ...dayTitle(d.date, TODAY),
                  isToday: d.date === TODAY,
                  tone: isPastPending ? ('red' as const) : d.remaining > 0 ? ('amber' as const) : ('neutral' as const),
                  count: d.remaining > 0 ? `${d.remaining} khung` : 'Xong',
                };
              }),
            ]}
          />

          {!isSampleTeam && (
            <BacklogMenu groups={backlogGroups} filtered={hasActiveFilters} open={backlogOpen} onToggle={() => setBacklogOpen((v) => !v)}>
              <div className="divide-y divide-ink-border md:hidden">{backlogSections.map((k) => <Fragment key={k.type}>{kindCard(k)}{k.groups.map((g) => renderCard(g, true))}</Fragment>)}</div>
              <table className="hidden w-full table-fixed border-collapse text-left text-xs md:table lg:text-sm">
                {TABLE_HEAD}
                <tbody className="divide-y divide-ink-border">{backlogSections.map((k) => <Fragment key={k.type}>{kindRow(k, 3)}{k.groups.map((g) => renderRow(g, true))}</Fragment>)}</tbody>
              </table>
            </BacklogMenu>
          )}

          {(canConfirmFrames || dayErrors.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {dayErrors.map((r) => (
                  <li key={r.id} title={r.note} className={ERROR_TAG}>
                    {selectedDay === 'WEEK' && `${formatVnDateShort(r.day)}: `}{errorReportText(r)}{r.refs.length > 0 && ` (${r.refs.join(', ')})`}
                  </li>
                ))}
              </ul>
              {canConfirmFrames && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setErrorTarget({ scope: 'DAY', day: selectedDay === 'WEEK' ? TODAY : selectedDay })}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-red-800 transition-colors hover:bg-red-50 md:min-h-9"
                >
                  <WarningOctagon size={15} aria-hidden="true" /> {selectedDay === 'WEEK' ? 'Báo lỗi kế hoạch' : 'Báo lỗi ngày này'}
                </button>
              )}
            </div>
          )}

          {daySections.length === 0 && (
            <section key={`day-${selectedDay}-${typeFilter}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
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
                    className="mt-3 inline-flex min-h-9 items-center gap-1 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-accent hover:bg-ink-paper"
                  >
                    <X size={13} aria-hidden="true" /> Xóa bộ lọc
                  </button>
                )}
              </div>
            </section>
          )}
          {daySections.map((k) => (
            <section key={`day-${selectedDay}-${typeFilter}-${k.type}`} aria-labelledby={`day-${k.type}`} className="ink-panel-in min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <h3 id={`day-${k.type}`} className="border-b border-ink-border px-4 py-3 text-base font-semibold text-ink-charcoal">{kindTitle(k)}</h3>
              <div className="divide-y divide-ink-border md:hidden">{k.groups.map((g) => renderCard(g))}</div>
              <table className="hidden w-full table-fixed border-collapse text-left text-xs md:table lg:text-sm">
                {TABLE_HEAD}
                <tbody className="divide-y divide-ink-border">{k.groups.map((g) => renderRow(g))}</tbody>
              </table>
            </section>
          ))}

          {historyGroups.length > 0 && (
            <section aria-labelledby="history-title" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2">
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
                  const offPlan = g.requests.flatMap((r) => { const info = offPlanInfo(r); return info ? [{ id: r.id, frameCode: r.groupSize, ...info }] : []; });
                  const at = g.requests.map((r) => r.completedAt).filter(Boolean).sort().reverse()[0];
                  return (
                    <li key={`hist-${g.key}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                      <div className="min-w-0 flex-1 basis-full sm:basis-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">
                            <CheckCircle size={11} weight="fill" aria-hidden="true" /> Đã xong
                          </span>
                          {offPlan.length > 0 && (
                            <span className="rounded-lg bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                              {offPlan.length < g.requests.length || offPlan.some((o) => o.partial) ? 'Có phần ngoài kế hoạch' : 'Ngoài kế hoạch'}
                            </span>
                          )}
                          {isNextWeek(g.requests.map((r) => r.neededDate)) && <NextWeekTag />}
                          {renderStyleCode(g)}
                          {renderEditedBadge(g)}
                          {renderErrorTags(g)}
                          <span className="text-xs text-ink-muted">{g.machineTech}</span>
                          <span className="text-xs text-ink-muted tabular-nums">
                            {g.totalFrames} khung · {Array.from(new Set(g.requests.map((r) => r.groupSize))).join(', ')}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-muted" title={by.join(' · ')}>
                          {at ? `${at} · ` : ''}{by.join(' · ') || 'Đã xác nhận'}
                        </p>
                        {renderColors(g)}
                        {offPlan.length > 0 && (
                          <OffPlanNoteControl
                            ids={offPlan.map((o) => o.id)}
                            code={g.styleCode}
                            summary={`${g.totalFrames} khung, chụp ngày ${formatVnDateFull(historyDay)}`}
                            why={[...new Set(offPlan.map((o) => o.why))].join('. ') + (offPlan.length < g.requests.length ? ` (${[...new Set(offPlan.map((o) => o.frameCode))].join(', ')})` : '')}
                            showWhy
                            presetNote={offPlan.every((o) => o.note) ? [...new Set(offPlan.map((o) => o.note))].join('. ') : ''}
                          />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openConfirmGroupModal(g)}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-accent hover:bg-ink-accent-soft"
                      >
                        {canConfirmFrames ? 'Xem / sửa duyệt' : 'Xem chi tiết'}
                      </button>
                      {renderErrorButton(g)}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!isSampleTeam && <ShotsNotInPlan day={historyDay} requests={requests} schedule={kehoachAssignments} />}
        </div>
      )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(removingGroup)}
        title={`Bỏ ${removingGroup?.styleCodes.join(', ') ?? ''} khỏi hàng tồn?`}
        description={removingGroup ? `${removingGroup.requests.filter((r) => r.kehoachGone).map((r) => r.groupSize).join(', ')} chưa chụp xong. Phiếu tự mở lại nếu Kế hoạch đưa mã này về.` : ''}
        confirmLabel="Bỏ khỏi tồn"
        onConfirm={() => {
          removeFromBacklog(removingGroup?.requests.filter((r) => r.kehoachGone).map((r) => r.id) ?? []);
          setRemovingGroup(null);
        }}
        onCancel={() => setRemovingGroup(null)}
      />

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

      {confirmingGroup && (() => {
        const group = confirmingGroup;
        const allDone = editableRequests.length === 0 && editedDoneRequests.length === 0;
        const askColors = twinColors.length > 1 && canConfirmFrames && editableRequests.length > 0;
        // Chỉ đánh số khi có từ hai bước; bước không có thì bước sau dồn lên.
        const steps = [askColors, sizeVariants.length > 0, true];
        const step = (n: number) => (steps.filter(Boolean).length > 1 ? `${steps.slice(0, n).filter(Boolean).length}. ` : '');
        const isPartial = !canFinish && editableRequests.length > 0 && canSavePartial;
        const newTicks = modalAllItems.some((it) => it.reqStatus !== 'DA_XONG' && checkedFrames[it.key] &&
          !group.requests.find((r) => r.id === it.reqId)?.completedFrameIndices?.includes(it.globalIndex));
        // confirmingGroup là bản chụp lúc mở hộp: lấy phiếu mới nhất để thấy ngay mã vừa thêm/xóa.
        const liveReqs = scopedConfirmRequests.map((r) => requests.find((x) => x.id === r.id) ?? r).filter((r) => !r.orderCancelled);
        const extraTarget = liveReqs.find((r) => r.status !== 'DA_XONG') ?? liveReqs[0];
        const extras = liveReqs.flatMap((r) => (r.extraShotFrames ?? []).map((f) => ({ ...f, reqId: r.id })));
        const dropped = [...new Set(liveReqs.flatMap((r) => r.droppedShotKeys ?? []))];
        const submitExtra = () => {
          if (!extraTarget || !extraCode.trim()) return;
          addExtraShotFrame(extraTarget.id, extraCode, extraNote);
          setExtraCode('');
          setExtraNote('');
        };
        const rapSets = group.type === 'AD_HOC' ? [] : registerSets(liveReqs);
        // Nhiều bộ size thì ô chọn rập nằm ngay dưới từng size.
        const rapInFooter = sizeVariants.length ? [] : rapSets;
        const rapPicker = (set: (typeof rapSets)[number]) => (
          <RegisterFramePicker
            key={registerSetKey(set.ref, set.size)}
            refCode={set.ref}
            size={set.size}
            readOnly={!canConfirmFrames}
            title={[sizeVariants.length ? `Rập size ${set.label}` : 'Khung rập', new Set(rapSets.map((s) => s.ref)).size > 1 ? `mã ${set.ref}` : ''].filter(Boolean).join(', ')}
          />
        );
        const showExtras = Boolean(extraTarget) && (canConfirmFrames || extras.length > 0);
        const nhomSizes = Array.from(new Set(scopedConfirmRequests.flatMap((r) => r.nhomSize ?? []).filter(Boolean)));
        const allSizes = sortSizesNaturally(scopedConfirmRequests.flatMap((r) => r.sizes ?? []));
        const techs = Array.from(styleTechMap.get(group.styleCode) ?? []);
        const ownIds = new Set(group.requests.map((r) => r.id));
        const sharedOthers = group.type === 'AD_HOC' ? 0 : syncedRequests.filter((r) =>
          !ownIds.has(r.id) && r.status !== 'DA_XONG' && !r.orderCancelled && r.type !== 'AD_HOC' &&
          group.requests.some((own) => sharesFrameSet(own, r))).length;
        const sharedNote = group.type !== 'AD_HOC' &&
          (group.styleCodes.length > 1 || sharedOthers > 0 || group.requests.some((r) => (r.note ?? '').includes('Chung khung:')));

        /** Ô tích một lần cho cả nhóm khung (một size hoặc một mã khung). Khung đã xong chỉ bỏ tích từng cái để tránh sửa nhầm. */
        const renderTickAll = (items: ModalFrameItem[], name: string) => {
          const state = sizeTickState(items.map((it) => it.key), checkedFrames);
          return (
            <input
              type="checkbox"
              className={dialogCheckbox}
              aria-label={`Tích cả ${items.length} khung ${name}`}
              ref={(el) => { if (el) el.indeterminate = state === 'some'; }}
              checked={state === 'all'}
              disabled={!canConfirmFrames || items.every((it) => it.reqStatus === 'DA_XONG')}
              onChange={() => toggleFrames(items)}
            />
          );
        };

        const renderFrames = (items: ModalFrameItem[]) => items.map((item, i) => {
          const isChecked = Boolean(checkedFrames[item.key]);
          const isDoneItem = item.reqStatus === 'DA_XONG';
          const tag = sizeVariants.find((v) => v.frameCode === item.frameCode)?.sizeTag;
          const section = tag && item.section?.startsWith(`${tag} · `) ? item.section.slice(tag.length + 3) : item.section === tag ? undefined : item.section;
          const showSection = Boolean(section) && items[i - 1]?.section !== item.section;
          const inSection = showSection ? items.filter((it) => it.section === item.section) : [];
          return (
            <React.Fragment key={item.key}>
              {showSection && (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-ink-border bg-ink-paper px-4 py-1.5 text-xs font-medium text-ink-muted sm:px-5">
                  {/* Mục trùng nguyên cả size thì ô tích trên hàng size đã đủ. */}
                  {(!tag || inSection.length < items.length) && renderTickAll(inSection, section!)}
                  <span className="min-w-0 flex-1 break-words">{section}</span>
                  <span className="shrink-0 tabular-nums">{inSection.filter((it) => checkedFrames[it.key]).length}/{inSection.length} khung</span>
                </label>
              )}
              <label className={`flex min-h-13 cursor-pointer items-center gap-3 border-b border-ink-border px-4 py-1.5 sm:px-5 ${isDoneItem && isChecked ? 'bg-emerald-50' : 'bg-white hover:bg-ink-paper'}`}>
                <input
                  type="checkbox"
                  className={dialogCheckbox}
                  checked={isChecked}
                  disabled={!canConfirmFrames}
                  onChange={() => setCheckedFrames((prev) => ({ ...prev, ...Object.fromEntries(withTwins([item.key]).map((k) => [k, !prev[item.key]])) }))}
                />
                <FrameLabel label={item.label} table note={twinNote(item)} />
                {isDoneItem ? (
                  <span className={`w-16 shrink-0 text-xs font-medium ${isChecked ? 'text-emerald-900' : 'text-amber-900'}`}>{isChecked ? 'Đã xong' : 'Bỏ tích'}</span>
                ) : isSupportFrame(item) ? (
                  <span className="w-16 shrink-0"><span className="rounded-md bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Hỗ trợ</span></span>
                ) : !isChecked && requests.find((r) => r.id === item.reqId)?.screenEditedAt ? (
                  <span className="w-16 shrink-0 text-xs font-medium text-amber-900">Chưa chụp</span>
                ) : <span className="hidden w-16 shrink-0 lg:block" />}
              </label>
            </React.Fragment>
          );
        });

        return (
          <Dialog
            width="xl"
            title="Xác nhận khung đã chụp"
            subtitle={
              <>
                <strong className="font-semibold text-ink-charcoal">
                  {group.sizeFamilyBase || (group.styleCodes.length > 1 ? group.sharedFrameCode : group.styleCode)}
                </strong>
                {[group.sizeFamilyBase ? group.styleCodes.join(', ') : '', group.customer, [...new Set(group.machines.flatMap((m) => m.split(' / ')))].join(', ') || group.machineTech].filter(Boolean).map((x) => `, ${x}`).join('')}
              </>
            }
            onClose={closeApproval}
            footer={
              allDone ? (
                <button type="button" onClick={closeApproval} className={dialogBtn.primary}>Đóng</button>
              ) : editedDoneRequests.length > 0 ? (
                <>
                  <button type="button" onClick={closeApproval} className={dialogBtn.secondary}>Hủy</button>
                  <button type="button" onClick={handleSaveDoneEdits} className={`${dialogBtn.primary} flex-1 sm:flex-none`}>
                    Lưu sửa duyệt {editedDoneRequests.length} bộ
                  </button>
                </>
              ) : isPartial ? (
                <>
                  <div className="w-full space-y-2 text-sm text-ink-charcoal sm:flex sm:items-center sm:gap-2 sm:space-y-0">
                    <label htmlFor="partial-pause-note" className="block shrink-0 font-medium">Còn {needFrames - shotFrames} khung chưa chụp. Lý do, nếu có:</label>
                    <input
                      id="partial-pause-note"
                      list="partial-pause-reasons"
                      type="text"
                      value={partialNote}
                      onChange={(e) => setPartialNote(e.target.value)}
                      placeholder="Vd: máy K3 chèn đơn"
                      className={`${dialogInput} sm:min-w-40 sm:flex-1`}
                    />
                    {/* Điện thoại: gợi ý nằm trong ô nhập, khỏi che danh sách khung. */}
                    <datalist id="partial-pause-reasons">{PAUSE_REASONS.map((r) => <option key={r} value={r} />)}</datalist>
                    <div className="hidden gap-2 sm:flex">
                      {PAUSE_REASONS.map((preset) => (
                        <button key={preset} type="button" onClick={() => setPartialNote(preset)} className="min-h-11 whitespace-nowrap rounded-lg border border-ink-border bg-white px-3 text-xs font-medium hover:bg-ink-well">
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={actualCheckedCount <= 0}
                    onClick={handleConfirmActualComplete}
                    title="Chốt hoàn tất theo đúng số khung thực tế đã chụp (vd K3 chỉ chụp 2 khung thay vì 4 khung theo công thức mực)"
                    className={`${dialogBtn.secondary} flex-1 sm:flex-none`}
                  >
                    Chốt {actualFrames} khung, không chụp thêm
                  </button>
                  <button type="button" onClick={handleSavePartial} className={`${dialogBtn.primary} flex-1 sm:flex-none`}>
                    Lưu tạm, chụp tiếp sau
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={closeApproval} className={dialogBtn.secondary}>Hủy</button>
                  <button type="button" disabled={!canFinish} onClick={handleConfirmComplete} className={`${dialogBtn.primary} flex-1 sm:flex-none`}>
                    {!canFinish
                      ? sizeVariants.length ? 'Chọn size đã chụp' : 'Chọn khung đã chụp'
                      : fullSizeTags.length ? `Xác nhận ${sizeNames(fullSizeTags)} đã xong` : `Xác nhận đủ ${needFrames} khung`}
                  </button>
                </>
              )
            }
          >
            {(missingChecklists.length > 0 || dropped.length > 0 || enrichingChecklist || mergedPrintLabel || sharedNote || (editedDoneRequests.length > 0 && newTicks)) && (
              <div className="space-y-2 border-b border-ink-border px-4 py-3 text-sm text-ink-charcoal sm:px-5">
                {editedDoneRequests.length > 0 && newTicks && (
                  <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
                    Bấm Lưu sửa duyệt chỉ lưu phần bỏ tích. Khung vừa tích thêm cần mở lại hộp này để xác nhận.
                  </p>
                )}
                {missingChecklists.length > 0 && (
                  <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
                    Chưa có danh sách khung hoặc lịch máy từ API cho {missingChecklists.map((req) => req.groupSize).join(', ')}.
                  </p>
                )}
                {dropped.length > 0 && (
                  <details className="rounded-lg bg-amber-50 px-3 text-amber-950">
                    <summary className="min-h-11 cursor-pointer py-3">Kế hoạch đã bỏ {dropped.length} khung đã chụp</summary>
                    <ul className="space-y-1 pb-3">{dropped.map((key) => <li key={key} className="break-words">{shotKeyLabel(key)}</li>)}</ul>
                  </details>
                )}
                {enrichingChecklist && <p role="status">Đang tra chi tiết khung từ API…</p>}
                {mergedPrintLabel && <p>Hai hình in trên 1 bộ khung: {mergedPrintLabel}</p>}
                {sharedNote && (
                  <p>
                    {group.styleCodes.length > 1
                      ? `${group.styleCodes.length} mã dùng chung bộ khung này (${group.styleCodes.join(', ')}), chỉ cần xác nhận 1 lần.`
                      : 'Các phiếu cùng bộ khung này chỉ cần xác nhận 1 lần.'}
                    {sharedOthers > 0 ? ` Tự xác nhận thêm ${sharedOthers} phiếu ở ngày khác.` : ''} Khung SX báo hỏng phải xác nhận riêng.
                  </p>
                )}
              </div>
            )}

            {askColors ? (
              <fieldset className="border-b border-ink-border px-4 py-4 sm:px-5">
                <legend className="float-left mb-2 w-full text-sm font-semibold text-ink-charcoal">{step(1)}Các màu chụp riêng hay dùng chung khung?</legend>
                <div className="clear-both grid gap-2 sm:grid-cols-2">
                  {([
                    [false, 'Mỗi màu chụp riêng', `${totalConfirmFrames} khung`],
                    [true, 'Dùng chung khung trùng film', `${chosenColors ? needFrames : suggestedNeed} khung${chosenColors && needFrames !== suggestedNeed ? '' : ', app đề xuất'}`],
                  ] as const).map(([shared, name, frames]) => {
                    const on = Boolean(chosenColors) === shared;
                    return (
                      <label key={name} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border-2 px-3.5 py-2 ${on ? 'border-ink-accent bg-ink-well' : 'border-slate-300 bg-white hover:bg-ink-paper'}`}>
                        <input type="radio" name="shared-colors" className={dialogCheckbox} checked={on} onChange={() => changeSharedColors(shared ? twinColors : [])} />
                        <span className="min-w-0 text-sm">
                          <span className="block font-semibold text-ink-charcoal">{name}</span>
                          <span className="block tabular-nums text-ink-muted">{frames}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {chosenColors && twinColors.length > 2 && (
                  <div role="group" aria-label="Màu dùng chung khung" className="mt-2 flex flex-wrap items-center gap-x-5 text-sm text-ink-charcoal">
                    <span className="text-ink-muted">Màu dùng chung:</span>
                    {twinColors.map((c) => (
                      <label key={c} className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          className={dialogCheckbox}
                          checked={sharedColors.includes(c)}
                          onChange={() => changeSharedColors(twinColors.filter((x) => (x === c) !== sharedColors.includes(x)))}
                        />
                        {c}
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            ) : chosenColors && (
              <p className="border-b border-ink-border px-4 py-3 text-sm text-ink-charcoal sm:px-5">Màu {sizeNames(chosenColors)} dùng chung khung trùng film.</p>
            )}

            <div className="space-y-3 border-b border-ink-border bg-white px-4 py-4 sm:sticky sm:top-0 sm:z-10 sm:px-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink-charcoal">{sizeVariants.length ? `${step(2)}Chọn size đã chụp` : `${step(3)}Tích khung đã chụp`}</h3>
                  <p aria-live="polite" className="text-sm tabular-nums text-ink-muted">
                    Đã chụp {shotFrames}/{needFrames} khung{needFrames === modalAllItems.length && frameSplitText(modalAllItems.map((it) => it.label)) && ` (${frameSplitText(modalAllItems.map((it) => it.label))})`}{realCheckedFrames < shotFrames ? `. Gộp size nên thực chụp ${realCheckedFrames} khung` : ''}
                  </p>
                </div>
                {editableRequests.length > 0 && canConfirmFrames && (
                  <button type="button" onClick={toggleAllModalFrames} className={dialogBtn.link}>
                    {allAvailableChecked ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                  </button>
                )}
              </div>
              {sizeVariants.length > 0 && (
                <div role="group" aria-label="Size đã chụp" className="grid grid-cols-[repeat(auto-fit,minmax(3.75rem,1fr))] gap-2">
                  {sizeVariants.map((v) => {
                    const items = modalAllItems.filter((it) => it.frameCode === v.frameCode);
                    const need = countFrames(keysOf(items));
                    const ticked = countFrames(keysOf(items, true));
                    const state = sizeTickState(items.map((it) => it.key), checkedFrames);
                    const isDone = items.length > 0 && items.every((it) => it.reqStatus === 'DA_XONG');
                    const set = confirmedSets.find((codes) => codes.includes(v.frameCode));
                    const word = !items.length ? 'Chưa có khung'
                      : isDone ? (state !== 'all' ? 'Đang sửa' : set ? `Bộ ${set.map((c) => sizeVariants.find((x) => x.frameCode === c)?.sizeTag).join('+')}` : 'Đã xong')
                        : state === 'all' ? 'Đang chọn' : state === 'some' ? `Còn ${need - ticked}` : 'Chưa chụp';
                    return (
                      <button
                        key={v.frameCode}
                        type="button"
                        role="checkbox"
                        aria-checked={state === 'all' ? true : state === 'some' ? 'mixed' : false}
                        aria-label={`Size ${v.sizeTag}, ${ticked}/${need} khung, ${word}`}
                        title={v.frameCode}
                        disabled={!canConfirmFrames || isDone || !items.length}
                        onClick={() => { toggleFrames(items); setOpenSize(v.frameCode); }}
                        className={`flex min-h-24 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border-2 px-1 py-2 text-center tabular-nums transition-colors disabled:cursor-default ${
                          isDone && state === 'all' ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                            : state === 'some' || isDone ? 'border-amber-500 bg-amber-50 text-amber-950'
                              : state === 'all' ? 'border-ink-accent bg-ink-accent text-white'
                                : 'border-slate-300 bg-white text-ink-charcoal enabled:hover:bg-ink-well'
                        }`}
                      >
                        <span className="max-w-full break-words text-xl font-semibold">{v.sizeTag}</span>
                        <span className="text-sm">{ticked}/{need}</span>
                        <span className="text-xs font-medium">{word}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {canMergeSizes && canConfirmFrames && (
                <label className="flex min-h-15 cursor-pointer items-center gap-3 rounded-lg bg-ink-well px-3.5 py-2">
                  <input
                    type="checkbox"
                    className={dialogCheckbox}
                    checked={mergeSizes}
                    onChange={(e) => setMergeKey(e.target.checked ? fullSizeCodes.join('|') : null)}
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold text-ink-charcoal">Gộp khung: {sizeNames(fullSizeTags)} chụp chung 1 bộ</span>
                    <span className="block text-xs text-ink-muted">
                      {mergeSizes ? 'Số khung từng size vẫn ghi đủ, thực chụp chỉ tính 1 bộ.' : 'Không tích nếu mỗi size chụp một bộ riêng.'}
                    </span>
                  </span>
                </label>
              )}
            </div>

            {sizeVariants.length > 0 && (
              <h3 className="border-b border-ink-border px-4 pb-2 pt-4 text-sm font-semibold text-ink-charcoal sm:px-5">
                {step(3)}Kiểm từng khung
                <span className="block font-normal text-ink-muted">Bỏ tích khung chưa chụp. Size chụp đủ thì bỏ qua bước này.</span>
              </h3>
            )}

            {group.requests.some((r) => r.kehoachClosedSizes?.length) && (
              <div className="border-b border-ink-border px-4 py-2 sm:px-5">{renderClosedSizes(group)}</div>
            )}

            {sizeVariants.length > 0 ? sizeVariants.map((v) => {
              const items = modalAllItems.filter((it) => it.frameCode === v.frameCode);
              const isOpen = openSize === v.frameCode;
              return (
                <section key={v.frameCode}>
                  <div className="flex items-center border-b border-ink-border bg-ink-paper">
                  <label className="flex min-h-12 shrink-0 cursor-pointer items-center pl-4 pr-3 sm:pl-5">
                    {renderTickAll(items, `size ${v.sizeTag}`)}
                  </label>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenSize(isOpen ? null : v.frameCode)}
                    className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 pr-4 text-left text-sm hover:bg-ink-well sm:pr-5"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="font-semibold text-ink-charcoal">Size {v.sizeTag}</span>
                      <span className="ml-2 font-mono text-xs text-ink-muted">{v.frameCode}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-muted">{countFrames(keysOf(items, true))}/{countFrames(keysOf(items))} khung</span>
                    <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  </div>
                  {rapSets.some((s) => s.size === v.frameCode) && (
                    <div className="space-y-2 border-b border-ink-border px-4 py-1.5 sm:px-5">
                      {rapSets.filter((s) => s.size === v.frameCode).map(rapPicker)}
                    </div>
                  )}
                  {isOpen && <><FrameSpecHeader />{renderFrames(items)}</>}
                </section>
              );
            }) : <><FrameSpecHeader />{renderFrames(modalAllItems)}</>}

            {(rapInFooter.length > 0 || showExtras) && (
              <details className="border-b border-ink-border">
                <summary className="min-h-12 cursor-pointer px-4 py-3.5 text-sm font-medium text-ink-charcoal hover:bg-ink-paper sm:px-5">
                  {rapInFooter.length > 0 ? 'Khung rập và khung' : 'Khung'} ngoài kế hoạch{extras.length > 0 ? ` (${extras.length} khung)` : ''}
                  {rapInFooter.length > 0 && <span className="ml-3 font-normal"><RegisterFrameTag sets={rapInFooter} /></span>}
                </summary>
                <div className="space-y-4 px-4 pb-4 sm:px-5">
                  {rapInFooter.map(rapPicker)}
                  {extras.length > 0 && (
                    <ul className="space-y-2">
                      {extras.map((f) => (
                        <li key={`${f.reqId}:${f.code}`} className="flex items-center justify-between gap-2 rounded-lg bg-ink-well py-1 pl-3 pr-1 text-sm">
                          <span className="min-w-0 break-words text-ink-charcoal">
                            <span className="font-mono font-medium">{f.code}</span>
                            <span className="block text-xs text-ink-muted">{[f.note, f.by, f.at].filter(Boolean).join(', ')}</span>
                          </span>
                          {canConfirmFrames && (
                            <button
                              type="button"
                              onClick={() => removeExtraShotFrame(f.reqId, f.code)}
                              aria-label={`Xóa mã ${f.code}`}
                              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-white hover:text-red-700"
                            >
                              <X size={16} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {extraTarget && canConfirmFrames && (
                    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                        <span className="block">Mã khung chụp ngoài kế hoạch</span>
                        <input type="text" value={extraCode} onChange={(e) => setExtraCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitExtra(); } }} placeholder="Vd: 131K_DB2C_AW" className={dialogInput} />
                      </label>
                      <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                        <span className="block">Ghi chú</span>
                        <input type="text" value={extraNote} onChange={(e) => setExtraNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitExtra(); } }} placeholder="Vd: chụp thay khung hỏng" className={dialogInput} />
                      </label>
                      <button type="button" disabled={!extraCode.trim()} onClick={submitExtra} className={dialogBtn.secondary}>
                        <Plus size={16} aria-hidden="true" /> Thêm
                      </button>
                    </div>
                  )}
                </div>
              </details>
            )}

            <details>
              <summary className="min-h-12 cursor-pointer px-4 py-3.5 text-sm font-medium text-ink-charcoal hover:bg-ink-paper sm:px-5">Thông tin mã</summary>
              <div className="space-y-1.5 px-4 pb-4 text-sm text-ink-charcoal sm:px-5">
                {renderSeasonBadge(group) && <p>Mùa {renderSeasonBadge(group)}</p>}
                {nhomSizes.length > 0 && <p>Nhóm size: {nhomSizes.join(', ')}</p>}
                {allSizes.length > 0 && <p>Size: {allSizes.join(', ')}</p>}
                {techs.length > 1 && <p>Mã chạy {techs.join(' và ')}. Hộp này chỉ duyệt bộ khung {group.machineTech}.</p>}
                {renderColors(group)}
                {renderConfirmationMeta(group)}
                {group.requests.filter((r) => r.screenEditedAt).map((r) => (
                  <p key={r.id} className="text-amber-900">{r.groupSize}: sửa duyệt bởi {r.screenEditedBy ?? 'không rõ'} lúc {r.screenEditedAt}</p>
                ))}
              </div>
            </details>
          </Dialog>
        );
      })()}
    </div>
  );
};
