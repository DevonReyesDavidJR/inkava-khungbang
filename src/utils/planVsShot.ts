import { addIsoDays, getMachineTechnology } from '../data/seedData';
import type { PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { refKey } from './screenRoomStatus';
import { getShotEntries, normalizeStyleKey, shotsNotInPlan, tokensMatchStyle } from './screenRoomTick';

export type PlanVsShotResult = 'DUNG' | 'THIEU' | 'DU' | 'KHAC_CN' | 'CHUA_CHUP' | 'XONG_TRUOC_KY' | 'NGOAI_KH' | 'CHUP_THEM';

export interface PlanVsShotRow {
  key: string;
  plan: { styleCode: string; technology: string; frames: number; days: string[] } | null;
  shot: { ref: string; technology: string; frames: number; days: string[]; note?: string } | null;
  result: PlanVsShotResult;
  /** Khung chụp trừ khung kế hoạch; 0 khi một bên trống. */
  diff: number;
}

export interface PlanVsShotSummary {
  shotFrames: number;
  planFrames: number;
  extraFrames: number;
  notInPlanFrames: number;
  extraShotFrames: number;
  rows: PlanVsShotRow[];
}

const RESULT_ORDER: Record<PlanVsShotResult, number> = { NGOAI_KH: 0, CHUP_THEM: 0, CHUA_CHUP: 1, KHAC_CN: 2, THIEU: 2, DU: 2, DUNG: 3, XONG_TRUOC_KY: 4 };
const UNASSIGNED = 'Chưa gán máy';

const planDay = (r: PrepRequest) => r.plannedDate || r.neededDate || '';
const techOk = (a: string, b: string) => !a || a === UNASSIGNED || b === UNASSIGNED || a === b;
const uniqSorted = (list: string[]) => [...new Set(list.filter(Boolean))].sort();

function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to && days.length <= 400; d = addIsoDays(d, 1)) days.push(d);
  return days;
}

/**
 * Ghép phiếu kế hoạch với dòng tô xanh Phòng Bảng trong [from, to]. Phát sinh lấy theo đúng `shotsNotInPlan` (như mục
 * "Đã chụp ngoài kế hoạch"), trừ dòng khớp phiếu của tuần trước theo quy tắc tự tích (ngày chụp ≥ ngày cần − 30).
 */
