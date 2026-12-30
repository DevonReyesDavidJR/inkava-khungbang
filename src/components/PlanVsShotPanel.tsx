import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CaretLeft, CaretRight, FileXls, MagnifyingGlass } from '@phosphor-icons/react';
import { addIsoDays, formatVnDateFull, getWeekMonday, isNextWeek, TODAY } from '../data/seedData';
import { lookupScreenRoomShotsBetween } from '../services/screenRoomPlan';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ScreenRoomPlanRow } from '../types/khungban';
import { exportPlanVsShotExcel } from '../utils/excelUtils';
import { buildPlanVsShot, missingSizeLines, planVsShotLabel, planVsShotPercents, type PlanVsShotDetail, type PlanVsShotResult, type PlanVsShotRow } from '../utils/planVsShot';
import { NextWeekTag } from './Dialog';
import { FeatureIcon } from './FeatureIcon';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';

const POLL_MS = 60_000;
const MAX_SPAN_DAYS = 186;
const FILE_MIN_DATE = '2026-04-01';
// Phiếu đã xong chỉ giữ 6 tháng: xem xa hơn thì mã đúng kế hoạch sẽ bị tính nhầm là phát sinh.
const MIN_DATE = [FILE_MIN_DATE, addIsoDays(TODAY, -MAX_SPAN_DAYS)].sort()[1];

type Period = 'DAY' | 'WEEK' | 'MONTH' | 'CUSTOM';
type Filter = 'ALL' | 'SHOT' | 'OK' | 'MISSING' | 'EXTRA' | PlanVsShotResult;

const PERIODS: { id: Period; label: string; prev?: string; now?: string; next?: string }[] = [
  { id: 'DAY', label: 'Ngày', prev: 'Hôm trước', now: 'Hôm nay', next: 'Hôm sau' },
  { id: 'WEEK', label: 'Tuần', prev: 'Tuần trước', now: 'Tuần này', next: 'Tuần sau' },
  { id: 'MONTH', label: 'Tháng', prev: 'Tháng trước', now: 'Tháng này', next: 'Tháng sau' },
  { id: 'CUSTOM', label: 'Tùy chọn' },
];

// Việc còn phải làm đứng trước, mã chưa cần chụp đứng cuối.
const EXTRA_RESULTS: PlanVsShotResult[] = ['NGOAI_KH', 'HO_TRO', 'CHUP_THEM'];
const GROUPS: { label: string; hint?: string; mark: string; results: PlanVsShotResult[] }[] = [
  { label: 'Kế hoạch chưa chụp', mark: 'border-[1.5px] border-red-700', results: ['CHUA_CHUP'] },
  { label: 'Phát sinh ngoài kế hoạch', hint: 'không có trong kế hoạch', mark: 'bg-amber-500', results: ['NGOAI_KH'] },
  { label: 'Hỗ trợ', hint: 'chụp khung lẻ, không trừ vào kế hoạch', mark: 'bg-red-700', results: ['HO_TRO'] },
  { label: 'Chụp thêm', hint: 'có lịch in, Kế hoạch đã báo đủ khung', mark: 'bg-gray-500', results: ['CHUP_THEM'] },
  { label: 'Chưa rõ', hint: 'file Phòng Bảng không ghi rõ size hoặc màu', mark: 'bg-violet-600', results: ['CHUA_RO'] },
  { label: 'Chụp trước cho tuần sau', hint: 'có trong kế hoạch tuần sau', mark: 'bg-blue-700', results: ['TUAN_SAU'] },
  { label: 'Theo kế hoạch', mark: 'bg-emerald-600', results: ['THIEU', 'DU', 'KHAC_CN', 'DUNG'] },
  { label: 'Chưa tới ngày hoặc đã xong trước kỳ', mark: 'bg-ink-border', results: ['CHUA_TOI_NGAY', 'XONG_TRUOC_KY'] },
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
  NGOAI_KH: { chip: 'bg-amber-200 text-amber-950', dot: 'bg-amber-600' },
  CHUP_THEM: { chip: 'bg-gray-200 text-gray-900', dot: 'bg-gray-500' },
  HO_TRO: { chip: 'bg-red-700 text-white', dot: 'bg-white' },
  TUAN_SAU: { chip: 'bg-blue-700 text-white', dot: 'bg-white' },
  CHUA_RO: { chip: 'bg-violet-100 text-violet-900', dot: 'bg-violet-600' },
};

