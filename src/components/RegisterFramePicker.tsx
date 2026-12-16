import { StatusTile } from './StatusTile';
import { useEffect, useId, useState } from 'react';
import { getPermissions } from '../auth/permissions';
import { useKhungBan } from '../store/useKhungBanStore';
import type { RegisterFrameStatus } from '../types/khungban';
import { getRegisterFrame, registerFrameLabel } from '../utils/registerFrame';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-cobalt';

/** Khung rập của một mã: Chưa có / Đã có / Dùng chung rập (kèm mã dùng chung). */
export function RegisterFramePicker({ refCode, readOnly = false, title = 'Khung rập' }: { refCode: string; readOnly?: boolean; title?: string }) {
  const { registerFrames, setRegisterFrame, currentRole } = useKhungBan();
  const perms = getPermissions(currentRole);
  const canEdit = !readOnly && (perms.canConfirmPrep || perms.canInspectWarehouse);
  const rec = getRegisterFrame(registerFrames, refCode);
  const status: RegisterFrameStatus = rec?.status ?? 'CHUA_CO';
  const [shared, setShared] = useState(rec?.sharedWith ?? '');
  useEffect(() => setShared(rec?.sharedWith ?? ''), [rec?.sharedWith]);
  const labelId = useId();
  const inputId = useId();

  if (!canEdit) {
    return (
      <section aria-labelledby={labelId} className="space-y-0.5">
        <div className="flex items-center justify-between gap-3">
          <h3 id={labelId} className="text-xs font-medium text-ink-muted">{title}</h3>
          <span className={`text-sm ${!rec || rec.status === 'CHUA_CO' ? 'text-amber-900' : 'text-ink-charcoal'}`}>{registerFrameLabel(rec)}</span>
        </div>
        {rec?.updatedBy && (
          <p className="text-right text-xs text-ink-muted tabular-nums">
            Xác nhận: {rec.updatedBy}{rec.updatedAt ? ` · ${rec.updatedAt}` : ''}
          </p>
        )}
      </section>
    );
  }

  const toggle = (opt: Exclude<RegisterFrameStatus, 'CHUA_CO'>) =>
    setRegisterFrame(refCode, status === opt ? 'CHUA_CO' : opt, opt === 'DUNG_CHUNG' ? shared : null);
  const box = 'size-4 shrink-0 rounded border-ink-border accent-ink-cobalt';

  return (
    <fieldset className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <legend className="sr-only">{title}</legend>
      <span aria-hidden className="text-xs font-medium text-ink-muted">{title}</span>
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm text-ink-charcoal">
        <input type="checkbox" className={box} checked={status === 'DA_CO'} onChange={() => toggle('DA_CO')} />
        Đã có rập
      </label>
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm text-ink-charcoal">
        <input type="checkbox" className={box} checked={status === 'DUNG_CHUNG'} onChange={() => toggle('DUNG_CHUNG')} />
        Dùng chung rập
      </label>
      {status === 'DUNG_CHUNG' && (
        <input
          id={inputId}
          aria-label="Dùng chung rập với mã"
          value={shared}
          onChange={(e) => setShared(e.target.value)}
          onBlur={() => setRegisterFrame(refCode, 'DUNG_CHUNG', shared)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          placeholder="với mã…"
          className={`h-9 w-32 rounded-md border border-ink-border px-2 text-sm ${focus}`}
        />
      )}
      {status === 'CHUA_CO' && <span className="text-xs text-amber-900">Chưa có rập</span>}
      {rec?.updatedBy && (
        <span className="w-full text-xs text-ink-muted tabular-nums">
          Cập nhật gần nhất: {rec.updatedBy}{rec.updatedAt ? ` · ${rec.updatedAt}` : ''}
        </span>
      )}
    </fieldset>
  );
}

/** Nhãn khung rập gọn cho thẻ/bảng: hiện trạng thái đã chọn trong hộp Kiểm & duyệt khung. */
export function RegisterFrameTag({ refCodes }: { refCodes: string[] }) {
  const { registerFrames } = useKhungBan();
  const codes = Array.from(new Set(refCodes.map((c) => c.trim()).filter(Boolean)));
  if (codes.length === 0) return null;
  const recs = codes.map((c) => ({ code: c, rec: getRegisterFrame(registerFrames, c) }));
  const need = recs.filter((x) => !x.rec || x.rec.status === 'CHUA_CO').length;
  const text = codes.length === 1
    ? (need ? 'Cần 1 khung rập' : registerFrameLabel(recs[0].rec))
    : need ? `${need}/${codes.length} mã cần khung rập` : 'Đủ khung rập';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${need ? 'text-amber-900' : 'text-ink-muted'}`}>
      <StatusTile status={need ? 'todo' : 'done'} />
      {text}
    </span>
  );
}
