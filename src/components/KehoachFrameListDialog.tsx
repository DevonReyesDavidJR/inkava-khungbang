import { useEffect, useId, useRef, useState } from 'react';
import { FileXls } from '@phosphor-icons/react';
import { Dialog, dialogBtn, FrameLabel, NextWeekTag } from './Dialog';
import { fetchKhungByRef, frameSplitText, findKehoachAssignmentsForStyle, type KehoachFrameDetail, formatKehoachSizeSummary, getKehoachAssignedTechnologies, getKehoachTechnology, getPlannedKehoachFrameLists, KEHOACH_FRAME_COLUMNS, sortSizesNaturally, type KehoachKhungResponse } from '../services/kehoachApi';
import { lookupScreenRoomPlan, type ScreenRoomPlanLookup, type ScreenRoomSampleContext } from '../services/screenRoomPlan';
import { exportKehoachFrameApproval } from '../utils/excelUtils';
import { addIsoDays, formatVnDateFull, formatVnDateShort, isNextWeek, TODAY } from '../data/seedData';
import type { PrepRequest } from '../types/khungban';
import { backlogRequests, backlogSince } from '../utils/backlog';
import { colorTwins, requestColorFrames, requestSizeTag, twinSavings } from '../utils/scheduleGrouping';
import { screenShotsBySize, type ScreenShotsBySize } from '../utils/planVsShot';
import { useKhungBan } from '../store/useKhungBanStore';
import { ScreenRoomPlanByRef } from './ScreenRoomPlanByRef';
import { pickScreenRowsForRef, refKey } from '../utils/screenRoomStatus';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';

// Trên màn hình đưa Code mực lên đầu cho khỏi bị khuất; file Excel giữ thứ tự cột cũ.
const COLUMNS = [...KEHOACH_FRAME_COLUMNS.slice(-1), ...KEHOACH_FRAME_COLUMNS.slice(0, -1)];


interface ColorBlock {
  printId: number;
  print: string;
  colors: string[];
  codes: { code: string; nhom: string; soKhung: number | null }[];
  days: string[];
  /** "28/12 OV18M", theo thứ tự ngày. */
  runs: string[];
  rows: KehoachFrameDetail[];
  soKhungXeo?: number;
}

/** Gom theo hình in (mỗi màu một TLKT): chỉ hình in có lệnh chạy, kèm màu, mã khung, ngày máy và chi tiết khung. */
function colorBlocksFor(assignments: ReturnType<typeof findKehoachAssignmentsForStyle>, technology: string): ColorBlock[] {
  const map = new Map<string, { b: ColorBlock; colors: Set<string>; codes: Map<string, { nhom: Set<string>; soKhung: number | null }>; days: Set<string>; runs: Set<string> }>();
  for (const a of assignments) {
    if (a.technology !== technology) continue;
    const running = (a.printGroups ?? []).filter((pg) => !a.jobPrintIds?.length || a.jobPrintIds.includes(pg.printId));
    for (const pg of running) {
      const id = pg.colors?.length ? `c:${[...pg.colors].sort().join(',')}` : `p:${pg.printId}`;
      const e = map.get(id) ?? {
        b: { printId: pg.printId, print: pg.print, colors: [], codes: [], days: [], runs: [], rows: [] } as ColorBlock,
        colors: new Set<string>(), codes: new Map(), days: new Set<string>(), runs: new Set<string>(),
      };
      (pg.colors ?? []).forEach((c) => e.colors.add(c));
      if (a.frameCode) {
        const code = e.codes.get(a.frameCode) ?? { nhom: new Set<string>(), soKhung: pg.soKhung };
        pg.nhomSize.forEach((v) => code.nhom.add(v));
        e.codes.set(a.frameCode, code);
      }
      e.days.add(a.day);
      e.runs.add(`${a.day}|${a.machine ?? ''}`);
      const detail = a.details.find((d) => d.printId === pg.printId);
      if (detail && !e.b.rows.length) { e.b.rows = detail.rows; e.b.soKhungXeo = detail.soKhungXeo; }
      map.set(id, e);
    }
  }
  return Array.from(map.values()).map(({ b, colors, codes, days, runs }) => ({
    ...b,
    colors: Array.from(colors).sort(),
    codes: Array.from(codes.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([code, v]) => ({ code, nhom: [...v.nhom].sort().join(', ') || 'Chưa rõ nhóm size', soKhung: v.soKhung })),
    days: Array.from(days).sort(),
    runs: Array.from(runs).sort().map((run) => run.split('|')).map(([day, machine]) => [formatVnDateShort(day), machine].filter(Boolean).join(' ')),
  })).sort((x, y) => x.colors.join().localeCompare(y.colors.join(), 'vi', { numeric: true }) || x.printId - y.printId);
}

