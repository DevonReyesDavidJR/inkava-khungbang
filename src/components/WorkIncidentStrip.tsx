import { useState } from 'react';
import { incidentMoreAction, type WorkIncident, type WorkIncidentId } from '../utils/workIncidents';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent';
const COLS = ['', 'sm:grid-cols-1', 'sm:grid-cols-2', 'sm:grid-cols-3'];

/** Dải việc phát sinh trên đầu Kế hoạch chụp: chỉ hiện ô có việc, không có việc thì ẩn cả dải. */
export function WorkIncidentStrip({ incidents, canOpenDisposal, onNavigate }: {
  incidents: WorkIncident[];
  canOpenDisposal: boolean;
  onNavigate: () => void; // sang Duyệt hủy khung
}) {
  const [openId, setOpenId] = useState<WorkIncidentId | null>(null);
  const [expanded, setExpanded] = useState(false);
  const shown = incidents.filter((b) => b.list.length > 0);
  if (shown.length === 0) return null;
  const open = shown.find((b) => b.id === openId);
  const action = open ? incidentMoreAction(open, canOpenDisposal) : null;

  return (
    <section aria-label="Việc phát sinh" className="flex flex-col gap-2">
      <div className={`grid divide-y divide-ink-border overflow-hidden rounded-xl border border-ink-border bg-white sm:divide-x sm:divide-y-0 ${COLS[shown.length]}`}>
        {shown.map((b) => {
          const active = openId === b.id;
          return (
            <button
              key={b.id}
              type="button"
              aria-expanded={active}
              onClick={() => { setOpenId(active ? null : b.id); setExpanded(false); }}
              className={`flex min-h-11 items-center justify-between gap-3 px-4 text-left text-sm transition-colors ${focus} ${active ? 'bg-ink-well' : 'hover:bg-ink-well/60'}`}
            >
              <span className="font-medium text-ink-charcoal">{b.title}</span>
              <span className="font-semibold tabular-nums text-amber-900">{b.list.length}</span>
            </button>
          );
        })}
      </div>
      {open && (
        <div className="rounded-xl border border-ink-border bg-white px-4 py-3">
          <ul className="divide-y divide-ink-border text-sm text-ink-charcoal">
            {(expanded ? open.list : open.list.slice(0, 10)).map((t, idx) => <li key={idx} className="py-2">{t}</li>)}
          </ul>
          {((action === 'expand' && !expanded) || action === 'navigate') && (
            <button
              type="button"
              onClick={() => (action === 'expand' ? setExpanded(true) : onNavigate())}
              className={`mt-1 min-h-9 text-sm font-medium text-ink-accent hover:underline underline-offset-2 ${focus}`}
            >
              {action === 'expand' ? `Xem đủ ${open.list.length} mục` : 'Mở Duyệt hủy khung'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
