import { useEffect, useMemo, useState } from 'react';
import { addIsoDays, getWeekMonday, TODAY } from '../data/seedData';
import { extractChecklistFromKhungResponse, fetchKhungByRef, getKehoachTechnology, sortSizesNaturally, type KehoachKhungResponse, type KehoachTechnology } from '../services/kehoachApi';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import { PlannedFramesPanels } from './PlannedFramesPanel';
import { PageHeader } from './PageHeader';
import { STATUS_TILE_TONE } from './StatusTile';
import { WeekItemDialog, type WeekColorSet, type WeekGroup, type WeekItem } from './WeekItemDialog';
import { lookupScreenRoomPlans } from '../services/screenRoomPlan';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { useKhungBan } from '../store/useKhungBanStore';
import { isOpenUrgentRequest } from '../utils/demandScope';
import { getRegisterFrame, registerFrameLabel } from '../utils/registerFrame';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { colorShotFromPlan, refKey, screenRowsForRef, shortRefKey, type ShotStatus } from '../utils/screenRoomStatus';
import { frameShotSummary } from '../utils/shotStatus';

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
 * đã chụp hay chưa lấy từ ô tích trên phiếu chụp; màu theo file Phòng Bảng chỉ để xem chi tiết.
 */
export function WeekWorkView({ onNavigate }: Props) {
  const { kehoachAssignments, requests, disposals, currentRole, registerFrames, realtimeSync } = useKhungBan();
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
  const dates = useMemo(() => {
    const mon = getWeekMonday(TODAY);
    return Array.from({ length: 7 }, (_, i) => addIsoDays(mon, i));
  }, [TODAY]);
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
    type SetAcc = { printId: number | null; print: string; season: string; techKey: string; colors: Set<string>; codes: Map<string, { nhom: string; soKhung: number | null; unknownPrints: number }>; days: Set<string>; mach: Set<string> };
    type Acc = Omit<WeekItem, 'frameList' | 'groupTotals' | 'groupSizes' | 'machines' | 'models' | 'colorSets' | 'seasons'> & {
      codes: Map<string, FrameAcc>; mach: Set<string>; seasonsSet: Set<string>; mods: Map<string, { note?: string | null; name: string | null }>;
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
        need: null, firstDay: a.day, codes: new Map<string, FrameAcc>(), mach: new Set<string>(), seasonsSet: new Set<string>(), mods: new Map<string, { note?: string | null; name: string | null }>(),
        sets: new Map<string, SetAcc>(), looseFrames: 0,
      };
      if (a.season?.trim()) cur.seasonsSet.add(a.season.trim());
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
          const s = cur.sets.get(sk) ?? { printId: pg.printId, print: pg.print, season: a.season, techKey: a.technology || getKehoachTechnology(a.technologyLabel) || '', colors: new Set<string>(), codes: new Map(), days: new Set<string>(), mach: new Set<string>() };
          (pg.colors ?? []).forEach((c) => s.colors.add(c));
          // Nhóm size chỉ đếm mỗi bộ (màu) một lần, nên mỗi bộ chưa rõ góp đúng 1 vào "+?".
          if (!s.codes.has(code)) s.codes.set(code, { nhom: pg.nhomSize.length > 0 ? pg.nhomSize.join(' + ') : 'Chưa rõ nhóm size', soKhung: pg.soKhung, unknownPrints: pg.soKhung ? 0 : 1 });
          s.days.add(a.day);
          if (a.machine) s.mach.add(a.machine);
          cur.sets.set(sk, s);
        }
      } else {
        // Lệnh chưa có mã khung chạy nhiều ngày cùng công nghệ dùng chung bộ khung, không cộng dồn theo ngày.
        cur.looseFrames = Math.max(cur.looseFrames, a.soKhung ?? 0);
      }
      if (a.machine) cur.mach.add(a.machine);
      if (a.needDate && (!cur.need || a.needDate < cur.need)) cur.need = a.needDate;
      if (a.day < cur.firstDay) cur.firstDay = a.day;
      map.set(key, cur);
    }
    const toGroup = (nhom: string, g: { sizes: Set<string>; frames: number; unknown: number; prints: Set<string> }): WeekGroup => ({
      nhom, sizes: sortSizesNaturally(Array.from(g.sizes)), frames: g.frames, unknownPrints: g.unknown, prints: Array.from(g.prints),
    });
    return Array.from(map.values()).map(({ codes, mach, seasonsSet, mods, sets, looseFrames, ...rest }) => {
      const colorSets: WeekColorSet[] = Array.from(sets.values()).map((s) => {
        const codeList = Array.from(s.codes.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([code, v]) => ({ code, ...v }));
        return {
          printId: s.printId, print: s.print, season: s.season, techKey: s.techKey,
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
        seasons: Array.from(seasonsSet).sort(),
        groupSizes: groupTotals.map((g) => g.nhom).filter((n) => n !== 'Chưa rõ nhóm size'),
        machines: Array.from(mach).sort((x, y) => x.localeCompare(y, 'vi', { numeric: true })),
        models: Array.from(mods.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([model, v]) => ({ model, ...v })),
        colorSets,
      } as WeekItem;
    });
  }, [kehoachAssignments, dates]);

  // Lệnh trỏ vào hình in lẻ chưa có TLKT (vd 362971 màu 8977803: ORBIT #9643 + TRIBORD #9644) nên khung-can-chup
  // không có số khung; TLKT nằm ở hình in gộp cùng màu + mùa ("ORBIT + TRIBORD" #6236). Tra /khung?ref= như hộp duyệt.
  const [khungByRef, setKhungByRef] = useState<Map<string, KehoachKhungResponse>>(new Map());
  const unknownRefs = useMemo(
    () => Array.from(new Set(items.filter((i) => i.colorSets.some((s) => s.unknownCodes > 0)).map((i) => i.ref))).sort(),
    [items]
  );
  const unknownRefsKey = unknownRefs.join('|');
  useEffect(() => {
    const todo = unknownRefs.filter((ref) => !khungByRef.has(ref));
    if (todo.length === 0) return;
    const ctrl = new AbortController();
    void (async () => {
      for (const ref of todo) {
        if (ctrl.signal.aborted) return;
        try {
          const resp = await fetchKhungByRef(ref, undefined, ctrl.signal);
          if (!ctrl.signal.aborted) setKhungByRef((prev) => new Map(prev).set(ref, resp));
        } catch {
          // Tra lỗi thì giữ "chưa rõ".
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
      }
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownRefsKey]);

  const filledItems = useMemo(() => items.map((item) => {
    const resp = khungByRef.get(item.ref);
    if (!resp || !item.colorSets.some((s) => s.unknownCodes > 0)) return item;
    const added = new Map<string, number>(); // `${code}|${nhom}` -> số khung điền thêm
    const resolved = new Map<string, number>(); // `${code}|${nhom}` -> số hình in hết "chưa rõ"
    const colorSets = item.colorSets.map((s) => {
      if (s.unknownCodes === 0 || !s.techKey) return s;
      let filled = false;
      const codes = s.codes.map((c) => {
        if (c.soKhung) return c;
        const hit = extractChecklistFromKhungResponse(resp, s.techKey as KehoachTechnology, s.season, c.code, s.colors);
        if (!hit?.keys.length) return c;
        filled = true;
        added.set(`${c.code}|${c.nhom}`, (added.get(`${c.code}|${c.nhom}`) ?? 0) + hit.keys.length);
        resolved.set(`${c.code}|${c.nhom}`, (resolved.get(`${c.code}|${c.nhom}`) ?? 0) + (c.unknownPrints ?? 1));
        return { ...c, soKhung: hit.keys.length };
      });
      if (!filled) return s;
      return {
        ...s, codes, framesFromTlkt: true,
        frames: codes.reduce((sum, c) => sum + (c.soKhung ?? 0), 0),
        unknownCodes: codes.filter((c) => !c.soKhung).length,
      };
    });
    if (added.size === 0) return item;
    const extra = Array.from(added.values()).reduce((a, b) => a + b, 0);
    const bump = <G extends { nhom: string; frames: number; unknownPrints: number }>(g: G, n: number, r: number): G =>
      n > 0 ? { ...g, frames: g.frames + n, unknownPrints: Math.max(0, g.unknownPrints - r) } : g;
    const byNhom = new Map<string, { n: number; r: number }>();
    for (const [k, n] of added) {
      const nhom = k.slice(k.indexOf('|') + 1);
      const cur = byNhom.get(nhom) ?? { n: 0, r: 0 };
      byNhom.set(nhom, { n: cur.n + n, r: cur.r + (resolved.get(k) ?? 1) });
    }
    return {
      ...item, colorSets, frames: item.frames + extra,
      frameList: item.frameList.map((f) => {
        const n = Array.from(added.entries()).filter(([k]) => k.startsWith(`${f.code}|`)).reduce((a, [, v]) => a + v, 0);
        return n > 0 ? { ...f, soKhung: f.soKhung + n, groups: f.groups.map((g) => bump(g, added.get(`${f.code}|${g.nhom}`) ?? 0, resolved.get(`${f.code}|${g.nhom}`) ?? 1)) } : f;
      }),
      groupTotals: item.groupTotals.map((g) => bump(g, byNhom.get(g.nhom)?.n ?? 0, byNhom.get(g.nhom)?.r ?? 0)),
    };
  }), [items, khungByRef]);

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

  // Phiếu của từng dòng (mã hàng + công nghệ) trong tuần, để phiếu cũ cùng mã hàng không kéo trạng thái.
  const reqIdsByKey = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const a of kehoachAssignments) {
      if (!a.requestId || !dates.includes(a.day)) continue;
      const k = `${refKey(a.ref)}|${refKey(a.technologyLabel || 'Chưa có công nghệ')}`;
      m.set(k, (m.get(k) ?? new Set<string>()).add(a.requestId));
    }
    return m;
  }, [kehoachAssignments, dates]);

  const rows = useMemo(
    () =>
      filledItems
        .map((i) => {
          // Trạng thái lấy từ ô tích trên phiếu (nguồn chung). Màu theo file Phòng Bảng chỉ để xem chi tiết.
          const status = frameShotSummary(requests, i.ref, i.tech, reqIdsByKey.get(i.key)).status;
          if (!planReady) return { ...i, status };
          const refRows = screenRowsForRef(plan, i.ref, i.customer) ?? [];
          const colorSets = i.colorSets.map((s) => ({ ...s, shots: s.colors.map((color) => ({ color, ...colorShotFromPlan(refRows, i.tech, color, s.codes.map((c) => c.nhom)) })) }));
          return { ...i, colorSets, status };
        })
        .sort((a, b) => (a.need ?? a.firstDay).localeCompare(b.need ?? b.firstDay) || a.ref.localeCompare(b.ref)),
    [filledItems, plan, planReady, requests, reqIdsByKey]
  );
  const shown = rows.filter((r) => filter === 'ALL' || r.status !== 'done');
  const total = new Set(rows.map((r) => refKey(r.ref))).size;
  const doneCount = rows.filter((r) => r.status === 'done').length;
  const todoCount = rows.filter((r) => r.status !== 'done').length;

  const urgent = requests.filter((r) => isOpenUrgentRequest(r) || (r.type === 'AD_HOC' && r.status !== 'DA_XONG' && !r.orderCancelled));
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
    iso === TODAY ? 'Hôm nay' : iso === addIsoDays(TODAY, 1) ? 'Ngày mai' : iso < TODAY ? 'Đã qua' : null;

  const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-cobalt';
  const dot: Record<ShotStatus, string> = { done: STATUS_TILE_TONE.done, missing: STATUS_TILE_TONE.todo, unknown: STATUS_TILE_TONE.unknown };
  const statusText: Record<ShotStatus, string> = { done: 'Đã chụp', missing: 'Chưa chụp', unknown: 'Chưa rõ' };
  const syncedLabel = planInfo.syncedAt
    ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(planInfo.syncedAt))
    : '';
  const planNote = planInfo.syncError || planInfo.error
    ? { warn: true, text: planReady ? `Lần đọc file Phòng Bảng gần nhất bị lỗi, đang hiện bản cũ (${planInfo.syncError ?? planInfo.error})` : `Chưa đọc được file Phòng Bảng (${planInfo.syncError ?? planInfo.error})` }
    : planReady
      ? { warn: false, text: `Phòng Bảng cập nhật ${syncedLabel} · ô xanh là đã tích chụp` }
      : refs.length > 0 ? { warn: false, text: 'Đang đọc file Phòng Bảng…' } : null;

  const rowsByDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const d = r.need ?? r.firstDay;
    rowsByDay.set(d, [...(rowsByDay.get(d) ?? []), r]);
  }
  const rapNeeded = new Set(rows.filter((r) => { const x = getRegisterFrame(registerFrames, r.ref); return !x || x.status === 'CHUA_CO'; }).map((r) => refKey(r.ref))).size;
  const isPastMissing = (day: string, status: ShotStatus) => day < TODAY && status === 'missing';
  const overdue = rows.filter((r) => isPastMissing(r.need ?? r.firstDay, r.status)).length;
  const later = rows.filter((r) => (r.need ?? r.firstDay) > dates[dates.length - 1]).length;
  const jumpToDay = (d: string) => {
    if (filter === 'TODO' && !(rowsByDay.get(d) ?? []).some((r) => r.status !== 'done')) setFilter('ALL');
    window.setTimeout(() => document.getElementById(`week-day-${d}`)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-4">
        <PageHeader icon="week" title="Việc tuần này" meta={`${ddmm(dates[0])} – ${ddmm(dates[dates.length - 1])}`}>
          {canForceSync && (
            <button
              type="button"
              onClick={forceSync}
              disabled={syncing}
              className={`min-h-9 shrink-0 rounded-lg border border-ink-border bg-white px-3 text-sm font-medium text-ink-charcoal hover:bg-ink-well disabled:opacity-60 ${focus}`}
            >
              {syncing ? 'Đang đọc…' : 'Đồng bộ ngay'}
            </button>
          )}
        </PageHeader>

        <nav aria-label="Tải việc theo ngày" className="rounded-xl border border-ink-border bg-white p-3 sm:p-4">
          <ol className="grid grid-cols-7 gap-1 sm:gap-2">
            {dates.map((d) => {
              const list = rowsByDay.get(d) ?? [];
              const todo = list.filter((r) => r.status !== 'done').length;
              const isToday = d === TODAY;
              const isPastTodo = list.some((r) => isPastMissing(d, r.status));
              return (
                <li key={d} className="min-w-0">
                  <button
                    type="button"
                    disabled={list.length === 0}
                    onClick={() => jumpToDay(d)}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={`${isToday ? 'Hôm nay, ' : isPastTodo ? 'Tồn ngày trước, ' : ''}${weekday(d)} ${ddmm(d)}: ${list.length} mã, ${todo} chưa chụp`}
                    className={`flex h-full w-full flex-col gap-2 rounded-lg px-1 pb-2 pt-1.5 text-left transition-colors sm:px-2 ${focus} ${
                      isToday
                        ? 'bg-ink-cobalt-soft'
                        : isPastTodo
                          ? 'bg-red-50/75 ring-1 ring-inset ring-red-200 enabled:hover:bg-red-50'
                          : 'enabled:hover:bg-ink-well'
                    } disabled:cursor-default`}
                  >
                    <span className="flex flex-col leading-tight">
                      <span className={`text-xs font-medium ${isToday ? 'text-ink-cobalt' : isPastTodo ? 'text-red-800' : 'text-ink-charcoal'}`}>{weekday(d)}</span>
                      <span className={`text-xs tabular-nums ${isPastTodo ? 'text-red-700' : 'text-ink-muted'}`}>{ddmm(d)}</span>
                    </span>
                    <span aria-hidden className="flex min-h-8 flex-wrap content-start gap-[3px]">
                      {list.slice(0, 24).map((r) => (
                        <span
                          key={r.key}
                          className={`size-2 rounded-[2px] sm:size-2.5 ${isPastMissing(d, r.status) ? 'bg-red-500' : dot[r.status]}`}
                        />
                      ))}
                      {list.length > 24 && <span className="text-xs leading-none text-ink-muted">+{list.length - 24}</span>}
                    </span>
                    <span className="text-xs tabular-nums text-ink-muted">
                      {list.length === 0 ? 'Trống' : todo > 0 ? <><span className={`font-semibold ${isPastTodo ? 'text-red-700' : 'text-amber-900'}`}>{todo}</span>/{list.length}</> : <span className="text-emerald-800">Xong</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink-border pt-3 text-xs text-ink-muted">
            <span className="tabular-nums"><span className="font-semibold text-ink-charcoal">{doneCount}/{rows.length}</span> bộ đã chụp, {total} mã hàng</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className={`size-2 rounded-[2px] ${dot.done}`} />Đã chụp</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className={`size-2 rounded-[2px] ${dot.missing}`} />Chưa chụp</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] bg-red-500" />Tồn ngày trước</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className={`size-2 rounded-[2px] ${dot.unknown}`} />Chưa rõ</span>
            {(overdue > 0 || later > 0) && (
              <span className={overdue > 0 ? 'font-medium text-red-700' : 'text-amber-900'}>
                {overdue > 0 ? `${overdue} mã tồn ngày trước` : ''}{overdue > 0 && later > 0 ? ', ' : ''}{later > 0 ? `${later} mã cần sau tuần` : ''}
              </span>
            )}
          </div>
          <p className="mt-2 text-xs text-ink-muted">{rapNeeded} mã còn cần khung rập (chưa có rập). Cùng mã và công nghệ chạy nhiều máy chỉ tính một bộ khung</p>
        </nav>

        {(planNote || syncMsg) && (
          <div role="status" className="flex flex-col gap-1 text-xs">
            {syncMsg && <p className={syncMsg.error ? 'text-red-800' : 'text-emerald-800'}>{syncMsg.text}</p>}
            {planNote && <p className={planNote.warn ? 'text-amber-900' : 'text-ink-muted'}>{planNote.text}</p>}
          </div>
        )}
      </header>

      <section aria-label="Việc phát sinh" className="flex flex-col gap-2">
        <div className="grid divide-y divide-ink-border overflow-hidden rounded-xl border border-ink-border bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {blocks.map((b) => {
            const active = openBlock === b.id;
            return (
              <button
                key={b.id}
                type="button"
                aria-expanded={active}
                onClick={() => setOpenBlock(active ? null : b.id)}
                className={`flex min-h-11 items-center justify-between gap-3 px-4 text-left text-sm transition-colors ${focus} ${active ? 'bg-ink-well' : 'hover:bg-ink-well/60'}`}
              >
                <span className={b.list.length > 0 ? 'font-medium text-ink-charcoal' : 'text-ink-muted'}>{b.title}</span>
                <span className={`tabular-nums ${b.list.length > 0 ? 'font-semibold text-amber-900' : 'text-ink-muted'}`}>{b.list.length}</span>
              </button>
            );
          })}
        </div>
        {openInfo && (
          <div className="rounded-xl border border-ink-border bg-white px-4 py-3">
            {openInfo.list.length === 0 ? (
              <p className="text-sm text-ink-muted">Không có {openInfo.title.toLowerCase()}</p>
            ) : (
              <ul className="divide-y divide-ink-border text-sm text-ink-charcoal">
                {openInfo.list.slice(0, 10).map((t, idx) => <li key={idx} className="py-2">{t}</li>)}
              </ul>
            )}
            {openInfo.list.length > 0 && (
              <button type="button" onClick={() => onNavigate?.(openInfo.tab)} className={`mt-1 min-h-9 text-sm font-medium text-ink-cobalt hover:underline underline-offset-2 ${focus}`}>
                {openInfo.list.length > 10 ? `Xem đủ ${openInfo.list.length} mục` : 'Mở màn chi tiết'}
              </button>
            )}
          </div>
        )}
      </section>

      <section aria-label="Lịch chụp theo ngày cần" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink-charcoal">Lịch chụp theo ngày cần</h2>
          <div role="group" aria-label="Lọc mã" className="inline-flex rounded-lg bg-ink-well p-0.5">
            {([['TODO', 'Chưa chụp', todoCount], ['ALL', 'Tất cả', rows.length]] as const).map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={`min-h-9 rounded-md px-3 text-sm transition-colors ${focus} ${
                  filter === id ? 'bg-white font-medium text-ink-charcoal shadow-2xs' : 'text-ink-muted hover:text-ink-charcoal'
                }`}
              >
                {label} <span className="tabular-nums text-ink-muted">{n}</span>
              </button>
            ))}
          </div>
        </div>

        {days.length === 0 ? (
          <p className="rounded-xl border border-dashed border-ink-border px-4 py-8 text-center text-sm text-ink-muted">
            {rows.length === 0 ? 'Chưa có mã nào trong lịch Kế hoạch tuần này' : filter === 'TODO' ? 'Tất cả mã trong tuần đã chụp' : 'Không có mã nào'}
          </p>
        ) : (
          days.map(([day, list]) => {
            const hasPastTodo = list.some((r) => isPastMissing(day, r.status));
            const label = hasPastTodo ? 'Tồn ngày trước' : dayLabel(day);
            return (
              <div key={day} id={`week-day-${day}`} role="group" aria-label={`Cần ngày ${ddmm(day)}`} className="flex min-w-0 scroll-mt-20 flex-col gap-2">
                <h3 className={`flex items-baseline gap-2 border-b pb-2 text-sm ${hasPastTodo ? 'border-red-200' : 'border-ink-border'}`}>
                  <span className={`font-semibold ${hasPastTodo ? 'text-red-700' : day === TODAY ? 'text-ink-cobalt' : 'text-ink-charcoal'}`}>{label ?? weekday(day)}</span>
                  <span className={`tabular-nums ${hasPastTodo ? 'text-red-700/80' : 'text-ink-muted'}`}>{label ? `${weekday(day)} ` : ''}{ddmm(day)}</span>
                  <span className={`ml-auto text-xs tabular-nums ${hasPastTodo ? 'font-medium text-red-700' : 'text-ink-muted'}`}>{list.length} mã</span>
                </h3>
                <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {list.map((r) => {
                    const isOverdueCard = isPastMissing(day, r.status);
                    const sizeSummary = r.groupSizes.length > 0
                      ? `${r.groupSizes.slice(0, 2).join(', ')}${r.groupSizes.length > 2 ? ` +${r.groupSizes.length - 2}` : ''}`
                      : null;
                    const chips = r.colorSets.flatMap((s) => s.colors.map((color) => ({
                      id: `${s.printId}-${color}`, color, frames: s.frames,
                      st: (s.shots.find((x) => x.color === color)?.status ?? 'unknown') as ShotStatus,
                    })));
                    return (
                      <li key={r.key} className="min-w-0">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => setOpenKey(r.key)}
                          className={`flex h-full w-full flex-col gap-2 rounded-xl border p-3 text-left transition-colors ${focus} ${
                            isOverdueCard
                              ? 'border-red-300 bg-red-50/45 hover:border-red-400 hover:bg-red-50/70'
                              : 'border-ink-border bg-white hover:border-slate-300 hover:bg-ink-paper'
                          }`}
                        >
                          <span className="flex w-full items-start gap-2">
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="break-all text-sm font-semibold text-ink-charcoal">{r.ref}</span>
                                {r.seasons.length > 0 && (
                                  <span className="rounded-md border border-ink-border bg-ink-paper px-1.5 py-0.5 text-[11px] font-medium text-ink-charcoal">
                                    {r.seasons.join(', ')}
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-ink-muted">
                                {r.tech} · {r.frames > 0 ? `${r.frames} khung` : 'chưa rõ số khung'}{sizeSummary ? ` · ${sizeSummary}` : ''}
                              </span>
                              {(() => {
                                const rap = getRegisterFrame(registerFrames, r.ref);
                                const need = !rap || rap.status === 'CHUA_CO';
                                return (
                                  <span className={`mt-0.5 block truncate text-xs ${need ? 'text-amber-900' : 'text-ink-muted'}`}>
                                    {need ? 'Cần 1 khung rập' : registerFrameLabel(rap)}
                                  </span>
                                );
                              })()}
                            </span>
                            <span className={`flex shrink-0 items-center gap-1.5 pt-0.5 text-xs ${isOverdueCard ? 'font-semibold text-red-700' : 'text-ink-charcoal'}`}>
                              <span aria-hidden className={`size-2 rounded-[2px] ${isOverdueCard ? 'bg-red-600' : dot[r.status]}`} />
                              {isOverdueCard ? 'Tồn ngày trước' : statusText[r.status]}
                            </span>
                          </span>
                          {chips.length > 0 && (
                            <span className="flex flex-wrap gap-1">
                              {chips.map((c) => (
                                <span
                                  key={c.id}
                                  title={`${c.color}: ${statusText[c.st].toLowerCase()}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-ink-border px-1.5 py-0.5 text-xs tabular-nums text-ink-charcoal"
                                >
                                  <span aria-hidden className={`size-1.5 rounded-[2px] ${dot[c.st]}`} />
                                  <span className="font-medium">{c.color}</span>
                                  <span className="text-ink-muted">{c.frames > 0 ? c.frames : '?'}</span>
                                  <span className="sr-only">khung, {statusText[c.st].toLowerCase()}</span>
                                </span>
                              ))}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })
        )}
      </section>

      {/* Mã khung theo lịch Kế hoạch (đã chốt / dự kiến): xem theo từng mã khung thay vì theo mã hàng. */}
      <PlannedFramesPanels search="" tech="ALL" machine="ALL" syncing={realtimeSync.loading} onOpen={(ref) => setFullListRef(ref)} />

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
