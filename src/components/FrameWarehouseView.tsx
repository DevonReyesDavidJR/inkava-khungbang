import React, { useMemo, useState } from 'react';
import { CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull } from '../data/seedData';
import { FRAME_WAREHOUSE_MONTHS, frameWarehouseCutoff, pruneFrameWarehouse, stampIsoDate, styleKey } from '../utils/demandScope';
import type { VerifiedFrameRecord } from '../types/khungban';
import { PageHeader } from './PageHeader';
import { MachineFilterBar } from './MachineFilterBar';
import { EmptyFrameIllustration } from './ScreenMotif';
import { StatusTile } from './StatusTile';

interface StyleRow {
  key: string;
  styleCode: string;
  frames: VerifiedFrameRecord[];
}

const OTHER_TECH = 'Khác';
const sortKey = (v: VerifiedFrameRecord) => `${stampIsoDate(v.verifiedAt)} ${v.verifiedAt}`;
const shortDate = (stamp: string) => {
  const iso = stampIsoDate(stamp);
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : stamp;
};

/** Kho chứa khung: bộ khung đã chụp từ 01/12/2026, giữ 6 tháng gần nhất; mỗi mã một dòng, nhấn để xem từng khung. */
export const FrameWarehouseView: React.FC = () => {
  const { verifiedFrames } = useKhungBan();
  const [search, setSearch] = useState('');
  const [selectedTech, setSelectedTech] = useState('ALL');
  const [open, setOpen] = useState<string | null>(null);

  // Khung đã chụp, mới nhất trước.
  const shot = useMemo(
    () => pruneFrameWarehouse((verifiedFrames ?? []).filter((v) => v.source === 'SHOT')).sort((a, b) => sortKey(b).localeCompare(sortKey(a))),
    [verifiedFrames]
  );

  const q = search.trim().toUpperCase();
  const searched = q
    ? shot.filter((v) => styleKey(v.styleCode).includes(q) || v.groupSize.toUpperCase().includes(q))
    : shot;

  const countsByTech = useMemo(() => {
    const seen = new Map<string, Set<string>>();
    for (const v of searched) {
      const tech = v.machineTech || OTHER_TECH;
      seen.set(tech, (seen.get(tech) ?? new Set()).add(styleKey(v.styleCode)));
    }
    return new Map(Array.from(seen, ([tech, codes]) => [tech, codes.size]));
  }, [searched]);

  // Nhóm theo công nghệ rồi theo mã hàng, như trang Kiểm kho khung.
  const sections = useMemo(() => {
    const byTech = new Map<string, Map<string, StyleRow>>();
    for (const v of searched) {
      const tech = v.machineTech || OTHER_TECH;
      if (selectedTech !== 'ALL' && tech !== selectedTech) continue;
      const styles = byTech.get(tech) ?? new Map<string, StyleRow>();
      const key = styleKey(v.styleCode);
      const row = styles.get(key) ?? { key: `${tech}::${key}`, styleCode: v.styleCode, frames: [] };
      row.frames.push(v);
      styles.set(key, row);
      byTech.set(tech, styles);
    }
    return Array.from(byTech, ([tech, styles]) => ({ tech, rows: Array.from(styles.values()) })).sort((a, b) => a.tech.localeCompare(b.tech));
  }, [searched, selectedTech]);

  const styleTotal = new Set(shot.map((v) => styleKey(v.styleCode))).size;

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <PageHeader
        icon="warehouse"
        title="Kho chứa khung"
        meta={`${styleTotal} mã · ${shot.length} bộ khung đã chụp · từ ${formatVnDateFull(frameWarehouseCutoff())}, lưu ${FRAME_WAREHOUSE_MONTHS} tháng`}
      />

      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-3.5 shadow-2xs">
        <div className="relative max-w-md">
          <label htmlFor="warehouse-search" className="sr-only">
            Tìm mã hàng hoặc mã khung
          </label>
          <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            id="warehouse-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã hàng, mã khung..."
            className="w-full rounded-lg border border-ink-border bg-ink-paper/50 py-2 pl-9 pr-8 text-base sm:text-sm"
          />
          {search && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
        <MachineFilterBar
          selectedTech={selectedTech}
          onSelectTech={setSelectedTech}
          countsByTech={countsByTech}
          totalCount={new Set(searched.map((v) => styleKey(v.styleCode))).size}
          className="border-t border-ink-border pt-2.5"
        />
      </div>

      {shot.length === 0 ? (
        <div className="space-y-1.5 rounded-xl border border-dashed border-ink-border bg-white p-8 text-center">
          <EmptyFrameIllustration />
          <div className="text-sm font-semibold text-ink-charcoal">Chưa có khung nào được chụp từ {formatVnDateFull(frameWarehouseCutoff())}.</div>
        </div>
      ) : sections.length === 0 ? (
        <div className="rounded-xl border border-ink-border bg-white p-8 text-center text-sm text-ink-muted">Không tìm thấy mã hàng nào khớp bộ lọc hiện tại.</div>
      ) : (
        <div className="space-y-4">
          {sections.map(({ tech, rows }) => (
            <section key={tech} className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <div className="flex items-center gap-2 border-b border-ink-border bg-ink-paper/75 px-3.5 py-2">
                <h2 className="text-sm font-semibold text-ink-charcoal">{tech}</h2>
                <span className="rounded-md border border-ink-border bg-white px-2 py-0.5 text-xs font-medium tabular-nums text-ink-cobalt">{rows.length} mã</span>
              </div>
              <ul className="divide-y divide-ink-border">
                {rows.map((row) => {
                  const expanded = open === row.key;
                  const detailId = `warehouse-detail-${row.key}`;
                  return (
                    <li key={row.key} className="border-l-2 border-l-emerald-600">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={detailId}
                        onClick={() => setOpen(expanded ? null : row.key)}
                        className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-emerald-50/35"
                      >
                        <CaretRight size={14} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform duration-150 motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`} />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold tabular-nums text-ink-charcoal">{row.styleCode}</span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium tabular-nums text-ink-charcoal">
                          <StatusTile status="done" />
                          {row.frames.length} khung
                        </span>
                        <span className="w-14 shrink-0 text-right text-xs tabular-nums text-ink-muted">{shortDate(row.frames[0].verifiedAt)}</span>
                      </button>
                      {expanded && (
                        <ul id={detailId} className="divide-y divide-ink-border/70 border-t border-ink-border bg-ink-paper/50 pl-9 pr-3.5">
                          {row.frames.map((v) => (
                            <li key={v.id} className="py-2 text-xs">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                                <span className="font-semibold tabular-nums text-ink-charcoal">{v.groupSize}</span>
                                <span className="tabular-nums text-ink-muted">{v.verifiedAt}</span>
                              </div>
                              <div className="mt-0.5 text-ink-muted">
                                {v.verifiedBy}
                                {v.note ? ` · ${v.note}` : ''}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
