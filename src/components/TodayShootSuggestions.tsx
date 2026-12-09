import React, { useMemo, useState } from 'react';
import {
  Lightning,
  ListChecks,
  CalendarCheck,
  ArrowsClockwise,
  CaretDown,
  CaretUp,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { getPermissions } from '../auth/permissions';
import type { ShiftType } from '../types/khungban';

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
    scheduleRequest,
    applySuggestedSchedule,
  } = useKhungBan();

  const perms = getPermissions(currentRole);
  const canSchedule = perms.canSchedulePrep;

  const [expanded, setExpanded] = useState(false);
  const [shift, setShift] = useState<ShiftType>('CA_1');
  const [feedback, setFeedback] = useState<string | null>(null);

  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const remainingToday = Math.max(0, todaySummary?.under ?? 50);

  const { dueTodayAll, recommendedToday, chotCount, bookCount } = useMemo(() => {
    const waiting = requests
      .filter((r) => !r.orderCancelled && r.status === 'CHO_XEP')
      .sort((a, b) => {
        if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
        const aChot = a.note?.startsWith('Bản Chốt') ? 0 : 1;
        const bChot = b.note?.startsWith('Bản Chốt') ? 0 : 1;
        return (
          a.neededDate.localeCompare(b.neededDate) ||
          aChot - bChot ||
          a.groupSize.localeCompare(b.groupSize)
        );
      });

    const dueToday = waiting.filter((r) => r.neededDate <= TODAY);
    // Pick frames due today first; if capacity remains, pull earliest upcoming frames
    const recommended: typeof waiting = [];
    let usedFrames = 0;
    const budget = remainingToday > 0 ? remainingToday : todaySummary?.capacity ?? 50;

    for (const req of waiting) {
      if (usedFrames + req.framesCount > budget && recommended.length > 0) break;
      if (req.neededDate <= TODAY || usedFrames < budget) {
        recommended.push(req);
        usedFrames += req.framesCount;
      }
      if (usedFrames >= budget) break;
    }

    const chot = dueToday.filter((r) => r.note?.startsWith('Bản Chốt') || r.urgent).length;
    const book = dueToday.length - chot;

    return {
      dueTodayAll: dueToday,
      recommendedToday: recommended,
      chotCount: chot,
      bookCount: book,
    };
  }, [requests, remainingToday, todaySummary?.capacity]);

  const recommendedFramesTotal = recommendedToday.reduce((s, r) => s + r.framesCount, 0);
  const visibleRows = expanded ? recommendedToday : recommendedToday.slice(0, 6);

  const handleApplyTodayBatch = () => {
    if (!canSchedule || recommendedToday.length === 0) return;
    const assignments = recommendedToday.map((r) => ({
      requestId: r.id,
      date: TODAY,
    }));
    const ok = applySuggestedSchedule(assignments, shift);
    if (ok) {
      setFeedback(
        `Đã xếp ${recommendedToday.length} phiếu (${recommendedFramesTotal} khung) vào hôm nay (${shift === 'CA_1' ? 'Ca 1' : 'Ca 2'}).`
      );
    }
  };

  return (
    <section className="ink-card-lift rounded-[2px] border border-ink-cobalt/35 bg-white">
      <div className="flex flex-col gap-3 border-b border-ink-border bg-ink-cobalt-soft/45 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ListChecks size={18} weight="bold" className="shrink-0 text-ink-cobalt" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-ink-charcoal">
              Đề xuất hôm nay cần chụp khung gì ({formatVnDateFull(TODAY)})
            </h2>
            {realtimeSync.datasetVersion && (
              <span className="rounded-[2px] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt border border-ink-cobalt/20">
                API v{realtimeSync.datasetVersion}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            {dueTodayAll.length > 0 ? (
              <>
                Có <strong className="font-mono text-ink-charcoal">{dueTodayAll.length}</strong> khung cần chụp cho hôm nay
                {' '}({chotCount} Bản Chốt/khẩn · {bookCount} Book) - hệ thống đề xuất xếp{' '}
                <strong className="font-mono text-ink-cobalt">{recommendedFramesTotal} khung</strong> theo năng lực còn trống ({remainingToday}/{todaySummary?.capacity ?? 50} khung).
              </>
            ) : (
              <>
                {realtimeSync.loading
                  ? 'Đang tải danh sách khung cần chụp từ API Kế hoạch...'
                  : 'Chưa có khung nào cần chụp gấp cho hôm nay.'}
              </>
            )}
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

          {canSchedule && recommendedToday.length > 0 && (
            <>
              <select
                aria-label="Chọn ca áp dụng đề xuất hôm nay"
                value={shift}
                onChange={(e) => setShift(e.target.value as ShiftType)}
                className="h-9 rounded-[2px] border border-ink-border bg-white px-2 text-xs font-semibold text-ink-charcoal"
              >
                <option value="CA_1">Ca 1</option>
                <option value="CA_2">Ca 2</option>
              </select>
              <button
                type="button"
                onClick={handleApplyTodayBatch}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] bg-ink-cobalt px-3 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
              >
                <CalendarCheck size={15} weight="bold" aria-hidden="true" />
                Xếp đề xuất hôm nay ({recommendedFramesTotal} khung)
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900"
        >
          {feedback}
        </div>
      )}

      {recommendedToday.length === 0 ? (
        <div className="px-4 py-5 text-center text-xs text-ink-muted">
          {realtimeSync.error
            ? realtimeSync.error
            : 'Tất cả khung cần chụp cho hôm nay đã được xếp lịch hoặc đã hoàn tất.'}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                  <th className="px-4 py-2.5 whitespace-nowrap">Mã khung cần chụp</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Mã hàng (REF) &amp; Hình in</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Máy / Khách hàng</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Nguồn &amp; Hạn cần</th>
                  {canSchedule && <th className="px-4 py-2.5 text-right whitespace-nowrap">Xếp hôm nay</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {visibleRows.map((r) => {
                  const isChot = r.note?.startsWith('Bản Chốt');
                  return (
                    <tr key={r.id} className={r.urgent ? 'bg-red-50/35' : 'hover:bg-ink-paper/50'}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {r.urgent && (
                            <span className="inline-flex items-center gap-0.5 rounded-[2px] bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Lightning size={10} weight="fill" aria-hidden="true" /> Khẩn
                            </span>
                          )}
                          <span className="font-mono font-bold text-ink-cobalt">{r.groupSize}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold text-ink-charcoal">{r.styleCode}</div>
                        <div className="max-w-[240px] truncate text-xs text-ink-muted">{r.artworkCode}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-zinc-800">{r.machine}</div>
                        <div className="text-xs text-ink-muted">{r.customer}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-[2px] px-1.5 py-0.5 text-[11px] font-semibold ${
                            isChot
                              ? 'bg-ink-cobalt text-white'
                              : 'bg-amber-100 text-amber-950'
                          }`}
                        >
                          {isChot ? 'Bản Chốt' : 'Book'}
                        </span>
                        <span className="ml-2 font-mono text-xs font-semibold text-ink-charcoal">
                          {r.neededDate}
                        </span>
                      </td>
                      {canSchedule && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => scheduleRequest(r.id, TODAY, shift)}
                            className="rounded-[2px] border border-ink-cobalt bg-white px-2.5 py-1 text-xs font-semibold text-ink-cobalt hover:bg-ink-cobalt hover:text-white transition-colors"
                          >
                            Xếp {shift === 'CA_1' ? 'Ca 1' : 'Ca 2'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {(recommendedToday.length > 6 || onOpenSchedule) && (
            <div className="flex items-center justify-between border-t border-ink-border bg-ink-paper/60 px-4 py-2 text-xs">
              {recommendedToday.length > 6 ? (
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
                      <CaretDown size={13} aria-hidden="true" /> Xem đủ {recommendedToday.length} khung đề xuất hôm nay
                    </>
                  )}
                </button>
              ) : (
                <span className="text-ink-muted">Đang hiển thị toàn bộ {recommendedToday.length} khung đề xuất hôm nay</span>
              )}
              {onOpenSchedule && (
                <button
                  type="button"
                  onClick={onOpenSchedule}
                  className="font-semibold text-ink-cobalt hover:underline"
                >
                  Mở toàn bộ Bảng kế hoạch →
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
