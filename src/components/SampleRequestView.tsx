import { useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { CheckCircle, Lightning, Plus } from '@phosphor-icons/react';
import { FACTORY_TECH_LABELS, formatVnDateFull, TODAY } from '../data/seedData';
import { useKhungBan } from '../store/useKhungBanStore';
import type { PrepRequest } from '../types/khungban';
import { getVietnamNow } from '../utils/prepSchedule';
import { canChangeSample, draftFromSample, MAX_SAMPLE_FRAMES, sampleProblems, type SampleDraft, type SampleField } from '../utils/sampleRequests';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput } from './Dialog';
import { PageHeader } from './PageHeader';
import { EmptyFrameIllustration } from './ScreenMotif';

const DONE_SHOWN = 20;
const doneFrames = (r: PrepRequest) => (r.status === 'DA_XONG' ? r.framesCount : r.completedFrameIndices?.length ?? 0);

/** Trang duy nhất của Phòng Mẫu: gửi đề nghị mẫu và xem Phòng Bảng chụp tới đâu. */
export function SampleRequestView() {
  const { requests, saveSampleRequest, withdrawSampleRequest } = useKhungBan();
  const [form, setForm] = useState<{ editingId?: string } | null>(null);
  const [withdrawing, setWithdrawing] = useState<PrepRequest | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);
  const [notice, setNotice] = useState('');

  const samples = requests.filter((r) => r.type === 'MAU' && !r.orderCancelled);
  const open = samples.filter((r) => r.status !== 'DA_XONG').sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));
  const done = samples.filter((r) => r.status === 'DA_XONG').sort((a, b) => b.neededDate.localeCompare(a.neededDate));
  const editing = form?.editingId ? requests.find((r) => r.id === form.editingId) : undefined;

  const row = (r: PrepRequest) => (
    <li key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-all text-base font-semibold text-ink-charcoal">{r.styleCode}</span>
          {r.urgent && r.status !== 'DA_XONG' && (
            <span className="inline-flex items-center gap-1 rounded-md bg-red-700 px-2 py-0.5 text-xs font-medium text-white">
              <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
            </span>
          )}
        </div>
        <p className="mt-0.5 break-words text-sm text-ink-muted">{[r.customer, r.artworkCode, r.machine, r.sizes?.length && `size ${r.sizes.join(', ')}`].filter(Boolean).join(', ')}</p>
        {r.note && <p className="mt-0.5 break-words text-sm text-ink-muted">{r.note}</p>}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-4 text-sm tabular-nums sm:w-56 sm:justify-end">
        <span className="text-ink-muted">Cần {r.neededTime ? `${r.neededTime} ` : ''}{formatVnDateFull(r.neededDate)}</span>
        {r.status === 'DA_XONG'
          ? <span className="font-medium text-emerald-800">{r.framesCount} khung</span>
          : <span className={`font-medium ${doneFrames(r) ? 'text-amber-900' : 'text-ink-charcoal'}`}>Đã chụp {doneFrames(r)}/{r.framesCount}</span>}
      </div>
      {r.status !== 'DA_XONG' && (
        <div className={`flex shrink-0 gap-4 sm:w-24 sm:justify-end ${canChangeSample(r) ? '' : 'hidden sm:flex'}`}>
          {canChangeSample(r) && (
            <>
              <button type="button" aria-label={`Sửa đề nghị mẫu ${r.styleCode}`} onClick={() => { setNotice(''); setForm({ editingId: r.id }); }} className={dialogBtn.link}>Sửa</button>
              <button type="button" aria-label={`Rút đề nghị mẫu ${r.styleCode}`} onClick={() => setWithdrawing(r)} className={dialogBtn.link}>Rút</button>
            </>
          )}
        </div>
      )}
    </li>
  );

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader icon="samples" title="Đề nghị mẫu">
        <button type="button" onClick={() => { setNotice(''); setForm({}); }} className={`${dialogBtn.primary} w-full sm:w-auto`}>
          <Plus size={16} weight="bold" aria-hidden="true" /> Đề nghị mẫu mới
        </button>
      </PageHeader>

      {notice && !form && <SentNotice>{notice}</SentNotice>}

      <section className="overflow-hidden rounded-xl border border-ink-border bg-white">
        <h2 className="border-b border-ink-border px-4 py-3 text-lg font-semibold text-ink-charcoal sm:px-5">Đang chờ chụp ({open.length})</h2>
        {open.length ? <ul className="divide-y divide-ink-border">{open.map(row)}</ul> : (
          <div className="space-y-2 p-8 text-center text-sm text-ink-muted">
            <EmptyFrameIllustration compact />
            <p>{samples.length ? 'Không còn mẫu nào chờ chụp.' : 'Chưa có đề nghị nào. Bấm Đề nghị mẫu mới để gửi Phòng Bảng.'}</p>
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-ink-border bg-white">
          <h2 className="border-b border-ink-border px-4 py-3 text-lg font-semibold text-ink-charcoal sm:px-5">Đã chụp đủ ({done.length})</h2>
          <ul className="divide-y divide-ink-border">{(showAllDone ? done : done.slice(0, DONE_SHOWN)).map(row)}</ul>
          {!showAllDone && done.length > DONE_SHOWN && (
            <div className="border-t border-ink-border px-4 py-1 sm:px-5">
              <button type="button" onClick={() => setShowAllDone(true)} className={dialogBtn.link}>Xem thêm {done.length - DONE_SHOWN} mẫu</button>
            </div>
          )}
        </section>
      )}

      {form && (
        <SampleFormDialog
          key={form.editingId ?? 'moi'}
          editing={editing}
          locked={Boolean(form.editingId) && (!editing || !canChangeSample(editing))}
          requests={requests}
          customers={[...new Set(samples.map((r) => r.customer).filter(Boolean))].sort()}
          onSave={(draft) => { saveSampleRequest(draft, form.editingId); setNotice(savedText(draft, Boolean(form.editingId))); }}
          onClose={() => setForm(null)}
        />
      )}
      <ConfirmDialog
        open={Boolean(withdrawing)}
        title={`Rút đề nghị mẫu ${withdrawing?.styleCode ?? ''}?`}
        description="Phòng Bảng sẽ không thấy mẫu này trong Kế hoạch chụp nữa."
        confirmLabel="Rút đề nghị"
        onCancel={() => setWithdrawing(null)}
        onConfirm={() => { if (withdrawing) withdrawSampleRequest(withdrawing.id); setNotice(''); setWithdrawing(null); }}
      />
    </div>
  );
}

