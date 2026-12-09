import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppNotification,
  AuditLogEntry,
  DayCapacityConfig,
  DemandOrder,
  DisposalRequest,
  FrameCondition,
  FrameShortageAlert,
  ImportSource,
  OkReorderDecision,
  PrepRequest,
  ShiftType,
  SystemSettings,
  UserRole,
} from '../types/khungban';
import {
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
} from '../data/seedData';
import type { SampleExcelRow, SampleParseMeta } from '../utils/excelUtils';
import {
  fetchKhungCanChup,
  getNewKehoachDemandOrders,
  KEHOACH_CAN_CHUP_URL,
  mapKhungCanChupToDemandOrders,
  mapKhungCanChupToPrepRequests,
  type KehoachDemandImport,
} from '../services/kehoachApi';
import { getPermissions } from '../auth/permissions';
import { useAuth } from '../auth/authStore';
import { getDataSourceInfo } from '../services/dataAdapter';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import {
  loadStoredApiKeys,
  persistStoredApiKeys,
  type ApiKeyConfig,
  type ApiKeyMap,
} from '../services/apiKeyStore';
import {
  appendSampleRowToSharePoint,
  loadSharePointWebhookUrl,
  persistSharePointWebhookUrl,
} from '../services/sharepointSync';
import { getVietnamDate, suggestPrepSchedule, type PrepAssignment } from '../utils/prepSchedule';

const STORAGE_KEY = 'ink_p2_khung_ban_v08_live_data';

let uidSeq = 0;
function nextUid(prefix: string): string {
  uidSeq = (uidSeq + 1) % 10000;
  return `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}${String(uidSeq).padStart(2, '0')}`;
}

function isDamagedFrameText(text?: string): boolean {
  if (!text) return false;
  return /hỏng|rách|tụt|vỡ|hư|\bng\b/i.test(text);
}

export interface KhungBanState {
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
  importApiKeys?: ApiKeyMap;
  sharepointSampleWebhookUrl?: string;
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
    frameDamaged?: boolean;
    note?: string;
    frameInUseAtMachine?: string;
    expectedReturnTime?: string;
  }) => { requestId: string; duplicateWarning?: string };
  confirmFinalReadyAfterPrep: (demandId: string, gsId: string) => void;
  // F-KB-03 & F-KB-04: Scheduling & Capacity
  scheduleRequest: (requestId: string, plannedDate: string, plannedShift: ShiftType) => { ok: boolean; error?: string; warning?: string };
  applySuggestedSchedule: (assignments: PrepAssignment[], plannedShift: ShiftType) => boolean;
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
  createSampleRequest: (params: {
    styleCode: string;
    customer: string;
    machine: string;
    framesCount: number;
    neededDate: string;
    urgent: boolean;
    note?: string;
  }) => void;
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
  importSampleRows: (rows: SampleExcelRow[], format: SampleParseMeta['format'], viaApi: boolean) => { count: number; frames: number };
  importDemandOrdersFromApi: (imports: KehoachDemandImport[], sourceLabel?: string) => number;
  saveImportSourceUrl: (source: ImportSource, url: string) => void;
  saveImportApiKey: (source: ImportSource, config: ApiKeyConfig | null) => void;
  saveSharePointWebhookUrl: (url: string) => void;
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
  // KHSX exception simulators (EC-KB-01, EC-KB-02, EC-KB-03, EC-KB-09)
  simulateKhsxChange: (demandId: string, action: 'SHIFT_DATE' | 'CHANGE_ARTWORK' | 'TOGGLE_PARALLEL' | 'CANCEL_ORDER' | 'LOCK_ARTWORK') => void;
  // Notifications
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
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

function loadInitialState(): KhungBanState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const savedState = JSON.parse(raw) as KhungBanState & { productionWorkbook?: unknown };
      delete savedState.productionWorkbook;
      return {
        ...savedState,
        importSourceUrls: {
          'ke-hoach': KEHOACH_CAN_CHUP_URL,
          ...(savedState.importSourceUrls ?? {}),
        },
      };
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
    shortageAlerts: [],
    notifications: INITIAL_NOTIFICATIONS,
    auditLogs: INITIAL_AUDIT_LOGS,
    importSourceUrls: {
      'ke-hoach': KEHOACH_CAN_CHUP_URL,
    },
  };
}

function getDayLoadSummaries(
  days: DayCapacityConfig[], requests: PrepRequest[], sampleMaxPercent: number
): DayLoadSummary[] {
  return days.map((day) => {
    const scheduled = requests.filter(
      (r) => (r.status === 'DA_XEP' || r.status === 'DA_XONG') && r.plannedDate === day.date && !r.orderCancelled
    );
    const sanXuat = scheduled.filter((r) => r.type === 'SAN_XUAT').reduce((s, r) => s + r.framesCount, 0);
    const mau = scheduled.filter((r) => r.type === 'MAU').reduce((s, r) => s + r.framesCount, 0);
    const adHoc = scheduled.filter((r) => r.type === 'AD_HOC').reduce((s, r) => s + r.framesCount, 0);
    const total = sanXuat + mau + adHoc;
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
    };
  });
}

