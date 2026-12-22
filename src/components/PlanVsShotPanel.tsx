import { useEffect, useMemo, useState } from 'react';
import { FileXls, MagnifyingGlass } from '@phosphor-icons/react';
import { addIsoDays, formatVnDateFull, getWeekMonday, TODAY } from '../data/seedData';
import { lookupScreenRoomShotsBetween } from '../services/screenRoomPlan';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { exportPlanVsShotExcel } from '../utils/excelUtils';
import { buildPlanVsShot, planVsShotLabel, planVsShotPercents, type PlanVsShotResult, type PlanVsShotRow } from '../utils/planVsShot';
import { FeatureIcon } from './FeatureIcon';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';

const POLL_MS = 60_000;
const MAX_SPAN_DAYS = 186;
const FILE_MIN_DATE = '2026-04-01';
// Phiếu đã xong chỉ giữ 6 tháng: xem xa hơn thì mã đúng kế hoạch sẽ bị tính nhầm là phát sinh.
const MIN_DATE = [FILE_MIN_DATE, addIsoDays(TODAY, -MAX_SPAN_DAYS)].sort()[1];

type Period = 'DAY' | 'WEEK' | 'MONTH' | 'CUSTOM';
type Filter = 'ALL' | 'OK' | 'MISSING' | 'EXTRA';

const FILTERS: { id: Filter; label: string; results: PlanVsShotResult[] }[] = [
  { id: 'ALL', label: 'Tất cả', results: [] },
  { id: 'OK', label: 'Đúng', results: ['DUNG', 'THIEU', 'DU', 'KHAC_CN'] },
  { id: 'MISSING', label: 'Chưa chụp', results: ['CHUA_CHUP'] },
  { id: 'EXTRA', label: 'Phát sinh', results: ['NGOAI_KH', 'CHUP_THEM'] },
];

// Nhãn kết quả: chấm màu + nền nhạt. Đúng (kể cả thiếu/dư/khác CN) xanh, chưa chụp đỏ, phát sinh vàng/xám.
const BADGE: Record<PlanVsShotResult, { chip: string; dot: string }> = {
  DUNG: { chip: 'bg-emerald-50 text-emerald-900', dot: 'bg-emerald-600' },
  THIEU: { chip: 'bg-emerald-50 text-emerald-900', dot: 'bg-emerald-300' },
  DU: { chip: 'bg-emerald-50 text-emerald-900', dot: 'bg-emerald-300' },
  KHAC_CN: { chip: 'bg-emerald-50 text-emerald-900 border border-dashed border-emerald-300', dot: 'bg-emerald-200' },
  CHUA_CHUP: { chip: 'bg-red-50 text-red-800', dot: 'border-[1.5px] border-red-700' },
  CHUA_TOI_NGAY: { chip: 'bg-ink-paper text-ink-muted', dot: 'border-[1.5px] border-ink-muted' },
  XONG_TRUOC_KY: { chip: 'bg-ink-paper text-ink-muted', dot: 'bg-ink-border' },
  NGOAI_KH: { chip: 'bg-amber-100 text-amber-900', dot: 'bg-amber-500' },
  CHUP_THEM: { chip: 'bg-ink-well text-ink-muted', dot: 'bg-gray-400' },
};

// Thanh tỷ lệ khung đã chụp, theo thứ tự: đúng → thiếu/dư → khác CN → ngoài KH → chụp thêm.
const SEGMENTS: { label: string; results: PlanVsShotResult[]; color: string }[] = [
  { label: 'Đúng', results: ['DUNG'], color: 'bg-emerald-600' },
  { label: 'Thiếu / dư', results: ['THIEU', 'DU'], color: 'bg-emerald-300' },
  { label: 'Đúng mã · khác công nghệ', results: ['KHAC_CN'], color: 'bg-emerald-200' },
  { label: 'Ngoài kế hoạch', results: ['NGOAI_KH'], color: 'bg-amber-500' },
  { label: 'Chụp thêm', results: ['CHUP_THEM'], color: 'bg-gray-400' },
];

