import { addIsoDays, formatVnDateFull, getMachineTechnology, getWeekMonday, TODAY } from '../data/seedData';
import { kehoachFrameColors, mapKhungCanChupToPrepRequests, mergeKehoachRequestProgress, type KhungCanChupResponse, type PlannedFrame } from '../services/kehoachApi';
import type { ExtraShotConfirm, PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { stampIsoDate } from './demandScope';
import { frameCodeSize } from './scheduleGrouping';
import { colorKey, colorShotFromPlan, foldText, isSupportShot, namesSize, refKey, sameCustomer, sameTech, screenRowsForRef, skipsMiddleSize } from './screenRoomStatus';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const framesOf = (list: { frames: string }[]) => list.reduce((sum, row) => sum + (Number.parseInt(row.frames, 10) || 0), 0);

/** Giờ xong là ngày chụp ghi trong file (dòng xanh muộn nhất, không sau lúc đối chiếu), không phải lúc app đọc file. */
const shotStamp = (dates: string[], stamp: string) => {
  const last = dates.filter((date) => ISO.test(date) && date <= (stampIsoDate(stamp) || TODAY)).sort().pop();
  return last ? formatVnDateFull(last) : stamp;
};

/** Ghi hoặc bỏ lý do chưa tự tích; không đổi gì thì trả đúng phiếu cũ. */
export const withTickNote = (req: PrepRequest, screenTickNote?: string): PrepRequest =>
  req.screenTickNote === screenTickNote ? req : { ...req, screenTickNote };

/**
 * Phiếu có khung ghi màu (mỗi màu một TLKT): màu nào trong file Phòng Bảng đã tô xanh đủ các dòng
 * (đúng mã hoặc mã rút gọn cùng khách, cùng công nghệ, nhóm size nằm trong nhóm size của phiếu) thì tích các khung của màu đó.
 * Không tính dòng hỗ trợ; tổng số khung phải đủ cho màu đó (dòng không ghi màu thì đủ cho cả phiếu), thiếu thì ghi lý do để tích tay.
 * Chỉ tính dòng chụp trong 30 ngày trước ngày lên máy của màu (và không trước mốc cutoff), vì bản cũ có thể đã hủy.
 * Trả null nếu phiếu không có khung ghi màu (dùng cách đối chiếu theo mã).
 */
export function tickRequestByScreenColors(
  req: PrepRequest,
  rowsByRef: Map<string, ScreenRoomPlanRow[]>,
  cutoffIso: string,
  stamp: string,
  recentFrom?: string
): { req: PrepRequest; changed: boolean; greenColors: string[] } | null {
  if (req.screenTickManual) return { req, changed: false, greenColors: [] };
  if (req.selectedLayers.length !== req.framesCount) return null;
  const frameColors = req.selectedLayers.map(kehoachFrameColors);
  if (!frameColors.some(Boolean)) return null;
  const refRows = (screenRowsForRef(rowsByRef, req.styleCode, req.customer.split(' · ')[0]) ?? []).filter((row) => !isSupportShot(row));
  const colorCount = new Set(frameColors.flatMap((list) => list ?? [])).size;
  let note: string | undefined;
  const shotDates: string[] = [];
  const greenByColor = new Map<string, boolean>();
  const isGreen = (color: string) => {
    if (!greenByColor.has(color)) {
      const day = req.kehoachColorDays?.[color] ?? req.neededDate;
      const windowStart = ISO.test(day) ? addIsoDays(day, -30) : cutoffIso;
      const lower = windowStart > cutoffIso ? windowStart : cutoffIso;
      // Dòng chưa có ngày (chưa chụp) vẫn xét để biết màu còn thiếu; dòng có ngày chỉ lấy trong khoảng gần.
      const recent = refRows.filter((row) => (ISO.test(row.date) ? row.date >= lower : !row.shotCompleted));
      const shot = colorShotFromPlan(recent, req.machine, color, req.nhomSize ?? [], recentFrom);
      const need = shot.general ? req.framesCount : frameColors.filter((list) => list?.includes(color)).length;
      const enough = framesOf(shot.rows) >= need;
      if (shot.status === 'done' && !enough) {
        note ??= shot.general
          ? `Phòng Bảng đã tô xanh ${framesOf(shot.rows)} khung${colorCount > 1 ? ', không ghi màu' : ''}; kế hoạch cần ${need} khung${colorCount > 1 ? ` cho ${colorCount} màu` : ''}`
          : `Phòng Bảng đã tô xanh màu ${color} ${framesOf(shot.rows)} khung; kế hoạch cần ${need} khung`;
      }
      if (shot.status === 'done' && enough) shotDates.push(...shot.rows.map((row) => row.shotDate));
      greenByColor.set(color, shot.status === 'done' && enough);
    }
    return greenByColor.get(color)!;
  };
  const before = new Set(req.completedFrameIndices ?? []);
  const after = new Set(before);
  frameColors.forEach((colors, idx) => {
    if (colors && colors.every(isGreen)) after.add(idx);
  });
  const greenColors = Array.from(greenByColor.entries()).filter(([, v]) => v).map(([c]) => c);
  if (after.size === before.size) return { req: withTickNote(req, note), changed: false, greenColors };
  const indices = Array.from(after).sort((x, y) => x - y);
  if (indices.length >= req.framesCount) {
    return {
      changed: true,
      greenColors,
      req: {
        ...req,
        status: 'DA_XONG',
        completedFrameIndices: indices,
        partialNote: undefined,
        screenTickNote: undefined,
        completedAt: shotStamp(shotDates, stamp),
        completedBy: `Phòng Bảng (tô xanh màu ${greenColors.join(', ')} trong file)`,
      },
    };
  }
  return {
    changed: true,
    greenColors,
    req: { ...req, completedFrameIndices: indices, partialNote: `Đã chụp theo file Phòng Bảng: màu ${greenColors.join(', ')}`, partialUpdatedAt: stamp, screenTickNote: note },
  };
}

export function normalizeStyleKey(styleCode: string): string {
  return styleCode.trim().normalize('NFC').toUpperCase();
}

/**
 * Mã hàng (theo công nghệ) có hơn một mã khung, vd. mỗi size một mã: trả size ghi trong từng mã khung (rỗng nếu không ghi), để chỉ tích theo dòng xanh
 * ghi rõ size (tickRequestBySize). Một mã khung thì trả null. Tính cả phiếu đã xong trong 30 ngày (khoảng ngày của việc tự
 * tích), để phiếu mở cuối cùng không bị tự đóng.
 */
export function multiFrameSizes(requests: PrepRequest[]): (r: PrepRequest) => string[] | null {
  const key = (r: PrepRequest) => `${normalizeStyleKey(r.styleCode)}|${getMachineTechnology(r.machine)}`;
  const codes = new Map<string, Map<string, string>>();
  const recentFrom = addIsoDays(TODAY, -30);
  for (const r of requests) {
    if (r.orderCancelled || (r.status === 'DA_XONG' && r.neededDate < recentFrom)) continue;
    codes.set(key(r), (codes.get(key(r)) ?? new Map<string, string>()).set(r.groupSize.trim().toUpperCase(), frameCodeSize(r.groupSize)));
  }
  return (r) => {
    const tags = codes.get(key(r));
    return tags && tags.size > 1 ? [...tags.values()] : null;
  };
}

/** Dòng có ghi size nào đó (kể cả size không có trong kế hoạch). */
const HAS_SIZE = /(?<![\w/-])(?:\d?X*[SML]|\d+\s*(?:-\s*\d+)?\s*[AMYT])(?![\w/-])|SIZE[^A-Z\d]*\d/;

/**
 * Phiếu của mã có nhiều mã khung: chỉ tích khi dòng xanh ghi đúng size của phiếu và đủ khung cho các màu. Dòng ghi màu thì tính
 * riêng màu đó. Có dòng xanh mà không chắc thì để Phòng Bảng tích tay, ghi lý do vào `screenTickNote`.
 */
export function tickRequestBySize(
  req: PrepRequest,
  sizeTags: string[],
  rowsByRef: Map<string, ScreenRoomPlanRow[]>,
  cutoffIso: string,
  stamp: string
): { req: PrepRequest; changed: boolean } {
  const withNote = (note?: string) => ({ req: withTickNote(req, note), changed: false });
  const windowStart = ISO.test(req.neededDate) ? addIsoDays(req.neededDate, -30) : cutoffIso;
  const lower = windowStart > cutoffIso ? windowStart : cutoffIso;
  const rows = (screenRowsForRef(rowsByRef, req.styleCode, req.customer.split(' · ')[0]) ?? []).filter((row) =>
    row.sheet === 'NANG-LUC-CHUP-BANG' && sameTech(row.technology, req.machine) && !isSupportShot(row)
    && (ISO.test(row.date) ? row.date >= lower : !row.shotCompleted));
  const textOf = (row: ScreenRoomPlanRow) => `${row.groupSize} ${row.note ?? ''}`;
  const allGreen = (list: ScreenRoomPlanRow[]) => list.every((row) => row.shotCompleted);
  const tag = frameCodeSize(req.groupSize);
  const mine = tag ? rows.filter((row) => namesSize(textOf(row), tag) && !skipsMiddleSize(textOf(row), sizeTags)) : [];
  if (!mine.some((row) => row.shotCompleted)) {
    const unclear = rows.filter((row) => row.shotCompleted && (!tag || skipsMiddleSize(textOf(row), sizeTags) || !HAS_SIZE.test(foldText(textOf(row)))));
    return withNote(unclear.length ? `Phòng Bảng đã tô xanh ${framesOf(unclear)} khung nhưng không ghi rõ ${tag ? 'size' : 'mã khung'}` : undefined);
  }
  if (sizeTags.filter((other) => foldText(other) === foldText(tag)).length > 1) return withNote(`Phòng Bảng đã tô xanh size ${tag}, nhưng size này có nhiều mã khung`);
  if (req.frameApprovalKeys?.length && req.frameApprovalKeys.every((key) => key.startsWith('KCC-FALLBACK:'))) return withNote(`Phòng Bảng đã tô xanh size ${tag}, nhưng Kế hoạch chưa có số khung để đối chiếu`);

  const labels = req.selectedLayers.length === req.framesCount ? req.selectedLayers : Array.from({ length: req.framesCount }, () => '');
  const frameColors = labels.map((label) => kehoachFrameColors(label) ?? []);
  const colors = [...new Set(frameColors.flat())];
  const colorOf = (row: ScreenRoomPlanRow) => colors.filter((color) => foldText(row.color).split(/[,+/]/).some((part) => colorKey(part) === colorKey(color)));
  const general = mine.filter((row) => colorOf(row).length === 0);
  const enough = general.length > 0 && allGreen(general) && framesOf(general) >= req.framesCount;
  const shot = (color: string) => {
    const own = mine.filter((row) => colorOf(row).includes(color));
    if (!own.length) return enough;
    return allGreen(own) && framesOf(own) >= frameColors.filter((list) => list.includes(color)).length;
  };
  const shotColors = new Set(colors.filter(shot));
  const done = new Set(req.completedFrameIndices ?? []);
  const before = done.size;
  frameColors.forEach((list, i) => { if (list.length ? list.every((color) => shotColors.has(color)) : enough) done.add(i); });

  const green = framesOf(mine.filter((row) => row.shotCompleted));
  const note = done.size >= req.framesCount ? undefined
    : !allGreen(mine) ? `Size ${tag}: Phòng Bảng còn dòng chưa tô xanh`
      : `Phòng Bảng đã tô xanh size ${tag} ${green} khung${general.length && colors.length > 1 ? ', không ghi màu' : ''}; kế hoạch cần ${req.framesCount} khung${colors.length > 1 ? ` cho ${colors.length} màu` : ''}`;
  if (done.size === before) return withNote(note);
  const completedFrameIndices = [...done].sort((a, b) => a - b);
  if (!note) {
    return { changed: true, req: { ...req, status: 'DA_XONG', completedFrameIndices, partialNote: undefined, screenTickNote: undefined, completedAt: shotStamp(mine.map((row) => row.date), stamp), completedBy: `Phòng Bảng (tô xanh size ${tag} trong file)` } };
  }
  return { changed: true, req: { ...req, completedFrameIndices, partialNote: `Đã chụp theo file Phòng Bảng: size ${tag}, màu ${[...shotColors].join(', ')}`, partialUpdatedAt: stamp, screenTickNote: note } };
}

export function isDamagedFrameText(text?: string): boolean {
  if (!text) return false;
  // Phải là từ đứng riêng: "hư" nằm trong "chưa/như", "ng" nằm trong "không/đúng" không phải khung hỏng.
  return /(?<![\p{L}\p{N}])(?:hỏng|rách|tụt|vỡ|hư|ng)(?![\p{L}\p{N}])/iu.test(text.normalize('NFC'));
}

/** Phiếu chụp bù: báo khẩn, khung hỏng, hoặc SX kiểm kho báo thiếu (REQ-). Khung cũ hay dòng xanh cũ không đóng thay được. */
export function isDamagedOrReplacementRequest(r: PrepRequest): boolean {
  return (
    r.id.startsWith('REQ-') ||
    r.type === 'AD_HOC' ||
    isDamagedFrameText(r.adHocReason) ||
    isDamagedFrameText(r.note)
  );
}

interface ShotEntry {
  tokens: string[];
  tech: string;
  date: string;
  row: ScreenRoomPlanRow;
}

const refTokens = (ref: string, ignorePo = false) =>
  ref.split(/[+,/]|\s+_\s+/).map((part) => normalizeStyleKey(ignorePo ? part.replace(/\s*-\s*PO\s*\d+\s*$/i, '') : part)).filter((part) => part.length >= 3);

export type NextWeekPlan = { ref: string; technologyLabel: string }[];

/** Dòng chụp từ tuần này trở đi có mã nằm trong kế hoạch tuần sau (cùng công nghệ): chụp trước, không phải ngoài kế hoạch. */
export function isShotForNextWeek(shot: { ref: string; technology: string; date: string }, nextWeek: NextWeekPlan = [], today = TODAY): boolean {
  if (!nextWeek.length || shot.date < getWeekMonday(today)) return false;
  const tokens = refTokens(shot.ref, true);
  const tech = getMachineTechnology(shot.technology);
  return nextWeek.some((a) => (!shot.technology || getMachineTechnology(a.technologyLabel) === tech) && tokensMatchStyle(tokens, a.ref));
}

/** Các dòng đã tô xanh trong NANG-LUC-CHUP-BANG từ mốc cutoff, tách sẵn mã hàng để đối chiếu. */
/** `ignorePo`: "VTS001 - PO02" là mã VTS001. Chỉ dùng để đối chiếu; tự xác nhận đã chụp thì không, kẻo đóng nhầm phiếu của PO khác. */
export function getShotEntries(rows: ScreenRoomPlanRow[], cutoffIso: string, ignorePo = false): ShotEntry[] {
  return rows
    .filter((row) => row.sheet === 'NANG-LUC-CHUP-BANG' && row.shotCompleted && ISO.test(row.date) && row.date >= cutoffIso)
    .map((row) => ({
      tokens: refTokens(row.ref, ignorePo),
      tech: row.technology ? getMachineTechnology(row.technology) : '',
      date: row.date,
      row,
    }));
}

/** Mã hàng của phiếu khớp một mã trên dòng file: đúng mã, đúng phần trước dấu "-", hoặc mã rút gọn ở cuối (≥ 4 ký tự). */
// Chuẩn hóa mã tốn kém khi đối chiếu hàng nghìn dòng × phiếu; số mã khác nhau có hạn nên giữ sẵn.
const styleKeyCache = new Map<string, { style: string; base: string }>();
export function tokensMatchStyle(tokens: string[], styleCode: string): boolean {
  let cached = styleKeyCache.get(styleCode);
  if (!cached) {
    const key = normalizeStyleKey(styleCode);
    cached = { style: key, base: key.split('-')[0] };
    styleKeyCache.set(styleCode, cached);
  }
  const { style, base } = cached;
  return tokens.some((tok) => tok === style || tok === base || (tok.length >= 4 && style.endsWith(tok)));
}

export interface ShotNotInPlanLine {
  color: string;
  groupSize: string;
  frames: number;
  note?: string;
  priority?: string;
  team?: string;
}

export type ShotNotInPlanKind = ExtraShotConfirm['kind'];

export interface ShotNotInPlan {
  /** Khóa ngày + mã + công nghệ, dùng cho xác nhận đã chụp. */
  id: string;
  /** NOT_IN_PLAN: không có trên kế hoạch tuần; EXTRA: có lịch in nhưng API đã báo đủ khung (chụp thêm / chụp lại); SUPPORT: dòng hỗ trợ, tức báo khung gấp. */
  kind: ShotNotInPlanKind;
  ref: string;
  customer: string;
  technology: string;
  season: string;
  po: string;
  /** Ngày chụp (YYYY-MM-DD): file Phòng Bảng chỉ ghi ngày, không ghi giờ. */
  date: string;
  frames: number;
  lines: ShotNotInPlanLine[];
}

/**
 * Dòng tô xanh trong file Phòng Bảng chụp đúng ngày `day` mà không có phiếu (chưa hủy) nào trong tuần chứa ngày đó.
 * Mã có trên lịch API tuần đó nhưng không có phiếu (API đã báo đủ khung) là "chụp thêm"; còn lại là ngoài kế hoạch.
 * `splitSupport`: dòng hỗ trợ là báo khung gấp, tách mục riêng và hiện cả khi mã có trong kế hoạch, trừ khi phiếu khẩn trên app đã xong ngày đó.
 * Gộp theo mã + công nghệ, giữ từng dòng (màu, nhóm size, số khung, ghi chú).
 */
export function shotsNotInPlan(
  rows: ScreenRoomPlanRow[],
  requests: PrepRequest[],
  day: string,
  schedule: { ref: string; day: string }[] = [],
  splitSupport = false
): ShotNotInPlan[] {
  const weekStart = getWeekMonday(day);
  const withRequest = requests.filter((r) => !r.orderCancelled && ((r.plannedDate ?? '') >= weekStart || (r.neededDate ?? '') >= weekStart));
  const scheduled = schedule.filter((a) => a.day >= weekStart);
  const groups = new Map<string, ShotNotInPlan>();
  for (const entry of getShotEntries(rows.filter((row) => row.date === day), day, true)) {
    const { row } = entry;
    const support = splitSupport && isSupportShot(row);
    if (support
      ? requests.some((r) => r.type === 'AD_HOC' && r.status === 'DA_XONG' && stampIsoDate(r.completedAt ?? '') === day && sameTech(row.technology, r.machine) && tokensMatchStyle(entry.tokens, r.styleCode))
      : withRequest.some((r) => tokensMatchStyle(entry.tokens, r.styleCode))) continue;
    const kind: ShotNotInPlanKind = support ? 'SUPPORT' : scheduled.some((a) => tokensMatchStyle(entry.tokens, a.ref)) ? 'EXTRA' : 'NOT_IN_PLAN';
    const id = `${row.date}|${refKey(row.ref)}|${refKey(row.technology)}${support ? '|hotro' : ''}`;
    const group = groups.get(id) ?? {
      id, kind, ref: row.ref.trim(), customer: row.customer, technology: row.technology, season: row.season, po: row.po, date: row.date, frames: 0, lines: [],
    };
    const frames = Number.parseInt(row.frames, 10) || 0;
    group.frames += frames;
    group.lines.push({ color: row.color, groupSize: row.groupSize, frames, note: row.note, priority: row.priority, team: row.team });
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.ref.localeCompare(b.ref) || a.technology.localeCompare(b.technology));
}

const EXTRA_SHOT_KEEP_DAYS = 180;
export const EXTRA_SHOT_CONFIRMER = 'Phòng Bảng (tô xanh)';

/** Ghi xác nhận đã chụp (nguồn + giờ) cho một mục; đã có thì giữ nguyên lần đầu. Bỏ bản ghi cũ hơn 180 ngày. */
export function confirmExtraShot(
  list: ExtraShotConfirm[] | undefined,
  item: Pick<ShotNotInPlan, 'id' | 'ref' | 'technology' | 'frames' | 'kind' | 'date'>,
  by: string,
  at: string,
  today: string
): ExtraShotConfirm[] {
  const current = list ?? [];
  if (current.some((c) => c.id === item.id)) return current;
  const keepFrom = addIsoDays(today, -EXTRA_SHOT_KEEP_DAYS);
  return [
    ...current.filter((c) => c.day >= keepFrom),
    { id: item.id, day: item.date, ref: item.ref, technology: item.technology, frames: item.frames, kind: item.kind, confirmedAt: at, confirmedBy: by },
  ];
}

/** Dòng xanh (không tính hỗ trợ) của một mã từ ngày `from`. Mã rút gọn thì phải cùng khách, kẻo nhận nhầm mã trùng đuôi số. */
export function shotEntriesFor(entries: ShotEntry[], styleCode: string, customer: string, from: string): ShotEntry[] {
  const style = normalizeStyleKey(styleCode);
  const cust = customer.split(' · ')[0];
  return entries.filter((entry) => entry.date >= from && !isSupportShot(entry.row) && tokensMatchStyle(entry.tokens, styleCode)
    && (entry.tokens.includes(style) || sameCustomer(entry.row.customer, cust)));
}

export const shotEntryFrames = (entries: ShotEntry[]) => framesOf(entries.map((entry) => entry.row));

/**
 * Phiếu không có khung ghi màu: các dòng xanh cùng mã hàng, cùng công nghệ, từ 30 ngày trước ngày cần, đủ số khung thì coi là chụp xong.
 * Có dòng xanh mà thiếu khung thì trả phiếu còn mở kèm lý do. Không có dòng nào thì trả null.
 * Ngày trong file là ngày xếp lịch: tô xanh mà ngày còn ở tương lai là đã chụp trước, nên lấy giờ đối chiếu làm giờ xong.
 */
export function completeRequestByShot(req: PrepRequest, entries: ShotEntry[], cutoffIso: string, stamp: string): PrepRequest | null {
  const tech = getMachineTechnology(req.machine);
  // Tự chạy định kỳ nên chỉ nhận lần chụp gần ngày cần (bản cũ có thể đã hủy).
  const lower = ISO.test(req.neededDate) ? addIsoDays(req.neededDate, -30) : cutoffIso;
  const matches = shotEntriesFor(entries, req.styleCode, req.customer ?? '', lower)
    .filter((entry) => !entry.tech || entry.tech === 'Chưa gán máy' || tech === 'Chưa gán máy' || entry.tech === tech);
  if (!matches.length) return null;
  if (shotEntryFrames(matches) < req.framesCount) {
    return withTickNote(req, `Phòng Bảng đã tô xanh ${shotEntryFrames(matches)} khung; kế hoạch cần ${req.framesCount} khung`);
  }
  return {
    ...req,
    status: 'DA_XONG',
    completedFrameIndices: Array.from({ length: req.framesCount }, (_, i) => i),
    partialNote: undefined,
    screenTickNote: undefined,
    completedAt: shotStamp(matches.map((entry) => entry.date), stamp),
    completedBy: 'Phòng Bảng (Tích xanh NANG-LUC-CHUP-BANG)',
  };
}

const REVIEW_DAYS = 30;
/** Người xác nhận là bước tự đọc file, không phải người bấm. */
export const isFileConfirmer = (by?: string) => /^Phòng Bảng \(t[ôí](?: xanh|ch xanh)/i.test(by ?? '');
const isShared = (by = '') => /dùng chung bộ khung/i.test(by);
const FILE_PARTIAL = 'Đã chụp theo file Phòng Bảng:';

/** Phiếu do file tự đóng (hoặc tự tích một phần) trong 30 ngày, chưa ai sửa tay: phải soát lại với file mới. */
export function needsFileReview(r: PrepRequest): boolean {
  if (r.orderCancelled || r.screenTickManual || isDamagedOrReplacementRequest(r)) return false;
  if (r.status !== 'DA_XONG') return Boolean(r.partialNote?.startsWith(FILE_PARTIAL)) && !r.partialUpdatedBy;
  return isFileConfirmer(r.completedBy) && !isShared(r.completedBy) && stampIsoDate(r.completedAt ?? '') >= addIsoDays(TODAY, -REVIEW_DAYS);
}

export const reopenFileShot = (r: PrepRequest): PrepRequest => ({
  ...r, status: r.plannedDate ? 'DA_XEP' : 'CHO_XEP', completedFrameIndices: [], completedAt: undefined, completedBy: undefined,
  mergedFrameCodes: undefined, sharedColors: undefined, partialNote: undefined, partialUpdatedAt: undefined,
});

/**
 * Bỏ xác nhận tự động khi file không còn đủ dòng xanh làm căn cứ; đủ thì chỉ sửa giờ xong về ngày chụp ghi trong file.
 * Chạy lại đúng luật đã đóng phiếu, chỉ trên dòng xanh và nới khoảng ngày, để phiếu đúng không bị mở vì lịch đổi hay file có thêm dòng mới.
 * File không có dòng nào cũ tới khoảng cần xét (vd. file năm mới) thì không kết luận.
 */
export function reviewFileShots(requests: PrepRequest[], rows: ScreenRoomPlanRow[], cutoffIso: string): PrepRequest[] {
  const entries = getShotEntries(rows, cutoffIso);
  const oldest = rows.reduce((min, row) => (ISO.test(row.date) && row.date < min ? row.date : min), '9999');
  const greenByRef = new Map<string, ScreenRoomPlanRow[]>();
  for (const { row } of entries) greenByRef.set(refKey(row.ref), [...(greenByRef.get(refKey(row.ref)) ?? []), row]);
  return requests.map((r) => {
    if (!needsFileReview(r)) return r;
    const at = r.completedAt ?? r.partialUpdatedAt ?? '';
    const neededDate = [r.neededDate, stampIsoDate(at)].filter((d) => ISO.test(d)).sort()[0] ?? TODAY;
    if (oldest > addIsoDays(neededDate, -REVIEW_DAYS)) return r;
    const blank = { ...reopenFileShot(r), neededDate, kehoachColorDays: undefined };
    const bySize = /size/.test(r.completedBy ?? r.partialNote ?? '');
    const byRule = bySize ? tickRequestBySize(blank, [frameCodeSize(r.groupSize)], greenByRef, cutoffIso, at)
      : /màu/.test(r.completedBy ?? r.partialNote ?? '') ? tickRequestByScreenColors(blank, greenByRef, cutoffIso, at, '') : null;
    const checked = byRule?.req ?? completeRequestByShot(blank, entries, cutoffIso, at) ?? blank;
    if (r.status === 'DA_XONG') {
      if (checked.status !== 'DA_XONG') return reopenFileShot(r);
      return checked.completedAt === r.completedAt ? r : { ...r, completedAt: checked.completedAt };
    }
    const proven = new Set(checked.completedFrameIndices ?? []);
    const kept = (r.completedFrameIndices ?? []).filter((i) => proven.has(i));
    return kept.length === (r.completedFrameIndices?.length ?? 0) ? r
      : { ...r, completedFrameIndices: kept, ...(kept.length ? {} : { partialNote: undefined, partialUpdatedAt: undefined }) };
  });
}

/**
 * Tình trạng chụp của các bộ khung mà API còn báo chưa chụp, theo đúng quy tắc tự xác nhận phiếu chụp: giữ phần đã xác nhận
 * trong hệ thống, rồi đối chiếu file Phòng Bảng. Chỉ tính để hiển thị, không ghi vào phiếu.
 */
export function getPlannedRequestProgress(
  resp: KhungCanChupResponse,
  requests: PrepRequest[],
  rows: ScreenRoomPlanRow[],
  cutoffIso: string
): Map<string, PrepRequest> {
  const existing = new Map(requests.map((req) => [req.id, req]));
  const entries = getShotEntries(rows, cutoffIso);
  const rowsByRef = new Map<string, ScreenRoomPlanRow[]>();
  for (const row of rows) rowsByRef.set(refKey(row.ref), [...(rowsByRef.get(refKey(row.ref)) ?? []), row]);
  const incomingReqs = mapKhungCanChupToPrepRequests(resp).pendingRequests;
  const sizesOf = multiFrameSizes([...incomingReqs, ...requests]);
  return new Map(incomingReqs.map((incoming) => {
    const previous = existing.get(incoming.id);
    const req = previous ? mergeKehoachRequestProgress(incoming, previous) : incoming;
    if (req.status === 'DA_XONG' || req.screenTickManual || isDamagedOrReplacementRequest(req) || !entries.length) return [req.id, req];
    const sizes = sizesOf(req);
    if (sizes) return [req.id, tickRequestBySize(req, sizes, rowsByRef, cutoffIso, '').req];
    const byColor = tickRequestByScreenColors(req, rowsByRef, cutoffIso, '');
    return [req.id, byColor ? byColor.req : completeRequestByShot(req, entries, cutoffIso, '') ?? req];
  }));
}

/** Đã chụp khi phiếu của mọi mã hàng dùng khung đều xong; có khung xong nhưng chưa đủ thì là một phần. */
export function plannedFrameState(frame: PlannedFrame, progress: Map<string, PrepRequest>): { state: string; confirmedBy: string | null } {
  if (frame.shootState === 'dat' || frame.shootState === 'khong_ap_dung') return { state: frame.shootState, confirmedBy: null };
  const reqs = frame.requestIds.map((id) => progress.get(id));
  if (reqs.length && reqs.every((req) => req?.status === 'DA_XONG')) return { state: 'dat', confirmedBy: reqs[0]?.completedBy || null };
  const partial = reqs.some((req) => req?.status === 'DA_XONG' || req?.completedFrameIndices?.length);
  return { state: partial ? 'mot_phan' : frame.shootState, confirmedBy: null };
}
