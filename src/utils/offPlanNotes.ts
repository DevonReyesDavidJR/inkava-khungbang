import { addIsoDays } from '../data/seedData';
import type { OffPlanNote, PrepRequest } from '../types/khungban';

export const OFF_PLAN_REASONS = ['Chụp lại khung hỏng', 'Làm gấp', 'Hỗ trợ', 'Chụp bù mã tồn', 'Hình in mẫu', 'Kế hoạch thiếu mã', 'Khác'];
const KEEP_DAYS = 180;

/** Vì sao phiếu đã chụp là ngoài kế hoạch, kèm ghi chú đã có sẵn trên phiếu. `partial`: chỉ vài khung thêm tay là ngoài kế hoạch. Null: trong kế hoạch. */
export function offPlanInfo(r: PrepRequest): { why: string; note: string; partial?: boolean } | null {
  if (r.type === 'AD_HOC') return { why: 'Phiếu báo khẩn, không nằm trong kế hoạch', note: [r.adHocReason, r.note].filter(Boolean).join('. ') };
  if (r.kehoachGone) return { why: 'Kế hoạch không còn mã này lúc chụp', note: 'Chụp bù mã tồn từ kế hoạch trước' };
  const extras = r.extraShotFrames ?? [];
  if (extras.length === 0) return null;
  return {
    partial: true,
    why: `Có ${extras.length} khung ngoài kế hoạch: ${extras.map((f) => f.code).join(', ')}`,
    note: extras.every((f) => f.note) ? extras.map((f) => `${f.code}: ${f.note}`).join('; ') : '',
  };
}

export function offPlanNoteProblem(reason: string, note: string): string | null {
  if (!OFF_PLAN_REASONS.includes(reason)) return 'Chọn lý do chụp.';
  return reason === 'Khác' && !note.trim() ? 'Ghi rõ lý do ở phần ghi chú.' : null;
}

/** Ghi hoặc sửa ghi chú; bỏ bản cũ hơn 180 ngày. */
export function saveOffPlanNotes(list: OffPlanNote[] | undefined, notes: OffPlanNote[], today: string): OffPlanNote[] {
  const ids = new Set(notes.map((n) => n.id));
  const keepFrom = addIsoDays(today, -KEEP_DAYS);
  return [...(list ?? []).filter((n) => !ids.has(n.id) && n.day >= keepFrom), ...notes];
}
