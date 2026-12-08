import { extractMachineFrameEntries, type KehoachKhungItem, type KehoachKhungResponse, type KehoachKhungRow } from '../services/kehoachApi';

const KHSX_COLUMNS = [
  'NGÀY', 'TỔ SX', 'CA SX', 'MÁY SX', 'KHÁCH HÀNG', 'BRAND', 'HÌNH IN', 'MÃ HÀNG', 'MÀU', 'PO', 'MÙA',
  'SLHĐ', 'SLHĐ TỔNG', 'GROUP SIZE', 'SỐ PHÚT', 'Note', 'Ngày giao PXC', 'KH PXI', 'SL THỰC HIỆN',
  'SL CHÊNH LỆCH', 'HIỆU NĂNG (120%)', 'LỘ TRÌNH',
] as const;

interface FramePreviewRow {
  groupSize?: string;
  frame?: KehoachKhungRow;
}

function getFrameRows(item: KehoachKhungItem): FramePreviewRow[] {
  const rows: FramePreviewRow[] = item.sizeGroups.flatMap(({ groupSize, khung }) => {
    return khung.length ? khung.map((frame) => ({ groupSize, frame })) : [{ groupSize }];
  });
  for (const frame of [...item.khungChung, ...item.khungNhomKhac]) {
    const groupSize = item.sizeGroups.find((group) => group.groupSizeId === frame.groupSizeId)?.groupSize;
    rows.push({ groupSize, frame });
  }
  return rows.length ? rows : [{}];
}

const cellClass = 'border-b border-r border-ink-border px-2.5 py-2 align-top';

export function KehoachPreviewTable({ data }: { data: KehoachKhungResponse }) {
  const rows = data.items.flatMap((item, itemIndex) => getFrameRows(item).map((row, rowIndex) => ({
    ...row, item, key: `${itemIndex}-${rowIndex}`,
  })));
  return (
    <div role="region" aria-label="Xem trước dạng bảng" tabIndex={0} className="max-h-[28rem] overflow-auto rounded-[2px] border border-ink-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-cobalt">
      <table className="min-w-full border-separate border-spacing-0 whitespace-nowrap text-left text-xs">
        <caption className="sr-only">Bảng xem trước mã khung REF {data.ref} mùa {data.season}</caption>
        <thead className="sticky top-0 z-20 bg-ink-cobalt-soft text-ink-charcoal">
          <tr>
            {KHSX_COLUMNS.map((heading) => (
              <th key={heading} scope="col" className={`${cellClass} font-semibold ${heading === 'MÃ HÀNG' ? 'sticky left-0 z-10 bg-ink-cobalt-soft' : ''}`}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, key, groupSize, frame }) => {
            const frameCodes = frame ? extractMachineFrameEntries(frame, data.machines).join(' · ') : '';
            const cells: Partial<Record<(typeof KHSX_COLUMNS)[number], string>> = {
              'KHÁCH HÀNG': item.customer,
              'HÌNH IN': item.print,
              'MÃ HÀNG': item.ref,
              'MÀU': item.color,
              'MÙA': item.season,
              'GROUP SIZE': groupSize,
              Note: [frame?.note, frameCodes].filter(Boolean).join('\n'),
            };
            return (
              <tr key={key} className="odd:bg-white even:bg-ink-paper hover:bg-ink-well">
                {KHSX_COLUMNS.map((column) => column === 'MÃ HÀNG' ? (
                  <th key={column} scope="row" className={`${cellClass} sticky left-0 z-10 bg-inherit font-mono font-bold text-ink-cobalt`}>{cells[column]}</th>
                ) : (
                  <td key={column} className={`${cellClass} ${column === 'Note' ? 'min-w-36 max-w-64 whitespace-pre-wrap break-words' : ''}`}>{cells[column]}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
