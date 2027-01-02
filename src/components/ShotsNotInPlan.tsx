import { useEffect, useRef, useState } from 'react';
import { CheckCircle, Copy, Lightning, WarningCircle } from '@phosphor-icons/react';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { lookupScreenRoomShotsOn } from '../services/screenRoomPlan';
import { useKhungBan } from '../store/useKhungBanStore';
import type { PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { OffPlanNoteControl } from './OffPlanNoteControl';
import { NextWeekTag } from './Dialog';
import { isShotForNextWeek, shotsNotInPlan } from '../utils/screenRoomTick';

const POLL_MS = 60_000;

/**
 * Mã đã tô xanh (đã chụp) trong file Phòng Bảng ngày `day` mà kế hoạch tuần này không có phiếu:
 * ngoài kế hoạch (nhãn vàng) hoặc chụp thêm cho mã API đã báo đủ khung (nhãn xám). Dòng hỗ trợ là báo khung gấp, luôn hiện riêng.
 * Ô tô xanh là xác nhận đã chụp: tự ghi lại (nguồn + giờ), không tin riêng trạng thái API.
 */
export function ShotsNotInPlan({ day, requests, schedule }: { day: string; requests: PrepRequest[]; schedule: { ref: string; day: string }[] }) {
  const { nextWeekAssignments, extraShotConfirms, confirmExtraShots, offPlanNotes } = useKhungBan();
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

  const kindOrder = { SUPPORT: 0, NOT_IN_PLAN: 1, EXTRA: 2 };
  // Báo khung gấp trước, rồi ngoài kế hoạch, chụp thêm sau, chụp trước cho tuần sau cuối cùng.
  const items = shotsNotInPlan(rows, requests, day, schedule, true)
    .map((item) => ({ ...item, nextWeek: item.kind === 'NOT_IN_PLAN' && isShotForNextWeek(item, nextWeekAssignments) }))
    .sort((a, b) => Number(a.nextWeek) - Number(b.nextWeek) || kindOrder[a.kind] - kindOrder[b.kind]);
  const confirmById = new Map((extraShotConfirms ?? []).map((c) => [c.id, c]));
  const unconfirmed = items.filter((item) => !confirmById.has(item.id));
  const unconfirmedKey = unconfirmed.map((item) => item.id).join('|');
  const confirmRef = useRef(confirmExtraShots);
  confirmRef.current = confirmExtraShots;
  const pendingRef = useRef(unconfirmed);
  pendingRef.current = unconfirmed;
  useEffect(() => {
    if (unconfirmedKey) confirmRef.current(pendingRef.current);
  }, [unconfirmedKey]);
  if (items.length === 0) return null;
  const missingNotes = items.filter((item) => !item.nextWeek && item.kind !== 'SUPPORT' && !offPlanNotes?.some((n) => n.id === item.id)).length;

  return (
    <section aria-labelledby="not-in-plan-title" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-border bg-ink-paper px-4 py-2">
        <h3 id="not-in-plan-title" className="text-sm font-semibold text-ink-charcoal">
          Đã chụp {[
            items.some((item) => item.kind === 'SUPPORT') && 'báo khung gấp',
            items.some((item) => item.kind !== 'SUPPORT' && !item.nextWeek) && 'ngoài kế hoạch',
            items.some((item) => item.nextWeek) && 'trước cho tuần sau',
          ].filter(Boolean).join(', ')} {day === TODAY ? 'hôm nay' : `ngày ${formatVnDateFull(day)}`}
          <span className="ml-2 text-xs font-normal text-ink-muted tabular-nums">
            {items.length} mã · {items.reduce((sum, item) => sum + item.frames, 0)} khung
          </span>
          {missingNotes > 0 && <span className="ml-2 text-xs font-medium text-amber-900">{missingNotes} mã chưa ghi chú</span>}
        </h3>
        <span className="text-xs text-ink-muted">Ô tô xanh đậm trong file Phòng Bảng = đã xác nhận chụp</span>
      </header>
      <ul className="divide-y divide-ink-border">
        {items.map((item) => {
          const confirmed = confirmById.get(item.id);
          return (
            <li key={item.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {item.nextWeek ? <NextWeekTag /> : item.kind === 'SUPPORT' ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-red-200">
                      <Lightning size={11} weight="fill" aria-hidden="true" /> Báo khung gấp · Hỗ trợ
                    </span>
                  ) : item.kind === 'EXTRA' ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-lg bg-ink-well px-1.5 py-0.5 text-xs font-medium text-ink-muted ring-1 ring-ink-border"
                      title="Mã có lịch in tuần này nhưng API Kế hoạch đã báo đủ khung: dòng xanh này là chụp thêm hoặc chụp lại."
                    >
                      <Copy size={11} weight="bold" aria-hidden="true" /> Chụp thêm · Kế hoạch đã báo đủ khung
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                      <WarningCircle size={11} weight="fill" aria-hidden="true" /> Không có trong kế hoạch tuần này
                    </span>
                  )}
                  <span className="font-mono text-sm font-semibold text-ink-charcoal">{item.ref}</span>
                  {item.technology && <span className="text-xs text-ink-muted">{item.technology}</span>}
                  <span className="text-xs font-semibold text-ink-charcoal tabular-nums">{item.frames} khung</span>
                  <span className="text-xs text-ink-muted tabular-nums">Chụp ngày {formatVnDateFull(item.date)}</span>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {[item.customer, item.season, item.po && `PO ${item.po}`].filter(Boolean).join(' · ')}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {item.lines.map((line, i) => {
                    const priority = line.priority && /ƯU TIÊN/i.test(line.priority) ? line.priority : '';
                    return (
                      <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-slate-800">
                        {line.color && <span>Màu <strong className="font-medium">{line.color}</strong></span>}
                        {line.groupSize && <span className="rounded-md bg-ink-well px-1.5 py-0.5 font-mono">{line.groupSize}</span>}
                        <span className="tabular-nums">{line.frames ? `${line.frames} khung` : 'Chưa ghi số khung'}</span>
                        {(line.team || priority) && <span className="text-ink-muted">{[line.team, priority].filter(Boolean).join(' · ')}</span>}
                        {line.note && <span className="basis-full text-ink-muted sm:basis-auto">Ghi chú: {line.note}</span>}
                      </li>
                    );
                  })}
                </ul>
                {!item.nextWeek && item.kind !== 'SUPPORT' && <OffPlanNoteControl
                  ids={[item.id]}
                  code={item.ref}
                  summary={`${item.frames} khung, chụp ngày ${formatVnDateFull(item.date)}`}
                  why={item.kind === 'EXTRA' ? 'Kế hoạch đã báo đủ khung, đây là chụp thêm' : 'Không có trong kế hoạch tuần này'}
                />}
              </div>
              <div className="shrink-0 sm:w-56 sm:text-right">
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">
                  <CheckCircle size={11} weight="fill" aria-hidden="true" /> Đã xác nhận chụp
                </span>
                <p className="mt-0.5 text-xs text-ink-muted">{confirmed ? `${confirmed.confirmedBy} · ${confirmed.confirmedAt}` : 'Phòng Bảng (tô xanh)'}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
