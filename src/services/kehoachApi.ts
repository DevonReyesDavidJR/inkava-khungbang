import { DemandOrder, GroupSizeDemand, PrepRequest } from '../types/khungban';
import { FACTORY_MACHINE_GROUPS, getMachineTechnologies, TODAY } from '../data/seedData';
import { getDataSourceInfo } from './dataAdapter';
import { getAuthToken, isServerApiMode } from './serverSync';

interface KehoachKhungMachineMap {
  k3: string | null;
  ban: string | null;
  btd: string | null;
  mtd: string | null;
  oval: string | null;
  digital: string | null;
}

export type KehoachTechnology = keyof KehoachKhungMachineMap;

interface KehoachPlannedTechnology {
  ref: string;
  technology: KehoachTechnology;
  machines: string[];
  seasons: string[];
  nhomSize: string[];
  sizes: string[];
  theoNhomSize: boolean;
  scheduledTotals: number[];
  pendingTotals: number[];
  shootStates: string[];
  details: KehoachScheduledPrint[];
}

interface KehoachScheduledPrint {
  printId: number;
  print: string;
  soKhungXeo?: number;
  rows: KehoachFrameDetail[];
}

/** Một hình in của một mã khung, kèm nhóm size và số khung theo API. */
interface KehoachPrintGroup {
  printId: number;
  print: string;
  nhomSize: string[];
  sizes: string[];
  soKhung: number | null;
  /** Màu (model) của các lệnh in dùng hình in này. Mỗi màu một TLKT nên số khung tính theo hình in. */
  colors?: string[];
}

export interface KehoachScheduledAssignment {
  ref: string;
  customer: string;
  season: string;
  day: string;
  machine: string | null;
  technology: string | null;
  technologyLabel: string;
  frameCode: string | null;
  requestId: string | null;
  nhomSize: string[];
  sizes: string[];
  theoNhomSize: boolean;
  details: KehoachScheduledPrint[];
  /** Các hình in của mã khung này (chỉ có ở assignment cấp khung). */
  printGroups?: KehoachPrintGroup[];
  /** Lệnh in của mã khung này bị API đánh dấu trễ (tồn từ trước). */
  late?: boolean;
  /** true: lệnh thuộc bản đã chốt; không có: lịch dự kiến, chưa chốt. */
  chot?: boolean;
  scheduledTotals: number[];
  pendingTotals: number[];
  shootStates: string[];
  /** Số khung của mã khung này theo API; null nếu API chưa có. */
  soKhung?: number | null;
  /** Ngày cần (firstNeeded) theo API, dạng YYYY-MM-DD. */
  needDate?: string | null;
  /** Model của khách và tên đơn (có màu) cắt từ orderKey; API chưa có trường màu riêng. */
  models?: KehoachModel[];
  /** printId của các lệnh in trong assignment này (hình in thực chạy ngày đó). */
  jobPrintIds?: number[];
}

interface KehoachModel {
  /** Mã model/màu trước dấu " · " (vd. Decathlon "8357551", khách KK "F9W"). */
  model: string;
  /** Phần sau " · " trong trường model, thường là khoảng size (vd. "8A-16A"). */
  note?: string | null;
  /** Tên trong orderKey dạng KHSX (vd. "PUSH UP ELENA BLACK"), gồm tên kiểu và màu; null nếu orderKey không có tên. */
  name: string | null;
}

/** "KHSX:DEC:scavi:115427|8357551|SS27/PUSH UP ELENA BLACK#1ihktil" -> "PUSH UP ELENA BLACK". */
/** Màu của một khung theo nhãn duyệt "Màu GH0 · CA SAU #5582 · …"; null nếu nhãn không ghi màu. */
export function kehoachFrameColors(label: string): string[] | null {
  const m = label.match(/^Màu ([^·]+?) · /);
  if (!m || m[1] === 'chưa rõ') return null;
  return m[1].split(',').map((c) => c.trim()).filter(Boolean);
}

/**
 * Ngày cần của phiếu khung theo màu chưa chụp: lấy ngày sớm nhất trong các màu còn khung chưa tích.
 * Không có thông tin màu thì dùng ngày cần cũ (lệnh sớm nhất của mã khung).
 */
export function kehoachPendingDate(req: { neededDate: string; selectedLayers: string[]; completedFrameIndices?: number[]; kehoachColorDays?: Record<string, string> }): string {
  const days = req.kehoachColorDays;
  if (!days || Object.keys(days).length === 0) return req.neededDate;
  const done = new Set(req.completedFrameIndices ?? []);
  const pending = new Set<string>();
  let colored = false;
  req.selectedLayers.forEach((label, idx) => {
    const colors = kehoachFrameColors(label);
    if (!colors) return;
    colored = true;
    if (!done.has(idx)) colors.forEach((c) => pending.add(c));
  });
  if (!colored) return req.neededDate;
  // Màu có lệnh lên máy nhưng API chưa có danh sách khung (không có nhãn nào ghi màu đó) vẫn là màu chưa chụp.
  const labelled = new Set(req.selectedLayers.flatMap((label) => kehoachFrameColors(label) ?? []));
  Object.keys(days).forEach((c) => { if (!labelled.has(c)) pending.add(c); });
  const dates = Array.from(pending).map((c) => days[c]).filter(Boolean).sort();
  return dates[0] ?? req.neededDate;
}

/** Ngày bắt đầu tồn: ngày cần gốc sớm nhất trong các màu còn khung chưa chụp. */
export function kehoachDueSince(req: PrepRequest): string {
  if (!req.kehoachDueDays) return kehoachPendingDate(req);
  const { '': base, ...colorDays } = req.kehoachDueDays;
  return kehoachPendingDate({ ...req, neededDate: base || req.neededDate, kehoachColorDays: colorDays });
}

/** Ngày cần gốc của các lệnh: API dồn lệnh trễ sang hôm nay (day), ngày thật nằm ở xDay. */
function kehoachJobDueDays(jobs: Array<{ day?: string | null; xDay?: string | null; model?: string | null }>): Record<string, string> | undefined {
  const due: Record<string, string> = {};
  for (const job of jobs) {
    const day = [kehoachPlanDay(job.xDay ?? ''), kehoachPlanDay(job.day ?? '')].filter(Boolean).sort()[0];
    if (!day) continue;
    for (const key of ['', kehoachModelCode(job.model)]) if (!due[key] || day < due[key]) due[key] = day;
  }
  return Object.keys(due).length ? due : undefined;
}

/** Ngày cần đã qua mà chưa chụp thì giữ nguyên, dù API dời sang ngày sau. Đơn cũ đã xong thì tính lại từ đơn mới. */
function carryDueDays(previous: PrepRequest, incoming: PrepRequest, today: string): Record<string, string> | undefined {
  const due = { ...incoming.kehoachDueDays };
  if (previous.status !== 'DA_XONG') {
    const old = previous.kehoachDueDays ?? (previous.plannedDate ? { '': previous.neededDate, ...previous.kehoachColorDays } : {});
    const labelled = new Set(incoming.selectedLayers.flatMap((label) => kehoachFrameColors(label) ?? []));
    for (const [color, day] of Object.entries(old)) {
      if (day < today && (!color || due[color] || labelled.has(color)) && (!due[color] || day < due[color])) due[color] = day;
    }
  }
  return Object.keys(due).length ? due : undefined;
}

/** Mã màu từ trường model: phần trước " · " (vd. "F9W · 8A-16A" -> "F9W"). */
function kehoachModelCode(model: string | null | undefined): string {
  return String(model ?? '').split('·')[0].trim();
}

