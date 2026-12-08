import { DemandOrder, GroupSizeDemand } from '../types/khungban';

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
    const res = await fetch(`${KEHOACH_PROXY_PATH}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt tra cứu/phút của server API. Vui lòng thử lại sau ít giây.');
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
