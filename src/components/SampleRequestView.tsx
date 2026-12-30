import { useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { CheckCircle, PencilSimple, Plus, X } from '@phosphor-icons/react';
import { useAuth } from '../auth/authStore';
import { FACTORY_TECH_LABELS, TODAY } from '../data/seedData';
import { useKhungBan } from '../store/useKhungBanStore';
import type { PrepRequest, SampleLine } from '../types/khungban';
import { getVietnamNow } from '../utils/prepSchedule';
import { canChangeSample, canWithdrawSample, draftFromSample, isManualSample, MAX_SAMPLE_FRAMES, sampleProblems, sampleSheetOf, splitSampleLines, type SampleDraft } from '../utils/sampleRequests';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput } from './Dialog';
import { FeatureIcon } from './FeatureIcon';
import { PageHeader } from './PageHeader';
import { SampleTable } from './SampleTable';
import { EmptyFrameIllustration } from './ScreenMotif';

/** Phòng Mẫu gửi đề nghị theo form của sheet Mẫu; đề nghị chưa chụp thì sửa hoặc rút được. */
export function SampleRequestView() {
  const { requests, saveSampleRequest, withdrawSampleRequest } = useKhungBan();
  const [form, setForm] = useState<{ editingId?: string } | null>(null);
  const [withdrawing, setWithdrawing] = useState<PrepRequest | null>(null);
  const [notice, setNotice] = useState('');

  const samples = requests.filter((r) => r.type === 'MAU' && !r.orderCancelled);
  const open = samples.filter(canChangeSample).sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));
  const editing = form?.editingId ? requests.find((r) => r.id === form.editingId) : undefined;
  const known = (pick: (r: PrepRequest) => string | undefined) => [...new Set(samples.map(pick).filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, 'vi'));

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader icon="samples" title="Đề nghị mẫu">
        <button type="button" onClick={() => { setNotice(''); setForm({}); }} className={`${dialogBtn.primary} w-full sm:w-auto`}>
          <Plus size={16} weight="bold" aria-hidden="true" /> Đề nghị mẫu mới
        </button>
      </PageHeader>

      {notice && !form && <SentNotice>{notice}</SentNotice>}

      <section className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
        <div className="border-b border-ink-border px-4 py-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink-charcoal sm:text-lg"><FeatureIcon name="samples" size="section" /> Đã gửi, chưa chụp ({open.length})</h2>
          <p className="text-xs text-ink-muted">Sai thông tin thì bấm Sửa. Phòng Bảng bắt đầu chụp thì mẫu chỉ còn ở Tổng quan, không sửa được nữa.</p>
        </div>
        {open.length ? (
          <SampleTable
            label="Đề nghị đã gửi, chưa chụp"
            requests={open}
            lastHead="Thao tác"
            last={{ perRequest: true, cell: (r) => (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" aria-label={`Sửa đề nghị ${r.styleCode}`} onClick={() => { setNotice(''); setForm({ editingId: r.id }); }} className="tap-target inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-ink-border bg-white px-2.5 text-xs font-medium text-ink-charcoal transition-colors hover:bg-ink-well"><PencilSimple size={14} aria-hidden="true" /> Sửa</button>
                {canWithdrawSample(r) && <button type="button" aria-label={`Rút đề nghị ${r.styleCode}`} onClick={() => setWithdrawing(r)} className="tap-target min-h-9 text-xs font-medium text-ink-charcoal underline underline-offset-4">Rút</button>}
              </span>
            ) }}
          />
        ) : (
          <div className="space-y-2 p-8 text-center text-sm text-ink-muted">
            <EmptyFrameIllustration compact />
            <p>Không có đề nghị nào đang chờ. Bấm Đề nghị mẫu mới để gửi Phòng Bảng.</p>
          </div>
        )}
      </section>

      {form && (
        <SampleFormDialog
          key={form.editingId ?? 'moi'}
          editing={editing}
          locked={Boolean(form.editingId) && (!editing || !canChangeSample(editing))}
          requests={requests}
          lists={{ customer: known((r) => r.customer), season: known((r) => r.sampleSheet?.season) }}
          onSave={(draft) => { saveSampleRequest(draft, form.editingId); setNotice(savedText(draft, Boolean(form.editingId))); }}
          onClose={() => setForm(null)}
        />
      )}
      <ConfirmDialog
        open={Boolean(withdrawing)}
        title={`Rút đề nghị ${withdrawing?.styleCode ?? ''}?`}
        description="Phòng Bảng sẽ không thấy mẫu này trong Kế hoạch chụp nữa."
        confirmLabel="Rút đề nghị"
        onCancel={() => setWithdrawing(null)}
        onConfirm={() => { if (withdrawing) withdrawSampleRequest(withdrawing.id); setNotice(''); setWithdrawing(null); }}
      />
    </div>
  );
}

const framesOf = (d: SampleDraft) => d.lines.reduce((s, l) => s + (l.frames || 0), 0);
const savedText = (d: SampleDraft, edited: boolean) => `${edited ? 'Đã lưu' : 'Đã gửi'} ${d.styleCode.trim()}, ${framesOf(d)} khung ${d.technology}${splitSampleLines(d.lines).length > 1 ? `, tách thành ${splitSampleLines(d.lines).length} mẫu theo hình in` : ''}.`;

