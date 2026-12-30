import { FACTORY_MACHINE_GROUPS, formatVnDateShort, getMachineTechnology } from '../data/seedData';
import type { PrepRequest, SupportItem, SupportRequest } from '../types/khungban';
import { extractChecklistFromKhungResponse, frameLabelImage, kehoachFrameColors, khungItemChecklist, physicalFrameKey, type KehoachKhungResponse, type KehoachTechnology } from '../services/kehoachApi';
import { monthsAgoIso, styleKey } from './demandScope';

export const SUPPORT_REASONS = ['Hỗ trợ sản xuất', 'Khung rách giữa ca', 'Khung hỏng / Tụt độ căng', 'Kiểm phát hiện thiếu', 'Đổi rập phút chót', 'Mẫu gấp', 'Đổi kế hoạch máy'];

export type SupportDraft = Pick<SupportRequest, 'styleCode' | 'customer' | 'season' | 'items' | 'neededDate' | 'neededTime' | 'reason' | 'note'>;

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

export const seasonsOf = (r: KehoachKhungResponse) => uniq(r.items.map((i) => i.season)).sort();
export const colorsOf = (r: KehoachKhungResponse, season: string) => uniq(r.items.filter((i) => i.season === season).map((i) => i.color)).sort();

/**
 * Các bộ khung TLKT của một mùa và một màu. Hình in có cùng thông số khung (vd. YULEX và Orbit + 2MM + Yulex của 347516)
 * là một bộ. Hình in gộp chưa ghi mã khung thì lấy mã khung theo cách phiếu kế hoạch đang lấy.
 */
export function tlktFrameSets(response: KehoachKhungResponse, season: string, color: string): SupportItem[] {
  const items = response.items.filter((i) => i.season === season && i.color === color);
  const scope = { ...response, items };
  const out: SupportItem[] = [];
  for (const group of FACTORY_MACHINE_GROUPS) {
    const tech = group.id as KehoachTechnology;
    const rowsOf = (item: (typeof items)[number]) => (item.sizeGroups ?? []).flatMap((sg) => (sg.khung ?? []).map((row) => ({ code: String(row.khung?.[tech] ?? '').trim(), sizes: sg.sizes ?? [] })));
    const codes = uniq(items.flatMap((i) => rowsOf(i).map((r) => r.code)));
    const merged = new Map<number, string[]>();
    for (const code of codes) {
      const printId = extractChecklistFromKhungResponse(scope, tech, season, code, [color])?.printId;
      if (printId !== undefined) merged.set(printId, [...(merged.get(printId) ?? []), code]);
    }
    const sets = new Map<string, SupportItem>();
    const noCode: { spec: string; set: SupportItem }[] = [];
    for (const item of items) {
      const own = uniq(rowsOf(item).map((r) => r.code));
      const itemCodes = own.length ? own : merged.get(item.printId) ?? [];
      for (const frameCode of itemCodes.length ? itemCodes : ['']) {
        const { keys, labels } = khungItemChecklist(item, tech, frameCode);
        if (!keys.length) continue;
        const spec = keys.join('\n');
        const sizes = uniq(items.flatMap((i) => rowsOf(i).filter((r) => r.code && r.code === frameCode).flatMap((r) => r.sizes)));
        const set: SupportItem = { technology: group.label, frameCode, sizes: sizes.length ? sizes : uniq((item.sizeGroups ?? []).flatMap((sg) => sg.sizes ?? [])), color, print: item.print, keys, labels, picked: [] };
        if (!frameCode) { noCode.push({ spec, set }); continue; }
        const same = sets.get(`${frameCode}\n${spec}`);
        if (same) same.print = uniq([...same.print.split(', '), item.print]).join(', ');
        else sets.set(`${frameCode}\n${spec}`, set);
      }
    }
    for (const { spec, set } of noCode) {
      const twin = [...sets].find(([key]) => key.slice(key.indexOf('\n') + 1) === spec);
      if (twin) twin[1].print = uniq([...twin[1].print.split(', '), set.print]).join(', ');
      else sets.set(`\n${spec}`, set);
    }
    out.push(...sets.values());
  }
  return out;
}

