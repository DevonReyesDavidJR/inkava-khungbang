import { useState, type ReactNode } from 'react';
import { CaretDown, Flask, Lightning, Recycle, WarningOctagon } from '@phosphor-icons/react';
import { formatVnDateShort } from '../data/seedData';
import { incidentMoreAction, type IncidentItem, type IncidentTag, type WorkIncident, type WorkIncidentId } from '../utils/workIncidents';
import { WORK_TYPE_TONE } from './StatusTile';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent';
const TAG = 'rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap';
const ALERT = 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200';
const TAGS: Record<IncidentTag, { label: string; tone: string }> = {
  TON: { label: 'Tồn ngày trước', tone: ALERT },
  KHAN: { label: 'Khẩn', tone: ALERT },
  DOT_XUAT: { label: 'Đột xuất', tone: 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200' },
  SX: { label: 'SX', tone: WORK_TYPE_TONE.SAN_XUAT.tag },
  MAU: { label: 'Mẫu', tone: WORK_TYPE_TONE.MAU.tag },
};
const LOOK: Record<WorkIncidentId | 'errors', { icon: typeof Lightning; iconClass: string; figure: string }> = {
  urgent: { icon: Lightning, iconClass: 'text-red-800', figure: 'text-red-800' },
  sample: { icon: Flask, iconClass: 'text-violet-700', figure: 'text-violet-800' },
  dispose: { icon: Recycle, iconClass: 'text-amber-800', figure: 'text-amber-900' },
  errors: { icon: WarningOctagon, iconClass: 'text-red-800', figure: 'text-red-800' },
};
const PAGE = 10;

/** Việc phát sinh trên đầu Kế hoạch chụp: mỗi loại một thẻ chỉ số; bấm thẻ mở danh sách mã. Không có việc thì ẩn. */
export function WorkIncidentStrip({ incidents, errors, canOpenDisposal, onOpenDisposal, onGoToCode }: {
  incidents: WorkIncident[];
  /** Thẻ "Lỗi chưa sửa" cùng hàng; panel là danh sách lỗi. */
  errors?: { count: number; summary: string[]; panel: ReactNode };
  canOpenDisposal: boolean;
  onOpenDisposal: () => void;
  onGoToCode: (item: IncidentItem) => void;
}) {
  const [openId, setOpenId] = useState<WorkIncidentId | 'errors' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const shown = incidents.filter((b) => b.items.length > 0);
  const cards = [
    ...shown.map((b) => ({ id: b.id, title: b.title, count: b.items.length, unit: `mã · ${b.frames} khung`, summary: b.summary })),
    ...(errors ? [{ id: 'errors' as const, title: 'Lỗi chưa sửa', count: errors.count, unit: 'lỗi', summary: errors.summary }] : []),
  ];
  if (cards.length === 0) return null;
  const open = shown.find((b) => b.id === openId);
  const action = open ? incidentMoreAction(open, canOpenDisposal) : null;
  const rows = open ? (expanded ? open.items : open.items.slice(0, PAGE)) : [];

  return (
    <section aria-label="Việc phát sinh" className="flex flex-col gap-3">
      <div className={`grid grid-cols-2 gap-2 sm:gap-3 ${cards.length === 3 ? 'lg:grid-cols-3' : cards.length === 4 ? 'lg:grid-cols-4' : ''}`}>
        {cards.map((b, i) => {
          const active = openId === b.id;
          const { icon: Icon, iconClass, figure } = LOOK[b.id];
          // Số thẻ lẻ: thẻ cuối trên điện thoại chiếm cả hàng.
          const span = cards.length % 2 === 1 && i === cards.length - 1 ? 'col-span-2 lg:col-span-1' : '';
          return (
            <button
              key={b.id}
              type="button"
              aria-expanded={active}
              onClick={() => { setOpenId(active ? null : b.id); setExpanded(false); }}
              className={`${span} flex min-w-0 flex-col rounded-xl border bg-white p-3 text-left shadow-2xs transition-colors hover:bg-ink-paper sm:p-4 ${focus} ${
                active ? 'border-ink-charcoal ring-1 ring-ink-charcoal' : 'border-ink-border'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-ink-muted">
                  <Icon size={16} weight={b.id === 'urgent' || b.id === 'errors' ? 'fill' : 'regular'} className={`shrink-0 ${iconClass}`} aria-hidden="true" />
                  {b.title}
                </span>
                <span className="hidden items-center gap-1 text-xs text-ink-muted sm:inline-flex">
                  {active ? 'Đang xem' : 'Xem danh sách'}
                  <CaretDown size={12} aria-hidden="true" className={`transition-transform ${active ? 'rotate-180' : ''}`} />
                </span>
              </span>
              <span className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
                <span className={`text-3xl font-semibold tabular-nums ${figure}`}>{b.count}</span>
                <span className="text-xs text-ink-muted">{b.unit}</span>
              </span>
              {b.summary.length > 0 && (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {b.summary.map((s) => (
                    <span key={s} className="rounded-md bg-ink-well px-2 py-0.5 text-xs text-ink-muted whitespace-nowrap">{s}</span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {openId === 'errors' && errors?.panel}

      {open && (
        <div className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
          <div className="flex items-center justify-between gap-3 bg-ink-well px-4 py-2 text-xs text-ink-muted">
            <span className="font-semibold text-ink-charcoal">{open.title} · {open.items.length} mã</span>
            {open.tab === 'schedule' && <span className="hidden sm:inline">Xếp theo ngày cần, mã tồn lên đầu</span>}
          </div>
          <ul className="divide-y divide-ink-border">
            {rows.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_6rem_7rem_auto] sm:items-center sm:gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.tags.map((t) => <span key={t} className={`${TAG} ${TAGS[t].tone}`}>{TAGS[t].label}</span>)}
                    <span className="text-base font-semibold text-ink-charcoal">{item.code}</span>
                  </div>
                  {item.meta && <div className="text-xs text-ink-muted break-words">{item.meta}</div>}
                </div>
                <div className="flex items-center justify-between gap-3 sm:contents">
                  <span className="text-sm">
                    <span className="font-semibold tabular-nums">{item.frames} khung</span>
                    {item.due && <span className={`sm:hidden ${item.late ? 'text-red-800' : 'text-ink-muted'}`}> · Cần {formatVnDateShort(item.due)}</span>}
                  </span>
                  <span className={`hidden text-xs sm:block ${item.late ? 'font-medium text-red-800' : 'text-ink-muted'}`}>
                    {item.due ? `Cần ${formatVnDateShort(item.due)}` : ''}
                  </span>
                  {open.tab === 'schedule' ? (
                    <button
                      type="button"
                      onClick={() => onGoToCode(item)}
                      className={`inline-flex min-h-11 items-center justify-center rounded-lg bg-ink-charcoal px-3.5 text-xs font-medium text-white transition-colors hover:bg-black sm:min-h-9 sm:justify-self-end ${focus}`}
                    >
                      Tới mã
                    </button>
                  ) : <span className="hidden sm:block" />}
                </div>
              </li>
            ))}
          </ul>
          {(open.items.length > PAGE || action === 'navigate') && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-border px-4 py-2 text-xs text-ink-muted">
              <span>Đang hiện {rows.length} / {open.items.length} mã</span>
              {action === 'expand' && !expanded && (
                <button type="button" onClick={() => setExpanded(true)} className={`min-h-9 text-sm font-medium text-ink-charcoal hover:underline underline-offset-2 ${focus}`}>
                  Xem đủ {open.items.length} mã
                </button>
              )}
              {action === 'navigate' && (
                <button type="button" onClick={onOpenDisposal} className={`min-h-9 text-sm font-medium text-ink-charcoal hover:underline underline-offset-2 ${focus}`}>
                  Mở Duyệt hủy khung
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
