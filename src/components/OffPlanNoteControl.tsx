import { useState } from 'react';
import { NotePencil } from '@phosphor-icons/react';
import { getPermissions } from '../auth/permissions';
import { useKhungBan } from '../store/useKhungBanStore';
import { OFF_PLAN_REASONS, offPlanNoteProblem } from '../utils/offPlanNotes';
import { Dialog, DialogChoices, dialogBtn, dialogInput } from './Dialog';

/** Ghi chú của một mã đã chụp ngoài kế hoạch: hiện lý do, nút mở hộp thoại để ghi hoặc sửa. */
export function OffPlanNoteControl({ ids, code, summary, why, showWhy = false, presetNote = '' }: {
  /** Khóa các phiếu hoặc dòng đã chụp dùng chung ghi chú này. */
  ids: string[];
  code: string;
  summary: string;
  why: string;
  /** Hiện luôn lý do ngoài kế hoạch cạnh ghi chú, khi danh sách chưa nói phần nào. */
  showWhy?: boolean;
  /** Ghi chú đã có trên phiếu (báo khẩn, khung thêm tay). */
  presetNote?: string;
}) {
  const { currentRole, offPlanNotes, saveOffPlanNote } = useKhungBan();
  const canEdit = getPermissions(currentRole).canConfirmPrep;
  const saved = offPlanNotes?.find((n) => ids.includes(n.id));
  const hasNote = Boolean(saved || presetNote);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const problem = offPlanNoteProblem(reason, note);

  const openDialog = () => {
    setReason(saved?.reason ?? '');
    setNote(saved ? saved.note ?? '' : presetNote);
    setTried(false);
    setOpen(true);
  };
  const submit = () => {
    setTried(true);
    if (problem) return;
    saveOffPlanNote(ids, code, reason, note);
    setOpen(false);
  };

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
      <p className="min-w-0 flex-1 basis-48 break-words">
        {showWhy && <span className="block">{why}</span>}
        {saved ? (
          <>
            <strong className="font-semibold">{saved.reason}</strong>{saved.note && `: ${saved.note}`}
            <span className="block text-ink-muted">{saved.by} ghi lúc {saved.at}</span>
          </>
        ) : presetNote || <strong className="font-semibold">Chưa ghi chú lý do chụp</strong>}
      </p>
      {canEdit && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`${hasNote ? 'Sửa ghi chú' : 'Ghi chú'} mã ${code}`}
          onClick={openDialog}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-3 font-medium text-ink-charcoal transition-colors hover:bg-ink-well md:min-h-9"
        >
          <NotePencil size={15} aria-hidden="true" /> {hasNote ? 'Sửa ghi chú' : 'Ghi chú'}
        </button>
      )}
      {open && (
        <Dialog
          title="Ghi chú mã ngoài kế hoạch"
          subtitle={<><strong className="font-semibold text-ink-charcoal">{code}</strong>, {summary}</>}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button type="button" onClick={() => setOpen(false)} className={dialogBtn.secondary}>Hủy</button>
              <button type="submit" form="off-plan-note-form" className={`${dialogBtn.primary} flex-1 sm:flex-none`}>Lưu ghi chú</button>
            </>
          }
        >
          <form id="off-plan-note-form" noValidate className="space-y-5 px-4 pb-5 sm:px-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">{why}.</p>
            <DialogChoices legend="Vì sao chụp" options={OFF_PLAN_REASONS} value={reason} onChange={setReason} />
            <label className="block text-sm font-medium text-ink-charcoal">Ghi chú{reason !== 'Khác' && ' (không bắt buộc)'}
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vd: khung cũ bị rách lưới" className={`${dialogInput} mt-1.5`} />
            </label>
            {tried && problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm font-medium text-red-900">{problem}</p>}
          </form>
        </Dialog>
      )}
    </div>
  );
}
