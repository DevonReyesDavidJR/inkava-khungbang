import { DemandOrder, GroupSizeDemand, PrepRequest } from '../types/khungban';
import { getDataSourceInfo } from './dataAdapter';
import { getAuthToken, isServerApiMode } from './serverSync';

export interface KehoachKhungMachineMap {
  k3: string | null;
  ban: string | null;
  btd: string | null;
  mtd: string | null;
  oval: string | null;
  digital: string | null;
}

export interface KehoachKhungRow {
  rowId: number;
  khung: KehoachKhungMachineMap;
  note: string | null;
}

interface KehoachAdditionalFrame extends KehoachKhungRow {
  groupSizeId?: number | null;
}

export interface KehoachSizeGroup {
  groupSizeId: number;
  groupSize: string;
  sizes: string[];
  khung: KehoachKhungRow[];
}

export interface KehoachKhungItem {
  customer: string;
  ref: string;
  color: string;
  season: string;
  sku: string;
  printId: number;
  print: string;
  than: string;
  sizeGroups: KehoachSizeGroup[];
  khungChung: KehoachAdditionalFrame[];
  khungNhomKhac: KehoachAdditionalFrame[];
}

export interface KehoachKhungResponse {
  asOf: string;
  syncRun: number;
  ref: string;
  season: string;
  seasonsForRef: string[];
  count: number;
  machines: Record<keyof KehoachKhungMachineMap, string>;
  items: KehoachKhungItem[];
}

export interface KehoachDemandImport {
  order: DemandOrder;
  legacyId: string;
  season: string;
}

const KEHOACH_KHUNG_URL = 'https://kehoach.inkava.com.vn/api/public/khung';
const KEHOACH_PROXY_PATH = '/api/kehoach/public/khung';
export const KEHOACH_CAN_CHUP_URL = 'https://kehoach.inkava.com.vn/api/public/khung-can-chup';
const KEHOACH_CAN_CHUP_PROXY_PATH = '/api/kehoach/public/khung-can-chup';

export interface KhungCanChupJob {
  source: 'chot' | 'book' | string;
  day: string;
  side: string;
  machine: string | null;
  line: string | null;
  start: string | null;
  end: string | null;
  customer: string;
  ref: string;
  model: string;
  season: string | null;
  po: string | null;
  pcs: number | null;
  due: string | null;
  orderKey: string | null;
  tre?: boolean;
  printId: number | null;
  print: string | null;
  than: string | null;
  chupKhung?: {
    state: string;
    label: string;
    deadline: string | null;
    overdue?: boolean;
  };
}

export interface KhungCanChupItem {
  machineType: string;
  machineLabel: string;
  khung: string;
  note: string | null;
  firstNeeded: string;
  firstNeededSource: 'chot' | 'book' | string;
  firstMachine: string | null;
  chupKhung: {
    state: 'dat' | 'chua' | 'khong_ap_dung' | 'khong_ro' | string;
    label: string;
    deadline: string | null;
  };
  prints: Array<{
    printId: number;
    print: string;
    ref: string;
    season: string | null;
  }>;
  jobCount: number;
  jobs: KhungCanChupJob[];
}

export interface KhungCanChupResponse {
  from: string;
  to: string;
  today: string;
  asOf: {
    syncRun: number;
    syncAt: string;
    datasetVersion: number;
    datasetAsOf: string;
  };
  count: number;
  items: KhungCanChupItem[];
  chuaCoMaKhung?: unknown[];
  chuaKhopHinhIn?: unknown[];
  boQuaChuaVeHang?: number;
}

