import React, { useRef } from 'react';
import { WarningOctagon, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../motion/motionTokens';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, dialogRef, onCancel);

  if (!open) return null;

  return (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div
        ref={dialogRef}
        className="ink-modal-in w-full max-w-md overflow-hidden rounded-[2px] border border-ink-border bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-ink-border bg-ink-paper px-4 py-3.5">
          <div className="flex items-center gap-2">
            <WarningOctagon
              size={18}
              weight="fill"
              className={danger ? 'shrink-0 text-red-700' : 'shrink-0 text-amber-700'}
              aria-hidden="true"
            />
            <h2 id="confirm-dialog-title" className="text-sm font-bold text-ink-charcoal">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng hộp xác nhận"
            className="rounded-[2px] p-1 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 py-4">
          <p id="confirm-dialog-desc" className="text-sm leading-relaxed text-zinc-700">
            {description}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ink-border bg-ink-paper px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] rounded-[2px] border border-ink-border bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[38px] rounded-[2px] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors ${
              danger ? 'bg-red-700 hover:bg-red-800' : 'bg-ink-cobalt hover:bg-ink-cobalt-hover'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