const savedText = (d: SampleDraft, edited: boolean) => `${edited ? 'Đã lưu' : 'Đã gửi'} ${d.styleCode.trim()}, ${d.frames} khung ${d.technology}.`;

const SentNotice = ({ children }: { children: ReactNode }) => (
  <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-900">
    <CheckCircle size={18} weight="fill" aria-hidden="true" className="shrink-0" /> {children}
  </p>
);

const emptyDraft = (): SampleDraft => ({ styleCode: '', customer: '', print: '', technology: '', size: '', frames: NaN, neededDate: TODAY, neededTime: '', urgent: false, note: '' });

function SampleFormDialog({ editing, locked, requests, customers, onSave, onClose }: {
  editing?: PrepRequest;
  /** Đang sửa thì Phòng Bảng đã tích khung. */
  locked: boolean;
  requests: PrepRequest[];
  customers: string[];
  onSave: (draft: SampleDraft) => void;
  onClose: () => void;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [isEdit] = useState(Boolean(editing));
  const [d, setD] = useState<SampleDraft>(() => (editing ? draftFromSample(editing) : emptyDraft()));
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState('');
  const problems = checked ? sampleProblems(d, requests, getVietnamNow(), editing?.id) : {};
  const set = (patch: Partial<SampleDraft>) => { setSent(''); setD((prev) => ({ ...prev, ...patch })); };

  const send = (another: boolean) => {
    if (locked) return;
    if (Object.keys(sampleProblems(d, requests, getVietnamNow(), editing?.id)).length) {
      setSent('');
      setChecked(true);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    onSave(d);
    if (!another) return onClose();
    setSent(savedText(d, false));
    setChecked(false);
    setD({ ...emptyDraft(), styleCode: d.styleCode, customer: d.customer, neededDate: d.neededDate });
    formRef.current?.querySelector<HTMLElement>('[name="print"]')?.focus();
  };

  const field = (name: SampleField, label: string, required: boolean, control: (p: Record<string, unknown>) => ReactNode) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className="mb-1.5 block text-sm font-medium text-ink-charcoal">
        {label}{required && <span aria-hidden="true" className="text-red-700"> *</span>}
      </label>
      {control({
        id: `${id}-${name}`,
        name,
        'aria-required': required || undefined,
        'aria-invalid': problems[name] ? true : undefined,
        'aria-describedby': problems[name] ? `${id}-${name}-loi` : undefined,
        className: `${dialogInput} ${problems[name] ? '!border-red-700' : ''}`,
      })}
      {problems[name] && <p id={`${id}-${name}-loi`} className="mt-1 text-sm text-red-700">{problems[name]}</p>}
    </div>
  );
  const text = (name: 'styleCode' | 'customer' | 'print' | 'size' | 'note', label: string, required = false, extra: Record<string, unknown> = {}) =>
    field(name, label, required, (p) => <input {...p} {...extra} maxLength={name === 'note' ? 300 : 80} autoComplete="off" value={d[name]} onChange={(e) => set({ [name]: e.target.value })} />);

  return (
    <Dialog
      title={isEdit ? 'Sửa đề nghị mẫu' : 'Đề nghị mẫu mới'}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={dialogBtn.secondary}>Hủy</button>
          {/* Bấm đúp: lần hai không tính, vì các ô vừa được xóa để nhập tiếp. */}
          {!isEdit && <button type="button" onClick={(e: MouseEvent) => { if (e.detail < 2) send(true); }} className={dialogBtn.secondary}>Gửi và nhập tiếp</button>}
          <button type="submit" form={`${id}-form`} disabled={locked} className={dialogBtn.primary}>{isEdit ? 'Lưu thay đổi' : 'Gửi Phòng Bảng'}</button>
        </>
      }
    >
      <form ref={formRef} id={`${id}-form`} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); send(false); }} className="space-y-4 px-4 pb-5 sm:px-5">
        {sent && <SentNotice>{sent}</SentNotice>}
        {locked && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">Phòng Bảng đã bắt đầu chụp hoặc đề nghị đã được rút, nên không sửa được nữa.</p>}
        <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
          {text('styleCode', 'Mã mẫu', true)}
          {text('customer', 'Khách hàng', true, { list: `${id}-khach` })}
          {text('print', 'Hình in', true)}
          {field('technology', 'Công nghệ', true, (p) => (
            <select {...p} value={d.technology} onChange={(e) => set({ technology: e.target.value })}>
              <option value="">Chọn công nghệ</option>
              {FACTORY_TECH_LABELS.map((t) => <option key={t}>{t}</option>)}
            </select>
          ))}
          {text('size', 'Size')}
          {field('frames', 'Số khung', true, (p) => (
            <input {...p} type="number" inputMode="numeric" min={1} max={MAX_SAMPLE_FRAMES} value={Number.isNaN(d.frames) ? '' : d.frames} onChange={(e) => set({ frames: e.target.valueAsNumber })} />
          ))}
          {field('neededDate', 'Ngày cần', true, (p) => <input {...p} type="date" min={TODAY} value={d.neededDate} onChange={(e) => set({ neededDate: e.target.value })} />)}
          {field('neededTime', 'Giờ cần', false, (p) => <input {...p} type="time" value={d.neededTime} onChange={(e) => set({ neededTime: e.target.value })} />)}
        </div>
        <datalist id={`${id}-khach`}>{customers.map((c) => <option key={c} value={c} />)}</datalist>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-ink-charcoal">
          <input type="checkbox" className={dialogCheckbox} checked={d.urgent} onChange={(e) => set({ urgent: e.target.checked })} />
          Mẫu gấp
        </label>
        {text('note', 'Ghi chú')}
      </form>
    </Dialog>
  );
}