// Thanh tỷ lệ khung đã chụp, theo thứ tự: phần theo kế hoạch trước, phần phát sinh sau.
const SEGMENTS: { label: string; results: PlanVsShotResult[]; color: string }[] = [
  { label: 'Đúng', results: ['DUNG'], color: 'bg-emerald-600' },
  { label: 'Thiếu / dư', results: ['THIEU', 'DU'], color: 'bg-emerald-300' },
  { label: 'Đúng mã · khác công nghệ', results: ['KHAC_CN'], color: 'bg-emerald-200' },
  { label: 'Chưa rõ', results: ['CHUA_RO'], color: 'bg-violet-600' },
  { label: 'Tuần sau', results: ['TUAN_SAU'], color: 'bg-blue-700' },
  { label: 'Ngoài kế hoạch', results: ['NGOAI_KH'], color: 'bg-amber-500' },
  { label: 'Chụp thêm', results: ['CHUP_THEM'], color: 'bg-gray-500' },
  { label: 'Hỗ trợ', results: ['HO_TRO'], color: 'bg-red-700' },
];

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

const SIZE_TONE = { done: 'text-emerald-800', missing: 'text-red-800', unclear: 'text-amber-900' };

/** Mã thiếu khung: size nào đã chụp, size nào chưa. Hàng hỗ trợ: chụp khung lẻ nào. Kèm từng dòng Phòng Bảng đã ghi. */
function ShotDetail({ detail }: { detail: PlanVsShotDetail }) {
  return (
    <div className="mt-1.5 space-y-1 text-xs tabular-nums text-ink-charcoal">
      {missingSizeLines(detail).map((l) => (
        <p key={l.label} className="break-words"><span className={`font-semibold ${SIZE_TONE[l.tone]}`}>{l.label}:</span> {l.text}</p>
      ))}
      <ul className="space-y-0.5 text-ink-muted">
        {detail.lines.map((l, i) => (
          <li key={i} className="break-words">{shortDays([l.day])}: {l.text}, {l.frames} khung</li>
        ))}
      </ul>
    </div>
  );
}

/** Xanh: đã chụp theo kế hoạch; viền đỏ đứt: còn thiếu; vàng: dư hoặc ngoài kế hoạch; xám nhạt: chưa tới ngày. */
function Progress({ row }: { row: PlanVsShotRow }) {
  const shot = row.shot?.frames ?? 0;
  const plan = row.plan?.frames ?? 0;
  const total = Math.max(shot, plan, 1);
  const missing = row.result === 'CHUA_CHUP' ? plan : Math.max(0, -row.diff);
  const parts = row.plan
    ? [
        { n: Math.min(shot, plan), tone: row.result === 'KHAC_CN' ? 'bg-emerald-300' : 'bg-emerald-600' },
        { n: missing, tone: 'border-[1.5px] border-dashed border-red-600 bg-red-50' },
        { n: Math.max(0, shot - plan), tone: 'bg-amber-500' },
      ]
    : [{ n: total, tone: row.result === 'NGOAI_KH' ? 'bg-amber-500' : row.result === 'HO_TRO' ? 'bg-red-700' : row.result === 'TUAN_SAU' ? 'bg-blue-700' : 'bg-gray-500' }];
  return (
    <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-sm bg-ink-well" role="img" aria-label={`Chụp ${shot} trên ${row.plan ? plan : 'không có'} khung kế hoạch`}>
      {parts.map((p) => (p.n > 0 ? <div key={p.tone} className={`rounded-sm ${p.tone}`} style={{ width: `${(p.n / total) * 100}%` }} /> : null))}
    </div>
  );
}

