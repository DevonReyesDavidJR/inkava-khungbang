import React, { useMemo, useState } from 'react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull } from '../data/seedData';
import { FRAME_WAREHOUSE_MONTHS, frameWarehouseCutoff, pruneFrameWarehouse, stampIsoDate } from '../utils/demandScope';
import { PageHeader } from './PageHeader';

type SourceFilter = 'ALL' | 'INSPECTION' | 'SHOT';

const SOURCE_LABEL = { INSPECTION: 'Kiểm kho', SHOT: 'Đã chụp' } as const;

/** Kho chứa khung: mọi bộ khung đã kiểm đủ hoặc đã chụp trong 6 tháng gần nhất. */
export const FrameWarehouseView: React.FC = () => {
  const { verifiedFrames } = useKhungBan();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SourceFilter>('ALL');

  const all = useMemo(
    () =>
      pruneFrameWarehouse(verifiedFrames ?? []).sort((a, b) =>
        `${stampIsoDate(b.verifiedAt)} ${b.verifiedAt}`.localeCompare(`${stampIsoDate(a.verifiedAt)} ${a.verifiedAt}`)
      ),
    [verifiedFrames]
  );
  const q = query.trim().toUpperCase();
  const rows = all.filter(
    (v) =>
      (source === 'ALL' || v.source === source) &&
      (!q || v.styleCode.toUpperCase().includes(q) || v.groupSize.toUpperCase().includes(q) || v.machineTech.toUpperCase().includes(q))
  );
  const count = (s: SourceFilter) => (s === 'ALL' ? all.length : all.filter((v) => v.source === s).length);

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <PageHeader
        icon="warehouse"
        title="Kho chứa khung"
        meta={`${all.length} bộ khung · lưu ${FRAME_WAREHOUSE_MONTHS} tháng gần nhất (từ ${formatVnDateFull(frameWarehouseCutoff())})`}
      />

      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-ink-border bg-white p-3">
        {(['ALL', 'INSPECTION', 'SHOT'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSource(s)}
            className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              source === s ? 'border-ink-cobalt bg-ink-cobalt text-white' : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
            }`}
          >
            {s === 'ALL' ? 'Tất cả' : SOURCE_LABEL[s]} ({count(s)})
          </button>
        ))}
        <label htmlFor="warehouse-search" className="sr-only">
          Tìm mã hàng, mã khung
        </label>
        <input
          id="warehouse-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm mã hàng, mã khung, công nghệ"
          className="h-9 min-w-0 flex-1 rounded-lg border border-ink-border bg-white px-3 text-sm sm:max-w-xs sm:ml-auto"
        />
      </div>

      <section className="overflow-x-auto rounded-xl border border-ink-border bg-white">
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-muted">Chưa có khung nào trong kho khớp bộ lọc.</p>
        ) : (
          <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-medium text-slate-700">
                <th className="px-4 py-3 whitespace-nowrap">Mã hàng</th>
                <th className="px-4 py-3 whitespace-nowrap">Công nghệ</th>
                <th className="px-4 py-3 whitespace-nowrap">Mã khung</th>
                <th className="px-4 py-3 whitespace-nowrap">Nguồn</th>
                <th className="px-4 py-3 whitespace-nowrap">Thời điểm</th>
                <th className="px-4 py-3 whitespace-nowrap">Người xác nhận</th>
                <th className="px-4 py-3">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-border/80">
              {rows.map((v) => (
                <tr key={v.id} className="hover:bg-ink-paper/50">
                  <td className="px-4 py-3 font-semibold tabular-nums text-ink-charcoal whitespace-nowrap">{v.styleCode}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{v.machineTech}</td>
                  <td className="px-4 py-3 tabular-nums whitespace-nowrap">{v.groupSize}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{SOURCE_LABEL[v.source]}</td>
                  <td className="px-4 py-3 tabular-nums text-xs text-ink-muted whitespace-nowrap">{v.verifiedAt}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{v.verifiedBy}</td>
                  <td className="px-4 py-3 text-slate-700">{v.note || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
