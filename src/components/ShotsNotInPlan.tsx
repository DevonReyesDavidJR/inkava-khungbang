import { useEffect, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { lookupScreenRoomShotsOn } from '../services/screenRoomPlan';
import type { PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { shotsNotInPlan } from '../utils/screenRoomTick';

const POLL_MS = 60_000;

/** Mã đã tô xanh (đã chụp) trong file Phòng Bảng ngày `day` mà kế hoạch tuần này không có. */
export function ShotsNotInPlan({ day, requests }: { day: string; requests: PrepRequest[] }) {
  const [rows, setRows] = useState<ScreenRoomPlanRow[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    const load = () => lookupScreenRoomShotsOn(day, ctrl.signal).then((res) => setRows(res.rows)).catch(() => {});
    setRows([]);
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
    };
  }, [day]);

  const items = shotsNotInPlan(rows, requests, day);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="not-in-plan-title" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2">
        <h3 id="not-in-plan-title" className="text-sm font-semibold text-ink-charcoal">
          Đã chụp ngoài kế hoạch {day === TODAY ? 'hôm nay' : `ngày ${formatVnDateFull(day)}`}
          <span className="ml-2 text-xs font-normal text-ink-muted tabular-nums">{items.length} mã</span>
        </h3>
        <span className="text-xs text-ink-muted">Theo ô tô xanh trong file Phòng Bảng</span>
      </header>
      <ul className="divide-y divide-ink-border">
        {items.map((item) => (
          <li key={`${item.ref}|${item.technology}`} className="px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                <WarningCircle size={11} weight="fill" aria-hidden="true" /> Không có trong kế hoạch tuần này
              </span>
              <span className="font-mono text-sm font-semibold text-ink-charcoal">{item.ref}</span>
              {item.technology && <span className="text-xs text-ink-muted">{item.technology}</span>}
              {item.groupSize && <span className="text-xs text-ink-muted">{item.groupSize}</span>}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              {[item.customer, item.colors.length ? `Màu: ${item.colors.join(', ')}` : ''].filter(Boolean).join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
