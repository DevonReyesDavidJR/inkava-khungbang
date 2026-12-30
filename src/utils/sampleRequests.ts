import { getMachineTechnology } from '../data/seedData';
import type { PrepRequest, SampleLine, SampleSheet } from '../types/khungban';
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

/** Còn sửa được: chưa khung nào được tích, kể cả phiếu nạp từ file Mẫu. */
export const canChangeSample = (r: PrepRequest) =>
  r.type === 'MAU' && !r.orderCancelled && r.status === 'DA_XEP' && !r.completedFrameIndices?.length;

/** Rút: chỉ phiếu nhập tay, vì phiếu từ file sẽ được nạp lại. */
export const canWithdrawSample = (r: PrepRequest) => isManualSample(r) && canChangeSample(r);

const keyText = (value: string) => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

/** Khóa gom các dòng file Mẫu thành một phiếu: mỗi hình in một phiếu. Bỏ `detail` thì là khóa chung cho mọi hình in của ref. */
export const sampleGroupKey = (ref: string, customer: string, date: string, machine: string, detail?: string) =>
  JSON.stringify([ref, customer, date, machine, ...(detail === undefined ? [] : [detail])].map(keyText));

/** Chia vị trí các dòng theo hình in; ô chi tiết trống thì theo dòng ngay trên. */
function linesByDetail(lines: SampleLine[]): number[][] {
  const groups = new Map<string, number[]>();
  let detail = '';
  lines.forEach((l, i) => {
    detail = keyText(l.detail) || detail;
    groups.set(detail, [...(groups.get(detail) ?? []), i]);
  });
  return [...groups.values()];
}
/** Các dòng khung chia theo từng hình in, mỗi phần là một phiếu. */
export const splitSampleLines = (lines: SampleLine[]): SampleLine[][] => linesByDetail(lines).map((g) => g.map((i) => lines[i]));

/** Hình in của phiếu, trống nếu không ghi. */
export const sampleDetail = (r: PrepRequest) => sampleSheetOf(r).lines[0]?.detail ?? '';

/** Tách phiếu gộp nhiều hình in; khung đã chụp đi theo đúng vị trí. Các phần giữ nguyên id cũ, nơi gọi tự đặt. */
export function splitSample(r: PrepRequest, lines: SampleLine[]): PrepRequest[] {
  const sheet = sampleSheetOf(r);
  const shot = new Set(r.status === 'DA_XONG' ? r.selectedLayers.map((_, i) => i) : r.completedFrameIndices);
  const starts = lines.map((_, i) => lines.slice(0, i).reduce((s, l) => s + l.frames, 0));
  return linesByDetail(lines).map((group) => {
    const frames = group.flatMap((g) => Array.from({ length: lines[g].frames }, (_, k) => starts[g] + k));
    const done = frames.flatMap((at, i) => (shot.has(at) ? [i] : []));
    const { detail, film } = lines[group[0]];
    return {
      ...r,
      artworkCode: detail || film || 'Hình in mẫu',
      groupSize: detail.slice(0, 36) || 'Mẫu PTM',
      selectedLayers: frames.map((at) => r.selectedLayers[at]),
      framesCount: frames.length,
      completedFrameIndices: done.length ? done : undefined,
      status: done.length === frames.length ? 'DA_XONG' : r.status === 'DA_XONG' ? 'DA_XEP' : r.status,
      sampleSheet: { ...sheet, lines: group.map((g) => lines[g]) },
    };
  });
}

/** Nhãn từng khung của một dòng sheet Mẫu. */
export function sampleLineLabels(l: SampleLine): string[] {
  const desc = [l.film && `Film ${l.film}`, l.frameSize && `Khung ${l.frameSize}`, l.mesh && `Lụa ${l.mesh}`, l.standard && `TC ${l.standard}`, l.thickness].filter(Boolean).join(' · ') || 'Khung mẫu';
  return l.frames === 1 ? [desc] : Array.from({ length: l.frames }, (_, i) => `${desc} (#${i + 1}/${l.frames})`);
}

