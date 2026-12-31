import type { AuditLogEntry } from '../types/khungban';

/** Việc app tự ghi dưới tên người đang mở máy, không phải việc người đó làm. */
const isAutoLog = (log: AuditLogEntry) =>
  log.action === 'Đối chiếu tích xanh Phòng Bảng' ||
  log.action === 'Tự xác nhận chụp ngoài kế hoạch' ||
  (log.action === 'Nhập Kế hoạch Mẫu' && log.detail.includes('từ API Phát Triển Mẫu'));

/** Việc một tài khoản đã lưu trong ngày (dd/mm/yyyy), mới nhất trước. */
export const workOfDay = (logs: AuditLogEntry[], username: string, day: string) =>
  logs.filter((log) => log.timestamp.startsWith(day) && log.actor.endsWith(`(@${username})`) && !isAutoLog(log));
