import { addIsoDays, getMachineTechnologies, TODAY } from '../data/seedData';
import type { ScreenRoomPlanRow } from '../types/khungban';

/** Quy ước: file Phòng Bảng tô xanh lá = đã chụp; mọi màu khác hoặc không có dòng = chưa chụp. */
export type ShotStatus = 'done' | 'missing' | 'unknown';

export const refKey = (ref: string) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

export const sameTech = (a: string, b: string) => {
  const x = getMachineTechnologies(a).map(refKey);
  return getMachineTechnologies(b).some((t) => x.includes(refKey(t)));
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
  const exact = plan.get(refKey(ref));
  if (exact?.length) return exact;
  const short = shortRefKey(ref);
  if (!short) return exact ?? [];
  const cust = refKey(customer);
  return (plan.get(short) ?? []).filter((row) => !row.customer || !cust || refKey(row.customer) === cust);
}

export interface ColorShot {
  status: ShotStatus;
  /** Các dòng NANG-LUC-CHUP-BANG của màu này: nhóm size, số khung Phòng Bảng ghi, đã tô xanh chưa. */
  rows: { groupSize: string; frames: string; done: boolean; shotDate: string }[];
}

const sizeNumbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number);

/**
 * Trạng thái chụp của một màu theo các dòng có cột Màu trùng. Không có dòng nào của màu thì 'unknown'.
 * Có nhóm size của lệnh (vd. "8A/XS->10A/S") thì chỉ xét dòng có size nằm trong khoảng đó
 * (dòng "SIZE - 8-16A" khớp, "4-7A" không); dòng không ghi số size vẫn xét. Không dòng nào khớp size thì xét cả màu.
 */
export function colorShotFromPlan(rows: ScreenRoomPlanRow[] | undefined, tech: string, color: string, nhomSize: string[] = []): ColorShot {
  if (!rows) return { status: 'unknown', rows: [] };
  const key = colorKey(color);
  const sameColor = rows.filter((row) =>
    row.sheet === 'NANG-LUC-CHUP-BANG' && row.color && colorKey(row.color) === key && sameTech(row.technology, tech));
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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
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