/** Lỗi theo từng ô; ô của dòng khung có khóa `lines.<dòng>.<ô>`. `now` dạng YYYY-MM-DDTHH:mm. */
export function sampleProblems(d: SampleDraft, requests: PrepRequest[], now: string, editingId?: string): Record<string, string> {
  const out: Record<string, string> = {};
  // Mẫu đã trễ: sửa thông tin khác thì không bắt dời ngày.
  const old = requests.find((r) => r.id === editingId);
  const sameTime = old && old.neededDate === d.neededDate && clock(old.neededTime) === d.neededTime;
  if (!d.styleCode.trim()) out.styleCode = 'Nhập ref.';
  if (!d.customer.trim()) out.customer = 'Nhập khách hàng.';
  if (!d.technology) out.technology = 'Chọn công nghệ.';
  if (!d.neededDate) out.neededDate = 'Chọn ngày cần khung.';
  else if (!sameTime && d.neededDate < now.slice(0, 10)) out.neededDate = 'Ngày này đã qua, chọn từ hôm nay trở đi.';
  if (!d.neededTime) out.neededTime = 'Chọn khung giờ.';
  else if (!sameTime && !out.neededDate && `${d.neededDate}T${d.neededTime}` <= now) out.neededTime = 'Giờ này đã qua, chọn giờ khác.';
  let total = 0;
  d.lines.forEach((l, i) => {
    if (!Number.isInteger(l.frames) || l.frames < 1) out[`lines.${i}.frames`] = 'Nhập số khung.';
    else if ((total += l.frames) > MAX_SAMPLE_FRAMES) out[`lines.${i}.frames`] = `Một đề nghị tối đa ${MAX_SAMPLE_FRAMES} khung.`;
    if (!l.frameSize.trim()) out[`lines.${i}.frameSize`] = 'Nhập kích thước.';
    if (!l.film.trim()) out[`lines.${i}.film`] = 'Nhập film.';
  });
  if (!out.styleCode) {
    const details = splitSampleLines(d.lines).map((g) => keyText(g[0].detail));
    const twin = requests.find((r) =>
      r.type === 'MAU' && r.id !== editingId && r.status !== 'DA_XONG' && !r.orderCancelled && r.neededDate === d.neededDate
      && styleKey(r.styleCode) === styleKey(d.styleCode) && styleKey(r.customer) === styleKey(d.customer)
      && getMachineTechnology(r.machine) === getMachineTechnology(d.technology)
      && splitSampleLines(sampleSheetOf(r).lines).some((g) => details.includes(keyText(g[0].detail))));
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

/** File ghi "8H", "8H30"; ô chọn giờ cần "08:00". */
function clock(t = ''): string {
  const m = t.trim().match(/^(\d{1,2})\s*[H:]\s*(\d{2})?/i);
  return m && Number(m[1]) < 24 ? `${m[1].padStart(2, '0')}:${m[2] ?? '00'}` : '';
}

export const draftFromSample = (r: PrepRequest): SampleDraft => ({
  styleCode: r.styleCode,
  customer: r.customer,
  season: sampleSheetOf(r).season,
  technology: getMachineTechnology(r.machine),
  neededDate: r.neededDate,
  neededTime: clock(r.neededTime),
  urgent: r.urgent,
  reshoot: sampleSheetOf(r).reshoot,
  lines: sampleSheetOf(r).lines,
});

/** Tách nhãn khung (xem sampleLineLabels) về lại các cột. */
function lineFromLabel(label: string): SampleLine {
  const out: SampleLine = { detail: '', frames: 1, frameSize: '', film: '', mesh: '', standard: '', thickness: '', note: '' };
  const parts = label.replace(/ \(#\d+\/\d+\)$/, '').split(' · ');
  if (!/^(Film|Khung|Lụa|TC) /.test(parts[0])) return { ...out, film: label };
  for (const part of parts) {
    const [, name, value] = part.match(/^(Film|Khung|Lụa|TC) (.*)$/) ?? [];
    if (name === 'Film') out.film = value;
    else if (name === 'Khung') out.frameSize = value;
    else if (name === 'Lụa') out.mesh = value;
    else if (name === 'TC') out.standard = value;
    else out.thickness = part;
  }
  return out;
}

/** Các cột sheet Mẫu của phiếu. Phiếu nạp trước khi lưu các cột này thì lấy lại từ nhãn khung và ghi chú. */
export function sampleSheetOf(r: PrepRequest): SampleSheet {
  if (r.sampleSheet && r.sampleSheet.lines.reduce((s, l) => s + l.frames, 0) === r.framesCount) return r.sampleSheet;
  const lines: SampleLine[] = [];
  for (let i = 0; i < r.selectedLayers.length; ) {
    const n = Number(r.selectedLayers[i].match(/ \(#1\/(\d+)\)$/)?.[1] ?? 1);
    const frames = Math.min(n, r.selectedLayers.length - i);
    lines.push({ ...lineFromLabel(r.selectedLayers[i]), frames });
    i += frames;
  }
  const notes = (r.note ?? '').split(' | ').filter(Boolean);
  const take = (name: string) => notes.filter((t) => t.startsWith(`${name}: `)).map((t) => t.slice(name.length + 2)).join(', ');
  if (lines[0]) {
    // File chỉ giữ chi tiết và note của dòng đầu.
    if (r.artworkCode !== lines[0].film && r.artworkCode !== 'Hình in mẫu') lines[0].detail = r.artworkCode;
    lines[0].note = notes.filter((t) => !/^(Chụp lại|Mùa|Đề nghị|Ưu tiên): /.test(t)).join(', ');
  }
  return { requestedAt: '', season: take('Mùa'), requester: take('Đề nghị'), reshoot: take('Chụp lại'), ...r.sampleSheet, lines };
}

/** Các dòng của phiếu như trong sheet Mẫu, kèm số khung đã chụp của từng dòng. */
export function sampleRows(r: PrepRequest): Array<SampleLine & { done: number }> {
  const shot = new Set(r.completedFrameIndices ?? []);
  let at = 0;
  return sampleSheetOf(r).lines.map((l) => {
    const from = at;
    at += l.frames;
    return { ...l, done: r.status === 'DA_XONG' ? l.frames : Array.from({ length: l.frames }, (_, i) => from + i).filter((i) => shot.has(i)).length };
  });
}

export type SampleState = 'CHUA' | 'DANG' | 'XONG';
export const sampleState = (r: PrepRequest): SampleState =>
  r.status === 'DA_XONG' ? 'XONG' : r.completedFrameIndices?.length ? 'DANG' : 'CHUA';

/** Danh sách phiếu sau khi gửi hoặc sửa, mỗi hình in một phiếu (`meta.id` cho phiếu mới); null khi còn lỗi hoặc phiếu không còn sửa được. */
export function applySampleDraft(requests: PrepRequest[], draft: SampleDraft, meta: SampleMeta, now: string, editingId?: string): PrepRequest[] | null {
  if (!draft.lines.length || Object.keys(sampleProblems(draft, requests, now, editingId)).length) return null;
  const parts = splitSampleLines(draft.lines).map((lines) => ({ ...draft, lines }));
  const create = (list: SampleDraft[]) => list.map((p, i) => buildSampleRequest(p, { ...meta, id: i ? `${meta.id}-${i + 1}` : meta.id }));
  if (!editingId) return [...create(parts), ...requests];
  const old = requests.find((r) => r.id === editingId);
  if (!old || !canChangeSample(old)) return null;
  const sheet = sampleSheetOf(old);
  // Thêm hình in khác khi sửa: phiếu cũ giữ hình in của nó, hình in thêm thành phiếu mới.
  const [own] = parts.splice(Math.max(0, parts.findIndex((p) => keyText(p.lines[0].detail) === keyText(sampleDetail(old)))), 1);
  const built = buildSampleRequest(own, { id: old.id, by: old.createdBy, at: old.createdAt, requester: sheet.requester || old.createdBy });
  const next: PrepRequest = {
    ...old,
    ...built,
    // Giữ cách ghi của file để lần đọc file sau vẫn nhận ra.
    machine: getMachineTechnology(old.machine) === getMachineTechnology(draft.technology) ? old.machine : built.machine,
    // Không đổi ngày cần thì giữ ngày Phòng Bảng đã xếp.
    ...(old.neededDate === built.neededDate ? { plannedDate: old.plannedDate, plannedShift: old.plannedShift } : {}),
    sampleSheet: { ...built.sampleSheet!, requestedAt: sheet.requestedAt },
    ...(isManualSample(old) ? {} : { sampleFileKey: old.sampleFileKey ?? sampleGroupKey(old.styleCode, old.customer, old.neededDate, old.machine, splitSampleLines(sheet.lines).length > 1 ? undefined : sampleDetail(old)) }),
  };
  return [...create(parts), ...requests.map((r) => (r.id === editingId ? next : r))];
}

