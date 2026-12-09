import React, { useRef, useState } from 'react';
import { X, Siren, CheckCircle, Sparkle } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { FACTORY_MACHINE_GROUPS, TODAY } from '../data/seedData';
import { useFocusTrap } from '../motion/motionTokens';

interface SampleRequestModalProps {
  open: boolean;
  onClose: () => void;
}

export const SampleRequestModal: React.FC<SampleRequestModalProps> = ({ open, onClose }) => {
  const { createSampleRequest } = useKhungBan();
  const [styleCode, setStyleCode] = useState('');
  const [customer, setCustomer] = useState('');
  const [machine, setMachine] = useState('Oval');
  const [framesCount, setFramesCount] = useState(2);
  const [neededDate, setNeededDate] = useState(TODAY);
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState('');
  const modalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, modalRef, onClose);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!styleCode.trim()) return;
    createSampleRequest({
      styleCode: styleCode.trim(),
      customer: customer.trim() || 'Khách mẫu',
      machine,
      framesCount: Math.max(1, Math.round(framesCount) || 1),
      neededDate: neededDate || TODAY,
      urgent,
      note: note.trim() || undefined,
    });
    setStyleCode('');
    setCustomer('');
    setFramesCount(2);
    setNeededDate(TODAY);
    setUrgent(false);
    setNote('');
    onClose();
  };

  return (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sample-req-modal-title"
    >
      <div
        ref={modalRef}
        className="ink-modal-in w-full max-w-lg overflow-hidden rounded-t-2xl sm:rounded-2xl border border-ink-border bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-ink-border bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Sparkle size={19} weight="fill" aria-hidden="true" />
            </div>
            <div>
              <h2 id="sample-req-modal-title" className="text-base font-bold text-ink-charcoal">
                Đề nghị chụp khung mẫu
              </h2>
              <p className="text-xs text-ink-muted">
                Gửi thẳng sang Phòng bản để chụp khung và xác nhận hoàn thành
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-ink-well hover:text-ink-charcoal"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 px-5 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sample-style" className="mb-1 block text-xs font-semibold text-ink-charcoal">
                Mã mẫu (REF) *
              </label>
              <input
                id="sample-style"
                type="text"
                required
                value={styleCode}
                onChange={(e) => setStyleCode(e.target.value)}
                placeholder="Vd: 349874, SS27-M01..."
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-3 font-mono text-sm text-ink-charcoal"
              />
            </div>
            <div>
              <label htmlFor="sample-customer" className="mb-1 block text-xs font-semibold text-ink-charcoal">
                Khách hàng
              </label>
              <input
                id="sample-customer"
                type="text"
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                placeholder="Vd: DECATHLON, ARENA..."
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-3 text-sm text-ink-charcoal"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sample-machine" className="mb-1 block text-xs font-semibold text-ink-charcoal">
                Bộ máy in *
              </label>
              <select
                id="sample-machine"
                value={machine}
                onChange={(e) => setMachine(e.target.value)}
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-2.5 text-xs font-semibold text-ink-charcoal"
              >
                {FACTORY_MACHINE_GROUPS.map((g) => (
                  <option key={g.id} value={g.label}>
                    {g.label} ({g.machines.join(', ')})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sample-qty" className="mb-1 block text-xs font-semibold text-ink-charcoal">
                Số khung mẫu *
              </label>
              <input
                id="sample-qty"
                type="number"
                required
                min={1}
                max={50}
                value={framesCount}
                onChange={(e) => setFramesCount(Math.max(1, Number(e.target.value) || 1))}
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-3 font-mono text-sm font-bold text-ink-charcoal"
              />
            </div>
            <div>
              <label htmlFor="sample-date" className="mb-1 block text-xs font-semibold text-ink-charcoal">
                Ngày cần *
              </label>
              <input
                id="sample-date"
                type="date"
                required
                value={neededDate}
                onChange={(e) => setNeededDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-2.5 font-mono text-xs text-ink-charcoal"
              />
            </div>
          </div>

          <label
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
              urgent
                ? 'border-red-300 bg-red-50/80 text-red-900'
                : 'border-ink-border bg-ink-paper/50 text-ink-charcoal hover:bg-ink-well/50'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Siren
                size={18}
                weight="fill"
                className={urgent ? 'text-red-600' : 'text-slate-400'}
                aria-hidden="true"
              />
              <div>
                <div className="text-xs font-bold">Đề nghị mẫu KHẨN</div>
                <div className="text-[11px] text-ink-muted">
                  Bật khi cần Phòng bản ưu tiên chụp gấp ngay trong hôm nay
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-red-600"
            />
          </label>

          <div>
            <label htmlFor="sample-note" className="mb-1 block text-xs font-semibold text-ink-charcoal">
              Ghi chú / Hình in (tùy chọn)
            </label>
            <input
              id="sample-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Vd: Mặt trước 3 màu, cần in duyệt mẫu chiều nay..."
              className="h-10 w-full rounded-lg border border-ink-border bg-white px-3 text-xs text-ink-charcoal"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-ink-border pt-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-ink-border bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-ink-well"
            >
              Đóng
            </button>
            <button
              type="submit"
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white transition-colors ${
                urgent ? 'bg-red-600 hover:bg-red-700' : 'bg-ink-cobalt hover:bg-ink-cobalt-hover'
              }`}
            >
              <CheckCircle size={16} weight="bold" aria-hidden="true" />
              {urgent ? 'Gửi đề nghị mẫu KHẨN' : 'Gửi đề nghị mẫu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
