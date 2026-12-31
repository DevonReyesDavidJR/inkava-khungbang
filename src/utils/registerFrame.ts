import type { PrepRequest, RegisterFrameRecord } from '../types/khungban';
import { requestSizeTag } from './scheduleGrouping';

/** Khóa mã hàng cho khung rập: chữ hoa, bỏ khoảng trắng. */
export const registerFrameKey = (ref: string) => ref.trim().toUpperCase().replace(/\s+/g, '');

/** Khóa khung rập của một bộ size; `size` là mã khung của bộ (vd. "318OV_G2_SIZE 2-3A"), bỏ trống là cả mã. */
export const registerSetKey = (ref: string, size = '') => [registerFrameKey(ref), registerFrameKey(size)].filter(Boolean).join('|');

/**
 * Mỗi bộ size cần 1 khung rập riêng; chưa ai chọn thì coi là chưa có.
 * Bản ghi cũ theo cả mã vẫn áp cho bộ size chưa chọn riêng.
 */
export function getRegisterFrame(list: RegisterFrameRecord[] | undefined, ref: string, size = ''): RegisterFrameRecord | null {
  const find = (id: string) => (list ?? []).find((r) => r.id === id);
  return find(registerSetKey(ref, size)) ?? find(registerFrameKey(ref)) ?? null;
}

export interface RegisterSet {
  ref: string;
  size: string;
  /** "2-3A"; trùng nhãn (cùng size ở hai loại máy) thì ghi cả mã khung. */
  label: string;
}

/** Các bộ size (mã + mã khung) của một nhóm phiếu, mỗi bộ cần 1 khung rập. */
export function registerSets(requests: Pick<PrepRequest, 'styleCode' | 'groupSize' | 'nhomSize' | 'sizes'>[]): RegisterSet[] {
  const sets = new Map<string, RegisterSet>();
  for (const r of requests) {
    const ref = r.styleCode.trim();
    const size = (r.groupSize ?? '').trim();
    if (ref) sets.set(registerSetKey(ref, size), { ref, size, label: requestSizeTag(r) || size });
  }
  const list = [...sets.values()];
  return list
    .map((s) => (list.some((x) => x !== s && x.ref === s.ref && x.label === s.label) ? { ...s, label: s.size } : s))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true }));
}

export function registerFrameLabel(rec: RegisterFrameRecord | null): string {
  if (!rec || rec.status === 'CHUA_CO') return 'Chưa có rập';
  if (rec.status === 'DA_CO') return 'Đã có rập';
  return rec.sharedWith ? `Dùng chung rập ${rec.sharedWith}` : 'Dùng chung rập';
}
