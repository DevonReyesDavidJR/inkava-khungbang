import { getMachineTechnology } from '../data/seedData';
import { physicalFrameKey } from '../services/kehoachApi';
import type { DemandOrder, DisposalRequest, PrepRequest, VerifiedFrameRecord } from '../types/khungban';
import { monthsAgoIso, stampIsoDate, verifiedFrameKey } from './demandScope';
import { normalizeStyleKey } from './screenRoomTick';

export function isNoFrameCodeRequest(r: Pick<PrepRequest, 'kehoachNoFrameCode' | 'groupSize'>): boolean {
  return Boolean(r.kehoachNoFrameCode) || r.groupSize.trim().toUpperCase() === 'KHÔNG CÓ MÃ KHUNG';
}

export function sameStyleAndTech(a: PrepRequest, b: PrepRequest): boolean {
  const style = normalizeStyleKey(a.styleCode);
  return Boolean(style) && style === normalizeStyleKey(b.styleCode) && getMachineTechnology(a.machine) === getMachineTechnology(b.machine);
}

const stampOrder = (stamp = '') => `${stampIsoDate(stamp)} ${stamp.match(/\d{1,2}:\d{2}/)?.[0].padStart(5, '0') ?? ''}`;

/**
 * Lần gỡ bản xảy ra sau khi phiếu này chụp xong: bộ khung đó không còn. Chỉ tính khung còn tốt bị hủy hẳn;
 * khung hỏng luôn có phiếu chụp thay riêng.
 */
export function strippedAfterShot(r: PrepRequest, disposals: DisposalRequest[]): DisposalRequest | undefined {
  if (r.status !== 'DA_XONG') return undefined;
  const code = r.groupSize.trim().toUpperCase();
  return disposals.find((d) =>
    d.status === 'DA_HUY' && d.condition === 'OK' && Boolean(d.executedAt) && d.groupSize.trim().toUpperCase() === code
    && (normalizeStyleKey(d.styleCode) === normalizeStyleKey(r.styleCode) || !(isNoFrameCodeRequest(r) || /^GS\d/.test(code)))
    && (!d.machineTech || getMachineTechnology(d.machineTech) === getMachineTechnology(r.machine))
    && stampOrder(r.completedAt) < stampOrder(d.executedAt));
}

/** Kế hoạch cần lại bộ khung đã gỡ bản: mở phiếu, tích tay để dòng xanh của lần chụp cũ không đóng lại. */
export function reopenStripped(r: PrepRequest, disposals: DisposalRequest[]): PrepRequest {
  const stripped = strippedAfterShot(r, disposals);
  if (!stripped) return r;
  return {
    ...r, status: r.plannedDate ? 'DA_XEP' : 'CHO_XEP', completedFrameIndices: [], completedAt: undefined, completedBy: undefined,
    mergedFrameCodes: undefined, sharedColors: undefined, partialNote: undefined, screenTickManual: true,
    screenTickNote: `Khung cũ đã gỡ bản ${stripped.executedAt!.split(' ')[0]}, phải chụp mới`,
  };
}

/** Thông số bộ khung (film, lụa, tiêu chuẩn chụp, độ dày); '' khi Kế hoạch chưa có chi tiết từng khung. */
export const frameStandard = (r: Pick<PrepRequest, 'frameApprovalKeys'>) =>
  [...new Set((r.frameApprovalKeys ?? []).map((key) => physicalFrameKey(key) ?? ''))].filter(Boolean).sort().join(';');

