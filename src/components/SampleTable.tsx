import { Fragment, useState, type ReactNode } from 'react';
import { Lightning } from '@phosphor-icons/react';
import { formatVnDateFull, isNextWeek, TODAY } from '../data/seedData';
import type { PrepRequest, SampleLine, SampleSheet } from '../types/khungban';
import { sampleRows, sampleSheetOf } from '../utils/sampleRequests';
import { dialogBtn, NextWeekTag } from './Dialog';
import { WORK_TYPE_TONE } from './StatusTile';

const SHOWN = 50;
const hour = (t?: string) => (t ?? '').replace(/^0?(\d{1,2}):00$/, '$1H').replace(/^0?(\d{1,2}):(\d{2})$/, '$1H$2');
/** Bỏ năm khi là năm nay; năm khác thì ghi đủ. */
const day = (vn: string) => vn.replace(`/${TODAY.slice(0, 4)}`, '');

/** Chữ liền quá dài thì cho xuống dòng ở dấu nối, hoặc sau 12 ký tự; số và ngày không bị ngắt giữa chừng. */
const soft = (t: string) => t.replace(/[_+/]/g, '$&\u200b').replace(/[^\s\u200b-]{12}(?=[^\s\u200b-])/g, '$&\u200b');
const solid = (t: string) => <span className="whitespace-nowrap">{t}</span>;
/** Trễ mà chưa xong: ghi đủ năm để thấy ngay ngày nhập sai năm. */
const needed = (r: PrepRequest) => {
  const late = r.neededDate < TODAY && r.status !== 'DA_XONG';
  return <span className={`font-medium whitespace-nowrap ${late ? 'text-red-800' : ''}`}>{late ? formatVnDateFull(r.neededDate) : day(formatVnDateFull(r.neededDate))}</span>;
};
const stack = (a: ReactNode, b: string) => (a || b) && <>{a}{b && <span className="block text-ink-muted">{b}</span>}</>;

/**
 * Các cột theo thứ tự của sheet Mẫu; thông tin cùng nhóm xếp hai dòng trong một ô để vừa màn hình máy tính.
 * `line`: mỗi dòng film một ô; không có thì một ô cho cả phiếu.
 */
type Column = { head: string; num?: boolean } & (
  | { line: (l: SampleLine) => ReactNode }
  | { request: (r: PrepRequest, s: SampleSheet) => ReactNode }
);
const COLUMNS: Column[] = [
  { head: 'Ngày giờ, người đề nghị', request: (_, s) => {
    const [date, ...time] = s.requestedAt.split(' ');
    return stack(day(date), [hour(time.join(' ')), s.requester].filter(Boolean).join(' '));
  } },
  { head: 'Ngày giờ cần khung', request: (r) => stack(needed(r), hour(r.neededTime)) },
  { head: 'Khách hàng, mùa', request: (r, s) => stack(soft(r.customer), s.season) },
  { head: 'Chi tiết, kích thước hình in', line: (l) => soft(l.detail) },
  { head: 'Số khung', num: true, line: (l) => l.frames },
  { head: 'Kích thước khung, lụa', line: (l) => stack(soft(l.frameSize), l.mesh) },
  { head: 'Film', line: (l) => soft(l.film) },
  { head: 'Tiêu chuẩn chụp, độ dày (µm)', line: (l) => stack(soft(l.standard), soft(l.thickness)) },
  { head: 'Note', line: (l) => soft(l.note) },
  { head: 'Chụp lại', request: (_, s) => soft(s.reshoot) },
  { head: 'Đã xếp KH chụp', request: (r) => r.status !== 'CHO_XEP' && solid(day(formatVnDateFull(r.plannedDate))) },
];

/**
 * Bảng mẫu theo các cột của sheet Mẫu. Máy tính (từ 1280px): vừa khung, thấy đủ cột. Màn hình hẹp hơn: kéo ngang, cột Ref luôn thấy.
 * Cột không phiếu nào có thông tin thì ẩn.
 */
