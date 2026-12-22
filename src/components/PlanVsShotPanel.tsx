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

type Period = 'WEEK' | 'MONTH' | 'CUSTOM';
type Filter = 'ALL' | 'OK' | 'MISSING' | 'EXTRA';

const FILTERS: { id: Filter; label: string; results: PlanVsShotResult[] }[] = [
  { id: 'ALL', label: 'Tất cả', results: [] },
  { id: 'OK', label: 'Đúng', results: ['DUNG', 'THIEU', 'DU', 'KHAC_CN'] },
  { id: 'MISSING', label: 'Chưa chụp', results: ['CHUA_CHUP'] },
  { id: 'EXTRA', label: 'Phát sinh', results: ['NGOAI_KH', 'CHUP_THEM'] },
];

const TONE: Record<PlanVsShotResult, string> = {
  DUNG: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  THIEU: 'bg-amber-50 text-amber-900 ring-amber-200',
  DU: 'bg-amber-50 text-amber-900 ring-amber-200',
  KHAC_CN: 'bg-amber-50 text-amber-900 ring-amber-200',
  CHUA_CHUP: 'bg-red-50 text-red-800 ring-red-200',
  XONG_TRUOC_KY: 'bg-ink-paper text-ink-muted ring-ink-border',
  NGOAI_KH: 'bg-amber-100 text-amber-900 ring-amber-300',
  CHUP_THEM: 'bg-ink-well text-ink-muted ring-ink-border',
};

function monthRange(day: string): [string, string] {
  const first = `${day.slice(0, 7)}-01`;
  const nextFirst = addIsoDays(first, 32).slice(0, 7) + '-01';
  return [first, addIsoDays(nextFirst, -1)];
}

const shortDays = (days: string[]) => days.map((d) => formatVnDateFull(d).slice(0, 5)).join(', ');

function Side({ name, technology, frames, days, onOpen }: { name: string; technology: string; frames: number; days: string[]; onOpen: () => void }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <button type="button" onClick={onOpen} className="font-mono text-sm font-semibold text-ink-charcoal underline-offset-2 hover:underline focus-visible:underline">
        {name}
      </button>
      <span className="text-xs text-ink-muted">{technology}</span>
      <span className="text-xs font-semibold tabular-nums text-ink-charcoal">{frames} khung</span>
      <span className="text-xs tabular-nums text-ink-muted">{shortDays(days)}</span>
    </div>
  );
}

