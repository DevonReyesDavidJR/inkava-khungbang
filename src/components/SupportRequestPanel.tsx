import { useState, type ReactNode } from 'react';
import { ListChecks, Warning } from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { TODAY } from '../data/seedData';
import type { SupportRequest } from '../types/khungban';
import { getVietnamNow } from '../utils/prepSchedule';
import { groupRequestsByStyle, type StyleRequestGroup } from '../utils/scheduleGrouping';
import { isOpenSupport, setFrameCount, setsNotInPlan, supportFrames, supportWhen } from '../utils/supportRequests';
import { dialogBtn, dialogInput } from './Dialog';

/** Nhãn của đề nghị: nháy đỏ khi Phòng Bảng chưa trả lời, đứng yên khi đã nhận. */
export function SupportTag({ request }: { request: SupportRequest }) {
  const waiting = request.status === 'CHO';
  return (
    <span className={`inline-flex rounded-md px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap ${waiting ? 'ink-support-blink bg-red-700 text-white' : 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200'}`}>
      {waiting ? 'Cần hỗ trợ' : request.status === 'NHAN' ? `Hỗ trợ, xong lúc ${supportWhen(request.readyDate!, request.readyTime!, TODAY)}` : 'Không kịp'}
    </span>
  );
}

/** Nhắc khi bộ khung đề nghị chưa có trong kế hoạch chụp; không chặn gửi hay nhận. */
export function NotInPlanNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
      <Warning size={16} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
      <span className="min-w-0 break-words"><strong className="font-semibold">Chưa có trong kế hoạch.</strong> {children}</span>
    </p>
  );
}

const field = 'block text-xs font-medium text-ink-charcoal';
type FormKind = 'NHAN' | 'KHONG_KIP' | 'GUI_LAI';

