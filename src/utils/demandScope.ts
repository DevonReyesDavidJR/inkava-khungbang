import { buildWeekDays, TODAY } from '../data/seedData';
import type { DemandOrder } from '../types/khungban';

export const styleKey = (code: string) => code.trim().normalize('NFC').toUpperCase();

/** Số mã hàng khác nhau. Mọi con số kiểm khung đều đếm theo mã hàng, không đếm theo lệnh hay công nghệ. */
export function countStyles(demands: DemandOrder[]): number {
  return new Set(demands.map((d) => styleKey(d.styleCode))).size;
}

/** Đầu tuần hiện tại (mốc bắt đầu thu thập kiểm khung). */
export function getInspectionWeekStart(demands: DemandOrder[]): string {
  const dates = new Set(demands.filter((d) => !d.orderCancelled).map((d) => d.productionDate || d.neededDate).filter(Boolean));
  return buildWeekDays(TODAY, dates)[0]?.date ?? TODAY;
}

/** Lệnh nằm trong phạm vi kiểm khung: chưa hủy và có lịch từ đầu tuần này trở đi (không ngày thì giữ). */
export function inInspectionScope(d: DemandOrder, weekStart: string): boolean {
  if (d.orderCancelled) return false;
  const target = d.productionDate || d.neededDate;
  return !target || target >= weekStart;
}

export const isUnchecked = (d: DemandOrder) =>
  d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM' || g.awaitingFinalConfirm);