interface SizeCell {
  size: string;
  code: string;
  total: number;
  done: number;
  frames: ReturnType<typeof requestColorFrames>[number]['frames'];
  /** Có phiếu chụp trong app hay không; phiếu không ghi màu thì số khung là của cả phiếu. */
  source: 'color' | 'whole' | 'none';
  /** Số khung Phòng Bảng đã tô xanh cho size này mà file không ghi màu và app chưa được tích đủ. */
  unassigned?: number;
}

/** Từng size (mã khung) của một màu, kèm số khung đã chụp theo phiếu trong app. */
function sizeCellsFor(b: ColorBlock, requests: PrepRequest[]): SizeCell[] {
  const cells = b.codes.map(({ code, nhom, soKhung }): SizeCell => {
    const size = requestSizeTag({ groupSize: code, nhomSize: [nhom] });
    const tickets = requests.filter((r) => refKey(r.groupSize) === refKey(code)).map(requestColorFrames);
    const own = tickets.flat().filter((c) => c.color.split(', ').some((v) => b.colors.includes(v)));
    const used = own.length ? own : tickets.flat().filter((c) => !c.color);
    if (!used.length) return { size, code, total: soKhung ?? 0, done: 0, frames: [], source: 'none' };
    return {
      size, code,
      total: used.reduce((n, c) => n + c.total, 0),
      done: used.reduce((n, c) => n + c.done, 0),
      frames: used.flatMap((c) => c.frames),
      source: own.length ? 'color' : 'whole',
    };
  });
  const order = sortSizesNaturally([...new Set(cells.map((c) => c.size))]);
  return cells.sort((x, y) => order.indexOf(x.size) - order.indexOf(y.size) || x.code.localeCompare(y.code));
}

const cellTone = (c: Pick<SizeCell, 'done' | 'total' | 'source' | 'unassigned'>) =>
  c.unassigned && c.done < c.total ? 'text-amber-900' : c.source === 'none' ? 'text-ink-muted' : c.done >= c.total ? 'text-emerald-800' : c.done > 0 ? 'text-amber-900' : 'text-ink-charcoal';
const cellStatus = (c: SizeCell) =>
  c.source === 'none' ? 'Chưa có phiếu chụp' : c.done >= c.total ? 'Đã chụp đủ' : c.unassigned ? `Phòng Bảng đã chụp ${c.unassigned} khung, chưa rõ màu` : c.done > 0 ? `Còn ${c.total - c.done} khung` : 'Chưa chụp';

