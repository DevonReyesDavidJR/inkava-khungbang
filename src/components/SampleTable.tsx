import { useState, type ReactNode } from 'react';
import { Lightning } from '@phosphor-icons/react';
import { formatVnDateFull, TODAY } from '../data/seedData';
import type { PrepRequest, SampleLine, SampleSheet } from '../types/khungban';
import { sampleRows, sampleSheetOf } from '../utils/sampleRequests';
import { dialogBtn } from './Dialog';

const SHOWN = 50;
const hour = (t?: string) => (t ?? '').replace(/^0?(\d{1,2}):00$/, '$1H').replace(/^0?(\d{1,2}):(\d{2})$/, '$1H$2');
/** Bỏ năm khi là năm nay; năm khác thì ghi đủ. */
const day = (vn: string) => vn.replace(`/${TODAY.slice(0, 4)}`, '');

/** Các cột theo thứ tự của sheet Mẫu. `line`: mỗi dòng film một ô; không có thì một ô cho cả phiếu. */
type Column = { head: string; width?: string; num?: boolean } & (
  | { line: (l: SampleLine) => ReactNode }
  | { request: (r: PrepRequest, s: SampleSheet) => ReactNode }
);
const COLUMNS: Column[] = [
  { head: 'Ngày ĐN', request: (_, s) => day(s.requestedAt.split(' ')[0]) },
  { head: 'Giờ ĐN', request: (_, s) => hour(s.requestedAt.split(' ').slice(1).join(' ')) },
  { head: 'Ngày cần khung', request: (r) => <span className="font-medium">{day(formatVnDateFull(r.neededDate))}</span> },
  { head: 'Khung giờ', request: (r) => hour(r.neededTime) },
  { head: 'Người đề nghị', width: 'max-w-28', request: (_, s) => s.requester },
  { head: 'Khách hàng', width: 'max-w-44', request: (r) => r.customer },
  { head: 'Mùa', request: (_, s) => s.season },
  { head: 'Chi tiết, kích thước hình in', width: 'max-w-36', line: (l) => l.detail },
  { head: 'Số khung', num: true, line: (l) => l.frames },
  { head: 'Công nghệ', request: (r) => r.machine },
  { head: 'Kích thước khung', line: (l) => l.frameSize },
  { head: 'Film', width: 'max-w-40', line: (l) => l.film },
  { head: 'Lụa', width: 'max-w-32', line: (l) => l.mesh },
  { head: 'Tiêu chuẩn chụp', line: (l) => l.standard },
  { head: 'Độ dày (µm)', line: (l) => l.thickness },
  { head: 'Note', width: 'max-w-32', line: (l) => l.note },
  { head: 'Chụp lại', width: 'max-w-32', request: (_, s) => s.reshoot },
  { head: 'Đã xếp KH chụp', request: (r) => r.status !== 'CHO_XEP' && day(formatVnDateFull(r.plannedDate)) },
];

/**
 * Bảng mẫu theo các cột của sheet Mẫu. Tiêu đề, cột Ref và cột cuối luôn thấy; bảng cuộn trong khung nên thanh kéo ngang luôn ở tầm mắt.
 * Cột không phiếu nào có thông tin thì ẩn.
 */
export function SampleTable({ label, requests, lastHead, last }: {
  label: string;
  requests: PrepRequest[];
  lastHead: string;
  /** Ô cuối: theo từng dòng, hoặc một ô cho cả phiếu khi `perRequest`. */
  last: { perRequest?: boolean; cell: (r: PrepRequest, line: { done: number; frames: number }) => ReactNode };
}) {
  const [limit, setLimit] = useState(SHOWN);
  const shown = requests.slice(0, limit).map((r) => ({ r, sheet: sampleSheetOf(r), lines: sampleRows(r) }));
  const columns = COLUMNS.filter((c) => shown.some(({ r, sheet, lines }) => ('line' in c ? lines.some((l) => c.line(l)) : c.request(r, sheet))));
  const cell = 'border-b border-ink-border px-2.5 py-2 align-top tabular-nums';
  const head = 'sticky top-0 border-b border-ink-border bg-ink-paper px-2.5 py-2 align-bottom text-xs font-medium text-ink-muted';
  const edge = 'right-0 border-l shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)]';
  return (
    <>
      <div className="max-h-[70dvh] overflow-auto" tabIndex={0} role="region" aria-label={label}>
        <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm text-ink-charcoal">
          <thead>
            <tr>
              <th scope="col" className={`${head} left-0 z-30`}>Ref</th>
              {columns.map((c) => <th key={c.head} scope="col" className={`${head} z-20 ${c.num ? 'text-right' : ''}`}><div className={c.head.length > 20 ? 'max-w-28' : 'max-w-20'}>{c.head}</div></th>)}
              <th scope="col" className={`${head} z-30 ${edge}`}>{lastHead}</th>
            </tr>
          </thead>
          {shown.map(({ r, sheet, lines }) => (
            <tbody key={r.id}>
              {lines.map((l, i) => (
                <tr key={i} className={l.done === l.frames ? 'bg-emerald-50' : l.done ? 'bg-amber-50' : 'bg-white'}>
                  {i === 0 && (
                    <th rowSpan={lines.length} scope="rowgroup" className={`${cell} sticky left-0 z-10 bg-white font-semibold`}>
                      <div className="w-24 [overflow-wrap:anywhere] sm:w-32">{r.styleCode}</div>
                      {r.urgent && r.status !== 'DA_XONG' && (
                        <span className="mt-1 flex w-fit items-center gap-1 rounded-md bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white"><Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn</span>
                      )}
                    </th>
                  )}
                  {columns.map((c) => {
                    const own = 'line' in c;
                    if (!own && i > 0) return null;
                    return (
                      <td key={c.head} rowSpan={own ? undefined : lines.length} className={`${cell} ${own ? '' : 'bg-white'} ${c.num ? 'text-right' : ''}`}>
                        <div className={c.width ? `${c.width} [overflow-wrap:anywhere]` : 'whitespace-nowrap'}>{own ? c.line(l) : c.request(r, sheet)}</div>
                      </td>
                    );
                  })}
                  {(!last.perRequest || i === 0) && (
                    <td rowSpan={last.perRequest ? lines.length : undefined} className={`${cell} sticky z-10 whitespace-nowrap bg-inherit ${edge}`}>{last.cell(r, l)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          ))}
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
