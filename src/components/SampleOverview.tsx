import { useRef, useState } from 'react';
import { CaretDown, MagnifyingGlass } from '@phosphor-icons/react';
import { TODAY } from '../data/seedData';
import { useKhungBan } from '../store/useKhungBanStore';
import type { PrepRequest } from '../types/khungban';
import { styleKey } from '../utils/demandScope';
import { sampleRows, sampleSheetOf, sampleState, type SampleState } from '../utils/sampleRequests';
import { FeatureIcon } from './FeatureIcon';
import { KpiFilter } from './KpiFilter';
import { PageHeader } from './PageHeader';
import { SampleTable } from './SampleTable';
import { EmptyFrameIllustration } from './ScreenMotif';

// Thứ tự nhóm trong bảng: việc còn lại trước. Màu theo bảng Chụp theo kế hoạch của trang chính.
const STATES: Array<{ id: SampleState; label: string; mark: string; tone: string }> = [
  { id: 'CHUA', label: 'Chưa chụp', mark: 'border-[1.5px] border-dashed border-red-600 bg-red-50', tone: 'text-red-800' },
  { id: 'DANG', label: 'Đang chụp', mark: 'bg-amber-500', tone: 'text-amber-800' },
  { id: 'XONG', label: 'Đã chụp đủ', mark: 'bg-emerald-600', tone: 'text-emerald-800' },
];
const framesOf = (list: PrepRequest[]) => list.reduce((s, r) => s + r.framesCount, 0);

/** Nhãn của một dòng khung. Chưa chụp: đỏ khi đã tới ngày cần; chưa tới thì xám. */
function LineBadge({ done, frames, due }: { done: number; frames: number; due: boolean }) {
  const [text, chip, dot] = done === frames
    ? ['Đã chụp', 'bg-emerald-50 text-emerald-900', 'bg-emerald-600']
    : done
      ? [`Chụp ${done}/${frames}`, 'bg-amber-100 text-amber-950', 'bg-amber-600']
      : due
        ? ['Chưa chụp', 'bg-red-50 text-red-800', 'border-[1.5px] border-red-700']
        : ['Chờ chụp', 'bg-ink-paper text-ink-muted', 'border-[1.5px] border-ink-muted'];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ${chip}`}>
      <span className={`size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" /> {text}
    </span>
  );
}

