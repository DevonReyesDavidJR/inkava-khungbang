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

/** Kho chứa khung giữ bản ghi kiểm/chụp trong 6 tháng gần nhất; bản cũ hơn tự rời kho khi có dữ liệu mới. */
export const FRAME_WAREHOUSE_MONTHS = 6;
/** Kho bắt đầu ghi từ 01/01/2027: dữ liệu trước đó ghi sai số khung và công nghệ, lần đồng bộ đầu xóa khỏi kho. */
const FRAME_WAREHOUSE_START = '2027-01-01';

/**
 * Ngày ISO của dấu thời gian "dd/mm/yyyy[ hh:mm]", "yyyy-mm-dd…" hoặc bản cũ không ghi năm "dd/mm hh:mm"
 * (lấy năm của hôm nay, lùi một năm nếu ngày đó rơi sau hôm nay); '' nếu không đọc được.
 * Mốc không năm chỉ có ở dữ liệu trước 31/12/2026, nên "hôm nay" chốt tại đó để năm đoán không trôi theo lịch.
 */
const LEGACY_STAMP_END = '2026-12-31';

export function stampIsoDate(stamp: string, today: string = TODAY): string {
  const s = String(stamp || '').trim();
  const vn = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (vn) return `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  const short = s.match(/^(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if (short) {
    const md = `${short[2].padStart(2, '0')}-${short[1].padStart(2, '0')}`;
    const ref = today < LEGACY_STAMP_END ? today : LEGACY_STAMP_END;
    const y = Number(ref.slice(0, 4));
    return `${md > ref.slice(5, 10) ? y - 1 : y}-${md}`;
  }
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

export function monthsAgoIso(today: string, months: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() - months);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // tháng đó không có ngày này (31/03 lùi 1 tháng): lấy ngày cuối tháng
  return d.toISOString().slice(0, 10);
}

export function frameWarehouseCutoff(today: string = TODAY): string {
  const rolling = monthsAgoIso(today, FRAME_WAREHOUSE_MONTHS);
  return rolling > FRAME_WAREHOUSE_START ? rolling : FRAME_WAREHOUSE_START;
}

/** Dữ liệu chung gửi lên server mỗi lần lưu (giới hạn 20 MB): phiếu đã xong/hủy và lệnh cũ hơn 6 tháng thì bỏ ra. */
const STATE_RETENTION_MONTHS = 6;

type PrunableRequest = { status: string; orderCancelled?: boolean; plannedDate?: string; neededDate: string; demandOrderId?: string };
type PrunableDemand = { id: string; productionDate?: string; neededDate?: string; groupSizes?: Array<{ inspectionStatus: string }> };

export function pruneOldRecords<R extends PrunableRequest, D extends PrunableDemand>(
  requests: R[],
  demands: D[],
  today: string = TODAY
): { requests: R[]; demands: D[] } {
  const cutoff = monthsAgoIso(today, STATE_RETENTION_MONTHS);
  const old = (day?: string) => Boolean(day) && String(day).slice(0, 10) < cutoff;
  const keptRequests = requests.filter((r) => !((r.status === 'DA_XONG' || r.orderCancelled) && old(r.plannedDate || r.neededDate)));
  // Lệnh còn phiếu đang mở thì giữ, để phiếu đó vẫn tìm được lệnh gốc.
  const openDemandIds = new Set(keptRequests.filter((r) => r.status !== 'DA_XONG' && !r.orderCancelled).map((r) => r.demandOrderId).filter(Boolean));
  // Lệnh còn khung đã kiểm đủ (khung còn trên kệ) thì giữ: Duyệt hủy khung lấy ứng viên tái dùng từ đây.
  const inStock = (d: D) => Boolean(d.groupSizes?.some((g) => g.inspectionStatus === 'DU_KHUNG'));
  const keptDemands = demands.filter((d) => openDemandIds.has(d.id) || inStock(d) || !old(d.productionDate || d.neededDate));
  return { requests: keptRequests, demands: keptDemands };
}

/** Bỏ bản ghi cũ hơn 6 tháng; bản không đọc được ngày thì giữ lại để không mất dữ liệu. */
export function pruneFrameWarehouse<T extends { verifiedAt: string }>(list: T[], today: string = TODAY): T[] {
  const cutoff = frameWarehouseCutoff(today);
  return list.filter((v) => {
    const iso = stampIsoDate(v.verifiedAt, today);
    return !iso || iso >= cutoff;
  });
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

/** Ngày in gần nhất từ hôm nay của mã hàng hoặc mã khung; '' là không còn lịch in, được gợi ý hủy. */
export function nextPrintDay(
  demands: DemandOrder[],
  assignments: Array<{ day: string; ref: string; frameCode: string | null }>,
  today: string
): (styleCode: string, frameCode: string) => string {
  const styles = new Map<string, string>();
  const codes = new Map<string, string>();
  const put = (map: Map<string, string>, key: string, day: string) => { if (day < (map.get(key) ?? '9999')) map.set(key, day); };
  const add = (style: string, frames: (string | null)[], day: string) => {
    put(styles, styleKey(style), day);
    for (const f of frames) if (f && !/^GS\d|^KHÔNG CÓ MÃ KHUNG$/.test(styleKey(f))) put(codes, styleKey(f), day);
  };
  for (const d of demands) {
    const day = d.productionDate || d.neededDate;
    if (!d.orderCancelled && day >= today) add(d.styleCode, d.groupSizes.map((g) => g.groupSize), day);
  }
  for (const a of assignments) if (a.day >= today) add(a.ref, [a.frameCode], a.day);
  return (style, code) => [styles.get(styleKey(style)), codes.get(styleKey(code))].filter(Boolean).sort()[0] ?? '';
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

/** Phiếu khẩn còn mở: một định nghĩa cho menu, Tổng quan và Kế hoạch chụp. */
export const isOpenUrgentRequest = (r: PrepRequest) =>
  !!r.urgent && !r.orderCancelled && (isWaitingRequest(r) || r.status === 'DA_XEP');
