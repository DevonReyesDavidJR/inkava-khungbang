import React, { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import {
  Siren,
  WarningOctagon,
  ArrowRight,
  CheckCircle,
  Lightning,
  CalendarBlank,
  ClockCountdown,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { TODAY } from '../data/seedData';
import { MOTION, useReducedMotion } from '../motion/motionTokens';
import { LOAD_BAR_THRESHOLD_LABEL, TechLoadBar } from './TechLoadBar';
import { getPermissions } from '../auth/permissions';

gsap.registerPlugin(useGSAP);

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
  onOpenAdHoc: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate, onOpenAdHoc }) => {
  const {
    currentRole,
    dayLoadSummaries,
    requests,
    disposals,
    demands,
    settings,
    toggleDayOvertime,
    scheduleRequest,
  } = useKhungBan();

  const waitingRequests = requests
    .filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled)
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));

  const urgentCount = waitingRequests.filter((r) => r.urgent).length;
  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const overloadDays = dayLoadSummaries.filter((d) => d.over > 0);
  const pendingDisposals = disposals.filter(
    (d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY'
  );
  const uncheckedDemands = demands.filter(
    (d) => !d.orderCancelled && d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
  );

  const perms = getPermissions(currentRole);
  const canApproveOT = perms.canApproveOvertime;
  const canSchedule = perms.canSchedulePrep;

  const capacitySectionRef = useRef<HTMLElement | null>(null);
  const reducedMotion = useReducedMotion();

  useGSAP(
    () => {
      const bars = gsap.utils.toArray<HTMLElement>('.capacity-bar-fill', capacitySectionRef.current);
      if (bars.length === 0) return;
      if (reducedMotion) {
        gsap.set(bars, { scaleX: 1, clearProps: 'transform' });
        return;
      }
      gsap.fromTo(
        bars,
        { scaleX: 0, transformOrigin: 'left center' },
        {
          scaleX: 1,
          duration: MOTION.DURATION_BAR,
          stagger: MOTION.STAGGER_TIGHT,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform',
        }
      );
    },
    { scope: capacitySectionRef, dependencies: [reducedMotion], revertOnUpdate: true }
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-charcoal">
            Tổng quan canh khung bản
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Năng lực chuẩn <span className="font-mono font-semibold text-ink-charcoal">{settings.defaultDailyCapacity} khung/ngày</span>, ưu tiên hàng sản xuất trước mẫu (giới hạn mẫu {settings.sampleMaxPercent}%).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {perms.canCreateAdHoc && (
            <button
              type="button"
              onClick={onOpenAdHoc}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[2px] bg-red-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-red-800"
            >
              <Siren size={16} weight="fill" aria-hidden="true" />
              Báo đột xuất
            </button>
          )}
          {perms.allowedTabs.includes('schedule') && (
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[2px] border border-ink-border bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
            >
              <CalendarBlank size={16} weight="bold" aria-hidden="true" />
              Bảng kế hoạch
            </button>
          )}
        </div>
      </div>

      {/* Sharp Tech Telemetry Strip — equal height & baseline alignment */}
      <section
        aria-label="Chỉ số điều độ trong ca"
        className="grid grid-cols-2 divide-x divide-y divide-ink-border rounded-[2px] border border-ink-border bg-white sm:grid-cols-4 sm:divide-y-0"
      >
        <div className={`flex min-h-[104px] flex-col justify-between border-t-2 p-4 ${urgentCount > 0 ? 'border-t-red-600' : 'border-t-ink-cobalt'}`}>
          <div className="text-xs font-medium text-ink-muted">Chờ xếp lịch</div>
          <div className="my-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold leading-none text-ink-charcoal tabular-nums">
              {waitingRequests.length}
            </span>
            <span className="text-xs text-ink-muted">
              ({waitingRequests.reduce((s, r) => s + r.framesCount, 0)} khung)
            </span>
          </div>
          <div className="text-xs">
            {urgentCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                <Lightning size={12} weight="fill" aria-hidden="true" />
                {urgentCount} khẩn
              </span>
            ) : (
              <span className="text-emerald-800">Không có máy chờ</span>
            )}
          </div>
        </div>

        <div className="flex min-h-[104px] flex-col justify-between border-t-2 border-t-sky-500 p-4">
          <div className="text-xs font-medium text-ink-muted">Tải hôm nay</div>
          <div className="my-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold leading-none text-ink-charcoal tabular-nums">
              {todaySummary?.total ?? 0}
              <span className="text-sm font-normal text-ink-muted">/{todaySummary?.capacity ?? 50}</span>
            </span>
            <span className="font-mono text-xs font-bold text-ink-cobalt tabular-nums">
              {todaySummary?.utilizationPct ?? 0}%
            </span>
          </div>
          <div className="text-xs text-ink-muted">
            Trống <span className="font-mono font-semibold text-emerald-800">{todaySummary?.under ?? 0}</span> khung
          </div>
        </div>

        <div className={`flex min-h-[104px] flex-col justify-between border-t-2 p-4 ${overloadDays.length > 0 ? 'border-t-amber-500' : 'border-t-emerald-600'}`}>
          <div className="text-xs font-medium text-ink-muted">Ngày quá tải</div>
          <div className="my-1 flex items-baseline gap-1.5">
            <span
              className={`font-mono text-2xl font-bold leading-none tabular-nums ${
                overloadDays.length > 0 ? 'text-red-700' : 'text-emerald-800'
              }`}
            >
              {overloadDays.length}
            </span>
            <span className="text-xs text-ink-muted">/ 5 ngày</span>
          </div>
          <div className="text-xs text-ink-muted">
            {overloadDays.length > 0
              ? `Vượt ${overloadDays.reduce((s, d) => s + d.over, 0)} khung`
              : 'Chưa có quá tải'}
          </div>
        </div>

        <div className="flex min-h-[104px] flex-col justify-between border-t-2 border-t-zinc-800 p-4">
          <div className="text-xs font-medium text-ink-muted">Hủy khung mở</div>
          <div className="my-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold leading-none text-ink-charcoal tabular-nums">
              {pendingDisposals.length}
            </span>
            <span className="text-xs text-ink-muted">phiếu</span>
          </div>
          <div className="text-xs text-ink-muted">
            {disposals.filter((d) => d.status === 'CHO_DUYET_OK').length} OK ·{' '}
            {disposals.filter((d) => d.status === 'CHO_DUYET_NG').length} NG
          </div>
        </div>
      </section>

      {/* 5-Day Capacity Ledger - Stacked Cards on Mobile, Sharp Table on Desktop */}
      <section ref={capacitySectionRef} className="rounded-[2px] border border-ink-border bg-white">
        <div className="flex flex-col gap-2 border-b border-ink-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ink-charcoal">
              Cân đối năng lực 5 ngày tới
            </h2>
            <p className="text-xs text-ink-muted">
              Mọi dòng chuẩn hóa theo % năng lực trong ngày - vạch đen thẳng cột đánh dấu mốc 100%, vùng hồng bên phải là phần quá tải.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 text-xs font-medium text-zinc-700">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-ink-cobalt" /> Sản xuất
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-amber-500" /> Mẫu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 bg-red-600" /> Đột xuất
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-[2px] bg-slate-900" /> Mốc 100%
            </span>
          </div>
        </div>

        {/* Mobile Stacked View (< md) - Zero Horizontal Scroll */}
        <div className="divide-y divide-ink-border md:hidden">
          {dayLoadSummaries.map((d) => {
            const isOver = d.over > 0;
            return (
              <div
                key={d.date}
                className={`p-3.5 space-y-2.5 border-l-2 ${
                  isOver ? 'border-l-red-700 bg-red-50/40' : 'border-l-transparent'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-ink-charcoal">{d.label}</span>
                    <span className="ml-2 font-mono text-xs text-ink-muted">{d.date}</span>
                  </div>
                  <div className="font-mono text-sm font-bold tabular-nums">
                    <span className={isOver ? 'text-red-700' : 'text-ink-charcoal'}>{d.total}</span>
                    <span className="font-normal text-ink-muted">/{d.capacity}</span>
                  </div>
                </div>

                {/* High-tech segmented load gauge */}
                <TechLoadBar
                  dayLabel={d.label}
                  sanXuat={d.sanXuat}
                  mau={d.mau}
                  adHoc={d.adHoc}
                  capacity={d.capacity}
                  sampleCap={d.sampleCap}
                  utilizationPct={d.utilizationPct}
                  compact
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3 font-mono text-zinc-700 tabular-nums">
                    <span>SX: <strong>{d.sanXuat}</strong></span>
                    <span>Mẫu: <strong>{d.mau}/{d.sampleCap}</strong></span>
                    <span>Đột xuất: <strong className="text-red-700">{d.adHoc}</strong></span>
                  </div>
                  {canApproveOT ? (
                    <button
                      type="button"
                      onClick={() => toggleDayOvertime(d.date)}
                      className={`rounded-[2px] border px-2.5 py-1 text-xs font-semibold ${
                        d.overtimeApproved
                          ? 'border-ink-cobalt bg-ink-cobalt text-white'
                          : 'border-ink-border bg-white text-ink-charcoal'
                      }`}
                    >
                      {d.overtimeApproved ? 'Tăng ca: 60' : 'Duyệt tăng ca'}
                    </button>
                  ) : (
                    <span className="font-mono text-xs text-ink-muted">
                      {d.overtimeApproved ? 'Tăng ca: 60' : 'Chuẩn: 50'}
                    </span>
                  )}
                </div>

                <div className="text-xs">
                  {isOver ? (
                    <span className="font-semibold text-red-800">
                      Vượt {d.over} khung - cần dời lịch hoặc báo Kế hoạch
                    </span>
                  ) : (
                    <span className="text-emerald-800">Còn trống {d.under} khung</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Sharp Table (md+) - balanced columns, zero awkward wrapping */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                <th className="px-4 py-3 whitespace-nowrap">Ngày</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Sản xuất</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Mẫu</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Đột xuất</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Tổng / Năng lực</th>
                <th className="w-[280px] px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-3">
                    <div className="flex flex-1 items-center gap-1">
                      <div className="flex flex-[10] items-center justify-between pr-1">
                        <span>Biểu đồ tải</span>
                        <span className="font-mono text-[10px] font-bold text-slate-900">
                          {LOAD_BAR_THRESHOLD_LABEL}
                        </span>
                      </div>
                      <span className="flex-[4] text-right font-mono text-[10px] font-semibold text-red-700">
                        Vượt
                      </span>
                    </div>
                    <span className="w-12 text-center font-mono text-[11px] text-ink-muted">%</span>
                  </div>
                </th>
                <th className="px-4 py-3">Gợi ý xử lý</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Tăng ca</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {dayLoadSummaries.map((d) => {
                const isOver = d.over > 0;

                return (
                  <tr key={d.date} className={isOver ? 'bg-red-50/45' : 'hover:bg-ink-paper/60'}>
                    <td className="px-4 py-3 font-semibold text-ink-charcoal">
                      <div>{d.label}</div>
                      <div className="font-mono text-xs font-normal text-ink-muted">{d.date}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium text-ink-charcoal tabular-nums">
                      {d.sanXuat}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      <span className={d.sampleExceeded ? 'bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900' : 'text-zinc-800'}>
                        {d.mau}
                      </span>
                      <span className="ml-1 text-[11px] text-ink-muted">/{d.sampleCap}</span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium text-red-700 tabular-nums">
                      {d.adHoc}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold tabular-nums">
                      <span className={isOver ? 'text-red-700' : 'text-ink-charcoal'}>{d.total}</span>
                      <span className="font-normal text-ink-muted">/{d.capacity}</span>
                    </td>
                    <td className="px-4 py-3">
                      <TechLoadBar
                        dayLabel={d.label}
                        sanXuat={d.sanXuat}
                        mau={d.mau}
                        adHoc={d.adHoc}
                        capacity={d.capacity}
                        sampleCap={d.sampleCap}
                        utilizationPct={d.utilizationPct}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {isOver ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-800">
                          <WarningOctagon size={14} weight="fill" aria-hidden="true" />
                          Vượt {d.over} khung - cần dời lịch hoặc báo Kế hoạch
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                          <CheckCircle size={14} weight="fill" aria-hidden="true" />
                          Còn trống {d.under} khung
                        </span>
                      )}
                      {d.sampleExceeded && (
                        <div className="mt-0.5 text-[11px] font-semibold text-amber-800">
                          Vượt giới hạn mẫu ({d.mau}/{d.sampleCap} khung)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                      {canApproveOT ? (
                        <button
                          type="button"
                          onClick={() => toggleDayOvertime(d.date)}
                          title="Bật hoặc tắt tăng ca (+10 khung)"
                          className={`inline-flex min-w-[112px] items-center justify-center rounded-[2px] border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            d.overtimeApproved
                              ? 'border-ink-cobalt bg-ink-cobalt text-white hover:bg-ink-cobalt-hover'
                              : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                          }`}
                        >
                          {d.overtimeApproved ? 'Tăng ca: 60' : 'Duyệt tăng ca'}
                        </button>
                      ) : (
                        <span
                          className={`inline-block font-mono text-xs font-semibold ${
                            d.overtimeApproved ? 'text-ink-cobalt' : 'text-ink-muted'
                          }`}
                        >
                          {d.overtimeApproved ? 'Tăng ca: 60' : 'Chuẩn: 50'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom 2-column queues */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Waiting Queue */}
        <section className="rounded-[2px] border border-ink-border bg-white">
          <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
            <h3 className="text-sm font-bold text-ink-charcoal">
              Yêu cầu chờ xếp ({waitingRequests.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
            >
              Xem tất cả <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-zinc-200">
            {waitingRequests.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-muted">
                Tất cả yêu cầu canh khung đã được xếp lịch.
              </div>
            ) : (
              waitingRequests.slice(0, 5).map((r) => (
                <div
                  key={r.id}
                  className={`flex flex-col gap-2.5 border-l-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                    r.urgent ? 'border-l-red-700 bg-red-50/30' : 'border-l-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.urgent && (
                        <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[11px] font-bold text-white">
                          <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                        </span>
                      )}
                      <span className="font-mono text-sm font-bold text-ink-charcoal">{r.styleCode}</span>
                      <span className="text-xs font-medium text-zinc-700">{r.groupSize}</span>
                      <span className="font-mono text-xs font-bold text-ink-cobalt tabular-nums">
                        {r.framesCount} khung
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-ink-muted">
                      {r.customer}, {r.machine} - Cần trước{' '}
                      <span className="font-mono font-semibold text-ink-charcoal">
                        {r.neededDate} {r.neededTime ?? ''}
                      </span>
                    </div>
                    {r.note && (
                      <p title={r.note} className="mt-0.5 truncate text-xs text-zinc-600">
                        {r.note}
                      </p>
                    )}
                  </div>
                  {canSchedule && (
                    <button
                      type="button"
                      onClick={() => scheduleRequest(r.id, TODAY, 'CA_2')}
                      className="min-h-[38px] shrink-0 rounded-[2px] bg-ink-cobalt px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-ink-cobalt-hover"
                    >
                      Xếp hôm nay (Ca 2)
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Disposals + Unchecked */}
        <div className="space-y-5">
          <section className="rounded-[2px] border border-ink-border bg-white">
            <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
              <h3 className="text-sm font-bold text-ink-charcoal">
                Đề nghị hủy khung chờ duyệt ({pendingDisposals.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('disposal')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
              >
                Xem quy trình duyệt <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="divide-y divide-zinc-200">
              {pendingDisposals.slice(0, 3).map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-[2px] px-1.5 py-0.5 text-[11px] font-bold ${
                          d.condition === 'OK'
                            ? 'bg-amber-100 text-amber-950'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        Khung {d.condition}
                      </span>
                      <span className="font-mono text-sm font-bold text-ink-charcoal">{d.styleCode}</span>
                      <span className="text-xs text-ink-muted">{d.groupSize}</span>
                    </div>
                    <div title={d.reason} className="mt-0.5 truncate text-xs text-zinc-600">
                      {d.reason}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="inline-block rounded-[2px] bg-ink-well px-2 py-0.5 text-[11px] font-semibold text-zinc-800">
                      {d.status === 'CHO_DUYET_NG'
                        ? 'Chờ TT canh khung'
                        : d.status === 'CHO_DUYET_OK'
                          ? 'Chờ Kế hoạch (3T)'
                          : 'Chờ gỡ bản thu hồi khung'}
                    </span>
                    {d.condition === 'OK' && (d.hoursWaiting ?? 0) >= 24 && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                        <ClockCountdown size={12} aria-hidden="true" /> Quá 24h (giữ khung)
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[2px] border border-amber-300 border-l-2 border-l-amber-600 bg-amber-50/60 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-amber-950">
                Mã sắp lên máy chưa kiểm kho ({uncheckedDemands.length})
              </h3>
              {perms.allowedTabs.includes('inspection') && (
                <button
                  type="button"
                  onClick={() => onNavigate('inspection')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-950 underline-offset-2 hover:underline"
                >
                  Vào kiểm kho <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-2.5 divide-y divide-amber-200 rounded-[2px] border border-amber-200 bg-white">
              {uncheckedDemands.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-ink-charcoal">{d.styleCode}</span>
                    <span className="ml-2 text-zinc-700">{d.customer} ({d.machine})</span>
                  </div>
                  <div className="font-mono font-semibold text-amber-900">
                    {d.productionDate}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
