import type { PrepRequest } from '../types/khungban';

/**
 * 4-tier operational priority:
 * 0: Đột xuất / Khẩn / Quá hạn cần khung
 * 1: Sản xuất - Bản Chốt (đã chốt kế hoạch)
 * 2: Sản xuất - Book (chưa chốt)
 * 3: Hàng mẫu (giới hạn trần % mẫu/ngày)
 */
export function getPrepPriority(request: PrepRequest, todayIso?: string): number {
  const isOverdue = Boolean(todayIso && request.neededDate && request.neededDate < todayIso);
  if (request.urgent || request.type === 'AD_HOC' || isOverdue) return 0;
  if (request.type === 'SAN_XUAT') {
    return request.note?.startsWith('Bản Chốt') ? 1 : 2;
  }
  return 3;
}

/** Thứ tự chụp: hỗ trợ / đột xuất trước, rồi kế hoạch, mẫu sau cùng (kể cả mẫu khẩn). `supportIds`: phiếu kế hoạch hoặc mẫu đang được đề nghị hỗ trợ. */
export function shootTier(r: Pick<PrepRequest, 'id' | 'type'>, supportIds?: { has(id: string): boolean }): number {
  if (r.type === 'AD_HOC' || supportIds?.has(r.id)) return 0;
  return r.type === 'MAU' ? 2 : 1;
}

export function getVietnamDate(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

/** Giờ Việt Nam hiện tại, dạng "YYYY-MM-DDTHH:mm". */
export function getVietnamNow(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(at).replace(' ', 'T');
}
