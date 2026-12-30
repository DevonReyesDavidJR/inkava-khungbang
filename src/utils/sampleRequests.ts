import { getMachineTechnology } from '../data/seedData';
import type { PrepRequest, SampleLine } from '../types/khungban';
import { styleKey } from './demandScope';

/** Đề nghị mẫu Phòng Mẫu nhập tay: phần chung và các dòng khung, theo các cột của sheet Mẫu. */
export interface SampleDraft {
  styleCode: string;
  customer: string;
  season: string;
  technology: string;
  neededDate: string;
  neededTime: string;
  urgent: boolean;
  reshoot: string;
  lines: SampleLine[];
}

/** App tự ghi: người đề nghị theo tài khoản, ngày giờ đề nghị theo hệ thống. */
interface SampleMeta { id: string; by: string; at: string; requester: string }

export const MAX_SAMPLE_FRAMES = 50;

/** Id quyết định phiếu nào Phòng Mẫu được sửa; server kiểm cùng tiền tố (server/sampleGuard.mjs). */
export const isManualSample = (r: Pick<PrepRequest, 'id'>) => r.id.startsWith('MAU-TAY-');

/** Còn sửa hoặc rút được: nhập tay và chưa khung nào được tích. */
export const canChangeSample = (r: PrepRequest) =>
  isManualSample(r) && r.status !== 'DA_XONG' && !r.completedFrameIndices?.length;

/** Nhãn từng khung của một dòng sheet Mẫu. */
export function sampleLineLabels(l: SampleLine): string[] {
  const desc = [l.film && `Film ${l.film}`, l.frameSize && `Khung ${l.frameSize}`, l.mesh && `Lụa ${l.mesh}`, l.standard && `TC ${l.standard}`, l.thickness].filter(Boolean).join(' · ') || 'Khung mẫu';
  return l.frames === 1 ? [desc] : Array.from({ length: l.frames }, (_, i) => `${desc} (#${i + 1}/${l.frames})`);
}

/** Lỗi theo từng ô; ô của dòng khung có khóa `lines.<dòng>.<ô>`. `now` dạng YYYY-MM-DDTHH:mm. */
export function sampleProblems(d: SampleDraft, requests: PrepRequest[], now: string, editingId?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!d.styleCode.trim()) out.styleCode = 'Nhập ref.';
  if (!d.customer.trim()) out.customer = 'Nhập khách hàng.';
  if (!d.technology) out.technology = 'Chọn công nghệ.';
  if (!d.neededDate) out.neededDate = 'Chọn ngày cần khung.';
  else if (d.neededDate < now.slice(0, 10)) out.neededDate = 'Ngày này đã qua, chọn từ hôm nay trở đi.';
  if (!d.neededTime) out.neededTime = 'Chọn khung giờ.';
  else if (!out.neededDate && `${d.neededDate}T${d.neededTime}` <= now) out.neededTime = 'Giờ này đã qua, chọn giờ khác.';
  let total = 0;
  d.lines.forEach((l, i) => {
    if (!Number.isInteger(l.frames) || l.frames < 1) out[`lines.${i}.frames`] = 'Nhập số khung.';
    else if ((total += l.frames) > MAX_SAMPLE_FRAMES) out[`lines.${i}.frames`] = `Một đề nghị tối đa ${MAX_SAMPLE_FRAMES} khung.`;
    if (!l.frameSize.trim()) out[`lines.${i}.frameSize`] = 'Nhập kích thước.';
    if (!l.film.trim()) out[`lines.${i}.film`] = 'Nhập film.';
  });
  if (!out.styleCode) {
    const twin = requests.find((r) =>
      r.type === 'MAU' && r.id !== editingId && r.status !== 'DA_XONG' && !r.orderCancelled && r.neededDate === d.neededDate
      && styleKey(r.styleCode) === styleKey(d.styleCode) && styleKey(r.customer) === styleKey(d.customer)
      && getMachineTechnology(r.machine) === getMachineTechnology(d.technology));
    if (twin) out.styleCode = `Đã có đề nghị này của ${twin.sampleSheet?.requester || twin.createdBy}, Phòng Bảng chưa chụp xong.`;
  }
  return out;
}

