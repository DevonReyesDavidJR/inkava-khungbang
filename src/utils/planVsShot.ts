import { addIsoDays, formatVnDateFull, getMachineTechnologies, getMachineTechnology, getWeekMonday } from '../data/seedData';
import type { OffPlanNote, PrepRequest, ScreenRoomPlanRow, SupportRequest } from '../types/khungban';
import { sortSizesNaturally } from '../services/kehoachApi';
import { colorTwins, requestColorFrames, requestSizeTag, twinSavings } from './scheduleGrouping';
import { refKey, sameTech } from './screenRoomStatus';
import { getShotEntries, isShotForNextWeek, normalizeStyleKey, shotsNotInPlan, tokensMatchStyle, type NextWeekPlan } from './screenRoomTick';

export type PlanVsShotResult = 'DUNG' | 'THIEU' | 'DU' | 'KHAC_CN' | 'CHUA_CHUP' | 'CHUA_TOI_NGAY' | 'XONG_TRUOC_KY' | 'NGOAI_KH' | 'CHUP_THEM' | 'HO_TRO' | 'TUAN_SAU' | 'CHUA_RO';

export interface PlanVsShotRow {
  key: string;
  plan: { styleCode: string; technology: string; frames: number; days: string[] } | null;
  shot: { ref: string; technology: string; frames: number; days: string[]; note?: string } | null;
  result: PlanVsShotResult;
  /** Âm: thiếu so với kế hoạch đến hôm nay; dương: dư so với cả kế hoạch; 0 khi một bên trống. */
  diff: number;
  /** Khung kế hoạch sau hôm nay chưa chụp (chỉ khi không thiếu/dư). */
  later: number;
  /** Hàng chụp hỗ trợ, hoặc mã kế hoạch đang được đề nghị chụp hỗ trợ. */
  support?: boolean;
  /** Chỉ khi thiếu khung hoặc là hàng hỗ trợ. */
  detail?: PlanVsShotDetail;
}

export interface PlanVsShotDetail {
  /** Khung cần đến hôm nay theo từng màu và size; rỗng khi kế hoạch chỉ có một màu, một size. */
  sizes: { size: string; color: string; frames: number; shot: number; /** Khung dùng chung với màu khác, chỉ chụp một lần. */ shared: number }[];
  /** Size đã chụp nhưng file không ghi màu, trong khi kế hoạch có nhiều màu: không biết là của màu nào. */
  noColor: { size: string; shot: number; need: number; /** Số khung nếu các màu dùng chung khung trùng film. */ needShared: number; colors: { color: string; frames: number }[] }[];
  /** Có dòng chụp không ghi rõ size: size chưa thấy chụp chỉ là chưa rõ. */
  unclear: boolean;
  /** Từng dòng Phòng Bảng đã chụp, giữ nguyên chữ trong file. */
  lines: { text: string; frames: number; day: string }[];
}

export interface PlanVsShotSummary {
  shotFrames: number;
  planFrames: number;
  extraFrames: number;
  notInPlanFrames: number;
  extraShotFrames: number;
  /** Khung lẻ chụp hỗ trợ: nằm trong phát sinh, không trừ vào kế hoạch. */
  supportFrames: number;
  rows: PlanVsShotRow[];
}

const RESULT_ORDER: Record<PlanVsShotResult, number> = { NGOAI_KH: 0, CHUP_THEM: 0, TUAN_SAU: 1, CHUA_RO: 2, HO_TRO: -1, CHUA_CHUP: 1, CHUA_TOI_NGAY: 4, KHAC_CN: 2, THIEU: 2, DU: 2, DUNG: 3, XONG_TRUOC_KY: 4 };
const UNASSIGNED = 'Chưa gán máy';

const planDay = (r: PrepRequest) => r.plannedDate || r.neededDate || '';
const techOk = (a: string, b: string) => !a || a === UNASSIGNED || b === UNASSIGNED || a === b;
const uniqSorted = (list: string[]) => [...new Set(list.filter(Boolean))].sort();

const foldText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/gi, 'D').toUpperCase();
/** File ghi "HỖ TRỢ", có dòng gõ nhầm "HỔ TRỢ", "HỘ TRỢ", hoặc ghi ngay trong cột nhóm size. */
const isSupportShot = (row: ScreenRoomPlanRow) => /HO TRO/.test(foldText(`${row.note ?? ''} ${row.groupSize}`));

