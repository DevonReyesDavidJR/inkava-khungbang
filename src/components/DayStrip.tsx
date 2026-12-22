import type { ReactNode } from 'react';

export interface DayStripItem {
  /** Ngày ISO, hoặc 'WEEK' cho ô "Cả tuần". */
  key: string;
  /** Dòng trên: "T2", "Hôm nay", "Cả tuần". */
  title: string;
  /** Dòng dưới tiêu đề: "21/12". */
  sub?: string;
  /** Dòng số ở đáy ô: "5 mã · 2 cần kiểm". */
  count: ReactNode;
  /** red: tồn ngày trước; amber: còn việc; neutral: không có gì cần làm. */
  tone?: 'red' | 'amber' | 'neutral';
  isToday?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  /** Nội dung phụ giữa ô (vd. chấm trạng thái từng mã). */
  extra?: ReactNode;
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** Tiêu đề và ngày cho một ngày ISO, theo cùng một cách ở mọi trang. */
export function dayTitle(iso: string, today: string): { title: string; sub: string } {
  return {
    title: iso === today ? 'Hôm nay' : WEEKDAY[new Date(`${iso}T00:00:00`).getDay()],
    sub: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`,
  };
}

const TONE = {
  red: 'bg-red-50/75 ring-1 ring-inset ring-red-200 text-red-900 enabled:hover:bg-red-50',
  amber: 'bg-amber-50/60 ring-1 ring-inset ring-amber-300 text-ink-charcoal enabled:hover:bg-amber-50',
  neutral: 'bg-ink-paper/60 ring-1 ring-inset ring-ink-border text-ink-charcoal enabled:hover:bg-ink-well',
};

/**
 * Thanh chọn ngày dùng chung cho Việc tuần này, Kiểm kho khung và Kế hoạch chụp.
 * Màn nhỏ cuộn ngang; từ sm mỗi ngày một cột bằng nhau.
 */
export function DayStrip({ items, selected, onSelect, label }: {
  items: DayStripItem[];
  selected: string | null;
  onSelect: (key: string) => void;
  label: string;
}) {
  return (
    <ol
      aria-label={label}
      className="chip-row items-stretch sm:grid sm:gap-2"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((d) => {
        const active = selected === d.key;
        return (
          <li key={d.key} className="min-w-[5.5rem] shrink-0 whitespace-normal sm:min-w-0">
            <button
              type="button"
              disabled={d.disabled}
              onClick={() => onSelect(d.key)}
              aria-pressed={active}
              aria-current={d.isToday ? 'date' : undefined}
              aria-label={d.ariaLabel}
              className={`flex h-full min-h-11 w-full flex-col gap-1.5 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent disabled:cursor-default ${
                active ? 'bg-ink-accent text-white shadow-xs' : TONE[d.tone ?? 'neutral']
              } ${!active && d.isToday ? 'ring-2 ring-ink-accent' : ''}`}
            >
              <span className="flex flex-wrap items-baseline justify-between gap-x-1 leading-tight">
                <span className="text-xs font-semibold">{d.title}</span>
                {d.sub && <span className={`text-xs tabular-nums ${active ? 'text-white/80' : 'text-ink-muted'}`}>{d.sub}</span>}
              </span>
              {d.extra}
              <span className={`text-xs tabular-nums ${active ? 'text-white/90' : ''}`}>{d.count}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