const SentNotice = ({ children }: { children: ReactNode }) => (
  <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-900">
    <CheckCircle size={18} weight="fill" aria-hidden="true" className="shrink-0" /> {children}
  </p>
);

/** Bấm vào bất cứ đâu trong ô là mở lịch hoặc bảng giờ. */
const openPicker = (e: MouseEvent<HTMLInputElement>) => e.currentTarget.showPicker?.();

const emptyLine = (): SampleLine => ({ detail: '', frames: 1, frameSize: '', film: '', mesh: '', standard: '', thickness: '', note: '' });
const emptyDraft = (): SampleDraft => ({ styleCode: '', customer: '', season: '', technology: '', neededDate: '', neededTime: '08:00', urgent: false, reshoot: '', lines: [emptyLine()] });

// Gợi ý theo các giá trị hay dùng trong sheet Mẫu; vẫn gõ tự do được.
const LINE_FIELDS: Array<{ key: Exclude<keyof SampleLine, 'frames'>; label: string; required?: boolean; options?: string[] }> = [
  { key: 'detail', label: 'Chi tiết, kích thước' },
  { key: 'frameSize', label: 'Kích thước khung', required: true, options: ['35*45', '40*50', '45*65', '60*70', '60*80', '67*87', '70*100', '90*110'] },
  { key: 'film', label: 'Film', required: true },
  { key: 'mesh', label: 'Lụa', options: ['1000', '1000 XÉO', '1200', '1200 XÉO', '1500', '1500 XÉO', '2000 XÉO'] },
  { key: 'standard', label: 'Tiêu chuẩn chụp', options: ['TPL', 'TPL/HV', 'HD', 'HV', 'CTS', 'CTS2'] },
  { key: 'thickness', label: 'Độ dày (µm)' },
  { key: 'note', label: 'Note', options: ['ĐÃ CỘNG LỤA', 'CHƯA CỘNG LỤA', 'ĐÃ CỘNG LỤA + SAU QUÉT K'] },
];

