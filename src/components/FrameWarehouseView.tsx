import React, { useMemo, useState } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull } from '../data/seedData';
import { FRAME_WAREHOUSE_MONTHS, frameWarehouseCutoff, pruneFrameWarehouse, stampIsoDate, styleKey } from '../utils/demandScope';
import type { VerifiedFrameRecord } from '../types/khungban';
import { PageHeader } from './PageHeader';

interface StyleGroup {
  key: string;
  styleCode: string;
  frames: VerifiedFrameRecord[];
  techs: string[];
  lastAt: string;
}

const sortKey = (v: VerifiedFrameRecord) => `${stampIsoDate(v.verifiedAt)} ${v.verifiedAt}`;

/** Kho chứa khung: các bộ khung đã chụp trong 6 tháng gần nhất, mỗi mã hàng một dòng, nhấn để xem chi tiết. */
export const FrameWarehouseView: React.FC = () => {
  const { verifiedFrames } = useKhungBan();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, StyleGroup>();
    const shot = pruneFrameWarehouse((verifiedFrames ?? []).filter((v) => v.source === 'SHOT'));
    for (const v of shot.sort((a, b) => sortKey(b).localeCompare(sortKey(a)))) {
      const key = styleKey(v.styleCode);
      const g = map.get(key) ?? { key, styleCode: v.styleCode, frames: [], techs: [], lastAt: v.verifiedAt };
      g.frames.push(v);
      if (v.machineTech && !g.techs.includes(v.machineTech)) g.techs.push(v.machineTech);
      map.set(key, g);
    }
    return Array.from(map.values());
  }, [verifiedFrames]);

  const q = query.trim().toUpperCase();
  const rows = q
    ? groups.filter((g) => g.key.includes(q) || g.frames.some((v) => v.groupSize.toUpperCase().includes(q) || v.machineTech.toUpperCase().includes(q)))
    : groups;
  const frameTotal = groups.reduce((n, g) => n + g.frames.length, 0);

  return (
    <div className="w-full min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <PageHeader
        icon="warehouse"
        title="Kho chứa khung"
        meta={`${groups.length} mã hàng · ${frameTotal} bộ khung đã chụp · từ ${formatVnDateFull(frameWarehouseCutoff())} (${FRAME_WAREHOUSE_MONTHS} tháng)`}
      >
        <label htmlFor="warehouse-search" className="sr-only">
          Tìm mã hàng, mã khung
        </label>
        <input
          id="warehouse-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm mã hàng, mã khung"
          className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-sm sm:w-64"
        />
      </PageHeader>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-ink-border bg-white p-6 text-center text-sm text-ink-muted">Chưa có khung đã chụp nào khớp tìm kiếm.</p>
      ) : (
        <ul className="divide-y divide-ink-border/80 overflow-hidden rounded-xl border border-ink-border bg-white">
          {rows.map((g) => {
            const expanded = open === g.key;
            return (
              <li key={g.key}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : g.key)}
                  className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-ink-paper/60"
                >
                  <CaretRight size={14} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform ${expanded ? 'rotate-90' : ''}`} />
                  <span className="min-w-0 flex-1 truncate font-semibold tabular-nums text-ink-charcoal">{g.styleCode}</span>
                  <span className="hidden text-xs text-ink-muted sm:inline">{g.techs.join(', ')}</span>
                  <span className="shrink-0 tabular-nums text-xs text-slate-700">{g.frames.length} khung</span>
                  <span className="w-20 shrink-0 text-right tabular-nums text-xs text-ink-muted">{formatVnDateFull(stampIsoDate(g.lastAt)) || g.lastAt}</span>
                </button>
                {expanded && (
                  <div className="overflow-x-auto border-t border-ink-border bg-ink-paper/50 px-4 py-2">
                    <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                      <thead>
                        <tr className="text-ink-muted">
                          <th className="py-1.5 pr-3 font-medium">Mã khung</th>
                          <th className="py-1.5 pr-3 font-medium">Công nghệ</th>
                          <th className="py-1.5 pr-3 font-medium">Thời điểm chụp</th>
                          <th className="py-1.5 pr-3 font-medium">Người xác nhận</th>
                          <th className="py-1.5 font-medium">Ghi chú</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-border/60">
                        {g.frames.map((v) => (
                          <tr key={v.id}>
                            <td className="py-1.5 pr-3 font-semibold tabular-nums whitespace-nowrap">{v.groupSize}</td>
                            <td className="py-1.5 pr-3 whitespace-nowrap">{v.machineTech}</td>
                            <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{v.verifiedAt}</td>
                            <td className="py-1.5 pr-3 whitespace-nowrap">{v.verifiedBy}</td>
                            <td className="py-1.5 text-slate-700">{v.note || ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
