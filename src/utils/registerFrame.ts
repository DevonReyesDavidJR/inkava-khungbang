import type { RegisterFrameRecord } from '../types/khungban';

/** Khóa mã hàng cho khung rập: chữ hoa, bỏ khoảng trắng. */
export const registerFrameKey = (ref: string) => ref.trim().toUpperCase().replace(/\s+/g, '');

/** Mã chưa ai chọn thì coi là chưa có rập (cần chụp 1 khung rập). */
export function getRegisterFrame(list: RegisterFrameRecord[] | undefined, ref: string): RegisterFrameRecord | null {
  const id = registerFrameKey(ref);
  return (list ?? []).find((r) => r.id === id) ?? null;
}

export function registerFrameLabel(rec: RegisterFrameRecord | null): string {
  if (!rec || rec.status === 'CHUA_CO') return 'Chưa có rập';
  if (rec.status === 'DA_CO') return 'Đã có rập';
  return rec.sharedWith ? `Dùng chung rập ${rec.sharedWith}` : 'Dùng chung rập';
}
