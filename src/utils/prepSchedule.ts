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

export function getPrepTierLabel(priority: number): string {
  if (priority === 0) return 'Khẩn / Quá hạn';
  if (priority === 1) return 'SX · Bản Chốt';
  if (priority === 2) return 'SX · Book';
  return 'Hàng mẫu';
}

export function getVietnamDate(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}