export function buildSampleRequest(d: SampleDraft, meta: SampleMeta): PrepRequest {
  const lines = d.lines.map((l) => ({
    detail: l.detail.trim(), frames: l.frames, frameSize: l.frameSize.trim(), film: l.film.trim(),
    mesh: l.mesh.trim(), standard: l.standard.trim(), thickness: l.thickness.trim(), note: l.note.trim(),
  }));
  const styleCode = d.styleCode.trim();
  const customer = d.customer.trim();
  const season = d.season.trim();
  const reshoot = d.reshoot.trim();
  const detail = lines.find((l) => l.detail)?.detail ?? '';
  const selectedLayers = lines.flatMap(sampleLineLabels);
  return {
    id: meta.id,
    styleCode,
    poNumber: `MẪU-${customer.slice(0, 3).toUpperCase()}`,
    customer,
    artworkCode: detail || lines[0].film,
    machine: d.technology,
    type: 'MAU',
    groupSize: detail.slice(0, 36) || 'Mẫu PTM',
    selectedLayers,
    framesCount: selectedLayers.length,
    productionDate: d.neededDate,
    neededDate: d.neededDate,
    neededTime: d.neededTime,
    urgent: d.urgent,
    note: [...new Set(lines.map((l) => l.note)), reshoot && `Chụp lại: ${reshoot}`, season && `Mùa: ${season}`].filter(Boolean).join(' | ') || undefined,
    status: 'DA_XEP',
    plannedDate: d.neededDate,
    plannedShift: 'CA_1',
    createdBy: meta.by,
    createdAt: meta.at,
    artworkLocked: true,
    sampleSheet: { requestedAt: meta.at, season, requester: meta.requester, reshoot, lines },
  };
}

export const draftFromSample = (r: PrepRequest): SampleDraft => ({
  styleCode: r.styleCode,
  customer: r.customer,
  season: r.sampleSheet?.season ?? '',
  technology: r.machine,
  neededDate: r.neededDate,
  neededTime: r.neededTime ?? '',
  urgent: r.urgent,
  reshoot: r.sampleSheet?.reshoot ?? '',
  lines: sampleLines(r),
});

const sampleLines = (r: PrepRequest): SampleLine[] => {
  const lines = r.sampleSheet?.lines ?? [];
  if (lines.reduce((s, l) => s + l.frames, 0) === r.framesCount) return lines;
  // Phiếu nạp trước khi lưu chi tiết từng dòng: nhãn khung đã gồm film, kích thước, lụa.
  return r.selectedLayers.map((film) => ({ detail: '', frames: 1, frameSize: '', film: film.replace(/^Film /, ''), mesh: '', standard: '', thickness: '', note: '' }));
};

/** Các dòng của phiếu như trong sheet Mẫu, kèm số khung đã chụp của từng dòng. */
export function sampleRows(r: PrepRequest): Array<SampleLine & { done: number }> {
  const shot = new Set(r.completedFrameIndices ?? []);
  let at = 0;
  return sampleLines(r).map((l) => {
    const from = at;
    at += l.frames;
    return { ...l, done: r.status === 'DA_XONG' ? l.frames : Array.from({ length: l.frames }, (_, i) => from + i).filter((i) => shot.has(i)).length };
  });
}

export type SampleState = 'CHUA' | 'DANG' | 'XONG';
export const sampleState = (r: PrepRequest): SampleState =>
  r.status === 'DA_XONG' ? 'XONG' : r.completedFrameIndices?.length ? 'DANG' : 'CHUA';

/** Danh sách phiếu sau khi gửi hoặc sửa; null khi còn lỗi hoặc phiếu không còn sửa được. */
export function applySampleDraft(requests: PrepRequest[], draft: SampleDraft, meta: SampleMeta, now: string, editingId?: string): PrepRequest[] | null {
  if (!draft.lines.length || Object.keys(sampleProblems(draft, requests, now, editingId)).length) return null;
  if (!editingId) return [buildSampleRequest(draft, meta), ...requests];
  const old = requests.find((r) => r.id === editingId);
  if (!old || !canChangeSample(old)) return null;
  const next = { ...old, ...buildSampleRequest(draft, { id: old.id, by: old.createdBy, at: old.createdAt, requester: old.sampleSheet?.requester ?? old.createdBy }) };
  return requests.map((r) => (r.id === editingId ? next : r));
}