export function SampleTable({ label, requests, groupOf, lastHead, last }: {
  label: string;
  /** Đã xếp sẵn theo nhóm nếu có `groupOf`. */
  requests: PrepRequest[];
  groupOf?: (r: PrepRequest) => { label: string; mark: string; count: number };
  lastHead: string;
  /** Ô cuối: theo từng dòng, hoặc một ô cho cả phiếu khi `perRequest`. */
  last: { perRequest?: boolean; cell: (r: PrepRequest, line: { done: number; frames: number }) => ReactNode };
}) {
  const [limit, setLimit] = useState(SHOWN);
  const shown = requests.slice(0, limit).map((r) => ({ r, sheet: sampleSheetOf(r), lines: sampleRows(r) }));
  const columns = COLUMNS.filter((c) => shown.some(({ r, sheet, lines }) => ('line' in c ? lines.some((l) => c.line(l)) : c.request(r, sheet))));
  const cell = 'border-b border-ink-border px-1 py-2 align-top min-[1340px]:px-1.5 tabular-nums';
  const head = 'sticky top-0 border-b border-ink-border bg-ink-paper px-1 py-2 align-bottom min-[1340px]:px-1.5 text-xs font-medium text-ink-muted';
  // Điện thoại: tiến độ đã có ở cột Ref nên chỉ ghim cột cuối khi nó là nút thao tác.
  const edge = `${last.perRequest ? 'right-0' : 'sm:right-0'} border-l shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)]`;
  return (
    <>
      <div className="max-h-[70dvh] overflow-auto" tabIndex={0} role="region" aria-label={label}>
        <table className="w-full border-separate border-spacing-0 text-left text-xs text-ink-charcoal">
          <thead>
            <tr>
              <th scope="col" className={`${head} left-0 z-30 pl-3 min-[1340px]:pl-4`}>Ref, công nghệ</th>
              {columns.map((c) => <th key={c.head} scope="col" className={`${head} z-20 ${c.num ? 'text-right' : ''}`}>{c.head}</th>)}
              <th scope="col" className={`${head} z-30 ${edge}`}>{lastHead}</th>
            </tr>
          </thead>
          {shown.map(({ r, sheet, lines }, k) => {
            const group = groupOf?.(r);
            return (
            <Fragment key={r.id}>
            {group && (k === 0 || groupOf!(shown[k - 1].r).label !== group.label) && (
              <tbody>
                <tr>
                  <th scope="rowgroup" colSpan={columns.length + 2} className="border-b border-ink-border bg-ink-paper py-2 text-sm font-semibold">
                    <span className="sticky left-0 inline-block px-3 sm:px-4">
                      <span className={`mr-2 inline-block size-2.5 rounded-sm align-baseline ${group.mark}`} aria-hidden="true" />
                      {group.label} <span className="font-normal tabular-nums text-ink-muted">{group.count} mẫu</span>
                    </span>
                  </th>
                </tr>
              </tbody>
            )}
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="bg-white">
                  {i === 0 && (
                    <th rowSpan={lines.length} scope="rowgroup" className={`${cell} sticky left-0 z-10 bg-white pl-3 font-normal min-[1340px]:pl-4`}>
                      <div className="min-w-22 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          <span className="text-sm font-semibold leading-snug ">{soft(r.styleCode)}</span>
                          <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${WORK_TYPE_TONE.MAU.tag}`}>Mẫu</span>
                          <span className="text-ink-muted">{r.machine}</span>
                          {r.urgent && r.status !== 'DA_XONG' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white"><Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn</span>
                          )}
                          {r.status !== 'DA_XONG' && isNextWeek([r.neededDate]) && <NextWeekTag />}
                        </div>
                        <SampleProgress done={lines.reduce((s, l) => s + l.done, 0)} total={r.framesCount} />
                      </div>
                    </th>
                  )}
                  {columns.map((c) => {
                    const own = 'line' in c;
                    if (!own && i > 0) return null;
                    return (
                      <td key={c.head} rowSpan={own ? undefined : lines.length} className={`${cell} ${c.num ? 'text-right' : ''}`}>
                        {own ? c.line(l) : c.request(r, sheet)}
                      </td>
                    );
                  })}
                  {(!last.perRequest || i === 0) && (
                    <td rowSpan={last.perRequest ? lines.length : undefined} className={`${cell} z-10 bg-white ${last.perRequest ? 'sticky' : 'sm:sticky'} ${edge}`}>{last.cell(r, l)}</td>
                  )}
                </tr>
              ))}
            </tbody>
            </Fragment>
            );
          })}
        </table>
      </div>
      {requests.length > limit && (
        <div className="border-t border-ink-border px-4 py-1 sm:px-5">
          <button type="button" onClick={() => setLimit(limit + SHOWN)} className={dialogBtn.link}>Xem thêm {Math.min(SHOWN, requests.length - limit)} mẫu, còn {requests.length - limit}</button>
        </div>
      )}
    </>
  );
}

/** Thanh tiến độ khung của một mẫu: xanh khi đủ, vàng khi đang chụp. */
function SampleProgress({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-ink-well" aria-hidden="true">
        <div className={`h-full rounded-full ${done >= total ? 'bg-emerald-600' : 'bg-amber-500'}`} style={{ width: `${total ? Math.min(100, (done / total) * 100) : 0}%` }} />
      </div>
      <span className="shrink-0 text-xs text-ink-muted">{done}/{total}<span className="sr-only"> khung</span></span>
    </div>
  );
}