const bareKey = (key: string) => key.replace(/^P\d+\|/, '');
const same = (a: string | undefined, b: string | undefined) => styleKey(a ?? '') === styleKey(b ?? '');

/** Khung đã chọn đang nằm ở phiếu nào chưa chụp; `fresh` là khung chưa có phiếu hoặc đã chụp, cần tạo phiếu. */
export function resolveSupport(sr: Pick<SupportRequest, 'styleCode' | 'season' | 'items'>, requests: PrepRequest[]) {
  const links = new Map<string, Set<string> | null>(); // null: tính theo cả phiếu
  const fresh: SupportItem[] = [];
  const open = requests.filter((r) => r.status !== 'DA_XONG' && !r.orderCancelled && same(r.styleCode, sr.styleCode) && (!r.kehoachSeason || !sr.season || same(r.kehoachSeason, sr.season)));
  for (const item of sr.items) {
    const tickets = open.filter((r) => getMachineTechnology(r.machine) === item.technology && (r.kehoachNoFrameCode ? !item.frameCode : same(r.groupSize, item.frameCode || item.print)));
    const taken = new Set<string>();
    const images = item.labels.map(frameLabelImage);
    const left = item.picked.filter((i) => !tickets.some((t) => {
      const keys = t.frameApprovalKeys ?? [];
      // Phiếu chưa có chi tiết từng khung: không biết khung nào nên tính theo cả phiếu.
      if (t.kehoachNoFrameCode || keys.length === 0 || keys.every((k) => k.startsWith('KCC-FALLBACK:'))) {
        links.set(t.id, null);
        return true;
      }
      const bare = keys.map(bareKey);
      const sharedSet = item.keys.every((k) => bare.includes(k)); // màu khác nhưng cùng một bộ khung
      const done = new Set(t.completedFrameIndices ?? []);
      let at = bare.findIndex((k, idx) => {
        if (k !== item.keys[i] || done.has(idx)) return false;
        const colors = kehoachFrameColors(t.selectedLayers[idx] ?? '');
        return sharedSet || !colors || colors.some((c) => same(c, item.color));
      });
      // Khung dùng chung với màu khác, khác code mực nên khác khóa.
      const physical = physicalFrameKey(item.keys[i]);
      if (at < 0 && physical !== null) at = bare.findIndex((k, idx) => {
        const label = t.selectedLayers[idx] ?? '';
        const colors = kehoachFrameColors(label) ?? [];
        return !done.has(idx) && !taken.has(`${t.id}:${idx}`) && !item.keys.includes(k) && physicalFrameKey(k) === physical &&
          colors.length > 1 && colors.some((c) => same(c, item.color)) && frameLabelImage(label) === images[i];
      });
      if (at < 0) return false;
      taken.add(`${t.id}:${at}`);
      const cur = links.get(t.id);
      if (cur !== null) links.set(t.id, (cur ?? new Set()).add(keys[at]));
      return true;
    }));
    if (left.length) fresh.push({ ...item, picked: left });
  }
  return { links: [...links].map(([requestId, keys]) => (keys ? { requestId, keys: [...keys] } : { requestId })), fresh };
}

/** Phiếu mới cho khung chưa có phiếu, tạo khi Phòng Bảng nhận. */
export function supportTicket(sr: SupportRequest, item: SupportItem, id: string, today: string, createdAt: string): PrepRequest {
  const day = sr.neededDate < today ? today : sr.neededDate;
  return {
    id,
    styleCode: sr.styleCode,
    poNumber: 'GẤP',
    customer: sr.customer,
    artworkCode: item.print,
    machine: item.technology,
    kehoachSeason: sr.season || undefined,
    type: 'AD_HOC',
    groupSize: item.frameCode || item.print,
    sizes: item.sizes.length ? item.sizes : undefined,
    selectedLayers: item.picked.map((i) => item.labels[i]),
    frameApprovalKeys: item.picked.map((i) => item.keys[i]),
    framesCount: item.picked.length,
    productionDate: day,
    neededDate: day,
    neededTime: sr.neededTime,
    urgent: true,
    adHocReason: sr.reason,
    note: sr.note,
    status: 'DA_XEP',
    plannedDate: day,
    plannedShift: 'CA_1',
    createdBy: sr.requestedBy,
    createdAt,
    artworkLocked: true,
  };
}

