import React from 'react';
import {
  ChartBar,
  ClockCounterClockwise,
  CheckCircle,
  Siren,
  ShieldCheck,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { ROLES } from '../data/seedData';
import { TechLoadBar } from './TechLoadBar';
import { FeatureIcon } from './FeatureIcon';

export const ReportsView: React.FC = () => {
  const { dayLoadSummaries, requests, disposals, auditLogs } = useKhungBan();

  const avgUtilization =
    dayLoadSummaries.length > 0
      ? Math.round(
          dayLoadSummaries.reduce((s, d) => s + d.utilizationPct, 0) / dayLoadSummaries.length
        )
      : 0;

  const adHocReqs = requests.filter((r) => r.type === 'AD_HOC');
  const adHocByReason = adHocReqs.reduce<Record<string, number>>((acc, r) => {
    const key = r.adHocReason || 'Phát sinh khác';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const totalDisposals = disposals.length;
  const okDisposalsApproved = disposals.filter(
    (d) => d.condition === 'OK' && (d.status === 'DA_HUY' || d.status === 'DA_DUYET_CHO_HUY')
  ).length;
  const okDisposalsProtected = disposals.filter(
    (d) => d.condition === 'OK' && d.status === 'TU_CHOI_GIU_KHUNG'
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex min-w-0 items-center gap-3">
        <FeatureIcon name="reports" />
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">
            Báo cáo & lịch sử thay đổi
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Theo dõi tỷ lệ sử dụng năng lực (mục tiêu 85-95%), yêu cầu đột xuất, hủy khung OK và nhật ký lưu trữ tối thiểu 24 tháng.
          </p>
        </div>
      </div>

      {/* Unified Summary Strip — equal height & top accent alignment */}
      <section className="grid grid-cols-2 divide-x divide-y divide-ink-border rounded-[2px] border border-ink-border bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-sky-500 p-4">
          <div className="text-xs font-medium text-ink-muted">Tỷ lệ dùng năng lực (TB 5 ngày)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold leading-none text-ink-cobalt tabular-nums">{avgUtilization}%</span>
            <span className="text-xs text-ink-muted">mục tiêu 85-95%</span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-emerald-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Phiếu đã hoàn tất</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold leading-none text-emerald-800 tabular-nums">
              {requests.filter((r) => r.status === 'DA_XONG').length}
            </span>
            <span className="text-xs text-ink-muted">trên {requests.length} phiếu</span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-red-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Yêu cầu đột xuất</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold leading-none text-red-700 tabular-nums">{adHocReqs.length}</span>
            <span className="text-xs text-ink-muted">
              ({adHocReqs.filter((r) => r.urgent).length} phiếu khẩn)
            </span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-zinc-800 p-4">
          <div className="text-xs font-medium text-ink-muted">Hủy khung OK</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold leading-none text-ink-charcoal tabular-nums">
              {okDisposalsApproved}
            </span>
            <span className="text-xs text-ink-muted">
              duyệt hủy, {okDisposalsProtected} giữ lại do có reorder
            </span>
          </div>
        </div>
      </section>

      {/* Visual Breakdown Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-[2px] border border-ink-border bg-white p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-charcoal">
            <ChartBar size={18} weight="fill" className="text-ink-cobalt" aria-hidden="true" />
            Mức sử dụng năng lực theo ngày
          </div>
          <div className="space-y-3 pt-1">
            {dayLoadSummaries.map((d) => (
              <div key={d.date} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink-charcoal">{d.label}</span>
                  <span className="font-mono font-bold text-ink-charcoal tabular-nums">
                    {d.total}/{d.capacity} khung
                  </span>
                </div>
                <TechLoadBar
                  dayLabel={d.label}
                  sanXuat={d.sanXuat}
                  mau={d.mau}
                  adHoc={d.adHoc}
                  capacity={d.capacity}
                  sampleCap={d.sampleCap}
                  utilizationPct={d.utilizationPct}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-[2px] border border-ink-border bg-white p-4 space-y-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-ink-charcoal mb-2">
              <Siren size={18} weight="fill" className="text-red-700" aria-hidden="true" />
              Yêu cầu đột xuất theo lý do
            </div>
            <div className="space-y-1.5">
              {Object.entries(adHocByReason).map(([reason, count]) => (
                <div key={reason} className="flex items-center justify-between rounded-[2px] bg-ink-paper px-3 py-2 text-xs">
                  <span className="font-medium text-ink-charcoal">{reason}</span>
                  <span className="font-mono font-bold text-red-700 tabular-nums">{count} lần</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-ink-border pt-3">
            <div className="flex items-center gap-2 text-sm font-bold text-ink-charcoal mb-2">
              <ShieldCheck size={18} weight="fill" className="text-emerald-700" aria-hidden="true" />
              Tổng hợp hủy khung ({totalDisposals} phiếu)
            </div>
            <div className="grid grid-cols-3 divide-x divide-ink-border rounded-[2px] border border-ink-border bg-ink-paper text-center text-xs">
              <div className="p-2.5">
                <div className="font-mono text-lg font-bold text-red-700 tabular-nums">
                  {disposals.filter((d) => d.condition === 'NG').length}
                </div>
                <div className="text-ink-muted">Khung NG</div>
              </div>
              <div className="p-2.5">
                <div className="font-mono text-lg font-bold text-amber-900 tabular-nums">
                  {disposals.filter((d) => d.condition === 'OK').length}
                </div>
                <div className="text-ink-muted">Khung OK</div>
              </div>
              <div className="p-2.5">
                <div className="font-mono text-lg font-bold text-emerald-800 tabular-nums">
                  {disposals.filter((d) => d.status === 'DA_HUY').length}
                </div>
                <div className="text-ink-muted">Đã gỡ bản</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Immutable Audit Log */}
      <section className="overflow-hidden rounded-[2px] border border-ink-border bg-white">
        <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ClockCounterClockwise size={18} weight="bold" className="text-ink-cobalt" aria-hidden="true" />
            <h2 className="text-sm font-bold text-ink-charcoal">
              Nhật ký thay đổi & lịch sử kiểm tra (lưu tối thiểu 24 tháng, không xóa cứng)
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">
            <CheckCircle size={13} weight="fill" aria-hidden="true" /> {auditLogs.length} bản ghi
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                <th className="px-4 py-3 whitespace-nowrap">Thời điểm</th>
                <th className="px-4 py-3 whitespace-nowrap">Người thực hiện</th>
                <th className="px-4 py-3 whitespace-nowrap">Hành động</th>
                <th className="px-4 py-3 whitespace-nowrap">Đối tượng</th>
                <th className="px-4 py-3">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/80">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-ink-paper/50">
                  <td className="px-4 py-3 align-middle font-mono text-xs text-ink-muted whitespace-nowrap">{log.timestamp}</td>
                  <td className="px-4 py-3 align-middle whitespace-nowrap">
                    <div className="font-semibold text-ink-charcoal">{log.actor}</div>
                    <div className="text-xs text-ink-muted">{ROLES[log.role].shortLabel}</div>
                  </td>
                  <td className="px-4 py-3 align-middle font-semibold text-ink-cobalt whitespace-nowrap">{log.action}</td>
                  <td className="px-4 py-3 align-middle font-mono font-semibold text-ink-charcoal whitespace-nowrap">{log.entity}</td>
                  <td className="px-4 py-3 align-middle text-zinc-700">{log.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
