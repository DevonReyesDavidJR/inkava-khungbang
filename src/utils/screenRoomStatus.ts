import { addIsoDays, getMachineTechnologies, TODAY } from '../data/seedData';
import type { ScreenRoomPlanRow } from '../types/khungban';

/** Quy ước: file Phòng Bảng tô xanh lá = đã chụp; mọi màu khác hoặc không có dòng = chưa chụp. */
export type ShotStatus = 'done' | 'missing' | 'unknown';

export const refKey = (ref: string) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

/**
 * Khung mã OV dùng chung cho MTĐ, Oval và Digital (Digital in trên Oval14; vd. 12557 có cùng mã 131OV_… ở MTĐ và Oval),
 * file Phòng Bảng ghi lẫn "MTĐ", "OVAL", "OVAL DIGITAL" cho cùng bộ: coi cả ba là một khi so dòng.
 */
const OVAL_FAMILY_KEYS = new Set(['DIGITAL', 'MTĐ', 'MTD']);
const techKeys = (label: string) => getMachineTechnologies(label).map((t) => (OVAL_FAMILY_KEYS.has(refKey(t)) ? 'OVAL' : refKey(t)));

export const sameTech = (a: string, b: string) => {
  const x = techKeys(a);
  return techKeys(b).some((t) => x.includes(t));
};

/** File Phòng Bảng hay ghi mã rút gọn: "LCB-TE8106" -> "8106". Trả null nếu mã không có đuôi số hoặc đã là số. */
export const shortRefKey = (ref: string): string | null => {
  const key = refKey(ref);
  const m = key.match(/[^0-9](\d{3,})$/);
  return m ? m[1] : null;
};

/** Mã màu so khớp: viết hoa, bỏ khoảng trắng, chữ O coi như số 0 (file ghi "GHO", API ghi "GH0"). */
export const colorKey = (color: string) => refKey(color).replace(/\s+/g, '').replace(/O/g, '0');

/**
 * Dòng Phòng Bảng của một mã API: ưu tiên dòng ghi đúng mã; không có thì lấy dòng ghi mã rút gọn
 * cùng khách hàng (dòng không ghi khách vẫn nhận).
 */
export function screenRowsForRef(plan: Map<string, ScreenRoomPlanRow[]> | null, ref: string, customer: string): ScreenRoomPlanRow[] | undefined {
  if (!plan) return undefined;
  const short = shortRefKey(ref);
  return pickScreenRowsForRef([...(plan.get(refKey(ref)) ?? []), ...(short ? plan.get(short) ?? [] : [])], ref, customer);
}

/** Như screenRowsForRef nhưng lọc từ một danh sách dòng đã tải (gồm cả dòng mã đầy đủ và mã rút gọn). */
export function pickScreenRowsForRef(rows: ScreenRoomPlanRow[], ref: string, customer: string): ScreenRoomPlanRow[] {
  const key = refKey(ref);
  const exact = rows.filter((row) => refKey(row.ref) === key);
  if (exact.length) return exact;
  const short = shortRefKey(ref);
  if (!short) return [];
  const cust = refKey(customer);
  return rows.filter((row) => refKey(row.ref) === short && (!row.customer || !cust || refKey(row.customer) === cust));
}

export interface ColorShot {
  status: ShotStatus;
  /** Các dòng NANG-LUC-CHUP-BANG của màu này: nhóm size, số khung Phòng Bảng ghi, đã tô xanh chưa. */
  rows: { groupSize: string; frames: string; done: boolean; shotDate: string }[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const sizeNumbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number);

/**
 * Trạng thái chụp của một màu theo các dòng có cột Màu trùng. Màu không có dòng riêng thì lấy các dòng
 * cùng công nghệ để trống cột Màu (file hay ghi chung cả mã, vd. "8105" của HADDAD), chỉ xét dòng trong
 * 30 ngày gần nhất để không nhận nhầm lần chụp cũ. Vẫn không có dòng nào thì 'unknown'.
 * Có nhóm size của lệnh (vd. "8A/XS->10A/S") thì chỉ xét dòng có size nằm trong khoảng đó
 * (dòng "SIZE - 8-16A" khớp, "4-7A" không); dòng không ghi số size vẫn xét. Không dòng nào khớp size thì xét cả màu.
 */
export function colorShotFromPlan(rows: ScreenRoomPlanRow[] | undefined, tech: string, color: string, nhomSize: string[] = []): ColorShot {
  if (!rows) return { status: 'unknown', rows: [] };
  const key = colorKey(color);
  const ofTech = rows.filter((row) => row.sheet === 'NANG-LUC-CHUP-BANG' && sameTech(row.technology, tech));
  const exactColor = ofTech.filter((row) => row.color && colorKey(row.color) === key);
  const recentFrom = addIsoDays(TODAY, -30);
  const sameColor = exactColor.length > 0 ? exactColor
    : ofTech.filter((row) => !row.color.trim() && (ISO_DATE.test(row.date) ? row.date >= recentFrom && row.date <= TODAY : !row.shotCompleted));
  const range = sizeNumbers(nhomSize.join(' '));
  const lo = Math.min(...range), hi = Math.max(...range);
  const bySize = range.length === 0 ? sameColor : sameColor.filter((row) => {
    const n = sizeNumbers(row.groupSize);
    return n.length === 0 || n.every((v) => v >= lo && v <= hi);
  });
  const matched = bySize.length > 0 ? bySize : sameColor;
  return {
    status: matched.length === 0 ? 'unknown' : matched.every((row) => row.shotCompleted) ? 'done' : 'missing',
    rows: matched.map((row) => ({ groupSize: row.groupSize, frames: row.frames, done: Boolean(row.shotCompleted), shotDate: row.shotDate })),
  };
}

const asIso = (value: string | null | undefined) => (value && ISO_DATE.test(value) ? value : null);

/**
 * Dòng cùng mã hàng và công nghệ. Có ngày cần hợp lệ (YYYY-MM-DD) thì dòng phải cùng ngày cần
 * (dòng không ghi ngày cần lấy dòng chụp trong 30 ngày trước ngày cần). Không có ngày cần thì chỉ lấy
 * dòng chụp trong 30 ngày trước ngày làm đầu tiên (mặc định hôm nay), tránh nhận nhầm lần chụp cũ.
 * Ngày cần không đọc được (vd. "10/12", "gấp") coi như không ghi. Có tô xanh là đã chụp.
 */
export function shotStatusFromPlan(
  rows: ScreenRoomPlanRow[] | undefined,
  cell: { tech: string; need: string | null; firstDay?: string }
): ShotStatus {
  if (!rows) return 'unknown';
  const need = asIso(cell.need);
  const anchor = need ?? asIso(cell.firstDay) ?? TODAY;
  const matched = rows.filter((row) => {
    if (row.sheet !== 'NANG-LUC-CHUP-BANG' || !sameTech(row.technology, cell.tech)) return false;
    const rowNeed = asIso(row.neededDate);
    if (need && rowNeed) return rowNeed === need;
    return row.date <= TODAY && row.date >= addIsoDays(anchor, -30);
  });
  return matched.some((row) => row.shotCompleted) ? 'done' : 'missing';
}
