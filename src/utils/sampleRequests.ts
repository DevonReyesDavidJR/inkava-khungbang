import { getMachineTechnology } from '../data/seedData';
import type { PrepRequest } from '../types/khungban';
import { styleKey } from './demandScope';

/** Đề nghị mẫu Phòng Mẫu nhập tay. */
export interface SampleDraft {
  styleCode: string;
  customer: string;
  print: string;
  technology: string;
  size: string;
  frames: number;
  neededDate: string;
  neededTime: string;
  urgent: boolean;
  note: string;
}
export type SampleField = keyof SampleDraft;

export const MAX_SAMPLE_FRAMES = 50;

/** Id quyết định phiếu nào Phòng Mẫu được sửa; server kiểm cùng tiền tố (server/sampleGuard.mjs). */
export const isManualSample = (r: Pick<PrepRequest, 'id'>) => r.id.startsWith('MAU-TAY-');

/** Còn sửa hoặc rút được: nhập tay và chưa khung nào được tích. */
export const canChangeSample = (r: PrepRequest) =>
  isManualSample(r) && r.status !== 'DA_XONG' && !r.completedFrameIndices?.length;

/** Lỗi theo từng ô. `now` dạng YYYY-MM-DDTHH:mm. */
export function sampleProblems(d: SampleDraft, requests: PrepRequest[], now: string, editingId?: string): Partial<Record<SampleField, string>> {
  const out: Partial<Record<SampleField, string>> = {};
  if (!d.styleCode.trim()) out.styleCode = 'Nhập mã mẫu.';
  if (!d.customer.trim()) out.customer = 'Nhập khách hàng.';
  if (!d.print.trim()) out.print = 'Nhập hình in.';
  if (!d.technology) out.technology = 'Chọn công nghệ.';
  if (!Number.isInteger(d.frames) || d.frames < 1 || d.frames > MAX_SAMPLE_FRAMES) out.frames = `Nhập số khung từ 1 đến ${MAX_SAMPLE_FRAMES}.`;
  if (!d.neededDate) out.neededDate = 'Chọn ngày cần.';
  else if (d.neededDate < now.slice(0, 10)) out.neededDate = 'Ngày này đã qua, chọn từ hôm nay trở đi.';
  else if (d.neededTime && `${d.neededDate}T${d.neededTime}` <= now) out.neededTime = 'Giờ này đã qua, chọn giờ khác.';
  if (!out.styleCode) {
    const twin = requests.find((r) =>
      r.type === 'MAU' && r.id !== editingId && r.status !== 'DA_XONG' && !r.orderCancelled && r.neededDate === d.neededDate
      && styleKey(r.styleCode) === styleKey(d.styleCode) && styleKey(r.customer) === styleKey(d.customer)
      && getMachineTechnology(r.machine) === getMachineTechnology(d.technology));
    if (twin) out.styleCode = `Đã có đề nghị này của ${twin.createdBy}, Phòng Bảng chưa chụp xong.`;
  }
  return out;
}

export function buildSampleRequest(d: SampleDraft, meta: { id: string; by: string; at: string }): PrepRequest {
  const styleCode = d.styleCode.trim();
  const customer = d.customer.trim();
  const print = d.print.trim();
  const size = d.size.trim();
  return {
    id: meta.id,
    styleCode,
    poNumber: `MẪU-${customer.slice(0, 3).toUpperCase()}`,
    customer,
    artworkCode: print,
    machine: d.technology,
    type: 'MAU',
    // Kèm mã mẫu: size trơn như "S" trùng giữa các mẫu và sẽ bị coi là chung khung.
    groupSize: size ? `${styleCode} SIZE ${size}` : styleCode,
    sizes: size ? [size] : undefined,
    selectedLayers: d.frames === 1 ? [print] : Array.from({ length: d.frames }, (_, i) => `${print} · Khung ${i + 1}/${d.frames}`),
    framesCount: d.frames,
    productionDate: d.neededDate,
    neededDate: d.neededDate,
    neededTime: d.neededTime || undefined,
    urgent: d.urgent,
    note: d.note.trim() || undefined,
    status: 'DA_XEP',
    plannedDate: d.neededDate,
    plannedShift: 'CA_1',
    createdBy: meta.by,
    createdAt: meta.at,
    artworkLocked: true,
  };
}

export const draftFromSample = (r: PrepRequest): SampleDraft => ({
  styleCode: r.styleCode,
  customer: r.customer,
  print: r.artworkCode,
  technology: r.machine,
  size: r.sizes?.[0] ?? '',
  frames: r.framesCount,
  neededDate: r.neededDate,
  neededTime: r.neededTime ?? '',
  urgent: r.urgent,
  note: r.note ?? '',
});

/** Danh sách phiếu sau khi gửi hoặc sửa; null khi còn lỗi hoặc phiếu không còn sửa được. */
export function applySampleDraft(requests: PrepRequest[], draft: SampleDraft, meta: { id: string; by: string; at: string }, now: string, editingId?: string): PrepRequest[] | null {
  if (Object.keys(sampleProblems(draft, requests, now, editingId)).length) return null;
  if (!editingId) return [buildSampleRequest(draft, meta), ...requests];
  const old = requests.find((r) => r.id === editingId);
  if (!old || !canChangeSample(old)) return null;
  const next = { ...old, ...buildSampleRequest(draft, { id: old.id, by: old.createdBy, at: old.createdAt }) };
  return requests.map((r) => (r.id === editingId ? next : r));
}
