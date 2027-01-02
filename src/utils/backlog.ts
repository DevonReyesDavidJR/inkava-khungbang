import { kehoachDueSince, sizeFamilyKey } from '../services/kehoachApi';
import type { PrepRequest } from '../types/khungban';
import { monthsAgoIso } from './demandScope';
import { isNoFrameCodeRequest, sameStyleAndTech } from './frameSet';

/** Phiếu Kế hoạch không còn xếp thì giữ trong danh sách tồn 1 tháng, tính theo ngày cần gốc trên Kế hoạch. */
const BACKLOG_MONTHS = 1;

const isKehoach = (r: PrepRequest) => r.id.startsWith('KCC-REQ:');

export const backlogSince = (r: PrepRequest) => (isKehoach(r) ? kehoachDueSince(r) : r.plannedDate || r.neededDate);

const withinWindow = (r: PrepRequest, today: string) => backlogSince(r) >= monthsAgoIso(today, BACKLOG_MONTHS);

const onMachine = (r: PrepRequest) => Boolean(r.kehoachDueDays || r.plannedDate || r.completedFrameIndices?.length);

const familyOf = (r: PrepRequest) => sizeFamilyKey(r.id.split(':')[1] ?? '', r.styleCode, r.kehoachSeason, r.groupSize);

/** Group size có size đã lên máy: các size còn lại được giữ theo, kể cả 0 pcs hay chưa có lịch. */
const familiesOnMachine = (list: PrepRequest[]) => new Set(list.filter(onMachine).map(familyOf).filter(Boolean));

const dueDays = (r: PrepRequest) => r.kehoachDueDays ?? { '': r.neededDate, ...r.kehoachColorDays };

/** Các phiếu cũ cần giữ khi API không trả về. Phiếu chưa chụp từng lên máy thì gắn nhãn "Kế hoạch không còn". */
export function retainMissingRequests(
  previous: PrepRequest[],
  incoming: PrepRequest[],
  completedIds: ReadonlySet<string>,
  isFullSync: boolean,
  today: string
): PrepRequest[] {
  const incomingIds = new Set(incoming.map((r) => r.id));
  const families = familiesOnMachine([...previous, ...incoming]);
  return previous.flatMap((r) => {
    if (incomingIds.has(r.id)) return [];
    if (!isFullSync || !isKehoach(r) || r.status === 'DA_XONG' || completedIds.has(r.id)) return [r];
    const started = Boolean(r.completedFrameIndices?.length);
    // Lệnh book chưa từng lên máy, hoặc phiếu đã hủy ngoài danh sách tồn: bỏ theo Kế hoạch như trước.
    if (!r.kehoachGone && (r.orderCancelled || !(onMachine(r) || families.has(familyOf(r))))) return [];
    // Phiếu tạm chưa có mã khung nay được bổ sung mã: phiếu mới thay, giữ cả hai sẽ đếm đôi.
    const replaced = isNoFrameCodeRequest(r) && !started && incoming.some((n) =>
      !isNoFrameCodeRequest(n) && sameStyleAndTech(n, r) && (!n.kehoachSeason || !r.kehoachSeason || n.kehoachSeason === r.kehoachSeason));
    if (replaced || !withinWindow(r, today)) return [];
    return [{ ...r, kehoachGone: true, kehoachDueDays: dueDays(r) }];
  });
}

/**
 * Đồng bộ bù: phiếu chưa chụp của các tuần trước mà hệ thống không còn bản ghi (vd. mất trước khi có luật giữ tồn).
 * Cùng điều kiện giữ tồn: size đó hoặc size cùng group từng có lịch máy, trong 1 tháng. Bỏ phiếu tạm chưa có mã khung.
 */
export function missedBacklogRequests(past: PrepRequest[], known: PrepRequest[], completedIds: ReadonlySet<string>, today: string): PrepRequest[] {
  const knownIds = new Set(known.map((r) => r.id));
  const families = familiesOnMachine([...past, ...known]);
  return past
    .filter((r) => !knownIds.has(r.id) && !completedIds.has(r.id) && r.status !== 'DA_XONG'
      && (r.kehoachDueDays || families.has(familyOf(r))) && !isNoFrameCodeRequest(r) && withinWindow(r, today))
    .map((r) => ({ ...r, kehoachDueDays: dueDays(r), kehoachGone: true }));
}

/** Gắn hoặc bỏ dấu tồn. `assignedIds` là các phiếu đang có trong lịch máy của API. */
export function withBacklogFlag(r: PrepRequest, lateIds: ReadonlySet<string>, assignedIds: ReadonlySet<string>, today: string): PrepRequest {
  if (!isKehoach(r)) return r;
  const overdue = r.status !== 'DA_XONG' && (r.kehoachGone || Boolean(r.kehoachDueDays && kehoachDueSince(r) < today));
  const late = lateIds.has(r.id) || overdue || Boolean(r.kehoachLate && !assignedIds.has(r.id));
  return late === Boolean(r.kehoachLate) ? r : { ...r, kehoachLate: late || undefined };
}

/** Phiếu tồn chưa chụp, tồn lâu nhất lên đầu. Phiếu Kế hoạch đang xếp luôn hiện; phiếu khác chỉ trong 1 tháng. */
export function backlogRequests(requests: PrepRequest[], today: string): PrepRequest[] {
  return requests
    .filter((r) => {
      if (r.status === 'DA_XONG' || r.orderCancelled) return false;
      if (isKehoach(r) && !r.kehoachGone) return Boolean(r.kehoachLate);
      return (r.kehoachGone || backlogSince(r) < today) && withinWindow(r, today);
    })
    .sort((a, b) => backlogSince(a).localeCompare(backlogSince(b)) || a.styleCode.localeCompare(b.styleCode) || a.groupSize.localeCompare(b.groupSize));
}
