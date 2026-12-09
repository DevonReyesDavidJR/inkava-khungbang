import type { PrepRequest, ShiftType } from '../types/khungban';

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
  shift: ShiftType;
  tierLabel: string;
  reason: string;
}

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

function isPlanDate(value: string): boolean {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

/**
 * Computes optimal multi-day & shift-balanced schedule:
 * - Overdue & urgent frames are prioritized FIRST into today (Ca 1).
 * - Production "Bản Chốt" comes before "Book", and both come before "Mẫu".
 * - Within the same tier & date, frames are grouped by machine type to minimize setup switching.
 * - Each day's capacity is split ~60% Ca 1 (urgent / Bản Chốt) and ~40% Ca 2 (Book / Mẫu / overflow).
 * - Sample orders strictly respect the daily sampleCap (default 20% = 10 frames/day).
 */
export function suggestPrepSchedule(requests: PrepRequest[], loads: PrepDayLoad[], fromDate: string) {
  const days = loads
    .filter((day) => day.date >= fromDate)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => {
      // Estimate existing Ca 1 / Ca 2 distribution for already-scheduled requests
      const existingReqs = requests.filter(
        (r) => !r.orderCancelled && r.status !== 'CHO_XEP' && r.plannedDate === day.date
      );
      const ca1Used = existingReqs
        .filter((r) => r.plannedShift !== 'CA_2')
        .reduce((s, r) => s + r.framesCount, 0);
      const ca2Used = existingReqs
        .filter((r) => r.plannedShift === 'CA_2')
        .reduce((s, r) => s + r.framesCount, 0);
      const ca1Cap = Math.ceil(day.capacity * 0.6); // 50 -> 30, 60 -> 36
      return {
        ...day,
        ca1Used,
        ca2Used,
        ca1Cap,
      };
    });

  const waiting = requests
    .filter((request) => request.status === 'CHO_XEP' && !request.orderCancelled)
    .sort((a, b) => {
      const pA = getPrepPriority(a, fromDate);
      const pB = getPrepPriority(b, fromDate);
      if (pA !== pB) return pA - pB;
      const dateCmp = (a.neededDate || '9999-12-31').localeCompare(b.neededDate || '9999-12-31');
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (a.neededTime || '24:00').localeCompare(b.neededTime || '24:00');
      if (timeCmp !== 0) return timeCmp;
      const machCmp = (a.machine || '').localeCompare(b.machine || '');
      if (machCmp !== 0) return machCmp;
      return a.id.localeCompare(b.id);
    });

  const requestCounts = new Map<string, number>();
  for (const request of requests) {
    requestCounts.set(request.id, (requestCounts.get(request.id) ?? 0) + 1);
  }

  const assignments: PrepAssignment[] = [];
  const unassigned: { requestId: string; styleCode: string; reason: string }[] = [];

  for (const request of waiting) {
    const rejection = (reason: string) =>
      unassigned.push({ requestId: request.id, styleCode: request.styleCode, reason });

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

    const priority = getPrepPriority(request, fromDate);
    const tierLabel = getPrepTierLabel(priority);
    const isOverdue = request.neededDate < fromDate;

    // Overdue items: schedule on earliest available day starting from today (fromDate)
    // On-time items: prefer on or before neededDate; if full, allow spilling to earliest available day in the window
    const onTimeDays = isOverdue
      ? days
      : days.filter((day) => day.date <= request.neededDate);

    const fitsDay = (day: (typeof days)[number]) =>
      day.total + request.framesCount <= day.capacity &&
      (request.type !== 'MAU' || day.mau + request.framesCount <= day.sampleCap);

    let target = onTimeDays.find(fitsDay);
    let spilledAfterDue = false;

    if (!target && !isOverdue) {
      // Try spilling to earliest available day in the 5-day horizon so urgent/production work still gets queued cleanly
      const laterDays = days.filter((day) => day.date > request.neededDate);
      target = laterDays.find(fitsDay);
      if (target) spilledAfterDue = true;
    }

    if (!target) {
      const reason =
        request.type === 'MAU'
          ? 'Đã chạm hạn mức mẫu/ngày trong 5 ngày tới.'
          : 'Vượt năng lực 5 ngày (50 khung/ngày) - cân nhắc duyệt tăng ca (+10 khung/ngày).';
      rejection(reason);
      continue;
    }

    // Shift selection: Tier 0 & 1 prefer Ca 1 (up to ca1Cap); Tier 2 & 3 prefer Ca 2 if Ca 1 is busy
    const ca2Cap = target.capacity - target.ca1Cap;
    let chosenShift: ShiftType;
    if (priority <= 1) {
      chosenShift = target.ca1Used + request.framesCount <= target.ca1Cap ? 'CA_1' : 'CA_2';
    } else {
      chosenShift = target.ca2Used + request.framesCount <= ca2Cap ? 'CA_2' : 'CA_1';
    }

    target.total += request.framesCount;
    if (request.type === 'MAU') target.mau += request.framesCount;
    if (chosenShift === 'CA_1') target.ca1Used += request.framesCount;
    else target.ca2Used += request.framesCount;

    const reason = isOverdue
      ? 'Quá hạn cần - ưu tiên xếp sớm nhất'
      : spilledAfterDue
        ? 'Ngày hạn đã đầy - tự đẩy sang ngày trống gần nhất'
        : priority === 0
          ? 'Đột xuất / Khẩn - ưu tiên Ca 1'
          : priority === 1
            ? 'Bản Chốt - xếp trước hạn lên máy'
            : priority === 3
              ? 'Hàng mẫu - trong hạn mức mẫu/ngày'
              : 'Book - cân đối tải theo máy';

    assignments.push({
      requestId: request.id,
      date: target.date,
      shift: chosenShift,
      tierLabel,
      reason,
    });
  }

  return { assignments, unassigned, days };
}