/** Ô số bấm được để lọc bảng bên dưới; bấm lần nữa để bỏ lọc. */
function KpiFilter({ label, mark, value, unit, note, tone, active, onClick }: { label: string; mark?: string; value: ReactNode; unit?: string; note: string; tone: string; active: boolean; onClick: () => void }) {
  const sub = active ? 'text-white' : 'text-ink-muted';
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex flex-col items-start gap-1 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 ${active ? 'bg-ink-accent text-white focus-visible:outline-white' : 'bg-white hover:bg-ink-paper focus-visible:outline-ink-charcoal'}`}
    >
      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${sub}`}>
        {mark && <span className={`size-2 rounded-sm ${mark}`} aria-hidden="true" />}
        {label}
      </span>
      <span className={`text-3xl font-semibold tabular-nums ${active ? 'text-white' : tone}`}>
        {value} {unit && <span className={`text-sm font-medium ${sub}`}>{unit}</span>}
      </span>
      <span className={`text-xs tabular-nums ${sub}`}>{note}</span>
    </button>
  );
}

/** Đối chiếu mã kế hoạch với mã đã tô xanh trong file Phòng Bảng; % tính trên tổng khung đã chụp. Chỉ admin thấy. */
export function PlanVsShotPanel() {
  const { requests, kehoachAssignments, nextWeekAssignments, supportRequests, offPlanNotes } = useKhungBan();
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
      const monday = getWeekMonday(day);
      return [monday < MIN_DATE ? MIN_DATE : monday, addIsoDays(monday, 6)];
    }
    if (period === 'MONTH') {
      const [first, last] = monthRange(day);
      return [first < MIN_DATE ? MIN_DATE : first, last];
    }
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
  const summary = useMemo(() => buildPlanVsShot(rows ?? [], requests, from, to, kehoachAssignments, TODAY, { requests: supportRequests, notes: offPlanNotes, nextWeek: nextWeekAssignments }), [rows, requests, from, to, kehoachAssignments, nextWeekAssignments, supportRequests, offPlanNotes]);
  const percents = planVsShotPercents(summary);
  const inPlanFrames = summary.shotFrames - summary.extraFrames;
  const framesOf = (results: PlanVsShotResult[]) => summary.rows.reduce((n, r) => n + (results.includes(r.result) ? (r.shot?.frames ?? 0) : 0), 0);
  const inPlanCodes = summary.rows.filter((r) => r.shot && !EXTRA_RESULTS.includes(r.result)).length;
  const missingCodes = summary.rows.filter((r) => r.result === 'CHUA_CHUP').length;
  const shotCodes = summary.rows.filter((r) => r.shot).length;
  const needle = query.trim().toUpperCase();
  const inFilter = (r: PlanVsShotRow) => filter === 'ALL' || (filter === 'SHOT' ? !!r.shot : filter === 'EXTRA' ? EXTRA_RESULTS.includes(r.result) : filter === 'MISSING' ? r.result === 'CHUA_CHUP' : filter === 'OK' ? !!r.shot && !EXTRA_RESULTS.includes(r.result) : SEGMENTS.some((g) => g.results[0] === filter && g.results.includes(r.result)));
  const visible = summary.rows.filter(
    (r) => inFilter(r) && (!needle || (r.plan?.styleCode ?? '').toUpperCase().includes(needle) || (r.shot?.ref ?? '').toUpperCase().includes(needle))
  );
  const groups = GROUPS.map((g) => ({ ...g, rows: visible.filter((r) => g.results.includes(r.result)) })).filter((g) => g.rows.length > 0);
  const toggle = (f: Filter) => setFilter((prev) => (prev === f ? 'ALL' : f));
  const showAll = () => {
    setFilter('ALL');
    setQuery('');
  };
  const nav = PERIODS.find((p) => p.id === period)!;
  const isNow = from <= TODAY && TODAY <= to;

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
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`min-h-10 rounded-md px-3 transition-colors sm:min-h-8 ${period === p.id ? 'bg-ink-accent text-white' : 'text-ink-muted hover:text-ink-charcoal'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void exportPlanVsShotExcel(summary, from, to)}
            disabled={!ready || summary.rows.length === 0}
            className="inline-flex items-center gap-1.5 min-h-11 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-paper disabled:opacity-50 sm:min-h-9"
          >
            <FileXls size={14} weight="fill" className="text-emerald-700" aria-hidden="true" /> Xuất Excel
          </button>
        </div>
      </header>

      {period !== 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2 text-xs text-ink-muted">
          <button type="button" onClick={() => setDay(addIsoDays(from, -1))} disabled={from <= MIN_DATE} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 font-medium text-ink-charcoal transition-colors hover:bg-ink-paper disabled:opacity-50 sm:min-h-9">
            <CaretLeft size={14} aria-hidden="true" /> {nav.prev}
          </button>
          <button type="button" onClick={() => setDay(TODAY)} disabled={isNow} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 font-medium text-ink-charcoal transition-colors hover:bg-ink-paper disabled:opacity-50 sm:min-h-9">{nav.now}</button>
          <button type="button" onClick={() => setDay(addIsoDays(to, 1))} disabled={to >= addIsoDays(TODAY, 30)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 font-medium text-ink-charcoal transition-colors hover:bg-ink-paper disabled:opacity-50 sm:min-h-9">
            {nav.next} <CaretRight size={14} aria-hidden="true" />
          </button>
          {period === 'DAY' && (
            <label className="inline-flex items-center gap-1.5">
              Chọn ngày
              <input type="date" value={day} min={MIN_DATE} max={addIsoDays(TODAY, 30)} onChange={(e) => e.target.value && setDay(e.target.value)} className="min-h-11 rounded-lg border border-ink-border px-2 text-ink-charcoal sm:min-h-9" />
            </label>
          )}
        </div>
      )}

      {period === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2 text-xs text-ink-muted">
          <label className="inline-flex items-center gap-1.5">
            Từ
            <input type="date" value={custom[0]} min={MIN_DATE} max={TODAY} onChange={(e) => setCustomDay(0, e.target.value)} className="min-h-11 rounded-lg border border-ink-border px-2 text-ink-charcoal sm:min-h-9" />
          </label>
          <label className="inline-flex items-center gap-1.5">
            đến
            <input type="date" value={custom[1]} min={MIN_DATE} max={addIsoDays(TODAY, 30)} onChange={(e) => setCustomDay(1, e.target.value)} className="min-h-11 rounded-lg border border-ink-border px-2 text-ink-charcoal sm:min-h-9" />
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
        <p role="status" className="grid min-h-64 place-items-center px-4 text-center text-sm text-ink-muted">{rangeError ? 'Chọn lại khoảng ngày.' : 'Đang tải dữ liệu Phòng Bảng…'}</p>
      ) : (
        <>
      {from < getWeekMonday(TODAY) && (
        <p className="border-b border-ink-border bg-ink-paper px-4 py-2 text-xs text-ink-muted">
          Lịch in lấy từ API chỉ có đợt hiện tại, nên các tuần cũ có thể hiện nhiều mã ngoài kế hoạch hơn thực tế.
        </p>
      )}
      <div role="group" aria-label="Lọc theo kết quả" className="grid grid-cols-2 gap-px border-b border-ink-border bg-ink-border lg:grid-cols-4">
        <KpiFilter label="Đã chụp" value={summary.shotFrames} unit="khung" note={`${shotCodes} mã`} tone="text-ink-charcoal" active={filter === 'SHOT'} onClick={() => toggle('SHOT')} />
        <KpiFilter label="Theo kế hoạch" mark="bg-emerald-600" value={percents.inPlan} note={`${inPlanFrames} khung · ${inPlanCodes} mã`} tone="text-emerald-800" active={filter === 'OK'} onClick={() => toggle('OK')} />
        <KpiFilter label="Phát sinh" mark="bg-amber-500" value={percents.extra} note={[`${summary.extraFrames} khung`, summary.notInPlanFrames && `ngoài KH ${summary.notInPlanFrames}`, summary.extraShotFrames && `chụp thêm ${summary.extraShotFrames}`, summary.supportFrames && `hỗ trợ ${summary.supportFrames}`].filter(Boolean).join(' · ')} tone="text-amber-800" active={filter === 'EXTRA'} onClick={() => toggle('EXTRA')} />
        <KpiFilter label="Chưa chụp" mark="border-[1.5px] border-dashed border-red-600 bg-red-50" value={missingCodes} unit="mã" note="không tính vào %" tone="text-red-800" active={filter === 'MISSING'} onClick={() => toggle('MISSING')} />
      </div>

      {summary.shotFrames > 0 && (
        <div className="space-y-2 border-b border-ink-border px-4 py-3">
          <div className="flex h-3.5 overflow-hidden rounded-full bg-ink-well" role="img" aria-label={SEGMENTS.map((g) => `${g.label} ${framesOf(g.results)} khung`).join(', ')}>
            {SEGMENTS.map((g) => {
              const n = framesOf(g.results);
              return n > 0 ? <div key={g.label} className={g.color} style={{ width: `${(n / summary.shotFrames) * 100}%` }} /> : null;
            })}
          </div>
          <ul className="flex flex-wrap gap-2 text-xs tabular-nums">
            {SEGMENTS.filter((g) => framesOf(g.results) > 0).map((g) => (
              <li key={g.label}>
                <button
                  type="button"
                  aria-pressed={filter === g.results[0]}
                  onClick={() => toggle(g.results[0])}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 font-medium transition-colors sm:min-h-9 ${filter === g.results[0] ? 'border-ink-accent bg-ink-accent text-white' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-paper'}`}
                >
                  <span className={`size-2.5 rounded-sm ${g.color}`} aria-hidden="true" />
                  {g.label} <strong className="font-semibold">{framesOf(g.results)} khung</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <p role="status" className="text-sm tabular-nums text-ink-charcoal">
          {visible.length === summary.rows.length ? `Tất cả ${summary.rows.length} mã` : `Đang xem ${visible.length} / ${summary.rows.length} mã`}
        </p>
        {filter === 'ALL' && !needle ? (
          <p className="text-xs text-ink-muted">Bấm một ô số ở trên để lọc</p>
        ) : (
          <button type="button" onClick={showAll} className="min-h-11 rounded-lg border border-ink-border px-3 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-paper sm:min-h-9">Xem tất cả</button>
        )}
        <label className="relative ml-auto w-full sm:w-56">
          <span className="sr-only">Tìm mã</span>
          <MagnifyingGlass size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm mã"
            className="w-full rounded-lg min-h-11 border border-ink-border pl-7 sm:min-h-9 pr-2 text-sm text-ink-charcoal placeholder:text-ink-muted"
          />
        </label>
      </div>

      <div className="max-h-[70vh] overflow-auto sm:max-h-[32rem] border-t border-ink-border">
        {visible.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-muted">{summary.rows.length ? 'Không có mã khớp bộ lọc.' : 'Chưa có dữ liệu trong kỳ này.'}</p>
        ) : (
          <table className="w-full border-separate max-sm:block sm:min-w-[40rem] border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 max-sm:sr-only bg-ink-paper text-left text-xs font-medium text-ink-muted">
              <tr>
                <th scope="col" className="w-[27%] border-b border-ink-border px-4 py-2 font-medium">Mã hàng</th>
                <th scope="col" className="w-[14%] border-b border-ink-border px-3 py-2 font-medium">Kế hoạch</th>
                <th scope="col" className="w-[14%] border-b border-ink-border px-3 py-2 font-medium">Đã chụp</th>
                <th scope="col" className="w-[22%] border-b border-ink-border px-3 py-2 font-medium">Tiến độ</th>
                <th scope="col" className="w-[23%] border-b border-ink-border px-3 py-2 font-medium">Kết quả</th>
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {groups.map((g) => (
                <Fragment key={g.label}>
                  <tr className="max-sm:block">
                    <th scope="colgroup" colSpan={5} className="border-b border-ink-border bg-ink-paper px-4 py-2 text-left text-sm font-semibold text-ink-charcoal max-sm:block">
                      <span className={`mr-2 inline-block size-2.5 rounded-sm align-baseline ${g.mark}`} aria-hidden="true" />
                      {g.label} <span className="font-normal tabular-nums text-ink-muted">{g.rows.length} mã{g.hint && `, ${g.hint}`}</span>
                    </th>
                  </tr>
                  {g.rows.map((row) => {
                    const code = row.plan?.styleCode ?? row.shot!.ref;
                    const tech =
                      row.plan && row.shot && row.plan.technology !== row.shot.technology
                        ? `KH ${row.plan.technology} · chụp ${row.shot.technology}`
                        : (row.plan?.technology ?? row.shot!.technology);
                    return (
                      <tr key={row.key} className="align-middle hover:bg-ink-paper/60 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] max-sm:gap-x-4 max-sm:gap-y-2 max-sm:border-b max-sm:border-ink-border max-sm:px-4 max-sm:py-3">
                        <th scope="row" className="border-ink-well text-left font-normal sm:border-b sm:px-4 sm:py-2.5">
                          <button type="button" onClick={() => setOpenRef(code)} className="tap-target rounded text-left text-base font-semibold leading-snug tabular-nums text-ink-charcoal [overflow-wrap:anywhere] underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-charcoal">
                            {code}
                          </button>
                          {row.support && row.result !== 'HO_TRO' && <span className="ml-2 inline-flex rounded-md bg-red-700 px-1.5 py-0.5 align-middle text-xs font-semibold text-white">Hỗ trợ</span>}
                          {row.shot && row.result !== 'TUAN_SAU' && (isNextWeek(row.shot.days) || isNextWeek(row.plan?.days ?? [])) && <span className="ml-2"><NextWeekTag /></span>}
                          <span className="block text-xs text-ink-muted">{tech}</span>
                          {row.shot && row.plan && row.shot.ref !== row.plan.styleCode && <span className="block text-xs text-ink-muted">file: {row.shot.ref}</span>}
                        </th>
                        <td className="border-ink-well max-sm:order-2 sm:border-b sm:px-3 sm:py-2.5"><span className="block text-xs text-ink-muted sm:hidden" aria-hidden="true">Kế hoạch</span>{row.plan ? <Cell frames={row.plan.frames} days={row.plan.days} /> : <span className="text-ink-muted">—</span>}</td>
                        <td className="border-ink-well max-sm:order-2 sm:border-b sm:px-3 sm:py-2.5"><span className="block text-xs text-ink-muted sm:hidden" aria-hidden="true">Đã chụp</span>{row.shot ? <Cell frames={row.shot.frames} days={row.shot.days} note={row.result === 'HO_TRO' ? undefined : row.shot.note} /> : <span className="text-ink-muted">—</span>}</td>
                        <td className="border-ink-well max-sm:order-3 max-sm:col-span-2 sm:border-b sm:px-3 sm:py-2.5"><Progress row={row} />{row.detail && <ShotDetail detail={row.detail} />}</td>
                        <td className="border-ink-well max-sm:order-1 max-sm:text-right sm:border-b sm:px-3 sm:py-2.5">
                          <span className={`inline-flex items-center gap-1.5 rounded-md px-2 text-left sm:whitespace-nowrap py-0.5 text-xs font-medium ${BADGE[row.result].chip}`}>
                            <span className={`size-1.5 shrink-0 rounded-full ${BADGE[row.result].dot}`} aria-hidden="true" />
                            {planVsShotLabel(row)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
        </>
      )}
      {openRef && <KehoachFrameListDialog key={openRef} styleCode={openRef} onClose={() => setOpenRef(null)} />}
    </section>
  );
}