/** Báo không kịp sau khi đã nhận: bỏ phiếu do đề nghị tạo ra mà chưa chụp khung nào. */
export function dropUnshotSupportTickets(sr: SupportRequest, requests: PrepRequest[]): PrepRequest[] {
  const created = new Set((sr.links ?? []).filter((l) => l.created).map((l) => l.requestId));
  return requests.filter((r) => !created.has(r.id) || r.status === 'DA_XONG' || Boolean(r.completedFrameIndices?.length));
}

export const supportFrames = (sr: Pick<SupportRequest, 'items'>) => sr.items.reduce((n, i) => n + i.picked.length, 0);
export const isOpenSupport = (sr: SupportRequest) => sr.status === 'CHO' || sr.status === 'NHAN';

/** Đề nghị đã nhận mà mọi khung đã chụp. Phiếu không còn trong app thì chưa coi là xong. */
export function supportDone(sr: SupportRequest, requests: PrepRequest[]): boolean {
  if (sr.status !== 'NHAN' || !sr.links?.length) return false;
  return sr.links.every((link) => {
    const r = requests.find((q) => q.id === link.requestId);
    if (!r) return false;
    if (r.status === 'DA_XONG') return true;
    if (!link.keys) return false;
    const done = new Set((r.completedFrameIndices ?? []).map((i) => r.frameApprovalKeys?.[i]));
    return link.keys.every((k) => done.has(k));
  });
}

/** Câu báo thiếu hoặc sai, null khi gửi được. `now`: "YYYY-MM-DDTHH:mm" giờ Việt Nam. */
export function supportProblem(d: SupportDraft, list: SupportRequest[] | undefined, now: string): string | null {
  if (!d.styleCode.trim()) return 'Chọn mã hàng.';
  if (supportFrames(d) === 0) return 'Chọn khung cần chụp.';
  if (!d.neededDate || !d.neededTime) return 'Chọn ngày và giờ cần khung.';
  if (`${d.neededDate}T${d.neededTime}` <= now) return 'Giờ cần đã qua, chọn giờ khác.';
  const clash = (list ?? []).find((sr) => isOpenSupport(sr) && same(sr.styleCode, d.styleCode) && same(sr.season, d.season) && sr.items.some((a) => d.items.some((b) =>
    a.technology === b.technology && same(a.frameCode || a.print, b.frameCode || b.print) && same(a.color, b.color) && a.picked.some((i) => b.picked.some((j) => a.keys[i] === b.keys[j])))));
  return clash ? `Khung này đã có đề nghị của ${clash.requestedBy}, ${clash.status === 'CHO' ? 'Phòng Bảng chưa trả lời' : 'Phòng Bảng đã nhận'}.` : null;
}

/** Giữ 1 tháng kể từ ngày cần. */
export const pruneSupportRequests = (list: SupportRequest[] | undefined, today: string) => (list ?? []).filter((sr) => sr.neededDate >= monthsAgoIso(today, 1));

export const supportWhen = (date: string, time: string, today: string) => `${time}${date === today ? '' : ` ngày ${formatVnDateShort(date)}`}`;

export function supportSummary(sr: Pick<SupportRequest, 'items' | 'season'>): string {
  return [
    sr.season && `mùa ${sr.season}`,
    uniq(sr.items.map((i) => i.color)).length > 0 && `màu ${uniq(sr.items.map((i) => i.color)).join(', ')}`,
    uniq(sr.items.map((i) => i.technology)).join(', '),
    `${supportFrames(sr)} khung`,
  ].filter(Boolean).join(', ');
}
