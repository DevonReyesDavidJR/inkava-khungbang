import React, { useMemo, useState } from 'react';
import { CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull } from '../data/seedData';
import { FRAME_WAREHOUSE_MONTHS, frameWarehouseCutoff, pruneFrameWarehouse, stampIsoDate, styleKey } from '../utils/demandScope';
import { getPermissions } from '../auth/permissions';
import type { VerifiedFrameRecord } from '../types/khungban';
import { inStock } from '../utils/stockTlkt';
import { Dialog, dialogBtn } from './Dialog';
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

/**
 * Kho chứa khung (một tab của trang Kiểm kho khung): bộ đã chụp từ 01/12/2026, giữ 6 tháng gần nhất; mỗi mã một dòng, nhấn để xem từng bộ.
 * Bộ chưa khớp TLKT nằm ở "Chờ đối chiếu" tới khi khớp hoặc có người kiểm kho xác nhận.
 */
export const FrameWarehouseView: React.FC = () => {
  const { verifiedFrames, currentRole, confirmStockFrame } = useKhungBan();
  const canConfirm = getPermissions(currentRole).canInspectWarehouse;
  const [view, setView] = useState<'STOCK' | 'WAITING'>('STOCK');
  const [asking, setAsking] = useState<VerifiedFrameRecord | null>(null);
  const [search, setSearch] = useState('');
  const [selectedTech, setSelectedTech] = useState('ALL');
  const [open, setOpen] = useState<string | null>(null);

  // Mới nhất trước.
  const { stock, waiting } = useMemo(() => {
    const all = pruneFrameWarehouse(verifiedFrames ?? []).sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    return { stock: all.filter((v) => inStock(v) && (v.source === 'SHOT' || v.okBy)), waiting: all.filter((v) => !inStock(v)) };
  }, [verifiedFrames]);
  const shot = view === 'STOCK' ? stock : waiting;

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
      <p className="px-1 text-xs text-ink-muted">
        {view === 'STOCK'
          ? `${styleTotal} mã · ${shot.length} bộ khung khớp TLKT hoặc đã kiểm kho · từ ${formatVnDateFull(frameWarehouseCutoff())}, lưu ${FRAME_WAREHOUSE_MONTHS} tháng`
          : `${styleTotal} mã · ${shot.length} bộ khung chưa khớp TLKT, chưa tính là có trong kho`}
      </p>

      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
        <div className="chip-row items-center" role="group" aria-label="Chọn danh sách khung">
          {([['STOCK', 'Trong kho', stock.length], ['WAITING', 'Chờ đối chiếu', waiting.length]] as const).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => { setView(id); setOpen(null); }}
              className={`min-h-10 rounded-lg border px-3 py-1 text-xs font-medium tabular-nums transition-colors sm:min-h-9 ${
                view === id ? 'border-ink-accent bg-ink-accent text-white' : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
              }`}
            >
              {label} ({count})
            </button>
          ))}
        </div>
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
          <div className="text-sm font-semibold text-ink-charcoal">{view === 'STOCK' ? `Chưa có bộ khung nào khớp TLKT từ ${formatVnDateFull(frameWarehouseCutoff())}.` : 'Không có bộ khung nào chờ đối chiếu.'}</div>
        </div>
      ) : sections.length === 0 ? (
        <div className="rounded-xl border border-ink-border bg-white p-8 text-center text-sm text-ink-muted">Không tìm thấy mã hàng nào khớp bộ lọc hiện tại.</div>
      ) : (
        <div className="space-y-4">
          {sections.map(({ tech, rows }) => (
            <section key={tech} className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <div className="flex items-center gap-2 border-b border-ink-border bg-ink-paper/75 px-4 py-2">
                <h2 className="text-sm font-semibold text-ink-charcoal">{tech}</h2>
                <span className="rounded-md border border-ink-border bg-white px-2 py-0.5 text-xs font-medium tabular-nums text-ink-accent">{rows.length} mã</span>
              </div>
              <ul className="divide-y divide-ink-border">
                {rows.map((row) => {
                  const expanded = open === row.key;
                  const detailId = `warehouse-detail-${row.key}`;
                  return (
                    <li key={row.key} className={`border-l-2 ${view === 'STOCK' ? 'border-l-emerald-600' : 'border-l-amber-400'}`}>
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
                          <StatusTile status={view === 'STOCK' ? 'done' : 'todo'} />
                          {row.frames.length} bộ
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
                                {view === 'STOCK' && v.tlktNote ? ` · ${v.tlktNote}` : ''}
                              </div>
                              {view === 'WAITING' && (
                                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                                  <span className="min-w-0 break-words font-medium text-amber-900">{v.tlktNote ?? 'Đang chờ app so với TLKT'}</span>
                                  {canConfirm && (
                                    <button type="button" onClick={() => setAsking(v)} className="min-h-10 rounded-lg border border-ink-border bg-white px-3 py-1 font-medium text-ink-accent hover:bg-ink-well sm:min-h-8">
                                      Xác nhận có trong kho
                                    </button>
                                  )}
                                </div>
                              )}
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
      {asking && (
        <Dialog
          alert
          width="sm"
          title={`Xác nhận ${asking.styleCode} có trong kho?`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <button type="button" onClick={() => setAsking(null)} className={dialogBtn.secondary}>Để sau</button>
              <button type="button" onClick={() => { confirmStockFrame(asking.id); setAsking(null); }} className={dialogBtn.primary}>Đã kiểm, có đủ khung</button>
            </>
          }
        >
          <p className="break-words px-4 pb-5 text-sm text-ink-charcoal sm:px-5">
            {asking.groupSize} · {asking.machineTech}. {asking.tlktNote ?? 'App chưa so bộ này với TLKT'}. Chỉ xác nhận khi đã đếm khung thực tế.
          </p>
        </Dialog>
      )}
    </div>
  );
};