function kehoachOrderName(orderKey: string | null | undefined): string | null {
  const m = orderKey?.match(/^KHSX:[^|]*\|[^|]*\|[^/]*\/(.+?)(?:#[0-9a-z]+)?$/i);
  return m?.[1].trim() || null;
}

function addKehoachModel(target: KehoachScheduledAssignment, job: KhungCanChupJob) {
  const [model, ...rest] = String(job.model ?? '').split('·').map((v) => v.trim());
  if (!model) return;
  const note = rest.filter(Boolean).join(' · ') || null;
  const name = kehoachOrderName(job.orderKey);
  const list = (target.models ??= []);
  const found = list.find((m) => m.model === model);
  if (!found) list.push({ model, note, name });
  else {
    if (!found.name && name) found.name = name;
    if (!found.note && note) found.note = note;
  }
}

const ALPHA_SIZE_RANK: Record<string, number> = {
  XXS: 1, '2XS': 1, XS: 2, S: 3, M: 4, L: 5, XL: 6, '2XL': 7, XXL: 7, '3XL': 8, XXXL: 8, '4XL': 9, '5XL': 10,
};

export function sortSizesNaturally(sizes: string[]): string[] {
  const unique = Array.from(new Set(sizes.map((v) => String(v ?? '').trim()).filter(Boolean)));
  return unique.sort((a, b) => {
    const ra = ALPHA_SIZE_RANK[a.toUpperCase()];
    const rb = ALPHA_SIZE_RANK[b.toUpperCase()];
    if (ra !== undefined && rb !== undefined) return ra - rb;
    const ma = a.match(/^(\d+)\s*([MYA]?)$/i);
    const mb = b.match(/^(\d+)\s*([MYA]?)$/i);
    if (ma && mb && ma[2].toUpperCase() === mb[2].toUpperCase()) {
      return Number(ma[1]) - Number(mb[1]);
    }
    return a.localeCompare(b, 'vi', { numeric: true });
  });
}

export function formatKehoachSizeSummary(nhomSize?: string[] | null, sizes?: string[] | null): string {
  const cleanNhom = Array.from(new Set((nhomSize ?? []).map((v) => String(v ?? '').trim()).filter(Boolean)));
  if (cleanNhom.length > 0) return cleanNhom.join(', ');
  const cleanSizes = sortSizesNaturally(sizes ?? []);
  if (cleanSizes.length === 0) return '';
  if (cleanSizes.length <= 4) return cleanSizes.join(', ');
  return `${cleanSizes[0]}->${cleanSizes[cleanSizes.length - 1]}`;
}

export function getKehoachTechnology(value: string): KehoachTechnology | undefined {
  const label = value.trim().toLowerCase();
  if (!label) return undefined;
  if (/\bdigital\b/i.test(label)) return 'digital';
  if (/^ov(?:al|l)?\s*\d/i.test(label) || label === 'ovl') return 'oval';
  const normalized = getMachineTechnologies(value)[0];
  return FACTORY_MACHINE_GROUPS.find((group) => group.label === normalized)?.id as KehoachTechnology | undefined;
}

interface KehoachKhungRow {
  rowId: number;
  khung: KehoachKhungMachineMap;
  note: string | null;
}

interface KehoachAdditionalFrame extends KehoachKhungRow {
  groupSizeId?: number | null;
}

interface KehoachSizeGroup {
  groupSizeId: number;
  groupSize: string;
  sizes: string[];
  khung: KehoachKhungRow[];
}

export interface KehoachFrameDetail {
  bangFilm: string | null;
  lua: string | null;
  mesh: number | null;
  khungXeo?: boolean | null;
  khungDp: string | null;
  soKhungDp?: number | null;
  tieuChuanChup: string | null;
  doDayKhung: string | null;
  soLanGat: string | null;
  soLanIn: number | null;
  soKhung: number | null;
  codeMuc: string | null;
  /** Nhóm dòng mực dùng chung khung (theo băng film) và số khung thật của nhóm: cột "Tổng số khung" trên Kế hoạch. */
  nhomKhung?: string | null;
  tongSoKhungNhom?: number | null;
}

interface KehoachFrameSummary {
  soKhung: number | null;
  soKhungXeo?: number | null;
  /** Số khung thật (cột "Tổng số khung"); soKhung cũ là tổng số lần in. */
  tongSoKhung?: number | null;
  khungChiTiet: KehoachFrameDetail[];
}

/**
 * API cũ tính soKhung = số lần in (vd. 12557 K3: lót bóng in 2 + màu in 3 = 5), còn Kế hoạch đọc cột "Tổng số khung" (= 1).
 * Có tongSoKhung thì dùng làm số khung; các dòng mực cùng nhomKhung gộp thành một dòng khung có số khung = tongSoKhungNhom.
 */
function withTotalFrameCount<T extends { soKhung?: number | null; tongSoKhung?: number | null }>(target: T): T {
  const total = positiveFrameCount(target.tongSoKhung);
  return total !== undefined && target.soKhung !== total ? { ...target, soKhung: total } : target;
}

function groupFrameRows(rows: KehoachFrameDetail[] | undefined): KehoachFrameDetail[] | undefined {
  if (!rows?.length || !rows.some((row) => row.nhomKhung != null && positiveFrameCount(row.tongSoKhungNhom))) return rows;
  const out: KehoachFrameDetail[] = [];
  const byGroup = new Map<string, KehoachFrameDetail[]>();
  for (const row of rows) {
    if (row.nhomKhung == null || !positiveFrameCount(row.tongSoKhungNhom)) { out.push(row); continue; }
    const list = byGroup.get(row.nhomKhung);
    if (list) { list.push(row); continue; }
    const group = [row];
    byGroup.set(row.nhomKhung, group);
    out.push(row);
  }
  const join = (list: KehoachFrameDetail[], pick: (row: KehoachFrameDetail) => string | number | null | undefined, sep = ' / ') => {
    const values = Array.from(new Set(list.map(pick).filter((v) => v != null && String(v).trim() !== '').map(String)));
    return values.length ? values.join(sep) : null;
  };
  return out.map((row) => {
    const list = row.nhomKhung != null ? byGroup.get(row.nhomKhung) : undefined;
    if (!list || list[0] !== row) return row;
    const passes = list.reduce((sum, item) => sum + (typeof item.soLanIn === 'number' ? item.soLanIn : 0), 0);
    return {
      ...row,
      lua: join(list, (item) => item.lua),
      khungXeo: list.some((item) => item.khungXeo) || row.khungXeo,
      khungDp: join(list, (item) => item.khungDp),
      tieuChuanChup: join(list, (item) => item.tieuChuanChup),
      doDayKhung: join(list, (item) => item.doDayKhung),
      soLanGat: join(list, (item) => item.soLanGat),
      codeMuc: join(list, (item) => item.codeMuc, ' + '),
      soLanIn: passes || row.soLanIn,
      soKhung: positiveFrameCount(row.tongSoKhungNhom) ?? row.soKhung,
    };
  });
}

function countAngledRows(rows: KehoachFrameDetail[] | undefined): number {
  return (rows ?? []).reduce((sum, row) => sum + (row.khungXeo ? getDetailFrameCount(row) || 1 : 0), 0);
}

function normalizeAngledFrameCount(
  current: number | null | undefined,
  totalFrames: number | null | undefined,
  rows: KehoachFrameDetail[] | undefined,
  grouped: boolean
): number | null | undefined {
  if (grouped) return countAngledRows(rows);
  const total = positiveFrameCount(totalFrames);
  const angled = positiveFrameCount(current);
  // API cũ để soKhungXeo theo số lần in (vd. 12327 K3: tongSoKhung=1 nhưng soKhungXeo=5).
  return total !== undefined && angled !== undefined && angled > total ? total : current;
}

function normalizeFrameSummary(summary: KehoachFrameSummary): KehoachFrameSummary {
  const next = withTotalFrameCount(summary);
  const rows = groupFrameRows(summary.khungChiTiet);
  const grouped = rows !== summary.khungChiTiet;
  const soKhungXeo = normalizeAngledFrameCount(next.soKhungXeo, next.soKhung, rows, grouped);
  if (!grouped && soKhungXeo === next.soKhungXeo) return next;
  return { ...next, ...(grouped ? { khungChiTiet: rows ?? [] } : {}), soKhungXeo };
}

function normalizeKhungTotals(response: KehoachKhungResponse): KehoachKhungResponse {
  return {
    ...response,
    items: (response?.items ?? []).map((item) => item.soKhung
      ? { ...item, soKhung: Object.fromEntries(Object.entries(item.soKhung).map(([tech, summary]) => [tech, summary ? normalizeFrameSummary(summary) : summary])) }
      : item),
  };
}

/** Như normalizeKhungTotals cho /khung-can-chup: mục khung, hình in (kèm dòng mực) và lệnh đều đọc tongSoKhung. */
export function normalizeKhungCanChupTotals(response: KhungCanChupResponse): KhungCanChupResponse {
  const job = (j: KhungCanChupJob) => withTotalFrameCount(j);
  return {
    ...response,
    items: (response.items ?? []).map((item) => ({
      ...withTotalFrameCount(item),
      prints: (item.prints ?? []).map((print) => {
        const next = withTotalFrameCount(print);
        const rows = groupFrameRows(print.khungChiTiet);
        const grouped = rows !== print.khungChiTiet;
        const soKhungXeo = normalizeAngledFrameCount(next.soKhungXeo, next.soKhung, rows, grouped);
        if (!grouped && soKhungXeo === next.soKhungXeo) return next;
        return { ...next, ...(grouped ? { khungChiTiet: rows } : {}), soKhungXeo };
      }),
      jobs: (item.jobs ?? []).map(job),
    })),
    chuaCoMaKhung: response.chuaCoMaKhung?.map(job),
    chuaKhopHinhIn: response.chuaKhopHinhIn?.map(job),
  };
}

export interface KehoachKhungItem {
  customer: string;
  ref: string;
  color: string;
  season: string;
  sku: string;
  printId: number;
  print: string;
  than: string | null;
  sizeGroups: KehoachSizeGroup[];
  khungChung: KehoachAdditionalFrame[];
  khungNhomKhac: KehoachAdditionalFrame[];
  soKhung?: Partial<Record<keyof KehoachKhungMachineMap, KehoachFrameSummary>>;
}

export interface KehoachKhungResponse {
  builtAt?: string;
  asOf: string;
  syncRun: number;
  ref: string;
  season: string | null;
  seasonsForRef: string[];
  count: number;
  machines: Record<keyof KehoachKhungMachineMap, string>;
  items: KehoachKhungItem[];
}

function getDetailFrameCount(row: KehoachFrameDetail): number {
  return typeof row.soKhung === 'number' && Number.isSafeInteger(row.soKhung) && row.soKhung > 0 ? row.soKhung : 0;
}

function positiveFrameCount(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function getPlannedKehoachFrameLists(response: KehoachKhungResponse | null, plan: KehoachPlannedTechnology[]) {
  return plan.map(({ ref, technology, machines, seasons, nhomSize, sizes, theoNhomSize, scheduledTotals, pendingTotals, shootStates, details }) => {
    const refKey = kehoachRefKey(ref);
    const relevant = (response?.items ?? []).filter((item) =>
      (!seasons.length || seasons.includes(kehoachRefKey(item.season ?? ''))) && item.soKhung?.[technology]);
    const exact = relevant.filter((item) => kehoachRefKey(item.ref) === refKey);
    const responseRef = kehoachRefKey(response?.ref ?? '');
    const normalized = relevant.filter((item) => {
      const itemRef = kehoachRefKey(item.ref);
      return itemRef && (responseRef === refKey || responseRef === itemRef) && refKey.startsWith(`${itemRef}-`);
    });
    const variants = exact.length ? exact : normalized;
    const technical = variants.map((item) => ({
      print: item.print,
      rows: item.soKhung?.[technology]?.khungChiTiet ?? [],
      total: positiveFrameCount(item.soKhung?.[technology]?.soKhung),
      soKhungXeo: positiveFrameCount(item.soKhung?.[technology]?.soKhungXeo),
    }));
    const pending = shootStates.includes('chua');
    const complete = shootStates.length > 0 && shootStates.every((state) => state === 'dat' || state === 'khong_ap_dung');
    const planned = pending && pendingTotals.length ? pendingTotals : scheduledTotals;
    const counts = [...new Set(planned.length ? planned : technical.flatMap((entry) => entry.total ?? []))];
    const conflictingTotals = counts.length > 1 ? counts.sort((a, b) => a - b) : [];
    const total = counts.length === 1 ? counts[0] : 0;
    const candidates = (exact.length || !details.length ? [...details, ...technical] : details).filter(({ rows }) => rows.length).map((entry) => ({
      ...entry, detailCount: entry.rows.reduce((sum, row) => sum + getDetailFrameCount(row), 0),
    }));
    const reference = candidates.find((entry) => entry.detailCount === total) ?? candidates[0];
    const xeoFromRows = (reference?.rows ?? []).reduce(
      (sum, row) => sum + (row.khungXeo ? getDetailFrameCount(row) || 1 : 0),
      0
    );
    const angledFrames = reference?.soKhungXeo ?? (xeoFromRows > 0 ? xeoFromRows : 0);
    return {
      ref,
      technology,
      label: response?.machines[technology] || FACTORY_MACHINE_GROUPS.find((group) => group.id === technology)?.label || technology,
      machines,
      seasons,
      nhomSize,
      sizes,
      theoNhomSize,
      total,
      angledFrames,
      framesToShoot: complete ? 0 : pending && total > 0 ? total : null,
      conflictingTotals,
      rows: reference?.rows ?? [],
      detailCount: reference?.detailCount ?? 0,
      print: reference?.print ?? '',
    };
  });
}

export type PlannedKehoachFrameList = ReturnType<typeof getPlannedKehoachFrameLists>[number];

export const KEHOACH_FRAME_COLUMNS = [
  ['Bảng Film', (row) => row.bangFilm],
  ['Lụa', (row) => row.lua || row.mesh],
  ['Khung xéo', (row) => (row.khungXeo ? 'Xéo' : '')],
  ['Khung DP', (row) => row.khungDp],
  ['Tiêu chuẩn chụp', (row) => row.tieuChuanChup],
  ['Độ dày khung', (row) => row.doDayKhung],
  ['Số lần gạt', (row) => row.soLanGat],
  ['Số lần in', (row) => row.soLanIn],
  ['Số khung chi tiết', (row) => row.soKhung],
  ['Code mực', (row) => row.codeMuc],
] satisfies [string, (row: KehoachFrameDetail) => string | number | null][];

const KEHOACH_PROXY_PATH = '/api/kehoach/public/khung';
export const KEHOACH_CAN_CHUP_URL = 'https://kehoach.inkava.com.vn/api/public/khung-can-chup';
const KEHOACH_CAN_CHUP_PROXY_PATH = '/api/kehoach/public/khung-can-chup';

interface KhungCanChupJob {
  source: 'chot' | 'book' | string;
  day: string;
  side: string;
  machine: string | null;
  machineType?: string | null;
  line: string | null;
  start: string | null;
  end: string | null;
  customer: string;
  ref: string;
  model: string;
  season: string | null;
  po: string | null;
  pcs: number | null;
  due: string | null;
  orderKey: string | null;
  tre?: boolean;
  xDay?: string | null;
  printId: number | null;
  soKhung?: number | null;
  print: string | null;
  than: string | null;
  nhomSize?: string[] | null;
  idGroupSize?: number[] | null;
  sizes?: string[] | null;
  nhomSizeNguon?: string | null;
  /** Các bộ khung API cho là có thể dùng cho lệnh này. */
  khungUngVien?: string[] | null;
  /** Mã khung của cùng hình in ở các công nghệ khác, theo công nghệ (vd. { oval: ['244OV_G2_UPF'] }). */
  khungMayKhac?: Record<string, string[] | null> | null;
  jobId?: number | string | null;
  tongSoKhung?: number | null;
  chupKhung?: {
    state: string;
    label: string;
    deadline: string | null;
    overdue?: boolean;
  };
}

interface KhungCanChupItem {
  machineType: string;
  machineLabel: string;
  khung: string;
  nhomSize?: string[] | null;
  idGroupSize?: number[] | null;
  sizes?: string[] | null;
  theoNhomSize?: boolean | null;
  note: string | null;
  firstNeeded: string;
  firstNeededSource: 'chot' | 'book' | string;
  firstMachine: string | null;
  soKhung?: number | null;
  tongSoKhung?: number | null;
  chupKhung: {
    state: 'dat' | 'chua' | 'khong_ap_dung' | 'khong_ro' | string;
    label: string;
    deadline: string | null;
  };
  prints: Array<{
    printId: number;
    print: string;
    ref: string;
    season: string | null;
    nhomSize?: string[] | null;
    idGroupSize?: number[] | null;
    sizes?: string[] | null;
    theoNhomSize?: boolean | null;
    soKhung?: number | null;
    soKhungXeo?: number | null;
    tongSoKhung?: number | null;
    khungChiTiet?: KehoachFrameDetail[];
  }>;
  jobCount: number;
  jobs: KhungCanChupJob[];
}

export interface KhungCanChupResponse {
  from: string;
  to: string;
  today: string;
  asOf: {
    syncRun: number;
    syncAt: string;
    datasetVersion: number;
    datasetAsOf: string;
  };
  count: number;
  items: KhungCanChupItem[];
  chuaCoMaKhung?: KhungCanChupJob[];
  chuaKhopHinhIn?: KhungCanChupJob[];
  boQuaChuaVeHang?: number;
  /** Tên công nghệ theo mã, vd. { k3: 'K3', mtd: 'MTĐ' }. */
  machines?: Record<string, string>;
}

/** Mã "khung" của phiếu tạo từ lệnh API chưa có mã khung (mỗi công nghệ, mã hàng, mùa một phiếu). */
const KEHOACH_NO_FRAME_CODE = 'CHUA-CO-MA-KHUNG';
const OVAL_FAMILY = new Set(['mtd', 'oval', 'digital']);
const jobIdentity = (job: KhungCanChupJob) =>
  job.jobId != null ? String(job.jobId) : JSON.stringify([job.day, job.machine, job.ref, job.model, job.printId, job.po]);

/**
 * Mã khung OV dùng chung cho MTĐ và Oval, nên API có khi xếp lệnh Digital/Oval (máy OV14) vào mục khung ghi công nghệ MTĐ
 * (vd. 309423 trên OV14 nằm dưới mục mtd 244OV_G2_UPF, lệnh khai khungMayKhac.oval = 244OV_G2_UPF) và ngược lại.
 * (vd. 310977 trên MTD3 nằm dưới mục oval 285OV_DB2C_OR+NEO). Lệnh như vậy app từng bỏ vì khác công nghệ, nên mất khỏi Lịch chụp.
 * Nhận lệnh vào mục khi cùng họ Oval (MTĐ/Oval/Digital) và lệnh chưa nằm trong mục nào đúng công nghệ của nó.
 */
export function alignOvalFamilyJobs(response: KhungCanChupResponse): KhungCanChupResponse {
  const items = response.items ?? [];
  const covered = new Set<string>();
  for (const item of items) for (const job of item.jobs ?? []) if (job.machineType === item.machineType) covered.add(jobIdentity(job));
  return {
    ...response,
    items: items.map((item) => {
      let changed = false;
      const jobs = (item.jobs ?? []).map((job) => {
        if (!job.machineType || job.machineType === item.machineType) return job;
        if (!OVAL_FAMILY.has(job.machineType) || !OVAL_FAMILY.has(item.machineType) || covered.has(jobIdentity(job))) return job;
        changed = true;
        return { ...job, machineType: item.machineType };
      });
      return changed ? { ...item, jobs } : item;
    }),
  };
}

const kehoachRefKey = (ref: string) => ref.trim().normalize('NFC').toUpperCase();
const kehoachPlanDay = (value: string | undefined) => value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';

/** Tách mã khung thành gốc và size, vd. "77M_G2_SIZE S" → "77M_G2" + "SIZE S". */
export function parseFrameSizeFamily(groupSize: string): { baseCode: string; sizeTag: string } | null {
  const trimmed = groupSize.trim();
  const sizeMatch = trimmed.match(/^(.+?)[\s_]+(SIZE\s*[\w+\-/]+)$/i);
  if (sizeMatch && sizeMatch[1].trim().length >= 3) {
    return { baseCode: sizeMatch[1].trim(), sizeTag: sizeMatch[2].trim() };
  }
  const sNumMatch = trimmed.match(/^(.+?)_(S\d+)$/i);
  if (sNumMatch && sNumMatch[1].trim().length >= 3) {
    return { baseCode: sNumMatch[1].trim(), sizeTag: sNumMatch[2].trim().toUpperCase() };
  }
  return null;
}

/** Khóa các size cùng một group size: cùng công nghệ, mã hàng, PO và gốc mã khung. Rỗng nếu mã khung không chia size. */
export function sizeFamilyKey(machineType: string, ref: string, season: string | null | undefined, khung: string): string {
  const base = parseFrameSizeFamily(khung)?.baseCode;
  return base ? [machineType, kehoachRefKey(ref), kehoachRefKey(season ?? ''), kehoachRefKey(base)].join('|') : '';
}

function buildKehoachRequestId(machineType: string, khung: string, ref: string): string {
  return `KCC-REQ:${encodeURIComponent(machineType)}:${encodeURIComponent(khung)}:${encodeURIComponent(kehoachRefKey(ref))}`;
}

export function getKehoachScheduledAssignments(response: KhungCanChupResponse): KehoachScheduledAssignment[] {
  const jobs = new Map<string, { assignment: KehoachScheduledAssignment; frames: Map<string, KehoachScheduledAssignment> }>();
  const jobKey = (job: KhungCanChupJob, countFrames = true) => {
    const day = kehoachPlanDay(job.day);
    if (!job.ref?.trim() || !day || (response.from && day < response.from) || (response.to && day > response.to) ||
        !/^(chot|lich)$/.test(job.source)) return undefined;
    const technology = job.machineType || null;
    const season = (job.season ?? '').trim().toUpperCase();
    const key = JSON.stringify([kehoachRefKey(job.ref), season, day, job.machine ?? null, technology]);
    let entry = jobs.get(key);
    if (!entry) {
      entry = {
        assignment: {
          ref: job.ref, customer: job.customer || '', season, day, machine: job.machine ?? null, technology,
          technologyLabel: FACTORY_MACHINE_GROUPS.find((group) => group.id === technology)?.label || technology || '',
          frameCode: null, requestId: null, nhomSize: [], sizes: [], theoNhomSize: false, details: [], scheduledTotals: [], pendingTotals: [], shootStates: [],
        },
        frames: new Map(),
      };
      jobs.set(key, entry);
    }
    if (job.source === 'chot') {
      entry.assignment.chot = true;
      for (const frame of entry.frames.values()) frame.chot = true;
    }
    if (!countFrames) return entry;
    const shooting = job.chupKhung?.state || 'khong_ro';
    const quantity = positiveFrameCount(job.soKhung);
    const { scheduledTotals, pendingTotals, shootStates } = entry.assignment;
    if (!shootStates.includes(shooting)) shootStates.push(shooting);
    if (quantity !== undefined) {
      if (!scheduledTotals.includes(quantity)) scheduledTotals.push(quantity);
      if (shooting === 'chua' && !pendingTotals.includes(quantity)) pendingTotals.push(quantity);
    }
    return entry;
  };
  for (const item of response.items ?? []) {
    for (const job of item.jobs ?? []) {
      // Lệnh không rõ size (vd. 125427, TS-301, 12328 ngày 17/12): vẫn lên lịch máy cho khớp API, nhưng không gắn bộ khung size nào.
      const ambiguous = isAmbiguousSizeJob(item, job);
      const entry = jobKey(job, !ambiguous);
      if (!entry) continue;
      addKehoachModel(entry.assignment, job);
      if (ambiguous || !job.machineType || job.machineType !== item.machineType) continue;
      for (const print of item.prints ?? []) {
        const assignment = entry.assignment;
        if (kehoachRefKey(print.ref) === kehoachRefKey(job.ref) &&
            (!assignment.season || !print.season || kehoachRefKey(print.season) === assignment.season) &&
            print.khungChiTiet?.length && !assignment.details.some((detail) => detail.printId === print.printId)) {
          assignment.details.push({
            printId: print.printId,
            print: print.print,
            soKhungXeo: positiveFrameCount(print.soKhungXeo),
            rows: print.khungChiTiet,
          });
        }
      }
      if (!item.khung) continue;
      const requestId = buildKehoachRequestId(item.machineType, item.khung, job.ref);
      const itemNhom = Array.from(new Set([...(job.nhomSize ?? []), ...(item.nhomSize ?? [])].filter(Boolean)));
      const itemSizes = Array.from(new Set([...(job.sizes ?? []), ...(item.sizes ?? [])].filter(Boolean)));
      const jobLate = Boolean(job.tre) || Boolean(job.xDay && response.today && kehoachPlanDay(job.xDay) < response.today);
      const existingFrame = entry.frames.get(requestId);
      if (existingFrame && jobLate) existingFrame.late = true;
      const assignment = existingFrame ?? {
        late: jobLate || undefined,
        ...entry.assignment,
        technologyLabel: item.machineLabel || entry.assignment.technologyLabel,
        frameCode: item.khung,
        requestId,
        nhomSize: itemNhom,
        sizes: itemSizes,
        theoNhomSize: Boolean(item.theoNhomSize),
        printGroups: (item.prints ?? [])
          .filter((print) => kehoachRefKey(print.ref) === kehoachRefKey(job.ref))
          .map((print) => ({
            printId: print.printId,
            print: print.print,
            nhomSize: (print.nhomSize ?? []).filter(Boolean),
            sizes: (print.sizes ?? []).filter(Boolean),
            soKhung: positiveFrameCount(print.soKhung) ?? null,
            colors: Array.from(new Set((item.jobs ?? [])
              .filter((j) => j.printId === print.printId && kehoachRefKey(j.ref || '') === kehoachRefKey(job.ref))
              .map((j) => kehoachModelCode(j.model))
              .filter(Boolean))),
          })),
        soKhung: positiveFrameCount(item.soKhung) ?? null,
        needDate: kehoachPlanDay(item.firstNeeded) || null,
        models: [],
        jobPrintIds: [],
      };
      addKehoachModel(assignment, job);
      if (job.printId != null && !(assignment.jobPrintIds ??= []).includes(job.printId)) assignment.jobPrintIds.push(job.printId);
      entry.frames.set(requestId, assignment);
    }
  }
  // Lệnh chưa có mã khung: vẫn là lệnh in theo lịch, gắn vào phiếu "Không có mã khung" của công nghệ và mã hàng đó.
  for (const job of [...(response.chuaCoMaKhung ?? []), ...(response.chuaKhopHinhIn ?? [])]) {
    const entry = jobKey(job);
    if (!entry) continue;
    addKehoachModel(entry.assignment, job);
    if (!job.machine || !job.machineType) continue;
    const season = (job.season ?? '').trim();
    const requestId = buildKehoachRequestId(job.machineType, season ? `${KEHOACH_NO_FRAME_CODE}:${season}` : KEHOACH_NO_FRAME_CODE, job.ref);
    const jobLate = Boolean(job.tre) || Boolean(job.xDay && response.today && kehoachPlanDay(job.xDay) < response.today);
    const existing = entry.frames.get(requestId);
    const jobFrames = positiveFrameCount(job.soKhung) ?? null;
    if (existing && jobLate) existing.late = true;
    if (existing && jobFrames && (!existing.soKhung || jobFrames > existing.soKhung)) existing.soKhung = jobFrames;
    const assignment = existing ?? {
      ...entry.assignment,
      late: jobLate || undefined,
      technologyLabel: response.machines?.[job.machineType] || entry.assignment.technologyLabel,
      frameCode: null,
      requestId,
      soKhung: jobFrames,
      nhomSize: (job.nhomSize ?? []).filter(Boolean),
      sizes: (job.sizes ?? []).filter(Boolean),
      models: [],
      jobPrintIds: [],
    };
    addKehoachModel(assignment, job);
    if (job.printId != null && !(assignment.jobPrintIds ??= []).includes(job.printId)) assignment.jobPrintIds.push(job.printId);
    entry.frames.set(requestId, assignment);
  }
  return [...jobs.values()].flatMap(({ assignment, frames }) => frames.size ? [...frames.values()] : [assignment])
    .sort((a, b) => a.day.localeCompare(b.day) || a.ref.localeCompare(b.ref) || (a.machine ?? '').localeCompare(b.machine ?? ''));
}

export interface PlannedFrame {
  key: string;
  /** Phiếu chụp của từng mã hàng dùng khung này. */
  requestIds: string[];
  frameCode: string;
  technology: string;
  shootState: string;
  soKhung: number | null;
  nhomSize: string[];
  refs: string[];
  customers: string[];
  machines: string[];
  pcs: number;
  /** Lượt chạy sớm nhất trong phần lịch đang xét. */
  first: { day: string; start: string | null; machine: string | null };
  /** Mọi lệnh của khung đều không rõ size, API gắn cho nhiều bộ khung. */
  sizeUnclear: boolean;
}

/** Mã khung có lệnh trong bản chốt (chot) hoặc lịch dự kiến chưa chốt (lich), sớm nhất trước; kèm các mã hàng đã có lịch mà API chưa có mã khung. */
export function getPlannedFrames(response: KhungCanChupResponse, source: 'chot' | 'lich'): { frames: PlannedFrame[]; refsWithoutCode: string[] } {
  // Ngày sản xuất tính từ 06:00, nên giờ 00:00-05:59 là cuối ngày; chưa có giờ thì xếp sau cùng trong ngày.
  const order = (job: { day: string; start: string | null }) =>
    `${kehoachPlanDay(job.day)} ${!job.start ? '2' : job.start < '06:00' ? '1' : '0'}${job.start ?? ''}`;
  const unique = (values: (string | null | undefined)[]) => Array.from(new Set(values.filter((v): v is string => Boolean(v))));
  const frames = (response.items ?? []).flatMap((item): PlannedFrame[] => {
    // Một lệnh có nhiều hình in thì lặp lại trong mục khung, chỉ cộng số lượng một lần.
    const jobs = [...new Map((item.jobs ?? [])
      .filter((job) => job.source === source && job.machineType === item.machineType && kehoachPlanDay(job.day))
      .map((job) => [JSON.stringify([job.jobId, job.day, job.machine, job.start, job.ref, job.model, job.po, job.pcs]), job] as const)).values()]
      .sort((a, b) => order(a).localeCompare(order(b)));
    if (!item.khung || !jobs.length) return [];
    return [{
      key: `${item.machineType}:${item.khung}`,
      requestIds: unique(jobs.map((job) => buildKehoachRequestId(item.machineType, item.khung, job.ref))),
      frameCode: item.khung,
      technology: FACTORY_MACHINE_GROUPS.find((group) => group.id === item.machineType)?.label || item.machineLabel,
      shootState: item.chupKhung?.state || 'khong_ro',
      soKhung: positiveFrameCount(item.soKhung) ?? null,
      nhomSize: unique(item.nhomSize ?? []),
      refs: unique(jobs.map((job) => job.ref)),
      customers: unique(jobs.map((job) => job.customer)),
      machines: unique(jobs.map((job) => job.machine)),
      pcs: jobs.reduce((sum, job) => sum + (job.pcs ?? 0), 0),
      first: { day: kehoachPlanDay(jobs[0].day), start: jobs[0].start, machine: jobs[0].machine },
      sizeUnclear: jobs.every((job) => isAmbiguousSizeJob(item, job)),
    }];
  }).sort((a, b) => order(a.first).localeCompare(order(b.first)) || a.frameCode.localeCompare(b.frameCode));
  const refsWithoutCode = unique([...(response.chuaCoMaKhung ?? []), ...(response.chuaKhopHinhIn ?? [])]
    .filter((job) => job.source === source).map((job) => job.ref)).sort();
  return { frames, refsWithoutCode };
}

function findKehoachAssignmentsForRef(assignments: KehoachScheduledAssignment[], ref: string) {
  const key = kehoachRefKey(ref);
  if (!key) return [];
  return assignments.filter((entry) => kehoachRefKey(entry.ref) === key);
}

export function findKehoachAssignmentsForStyle(assignments: KehoachScheduledAssignment[], styleCode: string) {
  const key = kehoachRefKey(styleCode);
  const exact = findKehoachAssignmentsForRef(assignments, key);
  if (exact.length || !key || key.includes('-')) return exact;
  return assignments.filter((entry) => kehoachRefKey(entry.ref).startsWith(`${key}-`));
}

/** Các ngày kế hoạch cho lệnh chạy của một phiếu: theo id phiếu, không có thì theo mã hàng cùng công nghệ. */
export function kehoachRequestDays(
  assignments: KehoachScheduledAssignment[],
  req: { id: string; styleCode: string; machine: string }
): string[] {
  const byId = assignments.filter((a) => a.requestId === req.id);
  if (byId.length) return byId.map((a) => a.day);
  const tech = getKehoachTechnology(req.machine);
  return findKehoachAssignmentsForStyle(assignments, req.styleCode).filter((a) => !tech || a.technology === tech).map((a) => a.day);
}

/**
 * Phiếu đã xếp có nằm trong danh sách chụp của ngày `day` không: ngày xếp đúng ngày đó, hoặc kế hoạch còn cho chạy ngày đó
 * (mã xếp từ ngày trước). Phiếu tồn không nằm ở đây, chỉ nằm trong menu Tồn chưa chụp. Dùng chung cho danh sách ngày, số trên thanh ngày và số ở menu.
 */
export function isRequestListedOnDay(
  req: { status: string; orderCancelled?: boolean; kehoachLate?: boolean; plannedDate?: string; neededDate: string },
  day: string,
  runDays: readonly string[]
): boolean {
  if (req.status !== 'DA_XEP' || req.orderCancelled || req.kehoachLate) return false;
  return runDays.includes(day) || (req.plannedDate || req.neededDate) === day;
}

export function getKehoachPlannedMachineLabel(assignments: KehoachScheduledAssignment[]) {
  return [...new Set(assignments.map(({ machine, technologyLabel }) =>
    machine && technologyLabel ? `${technologyLabel} (${machine})` : machine || technologyLabel,
  ).filter(Boolean))].join(' / ');
}

function matchKehoachDemandAssignments(demand: DemandOrder, assignments: KehoachScheduledAssignment[]) {
  if (!assignments.length) return [];
  const frameCodes = new Set(
    demand.groupSizes.map((gs) => gs.groupSize.trim().toUpperCase()).filter(Boolean)
  );
  const byFrame = demand.id.startsWith('KCC-V1:')
    ? assignments.filter((assignment) => {
        if (assignment.frameCode && frameCodes.has(assignment.frameCode.trim().toUpperCase())) return true;
        return demand.groupSizes.some(
          (gs) => assignment.requestId && gs.id === assignment.requestId.replace('KCC-REQ:', 'KCC-KHUNG:')
        );
      })
    : [];
  const byStyle = findKehoachAssignmentsForStyle(assignments, demand.styleCode);
  const matched = byFrame.length ? byFrame : byStyle;
  if (!matched.length) return [];
  const technologies = getMachineTechnologies(demand.machine).map(getKehoachTechnology);
  const sameTech = matched.filter((assignment) => technologies.some((tech) => tech === assignment.technology));
  // If Planning API moved this style to a different machine/technology (e.g. Bàn -> Oval),
  // return the live Planning API assignments instead of dropping or keeping stale technology.
  // Bộ khung theo API (KCC-V1) thuộc đúng một công nghệ: không kéo khung Bàn, K3, BTĐ, MTĐ sang máy Oval
  // chỉ vì cùng mã hàng. Công nghệ này không có lệnh chạy trong lịch thì không có lịch.
  if (demand.id.startsWith('KCC-V1:') && technologies.some(Boolean)) return sameTech;
  return sameTech.length ? sameTech : matched;
}

export function projectKehoachDemandForSearch(demand: DemandOrder, assignments: KehoachScheduledAssignment[], query: string): DemandOrder | null {
  if (!assignments.length) return demand;
  const matching = matchKehoachDemandAssignments(demand, assignments);
  const first = matching[0];
  if (!first) return demand.type === 'SAN_XUAT' ? null : demand;
  return {
    ...demand,
    styleCode: query.trim() || first.ref || demand.styleCode,
    machine: getKehoachPlannedMachineLabel(matching) || demand.machine || 'Chưa gán máy',
    productionDate: first.day || demand.productionDate,
  };
}

export function syncDemandMachineWithKehoach(demand: DemandOrder, assignments: KehoachScheduledAssignment[]): DemandOrder {
  if (!assignments.length) return demand;
  const matching = matchKehoachDemandAssignments(demand, assignments);
  if (!matching.length) return demand;
  const liveMachine = getKehoachPlannedMachineLabel(matching);
  if (!liveMachine) return demand;
  return {
    ...demand,
    machine: liveMachine,
    productionDate: matching[0]?.day || demand.productionDate,
  };
}

export function getKehoachAssignedTechnologies(assignments: KehoachScheduledAssignment[]): KehoachPlannedTechnology[] {
  const technologyPlans = new Map<string, KehoachPlannedTechnology>();
  for (const { ref, technology: sourceTechnology, machine, season, nhomSize, sizes, theoNhomSize, scheduledTotals, pendingTotals, shootStates, details } of assignments) {
    const technology = FACTORY_MACHINE_GROUPS.find((group) => group.id === sourceTechnology)?.id as KehoachTechnology | undefined;
    if (!technology) continue;
    const key = JSON.stringify([kehoachRefKey(ref), technology]);
    const plan: KehoachPlannedTechnology = technologyPlans.get(key) ?? {
      ref, technology, machines: [], seasons: [], nhomSize: [], sizes: [], theoNhomSize: false, scheduledTotals: [], pendingTotals: [], shootStates: [], details: [],
    };
    if (machine && !plan.machines.includes(machine)) plan.machines.push(machine);
    if (season && !plan.seasons.includes(season)) plan.seasons.push(season);
    for (const ns of nhomSize ?? []) if (ns && !plan.nhomSize.includes(ns)) plan.nhomSize.push(ns);
    for (const sz of sizes ?? []) if (sz && !plan.sizes.includes(sz)) plan.sizes.push(sz);
    if (theoNhomSize) plan.theoNhomSize = true;
    for (const total of scheduledTotals) if (!plan.scheduledTotals.includes(total)) plan.scheduledTotals.push(total);
    for (const total of pendingTotals) if (!plan.pendingTotals.includes(total)) plan.pendingTotals.push(total);
    for (const state of shootStates) if (!plan.shootStates.includes(state)) plan.shootStates.push(state);
    for (const detail of details) if (!plan.details.some((entry) => entry.printId === detail.printId)) plan.details.push(detail);
    technologyPlans.set(key, plan);
  }
  return [...technologyPlans.values()];
}

async function readKhungCanChupResponse<T>(
  read: (response: Response) => Promise<T>,
  from?: string,
  to?: string,
  signal?: AbortSignal
): Promise<T> {
  const params = new URLSearchParams();
  if (from?.trim()) params.set('from', from.trim());
  if (to?.trim()) params.set('to', to.trim());
  const qs = params.toString();

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  // Dài hơn giới hạn của server (40 giây) và nginx (45 giây) để nhận được lỗi cụ thể từ server.
  const timer = window.setTimeout(() => controller.abort(new Error('API Kế hoạch phản hồi quá lâu. Vui lòng thử tải lại.')), 50_000);
  try {
    const useBackendProxy = isServerApiMode();
    const { apiBaseUrl } = getDataSourceInfo();
    const endpoint = useBackendProxy
      ? `${apiBaseUrl}/kehoach/public/khung-can-chup${qs ? `?${qs}` : ''}`
      : `${KEHOACH_CAN_CHUP_PROXY_PATH}${qs ? `?${qs}` : ''}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (useBackendProxy) {
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(endpoint, {
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt/phút của server Kế hoạch. Vui lòng thử lại sau ít giây.');
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { message?: string; error?: string } | null;
      if (res.status === 401 || res.status === 403) {
        throw new Error(body?.error === 'Chưa đăng nhập.'
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          : `API Kế hoạch từ chối truy cập (HTTP ${res.status}). Kiểm tra khóa API trên server.`);
      }
      const detail = body?.message || body?.error;
      throw new Error(`API Kế hoạch trả về HTTP ${res.status}${detail ? ` (${detail})` : ''}.`);
    }
    return await read(res);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Lệnh không có nhóm size (nhomSize/sizes rỗng) mà API gắn cho nhiều bộ khung chia theo nhóm size (khungUngVien > 1)
 * thì không biết lệnh in size nào: bỏ lệnh đó khỏi các bộ khung, không tính khung cần chụp.
 * Vd LCB-TE8106: dòng GH0 Bản Chốt 12/12 không có nhóm size bị gắn vào cả S1, S2, S3; chỉ lệnh F9W (8A-16A → S3) là đúng.
 */
function isAmbiguousSizeJob(item: Pick<KhungCanChupItem, 'theoNhomSize'>, job: KhungCanChupJob): boolean {
  const noSize = !(job.nhomSize?.length) && !(job.sizes?.length);
  return Boolean(item.theoNhomSize) && noSize && (job.khungUngVien?.length ?? 0) > 1;
}

export function dropAmbiguousSizeJobs(response: KhungCanChupResponse): KhungCanChupResponse {
  return {
    ...response,
    items: (response.items ?? []).map((item) => {
      const jobs = (item.jobs ?? []).filter((job) => !isAmbiguousSizeJob(item, job));
      return jobs.length === (item.jobs ?? []).length ? item : { ...item, jobs };
    }),
  };
}

export function fetchKhungCanChup(from?: string, to?: string, signal?: AbortSignal): Promise<KhungCanChupResponse> {
  // Lệnh không rõ size chỉ bị bỏ khi tính khung cần chụp (map*), lịch máy vẫn giữ.
  return readKhungCanChupResponse(async (response) => alignOvalFamilyJobs(normalizeKhungCanChupTotals(await response.json())), from, to, signal);
}

export function fetchKhungCanChupRawJson(): Promise<Blob> {
  return readKhungCanChupResponse(async (response) => {
    if (!/^(?:application|text)\/(?:[\w.-]+\+)?json\s*(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
      throw new Error('API Kế hoạch không trả về dữ liệu JSON.');
    }
    return new Blob([await response.arrayBuffer()], { type: 'application/json; charset=utf-8' });
  });
}

function minusOneDayIso(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * Thông số làm nên cái khung, lấy từ khóa khung: film, lụa, xéo, tiêu chuẩn chụp, độ dày. Khác code mực vẫn tận dụng được khung
 * (Phòng Bảng xác nhận 30/12/2026). Tên film hay lặp ("1/1") nên nơi gọi phải so thêm hình in. Khung tạm (chưa có chi tiết): null.
 */
export function physicalFrameKey(key: string): string | null {
  const json = key.replace(/^P\d+\|/, '').replace(/(:\d+)?(#\d+)?$/, '');
  if (!json.startsWith('[')) return null;
  const [film, , lua, mesh, xeo, , standard, thickness] = JSON.parse(json) as string[];
  return [film, lua || mesh, xeo, standard, thickness].map((v) => v.replace(/\s+/g, '').toUpperCase()).join('|');
}

export function buildChecklistFromRows(
  printName: string,
  rows: KehoachFrameDetail[],
  technologyTotal?: number
): { keys: string[]; labels: string[] } {
  const keys: string[] = [];
  const labels: string[] = [];
  const occurrences = new Map<string, number>();
  const rawEntries: Array<{ signature: string; details: string; quantity: number }> = [];

  for (const row of rows) {
    const quantity = getDetailFrameCount(row);
    if (!quantity) continue;
    const data = [row.bangFilm, row.codeMuc, row.lua, row.mesh, row.khungXeo, row.khungDp, row.tieuChuanChup, row.doDayKhung, row.soLanGat, row.soLanIn];
    const signature = JSON.stringify(data.map((value) => String(value ?? '').trim().normalize('NFC')));
    const details = [
      printName,
      row.bangFilm && `Film ${row.bangFilm}`,
      row.codeMuc,
      (row.lua || row.mesh) && `Lụa ${row.lua || row.mesh}`,
      row.khungXeo && !/x[eé]o/i.test(row.lua ?? '') && 'Khung xéo',
      row.khungDp && `Khung DP ${row.khungDp}`,
      row.tieuChuanChup && `TC ${row.tieuChuanChup}`,
      row.doDayKhung && `Độ dày ${row.doDayKhung}`,
      row.soLanGat && `Gạt ${row.soLanGat}`,
      row.soLanIn != null && `In ${row.soLanIn}`,
    ].filter(Boolean).join(' · ');
    rawEntries.push({ signature, details: details || 'Khung', quantity });
  }

  let rawTotal = rawEntries.reduce((sum, entry) => sum + entry.quantity, 0);
  if (technologyTotal !== undefined && rawTotal > technologyTotal) {
    let excess = rawTotal - technologyTotal;
    for (let i = rawEntries.length - 1; i >= 0 && excess > 0; i -= 1) {
      if (rawEntries[i].quantity > 1) {
        const cut = Math.min(rawEntries[i].quantity - 1, excess);
        rawEntries[i].quantity -= cut;
        excess -= cut;
      }
    }
    while (excess > 0 && rawEntries.length > 0) {
      rawEntries.pop();
      excess -= 1;
    }
    rawTotal = rawEntries.reduce((sum, entry) => sum + entry.quantity, 0);
  }

  for (const entry of rawEntries) {
    for (let copy = 1; copy <= entry.quantity; copy += 1) {
      const ordinal = (occurrences.get(entry.signature) ?? 0) + 1;
      occurrences.set(entry.signature, ordinal);
      keys.push(`${entry.signature}:${ordinal}`);
      labels.push(`${entry.details}${entry.quantity > 1 ? ` · Khung ${copy}/${entry.quantity}` : ''}`);
    }
  }
  return { keys, labels };
}

export interface FrameSpec {
  /** Phần trước chi tiết: size, màu, hình in. */
  head: string;
  film: string;
  ink: string;
  mesh: string;
  dp: string;
  standard: string;
  thickness: string;
  strokes: string;
  prints: string;
  /** Khung thứ mấy khi một dòng tài liệu kỹ thuật có nhiều khung, vd. "1/2". */
  copy: string;
}

const FRAME_SPEC_PREFIXES: Array<[Exclude<keyof FrameSpec, 'head' | 'ink'>, RegExp]> = [
  ['film', /^Film (.+)$/], ['mesh', /^Lụa (.+)$/], ['mesh', /^(Khung xéo)$/], ['dp', /^Khung DP (.+)$/], ['standard', /^TC (.+)$/],
  ['thickness', /^Độ dày (.+)$/], ['strokes', /^Gạt (.+)$/], ['prints', /^In (\d.*)$/], ['copy', /^Khung (\d+\/\d+)$/],
];

/** Tách nhãn khung do buildChecklistFromRows ghép về từng cột tài liệu kỹ thuật. Nhãn không có chi tiết (chỉ có tên) trả null. */
export function parseFrameLabel(label: string): FrameSpec | null {
  const spec: FrameSpec = { head: '', film: '', ink: '', mesh: '', dp: '', standard: '', thickness: '', strokes: '', prints: '', copy: '' };
  const loose: Array<{ text: string; afterFilm: boolean }> = [];
  for (const part of label.split(' · ')) {
    const hit = FRAME_SPEC_PREFIXES.find(([, re]) => re.test(part));
    if (!hit) loose.push({ text: part, afterFilm: Boolean(spec.film) });
    else {
      const value = part.match(hit[1])![1];
      spec[hit[0]] = spec[hit[0]] ? `${spec[hit[0]]}, ${value.toLowerCase()}` : value;
    }
  }
  if (!spec.film && !spec.mesh && !spec.standard && !spec.thickness) return null;
  const ink = spec.film ? loose.filter((p) => p.afterFilm) : loose.slice(-1);
  spec.ink = ink.map((p) => p.text).join(' · ');
  spec.head = loose.filter((p) => !ink.includes(p)).map((p) => p.text).join(' · ');
  return spec;
}

/**
 * Khung dự phòng: TLKT ghi "Khung DP 1 XÉO" thì trong số khung của dòng đó, 1 khung cuối là dự phòng.
 * Số khung của dòng không lớn hơn số dự phòng thì không chắc, coi là khung chính để không bỏ sót.
 */
export function isSpareFrame(label: string): boolean {
  if (/(?:^| · )Khung dự phòng/.test(label)) return true; // nhập tay
  const dp = label.match(/(?:^| · )Khung DP (.+?)(?= · |$)/)?.[1];
  const copy = label.match(/ · Khung (\d+)\/(\d+)(?= · |$)/);
  if (!dp || !copy) return false;
  const spare = Math.max(...dp.split(' / ').map((part) => Number(part.match(/^\s*(\d)(?!\d)/)?.[1] ?? 1)));
  return Number(copy[2]) > spare && Number(copy[1]) > Number(copy[2]) - spare;
}

/** "3 chính + 1 dự phòng"; không có khung dự phòng thì rỗng. */
export function frameSplitText(labels: string[]): string {
  const spare = labels.filter(isSpareFrame).length;
  return spare ? `${labels.length - spare} chính + ${spare} dự phòng` : '';
}

/** Danh sách khung của một hình in cho một công nghệ, đủ số khung theo TLKT. */
export function khungItemChecklist(item: KehoachKhungItem, technology: KehoachTechnology, frameCode?: string): { keys: string[]; labels: string[] } {
  const summary = item.soKhung?.[technology];
  const techTotal = positiveFrameCount(summary?.soKhung);
  const rows = (summary?.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
  // Nhãn có màu + hình in để duyệt theo nhóm màu như danh sách từ khung-can-chup.
  const tag = `${item.color ? `Màu ${item.color}` : 'Màu chưa rõ'} · ${item.print} #${item.printId}`;
  const { keys, labels } = buildChecklistFromRows(tag, rows, techTotal);
  const targetCount = techTotal ?? keys.length;
  if (keys.length < targetCount) {
    for (let slot = keys.length + 1; slot <= targetCount; slot += 1) {
      keys.push(`KCC-SLOT:${technology}:${frameCode || item.ref}:${slot}/${targetCount}`);
      labels.push(`${tag} · Khung ${slot}/${targetCount}`);
    }
  }
  return { keys, labels };
}

export function extractChecklistFromKhungResponse(
  response: KehoachKhungResponse,
  technology: KehoachTechnology,
  season?: string,
  frameCode?: string,
  colors?: string[]
): { keys: string[]; labels: string[]; printName: string; isMergedPrint: boolean; printId: number } | null {
  const seasonKey = season ? kehoachRefKey(season) : '';
  const frameKey = frameCode ? frameCode.trim().toUpperCase() : '';
  if (!frameKey) return null;
  const hasFrameCode = (item: KehoachKhungItem) =>
    (item.sizeGroups ?? []).some((sg) =>
      (sg.khung ?? []).some((row) => String(row.khung?.[technology] ?? '').trim().toUpperCase() === frameKey)
    );
  const items = response.items ?? [];
  const hasTechCount = (item: KehoachKhungItem) => {
    const summary = item.soKhung?.[technology];
    return Boolean(summary && (positiveFrameCount(summary.soKhung) || (summary.khungChiTiet?.length ?? 0) > 0));
  };
  const coded = items.filter((item) => hasFrameCode(item) && (!seasonKey || kehoachRefKey(item.season ?? '') === seasonKey));
  // 1) Hình in gắn đúng mã khung này và có TLKT cho công nghệ này.
  let withTech = items.filter((item) => hasFrameCode(item) && hasTechCount(item));
  let mergedByBody = false;
  if (!withTech.length && coded.length) {
    // 2) Hình in gộp: các hình in gắn mã khung chưa có TLKT công nghệ này, nhưng một hình in cùng màu + mùa
    //    có phần thân bao trọn thân của chúng và có TLKT (vd 345436: 4 hình in PAT gắn mã 278OV_… gộp thành
    //    "CHI TIẾT 6-7-8-9" lên Oval, thân = SƯỜN TRÊN PHẢI SAU QUẦN, SƯỜN ÁO PHẢI, SƯỜN ÁO TRÁI, PHỐI SƯỜN QUẦN TRÁI).
    const bodyParts = (than: string | null | undefined) =>
      (than ?? '').split(',').map((part) => part.normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean);
    const codedParts = new Set(coded.flatMap((item) => bodyParts(item.than)));
    const codedColors = new Set(coded.map((item) => kehoachRefKey(item.color ?? '')));
    const codedSeasons = new Set(coded.map((item) => kehoachRefKey(item.season ?? '')));
    if (codedParts.size) {
      withTech = items.filter((item) => {
        if (hasFrameCode(item) || !hasTechCount(item)) return false;
        if (!codedColors.has(kehoachRefKey(item.color ?? '')) || !codedSeasons.has(kehoachRefKey(item.season ?? ''))) return false;
        const parts = new Set(bodyParts(item.than));
        return [...codedParts].every((part) => parts.has(part));
      });
      mergedByBody = withTech.length > 0;
    }
  }
  // Không có hình in nào khớp mã khung (trực tiếp hoặc gộp theo thân) thì không mượn số khung của hình in khác.
  if (!withTech.length) return null;

  const seasonMatches = seasonKey
    ? withTech.filter((item) => kehoachRefKey(item.season ?? '') === seasonKey)
    : withTech;
  const seasonPool = seasonMatches.length ? seasonMatches : withTech;
  // Mỗi màu một TLKT: ưu tiên màu đang có lệnh in (theo thứ tự màu truyền vào, màu cần sớm nhất trước).
  const colorKeys = (colors ?? []).map((c) => kehoachRefKey(c)).filter(Boolean);
  const byColor = colorKeys.map((c) => seasonPool.filter((item) => kehoachRefKey(item.color ?? '') === c)).find((list) => list.length);
  if (colorKeys.length && !byColor) return null;
  const pool = byColor ?? seasonPool;
  const isMerged = (item: KehoachKhungItem) => item.print.includes('+');

  const chosen = pool.find((it) => isMerged(it)) ?? pool[0];
  if (!chosen) return null;

  const { keys, labels } = khungItemChecklist(chosen, technology, frameCode);
  if (!keys.length) return null;
  return {
    keys,
    labels,
    printName: mergedByBody ? `${chosen.print} (gộp ${coded.map((item) => item.print).filter((v, i, a) => a.indexOf(v) === i).join(' + ')})` : chosen.print,
    isMergedPrint: mergedByBody || isMerged(chosen),
    printId: chosen.printId,
  };
}

function getKehoachApprovalChecklist(item: KhungCanChupItem, targetRef?: string, targetSeason?: string) {
  const primary = targetRef
    ? (item.prints ?? []).find(
        (p) =>
          kehoachRefKey(p.ref) === kehoachRefKey(targetRef) &&
          (!targetSeason || !p.season || kehoachRefKey(p.season) === kehoachRefKey(targetSeason))
      ) ?? item.prints?.[0]
    : item.prints?.[0];
  const technologyTotal = positiveFrameCount(primary?.soKhung) ?? getKehoachTechnologyFrameCount(item);
  const prints = item.prints ?? [];

  // Hình in có lệnh Bản Chốt/Lịch của mã này: ưu tiên làm bộ khung chính (hình in không còn lệnh, vd màu đã bỏ, không chọn).
  const runningPrintIds = new Set(
    (item.jobs ?? [])
      .filter((j) => (j.source === 'chot' || j.source === 'lich') && (!targetRef || kehoachRefKey(j.ref || '') === kehoachRefKey(targetRef)))
      .map((j) => j.printId)
      .filter((v): v is number => v != null)
  );
  type PrintCandidate = { print: string; rows: KehoachFrameDetail[]; total: number; isPrimary: boolean };
  const allCandidates: (PrintCandidate & { running: boolean })[] = [];
  for (const print of prints) {
    const rows = (print.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
    if (!rows.length) continue;
    const total = rows.reduce((sum, row) => sum + getDetailFrameCount(row), 0);
    const isPrimary = print.ref === primary?.ref && print.season === primary?.season;
    allCandidates.push({ print: print.print, rows, total, isPrimary, running: runningPrintIds.has(print.printId) });
  }
  const candidates: PrintCandidate[] = allCandidates.some((c) => c.running) ? allCandidates.filter((c) => c.running) : allCandidates;

  // Prefer exact match on primary REF/season, then exact match on any shared REF,
  // then richest detail list on primary REF, then any print with detail rows.
  const selected =
    candidates.find((c) => c.isPrimary && technologyTotal !== undefined && c.total === technologyTotal) ??
    candidates.find((c) => technologyTotal !== undefined && c.total === technologyTotal) ??
    candidates
      .filter((c) => c.isPrimary)
      .sort((a, b) => b.total - a.total)[0] ??
    candidates.sort((a, b) => b.total - a.total)[0];

  // Màu theo hình in: mỗi màu một TLKT. Lấy từ lệnh in của mã này (trường model).
  const refJobs = (item.jobs ?? []).filter((j) => !targetRef || kehoachRefKey(j.ref || '') === kehoachRefKey(targetRef));
  const colorsOf = (printId: number) => Array.from(new Set(refJobs.filter((j) => j.printId === printId).map((j) => kehoachModelCode(j.model)).filter(Boolean)));
  const colorTag = (printId: number | undefined, printName: string) => {
    const colors = printId != null ? colorsOf(printId) : [];
    return `${colors.length ? `Màu ${colors.join(', ')}` : 'Màu chưa rõ'} · ${printName}${printId != null ? ` #${printId}` : ''}`;
  };
  const selectedPrint = selected ? prints.find((p) => p.print === selected.print && (p.khungChiTiet ?? []).some((r) => selected.rows.includes(r))) : undefined;

  const built = selected
    ? buildChecklistFromRows(colorTag(selectedPrint?.printId, selected.print), selected.rows, technologyTotal)
    : { keys: [], labels: [] };
  const keys = [...built.keys];
  const labels = [...built.labels];

  const targetCount = technologyTotal ?? keys.length;
  const printNames = Array.from(new Set(prints.map((p) => p.print).filter(Boolean))).join(' / ') || 'Hình in';

  if (keys.length < targetCount) {
    for (let slot = keys.length + 1; slot <= targetCount; slot += 1) {
      keys.push(`KCC-SLOT:${item.machineType}:${item.khung}:${slot}/${targetCount}`);
      labels.push(
        keys.length === 0
          ? `${item.khung} · ${printNames} · Khung ${slot}/${targetCount}`
          : `${item.khung} · ${printNames} · Khung bổ sung ${slot}/${targetCount}`
      );
    }
  }

  if (keys.length === 0) {
    keys.push(`KCC-FALLBACK:${item.machineType}:${item.khung}:1`);
    labels.push(`${item.khung} · ${printNames} (Chưa có chi tiết số khung từ API)`);
  }

  // Hình in khác của cùng mã có lệnh chạy (màu khác, TLKT khác):
  // luôn liệt kê đủ khung riêng của màu đó. Khung trùng film chỉ là đề xuất, Phòng Bảng tự chọn dùng chung (colorTwins).
  const runningIds = new Set(refJobs.map((j) => j.printId).filter((v): v is number => v != null));
  if (selectedPrint && runningIds.size > 0 && !runningIds.has(selectedPrint.printId) && keys.length > 0 && !keys[0].startsWith('KCC-FALLBACK:')) {
    // Hình in chính không có lệnh chạy: vẫn giữ để không mất khung đã duyệt, nhưng ghi rõ.
    for (let i = 0; i < labels.length; i += 1) labels[i] = `${labels[i]} (không có lệnh trong lịch)`;
  }
  const covered = new Set(selectedPrint ? colorsOf(selectedPrint.printId) : []);
  const ownSelection = !targetRef || !selectedPrint || kehoachRefKey(selectedPrint.ref) === kehoachRefKey(targetRef);
  for (const print of ownSelection ? prints : []) {
    if (print === selectedPrint || !runningIds.has(print.printId)) continue;
    if (targetRef && kehoachRefKey(print.ref) !== kehoachRefKey(targetRef)) continue;
    const printColors = colorsOf(print.printId);
    if (printColors.length > 0 && printColors.every((c) => covered.has(c))) continue;
    printColors.forEach((c) => covered.add(c));
    const rows = (print.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
    const total = positiveFrameCount(print.soKhung);
    // Hình in có tổng số khung nhưng chưa có chi tiết vẫn được thêm khung tạm theo tổng.
    if (!rows.length && total === undefined) continue;
    const extra = buildChecklistFromRows(colorTag(print.printId, print.print), rows, total);
    for (let slot = extra.keys.length + 1; total !== undefined && slot <= total; slot += 1) {
      extra.keys.push(`KCC-SLOT:${item.machineType}:${item.khung}:${slot}/${total}`);
      extra.labels.push(`${colorTag(print.printId, print.print)} · Khung ${slot}/${total}`);
    }
    extra.keys.forEach((k, i) => { keys.push(`P${print.printId}|${k}`); labels.push(extra.labels[i]); });
  }
  return { keys, labels };
}

function getKehoachTechnologyFrameCount(item: KhungCanChupItem): number | undefined {
  return positiveFrameCount(item.soKhung);
}

function getPlannedKehoachMachine(item: KhungCanChupItem, ref: string, season: string): string | null {
  const jobs = (item.jobs ?? []).filter((job) => job.ref === ref && (!season || job.season === season) && job.machine &&
    job.machineType === item.machineType);
  const day = kehoachPlanDay(item.firstNeeded);
  const planned = jobs.find((job) => kehoachPlanDay(job.day) === day && job.source === 'chot') ??
    jobs.find((job) => kehoachPlanDay(job.day) === day && job.source === 'lich') ??
    jobs.find((job) => job.source === 'chot' || job.source === 'lich');
  return planned?.machine ?? null;
}

export function isKehoachFrameOutOfPlan(request: PrepRequest, assignments: KehoachScheduledAssignment[], stale: boolean): boolean {
  return request.id.startsWith('KCC-REQ:') && (stale || !assignments.some((entry) => entry.requestId === request.id));
}

export function getFrameApprovalVersion(request: PrepRequest): string {
  return JSON.stringify([request.framesCount, request.frameApprovalKeys ?? request.selectedLayers]);
}

/**
 * Khung đã tích theo khóa khi danh sách khung đổi. Cả bộ khóa đổi (vd. dòng mực gộp theo "Tổng số khung"): không khóa nào
 * trùng thì giữ số khung đã tích theo từng màu, tối đa bằng số khung mới của màu đó, để phiếu đang tích dở không về 0.
 */
export function remapCompletedFrames(
  oldKeys: string[], oldLabels: string[], oldDone: number[], newKeys: string[], newLabels: string[]
): number[] {
  const approved = new Set(oldDone.map((index) => oldKeys[index]).filter(Boolean));
  const kept = new Set(newKeys.flatMap((key, index) => (approved.has(key) ? [index] : [])));
  // Phiếu cũ gộp sẵn hai màu trên một khung ("Màu A, B"): nay tách từng màu thì khung của mỗi màu đều là đã chụp.
  for (const old of new Set(oldDone)) {
    const colors = kehoachFrameColors(oldLabels[old] ?? '') ?? [];
    const physical = colors.length > 1 && oldKeys[old] ? physicalFrameKey(oldKeys[old]) : null;
    if (physical === null) continue;
    const direct = kehoachFrameColors(newLabels[newKeys.indexOf(oldKeys[old])] ?? '') ?? [];
    for (const color of colors.filter((c) => !direct.includes(c))) {
      const to = newKeys.findIndex((k, i) => !kept.has(i) && physicalFrameKey(k) === physical && kehoachFrameColors(newLabels[i] ?? '')?.includes(color));
      if (to >= 0) kept.add(to);
    }
  }
  const byKey = [...kept].sort((a, b) => a - b);
  if (byKey.length || !approved.size || newKeys.some((key) => oldKeys.includes(key))) return byKey;
  const colorOf = (label: string | undefined) => (label && kehoachFrameColors(label)?.join(',')) || '';
  const ticked = new Map<string, number>();
  for (const index of oldDone) ticked.set(colorOf(oldLabels[index]), (ticked.get(colorOf(oldLabels[index])) ?? 0) + 1);
  return newKeys.flatMap((_, index) => {
    const color = colorOf(newLabels[index]);
    const left = ticked.get(color) ?? 0;
    if (left <= 0) return [];
    ticked.set(color, left - 1);
    return [index];
  });
}

export function mergeKehoachRequestProgress(incoming: PrepRequest, previous: PrepRequest, today: string = TODAY): PrepRequest {
  const retainChecklist = !incoming.frameApprovalKeys && previous.frameApprovalKeys &&
    incoming.styleCode === previous.styleCode && incoming.demandOrderId === previous.demandOrderId &&
    (incoming.kehoachTechnologyCount === undefined || incoming.kehoachTechnologyCount === previous.framesCount);
  // API vẫn chưa có số khung (chỉ có khung tạm) mà trước đó đã tra được đúng mã khung + màu ở /khung?ref= thì giữ danh sách đó.
  // Danh sách tra cũ (chưa đánh dấu v2) có thể mượn nhầm hình in khác nên bỏ, quay về khung tạm.
  const incomingFallback = (incoming.frameApprovalKeys ?? []).every((key) => key.startsWith('KCC-FALLBACK:'));
  const retainEnriched = incomingFallback && Boolean(previous.kehoachChecklistFrom?.startsWith('khung-ref:v2:')) &&
    previous.groupSize === incoming.groupSize && Boolean(previous.frameApprovalKeys?.length);
  // Phiếu đã xong: giữ nguyên danh sách khung đã chụp khi API chỉ đổi số khung.
  // Ngoại lệ: nếu bản cũ từng bị nhân trùng theo màu (có khóa P<id>| và nhiều khung hơn bản mới đã khử trùng),
  // tự cập nhật về số khung đúng trong khi vẫn giữ trạng thái Đã xong.
  const previousColors = new Set(Object.keys(previous.kehoachColorDays ?? {}));
  const hasNewColor = previousColors.size > 0 &&
    Object.keys(incoming.kehoachColorDays ?? {}).some((color) => !previousColors.has(color));
  // Chỉ coi là bản cũ bị nhân trùng khi: không có màu mới, bản mới là danh sách khung thật (không phải khung tạm),
  // và bỏ các khóa P<id>| của bản cũ thì còn đúng bằng danh sách mới.
  const prevKeys = previous.frameApprovalKeys ?? [];
  const incomingKeys = incoming.frameApprovalKeys ?? [];
  const isPlaceholderKey = (k: string) => k.startsWith('KCC-FALLBACK:') || k.startsWith('KCC-SLOT:');
  const prevBaseKeys = prevKeys.filter((k) => !/^P\d+\|/.test(k));
  const hadInflatedColorDup =
    previous.status === 'DA_XONG' &&
    !hasNewColor &&
    incoming.framesCount > 0 &&
    previous.framesCount > incoming.framesCount &&
    prevKeys.some((k) => /^P\d+\|/.test(k)) &&
    incomingKeys.length > 0 &&
    !incomingKeys.some((k) => /^P\d+\|/.test(k) || isPlaceholderKey(k)) &&
    prevBaseKeys.length === incomingKeys.length &&
    prevBaseKeys.every((k, i) => k === incomingKeys[i]);
  // Bản mới là danh sách mã khung thật mà khác bộ mã cũ: Kế hoạch đã đổi mã khung, không giữ nguyên Đã xong.
  const incomingReal = incomingKeys.length > 0 && !incomingKeys.some((k) => /^P\d+\|/.test(k) || isPlaceholderKey(k));
  const prevReal = prevBaseKeys.filter((k) => !isPlaceholderKey(k));
  const codesChanged = incomingReal && prevReal.length > 0 &&
    (new Set(incomingKeys).size !== new Set(prevReal).size || incomingKeys.some((k) => !prevReal.includes(k)));
  const keepDone = previous.status === 'DA_XONG' && !hasNewColor && !hadInflatedColorDup && !codesChanged && previous.framesCount > 0;
  const request = keepDone || retainChecklist || retainEnriched ? {
    ...incoming,
    frameApprovalKeys: previous.frameApprovalKeys,
    selectedLayers: previous.selectedLayers,
    framesCount: previous.framesCount,
    ...((retainEnriched || keepDone) && { artworkCode: previous.artworkCode, kehoachChecklistFrom: previous.kehoachChecklistFrom }),
  } : incoming;
  const oldIndices = previous.status === 'DA_XONG'
    ? Array.from({ length: previous.framesCount }, (_, index) => index)
    : previous.completedFrameIndices ?? [];
  const oldKeys = previous.frameApprovalKeys;
  const newKeys = request.frameApprovalKeys;
  let doneIndices: number[];
  if (keepDone) {
    doneIndices = oldIndices;
  } else if (hadInflatedColorDup) {
    doneIndices = Array.from({ length: request.framesCount }, (_, index) => index);
  } else if (oldKeys && newKeys) {
    doneIndices = remapCompletedFrames(oldKeys, previous.selectedLayers, oldIndices, newKeys, request.selectedLayers);
  } else {
    const sameLegacySet = !oldKeys && (request.framesCount === previous.framesCount) &&
      (!newKeys || newKeys.length === 1) && incoming.demandOrderId === previous.demandOrderId;
    doneIndices = sameLegacySet ? oldIndices : [];
  }
  // Khung đã chụp mà Kế hoạch bỏ khỏi phiếu: giữ lại khóa để Phòng Bảng thấy chỗ lệch thay vì mất im lặng.
  const keptKeys = new Set(newKeys ?? []);
  const isTempKey = (k: string) => k.startsWith('KCC-FALLBACK:') || k.startsWith('KCC-SLOT:');
  const newlyDropped = oldKeys && newKeys && !hadInflatedColorDup
    ? oldIndices.map((index) => oldKeys[index]).filter((k): k is string => Boolean(k) && !isTempKey(k) && !keptKeys.has(k))
    : [];
  const droppedShotKeys = [...new Set([...(previous.droppedShotKeys ?? []), ...newlyDropped])].filter((k) => !keptKeys.has(k));
  const reopened = previous.status === 'DA_XONG' && (request.framesCount === 0 || doneIndices.length !== request.framesCount);
  return {
    ...request,
    status: reopened ? (previous.plannedDate ? 'DA_XEP' : 'CHO_XEP') : previous.status,
    plannedDate: previous.plannedDate,
    plannedShift: previous.plannedShift,
    completedFrameIndices: doneIndices,
    partialNote: previous.partialNote,
    partialUpdatedAt: previous.partialUpdatedAt,
    completedAt: reopened ? undefined : previous.completedAt,
    completedBy: reopened ? undefined : previous.completedBy,
    mergedFrameCodes: reopened ? undefined : previous.mergedFrameCodes,
    sharedColors: reopened ? undefined : previous.sharedColors,
    kehoachDueDays: carryDueDays(previous, request, today),
    // Phiếu tồn đã bấm bỏ mà Kế hoạch trả lại thì mở lại.
    orderCancelled: previous.kehoachGone ? undefined : previous.orderCancelled,
    screenTickManual: previous.screenTickManual,
    screenTickNote: previous.screenTickNote,
    extraShotFrames: previous.extraShotFrames,
    droppedShotKeys: droppedShotKeys.length > 0 ? droppedShotKeys : undefined,
    screenEditedBy: previous.screenEditedBy,
    screenEditedAt: previous.screenEditedAt,
  };
}

function getItemRefEntries(item: KhungCanChupItem): Array<{ ref: string; season: string }> {
  const seen = new Map<string, { ref: string; season: string }>();
  for (const j of item.jobs ?? []) {
    const key = kehoachRefKey(j.ref || '');
    if (!key || seen.has(key)) continue;
    seen.set(key, { ref: j.ref.trim(), season: (j.season ?? '').trim() });
  }
  for (const p of item.prints ?? []) {
    const key = kehoachRefKey(p.ref || '');
    if (!key || seen.has(key)) continue;
    seen.set(key, { ref: p.ref.trim(), season: (p.season ?? '').trim() });
  }
  if (seen.size === 0) {
    return [{ ref: item.khung, season: '' }];
  }
  return Array.from(seen.values());
}

export function mapKhungCanChupToDemandOrders(resp: KhungCanChupResponse): DemandOrder[] {
  resp = dropAmbiguousSizeJobs(resp);
  const grouped = new Map<
    string,
    {
      ref: string;
      season: string;
      customer: string;
      machineType: string;
      machineLabel: string;
      firstMachine: string | null;
      productionDate: string;
      productionTime: string;
      isChot: boolean;
      poSet: Set<string>;
      printSet: Set<string>;
      totalPcs: number;
      groupSizes: GroupSizeDemand[];
    }
  >();

  // Sort items so 'chua' (chưa chụp) and earliest firstNeeded appear first
  const sortedItems = [...(resp.items || [])].sort((a, b) => {
    const aChua = a.chupKhung?.state === 'chua' ? 0 : 1;
    const bChua = b.chupKhung?.state === 'chua' ? 0 : 1;
    return aChua - bChua || (a.firstNeeded || '').localeCompare(b.firstNeeded || '');
  });

  for (const item of sortedItems) {
    const machineType = item.machineType || 'other';
    const machineLabel = item.machineLabel || machineType.toUpperCase();
    const stateLabel = item.chupKhung?.label || item.chupKhung?.state || '';
    const sourceTag = item.firstNeededSource === 'chot' ? 'Bản Chốt' : 'Book';

    for (const { ref, season } of getItemRefEntries(item)) {
      const refKey = kehoachRefKey(ref);
      const refJobs = (item.jobs || []).filter((job) => kehoachRefKey(job.ref || '') === refKey);
      const primaryJob = refJobs.find((job) => !season || !job.season || kehoachRefKey(job.season) === kehoachRefKey(season)) ?? refJobs[0] ?? item.jobs?.[0];
      const customer = primaryJob?.customer || 'Khách KHSX';
      const key = [ref, season, machineType].map((v) => encodeURIComponent(v)).join(':');

      const refDays = refJobs.map((j) => kehoachPlanDay(j.day)).filter(Boolean).sort();
      const planDate = refDays[0] || kehoachPlanDay(item.firstNeeded) || resp.today;
      const isChot = refJobs.some((j) => j.source === 'chot') || item.firstNeededSource === 'chot';

      let entry = grouped.get(key);
      if (!entry) {
        entry = {
          ref,
          season,
          customer,
          machineType,
          machineLabel,
          firstMachine: getPlannedKehoachMachine(item, ref, season),
          productionDate: planDate,
          productionTime: primaryJob?.start || '',
          isChot,
          poSet: new Set<string>(),
          printSet: new Set<string>(),
          totalPcs: 0,
          groupSizes: [],
        };
        grouped.set(key, entry);
      }

      if (planDate && planDate < entry.productionDate) {
        entry.productionDate = planDate;
      }
      if (isChot) entry.isChot = true;
      entry.firstMachine ??= getPlannedKehoachMachine(item, ref, season);

      const refPrints = (item.prints || []).filter((p) => kehoachRefKey(p.ref || '') === refKey);
      for (const p of refPrints.length ? refPrints : (item.prints || [])) {
        if (p.print) entry.printSet.add(p.print);
      }
      let itemPcs = 0;
      for (const j of refJobs.length ? refJobs : (item.jobs || [])) {
        if (j.po) entry.poSet.add(j.po);
        if (typeof j.pcs === 'number' && j.pcs > 0) itemPcs += j.pcs;
      }
      entry.totalPcs += itemPcs;

      const checklist = getKehoachApprovalChecklist(item, ref, season);
      const itemNhomSize = Array.from(
        new Set([
          ...refJobs.flatMap((j) => j.nhomSize ?? []),
          ...refPrints.flatMap((p) => p.nhomSize ?? []),
          ...(item.nhomSize ?? []),
        ].filter(Boolean))
      );
      const itemSizes = Array.from(
        new Set([
          ...refJobs.flatMap((j) => j.sizes ?? []),
          ...refPrints.flatMap((p) => p.sizes ?? []),
          ...(item.sizes ?? []),
        ].filter(Boolean))
      );
      const gsId = `KCC-KHUNG:${encodeURIComponent(machineType)}:${encodeURIComponent(item.khung)}:${encodeURIComponent(refKey)}`;
      if (!entry.groupSizes.some((gs) => gs.id === gsId)) {
        entry.groupSizes.push({
          id: gsId,
          groupSize: item.khung,
          framesRequired: checklist.keys.length,
          colorLayers: checklist.labels,
          inspectionStatus: 'CHUA_KIEM',
          framesToPrep: 0,
          inspectionNote: `${stateLabel} · ${sourceTag} (${planDate}) · API v${resp.asOf?.datasetVersion ?? ''}`,
          nhomSize: itemNhomSize.length ? itemNhomSize : undefined,
          sizes: itemSizes.length ? itemSizes : undefined,
          theoNhomSize: Boolean(item.theoNhomSize) || undefined,
        });
      }
    }
  }

  return Array.from(grouped.entries()).map(([key, g]) => {
    const poList = Array.from(g.poSet).slice(0, 3);
    const printList = Array.from(g.printSet).slice(0, 3);
    const machineText = g.firstMachine ? `${g.machineLabel} (${g.firstMachine})` : g.machineLabel;
    return {
      id: `KCC-V1:${key}`,
      styleCode: g.ref,
      poNumber: poList.length > 0 ? `PO ${poList.join(', ')}` : g.season || 'KHSX',
      customer: g.season ? `${g.customer} · ${g.season}` : g.customer,
      artworkCode: printList.join(' / ') || g.ref,
      artworkVersion: `API v${resp.asOf?.datasetVersion ?? 0} · #${resp.asOf?.syncRun ?? 0}`,
      artworkLocked: g.isChot,
      artworkLockDate: g.isChot ? g.productionDate : '',
      machine: machineText,
      parallelMachines: false,
      productionDate: g.productionDate,
      productionTime: g.productionTime,
      neededDate: minusOneDayIso(g.productionDate),
      quantity: g.totalPcs > 0 ? g.totalPcs : undefined,
      type: 'SAN_XUAT',
      groupSizes: g.groupSizes,
    };
  });
}

/**
 * Converts unshot frames (chupKhung.state === 'chua') from /api/public/khung-can-chup
 * directly into actionable PrepRequest items for the schedule & daily shoot suggestions.
 */
export function mapKhungCanChupToPrepRequests(resp: KhungCanChupResponse): {
  pendingRequests: PrepRequest[];
  completedIds: Set<string>;
} {
  resp = dropAmbiguousSizeJobs(resp);
  const pendingRequests: PrepRequest[] = [];
  const completedIds = new Set<string>();
  const todayIso = resp.today;
  // "Không rõ" (Kế hoạch không có dòng Sẵn sàng) nhưng đã có lệnh chốt/lịch lên máy: vẫn là bộ khung phải chụp theo lịch,
  // tạo phiếu để khớp với lịch API (file Phòng Bảng tô xanh sẽ tự tích đã chụp).
  const scheduledUnknown = (item: KhungCanChupItem) => item.chupKhung?.state === 'khong_ro' &&
    (item.jobs ?? []).some((job) => /^(chot|lich)$/.test(job.source) && Boolean(job.machine) && job.machineType === item.machineType);

  // Group size: còn một size phải chụp thì liệt kê đủ mọi size API trả về.
  const openFamilies = new Set<string>();
  const closedSizes = new Map<string, Map<string, string>>();
  for (const item of resp.items || []) {
    const state = item.chupKhung?.state;
    const open = state === 'chua' || scheduledUnknown(item);
    const closed = state === 'dat' ? 'đã chụp' : state === 'khong_ap_dung' ? 'không cần chụp' : '';
    for (const { ref, season } of getItemRefEntries(item)) {
      const key = sizeFamilyKey(item.machineType || 'other', ref, season, item.khung);
      if (!key) continue;
      if (open) openFamilies.add(key);
      if (closed) {
        const size = parseFrameSizeFamily(item.khung)!.sizeTag.replace(/^SIZE\s*/i, '');
        closedSizes.set(key, (closedSizes.get(key) ?? new Map<string, string>()).set(size, closed));
      }
    }
  }

  for (const item of resp.items || []) {
    const machineType = item.machineType || 'other';
    const refEntries = getItemRefEntries(item);
    const allRefs = refEntries.map((r) => r.ref);

    if (item.chupKhung?.state === 'dat') {
      for (const { ref } of refEntries) {
        completedIds.add(buildKehoachRequestId(machineType, item.khung, ref));
      }
      continue;
    }
    const unknown = item.chupKhung?.state === 'khong_ro';
    const listed = item.chupKhung?.state === 'chua' || scheduledUnknown(item);
    if (!listed && !unknown) continue;

    const machineLabel = item.machineLabel || machineType.toUpperCase();

    for (const { ref, season } of refEntries) {
      const family = sizeFamilyKey(machineType, ref, season, item.khung);
      if (!listed && !openFamilies.has(family)) continue;
      const closed = closedSizes.get(family);
      const refKey = kehoachRefKey(ref);
      const reqId = buildKehoachRequestId(machineType, item.khung, ref);
      const refJobs = (item.jobs || []).filter((job) => kehoachRefKey(job.ref || '') === refKey);
      const primaryJob = refJobs.find((job) => !season || !job.season || kehoachRefKey(job.season) === kehoachRefKey(season)) ?? refJobs[0] ?? item.jobs?.[0];
      const customer = primaryJob?.customer || 'Khách KHSX';
      const plannedMachine = getPlannedKehoachMachine(item, ref, season);
      const machineText = plannedMachine ? `${machineLabel} (${plannedMachine})` : machineLabel;

      const poList = Array.from(new Set((refJobs.length ? refJobs : (item.jobs || [])).map((j) => j.po).filter(Boolean))).slice(0, 2);
      const refPrints = (item.prints || []).filter((p) => kehoachRefKey(p.ref || '') === refKey);
      const printNames = Array.from(new Set((refPrints.length ? refPrints : (item.prints || [])).map((p) => p.print).filter(Boolean))).slice(0, 3);
      const isChot = refJobs.some((j) => j.source === 'chot') || item.firstNeededSource === 'chot';
      const sourceTag = isChot ? 'Bản Chốt' : refJobs.some((j) => j.source === 'lich') ? 'Lịch' : 'Book';
      const deadlineOverdue = Boolean(item.chupKhung?.deadline && item.chupKhung.deadline < todayIso);
      const hasLateJob = (refJobs.length ? refJobs : (item.jobs || [])).some((j) => Boolean(j.tre));
      const isBacklog = (refJobs.length ? refJobs : (item.jobs || [])).some((j) => Boolean(j.tre) || Boolean(j.xDay && kehoachPlanDay(j.xDay) < todayIso));
      // Ngày theo lệnh đã lên máy (chốt/lịch); chỉ khi chưa có lệnh nào lên máy mới dùng ngày lệnh book.
      const machineJobs = refJobs.filter((j) => /^(chot|lich)$/.test(j.source) && Boolean(j.machine) && j.machineType === item.machineType);
      const dayJobs = machineJobs.length ? machineJobs : refJobs;
      const refDays = dayJobs.map((j) => kehoachPlanDay(j.day)).filter(Boolean).sort();
      const planDate = refDays[0] || kehoachPlanDay(item.firstNeeded) || todayIso;
      const isDueTodayOrPast = Boolean(planDate && planDate <= todayIso);
      const urgent = isDueTodayOrPast && (isChot || deadlineOverdue || hasLateJob);

      const demandKey = [ref, season, machineType].map((v) => encodeURIComponent(v)).join(':');
      const gsId = `KCC-KHUNG:${encodeURIComponent(machineType)}:${encodeURIComponent(item.khung)}:${encodeURIComponent(refKey)}`;
      const checklist = getKehoachApprovalChecklist(item, ref, season);
      const refPrintCount = positiveFrameCount(refPrints[0]?.soKhung);
      const technologyCount = refPrintCount ?? getKehoachTechnologyFrameCount(item);
      const sharedRefs = allRefs.filter((r) => kehoachRefKey(r) !== refKey);
      const itemNhomSize = Array.from(
        new Set([
          ...refJobs.flatMap((j) => j.nhomSize ?? []),
          ...refPrints.flatMap((p) => p.nhomSize ?? []),
          ...(item.nhomSize ?? []),
        ].filter(Boolean))
      );
      const itemSizes = Array.from(
        new Set([
          ...refJobs.flatMap((j) => j.sizes ?? []),
          ...refPrints.flatMap((p) => p.sizes ?? []),
          ...(item.sizes ?? []),
        ].filter(Boolean))
      );

      pendingRequests.push({
        id: reqId,
        demandOrderId: `KCC-V1:${demandKey}`,
        groupSizeId: gsId,
        styleCode: ref,
        poNumber: poList.length > 0 ? `PO ${poList.join(', ')}` : season || 'KHSX',
        customer: season ? `${customer} · ${season}` : customer,
        artworkCode: printNames.join(' / ') || item.khung,
        machine: machineText,
        kehoachSeason: season || undefined,
        kehoachTechnologyCount: technologyCount,
        kehoachClosedSizes: closed && sortSizesNaturally([...closed.keys()]).map((size) => ({ size, label: closed.get(size)! })),
        kehoachColorDays: (() => {
          const days: Record<string, string> = {};
          for (const j of dayJobs) {
            const c = kehoachModelCode(j.model);
            const d = kehoachPlanDay(j.day);
            if (c && d && (!days[c] || d < days[c])) days[c] = d;
          }
          return Object.keys(days).length ? days : undefined;
        })(),
        type: 'SAN_XUAT',
        groupSize: item.khung,
        nhomSize: itemNhomSize.length ? itemNhomSize : undefined,
        sizes: itemSizes.length ? itemSizes : undefined,
        theoNhomSize: Boolean(item.theoNhomSize) || undefined,
        selectedLayers: checklist.labels,
        frameApprovalKeys: checklist.keys,
        framesCount: checklist.keys.length,
        productionDate: planDate,
        neededDate: planDate,
        urgent,
        kehoachDueDays: kehoachJobDueDays(machineJobs),
        kehoachLate: isBacklog || undefined,
        note: `${sourceTag} · ${refJobs.length || item.jobCount} lệnh in${unknown ? ` · API: ${item.chupKhung?.label || 'Không rõ trạng thái chụp'}` : ''}${sharedRefs.length ? ` · Chung khung: ${sharedRefs.join(', ')}` : ''}${item.note ? ` · ${item.note}` : ''}`,
        status: 'CHO_XEP',
        createdBy: 'API Kế hoạch (tự động)',
        createdAt: resp.asOf?.datasetAsOf || todayIso,
        artworkLocked: true,
      });
    }
  }

  pendingRequests.push(...mapNoFrameCodeJobsToPrepRequests(resp));

  pendingRequests.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    const aChot = a.note?.startsWith('Bản Chốt') ? 0 : 1;
    const bChot = b.note?.startsWith('Bản Chốt') ? 0 : 1;
    return (
      a.neededDate.localeCompare(b.neededDate) ||
      aChot - bChot ||
      a.styleCode.localeCompare(b.styleCode) ||
      a.groupSize.localeCompare(b.groupSize)
    );
  });

  return { pendingRequests, completedIds };
}

const noFramePrintLabel = (name: string, frames: number | undefined, from?: string) =>
  `${name} (${frames ? `${frames} khung theo TLKT${from ? ` hình in ${from}` : ''}` : 'chưa có TLKT'})`;

/** Tên hình in bỏ phần trái/phải: "ĐẦU GỐI PHẢI" -> "ĐẦU GỐI", "AW+ILP (PHẢI)" -> "AW+ILP", "AW ( TRÁI)" -> "AW". */
function printBaseName(name: string): string {
  return kehoachRefKey(name)
    .replace(/\(\s*(PHẢI|TRÁI|PHAI|TRAI)\s*\)\s*$/u, '')
    .replace(/\s+(PHẢI|TRÁI|PHAI|TRAI)\s*$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Phiếu "Không có mã khung": hình in nào chưa có TLKT thì tra /khung?ref= (cùng màu, mùa, công nghệ). Lệnh trỏ vào hình in lẻ
 * trái/phải thì lấy TLKT của hình in chung tên, vd. 345261 FW26 "ĐẦU GỐI PHẢI"/"ĐẦU GỐI TRÁI" -> "ĐẦU GỐI" (Bàn 1 khung).
 * Trả nhãn mới và số khung theo TLKT, hoặc null nếu không bổ sung được gì.
 */
export function resolveNoFrameCodeLabels(
  request: Pick<PrepRequest, 'selectedLayers' | 'kehoachSeason'>,
  response: KehoachKhungResponse,
  technology: KehoachTechnology
): { labels: string[]; frames: number | undefined } | null {
  const season = kehoachRefKey(request.kehoachSeason ?? '');
  const framesOf = (item: KehoachKhungItem) => positiveFrameCount(item.soKhung?.[technology]?.soKhung);
  let changed = false;
  let frames = 0;
  let complete = true;
  const labels = request.selectedLayers.map((label) => {
    const m = label.match(/^Màu ([^·]+?) · (.*) · Không có mã khung$/);
    if (!m) return label;
    const color = m[1].trim();
    const candidates = (response?.items ?? []).filter((item) =>
      kehoachRefKey(String(item.color ?? '')) === kehoachRefKey(color) && (!season || kehoachRefKey(item.season ?? '') === season));
    let colorFrames = 0;
    // Trái và phải cùng lấy một hình in chung (vd. ĐẦU GỐI): bộ khung đó chỉ tính một lần.
    const counted = new Set<string>();
    const add = (key: string, n: number) => { if (!counted.has(key)) { counted.add(key); colorFrames += n; } };
    const parts = m[2].split(' / ').map((part) => {
      const pm = part.match(/^(.*) \((\d+) khung theo TLKT(?: hình in (.*))?\)$/) ?? part.match(/^(.*) \(chưa có TLKT\)$/);
      if (!pm) { complete = false; return part; }
      const name = pm[1];
      if (pm[2]) { add(kehoachRefKey(pm[3] ?? name), Number(pm[2])); return part; }
      const exact = candidates.find((item) => kehoachRefKey(item.print) === kehoachRefKey(name) && framesOf(item));
      const base = printBaseName(name);
      const shared = exact ?? (base !== kehoachRefKey(name)
        ? candidates.find((item) => kehoachRefKey(item.print) === base && framesOf(item))
        : undefined);
      const n = shared ? framesOf(shared) : undefined;
      if (!n || !shared) { complete = false; return part; }
      changed = true;
      add(kehoachRefKey(shared.print), n);
      return noFramePrintLabel(name, n, shared === exact ? undefined : shared.print);
    });
    frames = Math.max(frames, colorFrames);
    return `Màu ${color} · ${parts.join(' / ')} · Không có mã khung`;
  });
  return changed ? { labels, frames: complete ? frames || undefined : undefined } : null;
}

/**
 * Lệnh API xếp vào "chưa có mã khung" (vd. Arena 12327, 12333; 12331 in hình "AW+ILP (PHẢI)", "AW ( TRÁI)"): vẫn đưa lên
 * Lịch chụp để khớp lịch in, mỗi công nghệ + mã hàng + mùa một phiếu, ghi rõ Không có mã khung. Mỗi màu một dòng
 * "Màu X · …" để file Phòng Bảng tô xanh màu nào thì tự tích màu đó (cùng cơ chế với phiếu có khung).
 */
function mapNoFrameCodeJobsToPrepRequests(resp: KhungCanChupResponse): PrepRequest[] {
  const todayIso = resp.today;
  const groups = new Map<string, KhungCanChupJob[]>();
  for (const job of [...(resp.chuaCoMaKhung ?? []), ...(resp.chuaKhopHinhIn ?? [])]) {
    if (!job.ref?.trim() || !job.machine || !job.machineType || !/^(chot|lich)$/.test(job.source)) continue;
    const day = kehoachPlanDay(job.day);
    if (!day || (resp.from && day < resp.from) || (resp.to && day > resp.to)) continue;
    const key = JSON.stringify([job.machineType, kehoachRefKey(job.ref), kehoachRefKey(job.season ?? '')]);
    groups.set(key, [...(groups.get(key) ?? []), job]);
  }
  const requests: PrepRequest[] = [];
  for (const jobs of groups.values()) {
    const first = jobs[0];
    const machineType = first.machineType as string;
    const ref = first.ref;
    const season = (first.season ?? '').trim();
    const colorDays: Record<string, string> = {};
    // Hình in của từng màu kèm số khung theo TLKT (tongSoKhung của lệnh): có TLKT nhưng chưa gắn mã khung (vd. 345261).
    const colorPrints = new Map<string, Map<string, number | undefined>>();
    for (const job of jobs) {
      const color = kehoachModelCode(job.model);
      const day = kehoachPlanDay(job.day);
      if (!color) continue;
      if (day && (!colorDays[color] || day < colorDays[color])) colorDays[color] = day;
      const prints = colorPrints.get(color) ?? new Map<string, number | undefined>();
      const name = job.print || 'chưa rõ hình in';
      prints.set(name, prints.get(name) ?? positiveFrameCount(job.soKhung));
      colorPrints.set(color, prints);
    }
    const printLabel = (prints: Map<string, number | undefined> | undefined) =>
      Array.from(prints ?? []).map(([name, n]) => noFramePrintLabel(name, n)).join(' / ');
    const tlktFrames = Array.from(colorPrints.values()).reduce((sum, prints) => {
      const counts = Array.from(prints.values());
      return counts.every((n) => n !== undefined) ? Math.max(sum, counts.reduce((a, n) => a + (n ?? 0), 0)) : sum;
    }, 0);
    const colors = Object.keys(colorDays).sort((a, b) => colorDays[a].localeCompare(colorDays[b]) || a.localeCompare(b));
    if (!colors.length) continue;
    const days = Object.values(colorDays).sort();
    const planDate = days[0];
    const machineLabel = resp.machines?.[machineType] || machineType.toUpperCase();
    const firstDayJobs = jobs.filter((job) => kehoachPlanDay(job.day) === planDate);
    const plannedMachine = (firstDayJobs.find((job) => job.source === 'chot') ?? firstDayJobs[0])?.machine;
    const prints = Array.from(new Set(jobs.map((job) => job.print).filter(Boolean))) as string[];
    const isChot = jobs.some((job) => job.source === 'chot');
    const late = jobs.some((job) => Boolean(job.tre) || Boolean(job.xDay && kehoachPlanDay(job.xDay) < todayIso));
    const pos = Array.from(new Set(jobs.map((job) => job.po).filter(Boolean))).slice(0, 2);
    const nhomSize = Array.from(new Set(jobs.flatMap((job) => job.nhomSize ?? []).filter(Boolean)));
    const sizes = Array.from(new Set(jobs.flatMap((job) => job.sizes ?? []).filter(Boolean)));
    const refKey = kehoachRefKey(ref);
    const demandKey = [ref, season, machineType].map((v) => encodeURIComponent(v)).join(':');
    const labels = colors.map((color) => `Màu ${color} · ${printLabel(colorPrints.get(color))} · Không có mã khung`);
    // Khung cùng hình in ở công nghệ khác (vd. 125452 OLAIAN có khung Bàn nhưng xếp in Oval).
    const otherFrames = new Map<string, Set<string>>();
    for (const job of jobs) {
      for (const [type, codes] of Object.entries(job.khungMayKhac ?? {})) {
        if (type === machineType || !codes?.length) continue;
        const set = otherFrames.get(type) ?? new Set<string>();
        codes.forEach((code) => code && set.add(code));
        otherFrames.set(type, set);
      }
    }
    const otherMachineFrames = Array.from(otherFrames)
      .filter(([, codes]) => codes.size)
      .map(([type, codes]) => `${resp.machines?.[type] || type.toUpperCase()}: ${Array.from(codes).join(', ')}`);
    requests.push({
      // Có mùa trong mã: cùng mã hàng có lệnh hai mùa (vd. 345261 FW26 và SS27) thì là hai phiếu.
      id: buildKehoachRequestId(machineType, season ? `${KEHOACH_NO_FRAME_CODE}:${season}` : KEHOACH_NO_FRAME_CODE, ref),
      demandOrderId: `KCC-V1:${demandKey}`,
      groupSizeId: `KCC-KHUNG:${encodeURIComponent(machineType)}:${KEHOACH_NO_FRAME_CODE}:${encodeURIComponent(refKey)}`,
      styleCode: ref,
      poNumber: pos.length ? `PO ${pos.join(', ')}` : season || 'KHSX',
      customer: season ? `${first.customer || 'Khách KHSX'} · ${season}` : first.customer || 'Khách KHSX',
      artworkCode: prints.slice(0, 3).join(' / ') || 'Không có mã khung',
      machine: plannedMachine ? `${machineLabel} (${plannedMachine})` : machineLabel,
      kehoachSeason: season || undefined,
      kehoachColorDays: colorDays,
      kehoachNoFrameCode: true,
      kehoachOtherMachineFrames: otherMachineFrames.length ? otherMachineFrames : undefined,
      kehoachTechnologyCount: tlktFrames || undefined,
      type: 'SAN_XUAT',
      groupSize: 'Không có mã khung',
      nhomSize: nhomSize.length ? nhomSize : undefined,
      sizes: sizes.length ? sizes : undefined,
      selectedLayers: labels,
      frameApprovalKeys: colors.map((color) => `${KEHOACH_NO_FRAME_CODE}:${color}`),
      framesCount: colors.length,
      productionDate: planDate,
      neededDate: planDate,
      urgent: planDate <= todayIso && (isChot || late),
      kehoachDueDays: kehoachJobDueDays(jobs),
      kehoachLate: late || undefined,
      note: `${isChot ? 'Bản Chốt' : 'Lịch'} · ${jobs.length} lệnh in · API: lệnh chưa có mã khung, cần Kế hoạch bổ sung`,
      status: 'CHO_XEP',
      createdBy: 'API Kế hoạch (tự động)',
      createdAt: resp.asOf?.datasetAsOf || todayIso,
      artworkLocked: true,
    });
  }
  return requests;
}

// Kế hoạch đôi khi gắn mã khung ở một công nghệ nhưng nhập TLKT ở công nghệ khác
// (vd LCB-TE8105: mã 312DI_G2_… nằm ở cột digital, TLKT lại ở cột oval, digital trống).
// Digital luôn lấy TLKT Oval. Công nghệ khác chỉ ghép khi không mơ hồ: công nghệ có mã khung chưa có TLKT, và trong cùng hình in chỉ có
// đúng một công nghệ khác có TLKT nhưng không gắn mã khung nào.
function alignTlktToFrameTechnology(response: KehoachKhungResponse): KehoachKhungResponse {
  const hasTlkt = (summary: KehoachFrameSummary | undefined) =>
    Boolean(summary && (positiveFrameCount(summary.soKhung) || (summary.khungChiTiet?.length ?? 0) > 0));
  const items = (response?.items ?? []).map((item) => {
    if (!item.soKhung) return item;
    const rows = [
      ...(item.sizeGroups ?? []).flatMap((group) => group.khung ?? []),
      ...(item.khungChung ?? []),
      ...(item.khungNhomKhac ?? []),
    ];
    const techs = Object.keys(item.soKhung) as KehoachTechnology[];
    const coded = new Set(techs.filter((tech) => rows.some((row) => String(row.khung?.[tech] ?? '').trim())));
    const missing = [...coded].filter((tech) => !hasTlkt(item.soKhung?.[tech]));
    const soKhung = { ...item.soKhung };
    // Digital chạy trên máy Oval (OV14): TLKT của khung Digital nhập chung ở công nghệ Oval.
    if (missing.includes('digital') && hasTlkt(soKhung.oval)) soKhung.digital = soKhung.oval;
    const stillMissing = missing.filter((tech) => !hasTlkt(soKhung[tech]));
    const donors = techs.filter((tech) => !coded.has(tech) && hasTlkt(soKhung[tech]));
    if (stillMissing.length === 1 && donors.length === 1) soKhung[stillMissing[0]] = soKhung[donors[0]];
    return { ...item, soKhung };
  });
  return { ...response, items };
}

/** `onSaved`: nhận ngay bản server đã lưu (nếu có) trong lúc chờ; kết quả trả về luôn là bản mới. */
export async function fetchKhungByRef(
  ref: string,
  season?: string,
  signal?: AbortSignal,
  onSaved?: (saved: KehoachKhungResponse) => void
): Promise<KehoachKhungResponse> {
  const cleanRef = ref.trim();
  const cleanSeason = (season ?? '').trim();
  if (!cleanRef) {
    throw new Error('Vui lòng nhập mã hàng (REF).');
  }

  const params = new URLSearchParams({ ref: cleanRef });
  if (onSaved && isServerApiMode()) params.set('old', '1');
  // Tra cả mã rồi lọc mùa, để mọi nơi dùng chung một bản đã nhớ (API lọc mùa ra đúng các dòng này).
  const parse = async (res: Response) => {
    const all = await res.json() as KehoachKhungResponse;
    const items = cleanSeason ? (all.items ?? []).filter((item) => kehoachRefKey(item.season ?? '') === kehoachRefKey(cleanSeason)) : all.items;
    return alignTlktToFrameTechnology(normalizeKhungTotals({ ...all, items }));
  };

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 40_000); // lần đầu tra một mã API mất khoảng 15 giây
  try {
    const useBackendProxy = isServerApiMode();
    const { apiBaseUrl } = getDataSourceInfo();
    const endpoint = useBackendProxy
      ? `${apiBaseUrl}/kehoach/public/khung?${params.toString()}`
      : `${KEHOACH_PROXY_PATH}?${params.toString()}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (useBackendProxy) {
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(endpoint, {
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `API từ chối truy cập (HTTP ${res.status}). Admin vui lòng kiểm tra khóa API Kế hoạch trên server (mục Kết nối API).`
      );
    }
    if (res.status === 429) {
      throw new Error('Vượt giới hạn 30 lượt tra cứu/phút của server API. Vui lòng thử lại sau ít giây.');
    }
    if (res.status >= 500) {
      let detail = '';
      try {
        const body = (await res.json()) as { message?: string };
        if (body?.message) detail = ` (${body.message})`;
      } catch {
        // ignore non-json body
      }
      throw new Error(
        `Server kehoach.inkava.com.vn đang lỗi nội bộ HTTP ${res.status}${detail}. Vui lòng báo quản trị bên Kế hoạch kiểm tra log server.`
      );
    }
    if (!res.ok) {
      throw new Error(`API trả về mã lỗi HTTP ${res.status}.`);
    }
    const data = await parse(res);
    if (!res.headers.get('X-Tlkt-Old')) return data;
    onSaved?.(data);
    window.clearTimeout(timer);
    return await fetchKhungByRef(ref, season, signal);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
