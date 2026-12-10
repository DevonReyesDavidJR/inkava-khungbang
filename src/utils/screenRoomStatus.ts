import { addIsoDays, getMachineTechnologies, TODAY } from '../data/seedData';
import type { ScreenRoomPlanRow } from '../types/khungban';

/** Quy ước: file Phòng Bảng tô xanh lá = đã chụp; mọi màu khác hoặc không có dòng = chưa chụp. */
export type ShotStatus = 'done' | 'missing' | 'unknown';

export const refKey = (ref: string) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

export const sameTech = (a: string, b: string) => {
  const x = getMachineTechnologies(a).map(refKey);
  return getMachineTechnologies(b).some((t) => x.includes(refKey(t)));
};

/**
 * Dòng cùng mã hàng và công nghệ, cùng ngày cần (dòng không ghi ngày cần thì lấy dòng chụp
 * trong 30 ngày trước ngày cần). Có tô xanh là đã chụp.
 */
export function shotStatusFromPlan(
  rows: ScreenRoomPlanRow[] | undefined,
  cell: { tech: string; need: string | null }
): ShotStatus {
  if (!rows) return 'unknown';
  const need = cell.need;
  const matched = rows.filter((row) => {
    if (row.sheet !== 'NANG-LUC-CHUP-BANG' || !sameTech(row.technology, cell.tech)) return false;
    if (row.neededDate) return !need || row.neededDate === need;
    return Boolean(need) && row.date <= TODAY && row.date >= addIsoDays(need as string, -30);
  });
  return matched.some((row) => row.shotCompleted) ? 'done' : 'missing';
}
