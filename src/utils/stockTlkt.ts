import { FACTORY_MACHINE_GROUPS } from '../data/seedData';
import { extractChecklistFromKhungResponse, getKehoachPlannedMachineLabel, getKehoachTechnology, type KehoachKhungItem, type KehoachKhungResponse, type KehoachScheduledAssignment, type KehoachTechnology } from '../services/kehoachApi';
import type { PrepRequest, VerifiedFrameRecord } from '../types/khungban';
import { styleKey, verifiedFrameKey } from './demandScope';
import { isFileConfirmer, needsFileReview } from './screenRoomTick';

type Ticket = Pick<PrepRequest, 'id' | 'type' | 'styleCode' | 'machine' | 'groupSize' | 'framesCount' | 'customer' | 'status' | 'orderCancelled'>;
type TlktResult = { ok: boolean; note: string };

/** Công nghệ gốc của phiếu: nằm trong mã phiếu, vì cột máy có thể đã đổi theo lệnh in của công nghệ khác. */
export function ticketMachine(r: Pick<PrepRequest, 'id' | 'machine'>): string {
  const tech = r.id.match(/^KCC-REQ:(\w+):/)?.[1];
  return FACTORY_MACHINE_GROUPS.find((g) => g.id === tech)?.label ?? r.machine;
}

/** Máy của phiếu theo lịch đang chạy: phiếu API lấy đúng lệnh của mã khung đó, phiếu khác lấy lệnh cùng công nghệ. Không có lệnh thì chỉ ghi công nghệ, không mượn máy của mã khung khác. */
export function withLiveMachine(r: PrepRequest, live: KehoachScheduledAssignment[]): PrepRequest {
  const own = getKehoachTechnology(ticketMachine(r));
  const wrongTech = own !== getKehoachTechnology(r.machine);
  // shortcut: phiếu file Phòng Bảng tự đóng khi máy đang ghi sai thì để nguyên tới hết hạn soát file (30 ngày), vì đổi công nghệ lúc này có thể làm phiếu tự mở lại.
  if (wrongTech && needsFileReview(r)) return r;
  const chosen = r.id.startsWith('KCC-REQ:') ? live.filter((a) => a.requestId === r.id)
    : own ? live.filter((a) => a.technology === own) : r.kehoachGone ? [] : live;
  const machine = getKehoachPlannedMachineLabel(chosen) || (wrongTech ? ticketMachine(r) : r.machine);
  return machine === r.machine ? r : { ...r, machine, productionDate: chosen[0]?.day || r.productionDate };
}

const byPerson = (by = '') => Boolean(by.trim()) && !isFileConfirmer(by) && !/^(?:API Kế hoạch|Đã kiểm kho$|Đã xác nhận trước)/.test(by);

/** Bộ khung được tính là có trong kho: khớp TLKT, hoặc có người kiểm kho xác nhận. */
export const inStock = (v: VerifiedFrameRecord) => Boolean(v.okBy) || (v.source === 'INSPECTION' && byPerson(v.verifiedBy));

const ticketKey = (r: Ticket) => verifiedFrameKey(r.styleCode, ticketMachine(r), r.groupSize);
const isDone = (r: Ticket) => r.status === 'DA_XONG' && !r.orderCancelled;
const styleCode = (v: Pick<Ticket, 'styleCode' | 'groupSize'>) => `${styleKey(v.styleCode)}|${styleKey(v.groupSize)}`;

/** Bỏ bản ghi chưa đối chiếu từng ghi sai công nghệ: phiếu đã chụp của bộ đó thuộc công nghệ khác, sẽ được ghi lại cho đúng. */
export function dropWrongTechStock(list: VerifiedFrameRecord[] | undefined, requests: Ticket[]): VerifiedFrameRecord[] | undefined {
  const keys = new Set<string | null>();
  const sets = new Set<string>();
  for (const r of requests) if (isDone(r)) { keys.add(ticketKey(r)); sets.add(styleCode(r)); }
  const kept = list?.filter((v) => inStock(v) || v.source !== 'SHOT' || keys.has(v.id) || !sets.has(styleCode(v)));
  return kept?.length === list?.length ? list : kept;
}

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/** Số khung của từng thông số (film, lụa, xéo, tiêu chuẩn chụp, độ dày); dòng mực trùng thông số dùng chung khung. */
function frameSpecs(item: KehoachKhungItem, tech: KehoachTechnology): Map<string, number> {
  const specs = new Map<string, number>();
  for (const row of item.soKhung?.[tech]?.khungChiTiet ?? []) {
    if (!row.soKhung || row.soKhung < 1) continue;
    const key = [row.bangFilm, row.lua || row.mesh, row.khungXeo, row.tieuChuanChup, row.doDayKhung].map(norm).join('|');
    specs.set(key, Math.max(specs.get(key) ?? 0, row.soKhung));
  }
  return specs;
}