const LETTER_RANGE = /(?<![\w/-])(\d?X*[SML])\s*-\s*(\d?X*[SML])(?![\w/-])/g;
/** Chữ trong file có ghi size này không. "M - 2XL" chỉ chắc hai đầu, vì có mã gộp đúng 2 size vào một bộ khung. */
function namesSize(text: string, size: string): boolean {
  const t = foldText(text);
  const both = `${t} | ${t.replace(LETTER_RANGE, '$1 + $2')}`;
  return foldText(size).split(/[,+]/).map((part) => part.trim()).filter(Boolean).some((part) => {
    const token = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Size chỉ có số (vd. 46) dễ lẫn với số bảng, số phim: phải đứng ngay sau chữ SIZE.
    return new RegExp(`${/^\d+$/.test(part) ? 'SIZE[^A-Z\\d]*' : '(?<![\\w/-])'}${token}(?![\\w/-])`).test(both);
  });
}

/** "S-2XL" mà kế hoạch có M, L ở giữa: không biết là cả dải hay chỉ hai đầu. */
const skipsMiddleSize = (text: string, tags: string[]) => [...foldText(text).matchAll(LETTER_RANGE)].some(([, a, b]) => {
  const order = sortSizesNaturally([...new Set([...tags, a, b])]);
  return Math.abs(order.indexOf(a) - order.indexOf(b)) > 1;
});

export interface ScreenShotsBySize {
  total: number;
  /** noColor: có dòng không ghi màu, nên không biết là khung của màu nào. */
  sizes: Map<string, { frames: number; days: string[]; noColor: boolean }>;
}

/** Khung Phòng Bảng đã tô xanh của một mã (đã lọc theo mã) chia theo size. Bỏ dòng hỗ trợ và dòng trước `since` (đợt chụp cũ). */
export function screenShotsBySize(rows: ScreenRoomPlanRow[], technology: string, sizes: string[], since: string): ScreenShotsBySize {
  const shots = rows.filter((row) => row.shotCompleted && /^\d{4}-/.test(row.date) && row.date >= since && sameTech(row.technology, technology) && !isSupportShot(row));
  const framesOf = (list: ScreenRoomPlanRow[]) => list.reduce((sum, row) => sum + (Number.parseInt(row.frames, 10) || 0), 0);
  const found = sizes.flatMap((size) => {
    const mine = shots.filter((row) => namesSize(`${row.groupSize} ${row.note ?? ''}`, size));
    return mine.length ? [[size, { frames: framesOf(mine), days: [...new Set(mine.map((row) => row.date))].sort(), noColor: mine.some((row) => !row.color.trim()) }] as const] : [];
  });
  return { total: framesOf(shots), sizes: new Map(found) };
}

