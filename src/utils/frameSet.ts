import { getMachineTechnology } from '../data/seedData';
import type { DisposalRequest, PrepRequest } from '../types/khungban';
import { stampIsoDate } from './demandScope';
import { isManualSample } from './sampleRequests';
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

/** Hai phiếu dùng chung bộ khung thật (chụp một lần là đủ cho cả hai). Size khác thì mã khung khác nên không chung. */
export function sharesFrameSet(a: PrepRequest, b: PrepRequest): boolean {
  // Mẫu nhập tay chưa có mã khung thật nên không đóng thay phiếu nào.
  if (isManualSample(a) || isManualSample(b)) return false;
  if (getMachineTechnology(a.machine) !== getMachineTechnology(b.machine)) return false;
  const noCodeA = isNoFrameCodeRequest(a);
  const noCodeB = isNoFrameCodeRequest(b);

  if (!noCodeA && !noCodeB) {
    const code = a.groupSize.trim().toUpperCase();
    // Mã dạng "GS<số>" chỉ là tên nhóm size, trùng nhau giữa các mã hàng không có nghĩa là chung khung.
    return Boolean(code) && code === b.groupSize.trim().toUpperCase() && (!/^GS\d/.test(code) || sameStyleAndTech(a, b));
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
