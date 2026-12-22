import React from 'react';
import { ArrowsClockwise, ListChecks } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { TODAY } from '../data/seedData';

interface TodayShootSuggestionsProps {
  onOpenSchedule?: () => void;
}

/** Tiến độ chụp hôm nay trên Tổng quan. Danh sách chi tiết nằm ở màn Kế hoạch, không lặp lại ở đây. */
export const TodayShootSuggestions: React.FC<TodayShootSuggestionsProps> = ({ onOpenSchedule }) => {
  const { requests, realtimeSync, triggerRealtimeSync } = useKhungBan();

  const todayPlanned = requests.filter(
    (r) => !r.orderCancelled && !r.kehoachLate && r.status !== 'CHO_XEP' && r.plannedDate === TODAY
  );
  const total = todayPlanned.reduce((s, r) => s + r.framesCount, 0);
  const done = todayPlanned.reduce(
    (s, r) => s + (r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0)),
    0
  );
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const styles = new Set(todayPlanned.map((r) => r.styleCode)).size;

  return (
    <section className="min-w-0 rounded-xl border border-ink-border bg-white px-4 py-3.5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-charcoal sm:text-base">
          <ListChecks size={18} weight="bold" className="shrink-0 text-ink-cobalt" aria-hidden="true" />
          Chụp hôm nay
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={realtimeSync.loading}
            onClick={() => void triggerRealtimeSync()}
            title="Cập nhật mới nhất từ API Kế hoạch"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-2.5 text-xs font-medium text-ink-charcoal hover:bg-ink-well disabled:opacity-50"
          >
            <ArrowsClockwise size={14} className={realtimeSync.loading ? 'animate-spin' : ''} aria-hidden="true" />
            {realtimeSync.loading ? 'Đang làm mới...' : 'Làm mới'}
          </button>
          {onOpenSchedule && (
            <button
              type="button"
              onClick={onOpenSchedule}
              className="inline-flex min-h-9 items-center rounded-lg bg-ink-cobalt px-3 text-xs font-medium text-white hover:bg-ink-cobalt-hover"
            >
              Mở Kế hoạch
            </button>
          )}
        </div>
      </div>

      {total === 0 ? (
        <p className="mt-2 text-xs text-ink-muted">
          {realtimeSync.loading ? 'Đang tải từ API Kế hoạch…' : realtimeSync.error || 'Hôm nay chưa có khung nào trong lịch.'}
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-muted">
            <strong className="tabular-nums text-ink-charcoal">{done}/{total} khung</strong> đã chụp · {styles} mã hàng
          </p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${pct === 100 ? 'bg-emerald-600' : 'bg-ink-cobalt'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums text-ink-charcoal">{pct}%</span>
          </div>
        </>
      )}
    </section>
  );
};