const CHIP_TONE: Record<Filter, string> = {
  ALL: 'bg-white text-ink-charcoal ring-ink-border',
  OK: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  MISSING: 'bg-red-50 text-red-800 ring-red-200',
  EXTRA: 'bg-amber-50 text-amber-900 ring-amber-200',
};

function monthRange(day: string): [string, string] {
  const first = `${day.slice(0, 7)}-01`;
  const nextFirst = addIsoDays(first, 32).slice(0, 7) + '-01';
  return [first, addIsoDays(nextFirst, -1)];
}

const shortDays = (days: string[]) => days.map((d) => formatVnDateFull(d).slice(0, 5)).join(', ');

function Cell({ frames, days, note }: { frames: number; days: string[]; note?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-semibold tabular-nums">{frames} khung</span>
      <span className="text-xs tabular-nums text-ink-muted">
        {shortDays(days)}
        {note ? ` · Ghi chú: ${note}` : ''}
      </span>
    </div>
  );
}

function Progress({ row }: { row: PlanVsShotRow }) {
  const shot = row.shot?.frames ?? 0;
  const plan = row.plan?.frames ?? 0;
  let bar;
  if (!row.plan) bar = <div className={`h-2 flex-1 rounded-full ${row.result === 'NGOAI_KH' ? 'bg-amber-500' : 'bg-gray-400'}`} />;
  else if (row.result === 'CHUA_TOI_NGAY') bar = <div className="h-2 flex-1 rounded-full border-[1.5px] border-dashed border-ink-border" />;
  else if (row.result === 'CHUA_CHUP') bar = <div className="h-2 flex-1 rounded-full border-[1.5px] border-dashed border-red-300" />;
  else
    bar = (
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-well">
        <div className={`h-full rounded-full ${row.result === 'KHAC_CN' ? 'bg-emerald-300' : 'bg-emerald-600'}`} style={{ width: `${plan ? Math.min(100, (shot / plan) * 100) : 0}%` }} />
      </div>
    );
  return (
    <div className="flex items-center gap-2" aria-label={`Chụp ${shot} trên ${row.plan ? plan : 'không có'} khung kế hoạch`}>
      {bar}
      <span className="w-12 text-right text-xs tabular-nums text-ink-muted">
        {row.shot ? shot : 0} / {row.plan ? plan : '–'}
      </span>
    </div>
  );
}

