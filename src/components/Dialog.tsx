import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CalendarBlank, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../motion/motionTokens';
import { isSpareFrame, parseFrameLabel, type FrameSpec } from '../services/kehoachApi';

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:border-slate-300 disabled:bg-slate-300 disabled:text-slate-700';
/** Mã đã chụp nhưng thuộc kế hoạch tuần sau. */
export const NextWeekTag = () => <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-blue-700 px-2 py-0.5 align-middle text-xs font-semibold text-white"><CalendarBlank size={12} weight="fill" aria-hidden="true" /> Tuần sau</span>;

export const dialogBtn = {
  primary: `${btn} border border-ink-accent bg-ink-accent text-white hover:bg-ink-accent-hover`,
  secondary: `${btn} border border-ink-border bg-white text-ink-charcoal hover:bg-ink-well`,
  danger: `${btn} border border-red-700 bg-red-700 text-white hover:bg-red-800`,
  link: 'inline-flex min-h-11 items-center text-sm font-semibold text-ink-charcoal underline underline-offset-4 disabled:opacity-50',
};
export const dialogInput = 'h-11 w-full rounded-lg border border-slate-400 bg-white px-3 text-sm font-normal text-ink-charcoal disabled:bg-slate-100';
export const dialogCheckbox = 'size-5 shrink-0 accent-ink-accent';

const WIDTH = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-6xl' };

/** Khuôn chung của mọi hộp thoại: tiêu đề và nút đóng, phần giữa cuộn, hàng nút luôn thấy. Mở khi được dựng, đóng khi bị gỡ. */
export function Dialog({ title, subtitle, onClose, width = 'md', alert = false, footer, children }: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  width?: keyof typeof WIDTH;
  /** Hộp hỏi lại trước khi xóa: bấm ra ngoài không đóng. */
  alert?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const id = useId();
  useFocusTrap(true, ref, onClose);

  return createPortal(
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (!alert && e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={ref}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={id}
        aria-describedby={alert ? `${id}-body` : undefined}
        className={`ink-modal-in flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-xl ${WIDTH[width]}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 px-4 pb-4 pt-5 sm:px-5">
          <div className="min-w-0">
            <h2 id={id} className="break-words text-xl font-semibold text-ink-charcoal">{title}</h2>
            {subtitle && <p className="mt-1 break-words text-sm text-ink-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Đóng (Esc)"
            title="Đóng (Esc)"
            onClick={onClose}
            className="-mr-2.5 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div id={`${id}-body`} className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-border px-4 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-5">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

/** Nhóm nút chọn một. Không có `labels` thì hiện chính giá trị. */
export function DialogChoices<T extends string>({ legend, options, labels, value, onChange }: {
  legend: string;
  options: T[];
  labels?: Record<T, string>;
  value: T | undefined;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink-charcoal">{legend}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`min-h-11 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${(labels?.[o] ?? o).length > 30 ? 'col-span-full' : ''} ${
              value === o ? 'border-ink-accent bg-ink-accent text-white' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
            }`}
          >
            {labels ? labels[o] : o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const SPEC_COLUMNS: Array<{ key: Exclude<keyof FrameSpec, 'head' | 'ink'>; label: string }> = [
  { key: 'film', label: 'Bảng film' },
  { key: 'mesh', label: 'Lụa' },
  { key: 'dp', label: 'Khung DP' },
  { key: 'standard', label: 'Tiêu chuẩn chụp' },
  { key: 'thickness', label: 'Độ dày' },
  { key: 'strokes', label: 'Số lần gạt' },
  { key: 'prints', label: 'Số lần in' },
  { key: 'copy', label: 'Khung thứ' },
];
const SPEC_GRID = 'lg:grid lg:grid-cols-[minmax(0,2.2fr)_minmax(0,.8fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,.7fr)] lg:gap-x-3';

/** Hàng tên cột của bảng chi tiết khung; màn hình nhỏ thì mỗi thông số tự mang tên. */
export function FrameSpecHeader() {
  return (
    <div aria-hidden="true" className="hidden items-center gap-3 border-b border-ink-border px-5 py-2 text-xs font-medium text-ink-muted lg:flex">
      <span className="w-5 shrink-0" />
      <span className={`min-w-0 flex-1 ${SPEC_GRID}`}>
        <span>Code mực</span>
        {SPEC_COLUMNS.map((c) => <span key={c.key}>{c.label}</span>)}
      </span>
      <span className="w-16 shrink-0" />
    </div>
  );
}

const SpareTag = () => <span className="ml-2 inline-block whitespace-nowrap rounded-md bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-900 ring-1 ring-inset ring-sky-200">Dự phòng</span>;

/** Chi tiết một khung như tài liệu kỹ thuật. table: xếp thẳng cột với FrameSpecHeader trên màn hình rộng. */
export function FrameLabel({ label, table = false, note }: { label: string; table?: boolean; note?: string }) {
  const spec = parseFrameLabel(label);
  if (!spec) return <span className="min-w-0 flex-1 break-words text-sm font-medium text-ink-charcoal">{label}{isSpareFrame(label) && <SpareTag />}</span>;
  return (
    <span className={`min-w-0 flex-1 break-words text-sm ${table ? SPEC_GRID : ''}`}>
      <span className="block font-medium text-ink-charcoal">
        {spec.ink || 'Chưa có code mực'}
        {isSpareFrame(label) && <SpareTag />}
        {note && <span className="block text-xs font-normal text-ink-muted">{note}</span>}
      </span>
      {!table && spec.head && <span className="block text-xs text-ink-muted">{spec.head}</span>}
      {SPEC_COLUMNS.filter((c) => table || spec[c.key]).map((c) => (
        <span key={c.key} className={`text-ink-charcoal ${spec[c.key] ? 'mr-4 inline-block text-xs' : 'hidden'} ${table ? 'lg:mr-0 lg:block lg:text-sm' : ''}`}>
          <span className={`text-ink-muted ${table ? 'lg:sr-only' : ''}`}>{c.label} </span>
          {spec[c.key] || '-'}
        </span>
      ))}
    </span>
  );
}