export async function fetchKhungCanChup(
  from?: string,
  to?: string,
  signal?: AbortSignal
): Promise<KhungCanChupResponse> {
  const params = new URLSearchParams();
  if (from?.trim()) params.set('from', from.trim());
  if (to?.trim()) params.set('to', to.trim());
  const qs = params.toString();

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const useBackendProxy = isServerApiMode();
    const { apiBaseUrl } = getDataSourceInfo();
    const endpoint = useBackendProxy
      ? `${apiBaseUrl}/kehoach/public/khung-can-chup${qs ? `?${qs}` : ''}`
      : `${KEHOACH_CAN_CHUP_PROXY_PATH}${qs ? `?${qs}` : ''}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (useBackendProxy) {
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(endpoint, {
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `API từ chối truy cập (HTTP ${res.status}). Admin vui lòng kiểm tra Khóa API Kế Hoạch trên server (mục Kết nối API).`
      );
    }
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt/phút của server Kế hoạch. Sẽ tự đồng bộ lại ở chu kỳ sau.');
    }
    if (res.status >= 500) {
      let detail = '';
      try {
        const body = (await res.json()) as { message?: string };
        if (body?.message) detail = ` (${body.message})`;
      } catch {
        // ignore non-json body
      }
      throw new Error(
        `Server kehoach.inkava.com.vn đang lỗi nội bộ HTTP ${res.status}${detail}. Khóa API đã gửi đúng; dữ liệu cũ vẫn được giữ nguyên và hệ thống sẽ tự thử lại sau 60 giây.`
      );
    }
    if (!res.ok) {
      throw new Error(`API khung-can-chup trả về HTTP ${res.status}.`);
    }
    return (await res.json()) as KhungCanChupResponse;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

function minusOneDayIso(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function mapKhungCanChupToDemandOrders(resp: KhungCanChupResponse): DemandOrder[] {
  const grouped = new Map<
    string,
    {
      ref: string;
      season: string;
      customer: string;
      machineType: string;
      machineLabel: string;
      firstMachine: string | null;
      productionDate: string;
      productionTime: string;
      isChot: boolean;
      poSet: Set<string>;
      printSet: Set<string>;
      totalPcs: number;
      groupSizes: GroupSizeDemand[];
    }
  >();

  // Sort items so 'chua' (chưa chụp) and earliest firstNeeded appear first
  const sortedItems = [...(resp.items || [])].sort((a, b) => {
    const aChua = a.chupKhung?.state === 'chua' ? 0 : 1;
    const bChua = b.chupKhung?.state === 'chua' ? 0 : 1;
    return aChua - bChua || (a.firstNeeded || '').localeCompare(b.firstNeeded || '');
  });

  for (const item of sortedItems) {
    const primaryPrint = item.prints?.[0];
    const primaryJob = item.jobs?.[0];
    const ref = primaryPrint?.ref || primaryJob?.ref || item.khung;
    const season = primaryPrint?.season || primaryJob?.season || '';
    const customer = primaryJob?.customer || 'Khách KHSX';
    const machineType = item.machineType || 'other';
    const machineLabel = item.machineLabel || machineType.toUpperCase();
    const key = [ref, season, machineType].map((v) => encodeURIComponent(v)).join(':');

    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        ref,
        season,
        customer,
        machineType,
        machineLabel,
        firstMachine: item.firstMachine || primaryJob?.machine || null,
        productionDate: item.firstNeeded || resp.today,
        productionTime: primaryJob?.start || '',
        isChot: item.firstNeededSource === 'chot',
        poSet: new Set<string>(),
        printSet: new Set<string>(),
        totalPcs: 0,
        groupSizes: [],
      };
      grouped.set(key, entry);
    }

    if (item.firstNeeded && item.firstNeeded < entry.productionDate) {
      entry.productionDate = item.firstNeeded;
    }
    if (item.firstNeededSource === 'chot') entry.isChot = true;
    if (!entry.firstMachine && (item.firstMachine || primaryJob?.machine)) {
      entry.firstMachine = item.firstMachine || primaryJob?.machine || null;
    }

    for (const p of item.prints || []) {
      if (p.print) entry.printSet.add(p.print);
    }
    let itemPcs = 0;
    for (const j of item.jobs || []) {
      if (j.po) entry.poSet.add(j.po);
      if (typeof j.pcs === 'number' && j.pcs > 0) itemPcs += j.pcs;
    }
    entry.totalPcs += itemPcs;

    const printNames = Array.from(new Set((item.prints || []).map((p) => p.print).filter(Boolean)));
    const stateLabel = item.chupKhung?.label || item.chupKhung?.state || '';
    const sourceTag = item.firstNeededSource === 'chot' ? 'Bản Chốt' : 'Book';
    const layerLabel = `${item.khung} · ${printNames.join(' / ') || 'Hình in'} (${stateLabel} · ${sourceTag})${item.note ? ` - ${item.note}` : ''}`;

    entry.groupSizes.push({
      id: `KCC-KHUNG:${encodeURIComponent(machineType)}:${encodeURIComponent(item.khung)}`,
      groupSize: item.khung,
      framesRequired: 1,
      colorLayers: [layerLabel],
      inspectionStatus: 'CHUA_KIEM',
      framesToPrep: 0,
      inspectionNote: `${stateLabel} · ${sourceTag} (${item.firstNeeded}) · API v${resp.asOf?.datasetVersion ?? ''}`,
    });
  }

  return Array.from(grouped.entries()).map(([key, g]) => {
    const poList = Array.from(g.poSet).slice(0, 3);
    const printList = Array.from(g.printSet).slice(0, 3);
    const machineText = g.firstMachine ? `${g.machineLabel} (${g.firstMachine})` : g.machineLabel;
    return {
      id: `KCC-V1:${key}`,
      styleCode: g.ref,
      poNumber: poList.length > 0 ? `PO ${poList.join(', ')}` : g.season || 'KHSX',
      customer: g.season ? `${g.customer} · ${g.season}` : g.customer,
      artworkCode: printList.join(' / ') || g.ref,
      artworkVersion: `API v${resp.asOf?.datasetVersion ?? 0} · #${resp.asOf?.syncRun ?? 0}`,
      artworkLocked: g.isChot,
      artworkLockDate: g.isChot ? g.productionDate : '',
      machine: machineText,
      parallelMachines: false,
      productionDate: g.productionDate,
      productionTime: g.productionTime,
      neededDate: minusOneDayIso(g.productionDate),
      quantity: g.totalPcs > 0 ? g.totalPcs : undefined,
      type: 'SAN_XUAT',
      groupSizes: g.groupSizes,
    };
  });
}

