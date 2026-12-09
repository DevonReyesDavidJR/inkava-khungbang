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
import { formatVnDateFull, getMachineTechnology, TODAY } from '../data/seedData';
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
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);

  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const todayCap = todaySummary?.capacity ?? 50;

  // Frames scheduled for TODAY (full day, no shift split)
  const todayPlanned = useMemo(() => {
    return requests
      .filter((r) => !r.orderCancelled && r.status !== 'CHO_XEP' && r.plannedDate === TODAY)
      .sort((a, b) => {
        const pA = getPrepPriority(a, TODAY);
        const pB = getPrepPriority(b, TODAY);
        return pA - pB || (a.machine || '').localeCompare(b.machine || '') || a.styleCode.localeCompare(b.styleCode);
      });
  }, [requests]);

  // Any remaining waiting requests that can still fit in the 5-day horizon
  const nextAutoPlan = useMemo(
    () => suggestPrepSchedule(requests, dayLoadSummaries, TODAY),
    [requests, dayLoadSummaries]
  );

  const totalTodayFrames = todayPlanned.reduce((s, r) => s + r.framesCount, 0);
  const doneTodayFrames = todayPlanned.reduce(
    (s, r) => s + (r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0)),
    0
  );
  const todayProgressPct =
    totalTodayFrames > 0 ? Math.round((doneTodayFrames / totalTodayFrames) * 100) : 0;

  const styleTechMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const r of todayPlanned) {
      const set = map.get(r.styleCode) ?? new Set<string>();
      set.add(getMachineTechnology(r.machine));
      map.set(r.styleCode, set);
    }
    return map;
  }, [todayPlanned]);

  const todayTechOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of todayPlanned) {
      const tech = getMachineTechnology(r.machine);
      map.set(tech, (map.get(tech) ?? 0) + r.framesCount);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [todayPlanned]);

  const filteredToday = useMemo(
    () =>
      techFilter === 'ALL'
        ? todayPlanned
        : todayPlanned.filter((r) => getMachineTechnology(r.machine) === techFilter),
    [todayPlanned, techFilter]
  );

  const groupedToday = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        styleCode: string;
        machineTech: string;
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
      const tech = getMachineTechnology(r.machine);
      const key = `${tech}::${r.styleCode}`;
      const p = getPrepPriority(r, TODAY);
      const doneCount = r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          styleCode: r.styleCode,
          machineTech: tech,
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
        `Hệ thống đã tự động xếp thêm ${nextAutoPlan.assignments.length} phiếu vào lịch 5 ngày.`
      );
    }
  };

  return (
    <section className="ink-card-lift min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <div className="flex flex-col gap-3 border-b border-ink-border bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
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
            Hôm nay cần chụp{' '}
            <strong className="font-mono text-ink-cobalt">{totalTodayFrames}/{todayCap} khung</strong> · Tiến độ{' '}
            <strong className="font-mono text-emerald-800">
              {doneTodayFrames}/{totalTodayFrames} khung ({todayProgressPct}%)
            </strong>
          </p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  todayProgressPct === 100 && totalTodayFrames > 0 ? 'bg-emerald-600' : 'bg-ink-cobalt'
                }`}
                style={{ width: `${todayProgressPct}%` }}
              />
            </div>
            <span className="shrink-0 font-mono text-[11px] font-bold text-ink-charcoal tabular-nums">
              {todayProgressPct}%
            </span>
          </div>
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

      {todayTechOptions.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-border bg-ink-paper/60 px-4 py-2 text-xs">
          <span className="font-semibold text-ink-muted mr-1">Công nghệ in:</span>
          <button
            type="button"
            onClick={() => setTechFilter('ALL')}
            className={`rounded-full border px-2.5 py-0.5 font-semibold transition-colors ${
              techFilter === 'ALL'
                ? 'border-ink-charcoal bg-ink-charcoal text-white'
                : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
            }`}
          >
            Tất cả ({totalTodayFrames})
          </button>
          {todayTechOptions.map(([tech, frames]) => (
            <button
              key={tech}
              type="button"
              onClick={() => setTechFilter((prev) => (prev === tech ? 'ALL' : tech))}
              className={`rounded-full border px-2.5 py-0.5 font-semibold transition-colors ${
                techFilter === tech
                  ? 'border-ink-cobalt bg-ink-cobalt text-white'
                  : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
              }`}
            >
              {tech} ({frames})
            </button>
          ))}
        </div>
      )}

      {nextAutoPlan.unassigned.length > 0 && (
        <div className="border-b border-ink-border bg-ink-paper/70 px-3 py-2 text-xs font-medium text-amber-900 sm:px-4">
          Còn <strong className="font-mono">{nextAutoPlan.unassigned.length}</strong> khung chờ ngoài năng lực 5 ngày (cân nhắc tăng ca).
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900"
        >
          {feedback}
        </div>
      )}

      {todayPlanned.length === 0 ? (
        <div className="px-4 py-5 text-center text-xs text-ink-muted">
          {realtimeSync.loading
            ? 'Đang tải và tự động xếp lịch từ API khung-can-chup...'
            : realtimeSync.error
              ? realtimeSync.error
              : 'Chưa có khung nào trong lịch hôm nay.'}
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) - Grouped by Style Code */}
          <div className="divide-y divide-zinc-200 md:hidden">
            {visibleRows.map((g) => {
              const tier = getPrepTierLabel(g.minPriority);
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
                      {g.minPriority === 0 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                        </span>
                      )}
                      <span className="truncate font-mono text-xs font-bold text-ink-charcoal">{g.styleCode}</span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {g.machineTech}
                      </span>
                      <span className="shrink-0 rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-cobalt tabular-nums">
                        {g.totalFrames} khung
                      </span>
                    </div>
                    {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                      <div className="inline-flex rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                        Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                      </div>
                    )}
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

          {/* Desktop Table (md+) - Grouped by Style Code, Full Day */}
          <div className="hidden md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs sm:text-sm">
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[38%]" />
                <col className="w-[20%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                  <th className="px-3 py-2.5">Mã hàng (REF)</th>
                  <th className="px-3 py-2.5">Các khung rập cần chụp</th>
                  <th className="px-3 py-2.5">Máy / Khách</th>
                  <th className="px-3 py-2.5 text-right">Ưu tiên &amp; trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {visibleRows.map((g) => {
                  const tier = getPrepTierLabel(g.minPriority);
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          {g.minPriority === 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                            </span>
                          )}
                          <span className="font-mono font-bold text-ink-charcoal">{g.styleCode}</span>
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {g.machineTech}
                          </span>
                          {(styleTechMap.get(g.styleCode)?.size ?? 0) > 1 && (
                            <span
                              title={`Mã ${g.styleCode} có ${styleTechMap.get(g.styleCode)?.size} công nghệ in: ${Array.from(styleTechMap.get(g.styleCode) ?? []).join(', ')}`}
                              className="rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-900"
                            >
                              Đa công nghệ: {Array.from(styleTechMap.get(g.styleCode) ?? []).join(' + ')}
                            </span>
                          )}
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
                      <CaretDown size={13} aria-hidden="true" /> Xem đủ {groupedToday.length} mã hàng ({todayPlanned.length} khung)
                    </>
                  )}
                </button>
              ) : (
                <span className="text-ink-muted">
                  Đang hiển thị {groupedToday.length} mã hàng ({todayPlanned.length} khung hôm nay)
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