function shotDetail(due: PrepRequest[], shots: ScreenRoomPlanRow[]): PlanVsShotDetail {
  const bySize = new Map<string, PrepRequest[]>();
  for (const r of due) {
    const size = requestSizeTag(r) || 'không ghi size';
    bySize.set(size, [...(bySize.get(size) ?? []), r]);
  }
  const tags = [...bySize.keys()];
  const textOf = (row: ScreenRoomPlanRow) => `${row.groupSize} ${row.note ?? ''}`;
  const framesOf = (row: ScreenRoomPlanRow) => Number.parseInt(row.frames, 10) || 0;
  const sizes: PlanVsShotDetail['sizes'] = [];
  const noColor: PlanVsShotDetail['noColor'] = [];
  for (const size of sortSizesNaturally(tags)) {
    const byColor = new Map<string, { frames: number; ticked: number }>();
    for (const c of bySize.get(size)!.flatMap(requestColorFrames)) {
      const cur = byColor.get(c.color) ?? { frames: 0, ticked: 0 };
      byColor.set(c.color, { frames: cur.frames + c.total, ticked: cur.ticked + c.done });
    }
    // "S + L" 6 khung là một bộ khung dùng cho cả hai size: tính đủ cho từng size.
    const rows = shots.filter((row) => namesSize(textOf(row), size));
    const need = [...byColor.values()].reduce((sum, c) => sum + c.frames, 0);
    const rowsOf = (color: string) => rows.filter((row) => color && row.color && foldText(row.color).split(/[,+/]/).some((v) => v.trim() === foldText(color)));
    const unnamed = rows.filter((row) => ![...byColor.keys()].some((color) => rowsOf(color).includes(row))).reduce((sum, row) => sum + framesOf(row), 0);
    const cells = [...byColor].sort(([a], [b]) => a.localeCompare(b)).map(([color, c]) => {
      const named = rowsOf(color).reduce((sum, row) => sum + framesOf(row), 0) + (byColor.size === 1 ? unnamed : 0);
      return { size, color, frames: c.frames, shot: unnamed >= need ? c.frames : Math.min(c.frames, Math.max(c.ticked, named)) };
    });
    // Khung chung "S3C, UGW" tính vào từng màu, để mỗi màu thấy đủ bộ khung của mình.
    const perColor = [...new Set(cells.flatMap((c) => c.color.split(', ')))].sort().map((color) => {
      const mine = cells.filter((c) => c.color.split(', ').includes(color));
      const total = (pick: (c: (typeof mine)[number]) => number) => mine.reduce((sum, c) => sum + pick(c), 0);
      return { size, color, frames: total((c) => c.frames), shot: total((c) => c.shot), shared: total((c) => (c.color === color ? 0 : c.frames)) };
    });
    const open = perColor.filter((c) => c.shot < c.frames);
    if (byColor.size > 1 && unnamed > 0 && open.length > 0) {
      noColor.push({ size, shot: unnamed, need, needShared: need - bySize.get(size)!.reduce((sum, r) => sum + twinSavings(colorTwins(r)), 0), colors: open.map((c) => ({ color: c.color, frames: c.frames })) });
      sizes.push(...perColor.filter((c) => c.shot >= c.frames));
    } else sizes.push(...perColor);
  }
  if (sizes.length + noColor.length < 2 && noColor.length === 0) sizes.length = 0;
  return {
    sizes,
    noColor,
    unclear: shots.some((row) => skipsMiddleSize(textOf(row), tags) || !tags.some((size) => namesSize(textOf(row), size))),
    lines: [...shots].sort((a, b) => a.date.localeCompare(b.date)).map((row) => ({
      text: [row.color, row.groupSize, row.note].map((v) => v?.trim()).filter((v) => v && foldText(v) !== 'HO TRO').join(', ') || 'file không ghi chi tiết',
      frames: Number.parseInt(row.frames, 10) || 0,
      day: row.date,
    })),
  };
}

function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to && days.length <= 400; d = addIsoDays(d, 1)) days.push(d);
  return days;
}

/**
 * Ghép phiếu kế hoạch với dòng tô xanh Phòng Bảng trong [from, to]. Phát sinh lấy theo đúng `shotsNotInPlan` (như mục
 * "Đã chụp ngoài kế hoạch"), trừ dòng khớp phiếu tuần liền trước chưa xong trước lần chụp đó (kế hoạch dồn sang tuần này).
 */
