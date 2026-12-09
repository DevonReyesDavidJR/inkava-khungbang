import { useEffect, useId, useRef, useState } from 'react';
import { FileXls, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../motion/motionTokens';
import { fetchKhungByRef, findKehoachAssignmentsForStyle, getKehoachAssignedTechnologies, getPlannedKehoachFrameLists, KEHOACH_FRAME_COLUMNS, type KehoachKhungResponse, type KehoachTechnology } from '../services/kehoachApi';
import { lookupScreenRoomPlan, type ScreenRoomPlanLookup, type ScreenRoomSampleContext } from '../services/screenRoomPlan';
import { exportKehoachFrameApproval } from '../utils/excelUtils';
import { formatVnDateFull } from '../data/seedData';
import { useKhungBan } from '../store/useKhungBanStore';
import { ScreenRoomPlanByRef } from './ScreenRoomPlanByRef';

export function KehoachFrameListDialog({ styleCode, samples = [], requests = [], onClose, onApprove, approvalTechnology }: {
  styleCode: string;
  samples?: ScreenRoomSampleContext[];
  requests?: { id: string; framesCount: number }[];
  onClose: () => void;
  onApprove?: (requestIds: string[]) => void;
  approvalTechnology?: KehoachTechnology;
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
  const { kehoachAssignments, realtimeSync } = useKhungBan();

  useFocusTrap(true, dialogRef, onClose);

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
    lookupScreenRoomPlan(styleCode, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      .then((data) => {
        if (!controller.signal.aborted) setPlan(data);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setPlanError(reason instanceof Error ? reason.message : 'Không đọc được kế hoạch Phòng Bảng.');
      });
    return () => controller.abort();
  }, [styleCode]);

  const currentAssignments = findKehoachAssignmentsForStyle(kehoachAssignments, styleCode);
  const planningLoaded = Boolean(realtimeSync.lastSyncAt || realtimeSync.error);
  const planConfirmed = Boolean(realtimeSync.lastSyncAt && !realtimeSync.error);
  const plannedTechnologies = getKehoachAssignedTechnologies(currentAssignments);
  const lists = getPlannedKehoachFrameLists(result, plannedTechnologies);
  const approvalList =
    lists.find((list) => list.technology === approvalTechnology &&
      list.ref.trim().toUpperCase() === styleCode.trim().toUpperCase()) ??
    lists.find((list) => list.ref.trim().toUpperCase() === styleCode.trim().toUpperCase()) ??
    lists[0];
  const approvalRequests = requests.filter((request) => currentAssignments.some((assignment) =>
    assignment.ref === approvalList?.ref && assignment.technology === approvalList?.technology && assignment.requestId === request.id));
  const approvalCount = approvalRequests.reduce((sum, request) => sum + request.framesCount, 0);
  const canOpenApproval = Boolean(
    onApprove &&
    planConfirmed &&
    approvalRequests.length > 0 &&
    approvalCount > 0 &&
    (approvalList?.framesToShoot ?? approvalCount) > 0
  );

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

  return (
    <div className="ink-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-modal-in flex max-h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-t-2xl border border-ink-border bg-white shadow-2xl sm:rounded-2xl"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-ink-border px-4 py-3 sm:px-5">
          <h2 id={titleId} className="min-w-0 flex-1 break-words text-base font-bold text-ink-charcoal">
            Danh sách khung mã <span className="font-mono">{styleCode}</span>
          </h2>
          <button type="button" aria-label="Đóng danh sách khung" onClick={onClose} className="order-last rounded-lg p-2 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal">
            <X size={18} aria-hidden="true" />
          </button>
          {canOpenApproval && onApprove && (
            <button type="button" onClick={() => onApprove(approvalRequests.map(({ id }) => id))} className="min-h-9 rounded-lg bg-ink-cobalt px-3 text-xs font-bold text-white hover:bg-ink-cobalt-hover">
              Kiểm &amp; duyệt khung đã xếp
            </button>
          )}
          {planConfirmed && lists.length > 0 && (
            <button type="button" disabled={exporting} onClick={() => void exportForApproval()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-ink-border px-3 text-xs font-bold text-ink-cobalt hover:bg-ink-cobalt-soft disabled:opacity-50">
              <FileXls size={16} aria-hidden="true" /> {exporting ? 'Đang xuất…' : 'Xuất Excel duyệt khung'}
            </button>
          )}
        </header>

        <div className="min-h-24 space-y-5 overflow-y-auto p-4 sm:p-5">
          {currentAssignments.length > 0 && (
            <div className="rounded-lg bg-ink-cobalt-soft px-3 py-2 text-xs text-ink-charcoal">
              <p className="font-bold">{planConfirmed ? 'Máy đã xếp theo API Kế hoạch' : 'Máy ở lần đồng bộ API gần nhất'}</p>
              <p>{[...new Set(currentAssignments.map((assignment) => [assignment.ref, assignment.technologyLabel, assignment.machine, formatVnDateFull(assignment.day)].filter(Boolean).join(' · ')))].join(' / ')}</p>
            </div>
          )}
          <ScreenRoomPlanByRef plan={plan} error={planError} samples={samples} historical />
          {realtimeSync.error && <p role="status" className="text-xs text-amber-950">Chưa xác minh lại được lịch máy từ API Kế hoạch.</p>}
          {exportError && <p role="alert" className="text-sm text-red-800">{exportError}</p>}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-800">Tra cứu bổ sung danh sách khung. {error}</p>
              <button type="button" onClick={() => { setError(''); setAttempt(attempt + 1); }} className="min-h-9 rounded-lg border border-ink-border px-3 text-xs font-bold text-ink-cobalt hover:bg-ink-cobalt-soft">
                Thử lại
              </button>
            </div>
          )}
          {!planningLoaded || (!result && !error && !lists.some((list) => list.total || list.framesToShoot === 0 || list.rows.length)) ? (
            <p role="status" className="text-sm text-ink-muted">Đang xác định máy kế hoạch và danh sách khung…</p>
          ) : lists.length === 0 ? (
            <p role="status" className="text-sm text-ink-muted">{currentAssignments.length
              ? 'API có lệnh đã xếp cho mã này nhưng chưa có công nghệ để tra chi tiết khung.'
              : 'API Kế hoạch chưa có lệnh đã xếp cho đúng mã này trong đợt đồng bộ.'}</p>
          ) : lists.map(({ ref, technology, label, machines, seasons, total, angledFrames, framesToShoot, conflictingTotals, rows, detailCount, print }) => (
            <section key={`${ref}:${technology}`} className="overflow-hidden rounded-lg border border-ink-border">
              <h3 className="bg-ink-well px-3 py-2 text-xs font-bold text-ink-charcoal">
                {ref} · {label}
                <span className="ml-2 font-medium text-ink-muted">{machines.join(', ') || 'Kế hoạch ghi theo công nghệ'}</span>
                <span className="ml-2 text-ink-cobalt">
                  {framesToShoot !== null ? `${framesToShoot} khung cần chụp` : total > 0 ? `${total} khung theo công nghệ · Chưa rõ trạng thái chụp` : 'Chưa xác định được số khung cần chụp'}
                </span>
                {angledFrames > 0 && (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-950">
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
                <div className="border-t border-ink-border">
                  {print && <p className="break-words px-3 py-2 text-xs text-ink-muted">Hình in tham chiếu {print}</p>}
                  {!conflictingTotals.length && total > 0 && detailCount > 0 && detailCount !== total && (
                    <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      Chi tiết hiện có {detailCount} khung. Phòng Bảng cần đối chiếu với tổng {total} khung của công nghệ.
                    </p>
                  )}
                  {rows.length > 0 ? (
                    <div tabIndex={0} role="region" aria-label={`Bảng khung ${ref} ${label}`} className="overflow-x-auto">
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
                  )}
                </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
