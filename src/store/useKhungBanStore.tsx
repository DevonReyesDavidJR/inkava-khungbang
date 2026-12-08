import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  AppNotification,
  AuditLogEntry,
  DayCapacityConfig,
  DemandOrder,
  DisposalRequest,
  FrameCondition,
  OkReorderDecision,
  PrepRequest,
  ShiftType,
  SystemSettings,
  UserRole,
} from '../types/khungban';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_DAYS,
  INITIAL_DEMANDS,
  INITIAL_DISPOSALS,
  INITIAL_NOTIFICATIONS,
  INITIAL_REQUESTS,
  INITIAL_SETTINGS,
  ROLES,
} from '../data/seedData';
import { SampleExcelRow } from '../utils/excelUtils';
import { getNewKehoachDemandOrders, type KehoachDemandImport } from '../services/kehoachApi';

const STORAGE_KEY = 'ink_p2_khung_ban_v08_live_data';

export interface KhungBanState {
  currentRole: UserRole;
  settings: SystemSettings;
  days: DayCapacityConfig[];
  demands: DemandOrder[];
  requests: PrepRequest[];
  disposals: DisposalRequest[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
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
}

interface KhungBanContextValue extends KhungBanState {
  setCurrentRole: (role: UserRole) => void;
  resetDemoData: () => void;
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
    note?: string;
    frameInUseAtMachine?: string;
    expectedReturnTime?: string;
  }) => { requestId: string; duplicateWarning?: string };
  confirmFinalReadyAfterPrep: (demandId: string, gsId: string) => void;
  // F-KB-03 & F-KB-04: Scheduling & Capacity
  scheduleRequest: (requestId: string, plannedDate: string, plannedShift: ShiftType) => { ok: boolean; error?: string; warning?: string };
  unscheduleRequest: (requestId: string) => void;
  savePartialProgress: (requestId: string, completedFrameIndices: number[], partialNote?: string) => void;
  markRequestDone: (requestId: string) => void;
  toggleDayOvertime: (date: string) => void;
  updateSettings: (patch: Partial<SystemSettings>) => void;
  // F-KB-05: Ad-hoc
  createAdHocRequest: (params: {
    styleCode: string;
    poNumber: string;
    customer: string;
    artworkCode: string;
    machine: string;
    groupSize: string;
    selectedLayers: string[];
    framesCount: number;
    neededDate: string;
    neededTime: string;
    urgent: boolean;
    adHocReason: string;
    note?: string;
  }) => void;
  // F-KB-06: Disposal
  createDisposalRequest: (params: {
    styleCode: string;
    customer: string;
    artworkCode: string;
    groupSize: string;
    colorLayer: string;
    condition: FrameCondition;
    reason: string;
  }) => void;
  approveNgDisposal: (disposalId: string, approve: boolean, note?: string) => void;
  decideOkDisposal: (disposalId: string, decision: OkReorderDecision, keepUntilDate?: string, note?: string) => void;
  executeDisposalByWarehouse: (disposalId: string, note?: string) => void;
  // F-KB-01 Sample upload & live API sync
  importSampleRows: (rows: SampleExcelRow[]) => number;
  importDemandOrdersFromApi: (imports: KehoachDemandImport[], sourceLabel?: string) => number;
  // KHSX exception simulators (EC-KB-01, EC-KB-02, EC-KB-03, EC-KB-09)
  simulateKhsxChange: (demandId: string, action: 'SHIFT_DATE' | 'CHANGE_ARTWORK' | 'TOGGLE_PARALLEL' | 'CANCEL_ORDER' | 'LOCK_ARTWORK') => void;
  // Notifications
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
}

const KhungBanContext = createContext<KhungBanContextValue | null>(null);

function nowStr(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `08/12 ${hh}:${mm}`;
}

function nowFullStr(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `08/12/2026 ${hh}:${mm}`;
}

