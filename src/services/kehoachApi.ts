import { DemandOrder, GroupSizeDemand, PrepRequest } from '../types/khungban';
import { FACTORY_MACHINE_GROUPS, getMachineTechnologies } from '../data/seedData';
import { getDataSourceInfo } from './dataAdapter';
import { getAuthToken, isServerApiMode } from './serverSync';

export interface KehoachKhungMachineMap {
  k3: string | null;
  ban: string | null;
  btd: string | null;
  mtd: string | null;
  oval: string | null;
  digital: string | null;
}

export type KehoachTechnology = keyof KehoachKhungMachineMap;

export interface KehoachPlannedTechnology {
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
export interface KehoachPrintGroup {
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

export interface KehoachModel {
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

/** Mã màu từ trường model: phần trước " · " (vd. "F9W · 8A-16A" -> "F9W"). */
export function kehoachModelCode(model: string | null | undefined): string {
  return String(model ?? '').split('·')[0].trim();
}

export function kehoachOrderName(orderKey: string | null | undefined): string | null {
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

export interface KehoachKhungRow {
  rowId: number;
  khung: KehoachKhungMachineMap;
  note: string | null;
}

interface KehoachAdditionalFrame extends KehoachKhungRow {
  groupSizeId?: number | null;
}

export interface KehoachSizeGroup {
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
  tieuChuanChup: string | null;
  doDayKhung: string | null;
  soLanGat: string | null;
  soLanIn: number | null;
  soKhung: number | null;
  codeMuc: string | null;
}

interface KehoachFrameSummary {
  soKhung: number | null;
  soKhungXeo?: number | null;
  khungChiTiet: KehoachFrameDetail[];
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

export interface KehoachDemandImport {
  order: DemandOrder;
  legacyId: string;
  season: string;
}

const KEHOACH_PROXY_PATH = '/api/kehoach/public/khung';
export const KEHOACH_CAN_CHUP_URL = 'https://kehoach.inkava.com.vn/api/public/khung-can-chup';
const KEHOACH_CAN_CHUP_PROXY_PATH = '/api/kehoach/public/khung-can-chup';

export interface KhungCanChupJob {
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
  chupKhung?: {
    state: string;
    label: string;
    deadline: string | null;
    overdue?: boolean;
  };
}

export interface KhungCanChupItem {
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
}

const kehoachRefKey = (ref: string) => ref.trim().normalize('NFC').toUpperCase();
const kehoachPlanDay = (value: string | undefined) => value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';

export function buildKehoachRequestId(machineType: string, khung: string, ref: string): string {
  return `KCC-REQ:${encodeURIComponent(machineType)}:${encodeURIComponent(khung)}:${encodeURIComponent(kehoachRefKey(ref))}`;
}

export function getKehoachScheduledAssignments(response: KhungCanChupResponse): KehoachScheduledAssignment[] {
  const jobs = new Map<string, { assignment: KehoachScheduledAssignment; frames: Map<string, KehoachScheduledAssignment> }>();
  const jobKey = (job: KhungCanChupJob) => {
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
      const entry = jobKey(job);
      if (!entry) continue;
      addKehoachModel(entry.assignment, job);
      if (!job.machineType || job.machineType !== item.machineType) continue;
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
  for (const job of [...(response.chuaCoMaKhung ?? []), ...(response.chuaKhopHinhIn ?? [])]) jobKey(job);
  return [...jobs.values()].flatMap(({ assignment, frames }) => frames.size ? [...frames.values()] : [assignment])
    .sort((a, b) => a.day.localeCompare(b.day) || a.ref.localeCompare(b.ref) || (a.machine ?? '').localeCompare(b.machine ?? ''));
}

export function findKehoachAssignmentsForRef(assignments: KehoachScheduledAssignment[], ref: string) {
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

export function getKehoachPlannedMachineLabel(assignments: KehoachScheduledAssignment[]) {
  return [...new Set(assignments.map(({ machine, technologyLabel }) =>
    machine && technologyLabel ? `${technologyLabel} (${machine})` : machine || technologyLabel,
  ).filter(Boolean))].join(' / ');
}

export function matchKehoachDemandAssignments(demand: DemandOrder, assignments: KehoachScheduledAssignment[]) {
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
  const timer = window.setTimeout(() => controller.abort(), 15_000);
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

export function fetchKhungCanChup(from?: string, to?: string, signal?: AbortSignal): Promise<KhungCanChupResponse> {
  return readKhungCanChupResponse((response) => response.json(), from, to, signal);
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

  const summary = chosen.soKhung?.[technology];
  const techTotal = positiveFrameCount(summary?.soKhung);
  const rows = (summary?.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
  // Nhãn có màu + hình in để duyệt theo nhóm màu như danh sách từ khung-can-chup.
  const tag = `${chosen.color ? `Màu ${chosen.color}` : 'Màu chưa rõ'} · ${chosen.print} #${chosen.printId}`;
  const { keys, labels } = buildChecklistFromRows(tag, rows, techTotal);
  const targetCount = techTotal ?? keys.length;
  if (keys.length < targetCount) {
    for (let slot = keys.length + 1; slot <= targetCount; slot += 1) {
      keys.push(`KCC-SLOT:${technology}:${frameCode || chosen.ref}:${slot}/${targetCount}`);
      labels.push(`${tag} · Khung ${slot}/${targetCount}`);
    }
  }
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

  type PrintCandidate = { print: string; rows: KehoachFrameDetail[]; total: number; isPrimary: boolean };
  const candidates: PrintCandidate[] = [];
  for (const print of prints) {
    const rows = (print.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
    if (!rows.length) continue;
    const total = rows.reduce((sum, row) => sum + getDetailFrameCount(row), 0);
    const isPrimary = print.ref === primary?.ref && print.season === primary?.season;
    candidates.push({ print: print.print, rows, total, isPrimary });
  }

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

  // Chữ ký vật lý của bộ khung (Film + Lụa + Xéo + Độ dày + Khung DP):
  // nếu các màu vải khác nhau dùng chung 1 code khung và cùng y hệt thông số khung thì KHÔNG nhân bộ khung theo màu.
  const screenSpecSig = (rows: KehoachFrameDetail[]) =>
    rows
      .filter((row) => getDetailFrameCount(row) > 0)
      .map((row) => [row.bangFilm, row.lua || row.mesh, row.khungXeo, row.doDayKhung, row.khungDp].map((v) => String(v ?? '').trim().normalize('NFC').toUpperCase()).join('|'))
      .sort()
      .join('||');
  const seenSpecs = new Set<string>(selected ? [screenSpecSig(selected.rows)] : []);

  // Hình in khác của cùng mã có lệnh chạy (màu khác, TLKT khác):
  // chỉ thêm bộ khung riêng khi thông số khung vật lý KHÁC hẳn (không nhân lặp khi chung 1 bộ khung như 5244 K3 180K_G4_ILP).
  const runningIds = new Set(refJobs.map((j) => j.printId).filter((v): v is number => v != null));
  if (selectedPrint && runningIds.size > 0 && !runningIds.has(selectedPrint.printId) && keys.length > 0 && !keys[0].startsWith('KCC-FALLBACK:')) {
    // Hình in chính không có lệnh chạy: vẫn giữ để không mất khung đã duyệt, nhưng ghi rõ.
    for (let i = 0; i < labels.length; i += 1) labels[i] = `${labels[i]} (không có lệnh trong lịch)`;
  }
  const covered = new Set(selectedPrint ? colorsOf(selectedPrint.printId) : []);
  const sharedColors = new Set<string>(covered);
  const ownSelection = !targetRef || !selectedPrint || kehoachRefKey(selectedPrint.ref) === kehoachRefKey(targetRef);
  for (const print of ownSelection ? prints : []) {
    if (print === selectedPrint || !runningIds.has(print.printId)) continue;
    if (targetRef && kehoachRefKey(print.ref) !== kehoachRefKey(targetRef)) continue;
    const printColors = colorsOf(print.printId);
    if (printColors.length > 0 && printColors.every((c) => covered.has(c))) continue;
    printColors.forEach((c) => covered.add(c));
    const rows = (print.khungChiTiet ?? []).filter((row) => getDetailFrameCount(row) > 0);
    const spec = screenSpecSig(rows);
    // Nếu thông số khung vật lý giống hệt bộ khung đã chọn (hoặc không có chi tiết khác) -> dùng chung 1 bộ khung!
    if (!rows.length || seenSpecs.has(spec)) {
      printColors.forEach((c) => sharedColors.add(c));
      continue;
    }
    seenSpecs.add(spec);
    const total = positiveFrameCount(print.soKhung);
    const extra = buildChecklistFromRows(colorTag(print.printId, print.print), rows, total);
    for (let slot = extra.keys.length + 1; total !== undefined && slot <= total; slot += 1) {
      extra.keys.push(`KCC-SLOT:${item.machineType}:${item.khung}:${slot}/${total}`);
      extra.labels.push(`${colorTag(print.printId, print.print)} · Khung ${slot}/${total}`);
    }
    extra.keys.forEach((k, i) => { keys.push(`P${print.printId}|${k}`); labels.push(extra.labels[i]); });
  }
  // Nếu có thêm màu dùng chung bộ khung chính, hiển thị gộp danh sách màu trên nhãn bộ khung chính
  if (selectedPrint && sharedColors.size > colorsOf(selectedPrint.printId).length) {
    const oldPrefix = colorTag(selectedPrint.printId, selectedPrint.print);
    const mergedPrefix = `Màu ${Array.from(sharedColors).join(', ')} · ${selectedPrint.print} #${selectedPrint.printId}`;
    for (let i = 0; i < labels.length; i += 1) {
      if (labels[i].startsWith(oldPrefix)) {
        labels[i] = mergedPrefix + labels[i].slice(oldPrefix.length);
      }
    }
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

export function mergeKehoachRequestProgress(incoming: PrepRequest, previous: PrepRequest): PrepRequest {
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
  const hadInflatedColorDup =
    previous.status === 'DA_XONG' &&
    incoming.framesCount > 0 &&
    previous.framesCount > incoming.framesCount &&
    (previous.frameApprovalKeys ?? []).some((k) => /^P\d+\|/.test(k)) &&
    !(incoming.frameApprovalKeys ?? []).some((k) => /^P\d+\|/.test(k));
  const keepDone = previous.status === 'DA_XONG' && !hasNewColor && !hadInflatedColorDup && previous.framesCount > 0;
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
    const approved = new Set(oldIndices.map((index) => oldKeys[index]));
    doneIndices = newKeys.flatMap((key, index) => approved.has(key) ? [index] : []);
  } else {
    const sameLegacySet = !oldKeys && (request.framesCount === previous.framesCount) &&
      (!newKeys || newKeys.length === 1) && incoming.demandOrderId === previous.demandOrderId;
    doneIndices = sameLegacySet ? oldIndices : [];
  }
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
    orderCancelled: previous.orderCancelled,
    screenTickManual: previous.screenTickManual,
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
  const pendingRequests: PrepRequest[] = [];
  const completedIds = new Set<string>();
  const todayIso = resp.today;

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
    // "Không rõ" (Kế hoạch không có dòng Sẵn sàng) nhưng đã có lệnh chốt/lịch lên máy: vẫn là bộ khung phải chụp theo lịch,
    // tạo phiếu để khớp với lịch API (file Phòng Bảng tô xanh sẽ tự tích đã chụp).
    const unknownButScheduled = item.chupKhung?.state === 'khong_ro' &&
      (item.jobs ?? []).some((job) => /^(chot|lich)$/.test(job.source) && Boolean(job.machine) && job.machineType === item.machineType);
    if (item.chupKhung?.state !== 'chua' && !unknownButScheduled) {
      continue;
    }

    const machineLabel = item.machineLabel || machineType.toUpperCase();

    for (const { ref, season } of refEntries) {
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
        kehoachLate: isBacklog || undefined,
        note: `${sourceTag} · ${refJobs.length || item.jobCount} lệnh in${unknownButScheduled ? ` · API: ${item.chupKhung?.label || 'Không rõ trạng thái chụp'}` : ''}${sharedRefs.length ? ` · Chung khung: ${sharedRefs.join(', ')}` : ''}${item.note ? ` · ${item.note}` : ''}`,
        status: 'CHO_XEP',
        createdBy: 'API Kế hoạch (Tự động)',
        createdAt: resp.asOf?.datasetAsOf || todayIso,
        artworkLocked: true,
      });
    }
  }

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

export async function fetchKhungByRef(
  ref: string,
  season?: string,
  signal?: AbortSignal
): Promise<KehoachKhungResponse> {
  const cleanRef = ref.trim();
  const cleanSeason = (season ?? '').trim();
  if (!cleanRef) {
    throw new Error('Vui lòng nhập mã hàng (REF).');
  }

  const params = new URLSearchParams({ ref: cleanRef });
  if (cleanSeason) params.set('season', cleanSeason);

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 12_000);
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
        `API từ chối truy cập (HTTP ${res.status}). Admin vui lòng kiểm tra Khóa API Kế Hoạch trên server (mục Kết nối API).`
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
    return await res.json() as KehoachKhungResponse;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function getNewKehoachDemandOrders(
  existing: DemandOrder[],
  imports: KehoachDemandImport[]
): DemandOrder[] {
  const existingById = new Map(existing.map((order) => [order.id, order]));
  const additions = new Map<string, DemandOrder>();
  for (const { order, legacyId, season } of imports) {
    const legacyOrder = existingById.get(legacyId);
    const matchesLegacySeason = legacyOrder?.artworkVersion.startsWith(`${season} · API #`);
    if (existingById.has(order.id) || matchesLegacySeason || additions.has(order.id)) continue;
    additions.set(order.id, order);
  }
  return Array.from(additions.values());
}
