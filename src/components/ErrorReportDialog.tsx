import { useState } from 'react';
import { useKhungBan } from '../store/useKhungBanStore';
import { formatVnDateFull } from '../data/seedData';
import type { ErrorReport, ErrorReportKind } from '../types/khungban';
import { CODE_KINDS, DAY_KINDS, KIND_LABEL, SIDE_LABEL, errorReportProblem, errorReportText, errorReportsForCodes, openErrorReports, parseRefs, type ErrorReportDraft } from '../utils/errorReports';
import { Dialog, dialogBtn, dialogInput } from './Dialog';

export type ErrorReportTarget =
  | { scope: 'CODE'; day: string; codes: string[]; totalFrames: number; sizes: { frameCode: string; label: string; frames: number }[] }
  | { scope: 'DAY'; day: string };

function Choices<T extends string>({ legend, options, labels, value, onChange }: {
  legend: string; options: T[]; labels: Record<T, string>; value: T | undefined; onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink-charcoal">{legend}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`min-h-11 rounded-lg border px-3 text-sm font-medium transition-colors ${
              value === o ? 'border-ink-accent bg-ink-accent text-white' : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
            }`}
          >
            {labels[o]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const field = 'block text-sm font-medium text-ink-charcoal';

/** Báo lỗi một mã, hoặc báo lỗi kế hoạch của cả ngày. Chỉ ghi nhận, không đổi số khung hay lịch. */
export function ErrorReportDialog({ target, days, onClose, onSent }: {
  target: ErrorReportTarget;
  days: string[];
  onClose: () => void;
  onSent: (text: string) => void;
}) {
  const { errorReports, addErrorReport } = useKhungBan();
  const isCode = target.scope === 'CODE';
  const [kind, setKind] = useState<ErrorReportKind>();
  const [side, setSide] = useState<ErrorReport['side']>();
  const [day, setDay] = useState(target.day);
  const [code, setCode] = useState(isCode ? target.codes[0] : '');
  const [refsText, setRefsText] = useState('');
  const [frameCode, setFrameCode] = useState('');
  const [correct, setCorrect] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);

  const shownFrames = isCode ? target.sizes.find((s) => s.frameCode === frameCode)?.frames ?? target.totalFrames : undefined;
  const wrongCount = kind === 'SAI_SO_KHUNG';
  const existing = isCode
    ? errorReportsForCodes(errorReports, target.codes)
    : openErrorReports(errorReports).filter((r) => r.scope === 'DAY' && r.day === day);

  const draft: Partial<ErrorReportDraft> = {
    scope: target.scope, day, kind, side,
    refs: isCode ? [code] : parseRefs(refsText),
    note: note.trim() || undefined,
    ...(wrongCount ? { frameCode: frameCode || undefined, shownFrames, correctFrames: correct.trim() ? Number(correct) : undefined } : {}),
  };
  const problem = errorReportProblem(draft);

  const submit = () => {
    setTried(true);
    if (problem) return;
    addErrorReport(draft as ErrorReportDraft);
    onSent(`Đã báo lỗi ${isCode ? `mã ${code}` : `kế hoạch ngày ${formatVnDateFull(day)}`}: ${errorReportText(draft as ErrorReportDraft)}.`);
  };

  return (
    <Dialog
      title={isCode ? 'Báo lỗi mã hàng' : 'Báo lỗi kế hoạch trong ngày'}
      subtitle={isCode ? <><strong className="font-semibold text-ink-charcoal">{target.codes.join(', ')}</strong>, {target.totalFrames} khung, ngày {formatVnDateFull(day)}</> : undefined}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={dialogBtn.secondary}>Hủy</button>
          <button type="submit" form="error-report-form" className={`${dialogBtn.primary} flex-1 sm:flex-none`}>Gửi báo lỗi</button>
        </>
      }
    >
      <form id="error-report-form" noValidate className="space-y-5 px-4 pb-5 sm:px-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {existing.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
            <p className="font-medium">Đang có {existing.length} lỗi chưa sửa</p>
            <ul className="mt-1 space-y-0.5">
              {existing.map((r) => <li key={r.id} className="break-words">{!isCode && r.refs.length > 0 && `${r.refs.join(', ')}: `}{errorReportText(r)}{r.note && ` (${r.note})`}</li>)}
            </ul>
          </div>
        )}
        {!isCode && (
          <label className={field}>Ngày bị lỗi
            <select value={day} onChange={(e) => setDay(e.target.value)} className={`${dialogInput} mt-1.5`}>
              {[...new Set([day, ...days])].sort().map((d) => <option key={d} value={d}>{formatVnDateFull(d)}</option>)}
            </select>
          </label>
        )}
        {isCode && target.codes.length > 1 && (
          <label className={field}>Mã bị lỗi
            <select value={code} onChange={(e) => setCode(e.target.value)} className={`${dialogInput} mt-1.5`}>
              {target.codes.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        )}
        <Choices legend="Loại lỗi" options={isCode ? CODE_KINDS : DAY_KINDS} labels={KIND_LABEL} value={kind} onChange={setKind} />
        {!isCode && (
          <label className={field}>Mã hàng{kind === 'KHAC' && ' (không bắt buộc)'}
            <input value={refsText} onChange={(e) => setRefsText(e.target.value)} placeholder="Vd: TS201, VTS001" className={`${dialogInput} mt-1.5`} />
            <span className="mt-1 block text-xs font-normal text-ink-muted">Nhiều mã thì cách nhau bằng dấu phẩy.</span>
          </label>
        )}
        {isCode && wrongCount && (
          <div className="grid gap-3 sm:grid-cols-2">
            {target.sizes.length > 1 && (
              <label className={`${field} sm:col-span-2`}>Sai ở size nào
                <select value={frameCode} onChange={(e) => setFrameCode(e.target.value)} className={`${dialogInput} mt-1.5`}>
                  <option value="">Cả mã</option>
                  {target.sizes.map((s) => <option key={s.frameCode} value={s.frameCode}>Size {s.label} ({s.frameCode})</option>)}
                </select>
              </label>
            )}
            <div>
              <p className={field}>App đang hiện</p>
              <p className="mt-1.5 flex h-11 items-center text-lg font-semibold tabular-nums text-ink-charcoal">{shownFrames} khung</p>
            </div>
            <label className={field}>Số khung đúng
              <input type="number" inputMode="numeric" min={0} step={1} value={correct} onChange={(e) => setCorrect(e.target.value)} className={`${dialogInput} mt-1.5 tabular-nums`} />
            </label>
          </div>
        )}
        <Choices legend="Sai bên nào" options={['KE_HOACH', 'PHONG_BAN']} labels={SIDE_LABEL} value={side} onChange={setSide} />
        <label className={field}>Ghi chú{kind !== 'KHAC' && ' (không bắt buộc)'}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vd: TLKT ghi 6 khung mỗi size" className={`${dialogInput} mt-1.5`} />
        </label>
        {tried && problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm font-medium text-red-900">{problem}</p>}
      </form>
    </Dialog>
  );
}
