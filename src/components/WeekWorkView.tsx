import { useEffect, useMemo, useState } from 'react';
import { addIsoDays, TODAY } from '../data/seedData';
import { sortSizesNaturally } from '../services/kehoachApi';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import { WeekItemDialog, type WeekColorSet, type WeekGroup, type WeekItem } from './WeekItemDialog';
import { lookupScreenRoomPlans } from '../services/screenRoomPlan';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { colorShotFromPlan, refKey, screenRowsForRef, shortRefKey, shotStatusFromPlan, type ShotStatus } from '../utils/screenRoomStatus';

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const weekday = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

interface Props {
  onNavigate?: (tab: 'schedule' | 'disposal' | 'inspection') => void;
}

/**
 * Chỉ đọc. Mã, công nghệ, số khung, ngày cần lấy từ lịch API Kế hoạch;
 * đã chụp hay chưa lấy từ file Phòng Bảng (tô xanh lá = đã chụp, màu khác = chưa).
 */
export function WeekWorkView({ onNavigate }: Props) {
  const { kehoachAssignments, requests, disposals, currentRole } = useKhungBan();
  const [reload, setReload] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<{ error: boolean; text: string } | null>(null);
  const canForceSync = isServerApiMode() && (currentRole === 'ADMIN' || currentRole === 'CANH_KHUNG_LEAD');
  const forceSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    const res = await serverApiRequest('/sharepoint/screen-room-sync', { method: 'POST' });
    setSyncing(false);
    if (res.ok) {
      setSyncMsg({ error: false, text: 'Server đã đọc lại file Phòng Bảng.' });
      setReload((n) => n + 1);
    } else {
      setSyncMsg({ error: true, text: res.error || 'Không đồng bộ được file Phòng Bảng.' });
    }
  };
  const dates = useMemo(() => Array.from({ length: 7 }, (_, i) => addIsoDays(TODAY, i)), [TODAY]);
  const [filter, setFilter] = useState<'ALL' | 'TODO'>('TODO');
  const [openBlock, setOpenBlock] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [fullListRef, setFullListRef] = useState<string | null>(null);
  const [plan, setPlan] = useState<Map<string, ScreenRoomPlanRow[]> | null>(null);
  const [planInfo, setPlanInfo] = useState<{ source: string | null; syncedAt: string | null; syncError: string | null; error: string | null }>(
    { source: null, syncedAt: null, syncError: null, error: null }
  );

  const items = useMemo(() => {
    type FrameAcc = { soKhung: number; groups: Map<string, { sizes: Set<string>; frames: number; unknown: number; prints: Set<string> }>; seen: Set<string>; fallback: boolean };
    type SetAcc = { printId: number | null; print: string; colors: Set<string>; codes: Map<string, { nhom: string; soKhung: number | null }>; days: Set<string>; mach: Set<string> };
    type Acc = Omit<WeekItem, 'frameList' | 'groupTotals' | 'groupSizes' | 'machines' | 'models' | 'colorSets'> & {
      codes: Map<string, FrameAcc>; mach: Set<string>; mods: Map<string, { note?: string | null; name: string | null }>;
      sets: Map<string, SetAcc>; looseFrames: number;
    };
    // Một màu một bộ khung (TLKT): hình in khác số nhưng cùng màu tính là một bộ.
    const setId = (pg: { printId: number; colors?: string[] }) => (pg.colors?.length ? `c:${[...pg.colors].sort().join(',')}` : `p:${pg.printId}`);
    const map = new Map<string, Acc>();
    for (const a of kehoachAssignments) {
      if (!dates.includes(a.day)) continue;
      const tech = a.technologyLabel || 'Chưa có công nghệ';
      const key = `${refKey(a.ref)}|${refKey(tech)}`;
      const cur = map.get(key) ?? {
        key, ref: a.ref, customer: a.customer, tech, frames: 0,
        need: null, firstDay: a.day, codes: new Map<string, FrameAcc>(), mach: new Set<string>(), mods: new Map<string, { note?: string | null; name: string | null }>(),
        sets: new Map<string, SetAcc>(), looseFrames: 0,
      };
      for (const m of a.models ?? []) {
        const prev = cur.mods.get(m.model);
        cur.mods.set(m.model, { name: prev?.name || m.name, note: prev?.note || m.note });
      }
      const code = a.frameCode ?? '';
      // Mỗi màu một TLKT (hình in): bộ khung = mã khung × hình in. Cùng bộ chạy nhiều máy, nhiều ngày chỉ tính một lần.
      // Chỉ lấy hình in có lệnh chạy trong assignment này; bản lưu cũ chưa có jobPrintIds thì lấy mọi hình in.
      const running = (a.printGroups ?? []).filter((pg) => !a.jobPrintIds?.length || a.jobPrintIds.includes(pg.printId));
      if (code) {
        const f = cur.codes.get(code) ?? { soKhung: 0, groups: new Map(), seen: new Set<string>(), fallback: false };
        // Không có hình in: tạm lấy số khung cấp mã khung, bỏ đi khi gặp hình in.
        if (running.length === 0 && f.seen.size === 0) { f.soKhung = a.soKhung ?? 0; f.fallback = true; }
        for (const pg of running) {
          if (f.seen.has(setId(pg))) continue;
          if (f.fallback) { f.soKhung = 0; f.fallback = false; }
          f.seen.add(setId(pg));
          f.soKhung += pg.soKhung ?? 0;
          const nhom = pg.nhomSize.length > 0 ? pg.nhomSize.join(' + ') : 'Chưa rõ nhóm size';
          const g = f.groups.get(nhom) ?? { sizes: new Set<string>(), frames: 0, unknown: 0, prints: new Set<string>() };
          pg.sizes.forEach((z) => g.sizes.add(z));
          if (pg.soKhung) g.frames += pg.soKhung; else g.unknown += 1;
          if (pg.print) g.prints.add(pg.print);
          f.groups.set(nhom, g);
        }
        cur.codes.set(code, f);
        for (const pg of running) {
          const sk = setId(pg);
          const s = cur.sets.get(sk) ?? { printId: pg.printId, print: pg.print, colors: new Set<string>(), codes: new Map(), days: new Set<string>(), mach: new Set<string>() };
          (pg.colors ?? []).forEach((c) => s.colors.add(c));
          if (!s.codes.has(code)) s.codes.set(code, { nhom: pg.nhomSize.length > 0 ? pg.nhomSize.join(' + ') : 'Chưa rõ nhóm size', soKhung: pg.soKhung });
          s.days.add(a.day);
          if (a.machine) s.mach.add(a.machine);
          cur.sets.set(sk, s);
        }
      } else {
        cur.looseFrames += a.soKhung ?? 0;
      }
      if (a.machine) cur.mach.add(a.machine);
      if (a.needDate && (!cur.need || a.needDate < cur.need)) cur.need = a.needDate;
      if (a.day < cur.firstDay) cur.firstDay = a.day;
      map.set(key, cur);
    }
    const toGroup = (nhom: string, g: { sizes: Set<string>; frames: number; unknown: number; prints: Set<string> }): WeekGroup => ({
      nhom, sizes: sortSizesNaturally(Array.from(g.sizes)), frames: g.frames, unknownPrints: g.unknown, prints: Array.from(g.prints),
    });
    return Array.from(map.values()).map(({ codes, mach, mods, sets, looseFrames, ...rest }) => {
      const colorSets: WeekColorSet[] = Array.from(sets.values()).map((s) => {
        const codeList = Array.from(s.codes.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([code, v]) => ({ code, ...v }));
        return {
          printId: s.printId, print: s.print,
          colors: Array.from(s.colors).sort((x, y) => x.localeCompare(y)),
          codes: codeList,
          frames: codeList.reduce((sum, c) => sum + (c.soKhung ?? 0), 0),
          unknownCodes: codeList.filter((c) => !c.soKhung).length,
          days: Array.from(s.days).sort(),
          machines: Array.from(s.mach).sort((x, y) => x.localeCompare(y, 'vi', { numeric: true })),
          shots: [],
        };
      }).sort((x, y) => (x.days[0] ?? '').localeCompare(y.days[0] ?? '') || (x.colors[0] ?? '').localeCompare(y.colors[0] ?? ''));
      rest.frames = looseFrames + Array.from(codes.values()).reduce((sum, f) => sum + f.soKhung, 0);
      const totals = new Map<string, { sizes: Set<string>; frames: number; unknown: number; prints: Set<string> }>();
      const frameList = Array.from(codes.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([code, f]) => {
        for (const [nhom, g] of f.groups) {
          const t = totals.get(nhom) ?? { sizes: new Set<string>(), frames: 0, unknown: 0, prints: new Set<string>() };
          g.sizes.forEach((z) => t.sizes.add(z));
          t.frames += g.frames; t.unknown += g.unknown;
          g.prints.forEach((pr) => t.prints.add(pr));
          totals.set(nhom, t);
        }
        return { code, soKhung: f.soKhung, groups: Array.from(f.groups.entries()).map(([n, g]) => toGroup(n, g)) };
      });
      const groupTotals = Array.from(totals.entries()).map(([n, g]) => toGroup(n, g)).sort((x, y) => x.nhom.localeCompare(y.nhom, 'vi', { numeric: true }));
      return {
        ...rest, frameList, groupTotals,
        groupSizes: groupTotals.map((g) => g.nhom).filter((n) => n !== 'Chưa rõ nhóm size'),
        machines: Array.from(mach).sort((x, y) => x.localeCompare(y, 'vi', { numeric: true })),
        models: Array.from(mods.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([model, v]) => ({ model, ...v })),
        colorSets,
      } as WeekItem;
    });
  }, [kehoachAssignments, dates]);

  // Tra cả mã rút gọn ("LCB-TE8106" -> "8106") vì file Phòng Bảng hay ghi kiểu này.
  const refs = useMemo(
    () => Array.from(new Set(items.flatMap((i) => [refKey(i.ref), shortRefKey(i.ref)]).filter((v): v is string => Boolean(v)))).sort(),
    [items]
  );
  const refsKey = refs.join('|');
  useEffect(() => {
    if (refs.length === 0) return;
    const ctrl = new AbortController();
    lookupScreenRoomPlans(refs, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        const grouped = new Map<string, ScreenRoomPlanRow[]>();
        for (const row of res.rows) grouped.set(refKey(row.ref), [...(grouped.get(refKey(row.ref)) ?? []), row]);
        setPlan(grouped);
        setPlanInfo({ source: res.sourceName, syncedAt: res.syncedAt, syncError: res.syncError ?? null, error: null });
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setPlanInfo((p) => ({ ...p, error: err instanceof Error ? err.message : 'Không đọc được file Phòng Bảng.' }));
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refsKey, reload]);

  const planReady = plan !== null && Boolean(planInfo.source);

  const rows = useMemo(
    () =>
      items
        .map((i) => {
          if (!planReady) return { ...i, status: 'unknown' as ShotStatus };
          const refRows = screenRowsForRef(plan, i.ref, i.customer) ?? [];
          // Trạng thái theo từng màu (dòng file Phòng Bảng có cột Màu). Màu nào chưa xanh là mã còn việc.
          const colorSets = i.colorSets.map((s) => ({ ...s, shots: s.colors.map((color) => ({ color, ...colorShotFromPlan(refRows, i.tech, color, s.codes.map((c) => c.nhom)) })) }));
          const shots = colorSets.flatMap((s) => s.shots);
          const known = shots.filter((x) => x.status !== 'unknown');
          const status: ShotStatus = known.some((x) => x.status === 'missing') ? 'missing'
            : known.length > 0 && known.length === shots.length ? 'done'
            : shotStatusFromPlan(refRows, i);
          return { ...i, colorSets, status };
        })
        .sort((a, b) => (a.need ?? a.firstDay).localeCompare(b.need ?? b.firstDay) || a.ref.localeCompare(b.ref)),
    [items, plan, planReady]
  );
  const shown = rows.filter((r) => filter === 'ALL' || r.status !== 'done');
  const total = new Set(rows.map((r) => refKey(r.ref))).size;
  const doneCount = rows.filter((r) => r.status === 'done').length;
  const todoCount = rows.filter((r) => r.status !== 'done').length;

  const urgent = requests.filter((r) => r.status !== 'DA_XONG' && (r.urgent || r.type === 'AD_HOC'));
  const samples = requests.filter((r) => r.status !== 'DA_XONG' && r.type === 'MAU');
  const pendingDisposals = disposals.filter((d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY');

  const blocks = [
    { id: 'urgent', title: 'Báo gấp / sự cố', tab: 'schedule' as const, list: urgent.map((r) => `${r.styleCode} · ${r.framesCount} khung${r.adHocReason ? ` · ${r.adHocReason}` : ''}`) },
    { id: 'sample', title: 'Mẫu chờ chụp', tab: 'schedule' as const, list: samples.map((r) => `${r.styleCode} · ${r.framesCount} khung · cần ${ddmm(r.neededDate)}`) },
    { id: 'dispose', title: 'Đề nghị hủy khung', tab: 'disposal' as const, list: pendingDisposals.map((d) => `${d.styleCode} · ${d.framesCount ?? 1} khung`) },
  ];
  const openInfo = blocks.find((b) => b.id === openBlock);

  const days = useMemo(() => {
    const byDay = new Map<string, typeof shown>();
    for (const r of shown) {
      const d = r.need ?? r.firstDay;
      byDay.set(d, [...(byDay.get(d) ?? []), r]);
    }
    return Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);
  const dayLabel = (iso: string) =>
    iso === TODAY ? 'Hôm nay' : iso === addIsoDays(TODAY, 1) ? 'Ngày mai' : iso < TODAY ? 'Đã qua' : weekday(iso);

  const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-cobalt';

  return (
    <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
      <header>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-ink-charcoal">Việc tuần này</h1>
            <p className="text-xs text-ink-muted">7 ngày từ {ddmm(TODAY)} · chỉ để xem</p>
          </div>
          {canForceSync && (
            <button
              type="button"
              onClick={forceSync}
              disabled={syncing}
              className={`min-h-11 shrink-0 rounded-lg border border-ink-border bg-white px-4 text-xs font-semibold text-ink-charcoal hover:bg-ink-well disabled:opacity-60 ${focus}`}
            >
              {syncing ? 'Đang đọc…' : 'Đồng bộ ngay'}
            </button>
          )}
        </div>
        {syncMsg && <p role="status" className={`mt-1 text-xs ${syncMsg.error ? 'text-red-800' : 'text-emerald-800'}`}>{syncMsg.text}</p>}
        {planReady && (
          <p className="mt-1 text-xs text-ink-muted">
            File Phòng Bảng cập nhật {planInfo.syncedAt ? planInfo.syncedAt.slice(0, 16).replace('T', ' ') + ' (UTC)' : ''}. Ô tô xanh là đã chụp, màu khác là chưa.
          </p>
        )}
        {(planInfo.syncError || planInfo.error) && (
          <p role="status" className="mt-1 text-xs text-amber-900">
            {planReady ? `Lần đọc file gần nhất bị lỗi (${planInfo.syncError ?? planInfo.error}), đang hiện bản cũ.` : `Chưa đọc được file Phòng Bảng (${planInfo.syncError ?? planInfo.error}), nên chưa biết mã nào đã chụp.`}
          </p>
        )}
        {!planReady && !planInfo.error && refs.length > 0 && <p role="status" className="mt-1 text-xs text-ink-muted">Đang đọc file Phòng Bảng…</p>}
      </header>

      <dl className="grid grid-cols-3 divide-x divide-ink-border rounded-xl border border-ink-border bg-white">
        {[
          { label: 'Mã trong tuần', value: total, tone: 'text-ink-charcoal' },
          { label: 'Đã chụp', value: doneCount, tone: 'text-emerald-800' },
          { label: 'Chưa chụp', value: todoCount, tone: 'text-amber-900' },
        ].map((k) => (
          <div key={k.label} className="px-3 py-2.5 text-center">
            <dd className={`text-2xl font-semibold tabular-nums ${k.tone}`}>{k.value}</dd>
            <dt className="text-xs text-ink-muted">{k.label}</dt>
          </div>
        ))}
      </dl>
      <p className="-mt-1 text-xs text-ink-muted">Mỗi mã cần thêm 1 khung rập. Cùng mã và công nghệ chạy nhiều máy chỉ tính một bộ khung.</p>

      <section aria-label="Việc phát sinh">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {blocks.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-expanded={openBlock === b.id}
              onClick={() => setOpenBlock(openBlock === b.id ? null : b.id)}
              className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${focus} ${
                openBlock === b.id ? 'border-ink-cobalt bg-ink-well' : 'border-ink-border bg-white hover:bg-ink-well'
              }`}
            >
              <span className="font-semibold text-ink-charcoal">{b.title}</span>
              <span className={`min-w-6 rounded-full px-2 py-0.5 text-center font-semibold tabular-nums ${b.list.length > 0 ? 'bg-amber-100 text-amber-900' : 'bg-ink-well text-ink-muted'}`}>
                {b.list.length}
              </span>
            </button>
          ))}
        </div>
        {openInfo && (
          <div className="mt-2 rounded-xl border border-ink-border bg-white px-3 py-2.5">
            <h2 className="text-sm font-semibold text-ink-charcoal">{openInfo.title}</h2>
            {openInfo.list.length === 0 ? (
              <p className="mt-1 text-xs text-ink-muted">Không có</p>
            ) : (
              <ul className="mt-1 divide-y divide-ink-border text-xs text-ink-charcoal">
                {openInfo.list.slice(0, 10).map((t, idx) => <li key={idx} className="py-1.5">{t}</li>)}
              </ul>
            )}
            {openInfo.list.length > 0 && (
              <button type="button" onClick={() => onNavigate?.(openInfo.tab)} className={`mt-1 min-h-11 text-xs font-semibold text-ink-cobalt underline-offset-2 hover:underline ${focus}`}>
                {openInfo.list.length > 10 ? `Xem đủ ${openInfo.list.length} mục` : 'Mở màn chi tiết'}
              </button>
            )}
          </div>
        )}
      </section>

      <div role="group" aria-label="Lọc mã" className="grid grid-cols-2 gap-1 rounded-xl bg-ink-well p-1">
        {([['TODO', `Chưa chụp (${todoCount})`], ['ALL', `Tất cả (${rows.length})`]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${focus} ${
              filter === id ? 'bg-white text-ink-charcoal shadow-2xs' : 'text-ink-muted hover:text-ink-charcoal'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {days.length === 0 ? (
        <p className="rounded-xl border border-ink-border bg-white px-4 py-6 text-sm text-ink-muted">
          {rows.length === 0 ? 'Chưa có mã nào trong lịch Kế hoạch 7 ngày tới.' : filter === 'TODO' ? 'Tất cả mã trong tuần đã chụp.' : 'Không có mã nào.'}
        </p>
      ) : (
        days.map(([day, list]) => (
          <section key={day} aria-label={`Cần ngày ${ddmm(day)}`} className="min-w-0">
            <h2 className="mb-1.5 flex items-baseline gap-2 text-sm font-semibold text-ink-charcoal">
              <span>{dayLabel(day)} · {weekday(day)} {ddmm(day)}</span>
              <span className="text-xs font-normal text-ink-muted">{list.length} mã</span>
            </h2>
            <ul className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
              {list.map((r) => {
                const edge = r.status === 'done' ? 'border-l-emerald-500' : r.status === 'missing' ? 'border-l-amber-500' : 'border-l-ink-border';
                const sizeSummary = r.groupSizes.length > 0
                  ? `${r.groupSizes.slice(0, 2).join(', ')}${r.groupSizes.length > 2 ? ` +${r.groupSizes.length - 2}` : ''}`
                  : null;
                return (
                  <li key={r.key} className={`min-w-0 rounded-xl border border-l-4 border-ink-border bg-white ${edge}`}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setOpenKey(r.key)}
                      className={`flex min-h-14 w-full items-center gap-2 px-3 py-2 text-left ${focus}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block break-all font-mono text-sm font-semibold text-ink-charcoal">{r.ref}</span>
                        <span className="block truncate text-xs text-ink-muted">
                          {r.tech} · {r.frames > 0 ? `${r.frames} khung` : 'chưa rõ số khung'}{sizeSummary ? ` · ${sizeSummary}` : ''}
                        </span>
                        {r.colorSets.some((s) => s.colors.length > 0) && (
                          <span className="mt-0.5 flex flex-wrap gap-1">
                            {r.colorSets.flatMap((s) => s.colors.map((color) => {
                              const st = s.shots.find((x) => x.color === color)?.status ?? 'unknown';
                              const tone = st === 'done' ? 'bg-emerald-50 text-emerald-900' : st === 'missing' ? 'bg-amber-50 text-amber-950' : 'bg-ink-well text-ink-charcoal';
                              return (
                                <span key={`${s.printId}-${color}`} className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${tone}`}>
                                  {color} · {s.frames > 0 ? `${s.frames} khung` : '? khung'}{st === 'done' ? ' · đã chụp' : st === 'missing' ? ' · chưa' : ''}
                                </span>
                              );
                            }))}
                          </span>
                        )}
                      </span>
                      {r.status === 'done' ? (
                        <span className="shrink-0 rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-900">Đã chụp</span>
                      ) : r.status === 'missing' ? (
                        <span className="shrink-0 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Chưa chụp</span>
                      ) : (
                        <span className="shrink-0 rounded-md bg-ink-well px-2 py-1 text-xs text-ink-charcoal">Chưa rõ</span>
                      )}
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-ink-muted">
                        <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {openKey && rows.find((r) => r.key === openKey) && (
        <WeekItemDialog
          item={rows.find((r) => r.key === openKey) as WeekItem}
          status={(rows.find((r) => r.key === openKey) as { status: ShotStatus }).status}
          onClose={() => setOpenKey(null)}
          onOpenFullList={(ref) => { setOpenKey(null); setFullListRef(ref); }}
        />
      )}
      {fullListRef && <KehoachFrameListDialog styleCode={fullListRef} onClose={() => setFullListRef(null)} />}
    </div>
  );
}
