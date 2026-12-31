import { getMachineTechnology } from '../data/seedData';
import { formatKehoachSizeSummary, frameSplitText, kehoachFrameColors, physicalFrameKey, sortSizesNaturally } from '../services/kehoachApi';
import { frameStandard } from './frameSet';
import type { PrepRequest, ShiftType, WorkOrderType } from '../types/khungban';
import { sampleDetail } from './sampleRequests';

interface ItemizedFrame {
  globalIndex: number;
  label: string;
}

interface FrameGroup {
  key: string;
  label: string;
  items: ItemizedFrame[];
}

interface SizeVariantBucket {
  sizeTag: string;
  frameCode: string;
  requests: PrepRequest[];
  totalFrames: number;
  doneFrames: number;
}

export interface StyleRequestGroup {
  key: string;
  styleCode: string;
  styleCodes: string[];
  sharedFrameCode?: string;
  sizeFamilyBase?: string;
  sizeVariants: SizeVariantBucket[];
  machineTech: string;
  shift?: ShiftType;
  customer: string;
  poNumber: string;
  machines: string[];
  requests: PrepRequest[];
  totalFrames: number;
  doneFrames: number;
  urgent: boolean;
  type: WorkOrderType;
  earliestNeededDate: string;
  earliestNeededTime?: string;
  earliestProdDate: string;
  allArtworkLocked: boolean;
  anyCancelled: boolean;
}

export function getFramesByGroupSize(req: PrepRequest): FrameGroup[] {
  if (req.selectedLayers.length === req.framesCount) {
    const groupsMap = new Map<string, ItemizedFrame[]>();
    let hasGsPrefix = false;
    // Nhãn từ API dạng "Màu GH0 · CA SAU #5582 · Film 1/5 · …": nhóm theo màu (mỗi màu một TLKT).
    const colorMatches = req.selectedLayers.map((raw) => raw.match(/^(Màu [^·]+·\s*[^·]+?)\s*·\s*(.+)$/));
    if (colorMatches.every(Boolean)) {
      const byColor = new Map<string, ItemizedFrame[]>();
      colorMatches.forEach((m, idx) => {
        const gKey = m![1].trim();
        byColor.set(gKey, [...(byColor.get(gKey) ?? []), { globalIndex: idx, label: m![2].trim() }]);
      });
      return Array.from(byColor.entries()).map(([key, items]) => ({ key: `${req.groupSize}|${key}`, label: `${req.groupSize} · ${key}`, items }));
    }
    req.selectedLayers.forEach((raw, idx) => {
      const match = raw.match(/^(GS\d+)\s*[·-]\s*(.+)$/i);
      if (match) {
        hasGsPrefix = true;
        const gKey = match[1].toUpperCase();
        const cleanLabel = match[2].trim();
        const arr = groupsMap.get(gKey) ?? [];
        arr.push({ globalIndex: idx, label: cleanLabel });
        groupsMap.set(gKey, arr);
      } else {
        const gKey = req.groupSize;
        const arr = groupsMap.get(gKey) ?? [];
        arr.push({ globalIndex: idx, label: raw });
        groupsMap.set(gKey, arr);
      }
    });
    if (hasGsPrefix && groupsMap.size > 1) {
      return Array.from(groupsMap.entries()).map(([key, items]) => ({
        key,
        label: key,
        items,
      }));
    }
    return [
      {
        key: req.groupSize,
        label: req.groupSize,
        items: req.selectedLayers.map((label, idx) => ({ globalIndex: idx, label })),
      },
    ];
  }

  const rangeMatch = req.groupSize.match(/GS(\d+)\s*-\s*GS(\d+)/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (end > start && end - start <= 10) {
      const gsKeys = Array.from({ length: end - start + 1 }, (_, i) => `GS${start + i}`);
      const baseCount = Math.floor(req.framesCount / gsKeys.length);
      const remainder = req.framesCount % gsKeys.length;
      const baseDesc = req.selectedLayers.join(' · ') || req.artworkCode;
      let cursor = 0;
      return gsKeys.map((gKey, gIdx) => {
        const count = baseCount + (gIdx < remainder ? 1 : 0);
        const items: ItemizedFrame[] = [];
        for (let i = 0; i < count; i++) {
          const num = String(i + 1).padStart(2, '0');
          items.push({
            globalIndex: cursor++,
            label: `Khung #${num} (${baseDesc})`,
          });
        }
        return { key: gKey, label: gKey, items };
      });
    }
  }

  const baseDesc = req.selectedLayers.join(' · ') || req.artworkCode;
  return [
    {
      key: req.groupSize,
      label: req.groupSize,
      items: Array.from({ length: req.framesCount }, (_, i) => ({
        globalIndex: i,
        label: `Khung #${String(i + 1).padStart(2, '0')} (${baseDesc})`,
      })),
    },
  ];
}

