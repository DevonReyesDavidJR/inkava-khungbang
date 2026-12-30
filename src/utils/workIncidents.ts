import { addIsoDays } from '../data/seedData';
import type { DisposalRequest, PrepRequest } from '../types/khungban';
import { isOpenUrgentRequest } from './demandScope';

export type WorkIncidentId = 'urgent' | 'sample' | 'dispose';
export type IncidentTag = 'TON' | 'KHAN' | 'DOT_XUAT' | 'SX' | 'MAU';

export interface IncidentItem {
  id: string;
  code: string;
  meta: string;     // khách · mùa · máy · lý do
  frames: number;
  due: string;      // ngày cần (ISO), rỗng với phiếu hủy khung
  late: boolean;    // tồn từ ngày trước
  waiting: boolean; // còn chờ xếp lịch
  backlog: boolean; // API Kế hoạch đánh dấu trễ: chỉ hiện ở chế độ xem mã tồn
  tags: IncidentTag[];
}

export interface WorkIncident {
  id: WorkIncidentId;
  title: string;
  tab: 'schedule' | 'disposal';
  items: IncidentItem[];
  frames: number;
  summary: string[]; // nhãn tóm tắt dưới số lớn, chỉ những nhãn khác 0
}

const joinMeta = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

const TAG_ORDER: IncidentTag[] = ['TON', 'KHAN', 'DOT_XUAT', 'SX', 'MAU'];
const unique = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))];

/** Một dòng cho mỗi mã hàng: cộng khung, ghi đủ máy và lý do, ngày cần sớm nhất. */
function styleItems(rs: PrepRequest[], today: string): IncidentItem[] {
  const groups = new Map<string, PrepRequest[]>();
  for (const r of rs) groups.set(r.styleCode, [...(groups.get(r.styleCode) ?? []), r]);
  return [...groups.values()].map((g) => {
    const first = g[0];
    const late = g.some((r) => Boolean(r.kehoachLate) || r.neededDate < today);
    const has = (t: IncidentTag) =>
      t === 'TON' ? late
      : t === 'KHAN' ? g.some((r) => r.urgent)
      : t === 'DOT_XUAT' ? g.some((r) => r.type === 'AD_HOC')
      : t === 'SX' ? g.some((r) => r.type === 'SAN_XUAT')
      : g.some((r) => r.type === 'MAU');
    const season = g.find((r) => r.kehoachSeason)?.kehoachSeason;
    const machines = unique(g.map((r) => r.machine)).join(', ');
    return {
      id: first.id,
      code: first.styleCode,
      // Khách từ API đã kèm mùa ("Decathlon · SS27") thì không ghi mùa lần nữa.
      meta: joinMeta([first.customer, season && !first.customer.includes(season) ? season : undefined, machines, ...unique(g.map((r) => r.adHocReason))]),
      frames: g.reduce((sum, r) => sum + r.framesCount, 0),
      due: g.map((r) => r.neededDate).sort()[0],
      late,
      waiting: g.every((r) => r.status === 'CHO_XEP'),
      backlog: g.some((r) => Boolean(r.kehoachLate)),
      tags: TAG_ORDER.filter(has),
    };
  });
}

// Cùng thứ tự với shootTier: đột xuất / hỗ trợ, kế hoạch, mẫu.
const tierOf = (i: IncidentItem) => (i.tags.includes('DOT_XUAT') ? 0 : i.tags.includes('SX') ? 1 : 2);
const byDue = (a: IncidentItem, b: IncidentItem) => tierOf(a) - tierOf(b) || Number(b.late) - Number(a.late) || a.due.localeCompare(b.due) || a.code.localeCompare(b.code);
const sumFrames = (items: IncidentItem[]) => items.reduce((s, i) => s + i.frames, 0);
const counted = (pairs: [number, string][]) => pairs.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`);

/** Việc phát sinh trong tuần: báo gấp / sự cố, mẫu chờ chụp, đề nghị hủy khung đang chờ. */
export function workIncidents(requests: PrepRequest[], disposals: DisposalRequest[], today: string): WorkIncident[] {
  const urgent = requests.filter((r) => isOpenUrgentRequest(r) || (r.type === 'AD_HOC' && r.status !== 'DA_XONG' && !r.orderCancelled));
  const urgentItems = styleItems(urgent, today).sort(byDue);
  const samples = styleItems(requests.filter((r) => r.status !== 'DA_XONG' && r.type === 'MAU'), today).sort(byDue);
  const disposeItems: IncidentItem[] = disposals
    .filter((d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY')
    .map((d) => ({ id: d.id, code: d.styleCode, meta: joinMeta([d.customer, d.machineTech, d.reason]), frames: d.framesCount ?? 1, due: '', late: false, waiting: false, backlog: false, tags: [] }));
  const soon = addIsoDays(today, 2);
  return [
    {
      id: 'urgent', title: 'Báo gấp / sự cố', tab: 'schedule', items: urgentItems, frames: sumFrames(urgentItems),
      summary: counted([
        [urgentItems.filter((i) => i.late).length, 'tồn ngày trước'],
        [urgentItems.filter((i) => i.tags.includes('DOT_XUAT')).length, 'đột xuất'],
        [urgentItems.filter((i) => !i.late && i.due === today).length, 'cần hôm nay'],
      ]),
    },
    {
      id: 'sample', title: 'Mẫu chờ chụp', tab: 'schedule', items: samples, frames: sumFrames(samples),
      summary: counted([
        [samples.filter((i) => i.late).length, 'tồn ngày trước'],
        [samples.filter((i) => !i.late && i.due <= soon).length, 'cần trong 2 ngày'],
      ]),
    },
    { id: 'dispose', title: 'Đề nghị hủy khung', tab: 'disposal', items: disposeItems, frames: sumFrames(disposeItems), summary: [] },
  ];
}

/** Nút dưới danh sách: ô ở Kế hoạch chụp chỉ mở rộng tại chỗ (người dùng đã ở trang đó); ô hủy khung chuyển trang nếu được vào. */
export function incidentMoreAction(b: WorkIncident, canOpenDisposal: boolean): 'expand' | 'navigate' | null {
  if (b.tab === 'disposal') return canOpenDisposal ? 'navigate' : null;
  return b.items.length > 10 ? 'expand' : null;
}
