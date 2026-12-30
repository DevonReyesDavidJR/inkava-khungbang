import { useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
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

/** Tổng quan của Phòng Mẫu: mẫu nào đã chụp, mẫu nào chưa, theo các cột của sheet Mẫu. */
export function SampleOverview() {
  const { requests } = useKhungBan();
  const [filter, setFilter] = useState<SampleState | null>(null);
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
  const shown = groups.filter((g) => !filter || g.id === filter).flatMap((g) => g.list);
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
            <KpiFilter key={g.id} label={g.label} mark={g.mark} tone={g.tone} value={g.list.length} unit="mẫu" note={`${framesOf(g.list)} khung`} active={filter === g.id} onClick={() => setFilter(filter === g.id ? null : g.id)} />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-ink-border px-4 py-2.5">
          <p role="status" className="text-sm tabular-nums text-ink-charcoal">
            {shown.length === all.length ? `Tất cả ${all.length} mẫu` : `Đang xem ${shown.length} / ${all.length} mẫu`}
          </p>
          {filter || q ? (
            <button type="button" onClick={() => { setFilter(null); setSearch(''); }} className="min-h-11 rounded-lg border border-ink-border px-3 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-paper sm:min-h-9">Xem tất cả</button>
          ) : (
            <p className="text-xs text-ink-muted">Bấm một ô số ở trên để lọc</p>
          )}
          <label className="relative ml-auto w-full sm:w-64">
            <span className="sr-only">Tìm ref, khách hàng, người đề nghị</span>
            <MagnifyingGlass size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm ref, khách, người đề nghị" className="min-h-11 w-full rounded-lg border border-ink-border pl-7 pr-2 text-sm text-ink-charcoal placeholder:text-ink-muted sm:min-h-9" />
          </label>
        </div>

        {shown.length ? (
          <SampleTable
            key={filter ?? 'tat-ca'}
            label="Tình trạng chụp từng mẫu"
            requests={shown}
            groupOf={(r) => { const g = groups.find((s) => s.id === sampleState(r))!; return { label: g.label, mark: g.mark, count: g.list.length }; }}
            lastHead="Đã hoàn thành"
            last={{ cell: (r, l) => <LineBadge {...l} due={r.neededDate <= TODAY} /> }}
          />
        ) : (
          <div className="space-y-2 p-8 text-center text-sm text-ink-muted">
            <EmptyFrameIllustration compact />
            <p>{q ? 'Không tìm thấy mẫu nào khớp.' : 'Không có mẫu nào.'}</p>
          </div>
        )}
      </section>
    </div>
  );
}
