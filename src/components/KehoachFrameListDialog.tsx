import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileXls, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../motion/motionTokens';
import { fetchKhungByRef, findKehoachAssignmentsForStyle, type KehoachFrameDetail, formatKehoachSizeSummary, getKehoachAssignedTechnologies, getPlannedKehoachFrameLists, KEHOACH_FRAME_COLUMNS, type KehoachKhungResponse } from '../services/kehoachApi';
import { lookupScreenRoomPlan, type ScreenRoomPlanLookup, type ScreenRoomSampleContext } from '../services/screenRoomPlan';
import { exportKehoachFrameApproval } from '../utils/excelUtils';
import { formatVnDateFull, formatVnDateShort, TODAY } from '../data/seedData';
import type { PrepRequest } from '../types/khungban';
import { backlogRequests, backlogSince } from '../utils/backlog';
import { useKhungBan } from '../store/useKhungBanStore';
import { ScreenRoomPlanByRef } from './ScreenRoomPlanByRef';
import { pickScreenRowsForRef, refKey } from '../utils/screenRoomStatus';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';


interface ColorBlock {
  printId: number;
  print: string;
  colors: string[];
  codes: { code: string; nhom: string; soKhung: number | null }[];
  days: string[];
  machines: string[];
  rows: KehoachFrameDetail[];
  soKhungXeo?: number;
}

/** Gom theo hình in (mỗi màu một TLKT): chỉ hình in có lệnh chạy, kèm màu, mã khung, ngày máy và chi tiết khung. */
function colorBlocksFor(assignments: ReturnType<typeof findKehoachAssignmentsForStyle>, technology: string): ColorBlock[] {
  const map = new Map<string, { b: ColorBlock; colors: Set<string>; codes: Map<string, { nhom: string; soKhung: number | null }>; days: Set<string>; mach: Set<string> }>();
  for (const a of assignments) {
    if (a.technology !== technology) continue;
    const running = (a.printGroups ?? []).filter((pg) => !a.jobPrintIds?.length || a.jobPrintIds.includes(pg.printId));
    for (const pg of running) {
      const id = pg.colors?.length ? `c:${[...pg.colors].sort().join(',')}` : `p:${pg.printId}`;
      const e = map.get(id) ?? {
        b: { printId: pg.printId, print: pg.print, colors: [], codes: [], days: [], machines: [], rows: [] } as ColorBlock,
        colors: new Set<string>(), codes: new Map(), days: new Set<string>(), mach: new Set<string>(),
      };
      (pg.colors ?? []).forEach((c) => e.colors.add(c));
      if (a.frameCode && !e.codes.has(a.frameCode)) e.codes.set(a.frameCode, { nhom: pg.nhomSize.join(' + ') || 'Chưa rõ nhóm size', soKhung: pg.soKhung });
      e.days.add(a.day);
      if (a.machine) e.mach.add(a.machine);
      const detail = a.details.find((d) => d.printId === pg.printId);
      if (detail && !e.b.rows.length) { e.b.rows = detail.rows; e.b.soKhungXeo = detail.soKhungXeo; }
      map.set(id, e);
    }
  }
  return Array.from(map.values()).map(({ b, colors, codes, days, mach }) => ({
    ...b,
    colors: Array.from(colors).sort(),
    codes: Array.from(codes.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([code, v]) => ({ code, ...v })),
    days: Array.from(days).sort(),
    machines: Array.from(mach).sort(),
  })).sort((x, y) => (x.days[0] ?? '').localeCompare(y.days[0] ?? ''));
}