/** Bảng tổng màu × size: nhìn một lần thấy màu nào, size nào còn thiếu. */
function ColorSizeMatrix({ blocks, tickets, shots }: { blocks: { name: string; cells: SizeCell[] }[]; tickets: PrepRequest[]; shots: ScreenShotsBySize }) {
  const sizes = sortSizesNaturally([...new Set(blocks.flatMap((b) => b.cells.map((c) => c.size)))]);
  return (
    <div tabIndex={0} role="region" aria-label="Khung đã chụp theo màu và size" className="overflow-x-auto rounded-lg border border-ink-border">
      <table className="w-full text-sm tabular-nums text-ink-charcoal">
        <caption className="px-3.5 py-2 text-left text-xs text-ink-muted">Khung đã tích trong app / khung cần chụp</caption>
        <thead className="border-y border-ink-border bg-ink-paper text-xs text-ink-muted">
          <tr>
            <th scope="col" className="px-3.5 py-2 text-left font-medium">Màu</th>
            {sizes.map((size) => <th key={size} scope="col" className="whitespace-nowrap px-3.5 py-2 text-right font-medium">{size}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-border">
          {blocks.map((b) => (
            <tr key={b.name}>
              <th scope="row" className="whitespace-nowrap px-3.5 py-2.5 text-left font-semibold">{b.name}</th>
              {sizes.map((size) => {
                const list = b.cells.filter((c) => c.size === size);
                const known = list.filter((c) => c.source !== 'none');
                const sum = { done: known.reduce((n, c) => n + c.done, 0), total: known.reduce((n, c) => n + c.total, 0), source: known[0]?.source ?? 'none' as const };
                return <td key={size} className={`whitespace-nowrap px-3.5 py-2.5 text-right font-medium ${cellTone(sum)}`}>{known.length ? `${sum.done}/${sum.total}` : list.length ? 'chưa có phiếu' : '–'}</td>;
              })}
            </tr>
          ))}
          {shots.sizes.size > 0 && (
            <tr className="bg-emerald-50">
              <th scope="row" className="px-3.5 py-2.5 text-left font-semibold">Phòng Bảng đã chụp <span className="block text-xs font-normal text-ink-muted">Theo ô tô xanh trong file</span></th>
              {sizes.map((size) => {
                const shot = shots.sizes.get(size);
                return (
                  <td key={size} className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold text-emerald-900">
                    {shot ? shot.frames : '–'}{shot && <span className="block text-xs font-normal">{shot.days.map((day) => (day > TODAY ? `lịch ${formatVnDateShort(day)}` : formatVnDateShort(day))).join(', ')}</span>}
                    {shot && (isNextWeek(shot.days) || isNextWeek(tickets.filter((r) => requestSizeTag(r) === size).map((r) => r.neededDate))) && <NextWeekTag />}
                  </td>
                );
              })}
            </tr>
          )}
          {blocks.some((b) => b.cells.some((c) => c.frames.some((f) => f.twins.length))) && (
            <tr className="bg-ink-paper">
              <th scope="row" className="px-3.5 py-2.5 text-left font-semibold">Nếu dùng chung khung <span className="block text-xs font-normal text-ink-muted">Đề xuất theo film trùng, chọn khi xác nhận</span></th>
              {sizes.map((size) => {
                const codes = new Set(blocks.flatMap((b) => b.cells.filter((c) => c.size === size).map((c) => refKey(c.code))));
                const list = tickets.filter((r) => codes.has(refKey(r.groupSize)));
                const need = list.reduce((n, r) => n + r.framesCount - twinSavings(colorTwins(r)), 0);
                return <td key={size} className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold text-ink-charcoal">{list.length ? need : '–'}{list.length > 0 && list.every((r) => r.sharedColors) && <span className="block text-xs font-normal text-emerald-800">Đã chọn</span>}</td>;
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Một size của một màu; mở ra xem từng khung. */
function SizeRow({ cell }: { cell: SizeCell }) {
  const shared = cell.frames.filter((f) => f.twins.length).length;
  const head = (
    <>
      <span className="min-w-14 text-sm font-semibold tabular-nums text-ink-charcoal">{cell.size}</span>
      <span className="min-w-0 break-words text-xs text-ink-muted max-sm:order-last max-sm:basis-full sm:flex-1">{cell.code}{cell.source === 'whole' ? ', phiếu không chia màu' : ''}{shared ? `. ${shared} khung trùng film với màu khác` : ''}</span>
      <span className={`text-sm font-medium tabular-nums max-sm:flex-1 ${cellTone(cell)}`}>
        {cell.source === 'none' ? (cell.total ? `${cell.total} khung. ` : '') : `${cell.done}/${cell.total} khung. `}{cellStatus(cell)}
      </span>
    </>
  );
  const rowClass = 'flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 px-3.5 py-2';
  if (!cell.frames.length) return <li className={rowClass}>{head}</li>;
  return (
    <li>
      <details>
        <summary className={`${rowClass} cursor-pointer list-none hover:bg-ink-paper [&::-webkit-details-marker]:hidden`}>
          {head}
          <span className="text-xs text-ink-muted underline underline-offset-2">Từng khung</span>
        </summary>
        <ol className="divide-y divide-ink-border border-t border-ink-border bg-ink-paper/60 text-xs">
          {cell.frames.map((f, i) => (
            <li key={i} className="flex items-start justify-between gap-3 px-3.5 py-2">
              <span className="flex min-w-0 gap-2"><span className="w-5 shrink-0 text-right tabular-nums text-ink-muted">{i + 1}</span><span className="min-w-0"><FrameLabel label={f.label} />{f.twins.length > 0 && <span className="block text-xs text-ink-muted">{f.shared ? 'Dùng chung khung với' : 'Trùng film, có thể dùng chung với'} màu {f.twins.join(', ')}</span>}</span></span>
              <span className={`shrink-0 font-semibold ${f.done ? 'text-emerald-800' : 'text-amber-900'}`}>{f.done ? 'Đã chụp' : 'Chưa chụp'}</span>
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}

export function KehoachFrameListDialog({ styleCode, samples = [], onClose }: {
  styleCode: string;
  samples?: ScreenRoomSampleContext[];
  onClose: () => void;
}) {
  const titleId = useId();
  const [result, setResult] = useState<KehoachKhungResponse | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [plan, setPlan] = useState<ScreenRoomPlanLookup | null>(null);
  const [planError, setPlanError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const { kehoachAssignments, realtimeSync, requests } = useKhungBan();
  const customerRef = useRef('');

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
    <div tabIndex={0} role="region" aria-label={`Bảng khung ${aria}`} className="overflow-x-auto rounded-lg border border-ink-border">
      <table className="w-full min-w-max border-collapse text-left text-sm text-ink-charcoal">
        <thead className="border-b border-ink-border bg-ink-paper text-xs text-ink-muted">
          <tr>
            {COLUMNS.map(([heading]) => <th key={heading} scope="col" className="whitespace-nowrap px-3.5 py-2.5 font-medium">{heading}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-border">
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="align-top">
              {COLUMNS.map(([heading, getValue]) => {
                const value = getValue(row);
                return <td key={heading} className="max-w-52 break-words px-3.5 py-3 tabular-nums">{value === '' || value == null ? '-' : value}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="text-sm text-ink-muted">API chưa có chi tiết khung theo mã hàng và công nghệ này.</p>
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
            {done.size}/{r.framesCount} khung đã xong{frameSplitText(r.selectedLayers) && ` (${frameSplitText(r.selectedLayers)})`}{r.status === 'DA_XONG' ? ' · Đã xong' : ''}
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
              <FrameLabel label={label} />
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

  // Tiến độ lấy từ phiếu chụp trong app; API chỉ có danh sách khung.
  const planned = requests.filter((r) => !r.orderCancelled && currentAssignments.some((a) => a.requestId === r.id));
  const plannedFrames = planned.reduce((s, r) => s + r.framesCount, 0);
  const shotFrames = planned.reduce((s, r) => s + (r.status === 'DA_XONG' ? r.framesCount : r.completedFrameIndices?.length ?? 0), 0);
  // Đợt chụp này: lùi 30 ngày trước ngày cần sớm nhất, như khi tự tích theo màu.
  const since = planned.length ? addIsoDays(planned.map((r) => r.neededDate).sort()[0], -30) : '9999';
  const shotsOf = (technology: string) => {
    const tickets = planned.filter((r) => getKehoachTechnology(r.machine) === technology);
    return tickets.length ? screenShotsBySize(plan?.rows ?? [], tickets[0].machine, [...new Set(tickets.map(requestSizeTag))], since) : { total: 0, sizes: new Map() } as ScreenShotsBySize;
  };
  const screenFrames = [...new Set(plannedTechnologies.map((t) => t.technology))].reduce((s, technology) => s + shotsOf(technology).total, 0);
  const canExport = planConfirmed && lists.length > 0;

  return (
    <Dialog
      width="xl"
      title={`Danh sách khung ${styleCode}`}
      subtitle={[currentAssignments[0]?.customer, [...new Set(currentAssignments.map((a) => a.season).filter(Boolean))].join(', ')].filter(Boolean).join(', ') || undefined}
      onClose={onClose}
    >
      {((!sampleMode && plannedFrames > 0) || canExport) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-border px-4 pb-4 sm:px-5">
          <p className="flex flex-wrap gap-x-7 gap-y-1 text-sm tabular-nums">
            {!sampleMode && plannedFrames > 0 && (
              <>
                <span><strong className="text-xl font-semibold">{plannedFrames}</strong> khung kế hoạch</span>
                {screenFrames > shotFrames && <span><strong className="text-xl font-semibold text-emerald-800">{screenFrames}</strong> Phòng Bảng đã chụp</span>}
                <span><strong className={`text-xl font-semibold ${screenFrames > shotFrames ? 'text-amber-800' : 'text-emerald-800'}`}>{shotFrames}</strong> {screenFrames > shotFrames ? 'đã tích trong app' : 'đã chụp'}</span>
                {screenFrames <= shotFrames && <span><strong className={`text-xl font-semibold ${plannedFrames > shotFrames ? 'text-amber-800' : 'text-ink-muted'}`}>{plannedFrames - shotFrames}</strong> chưa chụp</span>}
              </>
            )}
          </p>
          {canExport && (
            <button type="button" disabled={exporting} onClick={() => void exportForApproval()} className={dialogBtn.secondary}>
              <FileXls size={18} aria-hidden="true" /> {exporting ? 'Đang xuất…' : 'Xuất Excel để duyệt'}
            </button>
          )}
        </div>
      )}
      <div className="min-h-24 space-y-6 px-4 py-5 sm:px-5">
          {currentAssignments.length > 0 && (!planConfirmed || sampleMode || lists.length === 0) && (
            <div className="text-sm text-ink-charcoal">
              <p className="font-semibold">{planConfirmed ? 'Máy đã xếp theo API Kế hoạch' : 'Máy ở lần đồng bộ API gần nhất'}</p>
              <p>{[...new Set(currentAssignments.map((assignment) => [assignment.ref, assignment.technologyLabel, assignment.machine, formatVnDateFull(assignment.day)].filter(Boolean).join(', ')))].join('; ')}</p>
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
          {realtimeSync.error && <p role="status" className="text-xs text-amber-950">Chưa xác minh lại được lịch máy từ API Kế hoạch.</p>}
          {exportError && <p role="alert" className="text-sm text-red-800">{exportError}</p>}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-800">Tra cứu bổ sung danh sách khung. {error}</p>
              <button type="button" onClick={() => { setError(''); setAttempt(attempt + 1); }} className={dialogBtn.secondary}>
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
            const tickets = planned.filter((r) => getKehoachTechnology(r.machine) === technology);
            const blocks = colorBlocksFor(currentAssignments, technology).map((b) => ({ ...b, name: b.colors.join(', ') || 'Chưa rõ màu', cells: sizeCellsFor(b, tickets) }));
            const shots = shotsOf(technology);
            const unassigned: string[] = [];
            for (const [size, shot] of shots.sizes) {
              const cells = blocks.flatMap((b) => b.cells.filter((c) => c.size === size));
              if (!shot.noColor || cells.reduce((n, c) => n + c.done, 0) >= shot.frames) continue;
              cells.forEach((c) => { c.unassigned = shot.frames; });
              if (cells.length) unassigned.push(`${size} (${shot.frames} khung)`);
            }
            return (
            <section key={`${ref}:${technology}`} className="space-y-3">
              <div>
                <h3 className="break-words text-lg font-semibold text-ink-charcoal">{ref}, {label}</h3>
                <p className="text-sm text-ink-muted">
                  {[
                    machines.join(', ') || 'Kế hoạch chưa ghi máy',
                    // Đã có bảng màu × size bên dưới thì không lặp số chung, dễ hiểu nhầm là số của cả mã.
                    ...(blocks.length > 0 ? [] : [framesToShoot !== null ? `API báo ${framesToShoot} khung cần chụp` : total > 0 ? `${total} khung, API chưa rõ đã chụp hay chưa` : 'Chưa xác định được số khung cần chụp',
                    sizeSummary ? `size ${sizeSummary}${theoNhomSize ? ' (theo nhóm size)' : ''}` : '',
                    angledFrames > 0 ? `${angledFrames} khung xéo` : '']),
                  ].filter(Boolean).join('. ')}
                </p>
              </div>
              {seasons.length > 0 && <p className="text-sm text-ink-muted">Mùa {seasons.join(', ')}</p>}
              {/* Nhiều màu thì số khung khác nhau là bình thường, đã ghi riêng từng màu. */}
              {conflictingTotals.length > 0 && blocks.length < 2 && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  Kế hoạch có các số khung khác nhau cho công nghệ này ({conflictingTotals.join(', ')}). Cần đối chiếu trước khi duyệt.
                </p>
              )}
                {unassigned.length > 0 && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    Phòng Bảng đã chụp size {unassigned.join(', ')} nhưng file không ghi màu, nên app chưa biết là khung nào. Vào Kế hoạch chụp, bấm Kiểm &amp; duyệt ở mã này để tích đúng khung.
                  </p>
                )}
                {blocks.reduce((n, b) => n + b.cells.length, 0) > 1 && <ColorSizeMatrix blocks={blocks} tickets={tickets} shots={shots} />}
                {blocks.length > 0 ? blocks.map((b) => {
                  const detailTotal = b.rows.reduce((sum, row) => sum + (row.soKhung ?? 0), 0);
                  return (
                    <section key={b.printId} aria-label={`Màu ${b.name}`} className="overflow-hidden rounded-lg border border-ink-border">
                      <div className="border-b border-ink-border bg-ink-well px-3.5 py-2.5">
                        <h4 className="text-base font-semibold text-ink-charcoal">Màu {b.name}</h4>
                        <p className="text-xs text-ink-muted">Hình in {b.print} #{b.printId}. Lên máy {b.runs.join(', ')}</p>
                      </div>
                      {b.cells.length > 0 && <ul className="divide-y divide-ink-border">{b.cells.map((c) => <SizeRow key={c.code} cell={c} />)}</ul>}
                      <details open className="border-t border-ink-border">
                        <summary className="min-h-11 cursor-pointer px-3.5 py-3 text-sm font-medium text-ink-charcoal">
                          Thông số khung theo TLKT{detailTotal ? `, ${detailTotal} khung` : ''}{b.soKhungXeo ? `, ${b.soKhungXeo} khung xéo` : ''}
                        </summary>
                        <div className="px-3.5 pb-3.5">{renderRows(b.rows, `${ref} ${label} màu ${b.name}`)}</div>
                      </details>
                    </section>
                  );
                }) : (
                <div className="space-y-2">
                  {print && <p className="break-words text-sm text-ink-muted">Hình in tham chiếu {print}</p>}
                  {!conflictingTotals.length && total > 0 && detailCount > 0 && detailCount !== total && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                      Chi tiết hiện có {detailCount} khung. Phòng Bảng cần đối chiếu với tổng {total} khung của công nghệ.
                    </p>
                  )}
                  {renderRows(rows, `${ref} ${label}`)}
                </div>
                )}
            </section>
            );
          })}
          <ScreenRoomPlanByRef plan={plan} error={planError} samples={samples} historical />
          </>
          )}
      </div>
    </Dialog>
  );
}
