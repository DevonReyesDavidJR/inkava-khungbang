import { useMemo, useState } from 'react';
import { Trash } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull, TODAY } from '../data/seedData';
import { stampIsoDate, styleKey } from '../utils/demandScope';
import { stockFrameRows, type StockFrameRow } from '../utils/stockDisposal';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput } from './Dialog';

const setsText = (rows: StockFrameRow[]) => {
  const frames = rows.reduce((n, r) => n + (r.framesCount ?? 0), 0);
  return `${rows.length} bộ${frames ? `, ${frames} khung` : ''}`;
};

/** Khung còn trong kho, đối chiếu kế hoạch in, để chọn bộ cần hủy. `direct`: Kế hoạch chọn là duyệt luôn. */
export function StockDisposalPanel({ direct, printDayOf }: { direct: boolean; printDayOf: (styleCode: string, frameCode: string) => string }) {
  const { verifiedFrames, disposals, requests, demands, kehoachAssignments, realtimeSync, disposeStockFrames } = useKhungBan();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState('');

  const rows = useMemo(
    () => stockFrameRows({ verifiedFrames, disposals, requests, demands }, printDayOf, TODAY),
    [verifiedFrames, disposals, requests, demands, printDayOf]
  );
  const q = styleKey(search);
  const shown = rows.filter((r) => !q || [r.styleCode, r.groupSize, r.machineTech, r.customer].some((t) => styleKey(t).includes(q)));
  const chosen = rows.filter((r) => picked.includes(r.id));
  const scheduled = chosen.filter((r) => r.printDay);
  const planUnknown = Boolean(realtimeSync.error) || kehoachAssignments.length === 0;
  const needReason = scheduled.length > 0 || planUnknown;

  const group = (title: string, list: StockFrameRow[]) => list.length > 0 && (
    <section key={title}>
      <h3 className="border-b border-ink-border bg-ink-paper px-4 py-2 text-xs font-semibold text-ink-charcoal">{title} ({list.length} bộ)</h3>
      <ul className="divide-y divide-ink-border">
        {list.map((r) => {
          const on = picked.includes(r.id);
          return (
            <li key={r.id}>
              <label className={`flex min-h-13 cursor-pointer items-center gap-3 px-4 py-2 ${on ? 'bg-ink-well' : 'hover:bg-ink-paper'}`}>
                <input type="checkbox" className={dialogCheckbox} checked={on} onChange={() => setPicked(on ? picked.filter((id) => id !== r.id) : [...picked, r.id])} />
                <span className="min-w-0 flex-1 break-words text-sm">
                  <span className="font-semibold text-ink-charcoal">{r.styleCode}</span>
                  <span className="text-ink-charcoal"> · {r.groupSize}</span>
                  <span className="block text-xs text-ink-muted">
                    {[r.customer, r.machineTech, r.framesCount ? `${r.framesCount} khung` : 'chưa rõ số khung', `${r.source === 'SHOT' ? 'chụp' : 'kiểm kho'} ${stampIsoDate(r.verifiedAt) ? formatVnDateFull(stampIsoDate(r.verifiedAt)) : r.verifiedAt}`].filter(Boolean).join(' · ')}
                  </span>
                  {r.sharedWith.length > 0 && <span className="block text-xs text-amber-900">Cùng mã khung với {r.sharedWith.join(', ')}</span>}
                  {r.keptUntil && <span className="block text-xs text-amber-900">Kế hoạch giữ đến {formatVnDateFull(r.keptUntil)}</span>}
                </span>
                {r.printDay && <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium tabular-nums text-amber-950">In {formatVnDateFull(r.printDay)}</span>}
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const close = () => { setAsking(false); setReason(''); setTried(false); };

  return (
    <section aria-labelledby="stock-disposal-title" className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
      <div className="flex flex-col gap-3 border-b border-ink-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="stock-disposal-title" className="text-lg font-semibold text-ink-charcoal">Khung trong kho</h2>
          <p className="mt-0.5 text-xs text-ink-muted">{direct ? 'Chọn bộ khung để duyệt hủy.' : 'Chọn bộ khung để gửi Kế hoạch duyệt hủy.'}</p>
        </div>
        <input type="search" aria-label="Tìm khung trong kho" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm mã hàng, mã khung, công nghệ" className={`${dialogInput} sm:w-80`} />
      </div>
      {planUnknown && <p role="status" className="bg-amber-50 px-4 py-2.5 text-sm text-amber-950">Chưa tải được kế hoạch mới nhất, mã báo hết lịch in có thể chưa đúng. Hủy lúc này phải ghi lý do.</p>}
      {done && <p role="status" className="bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">{done}</p>}
      <div className="max-h-112 overflow-y-auto">
        {group('Không còn lịch in', shown.filter((r) => !r.printDay))}
        {group('Còn lịch in', shown.filter((r) => r.printDay))}
        {shown.length === 0 && <p className="p-6 text-center text-sm text-ink-muted">{q ? 'Không có khung nào khớp.' : 'Kho chưa có bộ khung nào để hủy.'}</p>}
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-border px-4 py-3">
          <button type="button" onClick={() => setPicked([])} className={dialogBtn.secondary}>Bỏ chọn</button>
          <button type="button" onClick={() => { setDone(''); setAsking(true); }} className={dialogBtn.danger}><Trash size={16} weight="bold" aria-hidden="true" />Hủy {setsText(chosen)}</button>
        </div>
      )}

      {asking && chosen.length > 0 && (
        <Dialog
          alert
          title={`Hủy ${setsText(chosen)}?`}
          subtitle={direct ? 'Duyệt xong, khung chờ gỡ bản. Khung rời kho khi có người xác nhận đã gỡ.' : 'Đề nghị được gửi sang Kế hoạch. Khung vẫn ở trong kho cho tới khi gỡ bản.'}
          onClose={close}
          footer={
            <>
              <button type="button" onClick={close} className={dialogBtn.secondary}>Quay lại</button>
              <button
                type="button"
                className={dialogBtn.danger}
                onClick={() => {
                  setTried(true);
                  if (needReason && !reason.trim()) return;
                  disposeStockFrames(chosen, reason.trim());
                  setDone(direct ? `Đã duyệt hủy ${setsText(chosen)}, chờ gỡ bản.` : `Đã gửi Kế hoạch duyệt hủy ${setsText(chosen)}.`);
                  setPicked([]);
                  close();
                }}
              >
                {direct ? 'Duyệt hủy' : 'Gửi Kế hoạch duyệt'}
              </button>
            </>
          }
        >
          <div className="space-y-4 px-4 pb-5 sm:px-5">
            <ul className="max-h-48 divide-y divide-ink-border overflow-y-auto rounded-lg border border-ink-border text-sm">
              {chosen.map((r) => <li key={r.id} className="break-words px-3.5 py-2"><strong className="font-semibold">{r.styleCode}</strong> · {r.groupSize}{r.printDay && <span className="text-amber-900"> · in {formatVnDateFull(r.printDay)}</span>}</li>)}
            </ul>
            {scheduled.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">{scheduled.length} bộ còn lịch in. Gỡ bản rồi thì Phòng Bảng phải chụp lại để in.</p>}
            <label className="block text-sm font-medium text-ink-charcoal">Lý do{needReason ? '' : ' (không bắt buộc)'}
              <input value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={tried && needReason && !reason.trim()} placeholder="Vd: đơn đã đổi sang mã khác" className={`${dialogInput} mt-1.5`} />
            </label>
            {tried && needReason && !reason.trim() && <p role="alert" className="text-sm font-medium text-red-800">Nhập lý do trước khi hủy.</p>}
          </div>
        </Dialog>
      )}
    </section>
  );
}
