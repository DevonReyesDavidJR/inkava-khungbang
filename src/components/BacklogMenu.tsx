import type { ReactNode } from 'react';
import { CaretDown, ClockCounterClockwise } from '@phosphor-icons/react';
import type { StyleRequestGroup } from '../utils/scheduleGrouping';

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-accent';

/** Hàng tồn chưa chụp: đóng sẵn, bấm để mở; danh sách cuộn bên trong nên không đẩy dài trang. Dòng mã giống danh sách ngày. */
export function BacklogMenu({ groups, filtered, open, onToggle, children }: {
  groups: StyleRequestGroup[];
  filtered: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  if (groups.length === 0 && !filtered) return null;
  const frames = groups.reduce((n, g) => n + Math.max(0, g.totalFrames - g.doneFrames), 0);
  return (
    <section aria-label="Hàng tồn chưa chụp" className="min-w-0 overflow-hidden rounded-xl border border-ink-border bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="backlog-list"
        onClick={onToggle}
        className={`flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left transition-colors hover:bg-ink-paper ${focus}`}
      >
        <ClockCounterClockwise size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="text-sm font-semibold text-ink-charcoal">Tồn chưa chụp</span>
        <span className="min-w-0 flex-1 text-xs tabular-nums text-ink-muted">{groups.length} mã, {frames} khung</span>
        <span className="hidden text-xs text-ink-muted sm:inline">{open ? 'Thu gọn' : 'Xem danh sách'}</span>
        <CaretDown size={14} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id="backlog-list" className="border-t border-ink-border">
          <div tabIndex={0} role="group" aria-label="Danh sách hàng tồn" className={`max-h-[70vh] overflow-y-auto overscroll-contain ${focus}`}>
            {groups.length === 0 ? <p className="px-4 py-6 text-center text-sm text-ink-muted">Không có mã tồn nào khớp bộ lọc.</p> : children}
          </div>
          <p className="border-t border-ink-border px-4 py-2 text-xs text-ink-muted">
            Bấm mã hàng để xem chi tiết khung. Hàng tồn không tính vào tải trong ngày; mã Kế hoạch không còn xếp được giữ 1 tháng kể từ ngày cần.
          </p>
        </div>
      )}
    </section>
  );
}