/** Số khung trên phiếu có khớp TLKT của bộ khung đó không, và vì sao. */
export function checkTicketTlkt(ticket: Pick<Ticket, 'framesCount' | 'customer'>, v: Pick<VerifiedFrameRecord, 'machineTech' | 'groupSize'>, tlkt: KehoachKhungResponse): TlktResult {
  const tech = getKehoachTechnology(v.machineTech);
  const items = tlkt.items ?? [];
  if (!tech || !items.length) return { ok: false, note: 'Chưa có TLKT' };
  const code = norm(v.groupSize);
  const coded = items.filter((i) => (i.sizeGroups ?? []).some((g) => (g.khung ?? []).some((k) => norm(k.khung?.[tech]) === code)));
  if (!coded.length) return { ok: false, note: 'TLKT không có mã khung này' };

  // Mỗi màu một TLKT: số khung và thông số khung.
  const perColor = (pool: KehoachKhungItem[]) => [...new Set(pool.map((i) => i.color))].flatMap((color) => {
    const own = pool.filter((i) => i.color === color);
    const count = extractChecklistFromKhungResponse({ ...tlkt, items: own }, tech, undefined, v.groupSize)?.keys.length;
    const item = own.find((i) => coded.includes(i) && i.soKhung?.[tech]?.khungChiTiet?.length);
    return count ? [{ count, specs: item ? frameSpecs(item, tech) : new Map<string, number>(), item }] : [];
  });
  const seasons = (ticket.customer.split('·')[1] ?? '').split(',').map(norm).filter(Boolean);
  const inSeason = perColor(seasons.length ? items.filter((i) => seasons.includes(norm(i.season))) : items);
  const n = ticket.framesCount;
  if (!inSeason.length) {
    const others = perColor(items);
    return { ok: false, note: others.some((c) => c.count === n) ? 'Đúng số khung nhưng TLKT của mùa khác' : others.length ? 'TLKT mùa này chưa có số khung' : 'TLKT có mã khung, chưa có số khung' };
  }

  const counts = inSeason.map((c) => c.count);
  if (counts.includes(n)) return { ok: true, note: 'Khớp TLKT' };
  // Phiếu gộp nhiều màu: cộng số khung, hoặc dùng chung khung trùng thông số.
  const single = new Set<number>();
  const merged = new Set<number>();
  const sums = new Set<number>();
  // shortcut: chỉ thử gộp 10 màu đầu (1.023 cách), mã nhiều màu hơn thì người kiểm xác nhận.
  const colors = inSeason.slice(0, 10);
  for (let mask = 1; mask < 1 << colors.length; mask += 1) {
    const picked = colors.filter((_, i) => mask & (1 << i));
    sums.add(picked.reduce((sum, c) => sum + c.count, 0));
    if (picked.some((c) => !c.specs.size)) continue;
    const union = new Map<string, number>();
    for (const c of picked) for (const [key, qty] of c.specs) union.set(key, Math.max(union.get(key) ?? 0, qty));
    (picked.length > 1 ? merged : single).add([...union.values()].reduce((a, b) => a + b, 0));
  }
  if (sums.has(n)) return { ok: true, note: 'Khớp TLKT, phiếu gộp nhiều màu' };
  if (single.has(n) || merged.has(n)) return { ok: true, note: 'Khớp TLKT, gộp khung trùng thông số' };
  // Khung rập không có trong TLKT.
  const all = counts.reduce((a, b) => a + b, 0);
  if ([...counts, all, ...single, ...merged].includes(n - 1)) return { ok: true, note: 'Khớp TLKT, thêm 1 khung rập' };

  const detail = `phiếu ${n}, TLKT ${[...new Set(counts)].join(' hoặc ')} khung`;
  const spareOf = (item?: KehoachKhungItem) => (item?.soKhung?.[tech]?.khungChiTiet ?? []).reduce((sum, row) => sum + (row.soKhungDp ?? 0), 0);
  if (inSeason.some((c) => spareOf(c.item) > 0 && c.count - spareOf(c.item) === n)) return { ok: false, note: `Thiếu khung dự phòng: ${detail}` };
  return { ok: false, note: `Số khung khác TLKT: ${detail}` };
}

/** Kết quả đối chiếu một bộ trong danh sách chờ. `tlkt` null: bộ này không cần tra TLKT cũng biết kết quả, còn lại trả null. */
export function checkStockRecord(v: VerifiedFrameRecord, requests: Ticket[], tlkt: KehoachKhungResponse | null): TlktResult | null {
  const tickets = requests.filter((r) => isDone(r) && ticketKey(r) === v.id);
  if (!tickets.length) return { ok: false, note: 'Không còn phiếu chụp để đối chiếu' };
  if (tickets.every((r) => r.type === 'MAU')) return { ok: false, note: 'Khung mẫu, không có TLKT để đối chiếu' };
  if (!tlkt) return null;
  const results = tickets.filter((r) => r.type !== 'MAU').sort((a, b) => b.framesCount - a.framesCount).map((r) => checkTicketTlkt(r, v, tlkt));
  return results.find((r) => r.ok) ?? results[0];
}
