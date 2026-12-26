import { useState } from 'react';
import { formatVnDateFull } from '../data/seedData';
import type { ErrorReport } from '../types/khungban';
import { errorReportText, openErrorReports } from '../utils/errorReports';

const btn = 'inline-flex min-h-11 items-center justify-center rounded-lg px-3.5 text-xs font-medium transition-colors sm:min-h-9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent';

/** Danh sách lỗi đã báo: chưa sửa ở trên, đã sửa trong 1 tháng gấp lại bên dưới. */
export function ErrorReportList({ reports, canResolve, hasCode, onResolve, onGoToCode }: {
  reports: ErrorReport[];
  canResolve: boolean;
  hasCode: (ref: string) => boolean;
  onResolve: (id: string, done: boolean) => void;
  onGoToCode: (ref: string) => void;
}) {
  const [showDone, setShowDone] = useState(false);
  const open = openErrorReports(reports);
  const done = reports.filter((r) => r.resolvedDay);
  const row = (r: ErrorReport) => (
    <li key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1 break-words">
        <p className="text-sm text-ink-charcoal">
          <strong className="mr-2 text-base font-semibold">{r.refs.join(', ') || `Ngày ${formatVnDateFull(r.day)}`}</strong>
          {errorReportText(r)}
        </p>
        {r.note && <p className="text-sm text-ink-charcoal">{r.note}</p>}
        <p className="text-xs text-ink-muted">
          {r.scope === 'DAY' ? 'Kế hoạch ngày' : 'Ngày'} {formatVnDateFull(r.day)}. {r.reportedBy} báo lúc {r.reportedAt}.
          {r.resolvedDay && ` ${r.resolvedBy} bấm đã sửa lúc ${r.resolvedAt}.`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        {!r.resolvedDay && r.refs.filter(hasCode).slice(0, 3).map((ref) => (
          <button key={ref} type="button" onClick={() => onGoToCode(ref)} className={`${btn} border border-ink-border bg-white text-ink-charcoal hover:bg-ink-well`}>
            Tới {r.refs.length > 1 ? ref : 'mã'}
          </button>
        ))}
        {canResolve && (
          <button
            type="button"
            aria-label={`${r.resolvedDay ? 'Mở lại' : 'Đã sửa'} lỗi ${r.refs.join(', ') || formatVnDateFull(r.day)}`}
            onClick={() => onResolve(r.id, !r.resolvedDay)}
            className={`${btn} ${r.resolvedDay ? 'border border-ink-border bg-white text-ink-charcoal hover:bg-ink-well' : 'bg-ink-accent text-white hover:bg-ink-accent-hover'}`}
          >
            {r.resolvedDay ? 'Mở lại' : 'Đã sửa'}
          </button>
        )}
      </div>
    </li>
  );
  return (
    <div className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <p className="bg-ink-well px-4 py-2 text-xs font-semibold text-ink-charcoal">Lỗi chưa sửa ({open.length})</p>
      {open.length > 0
        ? <ul className="divide-y divide-ink-border">{open.map(row)}</ul>
        : <p className="px-4 py-4 text-sm text-ink-muted">Các lỗi đã báo đều đã sửa.</p>}
      {done.length > 0 && (
        <>
          <button type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} className="min-h-11 w-full border-t border-ink-border px-4 text-left text-sm font-medium text-ink-charcoal hover:bg-ink-paper">
            {showDone ? 'Ẩn' : 'Xem'} {done.length} lỗi đã sửa trong 1 tháng
          </button>
          {showDone && <ul className="divide-y divide-ink-border border-t border-ink-border">{done.map(row)}</ul>}
        </>
      )}
    </div>
  );
}