/**
 * Converts unshot frames (chupKhung.state === 'chua') from /api/public/khung-can-chup
 * directly into actionable PrepRequest items for the schedule & daily shoot suggestions.
 */
export function mapKhungCanChupToPrepRequests(resp: KhungCanChupResponse): {
  pendingRequests: PrepRequest[];
  completedIds: Set<string>;
} {
  const pendingRequests: PrepRequest[] = [];
  const completedIds = new Set<string>();
  const todayIso = resp.today;

  for (const item of resp.items || []) {
    const machineType = item.machineType || 'other';
    const reqId = `KCC-REQ:${encodeURIComponent(machineType)}:${encodeURIComponent(item.khung)}`;

    if (item.chupKhung?.state === 'dat') {
      completedIds.add(reqId);
      continue;
    }
    if (item.chupKhung?.state !== 'chua') {
      continue;
    }

    const primaryPrint = item.prints?.[0];
    const primaryJob = item.jobs?.[0];
    const ref = primaryPrint?.ref || primaryJob?.ref || item.khung;
    const season = primaryPrint?.season || primaryJob?.season || '';
    const customer = primaryJob?.customer || 'Khách KHSX';
    const machineLabel = item.machineLabel || machineType.toUpperCase();
    const machineText = item.firstMachine || primaryJob?.machine
      ? `${machineLabel} (${item.firstMachine || primaryJob?.machine})`
      : machineLabel;

    const poList = Array.from(new Set((item.jobs || []).map((j) => j.po).filter(Boolean))).slice(0, 2);
    const printNames = Array.from(new Set((item.prints || []).map((p) => p.print).filter(Boolean))).slice(0, 3);
    const isChot = item.firstNeededSource === 'chot';
    const sourceTag = isChot ? 'Bản Chốt' : 'Book';
    const deadlineOverdue = Boolean(item.chupKhung?.deadline && item.chupKhung.deadline < todayIso);
    const hasLateJob = (item.jobs || []).some((j) => Boolean(j.tre));
    const isDueTodayOrPast = Boolean(item.firstNeeded && item.firstNeeded <= todayIso);
    const urgent = isDueTodayOrPast && (isChot || deadlineOverdue || hasLateJob);

    const demandKey = [ref, season, machineType].map((v) => encodeURIComponent(v)).join(':');
    const gsId = `KCC-KHUNG:${encodeURIComponent(machineType)}:${encodeURIComponent(item.khung)}`;

    pendingRequests.push({
      id: reqId,
      demandOrderId: `KCC-V1:${demandKey}`,
      groupSizeId: gsId,
      styleCode: ref,
      poNumber: poList.length > 0 ? `PO ${poList.join(', ')}` : season || 'KHSX',
      customer: season ? `${customer} · ${season}` : customer,
      artworkCode: printNames.join(' / ') || item.khung,
      machine: machineText,
      type: 'SAN_XUAT',
      groupSize: item.khung,
      selectedLayers: [
        `${item.khung} · ${printNames.join(' / ') || 'Hình in'} (${sourceTag}${item.chupKhung?.deadline ? ` · hạn ${item.chupKhung.deadline}` : ''})`,
      ],
      framesCount: 1,
      productionDate: item.firstNeeded || todayIso,
      neededDate: item.firstNeeded || todayIso,
      urgent,
      note: `${sourceTag} · ${item.jobCount} lệnh in${item.note ? ` · ${item.note}` : ''}`,
      status: 'CHO_XEP',
      createdBy: 'API Kế hoạch (Tự động)',
      createdAt: resp.asOf?.datasetAsOf || todayIso,
      artworkLocked: true,
    });
  }

  pendingRequests.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    const aChot = a.note?.startsWith('Bản Chốt') ? 0 : 1;
    const bChot = b.note?.startsWith('Bản Chốt') ? 0 : 1;
    return (
      a.neededDate.localeCompare(b.neededDate) ||
      aChot - bChot ||
      a.groupSize.localeCompare(b.groupSize)
    );
  });

  return { pendingRequests, completedIds };
}

