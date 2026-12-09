import React, { useMemo, useState } from 'react';
import {
  Lightning,
  ListChecks,
  CalendarCheck,
  ArrowsClockwise,
  CaretDown,
  CaretUp,
  CheckCircle,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { getPermissions } from '../auth/permissions';
import { getPrepPriority, getPrepTierLabel, suggestPrepSchedule } from '../utils/prepSchedule';

interface TodayShootSuggestionsProps {
  onOpenSchedule?: () => void;
}

export const TodayShootSuggestions: React.FC<TodayShootSuggestionsProps> = ({ onOpenSchedule }) => {
  const {
    currentRole,
    requests,
    dayLoadSummaries,
    realtimeSync,
    triggerRealtimeSync,
    applySuggestedSchedule,
  } = useKhungBan();

  const perms = getPermissions(currentRole);
  const canSchedule = perms.canSchedulePrep;

  const [expanded, setExpanded] = useState(false);
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'CA_1' | 'CA_2'>('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);

  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const todayCap = todaySummary?.capacity ?? 50;

  // Frames already auto-scheduled or manually scheduled for TODAY
  const todayPlanned = useMemo(() => {
    return requests
      .filter((r) => !r.orderCancelled && r.status !== 'CHO_XEP' && r.plannedDate === TODAY)
      .sort((a, b) => {
        const sA = a.plannedShift === 'CA_2' ? 1 : 0;
        const sB = b.plannedShift === 'CA_2' ? 1 : 0;
        if (sA !== sB) return sA - sB;
        const pA = getPrepPriority(a, TODAY);
        const pB = getPrepPriority(b, TODAY);
        return pA - pB || (a.machine || '').localeCompare(b.machine || '') || a.groupSize.localeCompare(b.groupSize);
      });
  }, [requests]);

  // Any remaining waiting requests that can still fit in the 5-day horizon
  const nextAutoPlan = useMemo(
    () => suggestPrepSchedule(requests, dayLoadSummaries, TODAY),
    [requests, dayLoadSummaries]
  );

  const ca1Items = todayPlanned.filter((r) => r.plannedShift !== 'CA_2');
  const ca2Items = todayPlanned.filter((r) => r.plannedShift === 'CA_2');
  const ca1Frames = ca1Items.reduce((s, r) => s + r.framesCount, 0);
  const ca2Frames = ca2Items.reduce((s, r) => s + r.framesCount, 0);
  const doneTodayFrames = todayPlanned
    .filter((r) => r.status === 'DA_XONG')
    .reduce((s, r) => s + r.framesCount, 0);

  const filteredToday =
    shiftFilter === 'CA_1' ? ca1Items : shiftFilter === 'CA_2' ? ca2Items : todayPlanned;

  const groupedToday = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        styleCode: string;
        shift: 'CA_1' | 'CA_2';
        customer: string;
        artworkCode: string;
        machines: string[];
        items: typeof filteredToday;
        totalFrames: number;
        doneFrames: number;
        minPriority: number;
        earliestNeededDate: string;
      }
    >();

    for (const r of filteredToday) {
      const shift: 'CA_1' | 'CA_2' = r.plannedShift === 'CA_2' ? 'CA_2' : 'CA_1';
      const key = `${shift}::${r.styleCode}`;
      const p = getPrepPriority(r, TODAY);
      const doneCount = r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          styleCode: r.styleCode,
          shift,
          customer: r.customer,
          artworkCode: r.artworkCode,
          machines: r.machine ? [r.machine] : [],
          items: [r],
          totalFrames: r.framesCount,
          doneFrames: doneCount,
          minPriority: p,
          earliestNeededDate: r.neededDate,
        });
      } else {
        existing.items.push(r);
        existing.totalFrames += r.framesCount;
        existing.doneFrames += doneCount;
        if (p < existing.minPriority) existing.minPriority = p;
        if (r.neededDate && (!existing.earliestNeededDate || r.neededDate < existing.earliestNeededDate)) {
          existing.earliestNeededDate = r.neededDate;
        }
        if (r.machine && !existing.machines.includes(r.machine)) {
          existing.machines.push(r.machine);
        }
      }
    }
    return Array.from(map.values());
  }, [filteredToday]);

  const visibleRows = expanded ? groupedToday : groupedToday.slice(0, 6);

  const handleAutoScheduleRemaining = () => {
    if (!canSchedule || nextAutoPlan.assignments.length === 0) return;
    const ok = applySuggestedSchedule(nextAutoPlan.assignments, 'CA_1');
    if (ok) {
      setFeedback(
        `Hệ thống đã tự động xếp thêm ${nextAutoPlan.assignments.length} phiếu vào lịch 5 ngày (cân đối Ca 1 & Ca 2).`
      );
    }
  };

  return (
    <section className="ink-card-lift min-w-0 max-w-full overflow-hidden rounded-[2px] border border-ink-cobalt/35 bg-white">
      <div className="flex flex-col gap-3 border-b border-ink-border bg-ink-cobalt-soft/45 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ListChecks size={18} weight="bold" className="shrink-0 text-ink-cobalt" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-ink-charcoal">
              Lịch chụp khung tự động hôm nay ({formatVnDateFull(TODAY)})
            </h2>
            {realtimeSync.datasetVersion && (
              <span className="rounded-[2px] border border-ink-cobalt/20 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt">
                API v{realtimeSync.datasetVersion}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Hệ thống tự xếp ưu tiên: <strong>Khẩn / Quá hạn → Bản Chốt → Book → Mẫu</strong>, gom theo máy và chia tải{' '}
            <strong className="font-mono text-ink-charcoal">Ca 1: {ca1Frames} khung</strong> ·{' '}
            <strong className="font-mono text-ink-charcoal">Ca 2: {ca2Frames} khung</strong>{' '}
            (tổng <strong className="font-mono text-ink-cobalt">{ca1Frames + ca2Frames}/{todayCap}</strong>, đã xong{' '}
            <strong className="font-mono text-emerald-800">{doneTodayFrames}</strong>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={realtimeSync.loading}
            onClick={() => void triggerRealtimeSync()}
            title="Cập nhật mới nhất từ API khung-can-chup"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] border border-ink-border bg-white px-2.5 text-xs font-semibold text-ink-charcoal hover:bg-ink-well disabled:opacity-50"
          >
            <ArrowsClockwise size={14} className={realtimeSync.loading ? 'animate-spin' : ''} aria-hidden="true" />
            Làm mới API
          </button>

          {canSchedule && nextAutoPlan.assignments.length > 0 && (
            <button
              type="button"
              onClick={handleAutoScheduleRemaining}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] bg-ink-cobalt px-3 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
            >
              <CalendarCheck size={15} weight="bold" aria-hidden="true" />
              Tự động xếp thêm ({nextAutoPlan.assignments.length} phiếu)
            </button>
          )}
        </div>
      </div>

      {/* Shift Filter Strip */}
      <div className="flex flex-col gap-2 border-b border-ink-border bg-ink-paper/70 px-3 py-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
        <div className="grid w-full grid-cols-3 rounded-[2px] border border-ink-border bg-white p-0.5 font-semibold sm:inline-flex sm:w-auto">
          {(
            [
              { id: 'ALL', label: `Cả ngày (${todayPlanned.length})` },
              { id: 'CA_1', label: `Ca 1 (${ca1Items.length})` },
              { id: 'CA_2', label: `Ca 2 (${ca2Items.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setShiftFilter(tab.id)}
              className={`min-w-0 truncate rounded-[2px] px-1.5 py-1.5 text-center transition-colors sm:px-2.5 sm:py-1 ${
                shiftFilter === tab.id ? 'bg-ink-cobalt text-white' : 'text-zinc-700 hover:bg-ink-paper'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {nextAutoPlan.unassigned.length > 0 && (
          <span className="font-medium text-amber-900">
            Còn <strong className="font-mono">{nextAutoPlan.unassigned.length}</strong> khung chờ ngoài năng lực 5 ngày (cân nhắc tăng ca).
          </span>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900"
        >
          {feedback}
        </div>
      )}

      {filteredToday.length === 0 ? (
        <div className="px-4 py-5 text-center text-xs text-ink-muted">
          {realtimeSync.loading
            ? 'Đang tải và tự động xếp lịch từ API khung-can-chup...'
            : realtimeSync.error
              ? realtimeSync.error
              : 'Chưa có khung nào trong ca này.'}
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) - Grouped by Style Code */}
          <div className="divide-y divide-zinc-200 md:hidden">
            {visibleRows.map((g) => {
              const tier = getPrepTierLabel(g.minPriority);
              const shiftLabel = g.shift === 'CA_2' ? 'Ca 2' : 'Ca 1';
              const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
              return (
                <div
                  key={g.key}
                  className={`space-y-1.5 p-3 border-l-2 ${
                    allDone
                      ? 'border-l-emerald-600 bg-emerald-50/35'
                      : g.minPriority === 0
                        ? 'border-l-red-700 bg-red-50/30'
                        : 'border-l-ink-cobalt'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`shrink-0 rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          shiftLabel === 'Ca 1' ? 'bg-ink-cobalt text-white' : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {shiftLabel}
                      </span>
                      {g.minPriority === 0 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                        </span>
                      )}
                      <span className="truncate font-mono text-xs font-bold text-ink-charcoal">{g.styleCode}</span>
                      <span className="shrink-0 rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-cobalt tabular-nums">
                        {g.totalFrames} khung
                      </span>
                    </div>
                    {allDone ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-[2px] bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                        <CheckCircle size={11} weight="fill" aria-hidden="true" /> Xong
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-[2px] bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                        {tier}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {g.items.slice(0, 4).map((item) => (
                      <span
                        key={item.id}
                        className={`max-w-full truncate rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          item.status === 'DA_XONG'
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-ink-well text-ink-cobalt'
                        }`}
                      >
                        {item.status === 'DA_XONG' ? '✓ ' : ''}
                        {item.groupSize}
                      </span>
                    ))}
                    {g.items.length > 4 && (
                      <span className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
                        +{g.items.length - 4} khung
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span className="truncate">
                      {g.customer} · {g.machines.join(', ')}
                    </span>
                    <span className="shrink-0 font-mono text-[11px]">{formatVnDateFull(g.earliestNeededDate)}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (md+) - Grouped by Style Code */}
          <div className="hidden md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs sm:text-sm">
              <colgroup>
                <col className="w-[8%]" />
                <col className="w-[22%]" />
                <col className="w-[34%]" />
                <col className="w-[18%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                  <th className="px-3 py-2.5">Ca</th>
                  <th className="px-3 py-2.5">Mã hàng (REF)</th>
                  <th className="px-3 py-2.5">Các khung rập cần chụp</th>
                  <th className="px-3 py-2.5">Máy / Khách</th>
                  <th className="px-3 py-2.5 text-right">Ưu tiên &amp; trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {visibleRows.map((g) => {
                  const tier = getPrepTierLabel(g.minPriority);
                  const shiftLabel = g.shift === 'CA_2' ? 'Ca 2' : 'Ca 1';
                  const allDone = g.doneFrames >= g.totalFrames && g.totalFrames > 0;
                  return (
                    <tr
                      key={g.key}
                      className={
                        allDone
                          ? 'bg-emerald-50/35'
                          : g.minPriority === 0
                            ? 'bg-red-50/35'
                            : 'hover:bg-ink-paper/50'
                      }
                    >
                      <td className="px-3 py-2.5 align-middle">
                        <span
                          className={`inline-block rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-bold ${
                            shiftLabel === 'Ca 1'
                              ? 'bg-ink-cobalt text-white'
                              : 'bg-sky-100 text-sky-900'
                          }`}
                        >
                          {shiftLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {g.minPriority === 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                            </span>
                          )}
                          <span className="font-mono font-bold text-ink-charcoal">{g.styleCode}</span>
                          <span className="rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-cobalt tabular-nums">
                            {g.totalFrames} khung
                          </span>
                        </div>
                        <div title={g.artworkCode} className="mt-0.5 truncate text-xs text-ink-muted">
                          {g.artworkCode}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-wrap gap-1">
                          {g.items.slice(0, 5).map((item) => (
                            <span
                              key={item.id}
                              title={`${item.groupSize} (${item.framesCount} khung)`}
                              className={`max-w-full truncate rounded-[2px] px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                                item.status === 'DA_XONG'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-ink-well text-ink-cobalt'
                              }`}
                            >
                              {item.status === 'DA_XONG' ? '✓ ' : ''}
                              {item.groupSize}
                            </span>
                          ))}
                          {g.items.length > 5 && (
                            <span className="rounded-[2px] border border-ink-border bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-muted">
                              +{g.items.length - 5} khung
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="truncate font-semibold text-zinc-800">{g.machines.join(', ')}</div>
                        <div className="truncate text-xs text-ink-muted">{g.customer}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-middle">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <span
                            className={`inline-block rounded-[2px] px-1.5 py-0.5 text-[11px] font-semibold ${
                              g.minPriority === 0
                                ? 'bg-red-100 text-red-800'
                                : g.minPriority === 1
                                  ? 'bg-ink-cobalt-soft text-ink-cobalt'
                                  : g.minPriority === 2
                                    ? 'bg-amber-100 text-amber-950'
                                    : 'bg-zinc-100 text-zinc-800'
                            }`}
                          >
                            {tier}
                          </span>
                          {allDone ? (
                            <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                              <CheckCircle size={12} weight="fill" aria-hidden="true" /> Xong
                            </span>
                          ) : g.doneFrames > 0 ? (
                            <span className="inline-block rounded-[2px] bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-950">
                              {g.doneFrames}/{g.totalFrames}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                          {formatVnDateFull(g.earliestNeededDate)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {(groupedToday.length > 6 || onOpenSchedule) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-border bg-ink-paper/60 px-3 py-2 text-xs sm:px-4">
              {groupedToday.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 font-semibold text-ink-cobalt hover:underline"
                >
                  {expanded ? (
                    <>
                      <CaretUp size={13} aria-hidden="true" /> Thu gọn danh sách
                    </>
                  ) : (
                    <>
                      <CaretDown size={13} aria-hidden="true" /> Xem đủ {groupedToday.length} mã hàng ({filteredToday.length} khung)
                    </>
                  )}
                </button>
              ) : (
                <span className="text-ink-muted">
                  Đang hiển thị {groupedToday.length} mã hàng ({filteredToday.length} khung hôm nay)
                </span>
              )}
              {onOpenSchedule && (
                <button
                  type="button"
                  onClick={onOpenSchedule}
                  className="font-semibold text-ink-cobalt hover:underline"
                >
                  Mở Bảng kế hoạch chi tiết →
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
