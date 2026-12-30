import { addIsoDays, getMachineTechnologies, TODAY } from '../data/seedData';
import { sortSizesNaturally } from '../services/kehoachApi';
import type { ScreenRoomPlanRow } from '../types/khungban';

/** Quy ước: file Phòng Bảng tô xanh đậm = đã chụp; mọi màu khác (kể cả xanh nhạt) hoặc không có dòng = chưa chụp. */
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

/** Cùng khách; một bên không ghi khách thì vẫn nhận. File hay ghi tắt "DEC" cho DECATHLON. */
export function sameCustomer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => refKey(v).replace(/^DEC$/, 'DECATHLON').replace(/^KHÁCH KHSX$/, ''));
  return !x || !y || x === y;
}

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
  return rows.filter((row) => refKey(row.ref) === short && sameCustomer(row.customer, customer));
}

export interface ColorShot {
  status: ShotStatus;
  /** Lấy từ các dòng không ghi màu, tức tính chung cho mọi màu. */
  general: boolean;
  /** Các dòng NANG-LUC-CHUP-BANG của màu này: nhóm size, số khung Phòng Bảng ghi, đã tô xanh chưa. */
  rows: { groupSize: string; frames: string; done: boolean; shotDate: string }[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const sizeNumbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number);

/**
 * Trạng thái chụp của một màu theo các dòng có cột Màu trùng. Màu không có dòng riêng thì lấy các dòng
 * cùng công nghệ để trống cột Màu (file hay ghi chung cả mã, vd. "8105" của HADDAD), chỉ xét dòng trong
 * 30 ngày gần nhất để không nhận nhầm lần chụp cũ (dòng tô xanh có ngày sau hôm nay là đã chụp trước). Vẫn không có dòng nào thì 'unknown'.
 * Có nhóm size của lệnh (vd. "8A/XS->10A/S") thì chỉ xét dòng có size nằm trong khoảng đó
 * (dòng "SIZE - 8-16A" khớp, "4-7A" không); dòng không ghi số size vẫn xét. Không dòng nào khớp size thì xét cả màu.
 */
export function colorShotFromPlan(rows: ScreenRoomPlanRow[] | undefined, tech: string, color: string, nhomSize: string[] = [], recentFrom = addIsoDays(TODAY, -30)): ColorShot {
  if (!rows) return { status: 'unknown', general: false, rows: [] };
  const key = colorKey(color);
  const ofTech = rows.filter((row) => row.sheet === 'NANG-LUC-CHUP-BANG' && sameTech(row.technology, tech));
  const exactColor = ofTech.filter((row) => row.color && colorKey(row.color) === key);
  const sameColor = exactColor.length > 0 ? exactColor
    : ofTech.filter((row) => !row.color.trim() && (ISO_DATE.test(row.date) ? row.date >= recentFrom && (row.shotCompleted || row.date <= TODAY) : !row.shotCompleted));
  const range = sizeNumbers(nhomSize.join(' '));
  const lo = Math.min(...range), hi = Math.max(...range);
  const bySize = range.length === 0 ? sameColor : sameColor.filter((row) => {
    const n = sizeNumbers(row.groupSize);
    return n.length === 0 || n.every((v) => v >= lo && v <= hi);
  });
  const matched = bySize.length > 0 ? bySize : sameColor;
  return {
    status: matched.length === 0 ? 'unknown' : matched.every((row) => row.shotCompleted) ? 'done' : 'missing',
    general: exactColor.length === 0,
    rows: matched.map((row) => ({ groupSize: row.groupSize, frames: row.frames, done: Boolean(row.shotCompleted), shotDate: row.shotDate })),
  };
}

export const foldText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/gi, 'D').toUpperCase();
/** File ghi "HỖ TRỢ", có dòng gõ nhầm "HỔ TRỢ", "HỘ TRỢ", hoặc ghi ngay trong cột nhóm size. */
export const isSupportShot = (row: ScreenRoomPlanRow) => /HO TRO/.test(foldText(`${row.note ?? ''} ${row.groupSize}`));

const LETTER_RANGE = /(?<![\w/-])(\d?X*[SML])\s*-\s*(\d?X*[SML])(?![\w/-])/g;
/** Chữ trong file có ghi size này không. "M - 2XL" chỉ chắc hai đầu, vì có mã gộp đúng 2 size vào một bộ khung. */
export function namesSize(text: string, size: string): boolean {
  const t = foldText(text);
  const both = `${t} | ${t.replace(LETTER_RANGE, '$1 + $2')}`;
  return foldText(size).split(/[,+]/).map((part) => part.trim()).filter(Boolean).some((part) => {
    const token = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Size chỉ có số (vd. 46) dễ lẫn với số bảng, số phim: phải đứng ngay sau chữ SIZE.
    return new RegExp(`${/^\d+$/.test(part) ? 'SIZE[^A-Z\\d]*' : '(?<![\\w/-])'}${token}(?![\\w/-])`).test(both);
  });
}

/** "S-2XL" mà kế hoạch có M, L ở giữa: không biết là cả dải hay chỉ hai đầu. */
export const skipsMiddleSize = (text: string, tags: string[]) => [...foldText(text).matchAll(LETTER_RANGE)].some(([, a, b]) => {
  const order = sortSizesNaturally([...new Set([...tags, a, b])]);
  return Math.abs(order.indexOf(a) - order.indexOf(b)) > 1;
});