export function getKehoachApiLink(ref: string, season: string): string {
  const url = new URL(KEHOACH_KHUNG_URL);
  url.search = new URLSearchParams({ ref, season }).toString();
  return url.href;
}

export function parseKehoachLookup(value: string): { ref: string; season?: string } {
  const input = value.trim();
  if (!input.includes('://') && !input.startsWith('/')) return { ref: input };

  const proxyUrl = input === KEHOACH_PROXY_PATH || input.startsWith(`${KEHOACH_PROXY_PATH}?`);
  const url = proxyUrl ? new URL(input, KEHOACH_KHUNG_URL) : new URL(input);
  if (!proxyUrl && `${url.origin}${url.pathname}` !== KEHOACH_KHUNG_URL) {
    throw new Error('Dùng URL tra cứu bộ khung tại kehoach.inkava.com.vn.');
  }
  return {
    ref: url.searchParams.get('ref')?.trim() ?? '',
    season: url.searchParams.get('season')?.trim() || undefined,
  };
}

export async function fetchKhungByRef(
  ref: string,
  season?: string,
  signal?: AbortSignal
): Promise<KehoachKhungResponse> {
  const cleanRef = ref.trim();
  const cleanSeason = (season ?? '').trim();
  if (!cleanRef) {
    throw new Error('Vui lòng nhập mã hàng (REF).');
  }

  const params = new URLSearchParams({ ref: cleanRef });
  if (cleanSeason) params.set('season', cleanSeason);

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const useBackendProxy = isServerApiMode();
    const { apiBaseUrl } = getDataSourceInfo();
    const endpoint = useBackendProxy
      ? `${apiBaseUrl}/kehoach/public/khung?${params.toString()}`
      : `${KEHOACH_PROXY_PATH}?${params.toString()}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (useBackendProxy) {
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(endpoint, {
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `API từ chối truy cập (HTTP ${res.status}). Admin vui lòng kiểm tra Khóa API Kế Hoạch trên server (mục Kết nối API).`
      );
    }
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt tra cứu/phút của server API. Vui lòng thử lại sau ít giây.');
    }
    if (res.status >= 500) {
      let detail = '';
      try {
        const body = (await res.json()) as { message?: string };
        if (body?.message) detail = ` (${body.message})`;
      } catch {
        // ignore non-json body
      }
      throw new Error(
        `Server kehoach.inkava.com.vn đang lỗi nội bộ HTTP ${res.status}${detail}. Vui lòng báo quản trị bên Kế hoạch kiểm tra log server.`
      );
    }
    if (!res.ok) {
      throw new Error(`API trả về mã lỗi HTTP ${res.status}.`);
    }
    return await res.json() as KehoachKhungResponse;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function extractMachineFrameEntries(
  row: KehoachKhungRow,
  machines: Record<keyof KehoachKhungMachineMap, string>
): string[] {
  const entries: string[] = [];
  (Object.keys(machines) as (keyof KehoachKhungMachineMap)[]).forEach((key) => {
    const val = row.khung[key];
    if (val && String(val).trim() !== '') {
      entries.push(`${machines[key]}: ${String(val).trim()}`);
    }
  });
  return entries;
}

export function mapKehoachResponseToDemandOrders(resp: KehoachKhungResponse): KehoachDemandImport[] {
  return resp.items.map((item) => {
    const machineNames = new Set<string>();
    const groupSizes: GroupSizeDemand[] = item.sizeGroups.map((sg) => {
      const layers: string[] = [];
      sg.khung.forEach((kRow) => {
        const entries = extractMachineFrameEntries(kRow, resp.machines);
        entries.forEach((e) => {
          const [mLabel] = e.split(':');
          if (mLabel) machineNames.add(mLabel.trim());
        });
        if (entries.length > 0) {
          layers.push(`${item.print} (${item.than}) · ${entries.join(' / ')}${kRow.note ? ` (${kRow.note})` : ''}`);
        }
      });

      const finalLayers =
        layers.length > 0 ? layers : [`${item.print} (${item.than}) · Chưa gắn mã khung`];

      return {
        id: `API-GS-${sg.groupSizeId}`,
        groupSize: `GS (${sg.groupSize})`,
        framesRequired: layers.length,
        colorLayers: finalLayers,
        inspectionStatus: 'CHUA_KIEM',
        framesToPrep: 0,
        inspectionNote: `Đồng bộ API kehoach.inkava.com.vn (syncRun #${resp.syncRun}, ${resp.asOf})`,
      };
    });

    const machineSummary =
      machineNames.size > 0 ? Array.from(machineNames).join(' / ') : 'Chưa gán máy';

    const key = [item.ref, item.season, item.color, item.printId].map(encodeURIComponent).join(':');
    return {
      legacyId: `API-${item.ref}-${item.color}-${item.printId}`,
      season: item.season,
      order: {
        id: `API-V2:${key}`,
        styleCode: item.ref,
        poNumber: `Model ${item.color}`,
        customer: `${item.customer} · ${item.season}`,
        artworkCode: `${item.print} (${item.than})`,
        artworkVersion: `${item.season} · API #${resp.syncRun}`,
        artworkLocked: false,
        artworkLockDate: '',
        machine: machineSummary,
        parallelMachines: false,
        productionDate: '',
        productionTime: '',
        neededDate: '',
        type: 'SAN_XUAT',
        groupSizes,
      },
    };
  });
}

export function getNewKehoachDemandOrders(
  existing: DemandOrder[],
  imports: KehoachDemandImport[]
): DemandOrder[] {
  const existingById = new Map(existing.map((order) => [order.id, order]));
  const additions = new Map<string, DemandOrder>();
  for (const { order, legacyId, season } of imports) {
    const legacyOrder = existingById.get(legacyId);
    const matchesLegacySeason = legacyOrder?.artworkVersion.startsWith(`${season} · API #`);
    if (existingById.has(order.id) || matchesLegacySeason || additions.has(order.id)) continue;
    additions.set(order.id, order);
  }
  return Array.from(additions.values());
}