export function buildPlanVsShot(
  rows: ScreenRoomPlanRow[],
  requests: PrepRequest[],
  from: string,
  to: string,
  schedule: { ref: string; day: string }[] = [],
  /** Kế hoạch sau ngày này chưa tới hạn: không tính thiếu. */
  today = '9999-12-31',
  support: { requests?: SupportRequest[]; notes?: OffPlanNote[]; nextWeek?: NextWeekPlan } = {}
): PlanVsShotSummary {
  // Hình in mẫu nằm ngoài kế hoạch sản xuất: bỏ cả phiếu mẫu lẫn dòng xanh của mẫu. Dòng mẫu nhận như sameScreenRoomSample
  // (trùng khách + ngày cần + công nghệ) hoặc trùng mã mẫu.
  const samples = requests.filter((r) => r.type === 'MAU');
  if (samples.length) {
    const sampleKey = (customer: string, neededDate: string, tech: string) => `${neededDate}|${refKey(customer)}|${refKey(tech)}`;
    const keys = new Set(samples.flatMap((r) => getMachineTechnologies(r.machine).map((t) => sampleKey(r.customer, r.neededDate, t))));
    // Tra mã theo đúng quy tắc tokensMatchStyle, bằng tập mã thay vì so từng phiếu.
    const matcher = (list: PrepRequest[]) => {
      const exact = new Set<string>();
      const suffix = new Set<string>();
      for (const r of list) {
        const style = normalizeStyleKey(r.styleCode);
        exact.add(style).add(style.split('-')[0]);
        for (let i = 0; i + 4 <= style.length; i++) suffix.add(style.slice(i));
      }
      return (tokens: string[]) => tokens.some((tok) => exact.has(tok) || (tok.length >= 4 && suffix.has(tok)));
    };
    const isProduction = matcher(requests.filter((r) => r.type !== 'MAU' && !r.orderCancelled));
    const isSampleCode = matcher(samples);
    const isSample = (row: ScreenRoomPlanRow) => {
      const tokens = row.ref.split(/[+,/]|\s+_\s+/).map((part) => normalizeStyleKey(part)).filter((part) => part.length >= 3);
      // Trùng mã một phiếu sản xuất: luôn là sản xuất, dù cùng khách / ngày cần / công nghệ với một mẫu.
      if (isProduction(tokens)) return false;
      if (row.customer && row.neededDate && getMachineTechnologies(row.technology).some((t) => keys.has(sampleKey(row.customer, row.neededDate, t)))) return true;
      return isSampleCode(tokens);
    };
    rows = rows.filter((row) => !isSample(row));
    requests = requests.filter((r) => r.type !== 'MAU');
  }
  const days = daysBetween(from, to);
  const extraKind = new Map<string, 'NOT_IN_PLAN' | 'EXTRA'>();
  for (const day of days) for (const item of shotsNotInPlan(rows, requests, day, schedule)) extraKind.set(item.id, item.kind);

  const askedSupport = (support.requests ?? []).filter((sr) => sr.status !== 'KHONG_KIP' && sr.status !== 'RUT');
  const supportTickets = new Set(askedSupport.flatMap((sr) => (sr.links ?? []).map((l) => l.requestId)));
  const supportNotes = new Set((support.notes ?? []).filter((n) => n.reason === 'Hỗ trợ').map((n) => n.id));
  const askedInPeriod = askedSupport.filter((sr) => sr.neededDate >= from && sr.neededDate <= to);
  const adHoc = requests.filter((r) => !r.orderCancelled && r.type === 'AD_HOC' && planDay(r) >= from && planDay(r) <= to);

  // Phiếu báo in khẩn không phải kế hoạch.
  const candidates = requests.filter((r) => !r.orderCancelled && r.type !== 'AD_HOC');
  const reqTech = (r: PrepRequest) => getMachineTechnology(r.machine);
  const reqKey = (r: PrepRequest) => `${normalizeStyleKey(r.styleCode)}|${reqTech(r)}`;
  // Mã gộp trong file ("13865 + 13867"): reqKey từng mã → khóa hàng gộp.
  const mergedInto = new Map<string, string>();
  const groups = new Map<string, { reqs: PrepRequest[]; shots: ScreenRoomPlanRow[]; kind?: 'NOT_IN_PLAN' | 'EXTRA'; otherTech?: boolean; support?: boolean; nextWeek?: boolean }>();
  const group = (key: string) => groups.get(key) ?? groups.set(key, { reqs: [], shots: [] }).get(key)!;
  const addReq = (r: PrepRequest) => {
    const g = group(reqKey(r));
    if (!g.reqs.includes(r)) g.reqs.push(r);
  };
  for (const r of candidates) if (planDay(r) >= from && planDay(r) <= to) addReq(r);

  // Chỉ mục mã → phiếu theo đúng quy tắc tokensMatchStyle (trùng mã, trùng phần trước "-", hoặc mã rút gọn ≥ 4 ký tự ở cuối),
  // để không phải so từng dòng xanh với mọi phiếu (khoảng 6 tháng có thể tới 10000 dòng × vài nghìn phiếu).
  const index = new Map<string, PrepRequest[]>();
  const order = new Map<PrepRequest, number>();
  const put = (k: string, r: PrepRequest) => {
    const list = index.get(k);
    if (!list) index.set(k, [r]);
    else if (list[list.length - 1] !== r) list.push(r);
  };
  candidates.forEach((r, i) => {
    order.set(r, i);
    const style = normalizeStyleKey(r.styleCode);
    put(`=${style}`, r);
    put(`=${style.split('-')[0]}`, r);
    for (let i2 = 0; i2 + 4 <= style.length; i2++) put(`~${style.slice(i2)}`, r);
  });
  const findByTokens = (tokens: string[]) => {
    const found = new Set<PrepRequest>();
    for (const tok of tokens) {
      for (const r of index.get(`=${tok}`) ?? []) found.add(r);
      if (tok.length >= 4) for (const r of index.get(`~${tok}`) ?? []) found.add(r);
    }
    return [...found].sort((a, b) => order.get(a)! - order.get(b)!);
  };

  for (const entry of getShotEntries(rows, from, true).filter((e) => e.date <= to)) {
    const { row } = entry;
    const addSupport = () => {
      const g = group(`${refKey(row.ref)}|${entry.tech}|support`);
      g.shots.push(row);
      g.support = true;
    };
    // Hỗ trợ chỉ chụp khung lẻ, không chụp nguyên bộ: để hàng riêng, không trừ vào kế hoạch của mã.
    if (isSupportShot(row) || supportNotes.has(`${row.date}|${refKey(row.ref)}|${refKey(row.technology)}`)) {
      addSupport();
      continue;
    }
    const byStyle = findByTokens(entry.tokens);
    const kind = extraKind.get(`${row.date}|${refKey(row.ref)}|${refKey(row.technology)}`);
    const weekStart = getWeekMonday(entry.date);
    // Không phát sinh: chọn trong đúng các phiếu shotsNotInPlan đã xét (kế hoạch từ tuần của ngày chụp trở đi).
    // Phát sinh theo shotsNotInPlan: chỉ nhận phiếu tuần liền trước, cùng công nghệ, chưa xong trước lần chụp này
    // (phiếu cũ đã xong không được "hút" lần chụp lại / hỗ trợ).
    const pool = kind
      ? byStyle.filter((r) => {
        const d = planDay(r);
        return d >= addIsoDays(weekStart, -7) && d < weekStart && techOk(entry.tech, reqTech(r))
          && (r.status !== 'DA_XONG' || (r.completedAt ?? '').startsWith(formatVnDateFull(entry.date)));
      })
      : byStyle.filter((r) => (r.plannedDate ?? '') >= weekStart || (r.neededDate ?? '') >= weekStart);
    const rank = (r: PrepRequest) => [
      techOk(entry.tech, reqTech(r)) ? 0 : 1,
      planDay(r) >= from && planDay(r) <= to ? 0 : 1,
      Math.abs(Date.parse(planDay(r) || entry.date) - Date.parse(entry.date)),
    ];
    const best = (list: PrepRequest[]) =>
      list.map((r) => ({ r, k: rank(r) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])[0]?.r;
    // Mỗi mã trong dòng gộp ghép phiếu riêng; nhiều mã có phiếu thì thành một hàng gộp.
    const matches = entry.tokens.length > 1
      ? [...new Map(entry.tokens.map((tok) => best(pool.filter((r) => tokensMatchStyle([tok], r.styleCode)))).filter((r): r is PrepRequest => !!r).map((r) => [reqKey(r), r])).values()]
      : [best(pool)].filter((r): r is PrepRequest => !!r);
    if (matches.length) {
      for (const r of matches) addReq(r);
      let key = reqKey(matches[0]);
      if (matches.length > 1) {
        key = matches.map(reqKey).sort().join(' + ');
        for (const r of matches) mergedInto.set(reqKey(r), key);
      }
      const g = group(key);
      g.shots.push(row);
      // Mã khớp nhưng chỉ có kế hoạch ở công nghệ khác: vẫn cùng hàng, gắn nhãn riêng.
      if (matches.some((r) => !techOk(entry.tech, reqTech(r)))) g.otherTech = true;
      continue;
    }
    if (adHoc.some((r) => tokensMatchStyle(entry.tokens, r.styleCode) && techOk(entry.tech, reqTech(r)))
      || askedInPeriod.some((sr) => tokensMatchStyle(entry.tokens, sr.styleCode) && sr.items.some((i) => techOk(entry.tech, i.technology)))) {
      addSupport();
      continue;
    }
    const ahead = kind !== 'EXTRA' && isShotForNextWeek(row, support.nextWeek, today);
    const g = group(`${refKey(row.ref)}|${entry.tech}|${ahead ? 'next' : 'extra'}`);
    g.shots.push(row);
    if (ahead) {
      g.nextWeek = true;
      continue;
    }
    g.kind = g.kind === 'EXTRA' || kind === 'EXTRA' ? 'EXTRA' : 'NOT_IN_PLAN';
  }

  // Gộp hàng từng mã vào hàng mã gộp (phiếu và các lần chụp riêng của mã đó đi theo).
  for (const [single, key] of mergedInto) {
    const from1 = groups.get(single);
    if (!from1 || single === key) continue;
    const into = group(key);
    for (const r of from1.reqs) if (!into.reqs.includes(r)) into.reqs.push(r);
    into.shots.push(...from1.shots);
    into.otherTech ||= from1.otherTech;
    groups.delete(single);
  }

  const isAsked = (reqs: PrepRequest[]) => reqs.some((r) => supportTickets.has(r.id) || supportNotes.has(r.id)
    || askedInPeriod.some((sr) => normalizeStyleKey(r.styleCode) === normalizeStyleKey(sr.styleCode) && sr.items.some((i) => i.technology === reqTech(r))));

  const out: PlanVsShotRow[] = [];
  for (const [key, g] of groups) {
    const shotFrames = g.shots.reduce((sum, row) => sum + (Number.parseInt(row.frames, 10) || 0), 0);
    const notes = uniqSorted(g.shots.map((row) => row.note?.trim() ?? ''));
    const shot = g.shots.length
      ? { ref: g.shots[0].ref.trim(), technology: getMachineTechnology(g.shots[0].technology) || g.shots[0].technology, frames: shotFrames, days: uniqSorted(g.shots.map((row) => row.date)), note: notes.join(' · ') || undefined }
      : null;
    const plan = g.reqs.length
      ? { styleCode: uniqSorted(g.reqs.map((r) => r.styleCode.trim())).join(' + '), technology: reqTech(g.reqs[0]), frames: g.reqs.reduce((sum, r) => sum + (r.framesCount || 0), 0), days: uniqSorted(g.reqs.map(planDay)) }
      : null;
    let result: PlanVsShotResult;
    let diff = 0;
    let later = 0;
    if (g.support) result = 'HO_TRO';
    else if (g.nextWeek) result = 'TUAN_SAU';
    else if (!plan) result = g.kind === 'EXTRA' ? 'CHUP_THEM' : 'NGOAI_KH';
    else if (!shot)
      result = g.reqs.every((r) => r.status === 'DA_XONG') ? 'XONG_TRUOC_KY' : g.reqs.every((r) => planDay(r) > today) ? 'CHUA_TOI_NGAY' : 'CHUA_CHUP';
    else {
      // Thiếu so với kế hoạch đến hôm nay; dư so với cả kế hoạch (chụp sớm phần ngày sau vẫn là đúng).
      const due = g.reqs.reduce((sum, r) => sum + (planDay(r) <= today ? r.framesCount || 0 : 0), 0);
      diff = shot.frames < due ? shot.frames - due : Math.max(0, shot.frames - plan.frames);
      later = diff === 0 ? Math.max(0, plan.frames - shot.frames) : 0;
      result = g.otherTech ? 'KHAC_CN' : diff === 0 ? 'DUNG' : diff < 0 ? 'THIEU' : 'DU';
    }
    const detail = result === 'THIEU' || result === 'HO_TRO' ? shotDetail(g.reqs.filter((r) => planDay(r) <= today), g.shots) : undefined;
    // File không ghi size hoặc màu: chưa chắc là thiếu, nên để nhóm riêng.
    if (result === 'THIEU' && missingSizeLines(detail!).some((l) => l.tone === 'unclear')) result = 'CHUA_RO';
    out.push({
      key, plan, shot, result, diff, later,
      support: g.support || isAsked(g.reqs) || undefined,
      detail,
    });
  }
  const weight = (r: PlanVsShotRow) => Math.max(r.shot?.frames ?? 0, r.plan?.frames ?? 0);
  out.sort((a, b) => RESULT_ORDER[a.result] - RESULT_ORDER[b.result] || weight(b) - weight(a) || a.key.localeCompare(b.key));

  const framesOf = (results: PlanVsShotResult[]) => out.filter((r) => results.includes(r.result)).reduce((sum, r) => sum + (r.shot?.frames ?? 0), 0);
  const notInPlanFrames = framesOf(['NGOAI_KH']);
  const extraShotFrames = framesOf(['CHUP_THEM']);
  const supportFrames = framesOf(['HO_TRO']);
  return {
    shotFrames: out.reduce((sum, r) => sum + (r.shot?.frames ?? 0), 0),
    planFrames: out.reduce((sum, r) => sum + (r.plan?.frames ?? 0), 0),
    extraFrames: notInPlanFrames + extraShotFrames + supportFrames,
    notInPlanFrames,
    extraShotFrames,
    supportFrames,
    rows: out,
  };
}

/** % theo kế hoạch / phát sinh trên tổng khung đã chụp; phần phát sinh lấy 100 trừ phần kia để luôn cộng đủ 100. */
export function planVsShotPercents(s: PlanVsShotSummary): { inPlan: string; extra: string } {
  if (s.shotFrames <= 0) return { inPlan: '—', extra: '—' };
  const inPlan = Math.round(((s.shotFrames - s.extraFrames) / s.shotFrames) * 100);
  return { inPlan: `${inPlan}%`, extra: `${100 - inPlan}%` };
}

export function planVsShotLabel(row: PlanVsShotRow): string {
  switch (row.result) {
    case 'DUNG': return row.later ? `Đúng · còn ${row.later} khung ngày sau` : 'Đúng';
    case 'THIEU': return `Đúng · thiếu ${-row.diff}`;
    case 'DU': return `Đúng · dư ${row.diff}`;
    case 'KHAC_CN': return 'Đúng mã · khác công nghệ';
    case 'CHUA_CHUP': return 'Chưa chụp';
    case 'CHUA_TOI_NGAY': return 'Chưa tới ngày';
    case 'XONG_TRUOC_KY': return 'Đã xong trước kỳ';
    case 'NGOAI_KH': return 'Ngoài kế hoạch';
    case 'CHUP_THEM': return 'Chụp thêm';
    case 'HO_TRO': return 'Hỗ trợ';
    case 'TUAN_SAU': return 'Tuần sau';
    case 'CHUA_RO': return 'Chưa rõ size, màu';
  }
}

/** "Đã chụp: S3C: S, L" / "Còn thiếu: UGW: M (2/6 khung)" / "Chưa chụp: ..." cho mã thiếu khung, gom theo màu. */
export function missingSizeLines(m: PlanVsShotDetail): { label: string; text: string; tone: 'done' | 'missing' | 'unclear' }[] {
  if (m.unclear && m.sizes.length > 0 && !m.noColor.length && m.sizes.every((s) => s.shot === 0)) return [{ label: 'Chưa rõ size đã chụp', text: 'file Phòng Bảng không ghi size', tone: 'unclear' }];
  type Size = PlanVsShotDetail['sizes'][number];
  const name = (color: string) => color || 'không ghi màu';
  const shared = (s: Size) => (!s.shared ? '' : s.shared === s.frames ? ' chung' : `, ${s.shared} khung chung`);
  // Cả mã chỉ có một màu thì không cần nhắc màu.
  const oneColor = new Set([...m.sizes.map((s) => s.color), ...m.noColor.flatMap((n) => n.colors.map((c) => c.color))]).size === 1;
  const pick = (test: (s: Size) => boolean, show: (s: Size) => string) => {
    const byColor = new Map<string, string[]>();
    for (const s of m.sizes.filter(test)) byColor.set(s.color, [...(byColor.get(s.color) ?? []), show(s)]);
    return [...byColor].map(([color, list]) => `${oneColor ? '' : `${name(color)}: `}${list.join(', ')}`).join('; ');
  };
  return [
    { label: 'Đã chụp', text: pick((s) => s.shot >= s.frames, (s) => s.size), tone: 'done' as const },
    { label: 'Còn thiếu', text: pick((s) => s.shot > 0 && s.shot < s.frames, (s) => `${s.size} (${s.shot}/${s.frames} khung${shared(s)})`), tone: 'missing' as const },
    { label: 'Chưa rõ màu', text: m.noColor.map((n) => `${n.size} đã chụp ${n.shot} khung, cần ${n.need} (${n.colors.map((c) => `${name(c.color)} ${c.frames}`).join(', ')}${n.needShared < n.need ? `; dùng chung khung trùng film thì ${n.needShared}` : ''})`).join('; '), tone: 'unclear' as const },
    { label: m.unclear ? 'Chưa rõ' : 'Chưa chụp', text: pick((s) => s.shot === 0 && s.frames > 0, (s) => `${s.size} (${s.frames} khung${shared(s)})`), tone: m.unclear ? 'unclear' as const : 'missing' as const },
  ].filter((l) => l.text);
}
