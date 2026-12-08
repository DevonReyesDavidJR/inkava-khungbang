import { DemandOrder, GroupSizeDemand } from '../types/khungban';
import { TODAY } from '../data/seedData';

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
  khungChung: unknown[];
  khungNhomKhac: unknown[];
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

interface CacheEntry {
  fetchedAt: number;
  data: KehoachKhungResponse;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes to respect 30 req/min rate limit
const responseCache = new Map<string, CacheEntry>();

export async function fetchKhungByRef(
  ref: string,
  season?: string,
  bypassCache = false
): Promise<{ data: KehoachKhungResponse; fromCache: boolean }> {
  const cleanRef = ref.trim();
  const cleanSeason = (season ?? '').trim();
  if (!cleanRef) {
    throw new Error('Vui lòng nhập mã hàng (REF).');
  }

  const cacheKey = `${cleanRef.toUpperCase()}__${cleanSeason.toUpperCase()}`;
  const cached = responseCache.get(cacheKey);
  if (!bypassCache && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { data: cached.data, fromCache: true };
  }

  const params = new URLSearchParams({ ref: cleanRef });
  if (cleanSeason) params.set('season', cleanSeason);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`/api/kehoach/public/khung?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt tra cứu/phút của server API. Vui lòng thử lại sau ít giây.');
    }
    if (!res.ok) {
      throw new Error(`API trả về mã lỗi HTTP ${res.status}.`);
    }
    const data = (await res.json()) as KehoachKhungResponse;
    responseCache.set(cacheKey, { fetchedAt: Date.now(), data });
    return { data, fromCache: false };
  } finally {
    window.clearTimeout(timer);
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
  const tomorrow = '2026-12-09';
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
        framesRequired: finalLayers.length,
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
        artworkLocked: true,
        artworkLockDate: TODAY,
        machine: machineSummary,
        parallelMachines: false,
        productionDate: tomorrow,
        productionTime: '06:00',
        neededDate: TODAY,
        quantity: 1000,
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
