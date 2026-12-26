import { CaretDown, ClockCounterClockwise } from '@phosphor-icons/react';
import { formatVnDateFull } from '../data/seedData';
import { backlogSince } from '../utils/backlog';
import type { StyleRequestGroup } from '../utils/scheduleGrouping';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-accent';
const left = (g: { totalFrames: number; doneFrames: number }) => Math.max(0, g.totalFrames - g.doneFrames);
const sumLeft = (groups: StyleRequestGroup[]) => groups.reduce((n, g) => n + left(g), 0);
const groupSince = (g: StyleRequestGroup) => g.requests.map(backlogSince).sort()[0];

/** Hàng tồn chưa chụp: đóng sẵn, bấm để mở; danh sách cuộn bên trong nên không đẩy dài trang. Chia theo ngày bắt đầu tồn. */
export function BacklogMenu({ groups, filtered, today, open, onToggle, canConfirm, onConfirm, onRemove, rowClass }: {
  groups: StyleRequestGroup[]; // đã xếp tồn lâu nhất lên đầu
  filtered: boolean;
  today: string;
  open: boolean;
  onToggle: () => void;
  canConfirm: boolean;
  onConfirm: (g: StyleRequestGroup) => void;
  onRemove: (g: StyleRequestGroup) => void;
  rowClass: (g: StyleRequestGroup) => string;
}) {
  if (groups.length === 0 && !filtered) return null;
  const byDay = new Map<string, StyleRequestGroup[]>();
  for (const g of groups) byDay.set(groupSince(g), [...(byDay.get(groupSince(g)) ?? []), g]);
  const age = (day: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);

  return (
    <section aria-label="Hàng tồn chưa chụp" className="min-w-0 overflow-hidden rounded-xl border border-ink-border bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="backlog-list"
        onClick={onToggle}
        className={`flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left transition-colors hover:bg-ink-paper ${focus} focus-visible:-outline-offset-2`}
      >
        <ClockCounterClockwise size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="text-sm font-semibold text-ink-charcoal">Tồn chưa chụp</span>
        <span className="min-w-0 flex-1 text-xs tabular-nums text-ink-muted">{groups.length} mã, {sumLeft(groups)} khung</span>
        <span className="hidden text-xs text-ink-muted sm:inline">{open ? 'Thu gọn' : 'Xem danh sách'}</span>
        <CaretDown size={14} aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div id="backlog-list" className="border-t border-ink-border">
          <div tabIndex={0} role="group" aria-label="Danh sách hàng tồn" className={`max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain ${focus} focus-visible:-outline-offset-2`}>
            {groups.length === 0 && <p className="px-4 py-6 text-center text-sm text-ink-muted">Không có mã tồn nào khớp bộ lọc.</p>}
            {[...byDay].map(([day, list]) => (
              <div key={day}>
                <h3 className="sticky top-0 z-10 flex items-baseline justify-between gap-3 border-b border-ink-border bg-ink-well px-4 py-2 text-sm font-semibold text-ink-charcoal">
                  <span className="tabular-nums">
                    {age(day) > 0 ? `Tồn từ ${formatVnDateFull(day)}` : `Cần ${formatVnDateFull(day)}`}
                    {age(day) > 0 && <span className="ml-2 text-xs font-normal text-ink-muted">{age(day)} ngày</span>}
                  </span>
                  <span className="shrink-0 text-xs font-normal tabular-nums text-ink-muted">{list.length} mã, {sumLeft(list)} khung</span>
                </h3>
                <ul className="divide-y divide-ink-border border-b border-ink-border">
                  {list.map((g) => {
                    const gone = g.requests.some((r) => r.kehoachGone);
                    // Chỉ một số size bị Kế hoạch bỏ thì ghi rõ size, vì nút Bỏ chỉ bỏ các size đó.
                    const goneSizes = g.sizeVariants.filter((v) => v.requests.some((r) => r.kehoachGone)).map((v) => v.sizeTag);
                    const goneLabel = goneSizes.length && goneSizes.length < g.sizeVariants.length ? ` size ${goneSizes.join(', ')}` : '';
                    return (
                      <li
                        key={g.key}
                        data-style-code={g.styleCode}
                        className={`flex flex-col gap-2 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_auto] sm:items-center sm:gap-4 ${rowClass(g)}`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                            <span className="break-all text-base font-semibold text-ink-charcoal">{g.styleCodes.join(' / ')}</span>
                            <span className="text-xs text-ink-muted">{g.machineTech}</span>
                            {gone && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">Kế hoạch không còn{goneLabel}</span>}
                          </div>
                          {g.sizeVariants.length > 1 ? (
                            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-ink-muted">
                              {g.sizeVariants.map((v) => (
                                <span key={v.frameCode} title={v.frameCode}>
                                  Size <span className="font-medium text-ink-charcoal">{v.sizeTag}</span> còn {left(v)}
                                </span>
                              ))}
                            </p>
                          ) : (
                            <p className="mt-1 break-all font-mono text-xs text-ink-muted">{[...new Set(g.requests.map((r) => r.groupSize))].join(', ')}</p>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-3 sm:contents">
                          <span className="text-sm font-semibold tabular-nums text-ink-charcoal">Còn {left(g)}/{g.totalFrames} khung</span>
                          {canConfirm && (
                            <span className="flex gap-2 sm:justify-self-end">
                              {gone && (
                                <button
                                  type="button"
                                  aria-label={`Bỏ ${g.styleCode}${goneLabel} khỏi tồn`}
                                  onClick={() => onRemove(g)}
                                  className={`min-h-11 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-charcoal hover:bg-ink-well sm:min-h-9 ${focus}`}
                                >
                                  Bỏ
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Xác nhận khung đã chụp mã ${g.styleCode}`}
                                onClick={() => onConfirm(g)}
                                className={`min-h-11 rounded-lg bg-ink-accent px-3.5 text-xs font-medium text-white hover:bg-ink-accent-hover sm:min-h-9 ${focus}`}
                              >
                                Xác nhận
                              </button>
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <p className="px-4 py-2 text-xs text-ink-muted">
            Không tính vào tải trong ngày. Mã Kế hoạch không còn xếp được giữ 1 tháng kể từ ngày cần trên Kế hoạch.
          </p>
        </div>
      )}
    </section>
  );
}
