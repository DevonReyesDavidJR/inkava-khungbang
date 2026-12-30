import { useState } from 'react';
import { useKhungBan } from '../store/useKhungBanStore';
import { styleKey } from '../utils/demandScope';
import { sampleSheetOf, sampleState, type SampleState } from '../utils/sampleRequests';
import { dialogInput } from './Dialog';
import { PageHeader } from './PageHeader';
import { SampleTable } from './SampleTable';
import { EmptyFrameIllustration } from './ScreenMotif';

const FILTERS: Array<{ id: SampleState | 'TAT_CA'; label: string; tone: string }> = [
  { id: 'TAT_CA', label: 'Tất cả', tone: 'text-ink-charcoal' },
  { id: 'CHUA', label: 'Chưa chụp', tone: 'text-ink-charcoal' },
  { id: 'DANG', label: 'Đang chụp', tone: 'text-amber-900' },
  { id: 'XONG', label: 'Đã chụp đủ', tone: 'text-emerald-800' },
];

/** Tổng quan của Phòng Mẫu: mẫu nào đã chụp, mẫu nào chưa, theo các cột của sheet Mẫu. */
export function SampleOverview() {
  const { requests } = useKhungBan();
  const [filter, setFilter] = useState<SampleState | 'TAT_CA'>('TAT_CA');
  const [search, setSearch] = useState('');

  const q = styleKey(search);
  const samples = requests
    .filter((r) => r.type === 'MAU' && !r.orderCancelled && (!q || [r.styleCode, r.customer, sampleSheetOf(r).requester].some((v) => styleKey(v).includes(q))))
    .map((r) => ({ r, state: sampleState(r) }))
    // Chưa xong lên trước: khẩn, rồi ngày cần sớm. Đã xong: mới nhất trước.
    .sort((a, b) => Number(a.state === 'XONG') - Number(b.state === 'XONG')
      || (a.state === 'XONG' ? b.r.neededDate.localeCompare(a.r.neededDate) : Number(b.r.urgent) - Number(a.r.urgent) || a.r.neededDate.localeCompare(b.r.neededDate)));
  const of = (id: SampleState | 'TAT_CA') => samples.filter((s) => id === 'TAT_CA' || s.state === id).map((s) => s.r);
  const shown = of(filter);

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader icon="dashboard" title="Tổng quan" />

      <div role="group" aria-label="Lọc theo tình trạng chụp" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {FILTERS.map((f) => {
          const list = of(f.id);
          const on = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(f.id)}
              className={`rounded-xl border bg-white p-4 text-left transition-colors hover:bg-ink-paper ${on ? 'border-ink-accent ring-1 ring-ink-accent' : 'border-ink-border'}`}
            >
              <span className="block text-sm font-medium text-ink-muted">{f.label}</span>
              <span className={`mt-1 block text-2xl font-semibold tabular-nums ${f.tone}`}>{list.length} <span className="text-sm font-normal text-ink-muted">mẫu, {list.reduce((s, r) => s + r.framesCount, 0)} khung</span></span>
            </button>
          );
        })}
      </div>

      <section className="overflow-hidden rounded-xl border border-ink-border bg-white">
        <div className="flex flex-col gap-3 border-b border-ink-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <h2 className="text-lg font-semibold text-ink-charcoal">{FILTERS.find((f) => f.id === filter)!.label} ({shown.length})</h2>
          <input type="search" aria-label="Tìm ref, khách hàng, người đề nghị" placeholder="Tìm ref, khách, người đề nghị" value={search} onChange={(e) => setSearch(e.target.value)} className={`${dialogInput} sm:max-w-72`} />
        </div>
        {shown.length ? (
          <SampleTable
            key={filter}
            label="Tình trạng chụp từng mẫu"
            requests={shown}
            lastHead="Đã hoàn thành"
            last={{ cell: (_, l) => (
              <span className={`font-medium tabular-nums ${l.done === l.frames ? 'text-emerald-800' : l.done ? 'text-amber-900' : 'text-ink-muted'}`}>
                {l.done === l.frames ? 'Xong' : l.done ? `${l.done}/${l.frames} khung` : 'Chưa'}
              </span>
            ) }}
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
