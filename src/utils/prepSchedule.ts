import type { PrepRequest } from '../types/khungban';

export interface PrepDayLoad {
  date: string;
  total: number;
  capacity: number;
  mau: number;
  sampleCap: number;
}

export interface PrepAssignment {
  requestId: string;
  date: string;
}

export function getPrepPriority(request: PrepRequest): number {
  if (request.urgent || request.type === 'AD_HOC') return 0;
  return request.type === 'SAN_XUAT' ? 1 : 2;
}

export function getVietnamDate(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function isPlanDate(value: string): boolean {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function suggestPrepSchedule(requests: PrepRequest[], loads: PrepDayLoad[], fromDate: string) {
  const days = loads.filter((day) => day.date >= fromDate).map((day) => ({ ...day }));
  days.sort((a, b) => a.date.localeCompare(b.date));

  const waiting = requests
    .filter((request) => request.status === 'CHO_XEP' && !request.orderCancelled)
    .sort((a, b) => getPrepPriority(a) - getPrepPriority(b) || a.neededDate.localeCompare(b.neededDate)
      || (a.neededTime || '24:00').localeCompare(b.neededTime || '24:00') || a.id.localeCompare(b.id));
  const requestCounts = new Map<string, number>();
  for (const request of requests) {
    requestCounts.set(request.id, (requestCounts.get(request.id) ?? 0) + 1);
  }

  const assignments: PrepAssignment[] = [];
  const unassigned: { requestId: string; styleCode: string; reason: string }[] = [];
  for (const request of waiting) {
    const rejection = (reason: string) => unassigned.push({ requestId: request.id, styleCode: request.styleCode, reason });
    if (requestCounts.get(request.id) !== 1) {
      rejection('Trùng mã phiếu, cần kiểm tra.');
      continue;
    }
    if (!request.artworkLocked || request.artworkChangedWarning) {
      rejection('Cần chốt hoặc kiểm tra lại artwork.');
      continue;
    }
    if (!isPlanDate(request.neededDate) || !Number.isInteger(request.framesCount) || request.framesCount < 1) {
      rejection('Cần bổ sung hạn cần khung hoặc số khung hợp lệ.');
      continue;
    }
    if (request.demandOrderId?.startsWith('API-') && request.productionDate === '2026-12-09' && request.neededDate === '2026-12-08') {
      rejection('Hạn cần khung được lấy từ dữ liệu mặc định cũ. Cần đối chiếu KHSX.');
      continue;
    }
    if (request.neededDate < fromDate) {
      rejection('Đã quá hạn cần khung.');
      continue;
    }

    // Chưa có giờ kết thúc của từng ca để bảo đảm hạn theo giờ trong cùng ngày.
    const eligibleDays = days.filter((day) => request.neededTime ? day.date < request.neededDate : day.date <= request.neededDate);
    const target = eligibleDays.find((day) => day.total + request.framesCount <= day.capacity
      && (request.type !== 'MAU' || day.mau + request.framesCount <= day.sampleCap));
    if (!target) {
      const reason = request.neededTime && eligibleDays.length === 0
        ? 'Có hạn theo giờ và không còn ngày trước hạn. Cần chọn ca thủ công.'
        : 'Không còn đủ năng lực trong các ngày trước hoặc đúng hạn.';
      rejection(reason);
      continue;
    }

    target.total += request.framesCount;
    if (request.type === 'MAU') target.mau += request.framesCount;
    assignments.push({ requestId: request.id, date: target.date });
  }

  return { assignments, unassigned, days };
}