function getNewSampleRows(requests: PrepRequest[], rows: SampleExcelRow[], format: SampleParseMeta['format']) {
  if (format !== 'INKAVA_MAU') return rows;

  // Match the groups produced by the PTM workbook, even if a local request already has a schedule.
  const groupKey = (ref: string, customer: string, date: string, machine: string) =>
    JSON.stringify([ref, customer, date, machine].map((value) => value.trim().toUpperCase()));
  const known = new Set(requests
    .filter((request) => request.type === 'MAU' && !request.orderCancelled)
    .map((request) => groupKey(request.styleCode, request.customer, request.neededDate, request.machine)));
  return rows.filter((row) => {
    const key = groupKey(row.maMau, row.khachHang, row.ngayCanMau, row.congNghe || 'Bàn mẫu');
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
}

export const KhungBanProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const apiMode = isServerApiMode();
  const [state, setState] = useState<KhungBanState>(loadInitialState);

  const serverVersionRef = useRef<number>(0);
  const hydratedRef = useRef<boolean>(!apiMode);
  const applyingRemoteRef = useRef<boolean>(false);
  const lastSavedJsonRef = useRef<string>('');
  const lastKccKeyRef = useRef<string>('');
  const kccInFlightRef = useRef<boolean>(false);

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
    if (kccInFlightRef.current) return;
    kccInFlightRef.current = true;
    setRealtimeSync((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const resp = await fetchKhungCanChup(from, to);
      const syncKey = `${resp.from}:${resp.to}:${resp.asOf?.datasetVersion ?? 0}:${resp.asOf?.syncRun ?? 0}`;
      const chuaCount = (resp.items || []).filter((it) => it.chupKhung?.state === 'chua').length;
      const chuaCoMaKhungCount = Array.isArray(resp.chuaCoMaKhung) ? resp.chuaCoMaKhung.length : 0;

      const isChanged = syncKey !== lastKccKeyRef.current || Boolean(from || to);
      if (isChanged) {
        lastKccKeyRef.current = syncKey;
        const incomingOrders = mapKhungCanChupToDemandOrders(resp);
        const { pendingRequests, completedIds } = mapKhungCanChupToPrepRequests(resp);

        setState((prev) => {
          const existingById = new Map(prev.demands.map((d) => [d.id, d]));
          const mergedIncoming: DemandOrder[] = incomingOrders.map((inc) => {
            const old = existingById.get(inc.id);
            if (!old) return inc;
            const oldGsById = new Map(old.groupSizes.map((g) => [g.id, g]));
            const mergedGroupSizes = inc.groupSizes.map((newGs) => {
              const oldGs = oldGsById.get(newGs.id);
              if (!oldGs) return newGs;
              // Preserve local warehouse inspection state while refreshing API specs
              return {
                ...newGs,
                inspectionStatus: oldGs.inspectionStatus,
                framesToPrep: oldGs.framesToPrep,
                inspectedAt: oldGs.inspectedAt,
                inspectedBy: oldGs.inspectedBy,
                inspectionNote:
                  oldGs.inspectionStatus !== 'CHUA_KIEM' ? oldGs.inspectionNote : newGs.inspectionNote,
                frameInUseAtMachine: oldGs.frameInUseAtMachine,
                expectedReturnTime: oldGs.expectedReturnTime,
                awaitingFinalConfirm: oldGs.awaitingFinalConfirm,
              };
            });
            return {
              ...inc,
              orderCancelled: old.orderCancelled,
              parallelMachines: old.parallelMachines,
              groupSizes: mergedGroupSizes,
            };
          });

          const incomingIds = new Set(mergedIncoming.map((d) => d.id));
          const preservedOther = prev.demands.filter((d) => !incomingIds.has(d.id));

          // Non-destructive merge of unshot frames into PrepRequests
          const existingReqById = new Map(prev.requests.map((r) => [r.id, r]));
          const mergedKccReqs: PrepRequest[] = pendingRequests.map((incReq) => {
            const oldReq = existingReqById.get(incReq.id);
            if (!oldReq) return incReq;
            return {
              ...incReq,
              status: oldReq.status,
              plannedDate: oldReq.plannedDate,
              plannedShift: oldReq.plannedShift,
              completedFrameIndices: oldReq.completedFrameIndices,
              partialNote: oldReq.partialNote,
              partialUpdatedAt: oldReq.partialUpdatedAt,
              completedAt: oldReq.completedAt,
              completedBy: oldReq.completedBy,
              orderCancelled: oldReq.orderCancelled,
            };
          });

          const incomingReqIds = new Set(mergedKccReqs.map((r) => r.id));
          const preservedReqs: PrepRequest[] = prev.requests
            .filter((r) => !incomingReqIds.has(r.id))
            .map((r) => {
              if (completedIds.has(r.id) && r.status !== 'DA_XONG') {
                return {
                  ...r,
                  status: 'DA_XONG',
                  completedAt: r.completedAt ?? nowStr(),
                  completedBy: r.completedBy ?? 'API Kế hoạch (Đạt)',
                };
              }
              return r;
            });

          const combinedReqs = [...mergedKccReqs, ...preservedReqs];

          // Automatically schedule newly arrived unshot frames across the 5-day window (Ca 1 / Ca 2)
          const loadsBeforeAuto = getDayLoadSummaries(prev.days, combinedReqs, prev.settings.sampleMaxPercent);
          const autoPlan = suggestPrepSchedule(combinedReqs, loadsBeforeAuto, getVietnamDate());
          const autoById = new Map(autoPlan.assignments.map((a) => [a.requestId, a]));

          const finalReqs: PrepRequest[] = combinedReqs.map((r) => {
            const assigned = autoById.get(r.id);
            if (!assigned || r.status !== 'CHO_XEP') return r;
            return {
              ...r,
              status: 'DA_XEP',
              plannedDate: assigned.date,
              plannedShift: assigned.shift,
            };
          });

          return {
            ...prev,
            demands: [...mergedIncoming, ...preservedOther],
            requests: finalReqs,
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

  // Automatic realtime sync every 60s (1 req/min << 30 req/min limit), paused when tab is hidden
  useEffect(() => {
    if (!currentUser) return;
    void triggerRealtimeSync();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void triggerRealtimeSync();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Persist locally as cache / offline fallback
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (state.importApiKeys) {
        persistStoredApiKeys(state.importApiKeys);
      }
      if (typeof state.sharepointSampleWebhookUrl === 'string') {
        persistSharePointWebhookUrl(state.sharepointSampleWebhookUrl);
      }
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

  // Online Server Sync: initial hydrate + periodic polling (when VITE_DATA_MODE=api)
  useEffect(() => {
    if (!apiMode || !currentUser) return;
    let cancelled = false;
    const { syncIntervalSec } = getDataSourceInfo();

    const pullRemoteState = async () => {
      if (document.hidden && hydratedRef.current) return;
      const res = await serverApiRequest<{
        version: number;
        updatedAt: string | null;
        state: Omit<KhungBanState, 'currentRole'> | null;
      }>('/state');
      if (cancelled || !res.ok || !res.data) return;

      const { version, state: remoteState } = res.data;
      if (remoteState && version > serverVersionRef.current) {
        serverVersionRef.current = version;
        applyingRemoteRef.current = true;
        lastSavedJsonRef.current = JSON.stringify(remoteState);
        setState((prev) => ({
          ...prev,
          ...remoteState,
          currentRole: prev.currentRole,
        }));
      }
      hydratedRef.current = true;
    };

    pullRemoteState();
    const timer = window.setInterval(pullRemoteState, Math.max(5, syncIntervalSec) * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [apiMode, currentUser]);

  // Online Server Sync: debounced PUT on local operational edits
  useEffect(() => {
    if (!apiMode || !currentUser || !hydratedRef.current) return;
    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }

    const { currentRole: _omitRole, ...persistable } = state;
    const serialized = JSON.stringify(persistable);
    if (serialized === lastSavedJsonRef.current) return;

    const timer = window.setTimeout(async () => {
      const res = await serverApiRequest<{ version: number }>('/state', {
        method: 'PUT',
        body: { state: persistable },
      });
      if (res.ok && res.data) {
        serverVersionRef.current = Math.max(serverVersionRef.current, res.data.version);
        lastSavedJsonRef.current = serialized;
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [apiMode, currentUser, state]);

  const pushLogAndNotif = (
    prev: KhungBanState,
    log: Omit<AuditLogEntry, 'id' | 'timestamp' | 'actor' | 'role'>,
    notif?: Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  ): Pick<KhungBanState, 'auditLogs' | 'notifications'> => {
    const newLog: AuditLogEntry = {
      id: nextUid('LOG'),
      timestamp: nowFullStr(),
      actor: ROLES[prev.currentRole].userName,
      role: prev.currentRole,
      ...log,
    };
    const nextNotifs = notif
      ? [
          {
            id: nextUid('NOTIF'),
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

  const dayLoadSummaries = useMemo(
    () => getDayLoadSummaries(state.days, state.requests, state.settings.sampleMaxPercent),
    [state.days, state.requests, state.settings.sampleMaxPercent]
  );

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
      shortageAlerts: [],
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
        detail: `Tất cả ${targetGs.framesRequired} khung đạt chuẩn OK tại kho.`,
      });

      return { ...prev, demands, ...extra };
    });
  };

  const submitInspectionNeedPrep: KhungBanContextValue['submitInspectionNeedPrep'] = (params) => {
    const demand = state.demands.find((d) => d.id === params.demandId);
    const gs = demand?.groupSizes.find((g) => g.id === params.gsId);
    const requestId = `REQ-${Math.floor(300 + Math.random() * 699)}`;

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
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: demand.artworkLocked,
      };

      const isDamaged = Boolean(params.frameDamaged) || isDamagedFrameText(params.note);
      const autoDisposal: DisposalRequest | null = isDamaged
        ? {
            id: nextUid('HUY'),
            styleCode: demand.styleCode,
            customer: demand.customer,
            artworkCode: demand.artworkCode,
            groupSize: gs.groupSize,
            colorLayer: newReq.selectedLayers.join(', '),
            machineTech: getMachineTechnology(demand.machine),
            framesCount: params.framesCount,
            condition: 'NG',
            reason: `Sản xuất kiểm kho báo hỏng khung${params.note ? `: ${params.note}` : ''}`,
            requestedBy: ROLES[prev.currentRole].userName,
            requestedRole: prev.currentRole,
            requestedAt: nowStr(),
            status: 'DA_DUYET_CHO_HUY',
            lastRunDate: demand.productionDate || nowStr(),
            openPOs: [],
            reorderForecast3M: 'Khung hỏng do sản xuất báo - tự động xếp kho chờ hủy',
            approvedBy: 'Tự động (Báo hỏng từ SX)',
            approvedAt: nowStr(),
            approvalNote: 'Tự động xếp vào kho chờ gỡ bản hủy khung khi Sản xuất báo hỏng.',
          }
        : null;

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Gửi yêu cầu căng KHẨN từ kiểm kho' : 'Gửi yêu cầu căng khung',
          entity: `${requestId} / ${demand.styleCode} (${gs.groupSize})`,
          detail: `Cần căng ${params.framesCount} khung (${newReq.selectedLayers.join(', ')}). Ngày cần: ${params.neededDate}.${autoDisposal ? ` Tự động xếp khung hỏng vào kho chờ hủy (${autoDisposal.id}).` : ''}`,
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
              id: nextUid('NOTIF'),
              createdAt: nowStr(),
              read: false,
              title: `Khung hỏng chờ hủy: ${demand.styleCode} (${params.framesCount} khung)`,
              message: `${ROLES[prev.currentRole].userName} báo hỏng khung (${gs.groupSize}). Hệ thống đã tự động xếp vào kho chờ gỡ bản hủy khung (${autoDisposal.id}) bên Phòng bản.`,
              severity: 'WARNING',
              targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
              category: 'DISPOSAL',
            },
          ]
        : [];

      return {
        ...prev,
        demands,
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

  const confirmFinalReadyAfterPrep = (demandId: string, gsId: string) => {
    markGroupSizeReady(demandId, gsId, 'Đã kiểm tra thực tế khung vừa căng xong: đạt chuẩn OK, xác nhận Đủ khung.');
  };

  const scheduleRequest: KhungBanContextValue['scheduleRequest'] = (requestId, plannedDate, plannedShift) => {
    const req = state.requests.find((r) => r.id === requestId);
    if (!req) return { ok: false, error: 'Không tìm thấy yêu cầu.' };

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

  const applySuggestedSchedule: KhungBanContextValue['applySuggestedSchedule'] = (assignments, fallbackShift) => {
    if (!getPermissions(state.currentRole).canSchedulePrep || assignments.length === 0) return false;

    const assignById = new Map(assignments.map((assignment) => [assignment.requestId, assignment]));

    setState((prev) => {
      if (!getPermissions(prev.currentRole).canSchedulePrep) return prev;

      let appliedCount = 0;
      const daysTouched = new Set<string>();
      const requests = prev.requests.map((request): PrepRequest => {
        const assigned = assignById.get(request.id);
        if (!assigned || request.status !== 'CHO_XEP' || request.orderCancelled) return request;
        appliedCount += 1;
        daysTouched.add(assigned.date);
        return {
          ...request,
          status: 'DA_XEP',
          plannedDate: assigned.date,
          plannedShift: assigned.shift ?? fallbackShift,
        };
      });

      if (appliedCount === 0) return prev;

      const extra = pushLogAndNotif(prev, {
        action: 'Áp dụng lịch căng khung đề xuất',
        entity: `${appliedCount} phiếu`,
        detail: `Tự động xếp ${appliedCount} phiếu vào ${daysTouched.size} ngày.`,
      }, {
        title: `Đã xếp lịch căng cho ${appliedCount} phiếu`,
        message: 'Xem ngày và ca đã xếp trong Bảng kế hoạch căng khung.',
        severity: 'INFO',
        targetRoles: ['SX_LEAD', 'SAMPLE_TEAM'],
        category: 'PROGRESS',
      });

      return { ...prev, requests, ...extra };
    });
    return true;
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
          action: 'Báo Đã xong căng khung',
          entity: `${req.id} / ${req.styleCode} (${req.groupSize})`,
          detail: `Hoàn tất ${req.framesCount} khung. Chờ Tổ trưởng SX kiểm thực tế & xác nhận đủ khung.`,
        },
        {
          title: `Đã căng xong: ${req.styleCode} (${req.groupSize})`,
          message: `Tổ căng khung đã báo hoàn tất ${req.framesCount} khung. Vui lòng kiểm tra thực tế tại kho trước khi xác nhận Đủ khung.`,
          severity: 'SUCCESS',
          targetRoles: ['SX_LEAD', 'PLANNER', 'SAMPLE_TEAM'],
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
        status: 'DA_XEP',
        plannedDate: params.urgent ? prev.days[0]?.date ?? params.neededDate : params.neededDate || prev.days[0]?.date,
        plannedShift: 'CA_1',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: true,
      };

      const isDamaged = isDamagedFrameText(params.adHocReason) || isDamagedFrameText(params.note);
      const autoDisposal: DisposalRequest | null = isDamaged
        ? {
            id: nextUid('HUY'),
            styleCode: params.styleCode,
            customer: params.customer || 'Nội bộ',
            artworkCode: params.artworkCode,
            groupSize: params.groupSize,
            colorLayer: newReq.selectedLayers.join(', '),
            machineTech: getMachineTechnology(params.machine),
            framesCount: params.framesCount,
            condition: 'NG',
            reason: `Sản xuất báo hỏng khung: ${params.adHocReason}${params.note ? ` (${params.note})` : ''}`,
            requestedBy: ROLES[prev.currentRole].userName,
            requestedRole: prev.currentRole,
            requestedAt: nowStr(),
            status: 'DA_DUYET_CHO_HUY',
            lastRunDate: params.neededDate || nowStr(),
            openPOs: [],
            reorderForecast3M: 'Khung hỏng do sản xuất báo - tự động xếp kho chờ hủy',
            approvedBy: 'Tự động (Báo hỏng từ SX)',
            approvedAt: nowStr(),
            approvalNote: 'Tự động xếp vào kho chờ gỡ bản hủy khung khi Sản xuất báo hỏng.',
          }
        : null;

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Tạo yêu cầu đột xuất KHẨN (Máy đang chờ)' : 'Tạo yêu cầu đột xuất',
          entity: `${id} / ${params.styleCode}`,
          detail: `${params.framesCount} khung (${params.groupSize}) - Lý do: ${params.adHocReason}. Cần lúc ${params.neededTime} ngày ${params.neededDate}.${autoDisposal ? ` Tự động xếp khung hỏng vào kho chờ hủy (${autoDisposal.id}).` : ''}`,
        },
        {
          title: params.urgent
            ? `KHẨN - Máy ${params.machine} đang chờ: ${params.styleCode}`
            : `Yêu cầu đột xuất mới: ${params.styleCode}`,
          message: `Lý do: ${params.adHocReason}. Cần ${params.framesCount} khung (${params.groupSize}) trước ${params.neededTime} ngày ${params.neededDate}.`,
          severity: params.urgent ? 'CRITICAL' : 'WARNING',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: 'AD_HOC',
        }
      );

      const damagedNotif: AppNotification[] = autoDisposal
        ? [
            {
              id: nextUid('NOTIF'),
              createdAt: nowStr(),
              read: false,
              title: `Khung hỏng chờ hủy: ${params.styleCode} (${params.framesCount} khung)`,
              message: `${ROLES[prev.currentRole].userName} báo hỏng khung (${params.adHocReason}). Hệ thống đã tự động xếp vào kho chờ gỡ bản hủy khung (${autoDisposal.id}) bên Phòng bản.`,
              severity: 'WARNING',
              targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
              category: 'DISPOSAL',
            },
          ]
        : [];

      return {
        ...prev,
        requests: [newReq, ...prev.requests],
        disposals: autoDisposal ? [autoDisposal, ...prev.disposals] : prev.disposals,
        auditLogs: extra.auditLogs,
        notifications: [...damagedNotif, ...extra.notifications],
      };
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
        lastRunDate: 'Chưa có dữ liệu KHSX',
        openPOs: [],
        reorderForecast3M: 'Chưa có dữ liệu dự báo reorder từ KHSX',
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
            : `Cần Tổ trưởng căng khung duyệt hủy NG: ${params.styleCode}`,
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
              message: `Tổ trưởng căng khung đã duyệt hủy khung NG. Tổ sản xuất hoặc Phòng căng khung gỡ bản và thu hồi khung nhôm.`,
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
            ? 'Không có reorder trong 3 tháng. Chuyển gỡ bản thu hồi khung nhôm.'
            : `Giữ khung (${decision === 'CO_REORDER_GIU' ? 'Có reorder' : 'Chưa chắc reorder'})${keepUntilDate ? ` đến ${keepUntilDate}` : ''}.`,
        },
        {
          title: isApprove
            ? `Kế hoạch đồng ý hủy khung OK: ${target.styleCode}`
            : `KHÔNG HỦY khung OK: ${target.styleCode} (Có reorder)`,
          message: isApprove
            ? `Phòng căng khung hoặc Tổ sản xuất gỡ bản và ghi nhận thu hồi khung nhôm.`
            : `Kế hoạch yêu cầu giữ khung (${target.id}) cho đơn reorder.`,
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
              executionNote: note || 'Đã gỡ bản sạch, trả khung nhôm về giá khung trống.',
            }
      );

      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Xác nhận Đã hủy (Gỡ bản thu hồi khung)',
          entity: `${target.id} / ${target.styleCode}`,
          detail: `${ROLES[prev.currentRole].userName} xác nhận đã gỡ bản và giữ lại khung nhôm tái sử dụng.`,
        },
        {
          title: `Đã gỡ bản thu hồi khung: ${target.styleCode} (${target.id})`,
          message: `${ROLES[prev.currentRole].userName} xác nhận đã gỡ bản và đưa khung nhôm về giá khung trống.`,
          severity: 'SUCCESS',
          targetRoles: ['PLANNER', 'SX_LEAD', 'MANAGER'],
          category: 'DISPOSAL',
        }
      );

      return { ...prev, disposals, ...extra };
    });
  };

  const importSampleRows: KhungBanContextValue['importSampleRows'] = (rows, format, viaApi) => {
    if (!getPermissions(state.currentRole).canUploadSample) return { count: 0, frames: 0 };
    const additions = getNewSampleRows(state.requests, rows, format);
    if (additions.length === 0) return { count: 0, frames: 0 };

    setState((prev) => {
      if (!getPermissions(prev.currentRole).canUploadSample) return prev;
      const newRows = getNewSampleRows(prev.requests, rows, format);
      if (newRows.length === 0) return prev;
      const importId = Date.now().toString(36);
      const newReqs: PrepRequest[] = newRows.map((row, i) => ({
        id: `MAU-${importId}-${i + 1}`,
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
        status: 'DA_XEP',
        plannedDate: row.ngayCanMau || prev.days[0]?.date,
        plannedShift: 'CA_1',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt: nowStr(),
        artworkLocked: true,
      }));

      const totalFrames = newRows.reduce((s, r) => s + r.soMau, 0);
      const source = viaApi ? 'API Phát Triển Mẫu' : 'file Phát Triển Mẫu';
      const extra = pushLogAndNotif(
        prev,
        {
          action: 'Nhập Kế hoạch Mẫu',
          entity: `${newRows.length} nhóm mẫu (${totalFrames} khung)`,
          detail: `Nạp ${newRows.length} nhóm mẫu từ ${source} vào danh sách chờ xếp.`,
        },
        {
          title: `Kế hoạch mẫu mới: +${newRows.length} nhóm (${totalFrames} khung)`,
          message: `${ROLES[prev.currentRole].userName} vừa nhập dữ liệu từ ${source}.`,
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
    return { count: additions.length, frames: additions.reduce((sum, row) => sum + row.soMau, 0) };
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
          message: `${ROLES[prev.currentRole].userName} vừa đồng bộ bộ khung thực tế từ ${sourceLabel}. Tổ sản xuất có thể kiểm kho & gửi yêu cầu căng ngay.`,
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

  const saveImportSourceUrl: KhungBanContextValue['saveImportSourceUrl'] = (source, url) => {
    setState((prev) => {
      if (!getPermissions(prev.currentRole).allowedTabs.includes('api')) return prev;
      return { ...prev, importSourceUrls: { ...prev.importSourceUrls, [source]: url } };
    });
  };

  const saveImportApiKey: KhungBanContextValue['saveImportApiKey'] = (source, config) => {
    setState((prev) => {
      if (!getPermissions(prev.currentRole).allowedTabs.includes('api')) return prev;
      const nextMap: ApiKeyMap = { ...(prev.importApiKeys ?? loadStoredApiKeys()) };
      if (!config || !config.key.trim()) {
        delete nextMap[source];
      } else {
        nextMap[source] = {
          key: config.key.trim(),
          headerMode: config.headerMode || 'X-API-Key',
          updatedAt: nowFullStr(),
        };
      }
      persistStoredApiKeys(nextMap);
      const extra = pushLogAndNotif(prev, {
        action: config?.key.trim() ? 'Cập nhật Khóa API (API Key)' : 'Xóa Khóa API',
        entity: source,
        detail: config?.key.trim()
          ? `Đã gắn khóa API (${config.headerMode}) cho nguồn ${source}.`
          : `Đã gỡ khóa API khỏi nguồn ${source}.`,
      });
      return { ...prev, importApiKeys: nextMap, ...extra };
    });
  };

  const saveSharePointWebhookUrl: KhungBanContextValue['saveSharePointWebhookUrl'] = (url) => {
    const clean = url.trim();
    persistSharePointWebhookUrl(clean);
    setState((prev) => {
      if (!getPermissions(prev.currentRole).allowedTabs.includes('api')) return prev;
      const extra = pushLogAndNotif(prev, {
        action: clean ? 'Cập nhật Webhook ghi dòng Excel SharePoint' : 'Xóa Webhook SharePoint',
        entity: 'phat-trien-mau',
        detail: clean ? 'Đã gắn Webhook tự động ghi dòng đề nghị mẫu sang file Excel SharePoint.' : 'Đã gỡ Webhook SharePoint.',
      });
      return { ...prev, sharepointSampleWebhookUrl: clean, ...extra };
    });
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
        if (!target.productionDate) return prev;
        // EC-KB-01: Dời ngày lên máy +2 ngày
        const shiftDateStr = (d: string) => {
          const dt = new Date(`${d}T00:00:00`);
          dt.setDate(dt.getDate() + 2);
          return dt.toISOString().slice(0, 10);
        };
        const nextProd = shiftDateStr(target.productionDate);
        const nextNeed = target.neededDate ? shiftDateStr(target.neededDate) : '';
        demands = prev.demands.map((d) =>
          d.id !== demandId ? d : { ...d, productionDate: nextProd, neededDate: nextNeed }
        );
        requests = prev.requests.map((r) =>
          r.demandOrderId !== demandId ? r : { ...r, productionDate: nextProd, neededDate: nextNeed }
        );
        logAction = 'KHSX dời lịch lên máy';
        logDetail = `${target.styleCode} dời từ ${target.productionDate} sang ${nextProd}. Khung đã căng được giữ nguyên, không tính lại tải đã xong.`;
        notifTitle = `KHSX đổi ngày: ${target.styleCode}`;
        notifMsg = `Ngày lên máy dời sang ${nextProd} (ngày cần ${nextNeed}). Tổ căng khung kiểm tra lại lịch xếp.`;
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
        logAction = 'Đổi phiên bản Rập/Artwork';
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
        logAction = nextParallel ? 'Bật chạy song song 2 máy' : 'Tắt chạy song song 2 máy';
        logDetail = `${target.styleCode} ${nextParallel ? 'nhân đôi số bộ khung cần trong khoảng thời gian chạy song song' : 'khôi phục 1 bộ khung'}.`;
        notifTitle = `KHSX cập nhật chạy song song: ${target.styleCode}`;
        notifMsg = logDetail;
      } else if (action === 'LOCK_ARTWORK') {
        demands = prev.demands.map((d) =>
          d.id !== demandId ? d : { ...d, artworkLocked: true, artworkLockDate: getVietnamDate() }
        );
        requests = prev.requests.map((r) =>
          r.demandOrderId !== demandId ? r : { ...r, artworkLocked: true }
        );
        logAction = 'Chốt Rập/Artwork';
        logDetail = `${target.styleCode} đã chốt rập/artwork, cho phép xếp lịch căng khung.`;
        notifTitle = `Đã chốt rập/artwork: ${target.styleCode}`;
        notifMsg = `Đã có thể xếp lịch căng khung cho ${target.styleCode}.`;
      } else if (action === 'CANCEL_ORDER') {
        // EC-KB-09: Hủy đơn hàng -> gỡ nhu cầu chưa canh, giữ khung đã canh chờ quyết định hủy
        demands = prev.demands.map((d) => (d.id !== demandId ? d : { ...d, orderCancelled: true }));
        requests = prev.requests
          .filter((r) => !(r.demandOrderId === demandId && r.status !== 'DA_XONG'))
          .map((r) => (r.demandOrderId === demandId ? { ...r, orderCancelled: true } : r));
        logAction = 'Hủy đơn hàng KHSX';
        logDetail = `Đã gỡ các nhu cầu chưa căng của ${target.styleCode}; khung đã căng xong được giữ lại chờ quyết định hủy.`;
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

  const reportFrameShortageToPlanner: KhungBanContextValue['reportFrameShortageToPlanner'] = (params) => {
    const qty = Math.max(1, Math.round(params.quantityNeeded || 1));
    const tech = params.machineTech.trim() || 'Chưa chọn công nghệ';
    const size = params.frameSize.trim() || 'Chuẩn';
    const cleanNote = params.note?.trim();
    const id = nextUid('SHRT');

    setState((prev) => {
      const alert: FrameShortageAlert = {
        id,
        machineTech: tech,
        frameSize: size,
        quantityNeeded: qty,
        approvedFrames: 0,
        note: cleanNote,
        reportedBy: ROLES[prev.currentRole].userName,
        reportedAt: nowStr(),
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
        if (!existingIds.has(d.id)) return d;
        const matched = proposals.find((p) => p.disposalId === d.id);
        addedFrames += matched?.framesCount ?? d.framesCount ?? 1;
        return {
          ...d,
          status: 'DA_DUYET_CHO_HUY' as const,
          okDecision: 'KHONG_REORDER_HUY' as const,
          machineTech: d.machineTech || matched?.machineTech || targetAlert.machineTech,
          frameSize: d.frameSize || matched?.frameSize || targetAlert.frameSize,
          approvedBy: ROLES[prev.currentRole].userName,
          approvedAt: nowStr(),
          approvalNote: `Kế hoạch đề xuất hủy theo báo thiếu ${targetAlert.id} (${targetAlert.machineTech} · ${targetAlert.frameSize}).`,
        };
      });

      const newDisposals: DisposalRequest[] = [];
      for (const p of proposals) {
        if (p.disposalId) continue;
        addedFrames += p.framesCount;
        newDisposals.push({
          id: nextUid('HUY'),
          styleCode: p.styleCode,
          customer: p.customer,
          artworkCode: p.artworkCode,
          groupSize: p.groupSize,
          colorLayer: p.colorLayer,
          machineTech: p.machineTech,
          frameSize: p.frameSize,
          framesCount: p.framesCount,
          condition: 'OK',
          reason: `Kế hoạch lọc kho khung (${p.machineTech} · ${p.frameSize}) đề xuất hủy bổ sung cho ${targetAlert.id}`,
          requestedBy: ROLES[prev.currentRole].userName,
          requestedRole: prev.currentRole,
          requestedAt: nowStr(),
          status: 'DA_DUYET_CHO_HUY',
          lastRunDate: p.lastRunDate || 'Quá 3 tháng',
          openPOs: [],
          reorderForecast3M: 'Kế hoạch xác nhận thu hồi khung nhôm',
          autoSuggested: true,
          approvedBy: ROLES[prev.currentRole].userName,
          approvedAt: nowStr(),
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
              resolvedAt: isResolved ? nowStr() : a.resolvedAt,
              resolvedBy: isResolved ? ROLES[prev.currentRole].userName : a.resolvedBy,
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

  const resolveShortageAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      shortageAlerts: (prev.shortageAlerts ?? []).map((a) =>
        a.id !== alertId
          ? a
          : { ...a, status: 'RESOLVED' as const, resolvedAt: nowStr(), resolvedBy: ROLES[prev.currentRole].userName }
      ),
    }));
  };

  const createSampleRequest: KhungBanContextValue['createSampleRequest'] = (params) => {
    const id = nextUid('MAU');
    const count = Math.max(1, Math.round(params.framesCount || 1));
    const createdAt = nowStr();
    const createdBy = ROLES[state.currentRole].userName;
    const webhookUrl = state.sharepointSampleWebhookUrl ?? loadSharePointWebhookUrl();

    setState((prev) => {
      const plannedDate = params.urgent
        ? prev.days[0]?.date ?? params.neededDate
        : params.neededDate || prev.days[0]?.date;

      const newReq: PrepRequest = {
        id,
        styleCode: params.styleCode,
        poNumber: 'ĐỀ NGHỊ MẪU',
        customer: params.customer || 'Khách mẫu',
        artworkCode: params.note || params.styleCode,
        machine: params.machine || 'Oval',
        type: 'MAU',
        groupSize: `Mẫu (${count} khung)`,
        selectedLayers: Array.from({ length: count }, (_, idx) => `Khung mẫu #${String(idx + 1).padStart(2, '0')}`),
        framesCount: count,
        productionDate: params.neededDate,
        neededDate: params.neededDate,
        urgent: params.urgent,
        note: params.note,
        status: 'DA_XEP',
        plannedDate,
        plannedShift: 'CA_1',
        createdBy: ROLES[prev.currentRole].userName,
        createdAt,
        artworkLocked: true,
      };

      const extra = pushLogAndNotif(
        prev,
        {
          action: params.urgent ? 'Đề nghị chụp mẫu KHẨN' : 'Đề nghị chụp mẫu mới',
          entity: `${id} / ${params.styleCode}`,
          detail: `${count} khung mẫu (${params.machine}) - cần ngày ${formatVnDateFull(params.neededDate)}.`,
        },
        {
          title: params.urgent
            ? `MẪU KHẨN: ${params.styleCode} (${count} khung)`
            : `Đề nghị chụp mẫu: ${params.styleCode} (${count} khung)`,
          message: `${ROLES[prev.currentRole].userName} gửi đề nghị chụp ${count} khung mẫu (${params.machine}), cần ngày ${formatVnDateFull(params.neededDate)}.`,
          severity: params.urgent ? 'CRITICAL' : 'INFO',
          targetRoles: ['CANH_KHUNG_LEAD', 'PLANNER'],
          category: params.urgent ? 'AD_HOC' : 'PROGRESS',
        }
      );

      return {
        ...prev,
        requests: [newReq, ...prev.requests],
        ...extra,
      };
    });

    // Fire-and-forget automatic row append to SharePoint Excel (Power Automate Webhook or MS Graph API)
    void appendSampleRowToSharePoint(
      {
        requestId: id,
        styleCode: params.styleCode,
        customer: params.customer || 'Khách mẫu',
        machine: params.machine || 'Oval',
        framesCount: count,
        neededDate: formatVnDateFull(params.neededDate),
        urgent: params.urgent,
        note: params.note,
        createdBy,
        createdAt,
      },
      webhookUrl
    ).then((spRes) => {
      setState((prev) => {
        const extra = pushLogAndNotif(prev, {
          action: spRes.ok ? 'Tự động ghi dòng Excel SharePoint' : 'Đồng bộ Excel SharePoint (chờ cấu hình)',
          entity: `${id} / ${params.styleCode}`,
          detail: spRes.message,
        });
        return { ...prev, ...extra };
      });
    });
  };

  const value: KhungBanContextValue = {
    ...state,
    shortageAlerts: state.shortageAlerts ?? [],
    importApiKeys: state.importApiKeys ?? loadStoredApiKeys(),
    sharepointSampleWebhookUrl: state.sharepointSampleWebhookUrl ?? loadSharePointWebhookUrl(),
    setCurrentRole,
    resetDemoData,
    dayLoadSummaries,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    confirmFinalReadyAfterPrep,
    scheduleRequest,
    applySuggestedSchedule,
    unscheduleRequest,
    savePartialProgress,
    markRequestDone,
    toggleDayOvertime,
    updateSettings,
    createAdHocRequest,
    createSampleRequest,
    reportFrameShortageToPlanner,
    approveShortageProposal,
    resolveShortageAlert,
    createDisposalRequest,
    approveNgDisposal,
    decideOkDisposal,
    executeDisposalByWarehouse,
    importSampleRows,
    importDemandOrdersFromApi,
    saveImportSourceUrl,
    saveImportApiKey,
    saveSharePointWebhookUrl,
    realtimeSync,
    triggerRealtimeSync,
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