/** Tổng quan của Phòng Mẫu: mẫu chưa chụp xong hiện sẵn, mẫu đã chụp đủ thu gọn, theo các cột của sheet Mẫu. */
export function SampleOverview() {
  const { requests } = useKhungBan();
  const [filter, setFilter] = useState<SampleState | null>(null);
  // Mẫu đã chụp đủ thu gọn; tìm kiếm thì tự mở để không sót.
  const [doneOpen, setDoneOpen] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');

  const q = styleKey(search);
  const all = requests.filter((r) => r.type === 'MAU' && !r.orderCancelled);
  const found = all.filter((r) => !q || [r.styleCode, r.customer, sampleSheetOf(r).requester].some((v) => styleKey(v).includes(q)));
  const groups = STATES.map((s) => ({
    ...s,
    // Chưa xong: khẩn, rồi ngày cần sớm. Đã xong: mới nhất trước.
    list: found.filter((r) => sampleState(r) === s.id).sort((a, b) => (s.id === 'XONG'
      ? b.neededDate.localeCompare(a.neededDate)
      : Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate))),
  }));
  const pending = groups.filter((g) => g.id !== 'XONG');
  const shot = groups.find((g) => g.id === 'XONG')!.list;
  const shown = pending.filter((g) => !filter || g.id === filter).flatMap((g) => g.list);
  const left = pending.reduce((s, g) => s + g.list.length, 0);
  const find = (text: string) => { setSearch(text); setDoneOpen(Boolean(text)); };
  const toggleDone = () => {
    setDoneOpen(!doneOpen);
    if (!doneOpen) requestAnimationFrame(() => doneRef.current?.scrollIntoView({ block: 'start' }));
  };
  const last = { cell: (r: PrepRequest, l: { done: number; frames: number }) => <LineBadge {...l} due={r.neededDate <= TODAY} /> };
  const total = framesOf(found);
  const done = found.reduce((s, r) => s + sampleRows(r).reduce((n, l) => n + l.done, 0), 0);
  const pct = total ? Math.floor((done / total) * 100) : 0;

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader icon="dashboard" title="Tổng quan" />

      <section className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
        <div className="border-b border-ink-border px-4 py-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink-charcoal sm:text-lg">
            <FeatureIcon name="samples" size="section" /> Tình trạng chụp mẫu
          </h2>
          <p className="mt-1 text-sm text-ink-muted"><strong className="tabular-nums text-ink-charcoal">{done}/{total} khung</strong> đã chụp</p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
              <div className={`h-full rounded-full ${pct === 100 ? 'bg-emerald-600' : 'bg-ink-accent'}`} style={{ width: `${pct}%` }} />
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums text-ink-charcoal">{pct}%</span>
          </div>
        </div>

        <div role="group" aria-label="Lọc theo tình trạng chụp" className="grid grid-cols-3 gap-px border-b border-ink-border bg-ink-border">
          {groups.map((g) => (
            <KpiFilter key={g.id} label={g.label} mark={g.mark} tone={g.tone} value={g.list.length} unit="mẫu" note={`${framesOf(g.list)} khung`} active={g.id === 'XONG' ? doneOpen : filter === g.id} onClick={() => (g.id === 'XONG' ? toggleDone() : setFilter(filter === g.id ? null : g.id))} />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2.5">
          <p role="status" className="text-sm tabular-nums text-ink-charcoal">
            {shown.length === left ? `${left} mẫu chưa chụp xong` : `Đang xem ${shown.length} / ${left} mẫu chưa chụp xong`}
          </p>
          {filter || q ? (
            <button type="button" onClick={() => { setFilter(null); find(''); }} className="min-h-11 rounded-lg border border-ink-border px-3 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-paper sm:min-h-9">Bỏ lọc</button>
          ) : (
            <p className="text-xs text-ink-muted">Bấm một ô số ở trên để lọc</p>
          )}
          <label className="relative ml-auto w-full sm:w-64">
            <span className="sr-only">Tìm ref, khách hàng, người đề nghị</span>
            <MagnifyingGlass size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input type="search" value={search} onChange={(e) => find(e.target.value)} placeholder="Tìm ref, khách, người đề nghị" className="min-h-11 w-full rounded-lg border border-ink-border pl-7 pr-2 text-sm text-ink-charcoal placeholder:text-ink-muted sm:min-h-9" />
          </label>
        </div>

        {shown.length ? (
          <SampleTable
            key={filter ?? 'tat-ca'}
            label="Mẫu chưa chụp xong"
            requests={shown}
            groupOf={(r) => { const g = groups.find((s) => s.id === sampleState(r))!; return { label: g.label, mark: g.mark, count: g.list.length }; }}
            lastHead="Đã hoàn thành"
            last={last}
          />
        ) : (
          <div className="space-y-2 p-8 text-center text-sm text-ink-muted">
            <EmptyFrameIllustration compact />
            <p>{q ? 'Không có mẫu chưa chụp nào khớp.' : 'Không còn mẫu nào chờ chụp.'}</p>
          </div>
        )}

        {shot.length > 0 && (
          <div ref={doneRef} className="scroll-mt-20 border-t border-ink-border">
            <button type="button" aria-expanded={doneOpen} onClick={() => setDoneOpen(!doneOpen)} className="flex min-h-12 w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-charcoal">
              <span className="size-2.5 shrink-0 rounded-sm bg-emerald-600" aria-hidden="true" />
              <span className="min-w-0 flex-1">Đã chụp đủ <span className="font-normal tabular-nums text-ink-muted">{shot.length} mẫu, {framesOf(shot)} khung</span></span>
              <CaretDown size={16} weight="bold" aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${doneOpen ? 'rotate-180' : ''}`} />
            </button>
            {doneOpen && <div className="border-t border-ink-border"><SampleTable label="Mẫu đã chụp đủ" requests={shot} lastHead="Đã hoàn thành" last={last} /></div>}
          </div>
        )}
      </section>
    </div>
  );
}
