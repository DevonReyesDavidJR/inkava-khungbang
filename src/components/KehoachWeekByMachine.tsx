import { useEffect, useMemo, useState } from 'react';
import { addIsoDays, getWeekMonday, TODAY } from '../data/seedData';
import type { KehoachScheduledAssignment } from '../services/kehoachApi';
import { lookupScreenRoomPlan } from '../services/screenRoomPlan';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { pickScreenRowsForRef, refKey, shotStatusFromPlan, type ShotStatus } from '../utils/screenRoomStatus';

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function dayParts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return { wd: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], dm: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}` };
}

interface Props {
  assignments: KehoachScheduledAssignment[];
  lastSyncAt: string | null;
  stale: boolean;
  onOpen: (ref: string) => void;
}

interface RefCell {
  customer: string;
  tech: string;
  frames: number;
  frameCodes: Set<string>;
  groupSizes: Set<string>;
  need: string | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
interface MachineRow {
  machine: string;
  tech: string;
  byDay: Map<string, Map<string, RefCell>>; // ngày -> mã -> thông tin ô
}

/** Chỉ đọc: mỗi máy một dòng, mỗi ngày một cột, trong ô là mã hàng Kế hoạch xếp chạy. */
export function KehoachWeekByMachine({ assignments, lastSyncAt, stale, onOpen }: Props) {
  const [tech, setTech] = useState('ALL');
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase('vi-VN');
  const dates = useMemo(() => {
    const mon = getWeekMonday(TODAY);
    return Array.from({ length: 7 }, (_, i) => addIsoDays(mon, i));
  }, [TODAY]);

  const [plan, setPlan] = useState<Map<string, ScreenRoomPlanRow[]>>(new Map());
  const [planInfo, setPlanInfo] = useState<{ source: string | null; syncedAt: string | null; error: string | null }>({ source: null, syncedAt: null, error: null });

  const groups = useMemo(() => {
    const rows = new Map<string, MachineRow>();
    for (const a of assignments) {
      if (!dates.includes(a.day)) continue;
      const machine = a.machine || 'Chưa có máy';
      const row = rows.get(machine) ?? { machine, tech: a.technologyLabel || 'Chưa có công nghệ', byDay: new Map() };
      const refs = row.byDay.get(a.day) ?? new Map<string, RefCell>();
      const cell = refs.get(a.ref) ?? { customer: a.customer, tech: a.technologyLabel, frames: 0, frameCodes: new Set<string>(), groupSizes: new Set<string>(), need: null };
      const code = a.frameCode ?? '';
      if (!code || !cell.frameCodes.has(code)) {
        cell.frames += a.soKhung ?? 0;
        if (code) cell.frameCodes.add(code);
      }
      for (const g of a.nhomSize) cell.groupSizes.add(g);
      if (a.needDate && (!cell.need || a.needDate < cell.need)) cell.need = a.needDate;
      refs.set(a.ref, cell);
      row.byDay.set(a.day, refs);
      rows.set(machine, row);
    }
    const byTech = new Map<string, MachineRow[]>();
    for (const row of rows.values()) byTech.set(row.tech, [...(byTech.get(row.tech) ?? []), row]);
    return Array.from(byTech.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'vi'))
      .map(([tech, list]) => ({ tech, list: list.sort((a, b) => a.machine.localeCompare(b.machine, 'vi', { numeric: true })) }));
  }, [assignments, dates]);

  // Cùng mã hàng và cùng công nghệ thì dùng chung một bộ khung, chỉ tính khung ở lần chạy đầu tiên trong tuần.
  const firstUse = useMemo(() => {
    const first = new Map<string, { day: string; machine: string }>();
    for (const g of groups) for (const row of g.list) for (const [day, refs] of row.byDay) for (const [ref, cell] of refs) {
      const key = `${refKey(ref)}|${refKey(cell.tech)}`;
      const cur = first.get(key);
      if (!cur || day < cur.day || (day === cur.day && row.machine.localeCompare(cur.machine, 'vi', { numeric: true }) < 0)) first.set(key, { day, machine: row.machine });
    }
    return first;
  }, [groups]);

  const weekRefs = useMemo(
    () => Array.from(new Set(groups.flatMap((g) => g.list.flatMap((r) => Array.from(r.byDay.values()).flatMap((m) => Array.from(m.keys())))))),
    [groups]
  );
  useEffect(() => {
    const todo = weekRefs.filter((ref) => !plan.has(refKey(ref)));
    if (todo.length === 0) return;
    const ctrl = new AbortController();
    let next = 0;
    const worker = async () => {
      while (next < todo.length && !ctrl.signal.aborted) {
        const ref = todo[next++];
        try {
          const res = await lookupScreenRoomPlan(ref, ctrl.signal);
          if (ctrl.signal.aborted) return;
          setPlan((prev) => new Map(prev).set(refKey(ref), res.rows));
          setPlanInfo({ source: res.sourceName, syncedAt: res.syncedAt, error: null });
        } catch (err) {
          if (ctrl.signal.aborted) return;
          setPlanInfo((prev) => ({ ...prev, error: err instanceof Error ? err.message : 'Không đọc được file Phòng Bảng.' }));
        }
      }
    };
    void Promise.all(Array.from({ length: 6 }, worker));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekRefs]);
  const planReady = Boolean(planInfo.source);
  const statusOf = (ref: string, cell: RefCell): ShotStatus =>
    planReady ? shotStatusFromPlan(pickScreenRowsForRef(plan.get(refKey(ref)) ?? [], ref, cell.customer), cell) : 'unknown';

  const techs = groups.map((g) => g.tech);
  const visible = useMemo(
    () =>
      groups
        .filter((g) => tech === 'ALL' || g.tech === tech)
        .map((g) => ({
          ...g,
          list: q
            ? g.list.filter((row) =>
                Array.from(row.byDay.values()).some((refs) =>
                  Array.from(refs.entries()).some(([ref, { customer }]) =>
                    `${ref} ${customer}`.toLocaleLowerCase('vi-VN').includes(q)))
                || row.machine.toLocaleLowerCase('vi-VN').includes(q))
            : g.list,
        }))
        .filter((g) => g.list.length > 0),
    [groups, tech, q]
  );
  const dayCounts = useMemo(
    () => dates.map((date) => new Set(visible.flatMap((g) => g.list.flatMap((r) => Array.from(r.byDay.get(date)?.keys() ?? [])))).size),
    [visible, dates]
  );

  const missingToday = useMemo(
    () => new Set(visible.flatMap((g) => g.list.flatMap((r) =>
      Array.from(r.byDay.get(TODAY)?.entries() ?? []).filter(([ref, c]) => statusOf(ref, c) === 'missing').map(([ref]) => ref)))).size,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, plan, planReady]
  );

  return (
    <section className="min-w-0 rounded-xl border border-ink-border bg-white shadow-2xs">
      <div className="border-b border-ink-border px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-charcoal sm:text-base">Máy nào chạy mã nào trong tuần</h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          Mã, số khung, nhóm size và ngày cần lấy từ API Kế hoạch. Đã chụp hay chưa lấy từ file Phòng Bảng. Chỉ để xem{lastSyncAt ? ` · đồng bộ ${lastSyncAt}` : ''}
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-charcoal">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-md bg-emerald-300" aria-hidden="true" />Đã chụp (theo file Phòng Bảng)</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-md bg-amber-300" aria-hidden="true" />Chưa chụp hoặc chưa có dòng trong file Phòng Bảng, cần kiểm lại hoặc báo phòng bảng</span>
          {missingToday > 0 && <strong className="font-semibold text-amber-900">{missingToday} mã hôm nay chưa chụp</strong>}
        </p>
        {planInfo.error && !planReady && (
          <p role="status" className="mt-1 text-xs text-amber-900">Chưa đọc được file Phòng Bảng ({planInfo.error}). Các mã đang hiện màu xám.</p>
        )}
        {planReady && <p className="mt-1 text-xs text-ink-muted">File Phòng Bảng: {planInfo.source}{planInfo.syncedAt ? ` · file cập nhật ${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(planInfo.syncedAt))}` : ''}</p>}
        {stale && (
          <p role="status" className="mt-1 text-xs text-amber-900">
            API chưa cập nhật được. Đang hiện lần đồng bộ gần nhất.
          </p>
        )}
      </div>
      {groups.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2.5">
          <div role="group" aria-label="Lọc theo công nghệ" className="flex flex-wrap gap-1.5">
            {['ALL', ...techs].map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tech === t}
                onClick={() => setTech(t)}
                className={`min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors ${
                  tech === t ? 'border-ink-cobalt bg-ink-cobalt text-white' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                }`}
              >
                {t === 'ALL' ? 'Tất cả' : t}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Tìm mã hàng, khách hàng hoặc máy"
            placeholder="Tìm mã, khách, máy"
            className="ml-auto min-h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-xs sm:w-56"
          />
        </div>
      )}
      {groups.length === 0 ? (
        <p className="px-4 py-5 text-xs text-ink-muted">
          {lastSyncAt ? 'Kế hoạch chưa xếp máy nào trong 7 ngày tới' : 'Chưa có lịch máy đồng bộ từ API.'}
        </p>
      ) : (
        visible.length === 0 ? (
          <p className="px-4 py-5 text-xs text-ink-muted">Không có máy nào khớp bộ lọc</p>
        ) : (
        <div role="region" aria-label="Lịch máy trong tuần" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper">
                <th scope="col" className="sticky left-0 z-10 w-28 bg-ink-paper px-3 py-2 font-semibold text-ink-charcoal">Máy</th>
                {dates.map((date) => {
                  const { wd, dm } = dayParts(date);
                  const today = date === TODAY;
                  return (
                    <th key={date} scope="col" className={`px-2 py-2 font-semibold ${today ? 'bg-ink-cobalt-soft text-ink-cobalt' : 'text-ink-charcoal'}`}>
                      {wd} <span className="tabular-nums font-normal text-ink-muted">{dm}</span>
                      {today && <span className="ml-1 font-normal">· nay</span>}
                      <div className="font-normal text-ink-muted">{dayCounts[dates.indexOf(date)]} mã</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {visible.map(({ tech: techName, list }) => (
              <tbody key={techName} className="border-b border-ink-border">
                <tr>
                  <th colSpan={8} scope="colgroup" className="bg-ink-well px-3 py-1 text-left font-semibold text-ink-muted">{techName}</th>
                </tr>
                {list.map((row) => (
                  <tr key={row.machine} className="border-t border-ink-border align-top">
                    <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-semibold text-ink-charcoal">{row.machine}</th>
                    {dates.map((date) => {
                      const refs = row.byDay.get(date);
                      return (
                        <td key={date} className={`px-2 py-2 ${date === TODAY ? 'bg-ink-cobalt-soft' : ''}`}>
                          {refs ? (
                            <div className="flex flex-col items-start gap-1">
                              {Array.from(refs.entries()).map(([ref, cell]) => {
                                const { customer } = cell;
                                const status = statusOf(ref, cell);
                                const tone =
                                  status === 'done' ? 'bg-emerald-100 text-emerald-900'
                                  : status === 'missing' ? 'bg-amber-100 text-amber-900'
                                  : 'bg-ink-well text-ink-charcoal';
                                const first = firstUse.get(`${refKey(ref)}|${refKey(cell.tech)}`);
                                const shared = Boolean(first && (first.day !== date || first.machine !== row.machine));
                                const detail = [
                                  shared ? 'dùng chung khung' : cell.frames > 0 ? `${cell.frames} khung` : 'chưa rõ số khung',
                                  cell.groupSizes.size > 0 ? `${cell.groupSizes.size} nhóm size` : null,
                                  cell.need ? `cần ${ddmm(cell.need)}` : null,
                                ].filter(Boolean).join(' · ');
                                const statusText =
                                  status === 'done' ? 'Phòng Bảng: đã chụp'
                                  : status === 'missing' ? 'Phòng Bảng: chưa chụp hoặc chưa có dòng, cần kiểm lại hoặc báo phòng bảng'
                                  : 'Chưa đọc được file Phòng Bảng';
                                return (
                                  <button
                                    key={ref}
                                    type="button"
                                    onClick={() => onOpen(ref)}
                                    title={[customer, detail, shared && first ? `bộ khung chụp một lần cho ${cell.tech}, tính ở ${first.machine} ngày ${ddmm(first.day)}` : null, statusText].filter(Boolean).join(' · ')}
                                    className={`flex min-h-6 flex-col items-start rounded px-2 py-0.5 text-left hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-cobalt ${tone} ${
                                      q && `${ref} ${customer}`.toLocaleLowerCase('vi-VN').includes(q) ? 'ring-2 ring-ink-cobalt' : ''
                                    }`}
                                  >
                                    <span className="tabular-nums font-semibold">
                                      {status === 'missing' && <span aria-hidden="true" className="mr-1">!</span>}
                                      {ref}
                                    </span>
                                    <span className="font-normal">{detail}</span>
                                    <span className="sr-only">{`. ${statusText}`}</span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-ink-muted" aria-label="Không có mã">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        )
      )}
    </section>
  );
}
