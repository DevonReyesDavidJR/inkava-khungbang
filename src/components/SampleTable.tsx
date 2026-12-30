import { useState, type ReactNode } from 'react';
import { Lightning } from '@phosphor-icons/react';
import { formatVnDateFull } from '../data/seedData';
import type { PrepRequest } from '../types/khungban';
import { sampleRows } from '../utils/sampleRequests';
import { dialogBtn } from './Dialog';

const SHOWN = 50;
const hour = (t?: string) => (t ?? '').replace(/^0?(\d{1,2}):00$/, '$1H').replace(/^0?(\d{1,2}):(\d{2})$/, '$1H$2');

const HEADS = ['Ref', 'Ngày ĐN', 'Giờ ĐN', 'Ngày cần khung', 'Khung giờ', 'Người đề nghị', 'Khách hàng', 'Mùa', 'Chi tiết, kích thước hình in', 'Số khung', 'Công nghệ', 'Kích thước khung', 'Film', 'Lụa', 'Tiêu chuẩn chụp', 'Độ dày (µm)', 'Note', 'Chụp lại', 'Đã xếp KH chụp'];

// Ô bảng bỏ qua max-width, nên giới hạn bề rộng ở lớp trong.
const Text = ({ className = 'max-w-40', children }: { className?: string; children: ReactNode }) => <div className={`${className} [overflow-wrap:anywhere]`}>{children}</div>;

/** Bảng mẫu theo các cột của sheet Mẫu: mỗi dòng film một hàng. Ref đưa lên đầu; Ref và cột cuối luôn thấy khi kéo ngang. */
export function SampleTable({ label, requests, lastHead, last }: {
  label: string;
  requests: PrepRequest[];
  lastHead: string;
  /** Ô cuối: theo từng dòng, hoặc một ô cho cả phiếu khi `perRequest`. */
  last: { perRequest?: boolean; cell: (r: PrepRequest, line?: { done: number; frames: number }) => ReactNode };
}) {
  const [limit, setLimit] = useState(SHOWN);
  const cell = 'border-b border-ink-border px-2.5 py-2 align-top';
  const pin = 'sticky z-10 bg-inherit';
  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
        <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm text-ink-charcoal">
          <thead>
            <tr className="bg-ink-paper">
              {HEADS.map((h, i) => (
                <th key={h} scope="col" className={`whitespace-nowrap border-b border-ink-border px-2.5 py-2.5 text-xs font-medium text-ink-muted ${i === 0 ? `${pin} left-0` : ''} ${h === 'Số khung' ? 'text-right' : ''}`}>{h}</th>
              ))}
              <th scope="col" className={`whitespace-nowrap border-b border-l border-ink-border px-2.5 py-2.5 text-xs font-medium text-ink-muted ${pin} right-0`}>{lastHead}</th>
            </tr>
          </thead>
          {requests.slice(0, limit).map((r) => {
            const lines = sampleRows(r);
            const [askedDay, ...askedHour] = (r.sampleSheet?.requestedAt || r.createdAt || '').split(' ');
            const span = { rowSpan: lines.length };
            return (
              <tbody key={r.id}>
                {lines.map((l, i) => {
                  const done = l.done === l.frames;
                  return (
                    <tr key={i} className={done ? 'bg-emerald-50' : l.done ? 'bg-amber-50' : 'bg-white'}>
                      {i === 0 && (
                        <>
                          <th {...span} scope="rowgroup" className={`${cell} sticky left-0 z-10 bg-white font-semibold`}>
                            <Text className="w-24 sm:w-32">{r.styleCode}</Text>
                            {r.urgent && r.status !== 'DA_XONG' && (
                              <span className="mt-1 flex w-fit items-center gap-1 rounded-md bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white"><Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn</span>
                            )}
                          </th>
                          <td {...span} className={`${cell} whitespace-nowrap bg-white tabular-nums`}>{askedDay}</td>
                          <td {...span} className={`${cell} whitespace-nowrap bg-white tabular-nums`}>{hour(askedHour.join(' '))}</td>
                          <td {...span} className={`${cell} whitespace-nowrap bg-white font-medium tabular-nums`}>{formatVnDateFull(r.neededDate)}</td>
                          <td {...span} className={`${cell} whitespace-nowrap bg-white tabular-nums`}>{hour(r.neededTime)}</td>
                          <td {...span} className={`${cell} bg-white`}>{r.sampleSheet?.requester}</td>
                          <td {...span} className={`${cell} bg-white`}><Text className="max-w-32">{r.customer}</Text></td>
                          <td {...span} className={`${cell} bg-white`}>{r.sampleSheet?.season}</td>
                        </>
                      )}
                      <td className={`${cell}`}><Text>{l.detail}</Text></td>
                      <td className={`${cell} text-right tabular-nums`}>{l.frames}</td>
                      {i === 0 && <td {...span} className={`${cell} whitespace-nowrap bg-white`}>{r.machine}</td>}
                      <td className={`${cell} whitespace-nowrap tabular-nums`}>{l.frameSize}</td>
                      <td className={`${cell}`}><Text>{l.film}</Text></td>
                      <td className={cell}><Text>{l.mesh}</Text></td>
                      <td className={cell}>{l.standard}</td>
                      <td className={`${cell} tabular-nums`}>{l.thickness}</td>
                      <td className={`${cell}`}><Text>{l.note}</Text></td>
                      {i === 0 && <td {...span} className={`${cell} bg-white`}><Text>{r.sampleSheet?.reshoot}</Text></td>}
                      {i === 0 && <td {...span} className={`${cell} whitespace-nowrap bg-white tabular-nums`}>{r.status !== 'CHO_XEP' && formatVnDateFull(r.plannedDate)}</td>}
                      {(!last.perRequest || i === 0) && (
                        <td {...(last.perRequest ? span : {})} className={`${cell} ${pin} right-0 whitespace-nowrap border-l`}>{last.cell(r, l)}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      {requests.length > limit && (
        <div className="px-4 py-1 sm:px-5">
          <button type="button" onClick={() => setLimit(limit + SHOWN)} className={dialogBtn.link}>Xem thêm {Math.min(SHOWN, requests.length - limit)} mẫu, còn {requests.length - limit}</button>
        </div>
      )}
    </>
  );
}
