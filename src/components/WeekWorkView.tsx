import { useEffect, useMemo, useState } from 'react';
import { addIsoDays, TODAY } from '../data/seedData';
import { lookupScreenRoomPlans } from '../services/screenRoomPlan';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { refKey, shotStatusFromPlan, type ShotStatus } from '../utils/screenRoomStatus';

interface WeekItem {
  key: string;
  ref: string;
  customer: string;
  tech: string;
  frames: number;
  frameCodes: string[];
  groupSizes: string[];
  machines: string[];
  need: string | null;
  firstDay: string;
}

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
  const { kehoachAssignments, requests, disposals, shortageAlerts, currentRole } = useKhungBan();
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
  const dates = useMemo(() => Array.from({ length: 7 }, (_, i) => addIsoDays(TODAY, i)), []);
  const [filter, setFilter] = useState<'ALL' | 'TODO'>('TODO');
  const [plan, setPlan] = useState<Map<string, ScreenRoomPlanRow[]> | null>(null);
  const [planInfo, setPlanInfo] = useState<{ source: string | null; syncedAt: string | null; syncError: string | null; error: string | null }>(
    { source: null, syncedAt: null, syncError: null, error: null }
  );

  const items = useMemo(() => {
    const map = new Map<string, WeekItem & { codes: Set<string>; sizes: Set<string>; mach: Set<string> }>();
    for (const a of kehoachAssignments) {
      if (!dates.includes(a.day)) continue;
      const tech = a.technologyLabel || 'Chưa có công nghệ';
      const key = `${refKey(a.ref)}|${refKey(tech)}`;
      const cur = map.get(key) ?? {
        key, ref: a.ref, customer: a.customer, tech, frames: 0, frameCodes: [], groupSizes: [], machines: [],
        need: null, firstDay: a.day, codes: new Set<string>(), sizes: new Set<string>(), mach: new Set<string>(),
      };
      const code = a.frameCode ?? '';
      // Cùng mã và cùng công nghệ dùng chung một bộ khung: mỗi mã khung chỉ tính một lần.
      if (!code || !cur.codes.has(code)) cur.frames += a.soKhung ?? 0;
      if (code) cur.codes.add(code);
      for (const g of a.nhomSize) cur.sizes.add(g);
      if (a.machine) cur.mach.add(a.machine);
      if (a.needDate && (!cur.need || a.needDate < cur.need)) cur.need = a.needDate;
      if (a.day < cur.firstDay) cur.firstDay = a.day;
      map.set(key, cur);
    }
    return Array.from(map.values()).map(({ codes, sizes, mach, ...rest }) => ({
      ...rest, frameCodes: Array.from(codes).sort(), groupSizes: Array.from(sizes), machines: Array.from(mach).sort((x, y) => x.localeCompare(y, 'vi', { numeric: true })),
    }));
  }, [kehoachAssignments, dates]);

  const refs = useMemo(() => Array.from(new Set(items.map((i) => refKey(i.ref)))).sort(), [items]);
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
          const status = planReady ? shotStatusFromPlan(plan?.get(refKey(i.ref)) ?? [], i) : ('unknown' as ShotStatus);
          return { ...i, status };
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
  const openShortage = shortageAlerts.filter((a) => a.status === 'OPEN');

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header>
        <h1 className="text-lg font-semibold text-ink-charcoal">Việc tuần này</h1>
        <p className="mt-0.5 text-xs text-ink-muted">
          7 ngày từ {ddmm(TODAY)}. Mã, số khung, ngày cần lấy từ lịch API Kế hoạch. Đã chụp hay chưa lấy từ file Phòng Bảng: ô tô xanh lá là đã chụp, màu khác là chưa. Chỉ để xem.
        </p>
        {planReady && (
          <p className="mt-1 text-xs text-ink-muted">
            File Phòng Bảng: {planInfo.source}
            {planInfo.syncedAt ? ` · cập nhật lúc ${planInfo.syncedAt.slice(0, 16).replace('T', ' ')} (UTC)` : ''}
          </p>
        )}
        {(planInfo.syncError || planInfo.error) && (
          <p role="status" className="mt-1 text-xs text-amber-900">
            {planReady ? `Lần đọc file gần nhất bị lỗi (${planInfo.syncError ?? planInfo.error}), đang hiện bản cũ.` : `Chưa đọc được file Phòng Bảng (${planInfo.syncError ?? planInfo.error}), nên chưa biết mã nào đã chụp.`}
          </p>
        )}
        {canForceSync && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={forceSync}
              disabled={syncing}
              className="min-h-8 rounded-lg border border-ink-border bg-white px-3 text-xs font-semibold text-ink-charcoal hover:bg-ink-well disabled:opacity-60"
            >
              {syncing ? 'Đang đọc file…' : 'Đồng bộ ngay'}
            </button>
            {syncMsg && <span role="status" className={`text-xs ${syncMsg.error ? 'text-red-800' : 'text-emerald-800'}`}>{syncMsg.text}</span>}
          </div>
        )}
        {!planReady && !planInfo.error && refs.length > 0 && <p className="mt-1 text-xs text-ink-muted">Đang đọc file Phòng Bảng…</p>}
      </header>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[
          { label: 'Mã cần chụp trong tuần', value: total, hint: 'mỗi mã còn cần thêm 1 khung rập' },
          { label: 'Đã chụp', value: doneCount, hint: 'theo ô tô xanh trong file' },
          { label: 'Chưa chụp', value: todoCount, hint: 'kể cả mã chưa có dòng trong file' },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-ink-border bg-white px-3 py-2.5">
            <dt className="text-xs text-ink-muted">{k.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums text-ink-charcoal">{k.value}</dd>
            <p className="text-xs text-ink-muted">{k.hint}</p>
          </div>
        ))}
      </dl>

      <section aria-label="Việc phát sinh" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { title: 'Báo gấp / sự cố', list: urgent.map((r) => `${r.styleCode} · ${r.framesCount} khung${r.adHocReason ? ` · ${r.adHocReason}` : ''}`), tab: 'schedule' as const },
          { title: 'Mẫu chờ chụp', list: samples.map((r) => `${r.styleCode} · ${r.framesCount} khung · cần ${ddmm(r.neededDate)}`), tab: 'schedule' as const },
          { title: 'Đề nghị hủy khung', list: pendingDisposals.map((d) => `${d.styleCode} · ${d.framesCount ?? 1} khung`), tab: 'disposal' as const },
          { title: 'Báo thiếu khung nhôm', list: openShortage.map((a) => `${a.machineTech} · ${a.frameSize} · cần ${a.quantityNeeded}`), tab: 'disposal' as const },
        ].map((b) => (
          <div key={b.title} className="rounded-xl border border-ink-border bg-white px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-charcoal">{b.title}</h2>
              <span className="text-sm font-semibold tabular-nums text-ink-charcoal">{b.list.length}</span>
            </div>
            {b.list.length === 0 ? (
              <p className="mt-1 text-xs text-ink-muted">Không có</p>
            ) : (
              <ul className="mt-1 space-y-0.5 text-xs text-ink-charcoal">
                {b.list.slice(0, 4).map((t, idx) => <li key={idx} className="truncate">{t}</li>)}
                {b.list.length > 4 && (
                  <li>
                    <button type="button" onClick={() => onNavigate?.(b.tab)} className="text-ink-cobalt underline-offset-2 hover:underline">
                      Xem thêm {b.list.length - 4} mục
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        ))}
      </section>

      <section className="min-w-0 rounded-xl border border-ink-border bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2.5">
          <div role="group" aria-label="Lọc mã" className="flex flex-wrap gap-1.5">
            {([['TODO', 'Chưa chụp'], ['ALL', 'Tất cả']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={`min-h-8 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  filter === id ? 'border-ink-cobalt bg-ink-cobalt text-white' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-muted">Sắp theo ngày cần. Cùng mã và công nghệ chạy nhiều máy chỉ tính một bộ khung.</p>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-muted">
            {rows.length === 0 ? 'Chưa có mã nào trong lịch Kế hoạch 7 ngày tới.' : 'Không có mã nào khớp bộ lọc.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-ink-well text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Cần</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Mã hàng</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Công nghệ</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Số khung</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Mã khung · nhóm size</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Lên máy</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const when = r.need ?? r.firstDay;
                  return (
                    <tr key={r.key} className="border-t border-ink-border align-top">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {weekday(when)} {ddmm(when)}
                        {!r.need && <span className="block text-ink-muted">chưa có ngày cần</span>}
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-mono font-semibold text-ink-charcoal">{r.ref}</span>
                        <span className="block text-ink-muted">{r.customer}</span>
                      </td>
                      <td className="px-3 py-2">{r.tech}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.frames > 0 ? r.frames : '–'}</td>
                      <td className="px-3 py-2">
                        {r.frameCodes.length > 0 ? r.frameCodes.join(', ') : <span className="text-ink-muted">chưa có mã khung</span>}
                        <span className="block text-ink-muted">
                          {r.groupSizes.length > 0 ? r.groupSizes.join(' · ') : 'API chưa có nhóm size'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {ddmm(r.firstDay)}
                        <span className="block text-ink-muted">{r.machines.join(', ') || 'chưa có máy'}</span>
                      </td>
                      <td className="px-3 py-2">
                        {r.status === 'done' ? (
                          <span className="inline-block rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">Đã chụp</span>
                        ) : r.status === 'missing' ? (
                          <span className="inline-block rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                            Chưa chụp
                          </span>
                        ) : (
                          <span className="inline-block rounded bg-ink-well px-2 py-0.5 text-ink-charcoal">Chưa đọc được file</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
