import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppNotification,
  AuditLogEntry,
  DayCapacityConfig,
  DemandOrder,
  DisposalRequest,
  FrameShortageAlert,
  GroupSizeDemand,
  ImportSource,
  OkReorderDecision,
  PrepRequest,
  ScreenRoomPlanRow,
  ShiftType,
  SystemSettings,
  UserRole,
  RegisterFrameRecord,
  RegisterFrameStatus,
  VerifiedFrameRecord,
  ErrorReport,
  SupportRequest,
  ExtraShotConfirm,
  OffPlanNote,
} from '../types/khungban';
import {
  buildRollingDays,
  formatVnDateFull,
  getMachineTechnology,
  INITIAL_AUDIT_LOGS,
  INITIAL_DAYS,
  INITIAL_DEMANDS,
  INITIAL_DISPOSALS,
  INITIAL_NOTIFICATIONS,
  INITIAL_REQUESTS,
  INITIAL_SETTINGS,
  ROLES,
  refreshToday,
  TODAY,
  addIsoDays,
  getWeekMonday,
} from '../data/seedData';
import { mergeStates, newRecordId, MAX_AUDIT_LOGS, MAX_NOTIFICATIONS } from '../utils/stateMerge';
import { registerSetKey } from '../utils/registerFrame';
import { missedBacklogRequests, retainMissingRequests, withBacklogFlag, backlogSince } from '../utils/backlog';
import { getOpenShootKeys, isGroupSizeWaitingShoot, pruneFrameWarehouse, pruneOldRecords, stampIsoDate, styleKey, verifiedFrameKey } from '../utils/demandScope';
import { SCREEN_ROOM_SHOT_MIN_DATE, type SampleExcelRow, type SampleParseMeta } from '../utils/excelUtils';
import {
  fetchKhungCanChup,
  fetchKhungByRef,
  remapCompletedFrames,
  resolveNoFrameCodeLabels,
  extractChecklistFromKhungResponse,
  mapKhungCanChupToDemandOrders,
  mapKhungCanChupToPrepRequests,
  mergeKehoachRequestProgress,
  isKehoachFrameOutOfPlan,
  findKehoachAssignmentsForStyle,
  getFrameApprovalVersion,
  getKehoachPlannedMachineLabel,
  getKehoachScheduledAssignments,
  getKehoachTechnology,
  syncDemandMachineWithKehoach,
  type KehoachScheduledAssignment,
  kehoachPendingDate,
  kehoachRequestDays,
  isRequestListedOnDay,
} from '../services/kehoachApi';
import { refKey as screenRefKey } from '../utils/screenRoomStatus';
import { shotRecordsFromRequests } from '../utils/shotStatus';
import { dropWrongTechStock, inStock, ticketMachine } from '../utils/stockTlkt';
import { disposalCovers, type StockFrameRow } from '../utils/stockDisposal';
import { dropAssumedConfirmations, frameStandard, isNoFrameCodeRequest, reopenStripped, sameStyleAndTech, sharesFrameSet, strippedAfterShot } from '../utils/frameSet';
import { completeRequestByShot, confirmExtraShot as confirmExtraShotRecord, EXTRA_SHOT_CONFIRMER, type ShotNotInPlan, getShotEntries, isDamagedFrameText, isDamagedOrReplacementRequest, isFileConfirmer, multiFrameSizes, reopenFileShot, reviewFileShots, shotEntriesFor, shotEntryFrames, tickRequestBySize, tickRequestByScreenColors, withTickNote } from '../utils/screenRoomTick';
import { getPermissions } from '../auth/permissions';
import { applySampleDraft, canWithdrawSample, isManualSample, sampleDetail, sampleGroupKey, sampleSheetOf, splitSample, splitSampleLines, type SampleDraft } from '../utils/sampleRequests';
import { offPlanNoteProblem, saveOffPlanNotes } from '../utils/offPlanNotes';
import { pruneSupportRequests, resolveSupport, reviveDeclined, supportDone, supportFrames, supportProblem, supportSummary, supportTicket, type SupportDraft } from '../utils/supportRequests';
import { errorReportProblem, errorReportText, pruneErrorReports, setErrorReportResolved, type ErrorReportDraft } from '../utils/errorReports';
import { useAuth } from '../auth/authStore';
import { getDataSourceInfo, withDefaultImportSourceUrls } from '../services/dataAdapter';
import { presenceQuery, isServerApiMode, serverApiRequest } from '../services/serverSync';
import { getVietnamDate, getVietnamNow } from '../utils/prepSchedule';
import { diffState } from '../../server/stateDelta.mjs';

const STORAGE_KEY = 'ink_p2_khung_ban_v08_live_data';

/**
 * Đặt ngày phiếu khung API theo màu chưa chụp sớm nhất (màu đã tích đủ khung thì bỏ qua).
 * Ví dụ mã khung chung GH0 (11/12, đã chụp) và F9W (12/12): phiếu nằm ở 12/12. Không còn khẩn nếu ngày sau hôm nay.
 */
function placeByPendingColor(r: PrepRequest, live: KehoachScheduledAssignment[] = []): PrepRequest {
  // Khớp 1-1 với lịch API: ngày = ngày lên máy của màu chưa chụp sớm nhất, máy = máy chạy mã khung này đúng ngày đó.
  const apiDate = kehoachPendingDate(r) || r.productionDate || getVietnamDate();
  const urgent = r.urgent && apiDate <= getVietnamDate();
  const sameDay = live.filter((a) => a.day === apiDate);
  const machine = getKehoachPlannedMachineLabel(sameDay.length ? sameDay : live) || r.machine;
  if (r.status === 'DA_XEP' && r.plannedDate === apiDate && r.urgent === urgent && r.machine === machine) return r;
  return { ...r, status: 'DA_XEP', plannedDate: apiDate, plannedShift: r.plannedShift ?? 'CA_1', urgent, machine };
}

interface KhungBanState {
  currentRole: UserRole;
  settings: SystemSettings;
  days: DayCapacityConfig[];
  demands: DemandOrder[];
  requests: PrepRequest[];
  disposals: DisposalRequest[];
  shortageAlerts: FrameShortageAlert[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
  importSourceUrls?: Partial<Record<ImportSource, string>>;
  registerFrames?: RegisterFrameRecord[];
  verifiedFrames?: VerifiedFrameRecord[];
  /** Phòng Bảng xác nhận đã chụp cho khung tô xanh ngoài kế hoạch / chụp thêm. */
  extraShotConfirms?: ExtraShotConfirm[];
  /** Lý do chụp của các mã ngoài kế hoạch. */
  offPlanNotes?: OffPlanNote[];
  /** Lỗi Phòng Bảng báo cho mã hàng hoặc kế hoạch trong ngày. */
  errorReports?: ErrorReport[];
  supportRequests?: SupportRequest[];
}

function upsertVerifiedFrames(
  existing: VerifiedFrameRecord[] | undefined,
  additions: Array<{ styleCode: string; machine: string; groupSize: string; verifiedAt: string; verifiedBy: string; source: 'INSPECTION' | 'SHOT'; note?: string }>
): VerifiedFrameRecord[] {
  const map = new Map<string, VerifiedFrameRecord>((existing ?? []).map((v) => [v.id, v]));
  for (const item of additions) {
    const id = verifiedFrameKey(item.styleCode, item.machine, item.groupSize);
    if (!id) continue;
    map.set(id, {
      id,
      styleCode: item.styleCode.trim(),
      machineTech: getMachineTechnology(item.machine),
      groupSize: item.groupSize.trim(),
      verifiedAt: item.verifiedAt,
      verifiedBy: item.verifiedBy,
      source: item.source,
      note: item.note,
    });
  }
  return pruneFrameWarehouse(Array.from(map.values()));
}

function removeVerifiedForStyleFrame(
  existing: VerifiedFrameRecord[] | undefined,
  styleCode: string,
  groupSize?: string,
  machine?: string
): VerifiedFrameRecord[] {
  const list = existing ?? [];
  if (list.length === 0) return list;
  const sKey = styleKey(styleCode || '');
  const gKey = String(groupSize || '').trim().normalize('NFC').toUpperCase();
  const techKey = machine ? getMachineTechnology(machine).trim().toUpperCase() : '';
  return list.filter((v) => {
    if (styleKey(v.styleCode) !== sKey) return true;
    if (gKey && gKey !== 'KHÔNG CÓ MÃ KHUNG' && v.groupSize.trim().normalize('NFC').toUpperCase() !== gKey) return true;
    if (techKey && v.machineTech.trim().toUpperCase() !== techKey) return true;
    return false;
  });
}

interface DayLoadSummary {
  date: string;
  label: string;
  sanXuat: number;
  mau: number;
  adHoc: number;
  total: number;
  capacity: number;
  sampleCap: number;
  sampleExceeded: boolean;
  utilizationPct: number;
  over: number;
  under: number;
  overtimeApproved: boolean;
  remaining: number; // khung còn phải chụp của các phiếu liệt kê trong ngày (isRequestListedOnDay), số ở menu và thanh ngày
  plannedRemaining: number; // như remaining nhưng chỉ phiếu xếp đúng ngày này: mỗi khung tính một lần, dùng cộng cả tuần
}

interface KhungBanContextValue extends KhungBanState {
  setCurrentRole: (role: UserRole) => void;
  syncError: string | null;
  dayLoadSummaries: DayLoadSummary[];
  // F-KB-02: Warehouse inspection
  markGroupSizeReady: (demandId: string, gsId: string, note?: string) => void;
  submitInspectionNeedPrep: (params: {
    demandId: string;
    gsId: string;
    framesCount: number;
    selectedLayers: string[];
    neededDate: string;
    urgent: boolean;
    frameDamaged?: boolean;
    note?: string;
    frameInUseAtMachine?: string;
    expectedReturnTime?: string;
  }) => { requestId: string; duplicateWarning?: string };
  // F-KB-03 & F-KB-04: Scheduling & Capacity
  scheduleRequest: (requestId: string, plannedDate: string, plannedShift: ShiftType) => { ok: boolean; error?: string; warning?: string };
  unscheduleRequest: (requestId: string) => void;
  /** Bỏ khỏi danh sách tồn các phiếu Kế hoạch không còn trả về. Kế hoạch trả lại thì phiếu tự mở lại. */
  removeFromBacklog: (requestIds: string[]) => void;
  savePartialProgress: (requestId: string, completedFrameIndices: number[], partialNote: string, expectedVersion: string, sharedColors?: string[]) => void;
  /** Ghi mã khung Phòng Bảng chụp ngoài danh sách kế hoạch của phiếu. */
  addExtraShotFrame: (requestId: string, code: string, note: string) => void;
  removeExtraShotFrame: (requestId: string, code: string) => void;
  /** Tự ghi xác nhận đã chụp cho các mục tô xanh chưa ghi. */
  confirmExtraShots: (items: ShotNotInPlan[]) => void;
  saveOffPlanNote: (ids: string[], code: string, reason: string, note: string) => void;
  markRequestDone: (
    requestId: string,
    expectedVersion: string,
    actualOverride?: { checkedIndices?: number[]; siblingIndices?: Record<string, number[]>; actualNote?: string },
    mergedFrameCodes?: string[],
    sharedColors?: string[]
  ) => void;
  /** Sửa duyệt phiếu đã xong: mở lại, giữ các khung còn tích; không tự tích theo file Phòng Bảng nữa. */
  reopenRequest: (requestId: string, keepIndices: number[]) => void;
  toggleDayOvertime: (date: string) => void;
  updateSettings: (patch: Partial<SystemSettings>) => void;
  // F-KB-05: Ad-hoc
  addSupportRequest: (draft: SupportDraft) => void;
  /** Phòng Bảng nhận, kèm giờ dự kiến xong. Không có lựa chọn từ chối: sản xuất phải có khung để chạy tiếp. */
  answerSupportRequest: (id: string, answer: { readyDate: string; readyTime: string }) => void;
  /** Người gửi rút lại khi Phòng Bảng chưa nhận. */
  withdrawSupportRequest: (id: string) => void;
  /** Phòng Mẫu gửi đề nghị mới, hoặc sửa đề nghị chưa chụp (editingId). */
  saveSampleRequest: (draft: SampleDraft, editingId?: string) => void;
  withdrawSampleRequest: (id: string) => void;
  // F-KB-06: Disposal & Frame shortage alert
  reportFrameShortageToPlanner: (params: {
    machineTech: string;
    frameSize: string;
    quantityNeeded: number;
    note?: string;
  }) => void;
  approveShortageProposal: (
    alertId: string,
    proposals: Array<{
      disposalId?: string;
      styleCode: string;
      customer: string;
      artworkCode: string;
      groupSize: string;
      colorLayer: string;
      machineTech: string;
      frameSize: string;
      framesCount: number;
      lastRunDate: string;
    }>
  ) => void;
  resolveShortageAlert: (alertId: string) => void;
  /** Hủy bộ khung chọn trong kho: người có quyền duyệt thì duyệt luôn, người khác thì gửi Kế hoạch. */
  disposeStockFrames: (rows: StockFrameRow[], reason: string) => void;
  /** Ghi kết quả so TLKT của các bộ chờ vào kho. */
  saveStockChecks: (results: Array<{ id: string; verifiedAt: string; ok: boolean; note: string }>) => void;
  /** Người kiểm kho xác nhận bộ chưa khớp TLKT có thật trong kho. */
  confirmStockFrame: (id: string) => void;
  approveNgDisposal: (disposalId: string, approve: boolean, note?: string) => void;
  decideOkDisposal: (disposalId: string, decision: OkReorderDecision, keepUntilDate?: string, note?: string) => void;
  executeDisposalByWarehouse: (disposalId: string, note?: string) => void;
  // F-KB-01 Sample upload & live API sync
  importSampleRows: (rows: SampleExcelRow[], format: SampleParseMeta['format'], viaApi: boolean, auto?: boolean) => { count: number; frames: number };
  saveImportSourceUrl: (source: ImportSource, url: string) => void;
  reconcileScreenRoomShotRows: (rows: ScreenRoomPlanRow[]) => number;
  enrichRequestChecklist: (
    requestIds: string[],
    patch: { framesCount: number; selectedLayers: string[]; frameApprovalKeys: string[]; artworkCode?: string; kehoachChecklistFrom?: string }
  ) => void;
  realtimeSync: {
    loading: boolean;
    lastSyncAt: string | null;
    datasetVersion: number | null;
    syncRun: number | null;
    from: string | null;
    to: string | null;
    totalItems: number;
    chuaCount: number;
    chuaCoMaKhungCount: number;
    error: string | null;
  };
  triggerRealtimeSync: (from?: string, to?: string) => Promise<void>;
  kehoachAssignments: KehoachScheduledAssignment[];
  /** Kế hoạch tuần sau: chỉ để nhận ra mã chụp trước, không tạo phiếu và không cộng vào số khung cần chụp. */
  nextWeekAssignments: KehoachScheduledAssignment[];
  // KHSX exception simulators (EC-KB-01, EC-KB-02, EC-KB-03, EC-KB-09)
  // Notifications
  markNotificationRead: (id: string) => void;
  setRegisterFrame: (ref: string, status: RegisterFrameStatus, sharedWith?: string | null, size?: string) => void;
  markAllNotificationsRead: () => void;
  addErrorReport: (draft: ErrorReportDraft) => void;
  resolveErrorReport: (id: string, done: boolean) => void;
}

const KhungBanContext = createContext<KhungBanContextValue | null>(null);

function getVnClockParts(): { dd: string; mm: string; yyyy: string; hh: string; min: string } {
  const iso = getVietnamDate();
  const [yyyy, mm, dd] = iso.split('-');
  const d = new Date();
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  const [hh, min] = timeParts.split(':');
  return { dd, mm, yyyy, hh, min };
}

function nowStr(): string {
  const { dd, mm, hh, min } = getVnClockParts();
  return `${dd}/${mm} ${hh}:${min}`;
}

function nowFullStr(): string {
  const { dd, mm, yyyy, hh, min } = getVnClockParts();
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function refreshRollingDays(savedDays?: DayCapacityConfig[]): DayCapacityConfig[] {
  const today = getVietnamDate();
  const fresh = buildRollingDays(today, 6);
  if (!Array.isArray(savedDays) || savedDays.length === 0) return fresh;
  const byDate = new Map(savedDays.map((d) => [d.date, d]));
  return fresh.map((day) => {
    const prev = byDate.get(day.date);
    if (!prev) return day;
    return {
      ...day,
      baseCapacity: prev.baseCapacity ?? day.baseCapacity,
      overtimeApproved: Boolean(prev.overtimeApproved),
      overtimeCapacity: prev.overtimeCapacity ?? day.overtimeCapacity,
      note: prev.note,
    };
  });
}

function loadInitialState(): KhungBanState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const savedState = JSON.parse(raw) as KhungBanState & { productionWorkbook?: unknown };
      delete savedState.productionWorkbook;
      return {
        ...savedState,
        days: refreshRollingDays(savedState.days),
        importSourceUrls: withDefaultImportSourceUrls(savedState.importSourceUrls),
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    currentRole: 'CANH_KHUNG_LEAD',
    settings: INITIAL_SETTINGS,
    days: refreshRollingDays(INITIAL_DAYS),
    demands: INITIAL_DEMANDS,
    requests: INITIAL_REQUESTS,
    disposals: INITIAL_DISPOSALS,
    shortageAlerts: [],
    notifications: INITIAL_NOTIFICATIONS,
    auditLogs: INITIAL_AUDIT_LOGS,
    importSourceUrls: withDefaultImportSourceUrls(),
  };
}

function getDayLoadSummaries(
  days: DayCapacityConfig[], requests: PrepRequest[], sampleMaxPercent: number, assignments: KehoachScheduledAssignment[]
): DayLoadSummary[] {
  const runDays = new Map(
    requests.filter((r) => r.status === 'DA_XEP' && !r.orderCancelled).map((r) => [r.id, kehoachRequestDays(assignments, r)])
  );
  const frameKey = (r: PrepRequest) =>
    r.id.startsWith('KCC-REQ:') && r.type !== 'AD_HOC' && !isNoFrameCodeRequest(r) && r.groupSize.trim() ? `${r.groupSize.trim().toUpperCase()}|${frameStandard(r)}` : r.id;
  // Cùng mã khung trong ngày chỉ tính một bộ (lấy phiếu còn nhiều khung nhất).
  const framesLeft = (list: PrepRequest[]) => {
    const byFrame = new Map<string, number>();
    for (const r of list) {
      const left = r.status === 'DA_XONG' ? 0 : Math.max(0, r.framesCount - (r.completedFrameIndices?.length ?? 0));
      byFrame.set(frameKey(r), Math.max(byFrame.get(frameKey(r)) ?? 0, left));
    }
    return Array.from(byFrame.values()).reduce((s, n) => s + n, 0);
  };
  return days.map((day) => {
    const scheduledAll = requests.filter(
      (r) => (r.status === 'DA_XEP' || r.status === 'DA_XONG') && r.plannedDate === day.date && !r.orderCancelled
    );
    // Lệnh trễ do API dồn sang hôm nay là tồn từ trước: tách riêng, không tính vào tải trong ngày.
    const scheduled = scheduledAll.filter((r) => !r.kehoachLate);
    // Deduplicate physical frame count for non-AD_HOC KCC-REQ items sharing the same code khung on the same day
    // (including OV frame codes that appear under both MTĐ and Oval).
    const seenSharedFrames = new Map<string, number>();
    const dedupedScheduled: PrepRequest[] = [];
    for (const r of scheduled) {
      if (r.id.startsWith('KCC-REQ:') && r.type !== 'AD_HOC' && !isNoFrameCodeRequest(r) && r.groupSize.trim()) {
        const key = frameKey(r);
        const prevIdx = seenSharedFrames.get(key);
        if (prevIdx !== undefined) {
          if (r.framesCount > dedupedScheduled[prevIdx].framesCount) {
            dedupedScheduled[prevIdx] = r;
          }
          continue;
        }
        seenSharedFrames.set(key, dedupedScheduled.length);
      }
      dedupedScheduled.push(r);
    }
    const sanXuat = dedupedScheduled.filter((r) => r.type === 'SAN_XUAT').reduce((s, r) => s + r.framesCount, 0);
    const mau = dedupedScheduled.filter((r) => r.type === 'MAU').reduce((s, r) => s + r.framesCount, 0);
    const adHoc = dedupedScheduled.filter((r) => r.type === 'AD_HOC').reduce((s, r) => s + r.framesCount, 0);
    const total = sanXuat + mau + adHoc;
    const plannedRemaining = dedupedScheduled.reduce(
      (s, r) => s + (r.status === 'DA_XONG' ? 0 : Math.max(0, r.framesCount - (r.completedFrameIndices?.length ?? 0))),
      0
    );
    const remaining = framesLeft(requests.filter((r) => isRequestListedOnDay(r, day.date, runDays.get(r.id) ?? [])));
    const capacity = day.overtimeApproved ? day.overtimeCapacity : day.baseCapacity;
    const sampleCap = Math.floor((capacity * sampleMaxPercent) / 100);
    return {
      date: day.date,
      label: day.label,
      sanXuat,
      mau,
      adHoc,
      total,
      capacity,
      sampleCap,
      sampleExceeded: mau > sampleCap,
      utilizationPct: capacity > 0 ? Math.round((total / capacity) * 100) : 0,
      over: Math.max(0, total - capacity),
      under: Math.max(0, capacity - total),
      overtimeApproved: day.overtimeApproved,
      remaining,
      plannedRemaining,
    };
  });
}

function stableHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36).toUpperCase();
}

