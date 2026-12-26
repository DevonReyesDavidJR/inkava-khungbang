import type { ErrorReport, ErrorReportKind } from '../types/khungban';
import { monthsAgoIso } from './demandScope';
import { registerFrameKey } from './registerFrame';

export const CODE_KINDS: ErrorReportKind[] = ['SAI_MA', 'SAI_SO_KHUNG', 'SAI_SIZE', 'SAI_NGAY', 'KHAC'];
export const DAY_KINDS: ErrorReportKind[] = ['THIEU_MA', 'THUA_MA', 'LECH_NGAY', 'KHAC'];
export const KIND_LABEL: Record<ErrorReportKind, string> = {
  SAI_MA: 'Sai mã', SAI_SO_KHUNG: 'Sai số khung', SAI_SIZE: 'Sai size', SAI_NGAY: 'Sai ngày',
  THIEU_MA: 'Thiếu mã', THUA_MA: 'Thừa mã', LECH_NGAY: 'Lệch ngày', KHAC: 'Lỗi khác',
};
export const SIDE_LABEL: Record<ErrorReport['side'], string> = { KE_HOACH: 'Kế hoạch', PHONG_BAN: 'Phòng Bảng' };

export type ErrorReportDraft = Pick<ErrorReport, 'scope' | 'day' | 'refs' | 'kind' | 'side' | 'frameCode' | 'shownFrames' | 'correctFrames' | 'note'>;

/** Các mã gõ trong một ô, cách nhau bằng dấu phẩy, chấm phẩy hoặc xuống dòng; mã trùng chỉ giữ một. */
export function parseRefs(text: string): string[] {
  const byKey = new Map<string, string>();
  for (const ref of text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) if (!byKey.has(registerFrameKey(ref))) byKey.set(registerFrameKey(ref), ref);
  return [...byKey.values()];
}

/** Câu báo thiếu thông tin, hoặc null khi gửi được. */
export function errorReportProblem(d: Partial<ErrorReportDraft>): string | null {
  if (!d.kind) return 'Chọn loại lỗi.';
  if (d.kind !== 'KHAC' && !d.refs?.length) return 'Nhập mã hàng bị lỗi.';
  if (d.kind === 'SAI_SO_KHUNG') {
    if (!Number.isInteger(d.correctFrames) || d.correctFrames! < 0) return 'Nhập số khung đúng.';
    if (d.correctFrames === d.shownFrames) return 'Số khung đúng đang trùng với số app hiện.';
  }
  if (!d.side) return 'Chọn sai bên nào.';
  if (d.kind === 'KHAC' && !d.note?.trim()) return 'Ghi rõ lỗi ở phần ghi chú.';
  return null;
}

/** Lỗi đã sửa giữ 1 tháng rồi bỏ, lỗi chưa sửa giữ mãi. */
export const pruneErrorReports = (list: ErrorReport[], today: string) =>
  list.filter((r) => !r.resolvedDay || r.resolvedDay >= monthsAgoIso(today, 1));

export function setErrorReportResolved(list: ErrorReport[], id: string, done: { by: string; at: string; day: string } | null): ErrorReport[] {
  return list.map((r) => (r.id === id ? { ...r, resolvedBy: done?.by, resolvedAt: done?.at, resolvedDay: done?.day } : r));
}

export const openErrorReports = (list: ErrorReport[] | undefined) => (list ?? []).filter((r) => !r.resolvedDay);

export function errorReportsForCodes(list: ErrorReport[] | undefined, codes: string[]): ErrorReport[] {
  const keys = new Set(codes.map(registerFrameKey));
  return openErrorReports(list).filter((r) => r.refs.some((ref) => keys.has(registerFrameKey(ref))));
}

/** "Sai số khung: app 30, đúng 18, bên Kế hoạch" */
export function errorReportText(r: ErrorReportDraft): string {
  const count = r.kind === 'SAI_SO_KHUNG' ? `: ${r.frameCode ? `${r.frameCode}, ` : ''}app ${r.shownFrames}, đúng ${r.correctFrames}` : '';
  return `${KIND_LABEL[r.kind]}${count}, bên ${SIDE_LABEL[r.side]}`;
}
