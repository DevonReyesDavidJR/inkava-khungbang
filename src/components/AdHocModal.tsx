import { Minus, Plus } from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { useKhungBan } from '../store/useKhungBanStore';
import { FACTORY_TECH_LABELS, formatVnDateShort, getMachineTechnologies, getMachineTechnology, TODAY } from '../data/seedData';
import type { SupportItem } from '../types/khungban';
import { fetchKhungByRef, formatKehoachSizeSummary, frameSplitText, isSpareFrame, type KehoachKhungResponse } from '../services/kehoachApi';
import { styleKey } from '../utils/demandScope';
import { getVietnamNow } from '../utils/prepSchedule';
import { isDamagedFrameText } from '../utils/screenRoomTick';
import { colorsOf, MAX_COPIES, seasonsOf, setsNotInPlan, SUPPORT_REASONS, supportFrames, supportProblem, tlktFrameSets, withCopies, type SupportDraft } from '../utils/supportRequests';
import { NotInPlanNote } from './SupportRequestPanel';
import { Dialog, dialogBtn, dialogCheckbox, DialogChoices, dialogInput, FrameLabel } from './Dialog';

const field = 'block text-sm font-medium text-ink-charcoal';
const setId = (s: SupportItem) => [s.color, s.technology, s.frameCode, s.print].join('|');

interface StyleOption { code: string; customer: string; techs: string[]; day: string }