export function KehoachFrameListDialog({ styleCode, samples = [], onClose }: {
  styleCode: string;
  samples?: ScreenRoomSampleContext[];
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<KehoachKhungResponse | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [plan, setPlan] = useState<ScreenRoomPlanLookup | null>(null);
  const [planError, setPlanError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const { kehoachAssignments, realtimeSync, requests } = useKhungBan();
  const customerRef = useRef('');

  useFocusTrap(true, dialogRef, onClose);
  const [sampleFile, setSampleFile] = useState<{ name: string; syncedAt: string } | null>(null);
  useEffect(() => {
    if (!isServerApiMode()) return;
    let alive = true;
    void serverApiRequest<{ name: string; syncedAt: string }>('/sharepoint/sample-file?meta=1').then((res) => {
      if (alive && res.ok && res.data) setSampleFile(res.data);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchKhungByRef(styleCode, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error && reason.name !== 'AbortError'
            ? reason.message
            : 'Không tải được danh sách khung từ API Kế hoạch.');
        }
      });
    return () => controller.abort();
  }, [styleCode, attempt]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    lookupScreenRoomPlan(styleCode, signal)
      // Kết quả gồm cả dòng mã rút gọn ("LCB-TE8106" -> "8106") của mọi khách: chỉ giữ đúng mã, hoặc mã rút gọn cùng khách.
      .then((data) => ({ ...data, rows: pickScreenRowsForRef(data.rows, styleCode, customerRef.current) }))
      .then((data) => {
        if (!controller.signal.aborted) setPlan(data);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setPlanError(reason instanceof Error ? reason.message : 'Không đọc được kế hoạch Phòng Bảng.');
      });
    return () => controller.abort();
  }, [styleCode]);

  const currentAssignments = findKehoachAssignmentsForStyle(kehoachAssignments, styleCode);
  customerRef.current = currentAssignments[0]?.customer ?? '';
  // Mã mẫu: dữ liệu nằm trong file Phát Triển Mẫu (Phòng Mẫu), không nằm trong sheet Phòng Bảng hay API Kế hoạch.
  const sampleRequests = requests
    .filter((r) => r.type === 'MAU' && !r.orderCancelled && refKey(r.styleCode) === refKey(styleCode))
    .filter((r) => !samples.length || samples.some((smp) => refKey(smp.customer) === refKey(r.customer) && (!smp.neededDate || smp.neededDate === r.neededDate)))
    .sort((a, b) => b.neededDate.localeCompare(a.neededDate));
  // Phiếu tồn không còn trong lịch máy: API không trả chi tiết nữa nên lấy danh sách khung đã lưu trên phiếu.
  const savedBacklog = backlogRequests(requests, TODAY).filter((r) =>
    r.type !== 'MAU' && refKey(r.styleCode) === refKey(styleCode) && !currentAssignments.some((a) => a.requestId === r.id) &&
    (!r.id.startsWith('KCC-REQ:') || r.kehoachDueDays));
  const sampleMode = samples.length > 0 || (sampleRequests.length > 0 && currentAssignments.length === 0);
  const planningLoaded = Boolean(realtimeSync.lastSyncAt || realtimeSync.error);
  const planConfirmed = Boolean(realtimeSync.lastSyncAt && !realtimeSync.error);
  const plannedTechnologies = getKehoachAssignedTechnologies(currentAssignments);
  const lists = getPlannedKehoachFrameLists(result, plannedTechnologies);

  const renderRows = (rows: KehoachFrameDetail[], aria: string) => rows.length > 0 ? (
    <div tabIndex={0} role="region" aria-label={`Bảng khung ${aria}`} className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-left text-xs text-ink-charcoal">
        <thead className="border-y border-ink-border bg-ink-paper">
          <tr>
            {KEHOACH_FRAME_COLUMNS.map(([heading]) => <th key={heading} scope="col" className="whitespace-nowrap px-3 py-2">{heading}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-border">
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="align-top even:bg-ink-paper/60">
              {KEHOACH_FRAME_COLUMNS.map(([heading, getValue]) => {
                const value = getValue(row);
                return <td key={heading} className="max-w-52 break-words px-3 py-2">{value === '' || value == null ? '-' : value}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="border-t border-ink-border px-3 py-2 text-xs text-ink-muted">API chưa có chi tiết khung theo mã hàng và công nghệ này.</p>
  );

  /** Danh sách khung lưu trên phiếu, kèm khung nào đã chụp. */
  const renderSavedRequest = (r: PrepRequest) => {
    const done = new Set(r.status === 'DA_XONG' ? r.selectedLayers.map((_, i) => i) : r.completedFrameIndices ?? []);
    return (
      <section key={r.id} className="overflow-hidden rounded-lg border border-ink-border">
        <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 bg-ink-well px-3 py-2 text-xs font-medium text-ink-charcoal">
          <span>Cần ngày {formatVnDateFull(r.type === 'MAU' ? r.neededDate : backlogSince(r))}{r.neededTime ? ` · ${r.neededTime}` : ''}</span>
          <span className="font-medium text-ink-muted">{r.customer} · {r.machine}</span>
          {r.type !== 'MAU' && <span className="font-mono">{r.groupSize}</span>}
          <span className={r.status === 'DA_XONG' ? 'text-emerald-800' : 'text-ink-accent'}>
            {done.size}/{r.framesCount} khung đã xong{r.status === 'DA_XONG' ? ' · Đã xong' : ''}
          </span>
        </h3>
        {(r.note || r.completedBy) && (
          <p className="border-t border-ink-border px-3 py-1.5 text-xs text-ink-muted">
            {[r.note, r.completedBy ? `Xác nhận: ${r.completedBy}${r.completedAt ? ` (${r.completedAt})` : ''}` : ''].filter(Boolean).join(' · ')}
          </p>
        )}
        <ol className="divide-y divide-ink-border border-t border-ink-border text-xs">
          {r.selectedLayers.map((label, i) => (
            <li key={i} className="flex items-start justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0 break-words"><span className="mr-2 text-ink-muted tabular-nums">#{String(i + 1).padStart(2, '0')}</span>{label}</span>
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 font-semibold ${done.has(i) ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>
                {done.has(i) ? 'Đã xong' : 'Chưa chụp'}
              </span>
            </li>
          ))}
        </ol>
      </section>
    );
  };

  const exportForApproval = async () => {
    setExporting(true);
    setExportError('');
    try {
      await exportKehoachFrameApproval(styleCode, lists);
    } catch {
      setExportError('Không xuất được file duyệt khung. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  const dialog = (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-modal-in flex max-h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-t-2xl border border-ink-border bg-white shadow-2xl sm:rounded-2xl"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-ink-border px-4 py-3 sm:px-5">
          <h2 id={titleId} className="min-w-0 flex-1 break-words text-lg font-semibold text-ink-charcoal">
            Danh sách khung mã <span className="tabular-nums">{styleCode}</span>
          </h2>
          <button
            type="button"
            aria-label="Đóng danh sách khung (Esc)"
            title="Đóng (Esc)"
            onClick={onClose}
            className="order-last inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
          >
            <kbd className="hidden rounded border border-ink-border bg-ink-paper px-1.5 py-0.5 text-xs font-medium text-ink-muted sm:inline-block">Esc</kbd>
            <X size={18} aria-hidden="true" />
          </button>
          {planConfirmed && lists.length > 0 && (
            <button type="button" disabled={exporting} onClick={() => void exportForApproval()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-ink-border px-3 text-xs font-medium text-ink-accent hover:bg-ink-accent-soft disabled:opacity-50">
              <FileXls size={16} aria-hidden="true" /> {exporting ? 'Đang xuất…' : 'Xuất Excel duyệt khung'}
            </button>
          )}
        </header>

        <div className="min-h-24 space-y-5 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
          {currentAssignments.length > 0 && (
            <div className="rounded-lg bg-ink-accent-soft px-3 py-2 text-xs text-ink-charcoal">
              <p className="font-semibold">{planConfirmed ? 'Máy đã xếp theo API Kế hoạch' : 'Máy ở lần đồng bộ API gần nhất'}</p>
              <p>{[...new Set(currentAssignments.map((assignment) => [assignment.ref, assignment.technologyLabel, assignment.machine, formatVnDateFull(assignment.day)].filter(Boolean).join(' · ')))].join(' / ')}</p>
            </div>
          )}
          {sampleMode ? (
            <section aria-labelledby={`${titleId}-sample`} className="space-y-3">
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <p id={`${titleId}-sample`} className="font-semibold">Lịch chụp mẫu theo file Phát Triển Mẫu</p>
                <p>
                  {sampleFile ? `${sampleFile.name} · server đọc lúc ${sampleFile.syncedAt.slice(0, 16).replace('T', ' ')} (UTC)` : 'File Phòng Mẫu (sheet MẪU)'}.
                  {' '}Dòng có X ở cột "đã hoàn thành" tính là khung đã xong.
                </p>
              </div>
              {sampleRequests.length === 0 ? (
                <p role="status" className="text-sm text-ink-muted">Mã này chưa được nạp từ file Phát Triển Mẫu vào hệ thống.</p>
              ) : sampleRequests.map(renderSavedRequest)}
            </section>
          ) : (
          <>
          {savedBacklog.length > 0 && (
            <section aria-labelledby={`${titleId}-saved`} className="space-y-3">
              <h3 id={`${titleId}-saved`} className="text-sm font-semibold text-ink-charcoal">Khung tồn, theo danh sách lưu trên phiếu</h3>
              {savedBacklog.map(renderSavedRequest)}
            </section>
          )}
          <ScreenRoomPlanByRef plan={plan} error={planError} samples={samples} historical />
          {realtimeSync.error && <p role="status" className="text-xs text-amber-950">Chưa xác minh lại được lịch máy từ API Kế hoạch.</p>}
          {exportError && <p role="alert" className="text-sm text-red-800">{exportError}</p>}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-800">Tra cứu bổ sung danh sách khung. {error}</p>
              <button type="button" onClick={() => { setError(''); setAttempt(attempt + 1); }} className="min-h-9 rounded-lg border border-ink-border px-3 text-xs font-medium text-ink-accent hover:bg-ink-accent-soft">
                Thử lại
              </button>
            </div>
          )}
          {!planningLoaded || (!result && !error && !lists.some((list) => list.total || list.framesToShoot === 0 || list.rows.length)) ? (
            <p role="status" className="text-sm text-ink-muted">Đang xác định máy kế hoạch và danh sách khung…</p>
          ) : lists.length === 0 ? (savedBacklog.length > 0 ? null :
            <p role="status" className="text-sm text-ink-muted">{currentAssignments.length
              ? 'API có lệnh đã xếp cho mã này nhưng chưa có công nghệ để tra chi tiết khung.'
              : 'API Kế hoạch chưa có lệnh đã xếp cho đúng mã này trong đợt đồng bộ.'}</p>
          ) : lists.map(({ ref, technology, label, machines, seasons, nhomSize, sizes, theoNhomSize, total, angledFrames, framesToShoot, conflictingTotals, rows, detailCount, print }) => {
            const sizeSummary = formatKehoachSizeSummary(nhomSize, sizes);
            const blocks = colorBlocksFor(currentAssignments, technology);
            return (
            <section key={`${ref}:${technology}`} className="overflow-hidden rounded-lg border border-ink-border">
              <h3 className="bg-ink-well px-3 py-2 text-xs font-medium text-ink-charcoal">
                {ref} · {label}
                <span className="ml-2 font-medium text-ink-muted">{machines.join(', ') || 'Kế hoạch ghi theo công nghệ'}</span>
                <span className="ml-2 text-ink-accent">
                  {framesToShoot !== null ? `${framesToShoot} khung cần chụp` : total > 0 ? `${total} khung theo công nghệ · Chưa rõ trạng thái chụp` : 'Chưa xác định được số khung cần chụp'}
                </span>
                {sizeSummary && (
                  <span className="ml-2 rounded-md bg-ink-accent-soft px-2 py-0.5 text-xs font-medium text-ink-accent">
                    Size: {sizeSummary}
                  </span>
                )}
                {theoNhomSize && (
                  <span className="ml-1.5 rounded-md bg-ink-accent-soft px-2 py-0.5 text-xs font-medium text-ink-accent">
                    Theo nhóm size
                  </span>
                )}
                {angledFrames > 0 && (
                  <span className="ml-2 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950">
                    {angledFrames} khung xéo
                  </span>
                )}
              </h3>
              {seasons.length > 0 && <p className="border-t border-ink-border px-3 py-1.5 text-xs text-ink-muted">Mùa {seasons.join(', ')}</p>}
              {conflictingTotals.length > 0 && (
                <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  Kế hoạch có các số khung khác nhau cho công nghệ này ({conflictingTotals.join(', ')}). Cần đối chiếu trước khi duyệt.
                </p>
              )}
                {blocks.length > 0 ? blocks.map((b) => {
                  const detailTotal = b.rows.reduce((sum, row) => sum + (row.soKhung ?? 0), 0);
                  const perCode = b.codes.find((c) => c.soKhung)?.soKhung ?? null;
                  return (
                    <div key={b.printId} className="border-t-4 border-ink-border">
                      <div className="bg-ink-accent-soft px-3 py-2 text-xs text-ink-accent">
                        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="tabular-nums text-sm font-semibold">Màu {b.colors.join(', ') || 'chưa rõ'}</span>
                          <span className="font-semibold">Hình in {b.print} #{b.printId}</span>
                          <span>{perCode ? `${perCode} khung/mã khung theo API` : 'API chưa có số khung'}{detailTotal ? ` · chi tiết ${detailTotal} khung` : ''}{b.soKhungXeo ? ` · ${b.soKhungXeo} khung xéo` : ''}</span>
                        </p>
                        <p className="mt-0.5">Lên máy {b.days.map((d) => formatVnDateShort(d)).join(', ')}{b.machines.length ? ` · ${b.machines.join(', ')}` : ''}</p>
                        <p className="mt-0.5 break-words">
                          {b.codes.map((c) => `${c.code} (${c.nhom}${c.soKhung ? ` · ${c.soKhung} khung` : ''})`).join(' · ')}
                        </p>
                      </div>
                      {renderRows(b.rows, `${ref} ${label} màu ${b.colors.join(', ')}`)}
                    </div>
                  );
                }) : (
                <div className="border-t border-ink-border">
                  {print && <p className="break-words px-3 py-2 text-xs text-ink-muted">Hình in tham chiếu {print}</p>}
                  {!conflictingTotals.length && total > 0 && detailCount > 0 && detailCount !== total && (
                    <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      Chi tiết hiện có {detailCount} khung. Phòng Bảng cần đối chiếu với tổng {total} khung của công nghệ.
                    </p>
                  )}
                  {renderRows(rows, `${ref} ${label}`)}
                </div>
                )}
            </section>
            );
          })}
          </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}
