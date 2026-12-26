import { Dialog, dialogBtn } from './Dialog';

/** Hỏi lại trước khi xóa hoặc bỏ. */
export function ConfirmDialog({ open, title, description, confirmLabel, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <Dialog
      alert
      width="sm"
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onCancel} className={dialogBtn.secondary}>Giữ lại</button>
          <button type="button" onClick={onConfirm} className={dialogBtn.danger}>{confirmLabel}</button>
        </>
      }
    >
      <p className="px-4 pb-5 text-sm text-ink-charcoal sm:px-5">{description}</p>
    </Dialog>
  );
}