/** Đề nghị chụp hỗ trợ đang mở, luôn ở đầu trang kế hoạch dù đang xem ngày nào. */
export function SupportRequestPanel({ canAnswer, canSend, onConfirm }: {
  canAnswer: boolean;
  canSend: boolean;
  onConfirm: (group: StyleRequestGroup) => void;
}) {
  const { supportRequests, requests, answerSupportRequest, changeSupportRequest } = useKhungBan();
  const [form, setForm] = useState<{ id: string; kind: FormKind } | null>(null);
  const [date, setDate] = useState(TODAY);
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');

  const list = (supportRequests ?? [])
    .filter((sr) => isOpenSupport(sr) || (sr.status === 'KHONG_KIP' && canSend))
    .sort((a, b) => ['CHO', 'NHAN', 'KHONG_KIP'].indexOf(a.status) - ['CHO', 'NHAN', 'KHONG_KIP'].indexOf(b.status) || `${a.neededDate}${a.neededTime}`.localeCompare(`${b.neededDate}${b.neededTime}`));
  if (list.length === 0) return null;

  const openForm = (sr: SupportRequest, kind: FormKind) => {
    setForm({ id: sr.id, kind });
    setDate(kind === 'NHAN' && sr.neededDate > TODAY ? sr.neededDate : TODAY);
    setTime(kind === 'NHAN' ? sr.neededTime : '');
    setReason('');
    setProblem('');
  };
  const submit = (sr: SupportRequest) => {
    if (form?.kind === 'KHONG_KIP') {
      if (!reason.trim()) return setProblem('Ghi lý do không kịp.');
      answerSupportRequest(sr.id, { cannot: reason });
    } else {
      if (!date || !time) return setProblem('Chọn ngày và giờ.');
      if (`${date}T${time}` <= getVietnamNow()) return setProblem('Giờ này đã qua, chọn giờ khác.');
      if (form?.kind === 'NHAN') answerSupportRequest(sr.id, { readyDate: date, readyTime: time });
      else changeSupportRequest(sr.id, { neededDate: date, neededTime: time });
    }
    setForm(null);
  };

  return (
    <section aria-labelledby="support-title" className="overflow-hidden rounded-xl border border-red-300 bg-white shadow-2xs">
      <h2 id="support-title" className="border-b border-ink-border px-3.5 py-3 text-sm font-semibold text-ink-charcoal">
        Đề nghị chụp hỗ trợ <span className="font-normal tabular-nums text-ink-muted">({list.length})</span>
      </h2>
      <ul className="divide-y divide-ink-border">
        {list.map((sr) => {
          const ids = new Set((sr.links ?? []).map((l) => l.requestId));
          const groups = sr.status === 'NHAN' ? groupRequestsByStyle(requests.filter((r) => ids.has(r.id) && r.status !== 'DA_XONG' && !r.orderCancelled), false) : [];
          const colors = [...new Set(sr.items.map((i) => i.color).filter(Boolean))];
          const formOpen = form?.id === sr.id;
          const notInPlan = sr.status === 'CHO' ? setsNotInPlan(sr, requests) : [];
          return (
            <li key={sr.id} className="space-y-2 px-3.5 py-3">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-72 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SupportTag request={sr} />
                    <strong className="text-base font-semibold text-ink-charcoal">{sr.styleCode}</strong>
                    <span className="text-sm tabular-nums text-ink-charcoal">{supportFrames(sr)} khung</span>
                    <span className="text-sm font-medium tabular-nums text-red-800">Cần lúc {supportWhen(sr.neededDate, sr.neededTime, TODAY)}</span>
                  </div>
                  <p className="break-words text-xs text-ink-muted">{[sr.season && `Mùa ${sr.season}`, colors.length > 0 && `màu ${colors.join(', ')}`, sr.customer].filter(Boolean).join(', ')}</p>
                  <ul className="text-xs text-ink-charcoal">
                    {sr.items.map((i, n) => (
                      <li key={n}>
                        <details>
                          <summary className="flex min-h-11 cursor-pointer items-center break-words md:min-h-7">
                            <span className="min-w-0"><span className="underline underline-offset-2">{i.technology}, {i.frameCode || i.print}</span>{colors.length > 1 && `, màu ${i.color}`}: {i.keys.length > setFrameCount(i) ? `${i.picked.length} khung, có bản chụp thêm` : `${i.picked.length}/${i.keys.length} khung`}</span>
                          </summary>
                          <ul className="mb-1 space-y-0.5 pl-3 text-ink-muted">{i.picked.map((k) => <li key={k} className="break-words">{i.labels[k]}</li>)}</ul>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {notInPlan.length > 0 && <NotInPlanNote>Kiểm tra {notInPlan.map((i) => `${i.technology}, ${i.frameCode || i.print}`).join('; ')} trước khi nhận.</NotInPlanNote>}
                  <p className="break-words text-xs text-ink-charcoal">{sr.reason}{sr.note && `: ${sr.note}`}</p>
                  <p className="break-words text-xs text-ink-muted">{sr.requestedBy} gửi lúc {sr.requestedAt}</p>
                  {sr.answeredBy && <p className="break-words text-xs text-ink-muted">{sr.answeredBy} {sr.status === 'NHAN' ? 'nhận' : 'báo không kịp'} lúc {sr.answeredAt}{sr.answerNote && <>: <strong className="font-medium text-red-800">{sr.answerNote}</strong></>}</p>}
                </div>
                {!formOpen && (
                  <div className="flex flex-wrap gap-2">
                    {canAnswer && sr.status === 'CHO' && <button type="button" onClick={() => openForm(sr, 'NHAN')} className={dialogBtn.primary}>Nhận</button>}
                    {canAnswer && groups.map((g) => (
                      <button key={g.key} type="button" onClick={() => onConfirm(g)} className={dialogBtn.primary}>
                        <ListChecks size={16} weight="bold" aria-hidden="true" /> Kiểm &amp; duyệt{groups.length > 1 && ` ${g.machineTech}`}
                      </button>
                    ))}
                    {canAnswer && isOpenSupport(sr) && <button type="button" onClick={() => openForm(sr, 'KHONG_KIP')} className={dialogBtn.secondary}>Không kịp</button>}
                    {canSend && sr.status === 'KHONG_KIP' && <button type="button" onClick={() => openForm(sr, 'GUI_LAI')} className={dialogBtn.primary}>Gửi lại</button>}
                    {canSend && (sr.status === 'CHO' || sr.status === 'KHONG_KIP') && <button type="button" onClick={() => changeSupportRequest(sr.id, 'RUT')} className={dialogBtn.secondary}>{sr.status === 'CHO' ? 'Rút lại' : 'Bỏ'}</button>}
                  </div>
                )}
              </div>
              {formOpen && (
                <form noValidate onSubmit={(e) => { e.preventDefault(); submit(sr); }} className="flex flex-wrap items-end gap-2 rounded-lg bg-ink-well p-3">
                  {form.kind === 'KHONG_KIP' ? (
                    <label className={`${field} min-w-0 flex-1 basis-60`}>Lý do không kịp
                      <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className={`${dialogInput} mt-1`} />
                    </label>
                  ) : (
                    <>
                      <label className={field}>{form.kind === 'NHAN' ? 'Dự kiến xong ngày' : 'Cần ngày'}
                        <input type="date" min={TODAY} value={date} onChange={(e) => setDate(e.target.value)} className={`${dialogInput} mt-1`} />
                      </label>
                      <label className={field}>Lúc
                        <input autoFocus type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${dialogInput} mt-1`} />
                      </label>
                    </>
                  )}
                  <button type="submit" className={dialogBtn.primary}>{form.kind === 'NHAN' ? 'Nhận chụp' : form.kind === 'KHONG_KIP' ? 'Báo không kịp' : 'Gửi lại đề nghị'}</button>
                  <button type="button" onClick={() => setForm(null)} className={dialogBtn.secondary}>Hủy</button>
                  {problem && <p role="alert" className="basis-full text-sm font-medium text-red-800">{problem}</p>}
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