/** Đối chiếu mã kế hoạch với mã đã tô xanh trong file Phòng Bảng; % tính trên tổng khung đã chụp. Chỉ admin thấy. */
export function PlanVsShotPanel() {
  const { requests, kehoachAssignments } = useKhungBan();
  const [period, setPeriod] = useState<Period>('WEEK');
  const [custom, setCustom] = useState<[string, string]>([getWeekMonday(TODAY), TODAY]);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  // Dòng xanh gắn với khoảng ngày đã tải: đổi kỳ thì không tính số mới trên dữ liệu kỳ cũ.
  const [loaded, setLoaded] = useState<{ range: string; syncedAt: string | null; rows: ScreenRoomPlanRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRef, setOpenRef] = useState<string | null>(null);

  const [from, to] = useMemo<[string, string]>(() => {
    if (period === 'WEEK') {
      const monday = getWeekMonday(TODAY);
      return [monday, addIsoDays(monday, 6)];
    }
    if (period === 'MONTH') return monthRange(TODAY);
    return custom;
  }, [period, custom]);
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
  const summary = useMemo(() => buildPlanVsShot(rows ?? [], requests, from, to, kehoachAssignments), [rows, requests, from, to, kehoachAssignments]);
  const percents = planVsShotPercents(summary);
  const inPlanFrames = summary.shotFrames - summary.extraFrames;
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

  const renderSide = (row: PlanVsShotRow, side: 'plan' | 'shot') => {
    if (side === 'plan') {
      return row.plan ? (
        <Side name={row.plan.styleCode} technology={row.plan.technology} frames={row.plan.frames} days={row.plan.days} onOpen={() => setOpenRef(row.plan!.styleCode)} />
      ) : (
        <span className="text-sm text-ink-muted">—</span>
      );
    }
    return row.shot ? (
      <div className="min-w-0">
        <Side name={row.shot.ref} technology={row.shot.technology} frames={row.shot.frames} days={row.shot.days} onOpen={() => setOpenRef(row.shot!.ref)} />
        {row.shot.note && <p className="mt-0.5 text-xs text-ink-muted">Ghi chú: {row.shot.note}</p>}
      </div>
    ) : (
      <span className="text-sm text-ink-muted">—</span>
    );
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
            {formatVnDateFull(from)} – {formatVnDateFull(to)} · theo ô tô xanh trong file Phòng Bảng
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Chọn kỳ" className="inline-flex rounded-lg border border-ink-border bg-ink-paper p-0.5 text-xs font-medium">
            {(
              [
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
      <div className="space-y-2 px-4 py-3">
        <p className="text-sm text-ink-charcoal">
          <span className="text-2xl font-semibold tabular-nums">{summary.shotFrames}</span> khung đã chụp
        </p>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-ink-well" aria-hidden="true">
          {summary.shotFrames > 0 && (
            <>
              <div className="bg-emerald-600" style={{ width: `${(inPlanFrames / summary.shotFrames) * 100}%` }} />
              <div className="bg-amber-400" style={{ width: `${(summary.extraFrames / summary.shotFrames) * 100}%` }} />
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
            Theo kế hoạch <strong className="font-semibold">{inPlanFrames} khung · {percents.inPlan}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-amber-400" aria-hidden="true" />
            Phát sinh <strong className="font-semibold">{summary.extraFrames} khung · {percents.extra}</strong>
            <span className="text-xs text-ink-muted">(ngoài kế hoạch {summary.notInPlanFrames} · chụp thêm {summary.extraShotFrames})</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-ink-border px-4 py-2">
        <div role="group" aria-label="Lọc kết quả" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ring-1 transition-colors ${filter === f.id ? 'bg-ink-charcoal text-white ring-ink-charcoal' : 'bg-white text-ink-charcoal ring-ink-border hover:bg-ink-paper'}`}
            >
              {f.label} <span className="tabular-nums opacity-70">{countOf(f)}</span>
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

      <div className="max-h-[28rem] overflow-y-auto border-t border-ink-border">
        <div className="sticky top-0 z-10 hidden grid-cols-[1fr_1fr_11rem] gap-3 border-b border-ink-border bg-ink-paper px-4 py-1.5 text-xs font-medium text-ink-muted sm:grid">
          <span>Kế hoạch</span>
          <span>Đã chụp (file Phòng Bảng)</span>
          <span>Kết quả</span>
        </div>
        {visible.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-muted">{summary.rows.length ? 'Không có mã khớp bộ lọc.' : 'Chưa có dữ liệu trong kỳ này.'}</p>
        ) : (
          <ul className="divide-y divide-ink-border">
            {visible.map((row) => (
              <li key={row.key} className="grid gap-1.5 px-4 py-2.5 sm:grid-cols-[1fr_1fr_11rem] sm:items-start sm:gap-3">
                <div className="min-w-0">
                  <span className="text-xs text-ink-muted sm:hidden">Kế hoạch: </span>
                  {renderSide(row, 'plan')}
                </div>
                <div className="min-w-0">
                  <span className="text-xs text-ink-muted sm:hidden">Đã chụp: </span>
                  {renderSide(row, 'shot')}
                </div>
                <div>
                  <span className={`inline-flex rounded-lg px-1.5 py-0.5 text-xs font-medium ring-1 ${TONE[row.result]}`}>{planVsShotLabel(row)}</span>
                </div>
              </li>
            ))}
          </ul>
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
