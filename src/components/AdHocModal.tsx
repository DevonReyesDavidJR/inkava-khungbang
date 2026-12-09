import React, { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Siren, X, CheckCircle, Warning } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { TODAY } from '../data/seedData';
import { MOTION, useFocusTrap, useReducedMotion } from '../motion/motionTokens';

gsap.registerPlugin(useGSAP);

interface AdHocModalProps {
  open: boolean;
  onClose: () => void;
}

const AD_HOC_REASONS = [
  'Khung rách giữa ca',
  'Khung hỏng / Tụt độ căng',
  'Kiểm phát hiện thiếu',
  'Đổi rập phút chót',
  'Mẫu gấp',
  'Đổi kế hoạch máy',
];

const QUICK_LAYERS = [
  'Trắng lót',
  'Màu 1',
  'Màu 2',
  'Màu 3',
  'Màu 4',
  'Khung phủ / Silicone',
];

export const AdHocModal: React.FC<AdHocModalProps> = ({ open, onClose }) => {
  const { createAdHocRequest, demands } = useKhungBan();
  const [styleCode, setStyleCode] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [customer, setCustomer] = useState('');
  const [artworkCode, setArtworkCode] = useState('');
  const [machine, setMachine] = useState('');
  const [groupSize, setGroupSize] = useState('');
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);
  const [framesCount, setFramesCount] = useState(1);
  const [neededDate, setNeededDate] = useState(TODAY);
  const [neededTime, setNeededTime] = useState('15:00');
  const [urgent, setUrgent] = useState(true);
  const [adHocReason, setAdHocReason] = useState(AD_HOC_REASONS[0]);
  const [note, setNote] = useState('');

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useFocusTrap(open, dialogRef, onClose);

  useGSAP(
    () => {
      if (!open || !dialogRef.current) return;
      if (reducedMotion) {
        gsap.set(dialogRef.current, { opacity: 1, scale: 1, y: 0, clearProps: 'transform,opacity' });
        return;
      }
      gsap.fromTo(
        dialogRef.current,
        { opacity: 0, scale: 0.97, y: 8 },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: MOTION.DURATION_MODAL,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform',
        }
      );
    },
    { scope: dialogRef, dependencies: [open, reducedMotion], revertOnUpdate: true }
  );

  if (!open) return null;

  const handleSelectExistingDemand = (demandId: string) => {
    const found = demands.find((d) => d.id === demandId);
    if (!found) return;
    setStyleCode(found.styleCode);
    setPoNumber(found.poNumber);
    setCustomer(found.customer);
    setArtworkCode(found.artworkCode);
    setMachine(found.machine);
    if (found.groupSizes[0]) setGroupSize(found.groupSizes[0].groupSize);
  };

  const toggleLayer = (layer: string) => {
    setSelectedLayers((prev) =>
      prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!styleCode.trim() || framesCount <= 0) return;
    createAdHocRequest({
      styleCode: styleCode.trim(),
      poNumber: poNumber.trim(),
      customer: customer.trim(),
      artworkCode: artworkCode.trim(),
      machine: machine.trim(),
      groupSize: groupSize.trim(),
      selectedLayers,
      framesCount,
      neededDate,
      neededTime,
      urgent,
      adHocReason,
      note: note.trim() || undefined,
    });
    setNote('');
    onClose();
  };

  return (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adhoc-modal-title"
    >
      <div
        ref={dialogRef}
        className="ink-modal-in w-full max-w-2xl overflow-hidden rounded-[2px] border border-ink-border bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-ink-border bg-ink-paper px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Siren size={22} weight="fill" className="shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <h2 id="adhoc-modal-title" className="text-base font-bold text-ink-charcoal">
                Đề nghị căng khung đột xuất
              </h2>
              <p className="text-xs text-ink-muted">
                Ưu tiên cao nhất ngay lập tức (không cần chờ duyệt) - chuyển thẳng tới Tổ trưởng căng khung trực ca
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-[2px] p-2 text-zinc-600 transition-colors hover:bg-ink-well hover:text-ink-charcoal"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-[2px] border border-ink-border bg-ink-paper p-3">
            <div className="mb-1.5 text-xs font-semibold text-ink-charcoal">
              Chọn nhanh mã hàng từ KHSX (không cần gõ lại):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {demands.filter((d) => !d.orderCancelled).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => handleSelectExistingDemand(d.id)}
                  className={`rounded-[2px] border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    styleCode === d.styleCode
                      ? 'border-ink-cobalt bg-ink-cobalt text-white'
                      : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                  }`}
                >
                  <span className="font-mono font-semibold">{d.styleCode}</span> - {d.customer} ({d.machine})
                </button>
              ))}
            </div>
          </div>

          <label
            className={`flex items-center justify-between rounded-[2px] border-2 p-3.5 transition-colors ${
              urgent
                ? 'border-red-600 bg-red-50'
                : 'border-ink-border bg-ink-paper hover:border-zinc-400'
            }`}
          >
            <div className="flex items-center gap-3">
              <Warning
                size={22}
                weight="fill"
                className={urgent ? 'text-red-700' : 'text-zinc-400'}
                aria-hidden="true"
              />
              <div>
                <div className={`text-sm font-bold ${urgent ? 'text-red-900' : 'text-ink-charcoal'}`}>
                  Đánh dấu khẩn - Máy đang dừng chờ khung
                </div>
                <div className="text-xs text-ink-muted">
                  Đưa lên đầu danh sách chờ xếp và gửi thông báo ngay cho tổ trưởng trực ca
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              className="h-5 w-5 accent-red-700"
            />
          </label>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-zinc-700">Lý do phát sinh</span>
            <div className="flex flex-wrap gap-2">
              {AD_HOC_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={adHocReason === r}
                  onClick={() => setAdHocReason(r)}
                  className={`rounded-[2px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                    adHocReason === r
                      ? 'border-amber-700 bg-amber-50 text-amber-950 font-semibold'
                      : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="adhoc-style" className="mb-1 block text-xs font-semibold text-zinc-700">
                Mã hàng *
              </label>
              <input
                id="adhoc-style"
                type="text"
                required
                value={styleCode}
                onChange={(e) => setStyleCode(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 font-mono text-base sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="adhoc-machine" className="mb-1 block text-xs font-semibold text-zinc-700">
                Máy in *
              </label>
              <input
                id="adhoc-machine"
                type="text"
                required
                value={machine}
                onChange={(e) => setMachine(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="adhoc-gs" className="mb-1 block text-xs font-semibold text-zinc-700">
                Group size *
              </label>
              <input
                id="adhoc-gs"
                type="text"
                required
                value={groupSize}
                onChange={(e) => setGroupSize(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="adhoc-count" className="mb-1 block text-xs font-semibold text-zinc-700">
                Số khung cần căng *
              </label>
              <input
                id="adhoc-count"
                type="number"
                min={1}
                max={20}
                required
                value={framesCount}
                onChange={(e) => setFramesCount(Number(e.target.value))}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 font-mono text-base font-bold sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="adhoc-date" className="mb-1 block text-xs font-semibold text-zinc-700">
                Ngày cần *
              </label>
              <input
                id="adhoc-date"
                type="date"
                required
                value={neededDate}
                onChange={(e) => setNeededDate(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="adhoc-time" className="mb-1 block text-xs font-semibold text-zinc-700">
                Giờ cần *
              </label>
              <input
                id="adhoc-time"
                type="time"
                required
                value={neededTime}
                onChange={(e) => setNeededTime(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-zinc-700">
              Chọn nhanh màu / lớp in cần căng
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_LAYERS.map((layer) => {
                const active = selectedLayers.includes(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleLayer(layer)}
                    className={`rounded-[2px] border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-ink-cobalt bg-ink-cobalt-soft text-ink-cobalt font-semibold'
                        : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
                    }`}
                  >
                    {layer}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="adhoc-note" className="mb-1 block text-xs font-semibold text-zinc-700">
              Ghi chú tình trạng (tùy chọn)
            </label>
            <textarea
              id="adhoc-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: Rách mép lụa màu trắng lót khi chạy 400 áo, máy đang dừng chờ..."
              className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-ink-border pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[2px] border border-ink-border bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-ink-well"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`inline-flex items-center gap-2 rounded-[2px] px-5 py-2.5 text-sm font-semibold text-white transition-colors ${
                urgent ? 'bg-red-700 hover:bg-red-800' : 'bg-ink-cobalt hover:bg-ink-cobalt-hover'
              }`}
            >
              <CheckCircle size={18} weight="bold" aria-hidden="true" />
              {urgent ? 'Gửi yêu cầu khẩn ngay' : 'Gửi yêu cầu căng khung'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