/** Nhóm nút chọn nhiều, kèm dòng phụ (tên màu, đang có lệnh in). */
function MultiChoices({ legend, options, value, onToggle }: {
  legend: string;
  options: { id: string; hint?: string }[];
  value: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink-charcoal">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <label key={o.id} className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-ink-accent bg-ink-well' : 'border-ink-border bg-white hover:bg-ink-well'}`}>
              <input type="checkbox" className={dialogCheckbox} checked={on} onChange={() => onToggle(o.id)} />
              <span className="min-w-0 break-words">
                <span className="font-medium text-ink-charcoal">{o.id}</span>
                {o.hint && <span className="block text-xs text-ink-muted">{o.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Số bản cần chụp của một khung. */
function CopyStepper({ value, name, onChange }: { value: number; name: string; onChange: (n: number) => void }) {
  const btn = 'grid size-11 place-items-center text-ink-charcoal hover:bg-ink-well disabled:text-slate-400 md:size-9';
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className="text-xs text-ink-muted max-sm:sr-only" aria-hidden="true">Số lượng</span>
      <span className="flex overflow-hidden rounded-lg border border-slate-400 bg-white">
        <button type="button" aria-label={`Bớt 1 bản ${name}`} disabled={value <= 1} onClick={() => onChange(value - 1)} className={btn}><Minus size={14} weight="bold" aria-hidden="true" /></button>
        <input
          type="text"
          inputMode="numeric"
          aria-label={`Số lượng ${name}`}
          value={value}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(Math.min(MAX_COPIES, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)))}
          className="w-10 border-x border-slate-400 text-center text-sm font-semibold tabular-nums text-ink-charcoal"
        />
        <button type="button" aria-label={`Thêm 1 bản ${name}`} disabled={value >= MAX_COPIES} onClick={() => onChange(value + 1)} className={btn}><Plus size={14} weight="bold" aria-hidden="true" /></button>
      </span>
    </span>
  );
}

/** Đề nghị Phòng Bảng chụp gấp: mã, mùa, màu, công nghệ, rồi khung theo TLKT. */
export const AdHocModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { addSupportRequest, demands, kehoachAssignments, requests, supportRequests } = useKhungBan();
  const [search, setSearch] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [code, setCode] = useState('');
  const [tlkt, setTlkt] = useState<KehoachKhungResponse | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [seasonPick, setSeasonPick] = useState<string>();
  const [colorPicks, setColorPicks] = useState<string[]>([]);
  const [techPicks, setTechPicks] = useState<string[]>([]);
  const [picked, setPicked] = useState<Record<string, Record<number, number>>>({}); // bộ khung -> vị trí khung -> số lượng;
  const [manual, setManual] = useState(false);
  const [manualTech, setManualTech] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualCount, setManualCount] = useState('1');
  const [manualSpare, setManualSpare] = useState('0');
  const [manualSeason, setManualSeason] = useState('');
  const [manualColor, setManualColor] = useState('');
  const [neededDate, setNeededDate] = useState(TODAY);
  const [neededTime, setNeededTime] = useState('');
  const [reason, setReason] = useState(SUPPORT_REASONS[0]);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);

  const styles = useMemo<StyleOption[]>(() => {
    const map = new Map<string, StyleOption>();
    for (const d of demands) {
      if (d.orderCancelled) continue;
      const day = d.productionDate || d.neededDate || ''; // ngày cần của lệnh API lùi 1 ngày, phiếu chụp thì theo ngày lên máy
      const s = map.get(styleKey(d.styleCode)) ?? { code: d.styleCode.trim(), customer: d.customer.split(' · ')[0], techs: [], day: '' };
      getMachineTechnologies(d.machine).forEach((t) => { if (!s.techs.includes(t)) s.techs.push(t); });
      if (day >= TODAY && (s.day < TODAY || day < s.day)) s.day = day;
      else if (s.day < TODAY && day > s.day) s.day = day;
      map.set(styleKey(d.styleCode), s);
    }
    // Mã sắp cần lên trước, mã đã qua ngày xuống dưới (gần nhất trước).
    return [...map.values()].sort((a, b) => Number(a.day < TODAY) - Number(b.day < TODAY) || (a.day < TODAY ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)) || a.code.localeCompare(b.code));
  }, [demands]);
  const q = styleKey(search);
  const suggestions = styles.filter((s) => !q || [s.code, s.customer, ...s.techs].some((t) => styleKey(t).includes(q)));

  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    fetchKhungByRef(code, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setTlkt(data); })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(e instanceof Error && e.name !== 'AbortError' ? e.message : 'API Kế hoạch chưa trả lời.');
      });
    return () => controller.abort();
  }, [code, attempt]);

  const chooseCode = (next: string) => {
    setCode(next.trim());
    setTlkt(null); setError(''); setSeasonPick(undefined); setColorPicks([]); setTechPicks([]); setPicked({}); setManual(false); setListOpen(false); setTried(false);
  };

  const customer = styles.find((s) => styleKey(s.code) === styleKey(code))?.customer ?? tlkt?.items[0]?.customer ?? 'Nội bộ';
  const running = kehoachAssignments.filter((a) => styleKey(a.ref) === styleKey(code) && a.day >= TODAY);
  const seasons = tlkt ? seasonsOf(tlkt) : [];
  const season = seasons.length === 1 ? seasons[0] : seasonPick;
  const inSeason = running.filter((a) => styleKey(a.season) === styleKey(season ?? ''));
  const allColors = tlkt && season ? colorsOf(tlkt, season) : [];
  const colors = allColors.length === 1 ? allColors : colorPicks;
  const sets = tlkt && season ? colors.flatMap((c) => tlktFrameSets(tlkt, season, c)) : [];
  const allTechs = FACTORY_TECH_LABELS.filter((t) => sets.some((s) => s.technology === t));
  const techs = allTechs.length === 1 ? allTechs : techPicks.filter((t) => allTechs.includes(t));
  const shownSets = sets.filter((s) => techs.includes(s.technology));
  const colorName = (c: string) => running.flatMap((a) => a.models ?? []).find((m) => styleKey(m.model) === styleKey(c) && m.name)?.name ?? undefined;
  const noFrames = Boolean(tlkt) && (seasons.length === 0 || (Boolean(season) && colors.length > 0 && sets.length === 0));

  const mainCount = Number(manualCount);
  const spareCount = Number(manualSpare);
  const count = mainCount + spareCount;
  const items: SupportItem[] = !manual
    ? shownSets.map((s) => withCopies(s, picked[setId(s)] ?? {})).filter((s) => s.picked.length)
    : manualTech && manualName.trim() && [mainCount, spareCount].every((n) => Number.isInteger(n) && n >= 0) && count > 0 && count <= 50
      ? [{
          technology: manualTech, frameCode: manualName.trim(), sizes: [], color: manualColor.trim(), print: manualName.trim(),
          keys: Array.from({ length: count }, (_, i) => `TAY:${i + 1}/${count}`),
          labels: Array.from({ length: count }, (_, i) => i < mainCount
            ? `${manualName.trim()}${mainCount > 1 ? ` · Khung ${i + 1}/${mainCount}` : ''}`
            : `${manualName.trim()} · Khung dự phòng${spareCount > 1 ? ` ${i - mainCount + 1}/${spareCount}` : ''}`),
          picked: Array.from({ length: count }, (_, i) => i),
        }]
      : [];
  const draft: SupportDraft = { styleCode: code, customer, season: manual ? manualSeason.trim() : season ?? '', items, neededDate, neededTime, reason, note: note.trim() || undefined };
  const total = supportFrames(draft);
  const notInPlan = new Set(setsNotInPlan(draft, requests).map(setId));
  const problem = code && manual && !items.length ? 'Nhập công nghệ, tên khung và số khung (tổng 1 đến 50).' : supportProblem(draft, supportRequests, getVietnamNow());

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const dropPicks = (gone: (s: SupportItem) => boolean) => setPicked((prev) => {
    const next = { ...prev };
    sets.filter(gone).forEach((s) => delete next[setId(s)]);
    return next;
  });
  const setFrames = (s: SupportItem, qty: Record<number, number>) => setPicked((prev) => ({ ...prev, [setId(s)]: qty }));

  return (
    <Dialog
      width="lg"
      title="Báo in khẩn"
      subtitle="Phòng Bảng nhận đề nghị và trả lời có kịp hay không."
      onClose={onClose}
      footer={
        <>
          {tried && problem && <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2.5 text-sm font-medium text-red-900">{problem}</p>}
          <button type="button" onClick={onClose} className={dialogBtn.secondary}>Hủy</button>
          <button type="submit" form="adhoc-form" className={`${dialogBtn.danger} flex-1 sm:flex-none`}>
            {total > 0 ? `Gửi đề nghị ${total} khung` : 'Gửi đề nghị'}
          </button>
        </>
      }
    >
      <form
        id="adhoc-form"
        noValidate
        className="space-y-5 px-4 pb-5 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (problem) return;
          addSupportRequest(draft);
          onClose();
        }}
      >
        <section>
          {code ? (
            <>
              <h3 className="mb-1.5 text-sm font-medium text-ink-charcoal">Mã hàng</h3>
              <div className="flex min-h-14 items-center gap-3 rounded-lg border-2 border-ink-accent px-3.5 py-1.5">
                <span className="min-w-0 flex-1 break-words">
                  <span className="block text-base font-semibold text-ink-charcoal">{code}</span>
                  <span className="block text-xs text-ink-muted">{customer}</span>
                </span>
                <button type="button" onClick={() => chooseCode('')} className={dialogBtn.link}>Đổi mã</button>
              </div>
            </>
          ) : (
            <>
              <label className={field}>Mã hàng
                <input
                  type="search"
                  value={search}
                  autoComplete="off"
                  onFocus={() => setListOpen(true)}
                  onClick={() => setListOpen(true)}
                  onChange={(e) => { setSearch(e.target.value); setListOpen(true); }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (search.trim()) chooseCode(styles.find((s) => styleKey(s.code) === q)?.code ?? search);
                  }}
                  placeholder="Nhấn để chọn, hoặc gõ mã, khách hàng"
                  className={`${dialogInput} mt-1.5`}
                />
              </label>
              {listOpen && (
                <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-ink-border">
                  {suggestions.map((s) => (
                    <button
                      key={s.code}
                      type="button"
                      onClick={() => chooseCode(s.code)}
                      className="flex min-h-12 w-full items-center gap-3 border-b border-ink-border px-3.5 py-1.5 text-left text-sm last:border-b-0 hover:bg-ink-well"
                    >
                      <span className="min-w-0 flex-1 break-words">
                        <span className="font-semibold text-ink-charcoal">{s.code}</span>
                        <span className="block text-xs text-ink-muted">{s.customer}, {s.techs.join(', ')}</span>
                      </span>
                      {s.day && <span className="shrink-0 text-xs tabular-nums text-ink-muted">Cần {formatVnDateShort(s.day)}</span>}
                    </button>
                  ))}
                  {q && !styles.some((s) => styleKey(s.code) === q) && (
                    <button type="button" onClick={() => chooseCode(search)} className="flex min-h-12 w-full items-center px-3.5 text-left text-sm font-medium text-ink-charcoal hover:bg-ink-well">
                      Tra mã {search.trim()} trong TLKT
                    </button>
                  )}
                  {!q && styles.length === 0 && <p className="px-3.5 py-3 text-sm text-ink-muted">Chưa có mã trong kế hoạch. Gõ mã cần báo.</p>}
                </div>
              )}
            </>
          )}
        </section>

        {code && !manual && (
          <>
            {!tlkt && !error && <p role="status" className="rounded-lg bg-ink-well px-3 py-2.5 text-sm text-ink-charcoal">Đang tra TLKT mã {code}. Lần đầu có thể mất khoảng 15 giây.</p>}
            {(error || noFrames) && (
              <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
                <p>{error || `TLKT chưa có khung cho mã ${code}${season ? ` mùa ${season}` : ''}${colors.length ? ` màu ${colors.join(', ')}` : ''}.`}</p>
                {error && <button type="button" onClick={() => { setError(''); setAttempt((n) => n + 1); }} className={`${dialogBtn.link} mr-4`}>Tra lại</button>}
              </div>
            )}
            {seasons.length > 0 && (
              <DialogChoices
                legend="Mùa"
                options={seasons}
                labels={Object.fromEntries(seasons.map((s) => [s, `${s}${running.some((a) => styleKey(a.season) === styleKey(s)) ? ', đang có lệnh in' : ''}`]))}
                value={season}
                onChange={(s) => { if (s === season) return; setSeasonPick(s); setColorPicks([]); setTechPicks([]); setPicked({}); }}
              />
            )}
            {allColors.length > 0 && (
              <MultiChoices
                legend="Màu"
                options={allColors.map((c) => ({ id: c, hint: colorName(c) }))}
                value={colors}
                onToggle={(c) => { if (allColors.length === 1) return; setColorPicks((l) => toggle(l, c)); dropPicks((s) => s.color === c); }}
              />
            )}
            {allTechs.length > 0 && (
              <MultiChoices
                legend="Công nghệ"
                options={allTechs.map((t) => ({ id: t, hint: inSeason.some((a) => getMachineTechnology(a.machine || a.technologyLabel) === t) ? 'Đang có lệnh in' : undefined }))}
                value={techs}
                onToggle={(t) => { if (allTechs.length === 1) return; setTechPicks((l) => toggle(l, t)); dropPicks((s) => s.technology === t); }}
              />
            )}
            {shownSets.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-sm font-medium text-ink-charcoal">Khung cần chụp</h3>
                {shownSets.map((s) => {
                  const qty = picked[setId(s)] ?? {};
                  const on = Object.keys(qty).length;
                  const mains = s.labels.flatMap((l, i) => (isSpareFrame(l) ? [] : [i]));
                  const spares = s.labels.flatMap((l, i) => (isSpareFrame(l) ? [i] : []));
                  const all = mains.every((i) => qty[i]);
                  const split = frameSplitText(s.labels);
                  const shots = Object.values(qty).reduce((n, q) => n + q, 0);
                  const size = formatKehoachSizeSummary(undefined, s.sizes);
                  return (
                    <div key={setId(s)} className="overflow-hidden rounded-lg border border-ink-border">
                      <label className="flex min-h-13 cursor-pointer items-center gap-3 border-b border-ink-border bg-ink-paper px-3.5 py-2">
                        <input
                          type="checkbox"
                          className={dialogCheckbox}
                          checked={all}
                          ref={(el) => { if (el) el.indeterminate = on > 0 && !all; }}
                          onChange={() => setFrames(s, all ? {} : { ...qty, ...Object.fromEntries(mains.map((i) => [i, qty[i] ?? 1])) })}
                        />
                        <span className="min-w-0 flex-1 break-words text-sm">
                          <span className="font-semibold text-ink-charcoal">{s.technology}, {s.frameCode || 'chưa có mã khung'}</span>
                          <span className="block text-xs text-ink-muted">{[size && `Size ${size}`, colors.length > 1 && `màu ${s.color}`, s.print].filter(Boolean).join(', ')}</span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-ink-muted">{on}/{s.keys.length} khung{shots > on && `, chụp ${shots}`}{split && <span className="block text-right">{split}</span>}</span>
                      </label>
                      {notInPlan.has(setId(s)) && <div className="border-b border-ink-border p-2"><NotInPlanNote>Kiểm tra lại mùa, màu, công nghệ và mã khung trước khi gửi.</NotInPlanNote></div>}
                      {[...mains, ...spares].map((i) => (
                        <React.Fragment key={s.keys[i]}>
                        {i === spares[0] && <p className="border-b border-ink-border bg-ink-paper px-3.5 py-2 text-xs text-ink-muted"><strong className="font-semibold text-ink-charcoal">Khung dự phòng</strong>, chỉ tích khi cần chụp thêm</p>}
                        <div className={`flex items-center gap-2 border-b border-ink-border pr-3.5 last:border-b-0 ${qty[i] ? 'bg-ink-well' : 'hover:bg-ink-paper'}`}>
                          <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 pl-3.5">
                            <input
                              type="checkbox"
                              className={dialogCheckbox}
                              checked={Boolean(qty[i])}
                              onChange={() => { const { [i]: was, ...rest } = qty; setFrames(s, was ? rest : { ...qty, [i]: 1 }); }}
                            />
                            <FrameLabel label={s.labels[i]} />
                          </label>
                          {qty[i] > 0 && <CopyStepper value={qty[i]} name={`khung ${i + 1}`} onChange={(n) => setFrames(s, { ...qty, [i]: n })} />}
                        </div>
                        </React.Fragment>
                      ))}
                    </div>
                  );
                })}
              </section>
            )}
            <button type="button" onClick={() => setManual(true)} className={dialogBtn.link}>Không thấy khung cần chụp? Nhập tay</button>
          </>
        )}

        {code && manual && (
          <section>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={field}>Công nghệ
                <select value={manualTech} onChange={(e) => setManualTech(e.target.value)} className={`${dialogInput} mt-1.5`}>
                  <option value="">Chọn công nghệ</option>
                  {FACTORY_TECH_LABELS.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className={field}>Mã khung hoặc tên khung
                <input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="Vd: 249B_G4_YULEX" className={`${dialogInput} mt-1.5`} />
              </label>
              <label className={field}>Mùa (không bắt buộc)
                <input value={manualSeason} onChange={(e) => setManualSeason(e.target.value)} placeholder="Vd: FW26" className={`${dialogInput} mt-1.5`} />
              </label>
              <label className={field}>Màu (không bắt buộc)
                <input value={manualColor} onChange={(e) => setManualColor(e.target.value)} className={`${dialogInput} mt-1.5`} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={field}>Khung chính
                  <input type="number" inputMode="numeric" min={0} max={50} value={manualCount} onChange={(e) => setManualCount(e.target.value)} className={`${dialogInput} mt-1.5 tabular-nums`} />
                </label>
                <label className={field}>Khung dự phòng
                  <input type="number" inputMode="numeric" min={0} max={50} value={manualSpare} onChange={(e) => setManualSpare(e.target.value)} className={`${dialogInput} mt-1.5 tabular-nums`} />
                </label>
              </div>
            </div>
            {notInPlan.size > 0 && <div className="mt-3"><NotInPlanNote>Kiểm tra lại mùa, màu, công nghệ và mã khung trước khi gửi.</NotInPlanNote></div>}
            <button type="button" onClick={() => setManual(false)} className={dialogBtn.link}>Chọn theo TLKT</button>
          </section>
        )}

        {code && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className={field}>Ngày cần
                <input type="date" min={TODAY} value={neededDate} onChange={(e) => setNeededDate(e.target.value)} className={`${dialogInput} mt-1.5`} />
              </label>
              <label className={field}>Giờ cần
                <input type="time" value={neededTime} onChange={(e) => setNeededTime(e.target.value)} className={`${dialogInput} mt-1.5`} />
              </label>
            </div>
            <div>
              <DialogChoices legend="Lý do" options={SUPPORT_REASONS} value={reason} onChange={setReason} />
              {(isDamagedFrameText(reason) || isDamagedFrameText(note)) && <p role="status" className="mt-2 text-xs text-ink-muted">Gửi xong, app tạo phiếu hủy cho khung hỏng để chờ duyệt.</p>}
            </div>
            <label className={field}>Ghi chú (không bắt buộc)
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vd: máy OV18M chờ khung từ 13 giờ" className={`${dialogInput} mt-1.5`} />
            </label>
          </>
        )}
      </form>
    </Dialog>
  );
};
