import { formatVnDateShort } from '../data/seedData';
import type { DisposalRequest, PrepRequest } from '../types/khungban';
import { isOpenUrgentRequest } from './demandScope';

export type WorkIncidentId = 'urgent' | 'sample' | 'dispose';
export interface WorkIncident { id: WorkIncidentId; title: string; tab: 'schedule' | 'disposal'; list: string[] }

/** Việc phát sinh trong tuần: báo gấp / sự cố, mẫu chờ chụp, đề nghị hủy khung đang chờ. */
export function workIncidents(requests: PrepRequest[], disposals: DisposalRequest[]): WorkIncident[] {
  const urgent = requests.filter((r) => isOpenUrgentRequest(r) || (r.type === 'AD_HOC' && r.status !== 'DA_XONG' && !r.orderCancelled));
  const samples = requests.filter((r) => r.status !== 'DA_XONG' && r.type === 'MAU');
  const pendingDisposals = disposals.filter((d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY');
  return [
    { id: 'urgent', title: 'Báo gấp / sự cố', tab: 'schedule', list: urgent.map((r) => `${r.styleCode} · ${r.framesCount} khung${r.adHocReason ? ` · ${r.adHocReason}` : ''}`) },
    { id: 'sample', title: 'Mẫu chờ chụp', tab: 'schedule', list: samples.map((r) => `${r.styleCode} · ${r.framesCount} khung · cần ${formatVnDateShort(r.neededDate)}`) },
    { id: 'dispose', title: 'Đề nghị hủy khung', tab: 'disposal', list: pendingDisposals.map((d) => `${d.styleCode} · ${d.framesCount ?? 1} khung`) },
  ];
}

/** Nút dưới danh sách: ô ở Kế hoạch chụp chỉ mở rộng tại chỗ (người dùng đã ở trang đó); ô hủy khung chuyển trang nếu được vào. */
export function incidentMoreAction(b: WorkIncident, canOpenDisposal: boolean): 'expand' | 'navigate' | null {
  if (b.tab === 'disposal') return canOpenDisposal ? 'navigate' : null;
  return b.list.length > 10 ? 'expand' : null;
}
