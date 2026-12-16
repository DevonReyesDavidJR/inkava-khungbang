import { addIsoDays, getMachineTechnology, getWeekMonday, TODAY } from '../data/seedData';
import type { GroupSizeDemand, DemandOrder, PrepRequest } from '../types/khungban';

export const styleKey = (code: string) => code.trim().normalize('NFC').toUpperCase();

/** Khóa định danh bộ khung bền vững theo Mã hàng + Công nghệ + Mã khung (dùng để nhớ khung đã kiểm khi reorder). */
export function verifiedFrameKey(styleCode: string, machine: string, groupSize: string): string | null {
  const s = styleKey(styleCode || '');
  const g = String(groupSize || '').trim().normalize('NFC').toUpperCase();
  if (!s || !g || g === 'KHÔNG CÓ MÃ KHUNG') return null;
  const tech = getMachineTechnology(machine || '').trim().toUpperCase();
  return `${s}|${tech}|${g}`;
}

/** Tập khóa (groupSizeId và khóa mã+công nghệ+khung) của các phiếu đang chờ chụp bên Kế hoạch chụp. */
export function getOpenShootKeys(requests: PrepRequest[]): Set<string> {
  const keys = new Set<string>();
  for (const r of requests) {
    if (r.orderCancelled || r.status === 'DA_XONG') continue;
    if (r.groupSizeId) keys.add(r.groupSizeId);
    const fk = verifiedFrameKey(r.styleCode, r.machine, r.groupSize);
    if (fk) keys.add(fk);
  }
  return keys;
}

/** Bộ khung này đang chờ Phòng Bảng chụp mới (đã có phiếu mở bên Kế hoạch chụp hoặc đã báo phòng bảng). */
export function isGroupSizeWaitingShoot(
  d: Pick<DemandOrder, 'styleCode' | 'machine'>,
  gs: Pick<GroupSizeDemand, 'id' | 'groupSize' | 'inspectionStatus'>,
  openShootKeys?: Set<string>
): boolean {
  if (gs.inspectionStatus === 'CAN_CANH') return true;
  if (!openShootKeys || openShootKeys.size === 0) return false;
  if (openShootKeys.has(gs.id)) return true;
  const fk = verifiedFrameKey(d.styleCode, d.machine, gs.groupSize);
  return Boolean(fk && openShootKeys.has(fk));
}

/** Số mã hàng khác nhau. Mọi con số kiểm khung đều đếm theo mã hàng, không đếm theo lệnh hay công nghệ. */
export function countStyles(demands: DemandOrder[]): number {
  return new Set(demands.map((d) => styleKey(d.styleCode))).size;
}

/** Khung tuần hiện tại (Thứ Hai → Chủ Nhật) để gom phạm vi kiểm kho khung. */
export function getInspectionWeekRange(): { weekStart: string; weekEnd: string } {
  const weekStart = getWeekMonday(TODAY);
  return { weekStart, weekEnd: addIsoDays(weekStart, 6) };
}

/** Tập mã hàng có lịch sản xuất trên máy trong tuần hiện tại (T2→CN). */
export function getWeekPlannedStyles(
  assignments: Array<{ day: string; ref: string }>,
  weekStart: string,
  weekEnd: string
): Set<string> {
  const set = new Set<string>();
  for (const a of assignments) {
    if (a.day >= weekStart && a.day <= weekEnd && a.ref) {
      set.add(styleKey(a.ref));
    }
  }
  return set;
}

/** Lệnh nằm trong phạm vi kiểm khung: chưa hủy, lịch trong tuần hiện tại T2→CN, và khớp mã đang có lịch sản xuất trong tuần. */
export function inInspectionScope(
  d: DemandOrder,
  weekStart: string,
  weekEnd: string,
  plannedStyles?: Set<string>
): boolean {
  if (d.orderCancelled) return false;
  const target = d.productionDate || d.neededDate;
  if (target && (target < weekStart || target > weekEnd)) return false;
  if (plannedStyles && plannedStyles.size > 0 && d.id.startsWith('KCC-V1:')) {
    return plannedStyles.has(styleKey(d.styleCode));
  }
  return true;
}

/** Cần Tổ SX kiểm kho: khung cũ chưa kiểm và KHÔNG đang chờ Phòng Bảng chụp mới. */
export const isUnchecked = (d: DemandOrder, openShootKeys?: Set<string>) =>
  d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM' && !isGroupSizeWaitingShoot(d, g, openShootKeys));

/** Phiếu chờ app xếp máy. Phiếu API (KCC-REQ) do Kế hoạch xếp nên không tính. */
export const isWaitingRequest = (r: PrepRequest) =>
  r.status === 'CHO_XEP' && !r.orderCancelled && !r.id.startsWith('KCC-REQ:');

/** Phiếu khẩn còn mở: một định nghĩa cho menu, Tổng quan và Việc tuần này. */
export const isOpenUrgentRequest = (r: PrepRequest) =>
  !!r.urgent && !r.orderCancelled && (isWaitingRequest(r) || r.status === 'DA_XEP');