export function buildPlanVsShot(
  rows: ScreenRoomPlanRow[],
  requests: PrepRequest[],
  from: string,
  to: string,
  schedule: { ref: string; day: string }[] = []
): PlanVsShotSummary {
  const days = daysBetween(from, to);
  const extraKind = new Map<string, 'NOT_IN_PLAN' | 'EXTRA'>();
  for (const day of days) for (const item of shotsNotInPlan(rows, requests, day, schedule)) extraKind.set(item.id, item.kind);

  const candidates = requests.filter((r) => !r.orderCancelled);
  const reqTech = (r: PrepRequest) => getMachineTechnology(r.machine);
  const reqKey = (r: PrepRequest) => `${normalizeStyleKey(r.styleCode)}|${reqTech(r)}`;
  const groups = new Map<string, { reqs: PrepRequest[]; shots: ScreenRoomPlanRow[]; kind?: 'NOT_IN_PLAN' | 'EXTRA'; otherTech?: boolean }>();
  const group = (key: string) => groups.get(key) ?? groups.set(key, { reqs: [], shots: [] }).get(key)!;
  const addReq = (r: PrepRequest) => {
    const g = group(reqKey(r));
    if (!g.reqs.includes(r)) g.reqs.push(r);
  };
  for (const r of candidates) if (planDay(r) >= from && planDay(r) <= to) addReq(r);

  for (const entry of getShotEntries(rows, from).filter((e) => e.date <= to)) {
    const { row } = entry;
    const recent = (r: PrepRequest) => !planDay(r) || entry.date >= addIsoDays(planDay(r), -30);
    const byStyle = candidates.filter((r) => tokensMatchStyle(entry.tokens, r.styleCode));
    const kind = extraKind.get(`${row.date}|${refKey(row.ref)}|${refKey(row.technology)}`);
    const match = byStyle.find((r) => recent(r) && techOk(entry.tech, reqTech(r)))
      ?? (kind ? undefined : byStyle.find((r) => techOk(entry.tech, reqTech(r))) ?? byStyle[0]);
    if (match) {
      addReq(match);
      const g = group(reqKey(match));
      g.shots.push(row);
      // Mã khớp nhưng chỉ có kế hoạch ở công nghệ khác: vẫn cùng hàng, gắn nhãn riêng.
      if (!techOk(entry.tech, reqTech(match))) g.otherTech = true;
      continue;
    }
    const g = group(`${refKey(row.ref)}|${entry.tech}|extra`);
    g.shots.push(row);
    g.kind = g.kind === 'EXTRA' || kind === 'EXTRA' ? 'EXTRA' : 'NOT_IN_PLAN';
  }

  const out: PlanVsShotRow[] = [];
  for (const [key, g] of groups) {
    const shotFrames = g.shots.reduce((sum, row) => sum + (Number.parseInt(row.frames, 10) || 0), 0);
    const notes = uniqSorted(g.shots.map((row) => row.note?.trim() ?? ''));
    const shot = g.shots.length
      ? { ref: g.shots[0].ref.trim(), technology: getMachineTechnology(g.shots[0].technology) || g.shots[0].technology, frames: shotFrames, days: uniqSorted(g.shots.map((row) => row.date)), note: notes.join(' · ') || undefined }
      : null;
    const plan = g.reqs.length
      ? { styleCode: g.reqs[0].styleCode.trim(), technology: reqTech(g.reqs[0]), frames: g.reqs.reduce((sum, r) => sum + (r.framesCount || 0), 0), days: uniqSorted(g.reqs.map(planDay)) }
      : null;
    let result: PlanVsShotResult;
    let diff = 0;
    if (!plan) result = g.kind === 'EXTRA' ? 'CHUP_THEM' : 'NGOAI_KH';
    else if (!shot) result = g.reqs.every((r) => r.status === 'DA_XONG') ? 'XONG_TRUOC_KY' : 'CHUA_CHUP';
    else {
      diff = shot.frames - plan.frames;
      result = g.otherTech ? 'KHAC_CN' : diff === 0 ? 'DUNG' : diff < 0 ? 'THIEU' : 'DU';
    }
    out.push({ key, plan, shot, result, diff });
  }
  const weight = (r: PlanVsShotRow) => Math.max(r.shot?.frames ?? 0, r.plan?.frames ?? 0);
  out.sort((a, b) => RESULT_ORDER[a.result] - RESULT_ORDER[b.result] || weight(b) - weight(a) || a.key.localeCompare(b.key));

  const framesOf = (results: PlanVsShotResult[]) => out.filter((r) => results.includes(r.result)).reduce((sum, r) => sum + (r.shot?.frames ?? 0), 0);
  const notInPlanFrames = framesOf(['NGOAI_KH']);
  const extraShotFrames = framesOf(['CHUP_THEM']);
  return {
    shotFrames: out.reduce((sum, r) => sum + (r.shot?.frames ?? 0), 0),
    planFrames: out.reduce((sum, r) => sum + (r.plan?.frames ?? 0), 0),
    extraFrames: notInPlanFrames + extraShotFrames,
    notInPlanFrames,
    extraShotFrames,
    rows: out,
  };
}

export function planVsShotLabel(row: PlanVsShotRow): string {
  switch (row.result) {
    case 'DUNG': return 'Đúng';
    case 'THIEU': return `Đúng · thiếu ${-row.diff}`;
    case 'DU': return `Đúng · dư ${row.diff}`;
    case 'KHAC_CN': return 'Đúng mã · khác công nghệ';
    case 'CHUA_CHUP': return 'Chưa chụp';
    case 'XONG_TRUOC_KY': return 'Đã xong trước kỳ';
    case 'NGOAI_KH': return 'Phát sinh · ngoài KH';
    case 'CHUP_THEM': return 'Phát sinh · chụp thêm';
  }
}