/**
 * Nạp dòng file mẫu: nhóm mới thì tạo phiếu; nhóm đã có (file Phòng Mẫu) thì cập nhật số khung và khung đã hoàn thành.
 * Khung file ghi "đã hoàn thành" (X) tính là đã xong. Khung Phòng Bảng đã duyệt tay giữ nguyên (khớp theo nhãn khung).
 * Phiếu đã sửa duyệt tay (screenTickManual) thì không tự tích theo file nữa.
 * Mỗi hình in một phiếu: phiếu cũ gộp nhiều hình in thì tách ra, khung đã tích đi theo; phiếu Phòng Mẫu nhập hoặc sửa tay giữ nguyên.
 */
export function applySampleRows(
  prev: KhungBanState,
  allRows: SampleExcelRow[],
  format: SampleParseMeta['format'],
  auto: boolean,
  stamp: string
): { requests: PrepRequest[]; added: PrepRequest[]; updated: number } {
  const rows = allRows.filter((row) => !row.detailOnly);
  const baseOf = (row: SampleExcelRow) => sampleGroupKey(row.maMau, row.khachHang, row.ngayCanMau, row.congNghe || 'Bàn mẫu');
  const keyOf = (row: SampleExcelRow) => sampleGroupKey(row.maMau, row.khachHang, row.ngayCanMau, row.congNghe || 'Bàn mẫu', row.sampleSheet?.lines[0]?.detail ?? '');
  const reqBase = (r: PrepRequest) => sampleGroupKey(r.styleCode, r.customer, r.neededDate, r.machine);
  const reqKey = (r: PrepRequest, detail = sampleDetail(r)) => sampleGroupKey(r.styleCode, r.customer, r.neededDate, r.machine, detail);
  const isFileSample = (r: PrepRequest) => r.type === 'MAU' && !r.orderCancelled && !isManualSample(r);
  // Tra theo khóa một hình in, hoặc khóa chung của ref (mọi hình in).
  const indexRows = (list: SampleExcelRow[]) => {
    const map = new Map<string, SampleExcelRow[]>();
    for (const row of list) for (const key of [baseOf(row), keyOf(row)]) map.set(key, [...(map.get(key) ?? []), row]);
    return map;
  };
  const history = indexRows(allRows.filter((row) => row.detailOnly));
  const fileRows = indexRows(format === 'INKAVA_MAU' ? rows : []);
  const importId = Date.now().toString(36);
  const layersOf = (row: SampleExcelRow) => (row.frameDetails && row.frameDetails.length > 0 ? row.frameDetails : [`${row.soMau} màu theo file mẫu`]);
  const fileDone = (row: SampleExcelRow) => Array.from(new Set(row.doneFrameIndices ?? [])).filter((i) => i >= 0 && i < row.soMau).sort((a, b) => a - b);
  const doneBy = 'Phòng Mẫu (đã hoàn thành trong file)';
  // Khung file ghi đã hoàn thành: lấy ngày cần làm ngày xong nếu đã qua (không hiện nhầm vào "Đã chụp hôm nay").
  const doneStampOf = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < getVietnamDate() ? formatVnDateFull(day) : stamp);
  const doneStamp = (row: SampleExcelRow) => doneStampOf(row.ngayCanMau);

  let updated = 0;
  const seenIds = new Set(prev.requests.map((r) => r.id));
  const autoId = (key: string) => `MAU-AUTO-${stableHash(key)}`;
  // Bản cũ từng đổi máy của mẫu theo lịch sản xuất cùng ref: id tính theo nội dung file nên vẫn tìm lại được dòng gốc.
  const rowById = new Map((format === 'INKAVA_MAU' ? allRows : []).flatMap((row) => [[autoId(baseOf(row)), row], [autoId(keyOf(row)), row]] as const));
  const restored = prev.requests.map((req) => {
    const row = isFileSample(req) ? rowById.get(req.id) : undefined;
    const machine = row?.congNghe || 'Bàn mẫu';
    if (!row || req.sampleFileKey || req.machine === machine) return req;
    updated += 1;
    return { ...req, machine, productionDate: req.neededDate };
  });
  const split = restored.flatMap((req) => {
    const own = isFileSample(req) && !req.sampleFileKey ? fileRows.get(reqBase(req)) : undefined;
    if (!own) return [req];
    // Phiếu nạp trước khi lưu từng dòng: khung khớp đúng file thì lấy hình in của từng dòng theo file.
    const matches = !req.sampleSheet && JSON.stringify(own.flatMap(layersOf)) === JSON.stringify(req.selectedLayers);
    const parts = splitSample(req, matches ? own.flatMap((row) => row.sampleSheet?.lines ?? []) : sampleSheetOf(req).lines);
    if (parts.length < 2) return [req];
    updated += 1;
    const ids = parts.map((part) => autoId(reqKey(part)));
    const keep = Math.max(0, ids.indexOf(req.id));
    return parts.map((part, i) => {
      const row = fileRows.get(reqKey(part))?.[0];
      const byFile = !row || fileDone(row).length >= row.soMau;
      return {
        ...part,
        id: i === keep ? req.id : ids[i],
        ...(row && { neededTime: row.khungGio, urgent: row.mucUuTien === 'CAO', note: row.note || part.note }),
        ...(part.status !== 'DA_XONG' ? { completedAt: undefined, completedBy: undefined } : req.status !== 'DA_XONG' && {
          completedAt: (!byFile && req.partialUpdatedAt) || doneStampOf(req.neededDate),
          completedBy: byFile ? doneBy : req.partialUpdatedBy ?? 'Phòng Bảng',
        }),
      };
    });
  });
  // Một hình in chỉ giữ một phiếu tự nạp: phiếu có trước, cộng khung đã tích của phiếu trùng.
  const firstOf = new Map<string, PrepRequest>();
  for (const req of split) {
    if (!req.id.startsWith('MAU-AUTO-') || !isFileSample(req) || req.sampleFileKey || !fileRows.has(reqKey(req))) continue;
    const key = reqKey(req);
    const other = firstOf.get(key);
    const [main, twin] = other && req.id !== autoId(key) && other.id === autoId(key) ? [req, other] : [other ?? req, other && req];
    if (!twin) { firstOf.set(key, main); continue; }
    updated += 1;
    const doneOne = [main, twin].find((r) => r.status === 'DA_XONG');
    const sameFrames = JSON.stringify(main.selectedLayers) === JSON.stringify(twin.selectedLayers);
    firstOf.set(key, main.screenTickManual || !sameFrames ? main : {
      ...main,
      completedFrameIndices: [...new Set([main, twin].flatMap((r) => (r.status === 'DA_XONG' ? r.selectedLayers.map((_, i) => i) : r.completedFrameIndices ?? [])))].sort((a, b) => a - b),
      ...(doneOne && { status: 'DA_XONG' as const, completedAt: doneOne.completedAt, completedBy: doneOne.completedBy }),
    });
  }
  const placed = new Set<string>();
  const current = split.flatMap((req) => {
    const only = req.id.startsWith('MAU-AUTO-') && isFileSample(req) && !req.sampleFileKey ? firstOf.get(reqKey(req)) : undefined;
    if (!only) return [req];
    if (placed.has(only.id)) return [];
    placed.add(only.id);
    return [only];
  });
  for (const r of current) seenIds.add(r.id);

  // Dòng file đã có phiếu. Phiếu sửa tay lúc còn gộp giữ khóa chung của ref, nên nhận hết các hình in.
  const wholeRef = (r: PrepRequest) => r.sampleFileKey?.split('","').length === 4;
  const known = new Set(current.filter((r) => r.type === 'MAU' && !r.orderCancelled).flatMap((r) => {
    const details = splitSampleLines(sampleSheetOf(r).lines).map((g) => g[0].detail);
    const whole = wholeRef(r) || (isManualSample(r) && details.includes(''));
    return [r.sampleFileKey ?? '', ...details.map((detail) => reqKey(r, detail)), ...(whole ? [reqBase(r)] : [])];
  }));
  let newRows = format === 'INKAVA_MAU' ? rows.filter((row) => !known.has(keyOf(row)) && !known.has(baseOf(row))) : rows;
  // File sửa chữ ở ô chi tiết: đúng một phiếu mất dòng và một dòng chưa có phiếu thì là cùng một mẫu.
  // Phiếu đã chụp mà khung khác thì coi là hình in khác, không chuyển dấu tích sang.
  const renamed = new Map<string, SampleExcelRow>();
  for (const row of format === 'INKAVA_MAU' ? newRows : []) {
    if (newRows.filter((q) => baseOf(q) === baseOf(row)).length > 1) continue;
    const lost = current.filter((r) => isFileSample(r) && !r.sampleFileKey && reqBase(r) === baseOf(row) && !fileRows.has(reqKey(r)) && !history.has(reqKey(r)));
    if (lost.length !== 1 || ((lost[0].status === 'DA_XONG' || lost[0].completedFrameIndices?.length) && JSON.stringify(lost[0].selectedLayers) !== JSON.stringify(layersOf(row)))) continue;
    renamed.set(lost[0].id, row);
  }
  const renamedRows = new Set(renamed.values());
  newRows = newRows.filter((row) => !renamedRows.has(row));

  const builtReqs: PrepRequest[] = newRows.map((row, i) => {
    const done = fileDone(row);
    const allDone = done.length >= row.soMau;
    return {
      id: auto
        ? autoId(keyOf(row))
        : `MAU-${importId}-${i + 1}`,
      styleCode: row.maMau,
      poNumber: `MẪU-${row.khachHang.slice(0, 3).toUpperCase()}`,
      customer: row.khachHang,
      artworkCode: row.hinhIn,
      machine: row.congNghe || 'Bàn mẫu',
      type: 'MAU',
      groupSize: row.groupSize,
      selectedLayers: layersOf(row),
      framesCount: row.soMau,
      productionDate: row.ngayCanMau,
      neededDate: row.ngayCanMau,
      neededTime: row.khungGio,
      urgent: row.mucUuTien === 'CAO',
      note: row.note || `Đề nghị: ${row.nguoiPhuTrach} | Ưu tiên: ${row.mucUuTien}`,
      status: allDone ? 'DA_XONG' : 'DA_XEP',
      plannedDate: row.ngayCanMau || prev.days[0]?.date,
      plannedShift: 'CA_1',
      completedFrameIndices: done.length ? done : undefined,
      completedAt: allDone ? doneStamp(row) : undefined,
      completedBy: allDone ? doneBy : undefined,
      createdBy: ROLES[prev.currentRole].userName,
      createdAt: stamp,
      artworkLocked: true,
      sampleSheet: row.sampleSheet,
    };
  });
  // Tự nạp: id theo nội dung, nên bỏ dòng đã có (kể cả do máy khác nạp) và dòng lặp ngay trong file.
  const added = auto ? builtReqs.filter((r) => !seenIds.has(r.id) && seenIds.add(r.id)) : builtReqs;

  // Nhóm đã có: cập nhật theo file (chỉ định dạng file Phòng Mẫu).
  const requests = current.map((req) => {
    if (!isFileSample(req)) return req;
    if (req.sampleFileKey) {
      // Phòng Mẫu đã sửa trên app: giữ bản sửa, chỉ nhận khi file ghi đã hoàn thành hết.
      const src = fileRows.get(req.sampleFileKey) ?? fileRows.get(wholeRef(req) ? reqBase(req) : reqKey(req));
      if (!src || req.status === 'DA_XONG' || req.screenTickManual || src.some((row) => fileDone(row).length < row.soMau)) return req;
      updated += 1;
      return { ...req, status: 'DA_XONG' as const, completedFrameIndices: req.selectedLayers.map((_, i) => i), completedAt: doneStamp(src[0]), completedBy: doneBy };
    }
    const row = fileRows.get(reqKey(req))?.[0] ?? renamed.get(req.id);
    if (!row) {
      const past = req.sampleSheet ? undefined : [history.get(reqKey(req)), history.get(reqBase(req))]
        .find((list) => list && JSON.stringify(list.flatMap((h) => h.frameDetails ?? [])) === JSON.stringify(req.selectedLayers));
      if (!past?.[0].sampleSheet) return req;
      updated += 1;
      return { ...req, sampleSheet: { ...past[0].sampleSheet, lines: past.flatMap((h) => h.sampleSheet?.lines ?? []) } };
    }
    const layers = layersOf(row);
    // Khung đã tích trước đó (tay hoặc file) giữ lại theo nhãn.
    const prevDone = req.status === 'DA_XONG' ? req.selectedLayers.map((_, i) => i) : req.completedFrameIndices ?? [];
    const pool = new Map<string, number>();
    for (const i of prevDone) { const l = req.selectedLayers[i]; if (l !== undefined) pool.set(l, (pool.get(l) ?? 0) + 1); }
    const keep = new Set<number>(req.screenTickManual ? [] : fileDone(row));
    layers.forEach((l, i) => {
      const n = pool.get(l) ?? 0;
      if (n > 0) { keep.add(i); pool.set(l, n - 1); }
    });
    const indices = Array.from(keep).filter((i) => i < row.soMau).sort((a, b) => a - b);
    const allDone = indices.length >= row.soMau;
    const sameLayers = JSON.stringify(layers) === JSON.stringify(req.selectedLayers);
    const sameDone = req.status === 'DA_XONG' ? allDone : JSON.stringify(indices) === JSON.stringify(req.completedFrameIndices ?? []) && !allDone;
    const sameSheet = JSON.stringify(row.sampleSheet) === JSON.stringify(req.sampleSheet);
    if (sameLayers && row.soMau === req.framesCount && sameDone && sameSheet) return req;
    updated += 1;
    return {
      ...req,
      artworkCode: row.hinhIn,
      groupSize: row.groupSize,
      selectedLayers: layers,
      framesCount: row.soMau,
      sampleSheet: row.sampleSheet,
      completedFrameIndices: indices,
      status: allDone ? ('DA_XONG' as const) : req.status === 'DA_XONG' ? ('DA_XEP' as const) : req.status,
      plannedDate: req.plannedDate || row.ngayCanMau,
      completedAt: allDone ? (req.status === 'DA_XONG' ? req.completedAt : doneStamp(row)) : undefined,
      completedBy: allDone ? (req.status === 'DA_XONG' ? req.completedBy : doneBy) : undefined,
    };
  });
  return { requests: [...added, ...requests], added, updated };
}