function SampleFormDialog({ editing, locked, requests, lists, onSave, onClose }: {
  editing?: PrepRequest;
  /** Đang sửa thì Phòng Bảng đã tích khung. */
  locked: boolean;
  requests: PrepRequest[];
  lists: Record<'customer' | 'season', string[]>;
  onSave: (draft: SampleDraft) => void;
  onClose: () => void;
}) {
  const id = useId();
  const { currentUser } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const [isEdit] = useState(Boolean(editing));
  const [d, setD] = useState<SampleDraft>(() => (editing ? draftFromSample(editing) : emptyDraft()));
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState('');
  const problems = checked ? sampleProblems(d, requests, getVietnamNow(), editing?.id) : {};
  const set = (patch: Partial<SampleDraft>) => { setSent(''); setD((prev) => ({ ...prev, ...patch })); };
  const setLine = (i: number, patch: Partial<SampleLine>) => set({ lines: d.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const focusOn = (selector: string) => requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(selector)?.focus());

  const send = (another: boolean) => {
    if (locked) return;
    if (Object.keys(sampleProblems(d, requests, getVietnamNow(), editing?.id)).length) {
      setSent('');
      setChecked(true);
      focusOn('[aria-invalid="true"]');
      return;
    }
    onSave(d);
    if (!another) return onClose();
    setSent(savedText(d, false));
    setChecked(false);
    setD({ ...emptyDraft(), customer: d.customer, season: d.season, technology: d.technology, neededDate: d.neededDate, neededTime: d.neededTime });
    focusOn('[name="styleCode"]');
  };

  const field = (name: string, label: string, required: boolean, control: (p: Record<string, unknown>) => ReactNode, labelClass = '') => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className={`mb-1.5 block text-sm font-medium text-ink-charcoal ${labelClass}`}>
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
  const text = (name: 'styleCode' | 'customer' | 'season' | 'reshoot', label: string, required = false) =>
    field(name, label, required, (p) => <input {...p} list={name in lists ? `${id}-ds-${name}` : undefined} maxLength={name === 'reshoot' ? 200 : 80} autoComplete="off" value={d[name]} onChange={(e) => set({ [name]: e.target.value })} />);

  const lineField = (i: number) => (f: (typeof LINE_FIELDS)[number]) => (
    <div key={f.key} className="min-w-0">
      {field(`lines.${i}.${f.key}`, f.label, Boolean(f.required), (p) => (
        <input {...p} list={f.options && `${id}-ds-${f.key}`} maxLength={120} autoComplete="off" value={d.lines[i][f.key]} onChange={(e) => setLine(i, { [f.key]: e.target.value })} />
      ), i ? 'xl:sr-only' : 'xl:whitespace-nowrap')}
    </div>
  );

  return (
    <Dialog
      width="xl"
      title={isEdit ? 'Sửa đề nghị mẫu' : 'Đề nghị mẫu mới'}
      subtitle={editing
        ? [sampleSheetOf(editing).requester && `Người đề nghị: ${sampleSheetOf(editing).requester}.`, sampleSheetOf(editing).requestedAt && `Gửi lúc ${sampleSheetOf(editing).requestedAt}.`, !isManualSample(editing) && 'Lưu xong, app dùng bản sửa này, không lấy lại theo file Mẫu.'].filter(Boolean).join(' ')
        : `Người đề nghị: ${currentUser?.displayName ?? ''}. Ngày giờ đề nghị là lúc bấm gửi.`}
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
      <form ref={formRef} id={`${id}-form`} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); send(false); }} className="space-y-5 px-4 pb-5 sm:px-5">
        {sent && <SentNotice>{sent}</SentNotice>}
        {locked && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">Phòng Bảng đã bắt đầu chụp hoặc đề nghị đã được rút, nên không sửa được nữa.</p>}

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 lg:grid-cols-4">
          {field('neededDate', 'Ngày cần khung', true, (p) => <input {...p} type="date" onClick={openPicker} min={TODAY} value={d.neededDate} onChange={(e) => set({ neededDate: e.target.value })} />)}
          {field('neededTime', 'Khung giờ', true, (p) => <input {...p} type="time" onClick={openPicker} value={d.neededTime} onChange={(e) => set({ neededTime: e.target.value })} />)}
          {text('customer', 'Khách hàng', true)}
          {text('season', 'Mùa')}
          {text('styleCode', 'Ref', true)}
          {field('technology', 'Công nghệ', true, (p) => (
            <select {...p} value={d.technology} onChange={(e) => set({ technology: e.target.value })}>
              <option value="">Chọn</option>
              {[...new Set([...FACTORY_TECH_LABELS, ...(editing ? [draftFromSample(editing).technology] : [])])].map((t) => <option key={t}>{t}</option>)}
            </select>
          ))}
          <div className="col-span-2">{text('reshoot', 'Chụp lại, ghi rõ lý do')}</div>
        </div>
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium text-ink-charcoal">
          <input type="checkbox" className={dialogCheckbox} checked={d.urgent} onChange={(e) => set({ urgent: e.target.checked })} />
          Mẫu gấp
        </label>

        <section aria-labelledby={`${id}-khung`} className="space-y-3">
          <h3 id={`${id}-khung`} className="text-base font-semibold text-ink-charcoal">Khung cần chụp ({framesOf(d)} khung)</h3>
          {splitSampleLines(d.lines).length > 1 && <p role="status" className="text-sm text-ink-muted">Có {splitSampleLines(d.lines).length} hình in khác nhau nên sẽ lưu thành {splitSampleLines(d.lines).length} mẫu riêng.</p>}
          {d.lines.map((l, i) => (
            <fieldset key={i} className="relative rounded-lg border border-ink-border p-3 xl:border-0 xl:p-0">
              <legend className="px-1 text-sm font-medium text-ink-muted xl:sr-only">Dòng {i + 1}</legend>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(0,1.5fr)_5.5rem_9rem_minmax(0,1.4fr)_minmax(0,1fr)_8.5rem_6.5rem_minmax(0,1.4fr)_2.75rem] xl:items-start xl:gap-2">
                {LINE_FIELDS.slice(0, 1).map(lineField(i))}
                <div className="min-w-0">
                  {field(`lines.${i}.frames`, 'Số khung', true, (p) => (
                    <input {...p} type="number" inputMode="numeric" min={1} max={MAX_SAMPLE_FRAMES} value={Number.isNaN(l.frames) ? '' : l.frames} onChange={(e) => setLine(i, { frames: e.target.valueAsNumber })} />
                  ), i ? 'xl:sr-only' : 'xl:whitespace-nowrap')}
                </div>
                {LINE_FIELDS.slice(1).map(lineField(i))}
                {d.lines.length > 1 && (
                  <button type="button" aria-label={`Bỏ dòng ${i + 1}`} title="Bỏ dòng này" onClick={() => set({ lines: d.lines.filter((_, k) => k !== i) })} className={`inline-flex size-11 shrink-0 items-center justify-center justify-self-end rounded-lg text-ink-muted hover:bg-ink-well hover:text-ink-charcoal ${i ? '' : 'xl:mt-[26px]'}`}>
                    <X size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            </fieldset>
          ))}
          {/* Dòng mới giữ lại các ô thường giống dòng trên. */}
          <button type="button" onClick={() => { const n = d.lines.length; const { film: _film, frames: _frames, ...same } = d.lines[n - 1]; set({ lines: [...d.lines, { ...emptyLine(), ...same }] }); focusOn(`[name="lines.${n}.film"]`); }} className={dialogBtn.secondary}>
            <Plus size={16} weight="bold" aria-hidden="true" /> Thêm dòng khung
          </button>
        </section>

        {Object.entries(lists).map(([name, values]) => <datalist key={name} id={`${id}-ds-${name}`}>{values.map((v) => <option key={v} value={v} />)}</datalist>)}
        {LINE_FIELDS.map((f) => f.options && <datalist key={f.key} id={`${id}-ds-${f.key}`}>{f.options.map((v) => <option key={v} value={v} />)}</datalist>)}
      </form>
    </Dialog>
  );
}
