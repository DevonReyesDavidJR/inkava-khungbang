import { StatusTile } from './StatusTile';
import { formatVnDateFull } from '../data/seedData';
import { sameScreenRoomSample, type ScreenRoomPlanLookup, type ScreenRoomSampleContext } from '../services/screenRoomPlan';

const displayDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatVnDateFull(value) : value;

export function ScreenRoomPlanByRef({ plan, error, samples = [], historical = false }: {
  plan: ScreenRoomPlanLookup | null;
  error: string;
  samples?: ScreenRoomSampleContext[];
  historical?: boolean;
}) {
  const rows = plan?.rows.map((row) => ({ row, matchesSample: samples.some((sample) => sameScreenRoomSample(row, sample)) })) ?? [];
  const matches = rows.filter(({ matchesSample }) => matchesSample).length;

  return (
    <details open={samples.length > 0} className="rounded-lg border border-ink-border bg-white">
      <summary className="cursor-pointer rounded-lg bg-ink-well px-3 py-2 text-sm font-semibold text-ink-charcoal">
        {historical ? 'Đối chiếu workbook Phòng Bảng' : 'Kế hoạch Phòng Bảng'}{plan?.sourceName && ` · ${rows.length} dòng`}
        {matches > 0 && <span className="ml-2 text-xs font-medium text-emerald-800">{matches} dòng trùng thông tin mẫu</span>}
      </summary>
      {error ? (
        <p role="alert" className="px-3 py-2 text-xs text-red-800">{error}</p>
      ) : !plan ? (
        <p role="status" className="px-3 py-2 text-xs text-ink-muted">Đang đọc kế hoạch Phòng Bảng…</p>
      ) : !plan.sourceName ? (
        <p className="px-3 py-2 text-xs text-ink-muted">Chưa có dữ liệu Phòng Bảng được đồng bộ.</p>
      ) : rows.length === 0 ? (
        <p className="px-3 py-2 text-xs text-ink-muted">Chưa tìm thấy mã này trong {plan.sourceName}.</p>
      ) : (
        <div className="space-y-3 p-3">
          <p className="break-words text-xs text-ink-muted">
            {plan.sourceName} · Chỉ lấy dữ liệu khung đã chụp từ <strong>01/04/2026</strong> trở về sau (khung trước T4/2026 đã hủy).
          </p>
          {matches > 0 && <p className="text-xs text-emerald-900">Dòng tô xanh trùng khách hàng, công nghệ và ngày cần mẫu.</p>}
          {(['NANG-LUC-CHUP-BANG', 'CANG_THEO_MA_HANG'] as const).map((sheet) => {
            const isPlan = sheet === 'NANG-LUC-CHUP-BANG';
            const sheetRows = rows.filter(({ row }) => row.sheet === sheet)
              .sort((a, b) => Number(b.matchesSample) - Number(a.matchesSample) || b.row.row - a.row.row);
            if (!sheetRows.length) return null;
            const label = isPlan ? 'Kế hoạch chụp bảng' : 'Căng theo mã hàng';
            const shotGreenCount = isPlan ? sheetRows.filter(({ row }) => Boolean(row.shotCompleted)).length : 0;
            const headings = ['Dòng', 'Khách hàng', 'Công nghệ', 'Mùa / Mã code', 'Màu vải', 'PO', 'Group size', 'Số khung',
              isPlan ? 'Ngày chụp' : 'Ngày', isPlan ? 'Ngày cần' : 'Ngày đã chụp', isPlan ? 'Trạng thái / File mềm' : 'Tình trạng', 'Chi tiết'];
            return (
              <section key={sheet}>
                <h3 className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-ink-charcoal">
                  <span>{label} · {sheetRows.length} dòng</span>
                  {shotGreenCount > 0 && (
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
                      <StatusTile status="done" className="mr-1" />{shotGreenCount} dòng đã chụp (tích xanh)
                    </span>
                  )}
                </h3>
                <div role="region" tabIndex={0} aria-label={label} className="overflow-x-auto rounded-lg border border-ink-border">
                  <table className="w-full min-w-max text-left text-xs text-ink-charcoal">
                    <thead className="border-b border-ink-border bg-ink-paper">
                      <tr>{headings.map((label) => <th key={label} scope="col" className="whitespace-nowrap px-2.5 py-2">{label}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-ink-border">
                      {sheetRows.map(({ row, matchesSample }) => {
                        const statusCell = row.shotCompleted ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-ink-cobalt px-2 py-0.5 text-xs font-medium text-white">
                            <StatusTile status="done" className="mr-1" />Đã chụp{row.status && !row.status.startsWith('Đã chụp') ? ` · ${row.status}` : ''}
                          </span>
                        ) : (
                          row.status || '-'
                        );
                        const cells = [row.row, row.customer, row.technology, row.season, row.color, row.po, row.groupSize, row.frames,
                          displayDate(row.date), displayDate(isPlan ? row.neededDate : row.shotDate), statusCell, row.detail];
                        return <tr key={row.row} className={row.shotCompleted ? 'bg-emerald-50/70' : matchesSample ? 'bg-emerald-50' : 'even:bg-ink-paper/60'}>
                          {cells.map((cell, index) => <td key={headings[index]} className="max-w-56 break-words px-2.5 py-2 align-top">{cell || '-'}</td>)}
                        </tr>;
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </details>
  );
}