function loadInitialState(): KhungBanState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as KhungBanState;
    }
  } catch {
    // ignore storage errors
  }
  return {
    currentRole: 'CANH_KHUNG_LEAD',
    settings: INITIAL_SETTINGS,
    days: INITIAL_DAYS,
    demands: INITIAL_DEMANDS,
    requests: INITIAL_REQUESTS,
    disposals: INITIAL_DISPOSALS,
    notifications: INITIAL_NOTIFICATIONS,
    auditLogs: INITIAL_AUDIT_LOGS,
  };
}

export const KhungBanProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<KhungBanState>(loadInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  const pushLogAndNotif = (
    prev: KhungBanState,
    log: Omit<AuditLogEntry, 'id' | 'timestamp' | 'actor' | 'role'>,
    notif?: Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  ): Pick<KhungBanState, 'auditLogs' | 'notifications'> => {
    const newLog: AuditLogEntry = {
      id: `LOG-${Date.now().toString().slice(-5)}`,
      timestamp: nowFullStr(),
      actor: ROLES[prev.currentRole].userName,
      role: prev.currentRole,
      ...log,
    };
    const nextNotifs = notif
      ? [
          {
            id: `NOTIF-${Date.now().toString().slice(-5)}`,
            createdAt: nowStr(),
            read: false,
            ...notif,
          },
          ...prev.notifications,
        ]
      : prev.notifications;
    return {
      auditLogs: [newLog, ...prev.auditLogs],
      notifications: nextNotifs,
    };
  };

  const dayLoadSummaries = useMemo<DayLoadSummary[]>(() => {
    return state.days.map((day) => {
      const scheduled = state.requests.filter(
        (r) => (r.status === 'DA_XEP' || r.status === 'DA_XONG') && r.plannedDate === day.date && !r.orderCancelled
      );
      const sanXuat = scheduled.filter((r) => r.type === 'SAN_XUAT').reduce((s, r) => s + r.framesCount, 0);
      const mau = scheduled.filter((r) => r.type === 'MAU').reduce((s, r) => s + r.framesCount, 0);
      const adHoc = scheduled.filter((r) => r.type === 'AD_HOC').reduce((s, r) => s + r.framesCount, 0);
      const total = sanXuat + mau + adHoc;
      const capacity = day.overtimeApproved ? day.overtimeCapacity : day.baseCapacity;
      const sampleCap = Math.floor((capacity * state.settings.sampleMaxPercent) / 100);
      const utilizationPct = capacity > 0 ? Math.round((total / capacity) * 100) : 0;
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
        utilizationPct,
        over: Math.max(0, total - capacity),
        under: Math.max(0, capacity - total),
        overtimeApproved: day.overtimeApproved,
      };
    });
  }, [state.days, state.requests, state.settings.sampleMaxPercent]);

  const setCurrentRole = (role: UserRole) => {
    setState((prev) => ({ ...prev, currentRole: role }));
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState({
      currentRole: 'CANH_KHUNG_LEAD',
      settings: INITIAL_SETTINGS,
      days: INITIAL_DAYS,
      demands: INITIAL_DEMANDS,
      requests: INITIAL_REQUESTS,
      disposals: INITIAL_DISPOSALS,
      notifications: INITIAL_NOTIFICATIONS,
      auditLogs: INITIAL_AUDIT_LOGS,
    });
  };

  const markGroupSizeReady = (demandId: string, gsId: string, note?: string) => {
    setState((prev) => {
      const targetDemand = prev.demands.find((d) => d.id === demandId);
      const targetGs = targetDemand?.groupSizes.find((g) => g.id === gsId);
      if (!targetDemand || !targetGs) return prev;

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
                      inspectedAt: nowStr(),
                      inspectedBy: ROLES[prev.currentRole].userName,
                      inspectionNote: note || 'Đã kiểm tra thực tế tại kho: đủ số lượng & đạt chuẩn OK.',
                      awaitingFinalConfirm: false,
                    }
              ),
            }
      );

      const extra = pushLogAndNotif(prev, {
        action: 'Xác nhận Đủ khung (Kiểm thực tế)',
        entity: `${targetDemand.styleCode} / ${targetGs.groupSize}`,
        detail: `Tất cả ${targetGs.framesRequired} khung đạt chuẩn OK tại kho (BR-KB-02).`,
      });

      return { ...prev, demands, ...extra };
    });
  };

  const submitInspectionNeedPrep: KhungBanContextValue['submitInspectionNeedPrep'] = (params) => {
    const demand = state.demands.find((d) => d.id === params.demandId);
    const gs = demand?.groupSizes.find((g) => g.id === params.gsId);
    const requestId = `REQ-${Math.floor(300 + Math.random() * 699)}`;

    // F-KB-02 rule 3: check duplicate open request (warn, don't auto-merge)
    const duplicate = state.requests.find(
      (r) =>
        r.status !== 'DA_XONG' &&
        r.styleCode === demand?.styleCode &&
        r.groupSize === gs?.groupSize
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
                      inspectedAt: nowStr(),
                      inspectedBy: ROLES[prev.currentRole].userName,
                      inspectionNote: params.note,
                      frameInUseAtMachine: params.frameInUseAtMachine,
                      expectedReturnTime: params.expectedReturnTime,
                      awaitingFinalConfirm: false,
                    }
              ),
            }
      );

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
        status: 'CHO_XEP',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: demand.artworkLocked,
      };

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Gửi yêu cầu canh KHẨN từ kiểm kho' : 'Gửi yêu cầu canh khung',
          entity: `${requestId} / ${demand.styleCode} (${gs.groupSize})`,
          detail: `Cần canh ${params.framesCount} khung (${newReq.selectedLayers.join(', ')}). Ngày cần: ${params.neededDate}.`,
        },
        {
          title: params.urgent
            ? `KHẨN: ${demand.styleCode} cần canh ${params.framesCount} khung`
            : `Yêu cầu canh mới: ${demand.styleCode} (${gs.groupSize})`,
          message: `${ROLES[prev.currentRole].userName} vừa gửi yêu cầu canh ${params.framesCount} khung cho ${demand.styleCode} - ${gs.groupSize}. Ngày cần: ${params.neededDate}.`,
          severity: params.urgent ? 'CRITICAL' : 'INFO',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: params.urgent ? 'AD_HOC' : 'PROGRESS',
        }
      );

      return {
        ...prev,
        demands,
        requests: [newReq, ...prev.requests],
        ...extra,
      };
    });

    return {
      requestId,
      duplicateWarning: duplicate
        ? `Lưu ý: Đã có phiếu mở ${duplicate.id} cho cùng mã ${demand.styleCode} - ${gs.groupSize} (${duplicate.framesCount} khung). Hệ thống không tự gộp; tổ canh khung sẽ kiểm tra để tránh làm trùng.`
        : undefined,
    };
  };

  const confirmFinalReadyAfterPrep = (demandId: string, gsId: string) => {
    markGroupSizeReady(demandId, gsId, 'Đã kiểm tra thực tế khung vừa canh xong: đạt chuẩn OK, xác nhận Đủ khung.');
  };

  const scheduleRequest: KhungBanContextValue['scheduleRequest'] = (requestId, plannedDate, plannedShift) => {
    const req = state.requests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: 'Không tìm thấy yêu cầu.' };

    // BR-KB-03: Không xếp canh trước ngày có rập/bản/artwork đã chốt
    if (!req.artworkLocked) {
      return {
        ok: false,
        error: 'Vi phạm BR-KB-03: Không thể xếp canh vì mã hàng chưa chốt rập/bản/artwork.',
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
      warning = `Cảnh báo BR-KB-12: Tổng khung Mẫu ngày ${plannedDate} đạt ${projectedSample}/${sampleCap} khung (vượt trần ${state.settings.sampleMaxPercent}% dành cho Mẫu).`;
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
          action: 'Xếp lịch canh khung',
          entity: `${req.id} / ${req.styleCode}`,
          detail: `Xếp ${req.framesCount} khung vào ${plannedDate} (${plannedShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}).${warning ? ' ' + warning : ''}`,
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
              message: `Dự kiến canh ngày ${plannedDate} - ${plannedShift === 'CA_1' ? 'Ca 1' : 'Ca 2'}.`,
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

  const savePartialProgress = (requestId: string, completedFrameIndices: number[], partialNote?: string) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req) return prev;

      const cleanIndices = Array.from(
        new Set(completedFrameIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < req.framesCount))
      ).sort((a, b) => a - b);
      const trimmedNote = partialNote?.trim() || undefined;
      const ts = nowStr();

      const requests = prev.requests.map((r) =>
        r.id !== requestId
          ? r
          : {
              ...r,
              completedFrameIndices: cleanIndices,
              partialNote: trimmedNote,
              partialUpdatedAt: ts,
            }
      );

      const remaining = Math.max(0, req.framesCount - cleanIndices.length);

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Xác nhận tạm - Khung chụp chưa xong',
          entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
          detail: `Chưa xác nhận đủ khung: mới xong ${cleanIndices.length}/${req.framesCount} khung (còn thiếu ${remaining} khung).${trimmedNote ? ` Lý do tạm dừng: ${trimmedNote}` : ''}`,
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

  const markRequestDone = (requestId: string) => {
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      if (!req) return prev;

      const requests = prev.requests.map((r) =>
        r.id !== requestId
          ? r
          : {
              ...r,
              status: 'DA_XONG' as const,
              completedFrameIndices: Array.from({ length: r.framesCount }, (_, i) => i),
              partialNote: undefined,
              completedAt: nowStr(),
              completedBy: ROLES[prev.currentRole].userName,
            }
      );

      // Mark corresponding demand groupSize as awaitingFinalConfirm (Tổ trưởng SX phải kiểm thực tế trước khi xác nhận Đủ khung)
      const demands = prev.demands.map((d) =>
        d.id !== req.demandOrderId
          ? d
          : {
              ...d,
              groupSizes: d.groupSizes.map((g) =>
                g.id !== req.groupSizeId ? g : { ...g, awaitingFinalConfirm: true }
              ),
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Báo Đã xong canh khung',
          entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
          detail: `Hoàn tất ${req.framesCount} khung. Chờ Tổ trưởng SX kiểm thực tế & xác nhận đủ khung.`,
        },
        {
          title: `Đã canh xong: ${req.styleCode} (${req.groupSize})`,
          message: `Tổ canh khung đã báo hoàn tất ${req.framesCount} khung. Vui lòng kiểm tra thực tế tại kho trước khi xác nhận Đủ khung.`,
          severity: 'SUCCESS',
          targetRoles: ['SX_LEAD', 'SAMPLE_TEAM'],
          category: 'PROGRESS',
        }
      );

      return { ...prev, requests, demands, ...extra };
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

  const createAdHocRequest: KhungBanContextValue['createAdHocRequest'] = (params) => {
    setState((prev) => {
      const id = `ADH-${Math.floor(100 + Math.random() * 899)}`;
      const newReq: PrepRequest = {
        id,
        styleCode: params.styleCode,
        poNumber: params.poNumber || 'AD-HOC',
        customer: params.customer || 'Nội bộ',
        artworkCode: params.artworkCode,
        machine: params.machine,
        type: 'AD_HOC',
        groupSize: params.groupSize,
        selectedLayers: params.selectedLayers.length > 0 ? params.selectedLayers : [`${params.framesCount} khung`],
        framesCount: params.framesCount,
        productionDate: params.neededDate,
        neededDate: params.neededDate,
        neededTime: params.neededTime,
        urgent: params.urgent,
        adHocReason: params.adHocReason,
        note: params.note,
        status: 'CHO_XEP',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: true,
      };

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Tạo Ad-hoc KHẨN (Máy đang chờ)' : 'Tạo yêu cầu Ad-hoc',
          entity: `${id} / ${params.styleCode}`,
          detail: `${params.framesCount} khung (${params.groupSize}) - Lý do: ${params.adHocReason}. Cần lúc ${params.neededTime} ngày ${params.neededDate}.`,
        },
        {
          title: params.urgent
            ? `KHẨN - Máy ${params.machine} đang chờ: ${params.styleCode}`
            : `Yêu cầu Ad-hoc mới: ${params.styleCode}`,
          message: `Lý do: ${params.adHocReason}. Cần ${params.framesCount} khung (${params.groupSize}) trước ${params.neededTime} ngày ${params.neededDate}.`,
          severity: params.urgent ? 'CRITICAL' : 'WARNING',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: 'AD_HOC',
        }
      );

      return { ...prev, requests: [newReq, ...prev.requests], ...extra };
    });
  };

  const createDisposalRequest: KhungBanContextValue['createDisposalRequest'] = (params) => {
    setState((prev) => {
      const id = `HUY-${Math.floor(100 + Math.random() * 899)}`;
      const isOk = params.condition === 'OK';
      const newDisp: DisposalRequest = {
        id,
        ...params,
        requestedBy: ROLES[prev.currentRole].userName,
        requestedRole: prev.currentRole,
        requestedAt: nowStr(),
        status: isOk ? 'CHO_DUYET_OK' : 'CHO_DUYET_NG',
        lastRunDate: '20/10/2026',
        openPOs: isOk && params.styleCode.startsWith('DC') ? ['PO-2701-044 (Mở)'] : [],
        reorderForecast3M: isOk && params.styleCode.startsWith('DC')
          ? 'Có kế hoạch Reorder dự kiến tháng 01/2027'
          : 'Chưa ghi nhận PO mới trong 3 tháng tới',
        hoursWaiting: 0,
      };

      const extra = pushLogAndNotif(
        prev,
        {
          action: `Đề nghị hủy khung ${params.condition}`,
          entity: `${id} / ${params.styleCode}`,
          detail: `${params.groupSize} - ${params.colorLayer}. Lý do: ${params.reason}`,
        },
        {
          title: isOk
            ? `Cần Kế hoạch duyệt hủy khung OK: ${params.styleCode}`
            : `Cần Tổ trưởng canh khung duyệt hủy NG: ${params.styleCode}`,
          message: `${ROLES[prev.currentRole].userName} đề nghị hủy ${params.styleCode} (${params.groupSize}).`,
          severity: isOk ? 'WARNING' : 'INFO',
          targetRoles: isOk ? ['PLANNER'] : ['CANH_KHUNG_LEAD'],
          category: 'DISPOSAL',
        }
      );

      return { ...prev, disposals: [newDisp, ...prev.disposals], ...extra };
    });
  };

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
              approvedBy: ROLES[prev.currentRole].userName,
              approvedAt: nowStr(),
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
              message: `Tổ trưởng canh khung đã duyệt hủy khung NG. Tổ sản xuất / Phòng canh khung thực hiện gỡ bản và thu hồi khung nhôm.`,
              severity: 'INFO',
              targetRoles: ['SX_LEAD', 'CANH_KHUNG_LEAD'],
              category: 'DISPOSAL',
            }
          : undefined
      );

      return { ...prev, disposals, ...extra };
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
              approvedBy: ROLES[prev.currentRole].userName,
              approvedAt: nowStr(),
              approvalNote:
                note ||
                (isApprove
                  ? 'Xác nhận không reorder trong 3 tháng tới - đồng ý hủy.'
                  : decision === 'CO_REORDER_GIU'
                    ? `Có reorder trong 3 tháng tới - BẮT BUỘC GIỮ KHUNG${keepUntilDate ? ` (dự kiến ${keepUntilDate})` : ''}.`
                    : `Chưa chắc reorder - giữ khung đến ${keepUntilDate || 'khi xác nhận lại'}.`),
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: isApprove ? 'Kế hoạch duyệt hủy khung OK' : 'Kế hoạch TỪ CHỐI hủy khung OK (Giữ khung)',
          entity: `${target.id} / ${target.styleCode}`,
          detail: isApprove
            ? 'Không có reorder trong 3 tháng (BR-KB-14). Chuyển gỡ bản thu hồi khung nhôm.'
            : `Giữ khung theo quyết định ${decision}${keepUntilDate ? ` đến ${keepUntilDate}` : ''}.`,
        },
        {
          title: isApprove
            ? `Kế hoạch đồng ý hủy khung OK: ${target.styleCode}`
            : `KHÔNG HỦY khung OK: ${target.styleCode} (Có reorder)`,
          message: isApprove
            ? `Phòng canh khung / Tổ sản xuất thực hiện gỡ bản và ghi nhận thu hồi khung nhôm.`
            : `Kế hoạch yêu cầu giữ khung (${target.id}) để phục vụ reorder.`,
          severity: isApprove ? 'INFO' : 'WARNING',
          targetRoles: ['SX_LEAD', 'CANH_KHUNG_LEAD'],
          category: 'DISPOSAL',
        }
      );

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
              executedBy: ROLES[prev.currentRole].userName,
              executedAt: nowStr(),
              executionNote: note || 'Đã gỡ bản sạch, thu hồi khung nhôm về giá khung trống (BR-KB-13).',
            }
      );

      const extra = pushLogAndNotif(prev, {
        action: 'Xác nhận Đã hủy (Gỡ bản thu hồi khung)',
        entity: `${target.id} / ${target.styleCode}`,
        detail: `${ROLES[prev.currentRole].userName} xác nhận đã gỡ bản và giữ lại khung nhôm tái sử dụng.`,
      });

      return { ...prev, disposals, ...extra };
    });
  };

  const importSampleRows = (rows: SampleExcelRow[]) => {
    setState((prev) => {
      const newReqs: PrepRequest[] = rows.map((row, i) => ({
        id: `MAU-${Date.now().toString().slice(-4)}-${i + 1}`,
        styleCode: row.maMau,
        poNumber: `MẪU-${row.khachHang.slice(0, 3).toUpperCase()}`,
        customer: row.khachHang,
        artworkCode: row.hinhIn,
        machine: row.congNghe || 'Bàn mẫu',
        type: 'MAU',
        groupSize: row.groupSize,
        selectedLayers:
          row.frameDetails && row.frameDetails.length > 0
            ? row.frameDetails
            : [`${row.soMau} màu theo file mẫu`],
        framesCount: row.soMau,
        productionDate: row.ngayCanMau,
        neededDate: row.ngayCanMau,
        neededTime: row.khungGio,
        urgent: row.mucUuTien === 'CAO',
        note: row.note || `Đề nghị: ${row.nguoiPhuTrach} | Ưu tiên: ${row.mucUuTien}`,
        status: 'CHO_XEP',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: true,
      }));

      const totalFrames = rows.reduce((s, r) => s + r.soMau, 0);
      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Upload Excel Kế hoạch mẫu',
          entity: `${rows.length} dòng mẫu (${totalFrames} khung)`,
          detail: `Nạp thành công ${rows.length} dòng nhu cầu Mẫu vào danh sách chờ xếp, dùng chung năng lực 50 khung/ngày.`,
        },
        {
          title: `Kế hoạch mẫu mới: +${rows.length} dòng (${totalFrames} khung)`,
          message: `${ROLES[prev.currentRole].userName} vừa upload file kế hoạch mẫu. Lưu ý ưu tiên hàng sản xuất và trần năng lực mẫu (${prev.settings.sampleMaxPercent}%).`,
          severity: 'INFO',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: 'PROGRESS',
        }
      );

      return {
        ...prev,
        requests: [...newReqs, ...prev.requests],
        ...extra,
      };
    });
    return rows.length;
  };

  const importDemandOrdersFromApi: KhungBanContextValue['importDemandOrdersFromApi'] = (
    imports,
    sourceLabel = 'API kehoach.inkava.com.vn'
  ) => {
    const addedCount = getNewKehoachDemandOrders(state.demands, imports).length;
    if (addedCount === 0) return 0;
    setState((prev) => {
      const orders = getNewKehoachDemandOrders(prev.demands, imports);
      if (orders.length === 0) return prev;
      const styles = Array.from(new Set(orders.map((o) => o.styleCode))).join(', ');

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Đồng bộ mã khung từ API KHSX',
          entity: `${styles} (${orders.length} mã/màu)`,
          detail: `Nạp ${orders.length} đơn khung thực tế từ ${sourceLabel} vào danh sách Kiểm kho.`,
        },
        {
          title: `Đã nạp từ API KHSX: ${styles} (${orders.length} mã/màu)`,
          message: `${ROLES[prev.currentRole].userName} vừa đồng bộ bộ khung thực tế từ ${sourceLabel}. Tổ sản xuất có thể kiểm kho & gửi yêu cầu canh ngay.`,
          severity: 'SUCCESS',
          targetRoles: ['SX_LEAD', 'CANH_KHUNG_LEAD', 'PLANNER'],
          category: 'KHSX_CHANGE',
        }
      );

      return {
        ...prev,
        demands: [...orders, ...prev.demands],
        ...extra,
      };
    });
    return addedCount;
  };

  const simulateKhsxChange: KhungBanContextValue['simulateKhsxChange'] = (demandId, action) => {
    setState((prev) => {
      const target = prev.demands.find((d) => d.id === demandId);
      if (!target) return prev;

      let demands = prev.demands;
      let requests = prev.requests;
      let logAction = '';
      let logDetail = '';
      let notifTitle = '';
      let notifMsg = '';

      if (action === 'SHIFT_DATE') {
        // EC-KB-01: Dời ngày lên máy +2 ngày
        const shiftDateStr = (d: string) => {
          const dt = new Date(`${d}T00:00:00`);
          dt.setDate(dt.getDate() + 2);
          return dt.toISOString().slice(0, 10);
        };
        const nextProd = shiftDateStr(target.productionDate);
        const nextNeed = shiftDateStr(target.neededDate);
        demands = prev.demands.map((d) =>
          d.id !== demandId ? d : { ...d, productionDate: nextProd, neededDate: nextNeed }
        );
        requests = prev.requests.map((r) =>
          r.demandOrderId !== demandId ? r : { ...r, productionDate: nextProd, neededDate: nextNeed }
        );
        logAction = 'KHSX dời lịch lên máy (EC-KB-01)';
        logDetail = `${target.styleCode} dời từ ${target.productionDate} sang ${nextProd}. Khung đã canh được giữ nguyên, không tính lại tải đã xong.`;
        notifTitle = `KHSX đổi ngày: ${target.styleCode}`;
        notifMsg = `Ngày lên máy dời sang ${nextProd} (ngày cần ${nextNeed}). Tổ canh khung kiểm tra lại lịch xếp.`;
      } else if (action === 'CHANGE_ARTWORK') {
        // EC-KB-02: Rập/artwork đổi phiên bản sau khi đã canh
        demands = prev.demands.map((d) =>
          d.id !== demandId
            ? d
            : { ...d, artworkVersion: `${d.artworkVersion}.1 (Mới)`, artworkChangedWarning: true }
        );
        requests = prev.requests.map((r) =>
          r.demandOrderId !== demandId ? r : { ...r, artworkChangedWarning: true }
        );
        logAction = 'Đổi phiên bản Rập/Artwork (EC-KB-02)';
        logDetail = `${target.styleCode} cập nhật phiên bản rập/artwork mới. Đã bật cảnh báo kiểm tra lại khung cũ.`;
        notifTitle = `Cảnh báo đổi Artwork: ${target.styleCode}`;
        notifMsg = `Phiên bản rập/artwork vừa thay đổi. Cần kiểm tra lại khung cũ và đề nghị hủy nếu không phù hợp.`;
      } else if (action === 'TOGGLE_PARALLEL') {
        // EC-KB-03: Chạy song song 2 máy -> nhân đôi bộ khung
        const nextParallel = !target.parallelMachines;
        demands = prev.demands.map((d) =>
          d.id !== demandId
            ? d
            : {
                ...d,
                parallelMachines: nextParallel,
                machine: nextParallel ? `${d.machine} + Máy 07` : d.machine.replace(' + Máy 07', ''),
                groupSizes: d.groupSizes.map((g) => ({
                  ...g,
                  framesRequired: nextParallel ? g.framesRequired * 2 : Math.max(1, Math.round(g.framesRequired / 2)),
                })),
              }
        );
        logAction = nextParallel ? 'Bật chạy song song 2 máy (EC-KB-03)' : 'Tắt chạy song song 2 máy';
        logDetail = `${target.styleCode} ${nextParallel ? 'nhân đôi số bộ khung cần trong khoảng thời gian chạy song song' : 'khôi phục 1 bộ khung'}.`;
        notifTitle = `KHSX cập nhật chạy song song: ${target.styleCode}`;
        notifMsg = logDetail;
      } else if (action === 'LOCK_ARTWORK') {
        demands = prev.demands.map((d) =>
          d.id !== demandId ? d : { ...d, artworkLocked: true, artworkLockDate: '2026-12-08' }
        );
        requests = prev.requests.map((r) =>
          r.demandOrderId !== demandId ? r : { ...r, artworkLocked: true }
        );
        logAction = 'Chốt Rập/Artwork (BR-KB-03)';
        logDetail = `${target.styleCode} đã chốt rập/artwork, cho phép xếp lịch canh khung.`;
        notifTitle = `Đã chốt rập/artwork: ${target.styleCode}`;
        notifMsg = `Có thể tiến hành xếp lịch canh khung cho ${target.styleCode}.`;
      } else if (action === 'CANCEL_ORDER') {
        // EC-KB-09: Hủy đơn hàng -> gỡ nhu cầu chưa canh, giữ khung đã canh chờ quyết định hủy
        demands = prev.demands.map((d) => (d.id !== demandId ? d : { ...d, orderCancelled: true }));
        requests = prev.requests
          .filter((r) => !(r.demandOrderId === demandId && r.status !== 'DA_XONG'))
          .map((r) => (r.demandOrderId === demandId ? { ...r, orderCancelled: true } : r));
        logAction = 'Hủy đơn hàng KHSX (EC-KB-09)';
        logDetail = `Đã gỡ các nhu cầu chưa canh của ${target.styleCode}; khung đã canh xong được giữ lại chờ quyết định hủy theo F-KB-06.`;
        notifTitle = `Đơn hàng bị hủy: ${target.styleCode}`;
        notifMsg = logDetail;
      }

      const extra = pushLogAndNotif(
        prev,
        {
          action: logAction,
          entity: `${target.styleCode} (${target.poNumber})`,
          detail: logDetail,
        },
        {
          title: notifTitle,
          message: notifMsg,
          severity: action === 'CANCEL_ORDER' || action === 'CHANGE_ARTWORK' ? 'WARNING' : 'INFO',
          targetRoles: ['CANH_KHUNG_LEAD', 'SX_LEAD', 'PLANNER'],
          category: 'KHSX_CHANGE',
        }
      );

      return { ...prev, demands, requests, ...extra };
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

  const value: KhungBanContextValue = {
    ...state,
    setCurrentRole,
    resetDemoData,
    dayLoadSummaries,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    confirmFinalReadyAfterPrep,
    scheduleRequest,
    unscheduleRequest,
    savePartialProgress,
    markRequestDone,
    toggleDayOvertime,
    updateSettings,
    createAdHocRequest,
    createDisposalRequest,
    approveNgDisposal,
    decideOkDisposal,
    executeDisposalByWarehouse,
    importSampleRows,
    importDemandOrdersFromApi,
    simulateKhsxChange,
    markNotificationRead,
    markAllNotificationsRead,
  };

  return <KhungBanContext.Provider value={value}>{children}</KhungBanContext.Provider>;
};

export function useKhungBan() {
  const ctx = useContext(KhungBanContext);
  if (!ctx) throw new Error('useKhungBan must be used inside KhungBanProvider');
  return ctx;
}
