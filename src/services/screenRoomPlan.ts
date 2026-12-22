import { getMachineTechnologies } from '../data/seedData';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { isServerApiMode, serverApiRequest } from './serverSync';
import { shortRefKey } from '../utils/screenRoomStatus';

const PLAN_ENDPOINT = '/sharepoint/screen-room-plan';
const PLAN_STORAGE_DB = 'ink_p2_screen_room_workbook';
const PLAN_STORAGE_STORE = 'snapshots';

export interface ScreenRoomPlanLookup {
  sourceName: string | null;
  syncedAt: string | null;
  attemptedAt?: string | null;
  syncError?: string | null;
  rows: ScreenRoomPlanRow[];
}

export interface ScreenRoomSampleContext {
  customer: string;
  technology?: string;
  neededDate: string;
}

const refKey = (ref: string) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

function openPlanStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PLAN_STORAGE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PLAN_STORAGE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeLocalPlan(plan: ScreenRoomPlanLookup) {
  const database = await openPlanStorage();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(PLAN_STORAGE_STORE, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore(PLAN_STORAGE_STORE).put(plan, 'latest');
    });
  } finally {
    database.close();
  }
}

async function readLocalPlan(): Promise<ScreenRoomPlanLookup | undefined> {
  const database = await openPlanStorage();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(PLAN_STORAGE_STORE).objectStore(PLAN_STORAGE_STORE).get('latest');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export function sameScreenRoomSample(row: ScreenRoomPlanRow, sample: ScreenRoomSampleContext): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sample.neededDate) || row.neededDate !== sample.neededDate ||
      !row.customer || refKey(row.customer) !== refKey(sample.customer) || !row.technology || !sample.technology) return false;
  const sampleTechnologies = getMachineTechnologies(sample.technology).map(refKey);
  return getMachineTechnologies(row.technology).some((technology) => sampleTechnologies.includes(refKey(technology)));
}

export async function saveScreenRoomPlan(sourceName: string, rows: ScreenRoomPlanRow[]) {
  if (isServerApiMode()) {
    const result = await serverApiRequest<{ rows: number; refs: number }>(PLAN_ENDPOINT, { method: 'PUT', body: { sourceName, rows } });
    if (!result.ok || !result.data) throw new Error(result.error || 'Không lưu được kế hoạch Phòng Bảng.');
    return result.data;
  }
  try {
    await writeLocalPlan({ sourceName, syncedAt: new Date().toISOString(), rows });
  } catch {
    throw new Error('Không lưu được kế hoạch Phòng Bảng trong bộ nhớ trình duyệt.');
  }
  return { rows: rows.length, refs: new Set(rows.map((row) => refKey(row.ref))).size };
}

export async function lookupScreenRoomPlan(ref: string, signal?: AbortSignal): Promise<ScreenRoomPlanLookup> {
  const short = shortRefKey(ref);
  if (isServerApiMode()) {
    const query = new URLSearchParams({ ref });
    // File Phòng Bảng hay ghi mã rút gọn ("LCB-TE8105" -> "8105"): lấy cả dòng đó, nơi dùng tự lọc theo khách hàng.
    if (short) query.append('ref', short);
    const result = await serverApiRequest<ScreenRoomPlanLookup>(`${PLAN_ENDPOINT}?${query}`, { signal });
    if (!result.ok || !result.data) throw new Error(result.error || 'Không đọc được kế hoạch Phòng Bảng.');
    return result.data;
  }
  const plan = await readLocalPlan();
  if (!plan) return { sourceName: null, syncedAt: null, rows: [] };
  const keys = new Set([refKey(ref), ...(short ? [short] : [])]);
  return { ...plan, rows: plan.rows.filter((row) => keys.has(refKey(row.ref))) };
}

/** Tra nhiều mã một lần. */
export async function lookupScreenRoomPlans(refs: string[], signal?: AbortSignal): Promise<ScreenRoomPlanLookup> {
  const unique = Array.from(new Set(refs.map(refKey))).filter(Boolean);
  if (isServerApiMode()) {
    const merged: ScreenRoomPlanLookup = { sourceName: null, syncedAt: null, rows: [] };
    for (let i = 0; i < unique.length || i === 0; i += 100) {
      const query = new URLSearchParams();
      for (const ref of unique.slice(i, i + 100)) query.append('ref', ref);
      if (!unique.length) return merged;
      const result = await serverApiRequest<ScreenRoomPlanLookup>(`${PLAN_ENDPOINT}?${query}`, { signal });
      if (!result.ok || !result.data) throw new Error(result.error || 'Không đọc được kế hoạch Phòng Bảng.');
      const { rows, ...info } = result.data;
      Object.assign(merged, info);
      merged.rows.push(...rows);
    }
    return merged;
  }
  const plan = await readLocalPlan();
  if (!plan) return { sourceName: null, syncedAt: null, rows: [] };
  const keys = new Set(unique);
  return { ...plan, rows: plan.rows.filter((row) => keys.has(refKey(row.ref))) };
}

/** Mọi dòng đã tô xanh trong file Phòng Bảng chụp đúng ngày `day` (YYYY-MM-DD), kể cả mã không có trong kế hoạch. */
/** Mọi dòng đã tô xanh có ngày chụp trong [from, to] (YYYY-MM-DD, tối đa 186 ngày). */
export async function lookupScreenRoomShotsBetween(from: string, to: string, signal?: AbortSignal): Promise<ScreenRoomPlanLookup> {
  if (isServerApiMode()) {
    const result = await serverApiRequest<ScreenRoomPlanLookup>(`${PLAN_ENDPOINT}?${new URLSearchParams({ from, to })}`, { signal });
    if (!result.ok || !result.data) throw new Error(result.error || 'Không đọc được kế hoạch Phòng Bảng.');
    return result.data;
  }
  const plan = await readLocalPlan();
  if (!plan) return { sourceName: null, syncedAt: null, rows: [] };
  return { ...plan, rows: plan.rows.filter((row) => row.shotCompleted && row.date >= from && row.date <= to) };
}

export async function lookupScreenRoomShotsOn(day: string, signal?: AbortSignal): Promise<ScreenRoomPlanLookup> {
  if (isServerApiMode()) {
    const result = await serverApiRequest<ScreenRoomPlanLookup>(`${PLAN_ENDPOINT}?${new URLSearchParams({ shotDate: day })}`, { signal });
    if (!result.ok || !result.data) throw new Error(result.error || 'Không đọc được kế hoạch Phòng Bảng.');
    return result.data;
  }
  const plan = await readLocalPlan();
  if (!plan) return { sourceName: null, syncedAt: null, rows: [] };
  return { ...plan, rows: plan.rows.filter((row) => row.shotCompleted && row.date === day) };
}
