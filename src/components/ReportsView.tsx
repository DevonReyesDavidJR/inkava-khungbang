import React, { useMemo, useState } from 'react';
import {
  ChartBar,
  ClockCounterClockwise,
  CheckCircle,
  Siren,
  ShieldCheck,
  FileXls,
  CalendarBlank,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull, ROLES, TODAY } from '../data/seedData';
import { TechLoadBar } from './TechLoadBar';
import { FeatureIcon } from './FeatureIcon';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import {
  exportDatabaseReportToExcel,
  type ApiSyncLogRow,
  type DatabaseExportPayload,
} from '../utils/excelUtils';

type ExportPeriodMode = 'DAY' | 'WEEK' | 'MONTH' | 'MULTI_MONTH';

function getWeekBounds(isoDate: string): { from: string; to: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(Date.UTC(y, m - 1, d + diffToMon));
  const sun = new Date(Date.UTC(y, m - 1, d + diffToMon + 6));
  return {
    from: mon.toISOString().slice(0, 10),
    to: sun.toISOString().slice(0, 10),
  };
}

function getMonthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  };
}

function shiftMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function extractIsoDate(val?: string): string {
  if (!val) return '';
  const s = val.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}

export const ReportsView: React.FC = () => {
  const { dayLoadSummaries, demands, requests, disposals, auditLogs } = useKhungBan();

  const currentYm = TODAY.slice(0, 7);
  const [periodMode, setPeriodMode] = useState<ExportPeriodMode>('DAY');
  const [selectedDate, setSelectedDate] = useState(TODAY);
  const [selectedMonth, setSelectedMonth] = useState(currentYm);
  const [fromMonth, setFromMonth] = useState(() => shiftMonth(currentYm, -2));
  const [toMonth, setToMonth] = useState(currentYm);
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ error?: boolean; text: string } | null>(null);

  const resolvedRange = useMemo(() => {
    if (periodMode === 'DAY') {
      return {
        from: selectedDate,
        to: selectedDate,
        label: `Theo ngày (${formatVnDateFull(selectedDate)})`,
      };
    }
    if (periodMode === 'WEEK') {
      const b = getWeekBounds(selectedDate);
      return {
        from: b.from,
        to: b.to,
        label: `Theo tuần (${formatVnDateFull(b.from)} - ${formatVnDateFull(b.to)})`,
      };
    }
    if (periodMode === 'MONTH') {
      const b = getMonthBounds(selectedMonth);
      return {
        from: b.from,
        to: b.to,
        label: `Theo tháng (${selectedMonth})`,
      };
    }
    const startYm = fromMonth <= toMonth ? fromMonth : toMonth;
    const endYm = fromMonth <= toMonth ? toMonth : fromMonth;
    const bStart = getMonthBounds(startYm);
    const bEnd = getMonthBounds(endYm);
    return {
      from: bStart.from,
      to: bEnd.to,
      label: `Nhiều tháng (${startYm} đến ${endYm})`,
    };
  }, [periodMode, selectedDate, selectedMonth, fromMonth, toMonth]);

  const handleExportExcel = async () => {
    if (exporting) return;
    setExporting(true);
    setExportFeedback(null);
    try {
      let payload: DatabaseExportPayload;
      if (isServerApiMode()) {
        const res = await serverApiRequest<DatabaseExportPayload & { apiSyncs: ApiSyncLogRow[] }>(
          `/export?from=${encodeURIComponent(resolvedRange.from)}&to=${encodeURIComponent(resolvedRange.to)}`
        );
        if (!res.ok || !res.data) {
          setExportFeedback({ error: true, text: res.error ?? 'Không truy vấn được dữ liệu từ database server.' });
          return;
        }
        payload = {
          demands: res.data.demands ?? [],
          requests: res.data.requests ?? [],
          disposals: res.data.disposals ?? [],
          auditLogs: res.data.auditLogs ?? [],
          apiSyncs: res.data.apiSyncs ?? [],
        };
      } else {
        const inRange = (...vals: (string | undefined)[]) =>
          vals.map(extractIsoDate).some((d) => d && d >= resolvedRange.from && d <= resolvedRange.to);
        payload = {
          demands: demands.filter((d) => inRange(d.productionDate, d.neededDate)),
          requests: requests.filter((r) => inRange(r.plannedDate, r.neededDate, r.productionDate)),
          disposals: disposals.filter((d) => inRange(d.requestedAt, d.approvedAt, d.executedAt)),
          auditLogs: auditLogs.filter((l) => inRange(l.timestamp)),
          apiSyncs: [],
        };
      }

      const filename = await exportDatabaseReportToExcel(payload, {
        periodLabel: resolvedRange.label,
        fromIso: resolvedRange.from,
        toIso: resolvedRange.to,
      });
      setExportFeedback({
        text: `Đã xuất ${filename} (${payload.requests.length} phiếu căng khung, ${payload.demands.length} mã hàng, ${payload.disposals.length} phiếu hủy, ${payload.auditLogs.length} dòng nhật ký).`,
      });
    } catch {
      setExportFeedback({ error: true, text: 'Không thể tạo file Excel. Vui lòng thử lại.' });
    } finally {
      setExporting(false);
    }
  };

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
          <h1 className="text-2xl font-semibold tracking-tight text-ink-charcoal">
            Báo cáo & lịch sử thay đổi
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Theo dõi tỷ lệ sử dụng năng lực (mục tiêu 85-95%), yêu cầu đột xuất, hủy khung OK và nhật ký lưu trữ tối thiểu 24 tháng.
          </p>
        </div>
      </div>

      {/* Database Excel Export Panel (Day / Week / Month / Multi-Month) */}
      <section className="rounded-lg border border-ink-border bg-white p-4 space-y-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm sm:text-base font-semibold text-ink-charcoal">
              <FileXls size={18} weight="fill" className="text-emerald-700" aria-hidden="true" />
              Xuất báo cáo Excel từ cơ sở dữ liệu
            </h2>
            <p className="text-xs text-ink-muted">
              Xuất đầy đủ 6 sheet: Tổng hợp, Kế hoạch căng khung, Kiểm kho KHSX, Hủy khung, Đồng bộ API và Nhật ký thay đổi.
            </p>
          </div>
          <div className="grid w-full grid-cols-2 rounded-lg border border-ink-border bg-ink-paper p-0.5 text-xs font-semibold sm:inline-flex sm:w-auto">
            {(
              [
                { id: 'DAY', label: 'Theo ngày' },
                { id: 'WEEK', label: 'Theo tuần' },
                { id: 'MONTH', label: 'Theo tháng' },
                { id: 'MULTI_MONTH', label: 'Nhiều tháng' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPeriodMode(opt.id);
                  setExportFeedback(null);
                }}
                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                  periodMode === opt.id
                    ? 'bg-ink-cobalt text-white'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 border-t border-ink-border pt-3">
          {(periodMode === 'DAY' || periodMode === 'WEEK') && (
            <div>
              <label htmlFor="export-date" className="mb-1 block text-xs font-semibold text-slate-700">
                {periodMode === 'DAY' ? 'Chọn ngày' : 'Chọn ngày thuộc tuần cần xuất'}
              </label>
              <input
                id="export-date"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-10 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm"
              />
            </div>
          )}

          {periodMode === 'MONTH' && (
            <div>
              <label htmlFor="export-month" className="mb-1 block text-xs font-semibold text-slate-700">
                Chọn tháng
              </label>
              <input
                id="export-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-10 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm"
              />
            </div>
          )}

          {periodMode === 'MULTI_MONTH' && (
            <>
              <div>
                <label htmlFor="export-from-month" className="mb-1 block text-xs font-semibold text-slate-700">
                  Từ tháng
                </label>
                <input
                  id="export-from-month"
                  type="month"
                  value={fromMonth}
                  onChange={(e) => setFromMonth(e.target.value)}
                  className="h-10 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="export-to-month" className="mb-1 block text-xs font-semibold text-slate-700">
                  Đến tháng
                </label>
                <input
                  id="export-to-month"
                  type="month"
                  value={toMonth}
                  onChange={(e) => setToMonth(e.target.value)}
                  className="h-10 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFromMonth(shiftMonth(currentYm, -2));
                    setToMonth(currentYm);
                  }}
                  className="h-10 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-semibold text-slate-700 hover:bg-ink-well"
                >
                  3 tháng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFromMonth(shiftMonth(currentYm, -5));
                    setToMonth(currentYm);
                  }}
                  className="h-10 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-semibold text-slate-700 hover:bg-ink-well"
                >
                  6 tháng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const y = TODAY.slice(0, 4);
                    setFromMonth(`${y}-01`);
                    setToMonth(`${y}-12`);
                  }}
                  className="h-10 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-semibold text-slate-700 hover:bg-ink-well"
                >
                  Cả năm
                </button>
              </div>
            </>
          )}

          <div className="flex w-full flex-wrap items-center justify-between gap-2.5 sm:ml-auto sm:w-auto sm:justify-end">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted">
              <CalendarBlank size={14} aria-hidden="true" />
              {formatVnDateFull(resolvedRange.from)} → {formatVnDateFull(resolvedRange.to)}
            </span>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportExcel}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-55"
            >
              <FileXls size={17} weight="bold" aria-hidden="true" />
              {exporting ? 'Đang trích xuất...' : 'Xuất Excel'}
            </button>
          </div>
        </div>

        {exportFeedback && (
          <p
            role={exportFeedback.error ? 'alert' : 'status'}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              exportFeedback.error
                ? 'border-red-300 bg-red-50 text-red-800'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            {exportFeedback.text}
          </p>
        )}
      </section>
      <section className="grid grid-cols-2 divide-x divide-y divide-ink-border rounded-lg border border-ink-border bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-sky-500 p-4">
          <div className="text-xs font-medium text-ink-muted">Tỷ lệ dùng năng lực (TB 5 ngày)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold leading-none text-ink-cobalt tabular-nums">{avgUtilization}%</span>
            <span className="text-xs text-ink-muted">mục tiêu 85-95%</span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-emerald-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Phiếu đã hoàn tất</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold leading-none text-emerald-800 tabular-nums">
              {requests.filter((r) => r.status === 'DA_XONG').length}
            </span>
            <span className="text-xs text-ink-muted">trên {requests.length} phiếu</span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-red-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Yêu cầu đột xuất</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold leading-none text-red-700 tabular-nums">{adHocReqs.length}</span>
            <span className="text-xs text-ink-muted">
              ({adHocReqs.filter((r) => r.urgent).length} phiếu khẩn)
            </span>
          </div>
        </div>
        <div className="flex min-h-[96px] flex-col justify-between border-t-2 border-t-zinc-800 p-4">
          <div className="text-xs font-medium text-ink-muted">Hủy khung OK</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold leading-none text-ink-charcoal tabular-nums">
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
        <section className="rounded-lg border border-ink-border bg-white p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-charcoal">
            <ChartBar size={18} weight="fill" className="text-ink-cobalt" aria-hidden="true" />
            Mức sử dụng năng lực theo ngày
          </div>
          <div className="space-y-3 pt-1">
            {dayLoadSummaries.map((d) => (
              <div key={d.date} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink-charcoal">{d.label}</span>
                  <span className="font-mono font-semibold text-ink-charcoal tabular-nums">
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

        <section className="rounded-lg border border-ink-border bg-white p-4 space-y-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-charcoal mb-2">
              <Siren size={18} weight="fill" className="text-red-700" aria-hidden="true" />
              Yêu cầu đột xuất theo lý do
            </div>
            <div className="space-y-1.5">
              {Object.entries(adHocByReason).map(([reason, count]) => (
                <div key={reason} className="flex items-center justify-between rounded-lg bg-ink-paper px-3 py-2 text-xs">
                  <span className="font-medium text-ink-charcoal">{reason}</span>
                  <span className="font-mono font-semibold text-red-700 tabular-nums">{count} lần</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-ink-border pt-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-charcoal mb-2">
              <ShieldCheck size={18} weight="fill" className="text-emerald-700" aria-hidden="true" />
              Tổng hợp hủy khung ({totalDisposals} phiếu)
            </div>
            <div className="grid grid-cols-3 divide-x divide-ink-border rounded-lg border border-ink-border bg-ink-paper text-center text-xs">
              <div className="p-2.5">
                <div className="font-mono text-lg font-semibold text-red-700 tabular-nums">
                  {disposals.filter((d) => d.condition === 'NG').length}
                </div>
                <div className="text-ink-muted">Khung NG</div>
              </div>
              <div className="p-2.5">
                <div className="font-mono text-lg font-semibold text-amber-900 tabular-nums">
                  {disposals.filter((d) => d.condition === 'OK').length}
                </div>
                <div className="text-ink-muted">Khung OK</div>
              </div>
              <div className="p-2.5">
                <div className="font-mono text-lg font-semibold text-emerald-800 tabular-nums">
                  {disposals.filter((d) => d.status === 'DA_HUY').length}
                </div>
                <div className="text-ink-muted">Đã gỡ bản</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Immutable Audit Log */}
      <section className="overflow-hidden rounded-lg border border-ink-border bg-white">
        <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ClockCounterClockwise size={18} weight="bold" className="text-ink-cobalt" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink-charcoal">
              Nhật ký thay đổi & lịch sử kiểm tra (lưu tối thiểu 24 tháng, không xóa cứng)
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">
            <CheckCircle size={13} weight="fill" aria-hidden="true" /> {auditLogs.length} bản ghi
          </span>
        </div>
        {/* Mobile Stacked Cards (< md) */}
        <div className="divide-y divide-slate-200 md:hidden">
          {auditLogs.length === 0 ? (
            <div className="p-5 text-center text-xs text-ink-muted">Chưa có bản ghi nhật ký nào.</div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="space-y-1 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink-cobalt">{log.action}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-muted">{log.timestamp}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-ink-charcoal">{log.actor}</span>
                  <span className="shrink-0 font-mono font-semibold text-slate-700">{log.entity}</span>
                </div>
                <p className="text-slate-700 leading-relaxed">{log.detail}</p>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-slate-700">
                <th className="px-4 py-3 whitespace-nowrap">Thời điểm</th>
                <th className="px-4 py-3 whitespace-nowrap">Người thực hiện</th>
                <th className="px-4 py-3 whitespace-nowrap">Hành động</th>
                <th className="px-4 py-3 whitespace-nowrap">Đối tượng</th>
                <th className="px-4 py-3">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-ink-paper/50">
                  <td className="px-4 py-3 align-middle font-mono text-xs text-ink-muted whitespace-nowrap">{log.timestamp}</td>
                  <td className="px-4 py-3 align-middle whitespace-nowrap">
                    <div className="font-semibold text-ink-charcoal">{log.actor}</div>
                    <div className="text-xs text-ink-muted">{ROLES[log.role].shortLabel}</div>
                  </td>
                  <td className="px-4 py-3 align-middle font-semibold text-ink-cobalt whitespace-nowrap">{log.action}</td>
                  <td className="px-4 py-3 align-middle font-mono font-semibold text-ink-charcoal whitespace-nowrap">{log.entity}</td>
                  <td className="px-4 py-3 align-middle text-slate-700">{log.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