export const KhungBanProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const apiMode = isServerApiMode();
  const [state, setState] = useState<KhungBanState>(loadInitialState);

  const serverVersionRef = useRef<number>(0);
  // Đếm mỗi lần bắt đầu/kết thúc lưu lên server: kéo dữ liệu về bị lưu chen ngang thì bỏ qua kết quả cũ.
  const putEpochRef = useRef(0);
  const putInFlightRef = useRef(false);
  const hydratedRef = useRef<boolean>(!apiMode);
  const applyingRemoteRef = useRef<boolean>(false);
  const lastSavedJsonRef = useRef<string>('');
  // Còn thay đổi chưa lên server: cảnh báo trước khi đóng hoặc tải lại trang.
  const unsavedRef = useRef(false);
  const sendFullStateRef = useRef(false);
  const stateRef = useRef<KhungBanState | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const retryTimerRef = useRef<number | undefined>(undefined);
  const retryFailsRef = useRef(0);
  const lastKccKeyRef = useRef<string>('');
  const kccInFlightRef = useRef<boolean>(false);
  const [kehoachAssignments, setKehoachAssignments] = useState<KehoachScheduledAssignment[]>([]);
  const [nextWeekAssignments, setNextWeekAssignments] = useState<KehoachScheduledAssignment[]>([]);

  const [realtimeSync, setRealtimeSync] = useState<KhungBanContextValue['realtimeSync']>({
    loading: false,
    lastSyncAt: null,
    datasetVersion: null,
    syncRun: null,
    from: null,
    to: null,
    totalItems: 0,
    chuaCount: 0,
    chuaCoMaKhungCount: 0,
    error: null,
  });

  const triggerRealtimeSync = async (from?: string, to?: string) => {
    // Chưa tải xong dữ liệu chung thì chờ: áp kế hoạch lúc này sẽ bị bản trên server đè mất.
    if (kccInFlightRef.current || !hydratedRef.current) return;
    // Phòng Mẫu chỉ gửi đề nghị mẫu; áp kế hoạch sẽ đổi phiếu sản xuất.
    if (currentUser?.role === 'SAMPLE_TEAM') return;
    kccInFlightRef.current = true;
    setRealtimeSync((prev) => ({ ...prev, loading: true }));
    try {
      // Mặc định đồng bộ trọn tuần hiện tại (Thứ 2 -> Chủ Nhật) để không mất các mã đầu tuần.
      const weekStart = from ?? getWeekMonday(TODAY);
      const weekEnd = to ?? addIsoDays(weekStart, 6);
      const resp = await fetchKhungCanChup(weekStart, weekEnd);
      if (!from && !to) {
        // Lỗi thì giữ bản trước: chỉ mất nhãn "Tuần sau", không ảnh hưởng kế hoạch tuần này.
        void fetchKhungCanChup(addIsoDays(weekStart, 7), addIsoDays(weekStart, 13))
          .then((next) => setNextWeekAssignments(getKehoachScheduledAssignments(next)))
          .catch(() => {});
      }
      const assignments = getKehoachScheduledAssignments(resp);
      const syncKey = JSON.stringify([resp.from, resp.to, resp.asOf?.datasetVersion, resp.asOf?.syncRun, assignments]);
      const chuaCount = (resp.items || []).filter((it) => it.chupKhung?.state === 'chua').length;
      const chuaCoMaKhungCount = Array.isArray(resp.chuaCoMaKhung) ? resp.chuaCoMaKhung.length : 0;

      const isChanged = syncKey !== lastKccKeyRef.current || Boolean(from || to);
      if (isChanged) {
        lastKccKeyRef.current = syncKey;
        setKehoachAssignments(assignments);
        const incomingOrders = mapKhungCanChupToDemandOrders(resp);
        const { pendingRequests, completedIds } = mapKhungCanChupToPrepRequests(resp);
        // Bù tồn: 31 ngày trước tuần này (API cho tối đa 31 ngày một lần).
        // shortcut: lỗi thì bỏ qua, lần đồng bộ có dữ liệu mới sau đó thử lại.
        const past = !from && !to
          ? await fetchKhungCanChup(addIsoDays(weekStart, -31), addIsoDays(weekStart, -1))
              .then(mapKhungCanChupToPrepRequests)
              .catch(() => null)
          : null;

        setState((current) => {
          const prev = { ...current, ...dropAssumedConfirmations(current, TODAY) };
          const existingReqById = new Map(prev.requests.map((request) => [request.id, request]));
          const mergedKccReqs = pendingRequests.map((incoming) => {
            const previous = existingReqById.get(incoming.id);
            return previous ? mergeKehoachRequestProgress(incoming, reopenStripped(previous, prev.disposals)) : incoming;
          });
          const requestsByGroup = new Map(mergedKccReqs.map((req) => [req.groupSizeId, req]));
          const existingById = new Map(prev.demands.map((d) => [d.id, d]));
          const currentWeekStart = getWeekMonday(TODAY);
          const openShootKeys = getOpenShootKeys(mergedKccReqs);
          const disposedKeys = new Set(
            prev.disposals
              .filter((dp) => dp.status === 'CHO_DUYET_NG' || dp.status === 'CHO_DUYET_OK' || dp.status === 'DA_DUYET_CHO_HUY' || dp.status === 'DA_HUY')
              .map((dp) => `${styleKey(dp.styleCode)}|${String(dp.groupSize || '').trim().normalize('NFC').toUpperCase()}`)
          );
          // Khung SX báo thiếu mà chưa chụp bù: không nơi nào được tự báo đủ, kể cả lệnh của mùa khác.
          const missingKeys = new Set(prev.demands.flatMap((d) => d.orderCancelled ? [] : d.groupSizes
            .filter((g) => g.inspectionStatus === 'CAN_CANH').map((g) => verifiedFrameKey(d.styleCode, d.machine, g.groupSize))));
          const notInStock = (sc: string, machine: string, gs: string) =>
            disposedKeys.has(`${styleKey(sc)}|${String(gs || '').trim().normalize('NFC').toUpperCase()}`) || missingKeys.has(verifiedFrameKey(sc, machine, gs));

          // Kho chứa khung chỉ ghi khung đã kiểm kho đủ hoặc đã chụp xong, không suy từ việc đơn đã chạy trước tuần này.
          const storedFrames = dropWrongTechStock(prev.verifiedFrames, prev.requests);
          const existingVerifiedIds = new Set((storedFrames ?? []).map((v) => v.id));
          const backfillVerified: Array<{ styleCode: string; machine: string; groupSize: string; verifiedAt: string; verifiedBy: string; source: 'INSPECTION' | 'SHOT'; note?: string }> = [];
          for (const d of prev.demands) {
            if (d.orderCancelled) continue;
            const target = d.productionDate || d.neededDate || '';
            if (!target || target >= currentWeekStart) continue;
            for (const g of d.groupSizes) {
              if (g.inspectionStatus !== 'DU_KHUNG' || notInStock(d.styleCode, d.machine, g.groupSize)) continue;
              const fk = verifiedFrameKey(d.styleCode, d.machine, g.groupSize);
              if (!fk || existingVerifiedIds.has(fk)) continue;
              existingVerifiedIds.add(fk);
              backfillVerified.push({
                styleCode: d.styleCode,
                machine: d.machine,
                groupSize: g.groupSize,
                verifiedAt: g.inspectedAt || formatVnDateFull(target),
                verifiedBy: g.inspectedBy || 'Đã kiểm kho',
                source: 'INSPECTION',
              });
            }
          }
          for (const r of prev.requests) {
            if (r.orderCancelled || r.status !== 'DA_XONG') continue;
            const machine = ticketMachine(r);
            if (notInStock(r.styleCode, machine, r.groupSize)) continue;
            const fk = verifiedFrameKey(r.styleCode, machine, r.groupSize);
            if (!fk || existingVerifiedIds.has(fk)) continue;
            existingVerifiedIds.add(fk);
            backfillVerified.push({
              styleCode: r.styleCode,
              machine,
              groupSize: r.groupSize,
              verifiedAt: r.completedAt || formatVnDateFull(r.plannedDate || r.neededDate || currentWeekStart),
              verifiedBy: r.completedBy || 'Đã chụp trước tuần này',
              source: 'SHOT',
            });
          }
          // Bản ghi ngoài 6 tháng của Kho chứa khung không nạp lại mỗi lần đồng bộ.
          const freshBackfill = pruneFrameWarehouse(backfillVerified);
          const nextVerifiedFrames =
            freshBackfill.length > 0 ? upsertVerifiedFrames(storedFrames, freshBackfill) : storedFrames;
          const verifiedById = new Map((nextVerifiedFrames ?? []).filter(inStock).map((v) => [v.id, v]));

          const applyVerifiedReorder = (inc: DemandOrder, gs: GroupSizeDemand): GroupSizeDemand => {
            if (gs.inspectionStatus !== 'CHUA_KIEM') return gs;
            if (isGroupSizeWaitingShoot(inc, gs, openShootKeys)) return gs;
            if (notInStock(inc.styleCode, inc.machine, gs.groupSize)) return gs;
            const fk = verifiedFrameKey(inc.styleCode, inc.machine, gs.groupSize);
            const vf = fk ? verifiedById.get(fk) : undefined;
            if (!vf) return gs;
            return {
              ...gs,
              inspectionStatus: 'DU_KHUNG' as const,
              framesToPrep: 0,
              inspectedAt: vf.verifiedAt,
              inspectedBy: vf.verifiedBy,
              inspectionNote:
                vf.source === 'SHOT'
                  ? 'Đã chụp xong trước đó — tự động báo đủ khung.'
                  : 'Đã xác nhận đủ trước đó — tự động báo đủ khung.',
              awaitingFinalConfirm: false,
            };
          };

          const mergedIncoming: DemandOrder[] = incomingOrders.map((inc) => {
            const old = existingById.get(inc.id);
            if (!old) {
              return {
                ...inc,
                groupSizes: inc.groupSizes.map((gs) => applyVerifiedReorder(inc, gs)),
              };
            }
            const oldGsById = new Map(old.groupSizes.map((g) => [g.id, g]));
            const mergedGroupSizes = inc.groupSizes.map((newGs) => {
              const oldGs = oldGsById.get(newGs.id);
              if (!oldGs) return applyVerifiedReorder(inc, newGs);
              const request = requestsByGroup.get(newGs.id);
              const reopened = request && request.status !== 'DA_XONG' && existingReqById.get(request.id)?.status === 'DA_XONG';
              // Preserve local warehouse inspection state while refreshing API specs
              const preserved: GroupSizeDemand = {
                ...newGs,
                ...(request?.frameApprovalKeys && { framesRequired: request.framesCount, colorLayers: request.selectedLayers }),
                inspectionStatus: oldGs.inspectionStatus,
                framesToPrep: oldGs.framesToPrep,
                inspectedAt: oldGs.inspectedAt,
                inspectedBy: oldGs.inspectedBy,
                inspectionNote:
                  oldGs.inspectionStatus !== 'CHUA_KIEM' ? oldGs.inspectionNote : newGs.inspectionNote,
                frameInUseAtMachine: oldGs.frameInUseAtMachine,
                expectedReturnTime: oldGs.expectedReturnTime,
                awaitingFinalConfirm: reopened ? false : oldGs.awaitingFinalConfirm,
              };
              return applyVerifiedReorder(inc, preserved);
            });
            return {
              ...inc,
              orderCancelled: old.orderCancelled,
              parallelMachines: old.parallelMachines,
              groupSizes: mergedGroupSizes,
            };
          });

          const isFullSync = !from && !to;
          const incomingIds = new Set(mergedIncoming.map((d) => d.id));
          const preservedOther = prev.demands
            .filter((d) => {
              if (incomingIds.has(d.id)) return false;
              // Remove obsolete API demands that Planning removed or moved to another machine/frame code
              if (isFullSync && d.id.startsWith('KCC-V1:') && d.groupSizes.every((g) => g.inspectionStatus === 'CHUA_KIEM')) {
                return false;
              }
              return true;
            })
            .map((d) => syncDemandMachineWithKehoach(d, assignments));

          const preservedReqs: PrepRequest[] = retainMissingRequests(prev.requests, mergedKccReqs, completedIds, isFullSync, TODAY)
            .map((r) => {
              let updated = r;
              if (completedIds.has(r.id) && r.status !== 'DA_XONG') {
                updated = {
                  ...updated,
                  status: 'DA_XONG',
                  completedAt: r.completedAt ?? nowFullStr(),
                  completedBy: r.completedBy ?? 'API Kế hoạch (Đạt)',
                };
              }
              // Mẫu chạy theo công nghệ trong đề nghị, không theo máy của lệnh sản xuất cùng ref.
              if (updated.type === 'MAU') return updated;
              const liveForStyle = findKehoachAssignmentsForStyle(assignments, updated.styleCode);
              if (liveForStyle.length > 0) {
                const currentTech = getKehoachTechnology(updated.machine);
                const sameTech = currentTech ? liveForStyle.filter((a) => a.technology === currentTech) : [];
                // Phiếu tồn Kế hoạch không còn: giữ đúng công nghệ cũ, không mượn máy của công nghệ khác.
                const chosen = sameTech.length ? sameTech : updated.kehoachGone ? [] : liveForStyle;
                const liveMachine = getKehoachPlannedMachineLabel(chosen);
                if (liveMachine && liveMachine !== updated.machine) {
                  updated = {
                    ...updated,
                    machine: liveMachine,
                    productionDate: chosen[0]?.day || updated.productionDate,
                  };
                }
              }
              return updated;
            });

          const doneNonDamagedReqs = prev.requests.filter(
            (r) => r.status === 'DA_XONG' && !r.orderCancelled && !isDamagedOrReplacementRequest(r) && !strippedAfterShot(r, prev.disposals)
          );
          const activeDamagedReqs = prev.requests.filter(
            (r) => r.status !== 'DA_XONG' && !r.orderCancelled && isDamagedOrReplacementRequest(r)
          );

          const missedReqs = past
            ? missedBacklogRequests(past.pendingRequests, [...prev.requests, ...mergedKccReqs], new Set([...completedIds, ...past.completedIds]), TODAY)
            : [];

          const combinedReqs = [...mergedKccReqs, ...preservedReqs, ...missedReqs].map((r) => {
            // Phiếu Phòng Bảng vừa sửa duyệt tay thì không tự đóng lại theo phiếu cùng bộ khung.
            if (r.status === 'DA_XONG' || r.orderCancelled || r.screenTickManual || isDamagedOrReplacementRequest(r)) return r;
            // If the same frame set was already confirmed DA_XONG (and SX has NOT reported a damaged frame),
            // reuse that confirmation instead of requiring a duplicate confirmation.
            const hasActiveDamage = activeDamagedReqs.some((d) => sharesFrameSet(d, r) || sameStyleAndTech(d, r));
            if (hasActiveDamage) return r;
            // Khác mã hàng chỉ đề xuất dùng chung: Phòng Bảng bấm xác nhận, app không tự đóng.
            const confirmedMatch = doneNonDamagedReqs.find((done) => done.id !== r.id && sameStyleAndTech(done, r) && sharesFrameSet(done, r));
            if (!confirmedMatch) return r;
            return {
              ...r,
              status: 'DA_XONG' as const,
              completedFrameIndices: Array.from({ length: r.framesCount }, (_, i) => i),
              partialNote: undefined,
              completedAt: confirmedMatch.completedAt ?? nowFullStr(),
              completedBy: `${confirmedMatch.completedBy ?? 'Phòng Bảng'} (dùng chung bộ khung ${confirmedMatch.styleCode})`,
            };
          });

          // Keep 1-to-1 sync with Planning API: any KCC-REQ actively scheduled by Planning API
          // goes straight onto its exact API date.
          const assignedFrameIds = new Set(assignments.flatMap((assignment) => assignment.requestId ? [assignment.requestId] : []));
          const liveById = new Map<string, KehoachScheduledAssignment[]>();
          for (const a of assignments) if (a.requestId) liveById.set(a.requestId, [...(liveById.get(a.requestId) ?? []), a]);
          const apiPlacedReqs: PrepRequest[] = combinedReqs.map((r) => {
            if (!r.id.startsWith('KCC-REQ:') || r.status === 'DA_XONG') return r;
            const live = liveById.get(r.id);
            if (live) return placeByPendingColor(r, live);
            // API chưa xếp máy (chỉ có lệnh book) hoặc đã gỡ khỏi lịch: không giữ ngày cũ, để không bị đếm vào tải ngày.
            if (isFullSync && (r.status === 'DA_XEP' || r.plannedDate)) {
              return { ...r, status: 'CHO_XEP', plannedDate: undefined, plannedShift: undefined };
            }
            return r;
          });

          // Gắn/bỏ dấu tồn theo lịch API và ngày cần, cho cả phiếu đã xong (phiếu đã xong không còn được dựng lại từ API).
          const lateIds = new Set(assignments.flatMap((a) => (a.requestId && a.late ? [a.requestId] : [])));
          const finalReqs = apiPlacedReqs.map((r) => withBacklogFlag(r, lateIds, assignedFrameIds, TODAY));

          const kept = pruneOldRecords(finalReqs, [...mergedIncoming, ...preservedOther]);
          return {
            ...prev,
            days: refreshRollingDays(prev.days),
            demands: kept.demands,
            requests: kept.requests,
            verifiedFrames: nextVerifiedFrames,
          };
        });

        if (apiMode) {
          void serverApiRequest('/api-sync-log', {
            method: 'POST',
            body: {
              source: 'khung-can-chup',
              refCode: `${resp.from}..${resp.to}`,
              season: `v${resp.asOf?.datasetVersion ?? 0}`,
              syncRun: resp.asOf?.syncRun ?? 0,
              itemCount: resp.count ?? resp.items.length,
              rawPayload: {
                from: resp.from,
                to: resp.to,
                asOf: resp.asOf,
                count: resp.count,
                chuaCount,
                chuaCoMaKhungCount,
              },
            },
          });
        }
      }

      setRealtimeSync({
        loading: false,
        lastSyncAt: nowStr(),
        datasetVersion: resp.asOf?.datasetVersion ?? null,
        syncRun: resp.asOf?.syncRun ?? null,
        from: resp.from,
        to: resp.to,
        totalItems: resp.count ?? resp.items.length,
        chuaCount,
        chuaCoMaKhungCount,
        error: null,
      });
    } catch (err) {
      setRealtimeSync((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : 'Không đồng bộ được API khung-can-chup.',
      }));
    } finally {
      kccInFlightRef.current = false;
    }
  };

  // Automatic sync every hour, paused when tab is hidden
  useEffect(() => {
    if (!currentUser) return;
    void triggerRealtimeSync();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void triggerRealtimeSync();
      }
    }, 60 * 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Roll over to the new day when the app stays open past midnight (factory screens)
  const [, setDayTick] = useState(0);
  useEffect(() => {
    const check = () => {
      if (!refreshToday()) return;
      setState((prev) => ({ ...prev, days: refreshRollingDays(prev.days) }));
      setDayTick((n) => n + 1);
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  // Persist locally as cache / offline fallback (never store API secrets in localStorage)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  // Cross-tab instant sync: when another tab updates STORAGE_KEY, reflect operational changes immediately
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const incoming = JSON.parse(e.newValue) as Partial<KhungBanState>;
        if (!incoming || !Array.isArray(incoming.requests)) return;
        applyingRemoteRef.current = true;
        setState((prev) => ({
          ...prev,
          ...incoming,
          days: refreshRollingDays(incoming.days ?? prev.days),
          shortageAlerts: Array.isArray(incoming.shortageAlerts) ? incoming.shortageAlerts : prev.shortageAlerts ?? [],
          currentRole: prev.currentRole,
        }));
      } catch {
        // ignore malformed storage payloads
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  stateRef.current = state;

  // Apply a server snapshot. Unsaved local edits are merged in (per record) instead of being overwritten.
  const applyRemoteState = (version: number, remoteState: Omit<KhungBanState, 'currentRole'>, exactVersion = false) => {
    const current = stateRef.current;
    const remoteJson = JSON.stringify(remoteState);
    // Khi server báo phiên bản (409 hoặc đã bị khôi phục/tạo lại) thì theo đúng phiên bản của server, kể cả khi thấp hơn.
    serverVersionRef.current = exactVersion ? version : Math.max(serverVersionRef.current, version);

    let localDirty = false;
    let local: Omit<KhungBanState, 'currentRole'> | null = null;
    if (current && lastSavedJsonRef.current) {
      const { currentRole: _omit, ...rest } = current;
      local = rest;
      localDirty = JSON.stringify(rest) !== lastSavedJsonRef.current;
    }

    if (localDirty && local) {
      const base = JSON.parse(lastSavedJsonRef.current) as Omit<KhungBanState, 'currentRole'>;
      const merged = mergeStates(base, local, remoteState);
      lastSavedJsonRef.current = remoteJson;
      // applyingRemoteRef stays false on purpose: the merged result still has to be saved.
      setState((prev) => ({
        ...prev,
        ...merged,
        days: refreshRollingDays(merged.days ?? prev.days),
        importSourceUrls: withDefaultImportSourceUrls(merged.importSourceUrls),
        currentRole: prev.currentRole,
      }));
      return;
    }

    applyingRemoteRef.current = true;
    lastSavedJsonRef.current = remoteJson;
    setState((prev) => ({
      ...prev,
      ...remoteState,
      days: refreshRollingDays(remoteState.days ?? prev.days),
      importSourceUrls: withDefaultImportSourceUrls(remoteState.importSourceUrls),
      currentRole: prev.currentRole,
    }));
  };

  // Online Server Sync: initial hydrate + periodic polling (when VITE_DATA_MODE=api)
  useEffect(() => {
    if (!apiMode || !currentUser) return;
    let cancelled = false;
    const { syncIntervalSec } = getDataSourceInfo();

    const pullRemoteState = async () => {
      if (document.hidden && hydratedRef.current) return;
      const epoch = putEpochRef.current;
      // Đã có dữ liệu thì gửi kèm phiên bản: server không đổi gì sẽ chỉ trả "unchanged", không gửi lại cả khối.
      const res = await serverApiRequest<{
        version: number;
        updatedAt: string | null;
        state: Omit<KhungBanState, 'currentRole'> | null;
        unchanged?: boolean;
      }>(`/state?${presenceQuery()}${hydratedRef.current ? `&v=${serverVersionRef.current}` : ''}`);
      if (cancelled || !res.ok || !res.data || res.data.unchanged) return;

      const { version, state: remoteState } = res.data;
      // Bản kéo về chậm hơn một lần lưu của chính máy này: phiên bản thấp hơn chỉ là dữ liệu cũ, không phải server bị khôi phục.
      const racedWithSave = putInFlightRef.current || putEpochRef.current !== epoch;
      if (racedWithSave && version < serverVersionRef.current) return;
      if (remoteState && version !== serverVersionRef.current) {
        // version thấp hơn bản đang nhớ nghĩa là server đã bị khôi phục hoặc tạo lại: theo server.
        applyRemoteState(version, remoteState, version < serverVersionRef.current);
      } else if (!remoteState && !lastSavedJsonRef.current && stateRef.current) {
        // Server chưa có dữ liệu: lấy trạng thái hiện tại làm mốc, để lần xung đột đầu tiên vẫn gộp được sửa đổi cục bộ.
        const { currentRole: _role, ...baseline } = stateRef.current;
        lastSavedJsonRef.current = JSON.stringify(baseline);
      } else if (!remoteState && hydratedRef.current && version !== serverVersionRef.current) {
        // Server được dựng lại và đang trống: nhận phiên bản của server rồi lưu lại dữ liệu đang có trên máy.
        serverVersionRef.current = version;
        lastSavedJsonRef.current = '';
        setRetryTick((n) => n + 1);
      }
      if (!hydratedRef.current) {
        hydratedRef.current = true;
        void triggerRealtimeSync();
      }
    };

    pullRemoteState();
    const timer = window.setInterval(pullRemoteState, Math.max(5, syncIntervalSec) * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [apiMode, currentUser]);

  // Bản trên server sẽ đè lên bản trong máy khi mở lại trang, nên hỏi trước khi rời đi lúc chưa lưu xong.
  useEffect(() => {
    if (!apiMode || !currentUser) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [apiMode, currentUser]);

  // Đăng xuất hoặc rời màn hình thì hủy hẹn giờ thử lại.
  useEffect(() => () => window.clearTimeout(retryTimerRef.current), [apiMode, currentUser]);

  // Online Server Sync: debounced PUT on local operational edits
  useEffect(() => {
    if (!apiMode || !currentUser || !hydratedRef.current) return;
    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }

    const { currentRole: _omitRole, ...persistable } = state;
    const serialized = JSON.stringify(persistable);
    unsavedRef.current = serialized !== lastSavedJsonRef.current;
    if (!unsavedRef.current) return;

    const timer = window.setTimeout(async () => {
      putInFlightRef.current = true;
      putEpochRef.current += 1;
      const res = await serverApiRequest<{ version: number; reverted?: number }>('/state', {
        method: 'PUT',
        body: {
          baseVersion: serverVersionRef.current,
          ...(lastSavedJsonRef.current && !sendFullStateRef.current
            ? { delta: diffState(JSON.parse(lastSavedJsonRef.current) as object, JSON.parse(serialized) as object) }
            : { state: persistable }),
        },
      });
      putInFlightRef.current = false;
      putEpochRef.current += 1;
      if (res.ok && res.data) {
        serverVersionRef.current = Math.max(serverVersionRef.current, res.data.version);
        // Trong lúc chờ có thể đã nhận bản mới hơn của máy khác: khi đó mốc so sánh là bản kia.
        if (res.data.version >= serverVersionRef.current) lastSavedJsonRef.current = serialized;
        sendFullStateRef.current = false;
        if (stateRef.current === state) unsavedRef.current = false;
        retryFailsRef.current = 0;
        window.clearTimeout(retryTimerRef.current);
        setSyncError(null);
        if (res.data.reverted) {
          // Server đã trả lại các duyệt mà tài khoản này không có quyền: tải bản của server về thay bản trên máy.
          setSyncError(currentUser.role === 'SAMPLE_TEAM'
            ? 'Phòng Bảng đã chụp mẫu này nên không sửa hoặc rút được nữa.'
            : 'Một số thao tác duyệt cần quyền khác nên server không lưu.');
          const latest = await serverApiRequest<{ version: number; state: Omit<KhungBanState, 'currentRole'> | null }>('/state');
          if (latest.ok && latest.data?.state) applyRemoteState(latest.data.version, latest.data.state, true);
        }
        return;
      }
      if (res.status === 422) {
        // Server không ghép được phần thay đổi (vd. vừa dựng lại, đang trống): gửi lại cả khối.
        sendFullStateRef.current = true;
        setRetryTick((n) => n + 1);
        return;
      }
      if (res.status === 409) {
        // Someone else saved first: pull their version and merge our edits on top, then save again.
        const latest = await serverApiRequest<{
          version: number;
          state: Omit<KhungBanState, 'currentRole'> | null;
        }>('/state');
        if (latest.ok && latest.data?.state) {
          applyRemoteState(latest.data.version, latest.data.state, true);
          setSyncError(null);
          return;
        }
        if (latest.ok && latest.data && !latest.data.state) {
          // Server trống (được dựng lại): theo phiên bản của server và lưu lại dữ liệu trên máy.
          serverVersionRef.current = latest.data.version;
          lastSavedJsonRef.current = '';
          setRetryTick((n) => n + 1);
          return;
        }
      }
      setSyncError(res.error || 'Không lưu được dữ liệu lên máy chủ. Thay đổi mới nhất chưa được đồng bộ.');
      // Network or server errors are worth retrying; 401/413 are not.
      // Chỉ giữ một bộ hẹn giờ, giãn dần tới 2 phút, để không chồng nhiều chuỗi khi server ngừng.
      if (res.status === 0 || res.status >= 500 || res.status === 409) {
        window.clearTimeout(retryTimerRef.current);
        const delay = Math.min(120_000, 8000 * 2 ** Math.min(retryFailsRef.current, 4));
        retryFailsRef.current += 1;
        retryTimerRef.current = window.setTimeout(() => setRetryTick((n) => n + 1), delay);
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [apiMode, currentUser, state, retryTick]);

  // Nhãn tài khoản thực tế đang đăng nhập cho mọi dấu vết xác nhận & nhật ký.
  const actorLabel = (role: UserRole): string =>
    currentUser ? `${currentUser.displayName} (@${currentUser.username})` : ROLES[role].userName;

  const pushLogAndNotif = (
    prev: KhungBanState,
    log: Omit<AuditLogEntry, 'id' | 'timestamp' | 'actor' | 'role'>,
    notif?: Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  ): Pick<KhungBanState, 'auditLogs' | 'notifications'> => {
    const newLog: AuditLogEntry = {
      id: newRecordId('LOG'),
      timestamp: nowFullStr(),
      actor: actorLabel(prev.currentRole),
      role: prev.currentRole,
      ...log,
    };
    const nextNotifs = notif
      ? [
          {
            id: newRecordId('NOTIF'),
            createdAt: nowStr(),
            read: false,
            ...notif,
          },
          ...prev.notifications,
        ]
      : prev.notifications;
    return {
      auditLogs: [newLog, ...prev.auditLogs].slice(0, MAX_AUDIT_LOGS),
      notifications: nextNotifs.slice(0, MAX_NOTIFICATIONS),
    };
  };

  const dayLoadSummaries = useMemo(
    () => getDayLoadSummaries(state.days, state.requests, state.settings.sampleMaxPercent, kehoachAssignments),
    [state.days, state.requests, state.settings.sampleMaxPercent, kehoachAssignments]
  );

  const setCurrentRole = (role: UserRole) => {
    setState((prev) => ({ ...prev, currentRole: role }));
  };

  const markGroupSizeReady = (demandId: string, gsId: string, note?: string) => {
    setState((prev) => {
      const targetDemand = prev.demands.find((d) => d.id === demandId);
      const targetGs = targetDemand?.groupSizes.find((g) => g.id === gsId);
      if (!targetDemand || !targetGs) return prev;

      const inspectedAt = nowFullStr();
      const inspectedBy = actorLabel(prev.currentRole);
      const demands = prev.demands.map((d) =>
        d.id !== demandId
          ? d
          : {
              ...d,
              groupSizes: d.groupSizes.map((g) =>
                g.id !== gsId
                  ? g
                  : {
                      ...g,
                      inspectionStatus: 'DU_KHUNG' as const,
                      framesToPrep: 0,
                      inspectedAt,
                      inspectedBy,
                      inspectionNote: note || 'Đã kiểm tra thực tế tại kho: đủ số lượng & đạt chuẩn OK.',
                      awaitingFinalConfirm: false,
                    }
              ),
            }
      );

      const verifiedFrames = upsertVerifiedFrames(prev.verifiedFrames, [
        {
          styleCode: targetDemand.styleCode,
          machine: targetDemand.machine,
          groupSize: targetGs.groupSize,
          verifiedAt: inspectedAt,
          verifiedBy: inspectedBy,
          source: 'INSPECTION',
          note: note || undefined,
        },
      ]);

      const extra = pushLogAndNotif(prev, {
        action: 'Xác nhận Đủ khung (Kiểm thực tế)',
        entity: `${targetDemand.styleCode} / ${targetGs.groupSize}`,
        detail: `Tất cả ${targetGs.framesRequired} khung đạt chuẩn OK tại kho.`,
      });

      return { ...prev, demands, verifiedFrames, ...extra };
    });
  };

  const submitInspectionNeedPrep: KhungBanContextValue['submitInspectionNeedPrep'] = (params) => {
    const demand = state.demands.find((d) => d.id === params.demandId);
    const gs = demand?.groupSizes.find((g) => g.id === params.gsId);
    const requestId = newRecordId('REQ');

    // Check duplicate open request within the same machine technology (warn, don't auto-merge)
    const duplicate = state.requests.find(
      (r) =>
        r.status !== 'DA_XONG' &&
        r.styleCode === demand?.styleCode &&
        r.groupSize === gs?.groupSize &&
        getMachineTechnology(r.machine) === getMachineTechnology(demand?.machine)
    );

    if (!demand || !gs) return { requestId };

    setState((prev) => {
      const demands = prev.demands.map((d) =>
        d.id !== params.demandId
          ? d
          : {
              ...d,
              groupSizes: d.groupSizes.map((g) =>
                g.id !== params.gsId
                  ? g
                  : {
                      ...g,
                      inspectionStatus: 'CAN_CANH' as const,
                      framesToPrep: params.framesCount,
                      inspectedAt: nowFullStr(),
                      inspectedBy: actorLabel(prev.currentRole),
                      inspectionNote: params.note,
                      frameInUseAtMachine: params.frameInUseAtMachine,
                      expectedReturnTime: params.expectedReturnTime,
                      awaitingFinalConfirm: false,
                    }
              ),
            }
      );

      const plannedDay = params.urgent
        ? prev.days[0]?.date ?? params.neededDate
        : params.neededDate || prev.days[0]?.date;

      const newReq: PrepRequest = {
        id: requestId,
        demandOrderId: demand.id,
        groupSizeId: gs.id,
        styleCode: demand.styleCode,
        poNumber: demand.poNumber,
        customer: demand.customer,
        artworkCode: demand.artworkCode,
        machine: demand.machine,
        type: params.urgent ? 'AD_HOC' : demand.type,
        groupSize: gs.groupSize,
        selectedLayers: params.selectedLayers.length > 0 ? params.selectedLayers : [`${params.framesCount} khung`],
        framesCount: params.framesCount,
        productionDate: demand.productionDate,
        neededDate: params.neededDate,
        urgent: params.urgent,
        note: params.note,
        status: 'DA_XEP',
        plannedDate: plannedDay,
        plannedShift: 'CA_1',
        createdBy: actorLabel(prev.currentRole),
        createdAt: nowFullStr(),
        artworkLocked: demand.artworkLocked,
      };

      const isDamaged = Boolean(params.frameDamaged) || isDamagedFrameText(params.note);
      const autoDisposal: DisposalRequest | null = isDamaged
        ? {
            id: newRecordId('HUY'),
            styleCode: demand.styleCode,
            customer: demand.customer,
            artworkCode: demand.artworkCode,
            groupSize: gs.groupSize,
            colorLayer: newReq.selectedLayers.join(', '),
            machineTech: getMachineTechnology(demand.machine),
            framesCount: params.framesCount,
            condition: 'NG',
            reason: `Sản xuất kiểm kho báo hỏng khung${params.note ? `: ${params.note}` : ''}`,
            requestedBy: actorLabel(prev.currentRole),
            requestedRole: prev.currentRole,
            requestedAt: nowFullStr(),
            status: 'CHO_DUYET_NG',
            lastRunDate: demand.productionDate || nowStr(),
            openPOs: [],
            reorderForecast3M: 'Khung hỏng do sản xuất báo',
          }
        : null;

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Gửi yêu cầu căng KHẨN từ kiểm kho' : 'Gửi yêu cầu căng khung',
          entity: `${requestId} / ${demand.styleCode} (${gs.groupSize})`,
          detail: `Cần căng ${params.framesCount} khung (${newReq.selectedLayers.join(', ')}). Ngày cần: ${params.neededDate}.${autoDisposal ? ` Đã tạo phiếu hủy khung hỏng ${autoDisposal.id}, chờ duyệt.` : ''}`,
        },
        {
          title: params.urgent
            ? `KHẨN: ${demand.styleCode} cần căng ${params.framesCount} khung`
            : `Yêu cầu căng mới: ${demand.styleCode} (${gs.groupSize})`,
          message: `${ROLES[prev.currentRole].userName} vừa gửi yêu cầu căng ${params.framesCount} khung cho ${demand.styleCode} - ${gs.groupSize}. Ngày cần: ${params.neededDate}.`,
          severity: params.urgent ? 'CRITICAL' : 'INFO',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: params.urgent ? 'AD_HOC' : 'PROGRESS',
        }
      );

      const damagedNotif: AppNotification[] = autoDisposal
        ? [
            {
              id: newRecordId('NOTIF'),
              createdAt: nowStr(),
              read: false,
              title: `Khung hỏng chờ duyệt hủy: ${demand.styleCode} (${params.framesCount} khung)`,
              message: `${ROLES[prev.currentRole].userName} báo hỏng khung (${gs.groupSize}). Đã tạo phiếu hủy ${autoDisposal.id}, chờ duyệt.`,
              severity: 'WARNING',
              targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
              category: 'DISPOSAL',
            },
          ]
        : [];

      const verifiedFrames = removeVerifiedForStyleFrame(prev.verifiedFrames, demand.styleCode, gs.groupSize, demand.machine);

      return {
        ...prev,
        demands,
        verifiedFrames,
        requests: [newReq, ...prev.requests],
        disposals: autoDisposal ? [autoDisposal, ...prev.disposals] : prev.disposals,
        auditLogs: extra.auditLogs,
        notifications: [...damagedNotif, ...extra.notifications],
      };
    });

    return {
      requestId,
      duplicateWarning: duplicate
        ? `Lưu ý: Đã có phiếu mở ${duplicate.id} cho cùng mã ${demand.styleCode} - ${gs.groupSize} (${duplicate.framesCount} khung). Hệ thống không tự gộp; tổ căng khung sẽ kiểm tra để tránh làm trùng.`
        : undefined,
    };
  };

  const scheduleRequest: KhungBanContextValue['scheduleRequest'] = (requestId, plannedDate, plannedShift) => {
    const req = state.requests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: 'Không tìm thấy yêu cầu.' };
    if (isKehoachFrameOutOfPlan(req, kehoachAssignments, Boolean(realtimeSync.error))) {
      return { ok: false, error: 'Chưa thấy bộ khung này trong lịch đã xếp từ API Kế hoạch.' };
    }
    if (req.framesCount <= 0) return { ok: false, error: 'Chưa có số khung theo công nghệ để xếp lịch.' };

    // BR-KB-03: Không xếp canh trước ngày có rập/bản/artwork đã chốt
    if (!req.artworkLocked) {
      return {
        ok: false,
        error: 'Chưa thể xếp lịch vì mã hàng chưa chốt rập/bản/artwork.',
      };
    }

    const daySummary = dayLoadSummaries.find((d) => d.date === plannedDate);
    const alreadyInThisDay = req.plannedDate === plannedDate && req.status !== 'CHO_XEP';
    const projectedTotal = (daySummary?.total ?? 0) + (alreadyInThisDay ? 0 : req.framesCount);
    const capacity = daySummary?.capacity ?? state.settings.defaultDailyCapacity;
    const projectedSample =
      (daySummary?.mau ?? 0) + (!alreadyInThisDay && req.type === 'MAU' ? req.framesCount : 0);
    const sampleCap = daySummary?.sampleCap ?? Math.floor((capacity * state.settings.sampleMaxPercent) / 100);

    let warning: string | undefined;
    if (projectedTotal > capacity) {
      warning = `Cảnh báo quá tải: Ngày ${plannedDate} sẽ lên ${projectedTotal}/${capacity} khung (vượt ${projectedTotal - capacity} khung). Cần cân đối hoặc trao đổi Kế hoạch.`;
    } else if (req.type === 'MAU' && projectedSample > sampleCap) {
      warning = `Vượt hạn mức mẫu ngày ${plannedDate}: ${projectedSample}/${sampleCap} khung (tối đa ${state.settings.sampleMaxPercent}%).`;
    }

    setState((prev) => {
      const requests = prev.requests.map((r) =>
        r.id !== requestId
          ? r
          : {
              ...r,
              status: r.status === 'DA_XONG' ? ('DA_XONG' as const) : ('DA_XEP' as const),
              plannedDate,
              plannedShift,
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Xếp lịch căng khung',
          entity: `${req.id} / ${req.styleCode}`,
          detail: `Xếp ${req.framesCount} khung vào ngày ${formatVnDateFull(plannedDate)}.${warning ? ' ' + warning : ''}`,
        },
        projectedTotal > capacity
          ? {
              title: `Quá tải ngày ${plannedDate}: ${projectedTotal}/${capacity} khung`,
              message: `Vừa xếp ${req.styleCode} (${req.framesCount} khung), vượt năng lực ${projectedTotal - capacity} khung.`,
              severity: 'CRITICAL',
              targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER', 'MANAGER'],
              category: 'OVERLOAD',
            }
          : {
              title: `Đã xếp lịch: ${req.styleCode} (${req.groupSize})`,
              message: `Dự kiến căng ngày ${formatVnDateFull(plannedDate)}.`,
              severity: 'INFO',
              targetRoles: ['SX_LEAD', 'SAMPLE_TEAM'],
              category: 'PROGRESS',
            }
      );

      return { ...prev, requests, ...extra };
    });

    return { ok: true, warning };
  };

  const unscheduleRequest = (requestId: string) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req) return prev;
      const requests = prev.requests.map((r) =>
        r.id !== requestId ? r : { ...r, status: 'CHO_XEP' as const, plannedDate: undefined, plannedShift: undefined }
      );
      const extra = pushLogAndNotif(prev, {
        action: 'Đưa về hàng chờ xếp',
        entity: `${req.id} / ${req.styleCode}`,
        detail: `Gỡ khỏi lịch ngày ${req.plannedDate} để sắp xếp lại.`,
      });
      return { ...prev, requests, ...extra };
    });
  };

  const removeFromBacklog: KhungBanContextValue['removeFromBacklog'] = (requestIds) => {
    setState((prev) => {
      if (!getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const removed = prev.requests.filter((r) => requestIds.includes(r.id) && r.kehoachGone && r.status !== 'DA_XONG' && !r.orderCancelled);
      if (removed.length === 0) return prev;
      const ids = new Set(removed.map((r) => r.id));
      const extra = pushLogAndNotif(prev, {
        action: 'Bỏ khỏi tồn',
        entity: [...new Set(removed.map((r) => r.styleCode))].join(', '),
        detail: removed.map((r) => `${r.groupSize}, tồn từ ${formatVnDateFull(backlogSince(r))}, còn ${r.framesCount - (r.completedFrameIndices?.length ?? 0)} khung`).join('; '),
      });
      return { ...prev, requests: prev.requests.map((r) => (ids.has(r.id) ? { ...r, orderCancelled: true } : r)), ...extra };
    });
  };

  const savePartialProgress: KhungBanContextValue['savePartialProgress'] = (requestId, completedFrameIndices, partialNote, expectedVersion, sharedColors) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req || req.status === 'DA_XONG' || req.orderCancelled || !getPermissions(prev.currentRole).canConfirmPrep ||
          getFrameApprovalVersion(req) !== expectedVersion) return prev;

      const cleanIndices = Array.from(
        new Set(completedFrameIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < req.framesCount))
      ).sort((a, b) => a - b);
      const trimmedNote = partialNote?.trim() || undefined;
      const ts = nowFullStr();
      const actor = actorLabel(prev.currentRole);

      const requests = prev.requests.map((r) =>
        r.id !== requestId
          ? r
          : {
              ...r,
              completedFrameIndices: cleanIndices,
              sharedColors,
              partialNote: trimmedNote,
              partialUpdatedAt: ts,
              partialUpdatedBy: actor,
              // Bỏ tích khung đã tích trước đó (vd. tự tích theo file Phòng Bảng) thì không tự tích lại nữa.
              ...((r.completedFrameIndices ?? []).some((i) => !cleanIndices.includes(i))
                ? { screenTickManual: true, screenEditedBy: actor, screenEditedAt: ts }
                : {}),
            }
      );

      const remaining = Math.max(0, req.framesCount - cleanIndices.length);

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Xác nhận tạm - Khung chụp chưa xong',
          entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
          detail: `Chưa xác nhận đủ khung: mới xong ${cleanIndices.length}/${req.framesCount} khung (còn thiếu ${remaining} khung).${sharedColors ? ` Màu ${sharedColors.join(', ')} dùng chung khung trùng film.` : ''}${trimmedNote ? ` Lý do tạm dừng: ${trimmedNote}` : ''}`,
        },
        cleanIndices.length > 0
          ? {
              title: `Chưa đủ khung - ${req.styleCode} (${req.groupSize}): mới chụp ${cleanIndices.length}/${req.framesCount}`,
              message: `Mã ${req.styleCode} (${req.groupSize}) đang xác nhận tạm: khung chụp chưa xong, chưa xác nhận đủ khung (còn thiếu ${remaining} khung).${trimmedNote ? ` Lý do: ${trimmedNote}.` : ''}`,
              severity: 'WARNING',
              targetRoles: ['CANH_KHUNG_LEAD', 'SX_LEAD', 'PLANNER', 'SAMPLE_TEAM', 'MANAGER'],
              category: 'PROGRESS',
            }
          : undefined
      );

      return { ...prev, requests, ...extra };
    });
  };

  const addExtraShotFrame: KhungBanContextValue['addExtraShotFrame'] = (requestId, code, note) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      const clean = code.trim();
      if (!req || req.orderCancelled || !clean || !getPermissions(prev.currentRole).canConfirmPrep) return prev;
      if ((req.extraShotFrames ?? []).some((f) => screenRefKey(f.code) === screenRefKey(clean))) return prev;
      const frame = { code: clean, note: note.trim(), by: actorLabel(prev.currentRole), at: nowFullStr() };
      const requests = prev.requests.map((r) => (r.id === requestId ? { ...r, extraShotFrames: [...(r.extraShotFrames ?? []), frame] } : r));
      const extra = pushLogAndNotif(prev, {
        action: 'Chụp ngoài kế hoạch',
        entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
        detail: `Thêm mã khung ${clean}${frame.note ? ` · ${frame.note}` : ''}`,
      });
      return { ...prev, requests, ...extra };
    });
  };

  // Ô tô xanh trong file Phòng Bảng là xác nhận đã chụp: tự ghi (nguồn + giờ) để còn vết, không cần bấm tay.
  const confirmExtraShots: KhungBanContextValue['confirmExtraShots'] = (items) => {
    setState((prev) => {
      const at = nowFullStr();
      let extraShotConfirms = prev.extraShotConfirms;
      const added: ShotNotInPlan[] = [];
      for (const item of items) {
        const next = confirmExtraShotRecord(extraShotConfirms, item, EXTRA_SHOT_CONFIRMER, at, TODAY);
        if (next !== extraShotConfirms) added.push(item);
        extraShotConfirms = next;
      }
      if (added.length === 0) return prev;
      const extra = pushLogAndNotif(prev, {
        action: 'Tự xác nhận chụp ngoài kế hoạch',
        entity: 'NANG-LUC-CHUP-BANG',
        detail: added.map((item) => `${item.ref} ${item.technology} ${item.frames} khung (${item.kind === 'SUPPORT' ? 'báo khung gấp, hỗ trợ' : item.kind === 'EXTRA' ? 'chụp thêm' : 'ngoài kế hoạch'})`).join('; '),
      });
      return { ...prev, extraShotConfirms, ...extra };
    });
  };

  const saveOffPlanNote: KhungBanContextValue['saveOffPlanNote'] = (ids, code, reason, note) => {
    if (ids.length === 0 || offPlanNoteProblem(reason, note)) return;
    setState((prev) => {
      if (!getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const entry = { day: TODAY, reason, note: note.trim() || undefined, by: actorLabel(prev.currentRole), at: nowFullStr() };
      const extra = pushLogAndNotif(prev, {
        action: 'Ghi chú mã ngoài kế hoạch',
        entity: code,
        detail: `${reason}${entry.note ? `: ${entry.note}` : ''}`,
      });
      return { ...prev, offPlanNotes: saveOffPlanNotes(prev.offPlanNotes, ids.map((id) => ({ id, ...entry })), TODAY), ...extra };
    });
  };

  const removeExtraShotFrame: KhungBanContextValue['removeExtraShotFrame'] = (requestId, code) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req?.extraShotFrames?.length || !getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const rest = req.extraShotFrames.filter((f) => screenRefKey(f.code) !== screenRefKey(code));
      if (rest.length === req.extraShotFrames.length) return prev;
      const requests = prev.requests.map((r) => (r.id === requestId ? { ...r, extraShotFrames: rest.length > 0 ? rest : undefined } : r));
      const extra = pushLogAndNotif(prev, {
        action: 'Bỏ mã chụp ngoài kế hoạch',
        entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
        detail: `Bỏ mã khung ${code}`,
      });
      return { ...prev, requests, ...extra };
    });
  };

  const reopenRequest: KhungBanContextValue['reopenRequest'] = (requestId, keepIndices) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req || req.status !== 'DA_XONG' || req.orderCancelled || !getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const indices = Array.from(new Set(keepIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < req.framesCount))).sort((a, b) => a - b);
      if (indices.length >= req.framesCount) return prev;
      const ts = nowFullStr();
      const actor = actorLabel(prev.currentRole);
      const requests = prev.requests.map((r) => r.id !== requestId ? r : {
        ...r,
        status: r.plannedDate ? ('DA_XEP' as const) : ('CHO_XEP' as const),
        completedFrameIndices: indices,
        completedAt: undefined,
        completedBy: undefined,
        mergedFrameCodes: undefined,
        sharedColors: undefined,
        partialNote: `Đã chỉnh sửa: bỏ tích ${req.framesCount - indices.length} khung, tính lại là chưa chụp`,
        partialUpdatedAt: ts,
        partialUpdatedBy: actor,
        screenTickManual: true,
        screenTickNote: undefined,
        screenEditedBy: actor,
        screenEditedAt: ts,
      });
      const verifiedFrames = removeVerifiedForStyleFrame(prev.verifiedFrames, req.styleCode, req.groupSize, ticketMachine(req));
      const demands = req.demandOrderId && req.groupSizeId
        ? prev.demands.map((d) =>
            d.id !== req.demandOrderId
              ? d
              : {
                  ...d,
                  groupSizes: d.groupSizes.map((g) =>
                    g.id !== req.groupSizeId
                      ? g
                      : { ...g, inspectionStatus: 'CHUA_KIEM' as const, awaitingFinalConfirm: false }
                  ),
                }
          )
        : prev.demands;
      const extra = pushLogAndNotif(prev, {
        action: 'Sửa duyệt khung đã xong',
        entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
        detail: `Mở lại: còn tích ${indices.length}/${req.framesCount} khung (trước đó ${req.completedBy ?? 'đã xong'}).`,
      });
      return { ...prev, requests, demands, verifiedFrames, ...extra };
    });
  };

  const markRequestDone: KhungBanContextValue['markRequestDone'] = (requestId, expectedVersion, actualOverride, mergedFrameCodes, sharedColors) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req || req.status === 'DA_XONG' || req.orderCancelled || !getPermissions(prev.currentRole).canConfirmPrep ||
          getFrameApprovalVersion(req) !== expectedVersion) return prev;

      const isDamagedReq = isDamagedOrReplacementRequest(req);
      const completedAtTs = nowFullStr();
      const actorName = actorLabel(prev.currentRole);

      // Hoàn tất theo số khung thực tế đã chụp (vd K3 chụp 2 khung thay vì 4 khung theo công thức mực).
      // Áp cho phiếu chính và cả các phiếu dùng chung bộ khung, để không phiếu nào bị đóng với đủ số khung API.
      const actualReason = actualOverride?.actualNote?.trim();
      const reduceToActual = <T extends PrepRequest>(r: T, rawIndices: number[] | undefined) => {
        const indices = rawIndices
          ? Array.from(new Set(rawIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < r.framesCount))).sort((a, b) => a - b)
          : [];
        if (!indices.length || indices.length >= r.framesCount) return null;
        // Danh sách khung và nhãn luôn cắt theo đúng các khung đã tích, để khóa khớp với khung thực tế.
        const keys = r.frameApprovalKeys;
        const keysOk = keys && indices.every((i) => i < keys.length);
        const framesCount = indices.length;
        const tag = `Thực tế chụp ${framesCount}/${r.framesCount} khung${actualReason ? ` (${actualReason})` : ''}`;
        const baseNote = (r.note ?? '').replace(/(?:\s·\s)?Thực tế chụp \d+\/\d+ khung(?: \([^)]*\))?/g, '').trim();
        return {
          framesCount,
          selectedLayers: indices.map((i) => r.selectedLayers[i] ?? `Khung ${i + 1}`),
          frameApprovalKeys: keysOk ? indices.map((i) => keys![i]) : undefined,
          note: baseNote ? `${baseNote} · ${tag}` : tag,
          tag,
        };
      };
      const mainReduced = reduceToActual(req, actualOverride?.checkedIndices);
      const actualTag = mainReduced?.tag ?? '';
      const finalFramesCount = mainReduced?.framesCount ?? req.framesCount;

      // Auto-confirm sibling non-damaged requests using the same frame code
      // so Screen Room does not have to confirm the same physical frame set twice.
      // Exception: damaged-frame / AD_HOC requests from Production are never auto-confirmed.
      const sharedSiblings = isDamagedReq
        ? []
        : prev.requests.filter(
            (r) =>
              r.id !== requestId &&
              r.status !== 'DA_XONG' &&
              !r.orderCancelled &&
              !isDamagedOrReplacementRequest(r) &&
              sharesFrameSet(req, r) &&
              // "Hoàn tất thực tế": phiếu trong hộp duyệt mà không tích khung nào thì để mở, không tự đánh xong.
              !(actualOverride?.siblingIndices && actualOverride.siblingIndices[r.id]?.length === 0)
          );
      const sharedSiblingIds = new Set(sharedSiblings.map((r) => r.id));

      const requests = prev.requests.map((r) => {
        if (r.id === requestId) {
          const reduced = mainReduced;
          return {
            ...r,
            status: 'DA_XONG' as const,
            ...(reduced && {
              framesCount: reduced.framesCount,
              selectedLayers: reduced.selectedLayers,
              frameApprovalKeys: reduced.frameApprovalKeys,
              note: reduced.note,
            }),
            completedFrameIndices: Array.from({ length: reduced?.framesCount ?? r.framesCount }, (_, i) => i),
            partialNote: undefined,
            completedAt: completedAtTs,
            completedBy: reduced ? `${actorName} (Thực tế ${reduced.framesCount} khung)` : actorName,
            mergedFrameCodes,
            sharedColors,
          };
        }
        if (sharedSiblingIds.has(r.id)) {
          // Phiếu dùng chung bộ khung: cùng thứ tự khung nên dùng lại các khung đã tích của phiếu chính.
          const reduced = actualOverride?.checkedIndices
            ? reduceToActual(r, actualOverride.siblingIndices?.[r.id] ?? actualOverride.checkedIndices)
            : null;
          return {
            ...r,
            status: 'DA_XONG' as const,
            ...(reduced && {
              framesCount: reduced.framesCount,
              selectedLayers: reduced.selectedLayers,
              frameApprovalKeys: reduced.frameApprovalKeys,
              note: reduced.note,
            }),
            completedFrameIndices: Array.from({ length: reduced?.framesCount ?? r.framesCount }, (_, i) => i),
            partialNote: undefined,
            completedAt: completedAtTs,
            completedBy: `${actorName} (Dùng chung bộ khung ${req.styleCode}${reduced ? ` · thực tế ${reduced.framesCount} khung` : ''})`,
            mergedFrameCodes,
            sharedColors,
          };
        }
        return r;
      });

      const confirmedReqs = [req, ...sharedSiblings];
      const confirmedDemandPairs = confirmedReqs.filter((r) => r.demandOrderId && r.groupSizeId);
      const confirmedFrameKeys = new Set(
        confirmedReqs
          .map((r) => verifiedFrameKey(r.styleCode, r.machine, r.groupSize))
          .filter((k): k is string => Boolean(k))
      );
      const demands = prev.demands.map((d) => {
        const matchedGsIds = new Set(
          confirmedDemandPairs.filter((r) => r.demandOrderId === d.id).map((r) => r.groupSizeId)
        );
        let changed = false;
        const groupSizes = d.groupSizes.map((g) => {
          const fk = verifiedFrameKey(d.styleCode, d.machine, g.groupSize);
          if (!matchedGsIds.has(g.id) && !(fk && confirmedFrameKeys.has(fk))) return g;
          changed = true;
          return {
            ...g,
            inspectionStatus: 'DU_KHUNG' as const,
            framesToPrep: 0,
            inspectedAt: completedAtTs,
            inspectedBy: actorName,
            inspectionNote: 'Phòng Bảng vừa chụp xong — tự động tích đủ khung.',
            awaitingFinalConfirm: false,
          };
        });
        return changed ? { ...d, groupSizes } : d;
      });
      const confirmedIds = new Set(confirmedReqs.map((r) => r.id));
      const verifiedFrames = upsertVerifiedFrames(
        prev.verifiedFrames,
        shotRecordsFromRequests(requests.filter((r) => confirmedIds.has(r.id)), completedAtTs, actorName)
      );

      const siblingNote =
        sharedSiblings.length > 0
          ? ` Tự động xác nhận chung bộ khung cho ${sharedSiblings.length} lệnh cùng mã/bộ khung.`
          : '';

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Báo Đã xong căng khung',
          entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
          detail: `Hoàn tất ${finalFramesCount} khung${actualTag ? ` (${actualTag})` : ''}.${mergedFrameCodes ? ` Gộp khung, chụp chung 1 bộ: ${mergedFrameCodes.join(', ')}.` : ''}${sharedColors ? ` Màu ${sharedColors.join(', ')} dùng chung khung trùng film.` : ''}${siblingNote} Đã tự động tích Đủ khung trên Kiểm kho.`,
        },
        {
          title: `Đã căng xong: ${req.styleCode} (${req.groupSize})`,
          message: `Tổ căng khung đã báo hoàn tất ${finalFramesCount} khung${actualTag ? ` (${actualTag})` : ''}.${siblingNote} Hệ thống đã tự động tích Đủ khung trong kho.`,
          severity: 'SUCCESS',
          targetRoles: ['SX_LEAD', 'PLANNER', 'SAMPLE_TEAM'],
          category: 'PROGRESS',
        }
      );

      return { ...prev, requests, demands, verifiedFrames, ...extra };
    });
  };

  const toggleDayOvertime = (date: string) => {
    setState((prev) => {
      const days = prev.days.map((d) =>
        d.date !== date
          ? d
          : {
              ...d,
              overtimeApproved: !d.overtimeApproved,
              note: !d.overtimeApproved ? 'Đã duyệt tăng ca (+10 khung)' : undefined,
            }
      );
      const target = days.find((d) => d.date === date);
      const extra = pushLogAndNotif(prev, {
        action: target?.overtimeApproved ? 'Duyệt tăng ca nâng năng lực' : 'Hủy tăng ca ngày',
        entity: `Ngày ${date}`,
        detail: `Năng lực ngày ${date} cập nhật thành ${target?.overtimeApproved ? target.overtimeCapacity : target?.baseCapacity} khung/ngày.`,
      });
      return { ...prev, days, ...extra };
    });
  };

  const updateSettings = (patch: Partial<SystemSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const supportNotif = (sr: SupportRequest, title: string, message: string, severity: AppNotification['severity'], toSender: boolean) =>
    ({ title, message, severity, targetRoles: [...new Set<UserRole>([toSender ? sr.requestedRole : 'CANH_KHUNG_LEAD', 'ADMIN'])], category: 'AD_HOC' as const });
  const supportText = (sr: SupportRequest) =>
    `${supportSummary(sr)}. Cần lúc ${sr.neededTime} ngày ${formatVnDateFull(sr.neededDate)}. ${sr.reason}${sr.note ? `: ${sr.note}` : ''}`;

  const addSupportRequest: KhungBanContextValue['addSupportRequest'] = (draft) => {
    setState((prev) => {
      if (!getPermissions(prev.currentRole).canCreateAdHoc || supportProblem(draft, prev.supportRequests, getVietnamNow())) return prev;
      const by = actorLabel(prev.currentRole);
      const sr: SupportRequest = { ...draft, id: newRecordId('HT'), status: 'CHO', requestedBy: by, requestedRole: prev.currentRole, requestedAt: nowFullStr() };
      const damaged = isDamagedFrameText(sr.reason) || isDamagedFrameText(sr.note);
      const disposals: DisposalRequest[] = !damaged ? [] : sr.items.map((item) => ({
        id: newRecordId('HUY'),
        styleCode: sr.styleCode,
        customer: sr.customer,
        artworkCode: item.print,
        groupSize: item.frameCode || item.print,
        colorLayer: item.picked.map((i) => item.labels[i]).join(', '),
        machineTech: item.technology,
        framesCount: item.picked.length,
        condition: 'NG',
        reason: `Sản xuất báo hỏng khung: ${sr.reason}${sr.note ? ` (${sr.note})` : ''}`,
        requestedBy: by,
        requestedRole: prev.currentRole,
        requestedAt: nowFullStr(),
        status: 'CHO_DUYET_NG',
        lastRunDate: sr.neededDate,
        openPOs: [],
        reorderForecast3M: 'Khung hỏng do sản xuất báo',
      }));
      const extra = pushLogAndNotif(
        prev,
        { action: 'Đề nghị chụp hỗ trợ', entity: `${sr.id} / ${sr.styleCode}`, detail: `${supportText(sr)}.${disposals.length ? ` Đã tạo phiếu hủy khung hỏng ${disposals.map((d) => d.id).join(', ')}, chờ duyệt.` : ''}` },
        supportNotif(sr, `Cần hỗ trợ chụp mã ${sr.styleCode}`, `${by}: ${supportText(sr)}`, 'CRITICAL', false)
      );
      const damagedNotifs: AppNotification[] = disposals.length ? [{
        id: newRecordId('NOTIF'),
        createdAt: nowStr(),
        read: false,
        title: `Khung hỏng chờ duyệt hủy: ${sr.styleCode} (${supportFrames(sr)} khung)`,
        message: `${by} báo hỏng khung (${sr.reason}). Đã tạo phiếu hủy ${disposals.map((d) => d.id).join(', ')}, chờ duyệt.`,
        severity: 'WARNING',
        targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
        category: 'DISPOSAL',
      }] : [];
      return {
        ...prev,
        supportRequests: [sr, ...pruneSupportRequests(prev.supportRequests, TODAY)],
        disposals: [...disposals, ...prev.disposals],
        auditLogs: extra.auditLogs,
        notifications: [...damagedNotifs, ...extra.notifications],
      };
    });
  };

  const sampleNotif = (r: PrepRequest, title: string, by: string, critical = false): Omit<AppNotification, 'id' | 'createdAt' | 'read'> => ({
    title: `${title}: ${r.styleCode}`,
    message: `${by}: ${sampleText(r)}`,
    severity: critical ? 'CRITICAL' : 'INFO',
    targetRoles: ['CANH_KHUNG_LEAD'],
    category: 'PROGRESS',
  });
  const sampleText = (r: PrepRequest) => `${r.framesCount} khung ${r.machine}, cần ${formatVnDateFull(r.neededDate)}`;

  const saveSampleRequest: KhungBanContextValue['saveSampleRequest'] = (draft, editingId) => {
    setState((prev) => {
      if (prev.currentRole !== 'SAMPLE_TEAM') return prev;
      const by = actorLabel(prev.currentRole);
      const id = newRecordId('MAU-TAY');
      const requests = applySampleDraft(prev.requests, draft, { id, by, at: nowFullStr(), requester: currentUser?.displayName ?? by }, getVietnamNow(), editingId);
      // Nhiều hình in thì thành nhiều phiếu, báo chung một tin.
      const sent = requests?.filter((r) => !prev.requests.includes(r)) ?? [];
      if (!requests || !sent.length) return prev;
      const saved = { ...sent[0], framesCount: sent.reduce((s, r) => s + r.framesCount, 0) };
      const action = editingId ? 'Sửa đề nghị mẫu' : 'Đề nghị mẫu mới';
      return {
        ...prev,
        requests,
        ...pushLogAndNotif(prev, { action, entity: `${sent.map((r) => r.id).join(', ')} / ${saved.styleCode}`, detail: sampleText(saved) },
          sampleNotif(saved, editingId ? 'Phòng Mẫu sửa đề nghị' : 'Đề nghị mẫu mới', by, saved.urgent)),
      };
    });
  };

  const withdrawSampleRequest: KhungBanContextValue['withdrawSampleRequest'] = (id) => {
    setState((prev) => {
      const r = prev.requests.find((q) => q.id === id);
      if (!r || prev.currentRole !== 'SAMPLE_TEAM' || !canWithdrawSample(r)) return prev;
      return {
        ...prev,
        requests: prev.requests.filter((q) => q.id !== id),
        ...pushLogAndNotif(prev, { action: 'Rút đề nghị mẫu', entity: `${id} / ${r.styleCode}`, detail: sampleText(r) },
          sampleNotif(r, 'Phòng Mẫu rút đề nghị', actorLabel(prev.currentRole))),
      };
    });
  };

  const answerSupportRequest: KhungBanContextValue['answerSupportRequest'] = (id, answer) => {
    setState((prev) => {
      const sr = prev.supportRequests?.find((q) => q.id === id);
      if (!sr || sr.status !== 'CHO' || !answer.readyDate || !answer.readyTime || !getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const by = actorLabel(prev.currentRole);
      const { links, fresh } = resolveSupport(sr, prev.requests);
      // Id theo đề nghị: hai máy cùng bấm Nhận thì vẫn chỉ có một phiếu.
      const ticketId = (n: number) => (prev.requests.some((q) => q.id === `ADH-${sr.id}-${n}`) ? newRecordId('ADH') : `ADH-${sr.id}-${n}`);
      const tickets = fresh.map((item, n) => supportTicket(sr, item, ticketId(n), TODAY, nowFullStr()));
      const message = `${supportSummary(sr)}. Dự kiến xong ${answer.readyTime} ngày ${formatVnDateFull(answer.readyDate)}`;
      const next: SupportRequest = {
        ...sr, ...answer, status: 'NHAN', answeredBy: by, answeredAt: nowFullStr(),
        links: [...links, ...tickets.map((t) => ({ requestId: t.id, keys: t.frameApprovalKeys }))],
      };
      return {
        ...prev,
        requests: [...tickets, ...prev.requests],
        supportRequests: prev.supportRequests!.map((q) => (q.id === id ? next : q)),
        ...pushLogAndNotif(prev, { action: 'Nhận chụp hỗ trợ', entity: `${sr.id} / ${sr.styleCode}`, detail: message },
          supportNotif(sr, `Phòng Bảng nhận chụp mã ${sr.styleCode}`, `${by}: ${message}`, 'SUCCESS', true)),
      };
    });
  };

  const withdrawSupportRequest: KhungBanContextValue['withdrawSupportRequest'] = (id) => {
    setState((prev) => {
      const sr = prev.supportRequests?.find((q) => q.id === id);
      if (!sr || sr.status !== 'CHO' || !getPermissions(prev.currentRole).canCreateAdHoc) return prev;
      return {
        ...prev,
        supportRequests: prev.supportRequests!.map((q) => (q.id === id ? { ...q, status: 'RUT' as const } : q)),
        ...pushLogAndNotif(prev, { action: 'Rút đề nghị chụp hỗ trợ', entity: `${sr.id} / ${sr.styleCode}`, detail: supportText(sr) },
          supportNotif(sr, `Đã rút đề nghị mã ${sr.styleCode}`, `${actorLabel(prev.currentRole)}: ${supportText(sr)}`, 'INFO', false)),
      };
    });
  };

  useEffect(() => {
    setState((prev) => {
      const list = prev.supportRequests ?? [];
      const revived = reviveDeclined(list);
      return revived === list ? prev : { ...prev, supportRequests: revived };
    });
  }, [state.supportRequests]);

  // Khung được tích từ nhiều đường (xác nhận tay, file Phòng Bảng, API): nhìn vào phiếu để biết đề nghị đã xong.
  useEffect(() => {
    if (!(state.supportRequests ?? []).some((sr) => supportDone(sr, state.requests))) return;
    setState((prev) => {
      const done = (prev.supportRequests ?? []).filter((sr) => supportDone(sr, prev.requests));
      if (!done.length) return prev;
      const ids = new Set(done.map((sr) => sr.id));
      const known = new Set(prev.notifications.map((n) => n.id));
      return {
        ...prev,
        supportRequests: prev.supportRequests!.map((sr) => (ids.has(sr.id) ? { ...sr, status: 'XONG' as const } : sr)),
        // Id cố định: nhiều máy cùng thấy xong thì vẫn chỉ có một thông báo.
        notifications: [
          ...done.map((sr) => ({ id: `NOTIF-${sr.id}-XONG`, createdAt: nowStr(), read: false, ...supportNotif(sr, `Đã chụp xong mã ${sr.styleCode}`, supportText(sr), 'SUCCESS', true) })).filter((n) => !known.has(n.id)),
          ...prev.notifications,
        ],
      };
    });
  }, [state.supportRequests, state.requests]);

  const approveNgDisposal = (disposalId: string, approve: boolean, note?: string) => {
    setState((prev) => {
      const target = prev.disposals.find((d) => d.id === disposalId);
      if (!target) return prev;
      const disposals = prev.disposals.map((d) =>
        d.id !== disposalId
          ? d
          : {
              ...d,
              status: approve ? ('DA_DUYET_CHO_HUY' as const) : ('TU_CHOI_GIU_KHUNG' as const),
              approvedBy: actorLabel(prev.currentRole),
              approvedAt: nowFullStr(),
              approvalNote: note || (approve ? 'Xác nhận khung NG không sửa được, đồng ý gỡ bản.' : 'Khung còn sửa/căng lại được, giữ lại.'),
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: approve ? 'Duyệt hủy khung NG' : 'Từ chối hủy khung NG',
          entity: `${target.id} / ${target.styleCode}`,
          detail: note || (approve ? 'Chuyển gỡ bản và thu hồi khung nhôm.' : 'Giữ lại xử lý/sửa chữa.'),
        },
        approve
          ? {
              title: `Đã duyệt hủy khung NG - chờ gỡ bản: ${target.styleCode} (${target.id})`,
              message: `Tổ trưởng căng khung đã duyệt hủy khung NG. Tổ sản xuất hoặc Phòng căng khung gỡ bản và thu hồi khung nhôm.`,
              severity: 'INFO',
              targetRoles: ['SX_LEAD', 'CANH_KHUNG_LEAD'],
              category: 'DISPOSAL',
            }
          : undefined
      );

      const verifiedFrames = approve
        ? removeVerifiedForStyleFrame(prev.verifiedFrames, target.styleCode, target.groupSize)
        : prev.verifiedFrames;

      return { ...prev, disposals, verifiedFrames, ...extra };
    });
  };

  const decideOkDisposal = (
    disposalId: string,
    decision: OkReorderDecision,
    keepUntilDate?: string,
    note?: string
  ) => {
    setState((prev) => {
      const target = prev.disposals.find((d) => d.id === disposalId);
      if (!target) return prev;
      const isApprove = decision === 'KHONG_REORDER_HUY';
      const disposals = prev.disposals.map((d) =>
        d.id !== disposalId
          ? d
          : {
              ...d,
              status: isApprove ? ('DA_DUYET_CHO_HUY' as const) : ('TU_CHOI_GIU_KHUNG' as const),
              okDecision: decision,
              keepUntilDate,
              approvedBy: actorLabel(prev.currentRole),
              approvedAt: nowFullStr(),
              approvalNote:
                note ||
                (isApprove
                  ? 'Xác nhận không reorder trong 3 tháng tới - đồng ý hủy.'
                  : decision === 'CO_REORDER_GIU'
                    ? `Có reorder trong 3 tháng tới - bắt buộc giữ khung${keepUntilDate ? ` (dự kiến ${keepUntilDate})` : ''}.`
                    : `Chưa chắc reorder - giữ khung đến ${keepUntilDate || 'khi xác nhận lại'}.`),
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: isApprove ? 'Kế hoạch duyệt hủy khung OK' : 'Kế hoạch từ chối hủy khung OK (giữ khung)',
          entity: `${target.id} / ${target.styleCode}`,
          detail: isApprove
            ? `${note || 'Không có reorder trong 3 tháng.'} Chuyển gỡ bản thu hồi khung nhôm.`
            : `Giữ khung (${decision === 'CO_REORDER_GIU' ? 'Có reorder' : 'Chưa chắc reorder'})${keepUntilDate ? ` đến ${keepUntilDate}` : ''}.`,
        },
        {
          title: isApprove
            ? `Kế hoạch đồng ý hủy khung OK: ${target.styleCode}`
            : `Không hủy khung OK: ${target.styleCode} (có reorder)`,
          message: isApprove
            ? `Phòng căng khung hoặc Tổ sản xuất gỡ bản và ghi nhận thu hồi khung nhôm.`
            : `Kế hoạch yêu cầu giữ khung (${target.id}) cho đơn reorder.`,
          severity: isApprove ? 'INFO' : 'WARNING',
          targetRoles: ['SX_LEAD', 'CANH_KHUNG_LEAD'],
          category: 'DISPOSAL',
        }
      );

      // Khung tốt còn nằm trong kho tới khi gỡ bản xong (executeDisposalByWarehouse).
      return { ...prev, disposals, ...extra };
    });
  };

  const executeDisposalByWarehouse = (disposalId: string, note?: string) => {
    setState((prev) => {
      const target = prev.disposals.find((d) => d.id === disposalId);
      if (!target) return prev;
      const disposals = prev.disposals.map((d) =>
        d.id !== disposalId
          ? d
          : {
              ...d,
              status: 'DA_HUY' as const,
              executedBy: actorLabel(prev.currentRole),
              executedAt: nowFullStr(),
              executionNote: note || 'Đã gỡ bản sạch, trả khung nhôm về giá khung trống.',
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Xác nhận Đã hủy (Gỡ bản thu hồi khung)',
          entity: `${target.id} / ${target.styleCode}`,
          detail: `${actorLabel(prev.currentRole)} xác nhận đã gỡ bản và giữ lại khung nhôm tái sử dụng.`,
        },
        {
          title: `Đã gỡ bản thu hồi khung: ${target.styleCode} (${target.id})`,
          message: `${actorLabel(prev.currentRole)} xác nhận đã gỡ bản và đưa khung nhôm về giá khung trống.`,
          severity: 'SUCCESS',
          targetRoles: ['PLANNER', 'SX_LEAD', 'MANAGER'],
          category: 'DISPOSAL',
        }
      );

      const verifiedFrames = removeVerifiedForStyleFrame(prev.verifiedFrames, target.styleCode, target.groupSize, target.machineTech);
      const tStyle = styleKey(target.styleCode);
      const tGs = String(target.groupSize || '').trim().normalize('NFC').toUpperCase();
      const demands = prev.demands.map((d) => {
        if (styleKey(d.styleCode) !== tStyle) return d;
        if (target.machineTech && getMachineTechnology(d.machine) !== getMachineTechnology(target.machineTech)) return d;
        let changed = false;
        const groupSizes = d.groupSizes.map((g) => {
          if (g.inspectionStatus !== 'DU_KHUNG') return g;
          if (tGs && g.groupSize.trim().normalize('NFC').toUpperCase() !== tGs) return g;
          changed = true;
          return {
            ...g,
            inspectionStatus: 'CHUA_KIEM' as const,
            awaitingFinalConfirm: false,
            inspectionNote: `Khung đã gỡ bản hủy (${target.id}) — cần kiểm lại trước khi chạy.`,
          };
        });
        return changed ? { ...d, groupSizes } : d;
      });

      return { ...prev, disposals, demands, verifiedFrames, ...extra };
    });
  };

  const importSampleRows: KhungBanContextValue['importSampleRows'] = (rows, format, viaApi, auto = false) => {
    // auto = hệ thống tự nạp từ file Phòng Mẫu trên server: không cần quyền nạp tay, id theo nội dung để nhiều máy nạp cùng lúc không bị trùng.
    if (!auto && !getPermissions(state.currentRole).canUploadSample) return { count: 0, frames: 0 };
    const preview = applySampleRows(state, rows, format, auto, 'preview');
    if (preview.added.length === 0 && preview.updated === 0) return { count: 0, frames: 0 };

    setState((prev) => {
      if (!auto && !getPermissions(prev.currentRole).canUploadSample) return prev;
      const { requests, added, updated } = applySampleRows(prev, rows, format, auto, nowFullStr());
      if (added.length === 0 && updated === 0) return prev;

      const totalFrames = added.reduce((s, r) => s + r.framesCount, 0);
      const source = viaApi ? 'API Phát Triển Mẫu' : 'file Phát Triển Mẫu';
      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Nhập Kế hoạch Mẫu',
          entity: `${added.length} nhóm mẫu mới (${totalFrames} khung)${updated ? `, cập nhật ${updated} nhóm` : ''}`,
          detail: `Nạp ${added.length} nhóm mẫu từ ${source}${updated ? `; cập nhật số khung/khung đã hoàn thành cho ${updated} nhóm đã có` : ''}.`,
        },
        added.length > 0
          ? {
              title: `Kế hoạch mẫu mới: +${added.length} nhóm (${totalFrames} khung)`,
              message: `${ROLES[prev.currentRole].userName} vừa nhập dữ liệu từ ${source}.`,
              severity: 'INFO',
              targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
              category: 'PROGRESS',
            }
          : undefined
      );
      return { ...prev, requests, ...extra };
    });
    return { count: preview.added.length, frames: preview.added.reduce((sum, r) => sum + r.framesCount, 0) };
  };

  const saveImportSourceUrl: KhungBanContextValue['saveImportSourceUrl'] = (source, url) => {
    setState((prev) => {
      if (!getPermissions(prev.currentRole).allowedTabs.includes('api')) return prev;
      return { ...prev, importSourceUrls: { ...prev.importSourceUrls, [source]: url } };
    });
  };

  const reconcileScreenRoomShotRows: KhungBanContextValue['reconcileScreenRoomShotRows'] = (rows) => {
    const cutoffIso = SCREEN_ROOM_SHOT_MIN_DATE;

    const shotEntries = getShotEntries(rows, cutoffIso);
    if (shotEntries.length === 0) return 0;

    const completedAtTs = nowFullStr();
    const rowsByRef = new Map<string, ScreenRoomPlanRow[]>();
    for (const row of rows) {
      const k = screenRefKey(row.ref);
      rowsByRef.set(k, [...(rowsByRef.get(k) ?? []), row]);
    }

    const tickByFile = (req: PrepRequest, sizes: string[] | null) => {
      const res = sizes ? tickRequestBySize(req, sizes, rowsByRef, cutoffIso, completedAtTs) : tickRequestByScreenColors(req, rowsByRef, cutoffIso, completedAtTs);
      if (!res || !res.changed || res.req.status === 'DA_XONG') return res;
      const live = kehoachAssignments.filter((a) => a.requestId === res.req.id);
      return live.length ? { ...res, req: placeByPendingColor(res.req, live) } : res;
    };

    // Pure: returns the updated requests and how many were completed, so the count never depends on setState timing.
    const applyMatches = (source: PrepRequest[]) => {
      let count = 0;
      let noted = false;
      const reviewed = reviewFileShots(source, rows, cutoffIso);
      const opened = reviewed.filter((r, i) => r.status !== 'DA_XONG' && source[i].status === 'DA_XONG');
      // Phiếu đóng nhờ dùng chung bộ khung của phiếu vừa mở lại thì cũng hết căn cứ.
      const base = !opened.length ? reviewed : reviewed.map((r) =>
        r.status === 'DA_XONG' && isFileConfirmer(r.completedBy) && opened.some((o) => r.completedBy?.endsWith(`(dùng chung bộ khung ${o.styleCode})`) && sharesFrameSet(o, r))
          ? reopenFileShot(r) : r);
      const sizesOf = multiFrameSizes(base);
      const next = base.map((req) => {
        if (req.status === 'DA_XONG' || req.orderCancelled || isDamagedOrReplacementRequest(req)) return req;
        if (req.screenTickManual) return req;
        const sizes = sizesOf(req);
        const ticked = tickByFile(req, sizes);
        const after = ticked ? ticked.req : completeRequestByShot(req, shotEntries, cutoffIso, completedAtTs) ?? withTickNote(req);
        if (ticked ? ticked.changed : after.status === 'DA_XONG') count += 1;
        else if (after !== req) noted = true;
        return after;
      });
      const reopened = next.filter((r, i) => r.status !== 'DA_XONG' && source[i].status === 'DA_XONG');
      return { next, count, noted: noted || base.some((r, i) => r !== source[i]), reopened };
    };

    // Lệnh được tự xác nhận đủ khung theo file mà nay không còn dòng xanh, phiếu xong hay bản ghi kho nào làm căn cứ: về chưa kiểm.
    const oldestRow = rows.reduce((min, row) => (/^\d{4}-/.test(row.date) && row.date < min ? row.date : min), '9999');
    const dropUnfoundedChecks = (source: DemandOrder[], requests: PrepRequest[], verified: VerifiedFrameRecord[] | undefined) => {
      const proven = new Set([
        ...requests.filter((r) => r.status === 'DA_XONG' && !r.orderCancelled).map((r) => verifiedFrameKey(r.styleCode, r.machine, r.groupSize)),
        ...(verified ?? []).filter(inStock).map((v) => v.id),
      ]);
      let dropped = 0;
      const next = source.map((demand) => {
        const groupSizes = demand.groupSizes.map((g) => {
          const at = stampIsoDate(g.inspectedAt ?? '');
          if (g.inspectionStatus !== 'DU_KHUNG' || !isFileConfirmer(g.inspectedBy) || at < addIsoDays(TODAY, -30)) return g;
          const from = addIsoDays([demand.productionDate || demand.neededDate || at, at].sort()[0], -30);
          if (oldestRow > from || proven.has(verifiedFrameKey(demand.styleCode, demand.machine, g.groupSize) ?? '')) return g;
          const tech = getMachineTechnology(demand.machine);
          const shot = shotEntriesFor(shotEntries, demand.styleCode, demand.customer, from).filter((entry) => entry.tech === tech);
          if (shot.length && shotEntryFrames(shot) >= g.framesRequired) return g;
          dropped += 1;
          return { ...g, inspectionStatus: 'CHUA_KIEM' as const, inspectedAt: undefined, inspectedBy: undefined, inspectionNote: undefined, awaitingFinalConfirm: false };
        });
        return groupSizes.some((g, i) => g !== demand.groupSizes[i]) ? { ...demand, groupSizes } : demand;
      });
      return { next, dropped };
    };

    // Khung mới chụp (tích xanh trong Phòng Bảng) thì tự xác nhận đã kiểm. Cùng mã hàng, cùng công nghệ,
    // đủ số khung, không tính dòng hỗ trợ, từ 30 ngày trước ngày lên máy; tô xanh mà ngày sau hôm nay là đã chụp trước.
    const applyDemandChecks = (source: DemandOrder[]) => {
      let count = 0;
      const stamp = nowFullStr();
      const next = source.map((demand) => {
        const unchecked = demand.groupSizes.filter((g) => g.inspectionStatus === 'CHUA_KIEM');
        // Lệnh có nhiều mã khung (vd. mỗi size một mã): xác nhận trên app, không suy từ dòng xanh.
        if (demand.orderCancelled || unchecked.length === 0 || demand.groupSizes.length > 1) return demand;
        const target = demand.productionDate || demand.neededDate || '';
        const tech = getMachineTechnology(demand.machine);
        // Phải có ngày lên máy và công nghệ rõ ràng ở cả hai phía mới đối chiếu, tránh xác nhận nhầm.
        if (!target || tech === 'Chưa gán máy') return demand;
        const matches = shotEntriesFor(shotEntries, demand.styleCode, demand.customer, addIsoDays(target, -30)).filter((entry) => entry.tech === tech);
        if (matches.length === 0 || shotEntryFrames(matches) < demand.groupSizes[0].framesRequired) return demand;
        const hit = matches[0];
        let changed = false;
        const groupSizes = demand.groupSizes.map((g) => {
          if (g.inspectionStatus !== 'CHUA_KIEM') return g;
          changed = true;
          const note = `${hit.date > TODAY ? 'Đã chụp trước, lịch' : 'Đã chụp'} ngày ${formatVnDateFull(hit.date)} theo file Phòng Bảng`;
          return {
            ...g,
            inspectionStatus: 'DU_KHUNG' as const,
            inspectedAt: stamp,
            inspectedBy: 'Phòng Bảng (tích xanh, tự xác nhận)',
            inspectionNote: note,
            awaitingFinalConfirm: false,
          };
        });
        if (!changed) return demand;
        count += 1;
        return { ...demand, groupSizes };
      });
      return { next, count };
    };

    const baseState = stateRef.current ?? state;
    // Bỏ bản ghi kho do file tự ghi cho phiếu vừa mở lại; bản ghi do người xác nhận thì giữ.
    const reconcile = (prev: KhungBanState) => {
      const matched = applyMatches(prev.requests);
      const verifiedFrames = matched.reopened.reduce((list, r) => {
        const keep = new Set(removeVerifiedForStyleFrame(list, r.styleCode, r.groupSize, ticketMachine(r)));
        return list?.filter((v) => keep.has(v) || !isFileConfirmer(v.verifiedBy));
      }, prev.verifiedFrames);
      const { next, dropped } = dropUnfoundedChecks(prev.demands, matched.next, verifiedFrames);
      return { ...matched, verifiedFrames, dropped, checks: applyDemandChecks(next) };
    };
    const { count: matchedCount, noted: notesChanged, dropped: droppedPreview, checks: checkedPreview } = reconcile(baseState);
    if (matchedCount === 0 && checkedPreview.count === 0 && droppedPreview === 0 && !notesChanged) return 0;

    setState((prev) => {
      const { next: requests, count, noted, reopened, dropped, verifiedFrames: keptFrames, checks: { next: demands, count: checked } } = reconcile(prev);
      // Chỉ đổi lý do chưa tự tích hoặc ngày chụp: lưu, không ghi nhật ký.
      if (count === 0 && checked === 0 && dropped === 0 && reopened.length === 0) return noted ? { ...prev, requests } : prev;
      // Kho chứa khung chỉ ghi "đã chụp" từ phiếu vừa tích xong, không từ dòng xanh của file.
      const wasDone = new Set(prev.requests.filter((r) => r.status === 'DA_XONG').map((r) => r.id));
      const shotAdds = shotRecordsFromRequests(requests.filter((r) => !wasDone.has(r.id)), nowFullStr(), 'Phòng Bảng (tích xanh, tự xác nhận)');
      const verifiedFrames = shotAdds.length > 0 ? upsertVerifiedFrames(keptFrames, shotAdds) : keptFrames;
      const extra = pushLogAndNotif(prev, {
        action: 'Đối chiếu tích xanh Phòng Bảng',
        entity: 'NANG-LUC-CHUP-BANG',
        detail: [
          (count > 0 || checked > 0) && `Tích đã chụp cho ${count} lệnh và tự xác nhận đã kiểm cho ${checked} mã khớp các ô tô xanh đậm trong file Phòng Bảng.`,
          reopened.length > 0 && `Bỏ xác nhận ${reopened.length} lệnh vì file không đủ dòng xanh đậm: ${reopened.map((r) => `${r.styleCode} (${r.groupSize})`).join(', ')}.`,
          dropped > 0 && `Đưa ${dropped} mã khung về chưa kiểm.`,
        ].filter(Boolean).join(' '),
      });
      return { ...prev, requests, demands, verifiedFrames, ...extra };
    });

    return matchedCount;
  };

  const enrichRequestChecklist: KhungBanContextValue['enrichRequestChecklist'] = (requestIds, patch) => {
    if (!requestIds.length || !patch.frameApprovalKeys.length) return;
    const idSet = new Set(requestIds);
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((req) => {
        if (!idSet.has(req.id) || req.status === 'DA_XONG') return req;
        // Giữ khung đã tích theo khóa (danh sách mới có thể đổi thứ tự/số khung).
        const completedFrameIndices = remapCompletedFrames(
          req.frameApprovalKeys ?? [], req.selectedLayers, req.completedFrameIndices ?? [], patch.frameApprovalKeys, patch.selectedLayers
        );
        return {
          ...req,
          framesCount: patch.framesCount,
          selectedLayers: patch.selectedLayers,
          frameApprovalKeys: patch.frameApprovalKeys,
          artworkCode: patch.artworkCode || req.artworkCode,
          kehoachChecklistFrom: patch.kehoachChecklistFrom,
          completedFrameIndices,
        };
      }),
    }));
  };

  // Bộ khung API đã xếp máy mà khung-can-chup chưa có số khung (khung tạm): tự tra /khung?ref= ngay sau đồng bộ
  // (đúng mã khung, hoặc hình in gộp theo thân, đúng màu) để bộ đếm và hộp duyệt có số khung thật,
  // không phải đợi mở hộp duyệt. Mỗi phiếu tra một lần cho mỗi phiên bản dữ liệu API.
  const enrichTriedRef = useRef(new Map<string, string>());
  const enrichRunningRef = useRef(false);
  useEffect(() => {
    if (enrichRunningRef.current || !kehoachAssignments.length || realtimeSync.error) return;
    const version = String(realtimeSync.datasetVersion ?? '');
    const assigned = new Set(kehoachAssignments.flatMap((a) => (a.requestId ? [a.requestId] : [])));
    const targets = state.requests.filter((r) => {
      if (!r.id.startsWith('KCC-REQ:') || r.status === 'DA_XONG' || r.orderCancelled || !assigned.has(r.id)) return false;
      if (enrichTriedRef.current.get(r.id) === version) return false;
      if (r.kehoachNoFrameCode) return r.selectedLayers.some((label) => label.includes('(chưa có TLKT)'));
      const keys = r.frameApprovalKeys ?? [];
      return (keys.length > 0 && keys.every((k) => k.startsWith('KCC-FALLBACK:'))) || Boolean(r.kehoachChecklistFrom?.startsWith('khung-ref:v2:'));
    });
    if (!targets.length) return;
    targets.forEach((r) => enrichTriedRef.current.set(r.id, version));
    const groups = new Map<string, PrepRequest[]>();
    for (const r of targets) {
      const k = `${r.styleCode}|${r.kehoachSeason ?? ''}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    enrichRunningRef.current = true;
    void (async () => {
      try {
        for (const reqs of groups.values()) {
          try {
            const resp = await fetchKhungByRef(reqs[0].styleCode, reqs[0].kehoachSeason);
            for (const r of reqs) {
              const tech = getKehoachTechnology(r.machine);
              if (!tech) continue;
              if (r.kehoachNoFrameCode) {
                // Chỉ đổi nhãn và số khung theo TLKT; danh sách tích vẫn theo màu (file Phòng Bảng tô xanh theo màu).
                const resolved = resolveNoFrameCodeLabels(r, resp, tech);
                if (resolved) {
                  setState((prev) => ({
                    ...prev,
                    requests: prev.requests.map((req) => req.id === r.id && req.status !== 'DA_XONG'
                      ? { ...req, selectedLayers: resolved.labels, kehoachTechnologyCount: resolved.frames ?? req.kehoachTechnologyCount }
                      : req),
                  }));
                }
                continue;
              }
              const cd = r.kehoachColorDays ?? {};
              const colors = Object.keys(cd).sort((a, b) => cd[a].localeCompare(cd[b]));
              const e = extractChecklistFromKhungResponse(resp, tech, r.kehoachSeason, r.groupSize, colors);
              if (!e) continue;
              const from = `khung-ref:v2:${e.printId}`;
              if (from === r.kehoachChecklistFrom && JSON.stringify(e.keys) === JSON.stringify(r.frameApprovalKeys) &&
                  JSON.stringify(e.labels) === JSON.stringify(r.selectedLayers)) continue;
              enrichRequestChecklist([r.id], {
                framesCount: e.keys.length,
                selectedLayers: e.labels,
                frameApprovalKeys: e.keys,
                artworkCode: e.printName,
                kehoachChecklistFrom: from,
              });
            }
          } catch {
            // Tra /khung lỗi thì giữ khung tạm, 5 phút sau thử lại.
            window.setTimeout(() => reqs.forEach((r) => enrichTriedRef.current.delete(r.id)), 5 * 60_000);
          }
          await new Promise((resolve) => window.setTimeout(resolve, 3000));
        }
      } finally {
        enrichRunningRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kehoachAssignments, state.requests, realtimeSync.datasetVersion, realtimeSync.error]);

  const setRegisterFrame = (ref: string, status: RegisterFrameStatus, sharedWith?: string | null, size = '') => {
    const id = registerSetKey(ref, size);
    if (!id) return;
    setState((prev) => {
      const p = getPermissions(prev.currentRole);
      if (!p.canConfirmPrep && !p.canInspectWarehouse) return prev;
      const list = prev.registerFrames ?? [];
      const old = list.find((r) => r.id === id);
      const shared = status === 'DUNG_CHUNG' ? (sharedWith ?? '').trim() || null : null;
      if (old && old.status === status && (old.sharedWith ?? null) === shared) return prev;
      const rec: RegisterFrameRecord = {
        id, ref: ref.trim(), size: size.trim(), status, sharedWith: shared,
        updatedAt: nowFullStr(), updatedBy: actorLabel(prev.currentRole),
      };
      const label = status === 'DA_CO' ? 'Đã có' : status === 'CHUA_CO' ? 'Chưa có' : `Dùng chung rập${shared ? ` với ${shared}` : ''}`;
      return {
        ...prev,
        registerFrames: [rec, ...list.filter((r) => r.id !== id)],
        ...pushLogAndNotif(prev, { action: 'Ghi khung rập', entity: ref.trim(), detail: `Khung rập${size.trim() ? ` bộ ${size.trim()}` : ''}: ${label}` }),
      };
    });
  };

  const errorNotif = (title: string, message: string, severity: AppNotification['severity']) =>
    ({ title, message, severity, targetRoles: ['CANH_KHUNG_LEAD', 'ADMIN'] as UserRole[], category: 'DATA_ERROR' as const });
  const errorSubject = (r: ErrorReportDraft) => r.refs.join(', ') || `kế hoạch ngày ${formatVnDateFull(r.day)}`;

  const addErrorReport = (draft: ErrorReportDraft) => {
    if (errorReportProblem(draft)) return;
    const id = newRecordId('LOI');
    setState((prev) => {
      if (!getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const report: ErrorReport = { ...draft, id, reportedBy: actorLabel(prev.currentRole), reportedAt: nowFullStr() };
      const text = `${errorReportText(report)}${report.note ? `. ${report.note}` : ''}`;
      return {
        ...prev,
        errorReports: [report, ...pruneErrorReports(prev.errorReports ?? [], TODAY)],
        ...pushLogAndNotif(
          prev,
          { action: 'Báo lỗi dữ liệu', entity: errorSubject(report), detail: text },
          errorNotif(`Báo lỗi ${errorSubject(report)}`, `${report.reportedBy}: ${text}`, 'WARNING')
        ),
      };
    });
  };

  const resolveErrorReport = (id: string, done: boolean) => {
    setState((prev) => {
      const report = (prev.errorReports ?? []).find((r) => r.id === id);
      if (!report || Boolean(report.resolvedDay) === done || !getPermissions(prev.currentRole).canConfirmPrep) return prev;
      const by = actorLabel(prev.currentRole);
      const verb = done ? 'Đã sửa lỗi' : 'Mở lại lỗi';
      return {
        ...prev,
        errorReports: pruneErrorReports(setErrorReportResolved(prev.errorReports ?? [], id, done ? { by, at: nowFullStr(), day: TODAY } : null), TODAY),
        ...pushLogAndNotif(
          prev,
          { action: verb, entity: errorSubject(report), detail: errorReportText(report) },
          errorNotif(`${verb} ${errorSubject(report)}`, `${by}: ${errorReportText(report)}`, done ? 'SUCCESS' : 'WARNING')
        ),
      };
    });
  };

  const markNotificationRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  };

  const markAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const reportFrameShortageToPlanner: KhungBanContextValue['reportFrameShortageToPlanner'] = (params) => {
    const qty = Math.max(1, Math.round(params.quantityNeeded || 1));
    const tech = params.machineTech.trim() || 'Chưa chọn công nghệ';
    const size = params.frameSize.trim() || 'Chuẩn';
    const cleanNote = params.note?.trim();
    const id = newRecordId('SHRT');

    setState((prev) => {
      const alert: FrameShortageAlert = {
        id,
        machineTech: tech,
        frameSize: size,
        quantityNeeded: qty,
        approvedFrames: 0,
        note: cleanNote,
        reportedBy: actorLabel(prev.currentRole),
        reportedAt: nowFullStr(),
        status: 'OPEN',
      };
      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Báo động thiếu khung nhôm',
          entity: `${id} / ${tech} · ${size}`,
          detail: `Phòng bản cần bổ sung ${qty} khung (${tech}, KT ${size})${cleanNote ? ` - ${cleanNote}` : ''}. Đề nghị Kế hoạch lọc kho khung và duyệt hủy khung cũ.`,
        },
        {
          title: `THIẾU ${qty} KHUNG (${tech} · ${size})`,
          message: `${ROLES[prev.currentRole].userName} báo thiếu ${qty} khung công nghệ ${tech}, kích thước ${size}${cleanNote ? ` (${cleanNote})` : ''}. Vào mục Duyệt hủy khung để lọc và đề xuất hủy đủ ${qty} khung.`,
          severity: 'CRITICAL',
          targetRoles: ['PLANNER', 'MANAGER', 'ADMIN'],
          category: 'DISPOSAL',
        }
      );
      return {
        ...prev,
        shortageAlerts: [alert, ...(prev.shortageAlerts ?? [])],
        ...extra,
      };
    });
  };

  const approveShortageProposal: KhungBanContextValue['approveShortageProposal'] = (alertId, proposals) => {
    if (proposals.length === 0) return;
    setState((prev) => {
      const targetAlert = (prev.shortageAlerts ?? []).find((a) => a.id === alertId);
      if (!targetAlert) return prev;

      const existingIds = new Set(proposals.map((p) => p.disposalId).filter(Boolean) as string[]);
      let addedFrames = 0;

      const updatedDisposals = prev.disposals.map((d) => {
        // Khung hỏng do Admin duyệt riêng, không tính vào số khung Kế hoạch bù.
        if (!existingIds.has(d.id) || d.status !== 'CHO_DUYET_OK') return d;
        const matched = proposals.find((p) => p.disposalId === d.id);
        addedFrames += matched?.framesCount ?? d.framesCount ?? 1;
        return {
          ...d,
          status: 'DA_DUYET_CHO_HUY' as const,
          okDecision: 'KHONG_REORDER_HUY' as const,
          machineTech: d.machineTech || matched?.machineTech || targetAlert.machineTech,
          frameSize: d.frameSize || matched?.frameSize || undefined,
          approvedBy: actorLabel(prev.currentRole),
          approvedAt: nowFullStr(),
          approvalNote: `Kế hoạch đề xuất hủy theo báo thiếu ${targetAlert.id} (${targetAlert.machineTech} · ${targetAlert.frameSize}).`,
        };
      });

      const newDisposals: DisposalRequest[] = [];
      for (const p of proposals) {
        if (p.disposalId) continue;
        addedFrames += p.framesCount;
        newDisposals.push({
          id: newRecordId('HUY'),
          styleCode: p.styleCode,
          customer: p.customer,
          artworkCode: p.artworkCode,
          groupSize: p.groupSize,
          colorLayer: p.colorLayer,
          machineTech: p.machineTech,
          frameSize: p.frameSize || undefined,
          framesCount: p.framesCount,
          condition: 'OK',
          reason: `Kế hoạch lọc kho khung (${p.machineTech} · ${p.frameSize || 'chưa rõ kích thước'}) đề xuất hủy bổ sung cho ${targetAlert.id}`,
          requestedBy: actorLabel(prev.currentRole),
          requestedRole: prev.currentRole,
          requestedAt: nowFullStr(),
          status: 'DA_DUYET_CHO_HUY',
          lastRunDate: p.lastRunDate || 'Quá 3 tháng',
          openPOs: [],
          reorderForecast3M: 'Kế hoạch xác nhận thu hồi khung nhôm',
          autoSuggested: true,
          approvedBy: actorLabel(prev.currentRole),
          approvedAt: nowFullStr(),
          okDecision: 'KHONG_REORDER_HUY',
          approvalNote: `Đề xuất hủy đủ khung cho yêu cầu ${targetAlert.id}.`,
        });
      }

      const nextApprovedTotal = targetAlert.approvedFrames + addedFrames;
      const isResolved = nextApprovedTotal >= targetAlert.quantityNeeded;
      const shortageAlerts = (prev.shortageAlerts ?? []).map((a) =>
        a.id !== alertId
          ? a
          : {
              ...a,
              approvedFrames: nextApprovedTotal,
              status: isResolved ? ('RESOLVED' as const) : ('OPEN' as const),
              resolvedAt: isResolved ? nowFullStr() : a.resolvedAt,
              resolvedBy: isResolved ? actorLabel(prev.currentRole) : a.resolvedBy,
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Kế hoạch đề xuất hủy khung bổ sung',
          entity: `${targetAlert.id} (${targetAlert.machineTech} · ${targetAlert.frameSize})`,
          detail: `Đã duyệt hủy ${addedFrames} khung (tổng ${nextApprovedTotal}/${targetAlert.quantityNeeded} khung) để Phòng bản gỡ bản thu hồi khung nhôm.`,
        },
        {
          title: `Đã duyệt hủy ${addedFrames} khung (${targetAlert.machineTech} · ${targetAlert.frameSize})`,
          message: `Kế hoạch đã đề xuất & duyệt hủy ${addedFrames} khung (${nextApprovedTotal}/${targetAlert.quantityNeeded}). Phòng bản có thể gỡ bản thu hồi khung nhôm ngay.`,
          severity: 'SUCCESS',
          targetRoles: ['CANH_KHUNG_LEAD', 'SX_LEAD'],
          category: 'DISPOSAL',
        }
      );

      return {
        ...prev,
        disposals: [...newDisposals, ...updatedDisposals],
        shortageAlerts,
        ...extra,
      };
    });
  };

  const disposeStockFrames: KhungBanContextValue['disposeStockFrames'] = (rows, reason) => {
    setState((prev) => {
      const perms = getPermissions(prev.currentRole);
      const direct = perms.canApproveOkDisposal;
      if (!direct && !perms.canCreateDisposal) return prev;
      const stockIds = new Set((prev.verifiedFrames ?? []).filter(inStock).map((v) => v.id));
      // Máy khác vừa gửi hủy hoặc vừa gỡ bản bộ này thì bỏ qua.
      const fresh = rows.filter((r) => stockIds.has(r.id)
        && !prev.disposals.some((d) => d.status !== 'DA_HUY' && d.status !== 'TU_CHOI_GIU_KHUNG' && disposalCovers(d, r)));
      if (!fresh.length) return prev;
      const by = actorLabel(prev.currentRole);
      const at = nowFullStr();
      const added: DisposalRequest[] = fresh.map((r) => {
        const forecast = r.printDay ? `Còn in ngày ${formatVnDateFull(r.printDay)}` : 'Không còn lịch in trong kế hoạch đang có';
        return {
          id: newRecordId('HUY'),
          styleCode: r.styleCode,
          customer: r.customer,
          artworkCode: r.artworkCode,
          groupSize: r.groupSize,
          colorLayer: r.framesCount ? `${r.framesCount} khung` : 'chưa rõ số khung',
          machineTech: r.machineTech,
          framesCount: r.framesCount,
          condition: 'OK',
          reason: reason || 'Không còn lịch in, thu hồi khung nhôm',
          requestedBy: by,
          requestedRole: prev.currentRole,
          requestedAt: at,
          status: direct ? 'DA_DUYET_CHO_HUY' : 'CHO_DUYET_OK',
          lastRunDate: stampIsoDate(r.verifiedAt) || r.verifiedAt,
          openPOs: [],
          reorderForecast3M: forecast,
          ...(direct && { approvedBy: by, approvedAt: at, okDecision: 'KHONG_REORDER_HUY' as const, approvalNote: `Kế hoạch chọn hủy từ kho. ${forecast}.` }),
        };
      });
      const list = fresh.map((r) => `${r.styleCode} (${r.groupSize})`).join(', ');
      const verb = direct ? 'Duyệt hủy khung trong kho' : 'Đề nghị hủy khung trong kho';
      return {
        ...prev,
        disposals: [...added, ...prev.disposals],
        ...pushLogAndNotif(
          prev,
          { action: verb, entity: `${fresh.length} bộ khung`, detail: `${list}.${reason ? ` Lý do: ${reason}` : ''}` },
          {
            title: `${verb}: ${fresh.length} bộ`,
            message: `${by}: ${list}. ${direct ? 'Gỡ bản và thu hồi khung nhôm.' : 'Kế hoạch xem và duyệt.'}`,
            severity: 'INFO',
            targetRoles: direct ? ['SX_LEAD', 'CANH_KHUNG_LEAD'] : ['PLANNER', 'ADMIN'],
            category: 'DISPOSAL',
          }
        ),
      };
    });
  };

  const saveStockChecks: KhungBanContextValue['saveStockChecks'] = (results) => {
    setState((prev) => {
      const byId = new Map(results.map((r) => [r.id, r]));
      let changed = false;
      const verifiedFrames = (prev.verifiedFrames ?? []).map((v) => {
        const r = byId.get(v.id);
        // Bộ vừa chụp lại hoặc vừa có người xác nhận trong lúc tra TLKT thì bỏ kết quả cũ.
        if (!r || inStock(v) || v.verifiedAt !== r.verifiedAt) return v;
        changed = true;
        return { ...v, okBy: r.ok ? ('TLKT' as const) : undefined, tlktNote: r.note, tlktAt: TODAY };
      });
      return changed ? { ...prev, verifiedFrames } : prev;
    });
  };

  const confirmStockFrame: KhungBanContextValue['confirmStockFrame'] = (id) => {
    setState((prev) => {
      const target = (prev.verifiedFrames ?? []).find((v) => v.id === id);
      if (!getPermissions(prev.currentRole).canInspectWarehouse || !target || inStock(target)) return prev;
      const by = actorLabel(prev.currentRole);
      const note = `${by} đã kiểm thực tế trong kho lúc ${nowFullStr()}`;
      return {
        ...prev,
        verifiedFrames: (prev.verifiedFrames ?? []).map((v) => (v.id === id ? { ...v, okBy: 'NGUOI' as const, note } : v)),
        ...pushLogAndNotif(prev, {
          action: 'Xác nhận khung có trong kho',
          entity: `${target.styleCode} (${target.groupSize})`,
          detail: `${target.machineTech}. ${target.tlktNote ?? 'Chưa so TLKT'}.`,
        }),
      };
    });
  };

  const resolveShortageAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      shortageAlerts: (prev.shortageAlerts ?? []).map((a) =>
        a.id !== alertId
          ? a
          : { ...a, status: 'RESOLVED' as const, resolvedAt: nowFullStr(), resolvedBy: actorLabel(prev.currentRole) }
      ),
    }));
  };

  const value: KhungBanContextValue = {
    ...state,
    shortageAlerts: state.shortageAlerts ?? [],
    setCurrentRole,
    syncError,
    dayLoadSummaries,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    scheduleRequest,
    unscheduleRequest,
    removeFromBacklog,
    savePartialProgress,
    addExtraShotFrame,
    removeExtraShotFrame,
    confirmExtraShots,
    saveOffPlanNote,
    markRequestDone,
    reopenRequest,
    toggleDayOvertime,
    updateSettings,
    addSupportRequest,
    saveSampleRequest,
    withdrawSampleRequest,
    answerSupportRequest,
    withdrawSupportRequest,
    reportFrameShortageToPlanner,
    approveShortageProposal,
    disposeStockFrames,
    saveStockChecks,
    confirmStockFrame,
    resolveShortageAlert,
    approveNgDisposal,
    decideOkDisposal,
    executeDisposalByWarehouse,
    importSampleRows,
    saveImportSourceUrl,
    reconcileScreenRoomShotRows,
    enrichRequestChecklist,
    realtimeSync,
    kehoachAssignments,
    nextWeekAssignments,
    triggerRealtimeSync,
    markNotificationRead,
    setRegisterFrame,
    markAllNotificationsRead,
    addErrorReport,
    resolveErrorReport,
  };

  return <KhungBanContext.Provider value={value}>{children}</KhungBanContext.Provider>;
};

export function useKhungBan() {
  const ctx = useContext(KhungBanContext);
  if (!ctx) throw new Error('useKhungBan must be used inside KhungBanProvider');
  return ctx;
}
