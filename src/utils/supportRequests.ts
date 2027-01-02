import { FACTORY_MACHINE_GROUPS, formatVnDateShort, getMachineTechnology } from '../data/seedData';
import type { PrepRequest, SupportItem, SupportRequest } from '../types/khungban';
import { extractChecklistFromKhungResponse, isSpareFrame, kehoachFrameColors, khungItemChecklist, type KehoachKhungResponse, type KehoachScheduledAssignment, type KehoachTechnology } from '../services/kehoachApi';
import { monthsAgoIso, styleKey } from './demandScope';

export const SUPPORT_REASONS = ['Hỗ trợ sản xuất', 'Khung rách giữa ca', 'Khung hỏng / Tụt độ căng', 'Kiểm phát hiện thiếu', 'Đổi rập phút chót', 'Mẫu gấp', 'Đổi kế hoạch máy'];

export type SupportDraft = Pick<SupportRequest, 'styleCode' | 'customer' | 'season' | 'items' | 'neededDate' | 'neededTime' | 'reason' | 'note'>;

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

export const seasonsOf = (r: KehoachKhungResponse) => uniq(r.items.map((i) => i.season)).sort();
export const colorsOf = (r: KehoachKhungResponse, season: string) => uniq(r.items.filter((i) => i.season === season).map((i) => i.color)).sort();

/** Nhãn nút mùa: mùa có lệnh in từ hôm nay thì ghi luôn các màu trong kế hoạch. */
export function seasonPlanLabel(season: string, running: Pick<KehoachScheduledAssignment, 'season' | 'models'>[]): string {
  const jobs = running.filter((a) => inPlanSeason(a, season));
  if (!jobs.length) return season;
  const colors = uniq(jobs.flatMap((a) => (a.models ?? []).map((m) => m.model))).sort();
  return [season, 'Đang có lệnh in', colors.length && `Màu ${colors.join(', ')}`].filter(Boolean).join(' - ');
}

/** Lệnh gộp nhiều mùa ghi "SS26, SS27". */
export const inPlanSeason = (a: Pick<KehoachScheduledAssignment, 'season'>, season: string) => a.season.split(',').some((s) => styleKey(s) === styleKey(season));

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

export const MAX_COPIES = 20;
const COPY_KEY = /#\d+$/;
/** Số khung gốc của bộ, không tính bản chụp thêm. */
export const setFrameCount = (item: SupportItem) => item.keys.filter((k) => !COPY_KEY.test(k)).length;

/** Vì sao số khung đề nghị ít hơn TLKT: đủ khung chính, sản xuất không cần dự phòng. */
export function skipsSpare(item: SupportItem): boolean {
  const base = item.labels.slice(0, setFrameCount(item));
  const picked = new Set(item.picked);
  return base.some(isSpareFrame) && base.every((l, i) => picked.has(i) !== isSpareFrame(l));
}

/** Số khung cần chụp của một bộ, tách khung chính và dự phòng khi TLKT có dự phòng. */
export function supportItemText(item: SupportItem): string {
  const total = setFrameCount(item);
  const copies = item.keys.length > total ? ', có bản chụp thêm' : '';
  if (!item.labels.some(isSpareFrame)) return copies ? `${item.picked.length} khung${copies}` : `${item.picked.length}/${total} khung`;
  const spare = item.picked.filter((i) => isSpareFrame(item.labels[i])).length;
  const main = item.picked.length - spare;
  return [main && `${main} khung chính`, spare && `${spare} khung dự phòng`, skipsSpare(item) && 'không chụp dự phòng'].filter(Boolean).join(', ') + `${copies} (TLKT ${total} khung)`;
}

/** Khung đã chọn kèm số lượng. Mỗi bản thêm là một khung riêng (khóa "#2", nhãn "Bản 2/3") để chụp và tích từng cái. */
export function withCopies(set: SupportItem, qty: Record<number, number>): SupportItem {
  const keys = [...set.keys];
  const labels = [...set.labels];
  const picked: number[] = [];
  set.keys.forEach((key, i) => {
    const n = qty[i] ?? 0;
    if (n < 1) return;
    picked.push(i);
    if (n > 1) labels[i] = `${set.labels[i]} · Bản 1/${n}`;
    for (let c = 2; c <= n; c += 1) {
      picked.push(keys.length);
      keys.push(`${key}#${c}`);
      labels.push(`${set.labels[i]} · Bản ${c}/${n}`);
    }
  });
  return { ...set, keys, labels, picked };
}

const bareKey = (key: string) => key.replace(/^P\d+\|/, '');
const same = (a: string | undefined, b: string | undefined) => styleKey(a ?? '') === styleKey(b ?? '');

type SupportScope = Pick<SupportRequest, 'styleCode' | 'season' | 'items'>;
const sameStyle = (r: PrepRequest, sr: SupportScope) => !r.orderCancelled && same(r.styleCode, sr.styleCode) && (!r.kehoachSeason || !sr.season || same(r.kehoachSeason, sr.season));
const sameSet = (r: PrepRequest, item: SupportItem) => getMachineTechnology(r.machine) === item.technology && (r.kehoachNoFrameCode ? !item.frameCode : same(r.groupSize, item.frameCode || item.print));