/** Đối chiếu mã kế hoạch với mã đã tô xanh trong file Phòng Bảng; % tính trên tổng khung đã chụp. Chỉ admin thấy. */
export function PlanVsShotPanel() {
  const { requests, kehoachAssignments } = useKhungBan();
  const [period, setPeriod] = useState<Period>('WEEK');
  const [day, setDay] = useState(TODAY);
  const [custom, setCustom] = useState<[string, string]>([getWeekMonday(TODAY), TODAY]);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  // Dòng xanh gắn với khoảng ngày đã tải: đổi kỳ thì không tính số mới trên dữ liệu kỳ cũ.
  const [loaded, setLoaded] = useState<{ range: string; syncedAt: string | null; rows: ScreenRoomPlanRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRef, setOpenRef] = useState<string | null>(null);

  const [from, to] = useMemo<[string, string]>(() => {
    if (period === 'DAY') return [day, day];
    if (period === 'WEEK') {
      const monday = getWeekMonday(TODAY);
      return [monday, addIsoDays(monday, 6)];
    }
    if (period === 'MONTH') return monthRange(TODAY);
    return custom;
  }, [period, day, custom]);
  const rangeError = from > to ? 'Ngày bắt đầu phải trước ngày kết thúc.' : from < MIN_DATE ? `Chỉ xem được từ ${formatVnDateFull(MIN_DATE)}.` : null;

  useEffect(() => {
    if (rangeError) return;
    const ctrl = new AbortController();
    const load = () =>
      lookupScreenRoomShotsBetween(from, to, ctrl.signal)
        .then((res) => {
          const range = `${from}|${to}`;
          // Lần làm mới không có gì đổi thì giữ nguyên, khỏi tính lại cả bảng.
          setLoaded((prev) => (prev && prev.range === range && prev.syncedAt === res.syncedAt && prev.rows.length === res.rows.length ? prev : { range, syncedAt: res.syncedAt, rows: res.rows }));
          setError(null);
        })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Không đọc được file Phòng Bảng.');
        });
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
    };
  }, [from, to, rangeError]);

  const ready = !rangeError && loaded?.range === `${from}|${to}`;
  const rows = ready ? loaded.rows : null;
  const summary = useMemo(() => buildPlanVsShot(rows ?? [], requests, from, to, kehoachAssignments, TODAY), [rows, requests, from, to, kehoachAssignments]);
  const percents = planVsShotPercents(summary);
  const inPlanFrames = summary.shotFrames - summary.extraFrames;
  const framesOf = (results: PlanVsShotResult[]) => summary.rows.reduce((n, r) => n + (results.includes(r.result) ? (r.shot?.frames ?? 0) : 0), 0);
  const inPlanCodes = summary.rows.filter((r) => r.plan && r.shot).length;
  const missingCodes = summary.rows.filter((r) => r.result === 'CHUA_CHUP').length;
  const shotCodes = summary.rows.filter((r) => r.shot).length;
  const countOf = (f: (typeof FILTERS)[number]) => (f.id === 'ALL' ? summary.rows.length : summary.rows.filter((r) => f.results.includes(r.result)).length);
  const active = FILTERS.find((f) => f.id === filter)!;
  const needle = query.trim().toUpperCase();
  const visible = summary.rows.filter(
    (r) =>
      (filter === 'ALL' || active.results.includes(r.result)) &&
      (!needle || (r.plan?.styleCode ?? '').toUpperCase().includes(needle) || (r.shot?.ref ?? '').toUpperCase().includes(needle))
  );

  const setCustomDay = (index: 0 | 1, value: string) => {
    if (!value) return;
    setCustom((prev) => {
      const next: [string, string] = [...prev];
      next[index] = value;
      // Giữ khoảng tối đa 186 ngày: kéo đầu kia theo.
      if (index === 0 && next[1] > addIsoDays(value, MAX_SPAN_DAYS)) next[1] = addIsoDays(value, MAX_SPAN_DAYS);
      if (index === 1 && next[0] < addIsoDays(value, -MAX_SPAN_DAYS)) next[0] = addIsoDays(value, -MAX_SPAN_DAYS);
      return next;
    });
  };

  return (
    <section aria-labelledby="plan-vs-shot-title" className="min-w-0 overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <header className="flex flex-col gap-3 border-b border-ink-border px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 id="plan-vs-shot-title" className="flex items-center gap-2 text-base font-semibold text-ink-charcoal sm:text-lg">
            <FeatureIcon name="schedule" size="section" />
            Chụp theo kế hoạch và phát sinh
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            {from === to ? formatVnDateFull(from) : `${formatVnDateFull(from)} – ${formatVnDateFull(to)}`} · theo ô tô xanh trong file Phòng Bảng
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Chọn kỳ" className="inline-flex rounded-lg border border-ink-border bg-ink-paper p-0.5 text-xs font-medium">
            {(
              [
                { id: 'DAY', label: 'Ngày' },
                { id: 'WEEK', label: 'Tuần' },
                { id: 'MONTH', label: 'Tháng' },
                { id: 'CUSTOM', label: 'Tùy chọn' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`rounded-md px-3 py-1.5 transition-colors ${period === p.id ? 'bg-white text-ink-charcoal shadow-2xs' : 'text-ink-muted hover:text-ink-charcoal'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void exportPlanVsShotExcel(summary, from, to)}
            disabled={!ready || summary.rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 py-1.5 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-paper disabled:opacity-50"
          >
            <FileXls size={14} weight="fill" className="text-emerald-700" aria-hidden="true" /> Xuất Excel
          </button>
        </div>
      </header>

      {period === 'DAY' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2 text-xs text-ink-muted">
          <label className="inline-flex items-center gap-1.5">
            Ngày
            <input type="date" value={day} min={MIN_DATE} max={addIsoDays(TODAY, 30)} onChange={(e) => e.target.value && setDay(e.target.value)} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal" />
          </label>
          <button type="button" onClick={() => setDay(addIsoDays(day, -1))} disabled={day <= MIN_DATE} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal hover:bg-ink-paper disabled:opacity-50">Hôm trước</button>
          <button type="button" onClick={() => setDay(TODAY)} disabled={day === TODAY} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal hover:bg-ink-paper disabled:opacity-50">Hôm nay</button>
          <button type="button" onClick={() => setDay(addIsoDays(day, 1))} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal hover:bg-ink-paper">Hôm sau</button>
        </div>
      )}

      {period === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2 text-xs text-ink-muted">
          <label className="inline-flex items-center gap-1.5">
            Từ
            <input type="date" value={custom[0]} min={MIN_DATE} max={TODAY} onChange={(e) => setCustomDay(0, e.target.value)} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal" />
          </label>
          <label className="inline-flex items-center gap-1.5">
            đến
            <input type="date" value={custom[1]} min={MIN_DATE} max={addIsoDays(TODAY, 30)} onChange={(e) => setCustomDay(1, e.target.value)} className="rounded-md border border-ink-border px-2 py-1 text-ink-charcoal" />
          </label>
          <span>tối đa 6 tháng</span>
        </div>
      )}

      {(rangeError || error) && (
        <p role="alert" className="border-b border-ink-border bg-red-50 px-4 py-2 text-sm text-red-800">
          {rangeError ?? error}
        </p>
      )}

      {!ready ? (
        <p role="status" className="px-4 py-6 text-center text-sm text-ink-muted">{rangeError ? 'Chọn lại khoảng ngày.' : 'Đang tải dữ liệu Phòng Bảng…'}</p>
      ) : (
        <>
      <dl className="grid grid-cols-2 border-b border-ink-border lg:grid-cols-4">
        <div className="flex flex-col gap-1 border-b border-r border-ink-well px-4 py-3 lg:border-b-0">
          <dt className="text-xs text-ink-muted">Đã chụp</dt>
          <dd className="text-2xl font-semibold leading-tight tabular-nums">
            {summary.shotFrames} <span className="text-sm font-medium text-ink-muted">khung</span>
          </dd>
          <dd className="text-xs text-ink-muted tabular-nums">{shotCodes} mã</dd>
        </div>
        <div className="flex flex-col gap-1 border-b border-ink-well px-4 py-3 lg:border-b-0 lg:border-r">
          <dt className="inline-flex items-center gap-1.5 text-xs text-ink-muted"><span className="size-2 rounded-sm bg-emerald-600" aria-hidden="true" />Theo kế hoạch</dt>
          <dd className="text-2xl font-semibold leading-tight text-emerald-800 tabular-nums">{percents.inPlan}</dd>
          <dd className="text-xs text-ink-muted tabular-nums">{inPlanFrames} khung · {inPlanCodes} mã</dd>
        </div>
        <div className="flex flex-col gap-1 border-r border-ink-well px-4 py-3">
          <dt className="inline-flex items-center gap-1.5 text-xs text-ink-muted"><span className="size-2 rounded-sm bg-amber-500" aria-hidden="true" />Phát sinh</dt>
          <dd className="text-2xl font-semibold leading-tight text-amber-800 tabular-nums">{percents.extra}</dd>
          <dd className="text-xs text-ink-muted tabular-nums">
            {summary.extraFrames} khung · ngoài KH {summary.notInPlanFrames} · chụp thêm {summary.extraShotFrames}
          </dd>
        </div>
        <div className="flex flex-col gap-1 px-4 py-3">
          <dt className="inline-flex items-center gap-1.5 text-xs text-ink-muted"><span className="size-2 rounded-sm border-[1.5px] border-red-700" aria-hidden="true" />Kế hoạch chưa chụp</dt>
          <dd className="text-2xl font-semibold leading-tight text-red-800 tabular-nums">
            {missingCodes} <span className="text-sm font-medium text-ink-muted">mã</span>
          </dd>
          <dd className="text-xs text-ink-muted">không tính vào %</dd>
        </div>
      </dl>

      {summary.shotFrames > 0 && (
        <div className="space-y-2 border-b border-ink-border px-4 py-3">
          <div className="flex h-3.5 overflow-hidden rounded-full bg-ink-well" role="img" aria-label={SEGMENTS.map((g) => `${g.label} ${framesOf(g.results)} khung`).join(', ')}>
            {SEGMENTS.map((g) => {
              const n = framesOf(g.results);
              return n > 0 ? <div key={g.label} className={g.color} style={{ width: `${(n / summary.shotFrames) * 100}%` }} /> : null;
            })}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted tabular-nums">
            {SEGMENTS.filter((g) => framesOf(g.results) > 0).map((g) => (
              <li key={g.label} className="inline-flex items-center gap-1.5">
                <span className={`size-2.5 rounded-sm ${g.color}`} aria-hidden="true" />
                {g.label} {framesOf(g.results)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <div role="group" aria-label="Lọc kết quả" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors ${filter === f.id ? 'bg-ink-charcoal text-white ring-ink-charcoal' : `${CHIP_TONE[f.id]} hover:brightness-95`}`}
            >
              {f.label} · <span className="tabular-nums">{countOf(f)}</span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-56">
          <span className="sr-only">Tìm mã</span>
          <MagnifyingGlass size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm mã"
            className="w-full rounded-lg border border-ink-border py-1.5 pl-7 pr-2 text-sm text-ink-charcoal placeholder:text-ink-muted"
          />
        </label>
      </div>

      <div className="max-h-[28rem] overflow-auto border-t border-ink-border">
        {visible.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-muted">{summary.rows.length ? 'Không có mã khớp bộ lọc.' : 'Chưa có dữ liệu trong kỳ này.'}</p>
        ) : (
          <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-ink-paper text-left text-xs font-medium text-ink-muted">
              <tr>
                <th scope="col" className="w-[27%] border-b border-ink-border px-4 py-2 font-medium">Mã hàng</th>
                <th scope="col" className="w-[14%] border-b border-ink-border px-3 py-2 font-medium">Kế hoạch</th>
                <th scope="col" className="w-[14%] border-b border-ink-border px-3 py-2 font-medium">Đã chụp</th>
                <th scope="col" className="w-[22%] border-b border-ink-border px-3 py-2 font-medium">Chụp / kế hoạch</th>
                <th scope="col" className="w-[23%] border-b border-ink-border px-3 py-2 font-medium">Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const code = row.plan?.styleCode ?? row.shot!.ref;
                const tech =
                  row.plan && row.shot && row.plan.technology !== row.shot.technology
                    ? `KH ${row.plan.technology} · chụp ${row.shot.technology}`
                    : (row.plan?.technology ?? row.shot!.technology);
                return (
                  <tr key={row.key} className="align-middle hover:bg-ink-paper/60">
                    <th scope="row" className="border-b border-ink-well px-4 py-2.5 text-left font-normal">
                      <button type="button" onClick={() => setOpenRef(code)} className="rounded text-left text-sm font-semibold leading-snug tabular-nums text-ink-charcoal [overflow-wrap:anywhere] underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-charcoal">
                        {code}
                      </button>
                      <span className="block text-xs text-ink-muted">{tech}</span>
                      {row.shot && row.plan && row.shot.ref !== row.plan.styleCode && <span className="block text-xs text-ink-muted">file: {row.shot.ref}</span>}
                    </th>
                    <td className="border-b border-ink-well px-3 py-2.5">{row.plan ? <Cell frames={row.plan.frames} days={row.plan.days} /> : <span className="text-ink-muted">—</span>}</td>
                    <td className="border-b border-ink-well px-3 py-2.5">{row.shot ? <Cell frames={row.shot.frames} days={row.shot.days} note={row.shot.note} /> : <span className="text-ink-muted">—</span>}</td>
                    <td className="border-b border-ink-well px-3 py-2.5"><Progress row={row} /></td>
                    <td className="border-b border-ink-well px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE[row.result].chip}`}>
                        <span className={`size-1.5 shrink-0 rounded-full ${BADGE[row.result].dot}`} aria-hidden="true" />
                        {planVsShotLabel(row)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
        </>
      )}
      <p className="border-t border-ink-border px-4 py-2 text-xs text-ink-muted">
        Lịch in API chỉ có cho đợt hiện tại nên kỳ cũ phần lớn phát sinh hiện là ngoài kế hoạch.
      </p>

      {openRef && <KehoachFrameListDialog key={openRef} styleCode={openRef} onClose={() => setOpenRef(null)} />}
    </section>
  );
}
