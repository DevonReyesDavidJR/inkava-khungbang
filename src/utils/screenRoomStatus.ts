import { addIsoDays, getMachineTechnologies, TODAY } from '../data/seedData';
import type { ScreenRoomPlanRow } from '../types/khungban';

/** Quy ước: file Phòng Bảng tô xanh lá = đã chụp; mọi màu khác hoặc không có dòng = chưa chụp. */
export type ShotStatus = 'done' | 'missing' | 'unknown';

export const refKey = (ref: string) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

export const sameTech = (a: string, b: string) => {
  const x = getMachineTechnologies(a).map(refKey);
  return getMachineTechnologies(b).some((t) => x.includes(refKey(t)));
};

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