/** Bộ khung không có phiếu kế hoạch nào (kể cả đã chụp) cho đúng mã, mùa, màu, công nghệ: nhắc người gửi và Phòng Bảng kiểm tra lại. */
export function setsNotInPlan(sr: SupportScope, requests: PrepRequest[]): SupportItem[] {
  const plan = requests.filter((r) => r.type === 'SAN_XUAT');
  if (!plan.length) return []; // chưa đọc được kế hoạch thì không kết luận
  return sr.items.filter((item) => !plan.some((r) => {
    if (!sameStyle(r, sr) || !sameSet(r, item)) return false;
    const colors = [...Object.keys(r.kehoachColorDays ?? {}), ...r.selectedLayers.flatMap((l) => kehoachFrameColors(l) ?? [])];
    return !item.color || !colors.length || colors.some((c) => same(c, item.color));
  }));
}

/** Khung đã chọn đang nằm ở phiếu nào chưa chụp; `fresh` là khung chưa có phiếu hoặc đã chụp, cần tạo phiếu. */
export function resolveSupport(sr: SupportScope, requests: PrepRequest[]) {
  const links = new Map<string, Set<string> | null>(); // null: tính theo cả phiếu
  const fresh: SupportItem[] = [];
  const open = requests.filter((r) => r.status !== 'DA_XONG' && sameStyle(r, sr));
  for (const item of sr.items) {
    const tickets = open.filter((r) => sameSet(r, item));
    const left = item.picked.filter((i) => !tickets.some((t) => {
      const keys = t.frameApprovalKeys ?? [];
      // Bản chụp thêm không có trong phiếu kế hoạch, chỉ trỏ về phiếu đã có đúng bản đó.
      const copy = COPY_KEY.test(item.keys[i]);
      if (copy && !keys.map(bareKey).includes(item.keys[i])) return false;
      // Phiếu chưa có chi tiết từng khung: không biết khung nào nên tính theo cả phiếu.
      if (t.kehoachNoFrameCode || keys.length === 0 || keys.every((k) => k.startsWith('KCC-FALLBACK:'))) {
        links.set(t.id, null);
        return true;
      }
      const bare = keys.map(bareKey);
      // Màu khác nhưng cùng một bộ khung; phiếu đã có khung riêng của màu này thì chỉ lấy khung của màu đó.
      const sharedSet = item.keys.every((k) => COPY_KEY.test(k) || bare.includes(k)) && !t.selectedLayers.some((l) => kehoachFrameColors(l)?.some((c) => same(c, item.color)));
      const done = new Set(t.completedFrameIndices ?? []);
      const at = bare.findIndex((k, idx) => {
        if (k !== item.keys[i] || done.has(idx)) return false;
        const colors = kehoachFrameColors(t.selectedLayers[idx] ?? '');
        return sharedSet || !colors || colors.some((c) => same(c, item.color));
      });
      if (at < 0) return false;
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
    note: [sr.note, skipsSpare(item) && `Không chụp dự phòng (TLKT ${setFrameCount(item)} khung)`].filter(Boolean).join('. ') || undefined,
    status: 'DA_XEP',
    plannedDate: day,
    plannedShift: 'CA_1',
    createdBy: sr.requestedBy,
    createdAt,
    artworkLocked: true,
  };
}

/** Dữ liệu cũ có đề nghị bị báo "không kịp": sản xuất vẫn cần khung nên đưa về chờ Phòng Bảng nhận. Không có thì trả đúng danh sách cũ. */
export function reviveDeclined(list: SupportRequest[]): SupportRequest[] {
  const declined = (sr: SupportRequest) => (sr.status as string) === 'KHONG_KIP';
  return list.some(declined) ? list.map((sr) => (declined(sr) ? { ...sr, status: 'CHO', answeredBy: undefined, answeredAt: undefined } : sr)) : list;
}

export const supportFrames = (sr: Pick<SupportRequest, 'items'>) => sr.items.reduce((n, i) => n + i.picked.length, 0);
export const isOpenSupport = (sr: SupportRequest) => sr.status === 'CHO' || sr.status === 'NHAN';

/** Phiếu (và khung) nằm trong các đề nghị hỗ trợ đang mở. */
export const openSupportLinks = (list: SupportRequest[] | undefined, requests: PrepRequest[]) =>
  (list ?? []).filter(isOpenSupport).flatMap((sr) => (sr.links ?? resolveSupport(sr, requests).links).map((l) => ({ ...l, sr })));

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
    `${supportFrames(sr)} khung${sr.items.length > 0 && sr.items.every(skipsSpare) ? ', không chụp dự phòng' : ''}`,
  ].filter(Boolean).join(', ');
}
