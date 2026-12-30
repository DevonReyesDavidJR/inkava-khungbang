import { getMachineTechnology } from '../data/seedData';
import type { PrepRequest } from '../types/khungban';
import { isManualSample } from './sampleRequests';
import { normalizeStyleKey } from './screenRoomTick';

export function isNoFrameCodeRequest(r: Pick<PrepRequest, 'kehoachNoFrameCode' | 'groupSize'>): boolean {
  return Boolean(r.kehoachNoFrameCode) || r.groupSize.trim().toUpperCase() === 'KHÔNG CÓ MÃ KHUNG';
}

export function sameStyleAndTech(a: PrepRequest, b: PrepRequest): boolean {
  const style = normalizeStyleKey(a.styleCode);
  return Boolean(style) && style === normalizeStyleKey(b.styleCode) && getMachineTechnology(a.machine) === getMachineTechnology(b.machine);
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
    const note = (from.note ?? '').toUpperCase();
    const style = normalizeStyleKey(to.styleCode);
    // Cùng mã hàng mà một bên đã có mã khung thì không đóng thay: chưa biết phiếu kia là size nào.
    return Boolean(style) && !sameStyleAndTech(from, to) && note.includes('CHUNG KHUNG:') && note.includes(style);
  };
  return notesShare(a, b) || notesShare(b, a);
}
