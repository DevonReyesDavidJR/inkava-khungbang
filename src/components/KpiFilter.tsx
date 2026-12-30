import type { ReactNode } from 'react';

/** Ô số bấm để lọc, xếp liền nhau thành một dải; ô đang chọn nền đen. */
export function KpiFilter({ label, mark, value, unit, note, tone, active, onClick }: { label: string; mark?: string; value: ReactNode; unit?: string; note: string; tone: string; active: boolean; onClick: () => void }) {
  const sub = active ? 'text-white' : 'text-ink-muted';
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex flex-col items-start gap-1 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 ${active ? 'bg-ink-accent text-white focus-visible:outline-white' : 'bg-white hover:bg-ink-paper focus-visible:outline-ink-charcoal'}`}
    >
      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${sub}`}>
        {mark && <span className={`size-2 rounded-sm ${mark}`} aria-hidden="true" />}
        {label}
      </span>
      <span className={`text-3xl font-semibold tabular-nums ${active ? 'text-white' : tone}`}>
        {value} {unit && <span className={`text-sm font-medium ${sub}`}>{unit}</span>}
      </span>
      <span className={`text-xs tabular-nums ${sub}`}>{note}</span>
    </button>
  );
}
