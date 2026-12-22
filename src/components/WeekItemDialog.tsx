import { useId, useMemo, useRef } from 'react';
import { CaretRight, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../motion/motionTokens';
import { formatVnDateShort } from '../data/seedData';
import { RegisterFramePicker } from './RegisterFramePicker';
import type { ColorShot, ShotStatus } from '../utils/screenRoomStatus';

export interface WeekGroup {
  nhom: string;           // nhóm size, ví dụ "36->48"
  sizes: string[];
  frames: number;         // tổng số khung đã biết của nhóm
  unknownPrints: number;  // số hình in API chưa ghi số khung
  prints: string[];
}

interface WeekFrame {
  code: string;
  soKhung: number;
  groups: WeekGroup[];
}

/** Một bộ khung theo màu: mỗi màu một TLKT (hình in) nên số khung khác nhau. */
export interface WeekColorSet {
  printId: number | null;
  print: string;
  colors: string[];
  codes: { code: string; nhom: string; soKhung: number | null; unknownPrints?: number }[];
  frames: number;
  unknownCodes: number;
  /** Số khung lấy từ TLKT hình in gộp cùng màu (/khung?ref) vì lệnh trỏ vào hình in lẻ chưa có TLKT. */
  framesFromTlkt?: boolean;
  season?: string;
  techKey?: string;
  days: string[];
  machines: string[];
  /** Trạng thái theo file Phòng Bảng cho từng màu (điền khi đã đọc file). */
  shots: ({ color: string } & ColorShot)[];
}

export interface WeekItem {
  key: string;
  ref: string;
  customer: string;
  seasons: string[];
  tech: string;
  frames: number;
  frameList: WeekFrame[];
  groupTotals: WeekGroup[];
  groupSizes: string[];
  machines: string[];
  need: string | null;
  firstDay: string;
  /** Model và tên đơn (có màu) từ API, mỗi model một dòng. */
  models: { model: string; note?: string | null; name: string | null }[];
  colorSets: WeekColorSet[];
}

const frameText = (g: { frames: number; unknownPrints: number }) =>
  g.frames > 0 ? `${g.frames} khung${g.unknownPrints > 0 ? ' +?' : ''}` : 'chưa rõ';

export function WeekItemDialog({ item, status, onClose, onOpenFullList }: {
  item: WeekItem;
  status: ShotStatus;
  onClose: () => void;
  onOpenFullList: (ref: string) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef, onClose);
  const knownTotal = useMemo(() => item.groupTotals.reduce((sum, g) => sum + g.frames, 0), [item.groupTotals]);
  const badge =
    status === 'done' ? <span className="rounded-md bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-900">Đã chụp</span>
    : status === 'missing' ? <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">Chưa chụp</span>
    : <span className="rounded-md bg-ink-well px-2 py-1 text-xs text-ink-charcoal">Chưa rõ</span>;

  return (
    <div
      className="ink-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-modal-in flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-ink-border bg-white shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-start gap-3 border-b border-ink-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="break-all tabular-nums text-base font-semibold text-ink-charcoal">{item.ref}</h2>
            <p className="text-xs text-ink-muted">
              {item.customer} · {item.tech}
              {item.seasons.length > 0 ? ` · Mùa ${item.seasons.join(', ')}` : ''}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {badge}
              <span className="text-xs text-ink-charcoal">
                Cần {item.need ? `ngày ${formatVnDateShort(item.need)}` : `(chưa có, lên máy ${formatVnDateShort(item.firstDay)})`}
              </span>
            </div>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose} className="-mr-1 grid size-11 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-ink-well hover:text-ink-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto px-4 py-3 text-sm text-ink-charcoal">
          <RegisterFramePicker refCode={item.ref} readOnly />
          {item.colorSets.length > 0 && (
            <section aria-labelledby={`${titleId}-colors`}>
              <h3 id={`${titleId}-colors`} className="text-xs font-medium text-ink-muted">Theo màu (mỗi màu một TLKT, số khung riêng)</h3>
              <ul className="mt-1.5 space-y-2">
                {item.colorSets.map((s) => (
                  <li key={s.printId ?? s.print} className="rounded-xl border border-ink-border px-3 py-2">
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 break-words tabular-nums text-sm font-semibold">{s.colors.join(', ') || 'Chưa có màu'}</span>
                      <span className="shrink-0 text-xs font-medium tabular-nums">
                        {s.frames > 0 ? `${s.frames} khung${s.unknownCodes > 0 ? ' +?' : ''}` : 'chưa rõ'} <span className="font-normal text-ink-muted">{s.framesFromTlkt ? 'theo TLKT hình in gộp' : 'theo API'}</span>
                      </span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      Hình in {s.print}{s.printId != null ? ` (#${s.printId})` : ''} · lên máy {s.days.map((d) => formatVnDateShort(d)).join(', ')}{s.machines.length > 0 ? ` · ${s.machines.join(', ')}` : ''}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-xs">
                      {s.codes.map((c) => (
                        <li key={c.code} className="flex justify-between gap-2">
                          <span className="min-w-0 break-words"><span className="tabular-nums">{c.code}</span> · {c.nhom}</span>
                          <span className="shrink-0 tabular-nums">{c.soKhung ? `${c.soKhung} khung` : 'chưa rõ'}</span>
                        </li>
                      ))}
                    </ul>
                    {s.shots.map((sh) => (
                      <div key={sh.color} className="mt-1.5 rounded-lg bg-ink-well px-2.5 py-1.5 text-xs">
                        <p className="font-semibold">
                          Phòng Bảng · <span className="tabular-nums">{sh.color}</span>:{' '}
                          {sh.status === 'done' ? <span className="text-emerald-800">đã chụp</span>
                            : sh.status === 'missing' ? <span className="text-amber-900">chưa chụp đủ</span>
                            : <span className="font-normal text-ink-muted">file không có dòng ghi màu này</span>}
                        </p>
                        {sh.rows.length > 0 && (
                          <ul className="mt-0.5 space-y-0.5">
                            {sh.rows.map((row, idx) => (
                              <li key={idx} className="flex justify-between gap-2">
                                <span className="min-w-0 break-words">{row.groupSize || 'Chưa ghi nhóm size'}{row.frames ? ` · ${row.frames} khung` : ''}</span>
                                <span className={`shrink-0 ${row.done ? 'text-emerald-800' : 'text-amber-900'}`}>
                                  {row.done ? `Đã chụp${row.shotDate ? ` ${formatVnDateShort(row.shotDate)}` : ''}` : 'Chưa'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby={`${titleId}-total`}>
            <h3 id={`${titleId}-total`} className="flex items-baseline justify-between text-xs font-medium text-ink-muted">
              <span>Khung cần chụp theo nhóm size</span>
              <span className="tabular-nums text-ink-charcoal">
                Tổng {item.frames > 0 ? item.frames : knownTotal > 0 ? knownTotal : '?'} khung
              </span>
            </h3>
            {item.groupTotals.length === 0 ? (
              <p className="mt-1 text-xs text-ink-muted">API chưa có nhóm size cho mã này.</p>
            ) : (
              <ul className="mt-1.5 divide-y divide-ink-border rounded-xl border border-ink-border">
                {item.groupTotals.map((g) => (
                  <li key={g.nhom} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold">{g.nhom}</p>
                      {g.sizes.length > 0 && <p className="break-words text-xs text-ink-muted">Size {g.sizes.join(', ')}</p>}
                      {g.prints.length > 0 && <p className="break-words text-xs text-ink-muted">Hình in {g.prints.join(', ')}</p>}
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums">{frameText(g)}</p>
                  </li>
                ))}
              </ul>
            )}
            {item.frames > 0 && knownTotal > item.frames && (
              <p className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                Các nhóm size dùng chung khung nên không cộng dồn: số khung thực chụp cho mã này là {item.frames} (cộng từng nhóm ra {knownTotal}).
              </p>
            )}
            <p className="mt-1.5 text-xs text-ink-muted">Mỗi màu (TLKT) một bộ khung; cùng màu chạy nhiều máy hoặc nhiều ngày chỉ chụp một bộ. Khung rập do Tổ trưởng căng khung chọn trong hộp Kiểm & duyệt khung.</p>
          </section>

          {item.frameList.length > 0 && (
            <section aria-labelledby={`${titleId}-frames`}>
              <h3 id={`${titleId}-frames`} className="text-xs font-medium text-ink-muted">Chi tiết theo mã khung</h3>
              <ul className="mt-1.5 space-y-2">
                {item.frameList.map((f) => (
                  <li key={f.code} className="rounded-xl bg-ink-well px-3 py-2">
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="break-all tabular-nums text-xs font-medium">{f.code}</span>
                      <span className="shrink-0 text-xs font-medium tabular-nums">{f.soKhung > 0 ? `${f.soKhung} khung` : 'chưa rõ số khung'}</span>
                    </p>
                    {f.groups.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs">
                        {f.groups.map((g) => (
                          <li key={g.nhom} className="flex justify-between gap-2">
                            <span className="min-w-0 break-words">{g.nhom}{g.prints.length > 0 ? ` · ${g.prints.join(', ')}` : ''}</span>
                            <span className="shrink-0 tabular-nums">{frameText(g)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {item.models.length > 0 && (
            <section>
              <h3 className="text-xs font-medium text-ink-muted">Màu/Model</h3>
              <ul className="mt-0.5 space-y-0.5">
                {item.models.map((m) => (
                  <li key={m.model} className="flex gap-2">
                    <span className="shrink-0 font-semibold tabular-nums">{m.model}</span>
                    {(m.name || m.note) && (
                      <span className="min-w-0 text-ink-charcoal">{[m.name, m.note].filter(Boolean).join(' · ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3 className="text-xs font-medium text-ink-muted">Lên máy</h3>
            <p className="mt-0.5">{formatVnDateShort(item.firstDay)} · {item.machines.join(', ') || 'chưa có máy'}</p>
          </section>
        </div>

        <footer className="border-t border-ink-border px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => onOpenFullList(item.ref)}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-ink-border text-sm font-semibold text-ink-accent hover:bg-ink-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent"
          >
            Xem danh sách khung đầy đủ <CaretRight size={14} aria-hidden="true" />
          </button>
        </footer>
      </div>
    </div>
  );
}