/** Hai phiếu dùng chung bộ khung thật (chụp một lần là đủ cho cả hai). Size khác thì mã khung khác nên không chung. */
export function sharesFrameSet(a: PrepRequest, b: PrepRequest): boolean {
  // Mẫu chưa có mã khung thật (ô đó ghi tên hình in) nên không đóng thay phiếu nào.
  if (a.type === 'MAU' || b.type === 'MAU') return false;
  if (getMachineTechnology(a.machine) !== getMachineTechnology(b.machine)) return false;
  const noCodeA = isNoFrameCodeRequest(a);
  const noCodeB = isNoFrameCodeRequest(b);

  if (!noCodeA && !noCodeB) {
    const code = a.groupSize.trim().toUpperCase();
    if (!code || code !== b.groupSize.trim().toUpperCase()) return false;
    const specA = frameStandard(a);
    const specB = frameStandard(b);
    // Phòng Bảng: chung mã khung mà khác tiêu chuẩn thì chụp bộ khác.
    if (specA && specB && specA !== specB) return false;
    // Mã dạng "GS<số>" chỉ là tên nhóm size, trùng nhau giữa các mã hàng không có nghĩa là chung khung.
    return !/^GS\d/.test(code) || sameStyleAndTech(a, b);
  }
  // Chưa có mã khung thì mỗi mùa một phiếu: khác mùa không đóng thay nhau.
  if (noCodeA && noCodeB && sameStyleAndTech(a, b)) {
    return !a.kehoachSeason || !b.kehoachSeason || a.kehoachSeason === b.kehoachSeason;
  }

  const notesShare = (from: PrepRequest, to: PrepRequest) => {
    const listed = (from.note ?? '').match(/Chung khung:([^·]*)/i)?.[1].split(',') ?? [];
    const style = normalizeStyleKey(to.styleCode);
    // Cùng mã hàng mà một bên đã có mã khung thì không đóng thay: chưa biết phiếu kia là size nào.
    return Boolean(style) && !sameStyleAndTech(from, to) && listed.some((ref) => normalizeStyleKey(ref) === style);
  };
  return notesShare(a, b) || notesShare(b, a);
}

/** Câu từng ghi cho đơn trước tuần này dù chưa ai kiểm kho. */
const ASSUMED_BY = 'Đã xác nhận trước tuần này';
const AUTO_SHARED = '(dùng chung bộ khung ';

/**
 * Bỏ các xác nhận app từng tự đoán: kho khung và lệnh ghi theo đơn cũ chưa ai kiểm, và phiếu (cần trong 1 tháng)
 * tự xong nhờ mã hàng khác chung mã khung. Người bấm xác nhận thì giữ.
 */
export function dropAssumedConfirmations(
  state: { requests: PrepRequest[]; demands: DemandOrder[]; verifiedFrames?: VerifiedFrameRecord[] },
  today: string
): { requests: PrepRequest[]; demands: DemandOrder[]; verifiedFrames: VerifiedFrameRecord[] | undefined } {
  const from = monthsAgoIso(today, 1);
  const reopened = new Set<string>();
  const requests = state.requests.map((r) => {
    const by = r.completedBy ?? '';
    const at = by.lastIndexOf(AUTO_SHARED);
    if (r.status !== 'DA_XONG' || r.orderCancelled || at < 0 || r.neededDate < from) return r;
    if (normalizeStyleKey(by.slice(at + AUTO_SHARED.length, -1)) === normalizeStyleKey(r.styleCode)) return r;
    const key = verifiedFrameKey(r.styleCode, r.machine, r.groupSize);
    if (key) reopened.add(key);
    return { ...r, status: r.plannedDate ? ('DA_XEP' as const) : ('CHO_XEP' as const), completedFrameIndices: [], completedAt: undefined, completedBy: undefined };
  });
  const assumed = (by: string | undefined, key: string | null) =>
    by === ASSUMED_BY || Boolean(key && reopened.has(key) && by?.includes(AUTO_SHARED));
  const demands = state.demands.map((d) => {
    const groupSizes = d.groupSizes.map((g) =>
      g.inspectionStatus === 'DU_KHUNG' && assumed(g.inspectedBy, verifiedFrameKey(d.styleCode, d.machine, g.groupSize))
        ? { ...g, inspectionStatus: 'CHUA_KIEM' as const, inspectedAt: undefined, inspectedBy: undefined, inspectionNote: undefined }
        : g);
    return groupSizes.some((g, i) => g !== d.groupSizes[i]) ? { ...d, groupSizes } : d;
  });
  return { requests, demands, verifiedFrames: state.verifiedFrames?.filter((v) => !assumed(v.verifiedBy, v.id)) };
}