function parseFrameSizeFamily(groupSize: string): { baseCode: string; sizeTag: string } | null {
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

/** Size ghi trong mã khung; rỗng khi mã khung không ghi size hoặc ghi nhiều size (vd. "SIZE XS+G3 SIZE M+L SIZE XL"); "_S1" là nhóm, không phải size. */
export function frameCodeSize(frameCode: string): string {
  if ((frameCode.match(/SIZE/gi) ?? []).length > 1) return '';
  const tag = parseFrameSizeFamily(frameCode)?.sizeTag.replace(/^SIZE\s*/i, '') ?? '';
  return /[+/]|^S\d+$/i.test(tag) ? '' : tag;
}

/** Size của phiếu: theo mã khung (SIZE 2XL → 2XL), mã khung không có size thì theo nhóm size của lệnh; rỗng khi cả hai đều không ghi. */
export function requestSizeTag(r: Pick<PrepRequest, 'groupSize' | 'nhomSize' | 'sizes'>): string {
  return parseFrameSizeFamily(r.groupSize)?.sizeTag.replace(/^SIZE\s*/i, '') || formatKehoachSizeSummary(r.nhomSize, r.sizes);
}

export interface ColorFrames {
  /** "S3C", "A, B" khi một khung dùng cho nhiều màu, rỗng khi phiếu không ghi màu. */
  color: string;
  total: number;
  done: number;
  /** twins: màu khác có khung trùng film; shared: Phòng Bảng đã chọn dùng chung. */
  frames: { label: string; done: boolean; twins: string[]; shared: boolean }[];
}

const frameColorName = (label: string) => kehoachFrameColors(label)?.join(', ') ?? '';

/**
 * Khung của các màu có thể dùng chung: cùng hình in, film, lụa, tiêu chuẩn chụp, độ dày. Mỗi nhóm là vị trí khung, mỗi màu một khung.
 * Chỉ là đề xuất, Phòng Bảng quyết định. Truyền `colors` để chỉ ghép trong các màu đó.
 */
export function colorTwins(r: Pick<PrepRequest, 'frameApprovalKeys' | 'selectedLayers'>, colors?: string[]): number[][] {
  const keys = r.frameApprovalKeys ?? [];
  const names = (r.selectedLayers ?? []).map(frameColorName);
  const order = [...new Set(names)].filter((c) => c && (!colors || colors.includes(c)));
  if (keys.length !== names.length || order.length < 2) return [];
  const frames = keys.map((key, i) => {
    const physical = physicalFrameKey(key);
    const image = r.selectedLayers[i].match(/^Màu [^·]+ · (.+?) #\d+/)?.[1] ?? '';
    return { i, color: names[i], spec: physical && `${physical}|${image.normalize('NFC').replace(/\s+/g, '').toUpperCase()}`, key: key.replace(/^P\d+\|/, '') };
  }).filter((f) => f.spec);
  const groups: (typeof frames)[] = [];
  for (const color of order) {
    let left = frames.filter((f) => f.color === color);
    // Ghép khung giống hệt (cả code mực) trước, rồi mới tới khung chỉ trùng film.
    for (const exact of [true, false]) {
      left = left.filter((f) => {
        const twin = groups.find((g) => g[0].spec === f.spec && g.every((x) => x.color !== color) && (!exact || g.some((x) => x.key === f.key)));
        twin?.push(f);
        return !twin;
      });
    }
    groups.push(...left.map((f) => [f]));
  }
  return groups.filter((g) => g.length > 1).map((g) => g.map((f) => f.i));
}

/** Số khung bớt được khi dùng chung; `ticked` để chỉ tính trong các khung đã tích. */
export const twinSavings = (groups: number[][], ticked: (i: number) => boolean = () => true) =>
  groups.reduce((sum, g) => sum + Math.max(0, g.filter(ticked).length - 1), 0);

/** Khung của một phiếu chia theo màu, kèm khung nào đã chụp. */
export function requestColorFrames(r: PrepRequest): ColorFrames[] {
  const done = new Set(r.completedFrameIndices ?? []);
  const isDone = (i: number) => r.status === 'DA_XONG' || done.has(i);
  const labels = r.selectedLayers ?? [];
  // Phiếu chưa có chi tiết từng khung thì không chia màu được.
  if (labels.length !== r.framesCount) {
    return [{ color: '', total: r.framesCount || 0, done: r.status === 'DA_XONG' ? r.framesCount || 0 : done.size, frames: [] }];
  }
  const names = labels.map(frameColorName);
  const twinsOf = new Map<number, { colors: string[]; shared: boolean }>();
  for (const shared of [false, true]) {
    if (shared && !r.sharedColors) break;
    for (const g of colorTwins(r, shared ? r.sharedColors : undefined)) for (const i of g) twinsOf.set(i, { colors: g.filter((x) => x !== i).map((x) => names[x]), shared });
  }
  const byColor = new Map<string, ColorFrames>();
  labels.forEach((label, i) => {
    const color = names[i];
    const c = byColor.get(color) ?? byColor.set(color, { color, total: 0, done: 0, frames: [] }).get(color)!;
    c.total += 1;
    if (isDone(i)) c.done += 1;
    // Màu và hình in đã nằm ở tiêu đề.
    c.frames.push({ label: color ? label.replace(/^Màu [^·]+·\s*(?:[^·]*#\d+\s*·\s*)?/, '') : label, done: isDone(i), twins: twinsOf.get(i)?.colors ?? [], shared: twinsOf.get(i)?.shared ?? false });
  });
  return [...byColor.values()];
}

function isSharedCodeKhung(r: PrepRequest): boolean {
  if (r.type === 'AD_HOC' || r.kehoachNoFrameCode || r.type === 'MAU') return false;
  const gs = r.groupSize.trim();
  if (!gs || gs.toUpperCase() === 'KHÔNG CÓ MÃ KHUNG') return false;
  return r.id.startsWith('KCC-REQ:') || !/^GS\d/i.test(gs);
}

export function getRepresentativeSharedRequest(reqs: PrepRequest[]): PrepRequest {
  return [...reqs].sort(
    (a, b) =>
      b.framesCount - a.framesCount ||
      (b.status === 'DA_XONG' ? 1 : 0) - (a.status === 'DA_XONG' ? 1 : 0) ||
      (b.completedFrameIndices?.length ?? 0) - (a.completedFrameIndices?.length ?? 0)
  )[0];
}

/** "3 chính + 1 dự phòng" của nhóm, đếm cùng cách với totalFrames: bộ khung dùng chung chỉ tính một lần. */
export function groupSplitText(g: StyleRequestGroup): string {
  const reps = g.sizeVariants.length ? g.sizeVariants.map((v) => getRepresentativeSharedRequest(v.requests))
    : g.sharedFrameCode ? [getRepresentativeSharedRequest(g.requests)] : g.requests;
  return frameSplitText(reps.flatMap((r) => r.selectedLayers));
}

function buildSizeVariants(reqs: PrepRequest[]): SizeVariantBucket[] {
  const byFrame = new Map<string, PrepRequest[]>();
  for (const r of reqs) {
    const fc = r.groupSize.trim();
    const arr = byFrame.get(fc) ?? [];
    arr.push(r);
    byFrame.set(fc, arr);
  }
  return Array.from(byFrame.entries())
    .map(([frameCode, list]) => {
      const rep = getRepresentativeSharedRequest(list);
      const allDone = list.every((req) => req.status === 'DA_XONG');
      const maxDone = Math.max(
        ...list.map((req) => (req.status === 'DA_XONG' ? rep.framesCount : (req.completedFrameIndices?.length ?? 0)))
      );
      return {
        // Nhãn theo size của khung (vd. SIZE 2XL → 2XL); nhóm size của lệnh API có thể gộp nhiều size (XL, 2XL) nên chỉ dùng khi mã khung không có size.
        sizeTag: requestSizeTag(rep) || frameCode,
        frameCode,
        requests: list,
        totalFrames: rep.framesCount,
        doneFrames: allDone ? rep.framesCount : Math.min(rep.framesCount, maxDone),
      };
    })
    .sort((a, b) => {
      const order = sortSizesNaturally([a.sizeTag, b.sizeTag]);
      return a.sizeTag === b.sizeTag ? 0 : order[0] === a.sizeTag ? -1 : 1;
    });
}

export function groupRequestsByStyle(items: PrepRequest[], includeShift = false): StyleRequestGroup[] {
  const map = new Map<string, StyleRequestGroup>();
  // Mã khung có phiếu khác thông số (film, lụa, tiêu chuẩn, độ dày): mỗi thông số là một bộ khung riêng.
  const codeOf = (r: PrepRequest) => `${getMachineTechnology(r.machine)}::${r.groupSize.trim().toUpperCase()}`;
  const specs = new Map<string, Set<string>>();
  for (const r of items) {
    const spec = isSharedCodeKhung(r) ? frameStandard(r) : '';
    if (spec) specs.set(codeOf(r), (specs.get(codeOf(r)) ?? new Set<string>()).add(spec));
  }
  for (const r of items) {
    const shift: ShiftType = r.plannedShift === 'CA_2' ? 'CA_2' : 'CA_1';
    const tech = getMachineTechnology(r.machine);
    const useSharedFrame = isSharedCodeKhung(r);
    const split = useSharedFrame && (specs.get(codeOf(r))?.size ?? 0) > 1;
    const family = useSharedFrame && !split ? parseFrameSizeFamily(r.groupSize) : null;
    const frameCodeKey = useSharedFrame ? r.groupSize.trim().toUpperCase() : '';
    const baseKey = family
      ? `${tech}::SIZE_FAMILY::${family.baseCode.toUpperCase()}`
      : useSharedFrame
        ? `${tech}::FRAME::${frameCodeKey}${split ? `::${frameStandard(r)}` : ''}`
        : `${tech}::${r.type === 'MAU' ? `MAU::${sampleDetail(r).toUpperCase()}::` : ''}${r.styleCode}`;
    const key = includeShift ? `${shift}::${baseKey}` : baseKey;
    const doneCount = r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        styleCode: r.styleCode,
        styleCodes: [r.styleCode],
        sharedFrameCode: family ? undefined : useSharedFrame ? r.groupSize.trim() : undefined,
        sizeFamilyBase: family ? family.baseCode : undefined,
        sizeVariants: [],
        machineTech: tech,
        shift: includeShift ? shift : undefined,
        customer: r.customer,
        poNumber: r.poNumber,
        machines: r.machine ? [r.machine] : [],
        requests: [r],
        totalFrames: r.framesCount,
        doneFrames: doneCount,
        urgent: r.urgent,
        type: r.type,
        earliestNeededDate: r.neededDate,
        earliestNeededTime: r.neededTime,
        earliestProdDate: r.productionDate,
        allArtworkLocked: r.artworkLocked,
        anyCancelled: Boolean(r.orderCancelled),
      });
    } else {
      existing.requests.push(r);
      // Nhóm chung mã khung tính lại theo bộ ở cuối hàm.
      existing.totalFrames += r.framesCount;
      existing.doneFrames += doneCount;
      if (!existing.styleCodes.includes(r.styleCode)) {
        existing.styleCodes.push(r.styleCode);
      }
      if (r.urgent) existing.urgent = true;
      if (r.type === 'AD_HOC' || (r.type === 'SAN_XUAT' && existing.type === 'MAU')) {
        existing.type = r.type;
      }
      if (r.neededDate && (!existing.earliestNeededDate || r.neededDate < existing.earliestNeededDate)) {
        existing.earliestNeededDate = r.neededDate;
        existing.earliestNeededTime = r.neededTime;
      }
      if (r.productionDate && (!existing.earliestProdDate || r.productionDate < existing.earliestProdDate)) {
        existing.earliestProdDate = r.productionDate;
      }
      if (!r.artworkLocked) existing.allArtworkLocked = false;
      if (r.orderCancelled) existing.anyCancelled = true;
      if (r.machine && !existing.machines.includes(r.machine)) {
        existing.machines.push(r.machine);
      }
    }
  }

  return Array.from(map.values()).map((g) => {
    if (g.sizeFamilyBase) {
      const variants = buildSizeVariants(g.requests);
      if (variants.length === 1) {
        return {
          ...g,
          sharedFrameCode: variants[0].frameCode,
          sizeFamilyBase: undefined,
          sizeVariants: [],
          totalFrames: variants[0].totalFrames,
          doneFrames: variants[0].doneFrames,
        };
      }
      return {
        ...g,
        sizeVariants: variants,
        totalFrames: variants.reduce((s, v) => s + v.totalFrames, 0),
        doneFrames: variants.reduce((s, v) => s + v.doneFrames, 0),
      };
    }
    if (g.sharedFrameCode) {
      const rep = getRepresentativeSharedRequest(g.requests);
      const allReqsDone = g.requests.every((req) => req.status === 'DA_XONG');
      const maxDone = Math.max(
        ...g.requests.map((req) => (req.status === 'DA_XONG' ? rep.framesCount : (req.completedFrameIndices?.length ?? 0)))
      );
      return {
        ...g,
        totalFrames: rep.framesCount,
        doneFrames: allReqsDone ? rep.framesCount : Math.min(rep.framesCount, maxDone),
      };
    }
    return g;
  });
}

/** Các bộ size chụp chung đã xác nhận (theo mã khung). Bộ có size mở lại hoặc xác nhận lại kiểu khác thì không còn tính. */
export function mergedSizeSets(variants: SizeVariantBucket[]): string[][] {
  const setOf = (code: string) => {
    const reqs = variants.find((v) => v.frameCode === code)?.requests.filter((r) => !r.orderCancelled) ?? [];
    return reqs.length && reqs.every((r) => r.status === 'DA_XONG') ? reqs.find((r) => r.mergedFrameCodes)?.mergedFrameCodes : undefined;
  };
  const sets = new Map<string, string[]>();
  for (const v of variants) {
    const set = setOf(v.frameCode);
    if (set && set.length > 1 && set.every((code) => setOf(code)?.join('|') === set.join('|'))) sets.set(set.join('|'), set);
  }
  return [...sets.values()];
}

/** Số khung thật phải chụp: mỗi bộ gộp chỉ tính size nhiều khung nhất. */
export function realFrameCount(framesByCode: Record<string, number>, sets: string[][]): number {
  const total = Object.values(framesByCode).reduce((s, n) => s + n, 0);
  return sets.reduce((left, set) => {
    const frames = set.map((code) => framesByCode[code] ?? 0);
    return left - frames.reduce((s, n) => s + n, 0) + Math.max(...frames);
  }, total);
}

/** Trạng thái ô tích của một size theo các khung thuộc size đó. */
export function sizeTickState(keys: string[], checked: Record<string, boolean>): 'all' | 'some' | 'none' {
  const ticked = keys.filter((k) => checked[k]).length;
  return ticked === 0 ? 'none' : ticked === keys.length ? 'all' : 'some';
}

export function getItemizedFrames(req: PrepRequest): string[] {
  const groups = getFramesByGroupSize(req);
  if (groups.length === 1) {
    return groups[0].items.map((item) => item.label);
  }
  return groups.flatMap((g) => g.items.map((item) => `${g.label} · ${item.label}`));
}
