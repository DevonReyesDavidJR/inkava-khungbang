import { useEffect, useMemo, useState } from 'react';
import { addIsoDays, formatVnDateFull, TODAY } from '../data/seedData';
import { fetchKhungCanChup, getPlannedFrames, mapKhungCanChupToPrepRequests, type KhungCanChupResponse } from '../services/kehoachApi';
import { lookupScreenRoomPlans } from '../services/screenRoomPlan';
import { useKhungBan } from '../store/useKhungBanStore';
import type { PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { SCREEN_ROOM_SHOT_MIN_DATE } from '../utils/excelUtils';
import { shortRefKey } from '../utils/screenRoomStatus';
import { getPlannedRequestProgress, plannedFrameState } from '../utils/screenRoomTick';
import { frameShotSummary } from '../utils/shotStatus';

const SHOOT_STATE: Record<string, { label: string; tone: string }> = {
  dat: { label: 'Đã chụp', tone: 'bg-emerald-100 text-emerald-900' },
  chua: { label: 'Chưa chụp', tone: 'bg-amber-100 text-amber-900' },
  mot_phan: { label: 'Đã chụp một phần', tone: 'bg-amber-100 text-amber-900' },
  khong_ap_dung: { label: 'Không cần chụp', tone: 'bg-ink-well text-ink-charcoal' },
};
const COLUMNS = ['Mã khung', 'Công nghệ', 'Mã hàng', 'Khách hàng', 'Lên máy sớm nhất', 'Máy', 'Số khung', 'Sản lượng', 'Tình trạng'];

interface Filters {
  search: string;
  tech: string;
  machine: string;
  onOpen: (ref: string) => void;
}

/** Mã khung 14 ngày tới, tách bản đã chốt và lịch dự kiến. Chỉ để xem, tải riêng vì đồng bộ chung chỉ lấy tuần này. */
export function PlannedFramesPanels({ syncing, ...filters }: Filters & { syncing: boolean }) {
  const [resp, setResp] = useState<KhungCanChupResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { requests } = useKhungBan();
  const [screenRows, setScreenRows] = useState<ScreenRoomPlanRow[]>([]);
  const [screenError, setScreenError] = useState(false);
  const to = addIsoDays(TODAY, 13);

  // Đợi đồng bộ chung xong mới tải, và tải lại sau mỗi lần đồng bộ.
  useEffect(() => {
    if (syncing) return;
    const ctrl = new AbortController();
    fetchKhungCanChup(TODAY, to, ctrl.signal)
      .then((next) => {
        if (ctrl.signal.aborted) return;
        setResp(next);
        setError(null);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Không tải được lịch Kế hoạch.');
      });
    return () => ctrl.abort();
  }, [syncing, to, attempt]);

  // Dòng Phòng Bảng của các mã API còn báo chưa chụp, đọc lại mỗi phút như tự xác nhận phiếu chụp.
  useEffect(() => {
    if (!resp) return;
    const refs = mapKhungCanChupToPrepRequests(resp).pendingRequests
      .flatMap((req) => [req.styleCode, shortRefKey(req.styleCode)])
      .filter((ref): ref is string => Boolean(ref));
    if (!refs.length) return;
    const ctrl = new AbortController();
    const load = () => lookupScreenRoomPlans(refs, ctrl.signal)
      .then((res) => { if (!ctrl.signal.aborted) { setScreenRows(res.rows); setScreenError(false); } })
      .catch(() => { if (!ctrl.signal.aborted) setScreenError(true); });
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { ctrl.abort(); window.clearInterval(timer); };
  }, [resp]);
  const progress = useMemo(
    () => (resp ? getPlannedRequestProgress(resp, requests, screenRows, SCREEN_ROOM_SHOT_MIN_DATE) : new Map<string, PrepRequest>()),
    [resp, requests, screenRows]
  );

  const retry = () => { setError(null); setAttempt((n) => n + 1); };
  const range = `${formatVnDateFull(TODAY)} đến ${formatVnDateFull(to)}`;
  return (
    <>
      <FramesPanel {...filters} resp={resp} progress={progress} screenError={screenError} error={error} onRetry={retry} source="chot" title="Mã khung đã chốt" note={`Lịch đã chốt, ${range}.`} />
      <FramesPanel {...filters} resp={resp} progress={progress} screenError={screenError} error={error} onRetry={retry} source="lich" title="Mã khung chưa chốt (dự kiến)" note={`Lịch dự kiến chưa chốt, ${range}. Máy và giờ còn có thể đổi.`} />
    </>
  );
}

function FramesPanel({ search, tech, machine, onOpen, onRetry, resp, progress, screenError, error, source, title, note }: Filters & {
  resp: KhungCanChupResponse | null;
  progress: Map<string, PrepRequest>;
  screenError: boolean;
  error: string | null;
  onRetry: () => void;
  source: 'chot' | 'lich';
  title: string;
  note: string;
}) {
  const { requests } = useKhungBan();
  const [onlyMissing, setOnlyMissing] = useState(false);
  const data = useMemo(() => (resp ? getPlannedFrames(resp, source) : null), [resp, source]);

  const query = search.trim().toLocaleLowerCase('vi-VN');
  const frames = useMemo(() => (data?.frames ?? []).map((f) => ({ ...f, ...plannedFrameState(f, progress) })), [data, progress]);
  const matched = useMemo(() => frames.filter((f) =>
    (tech === 'ALL' || f.technology === tech) &&
    (machine === 'ALL' || f.machines.includes(machine)) &&
    (!query || [f.frameCode, ...f.refs, ...f.customers, ...f.machines].some((v) => v.toLocaleLowerCase('vi-VN').includes(query)))
  ), [frames, tech, machine, query]);
  const missing = matched.filter((f) => f.state === 'chua' || f.state === 'mot_phan');
  const rows = onlyMissing ? missing : matched;

  return (
    <details open={Boolean(query)} className="rounded-xl border border-ink-border bg-white">
      <summary className="cursor-pointer rounded-xl bg-ink-paper px-4 py-3 text-sm font-semibold text-ink-charcoal">
        {title}{data && ` · ${matched.length} mã khung · ${missing.length} chưa chụp`}
      </summary>
      <div className="space-y-2 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">
            {note} Khung API báo chưa chụp nhưng đã tô xanh trong file Phòng Bảng thì tự xác nhận đã chụp.
            {screenError && ' Chưa đọc được file Phòng Bảng.'}
          </p>
          <label className="inline-flex min-h-9 items-center gap-2 text-xs font-medium text-ink-charcoal">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
            Chỉ hiện khung chưa chụp
          </label>
        </div>
        {error && (
          <p role="status" className="text-xs text-amber-900">
            {error}{data ? ' Danh sách dưới đây lấy từ lần tải trước.' : ''}{' '}
            <button type="button" onClick={onRetry} className="tap-target font-semibold text-ink-cobalt underline underline-offset-2">Tải lại</button>
          </p>
        )}
        {!data ? (
          !error && <p className="text-xs text-ink-muted">Đang tải lịch Kế hoạch...</p>
        ) : !rows.length ? (
          <p className="text-xs text-ink-muted">Không có mã khung nào theo bộ lọc hiện tại.</p>
        ) : (
          <div role="region" aria-label={title} tabIndex={0} className="max-h-96 overflow-auto rounded-lg border border-ink-border">
            <table className="w-full min-w-max text-left text-xs text-ink-charcoal">
              <thead className="sticky top-0 z-10 border-b border-ink-border bg-ink-paper">
                <tr>{COLUMNS.map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-ink-border">
                {rows.map((f) => {
                  const state = SHOOT_STATE[f.state] ?? { label: 'Chưa rõ', tone: 'bg-ink-well text-ink-charcoal' };
                  // Chỗ lệch với kế hoạch trên các phiếu của mã hàng dùng khung này.
                  const sums = f.refs.map((ref) => frameShotSummary(requests, ref, f.technology));
                  const extraCount = sums.reduce((n, x) => n + x.extra.length, 0);
                  const droppedCount = sums.reduce((n, x) => n + x.dropped.length, 0);
                  const drift = [extraCount > 0 && `ngoài KH ${extraCount}`, droppedCount > 0 && `KH bỏ ${droppedCount}`].filter(Boolean).join(' · ');
                  return (
                    <tr key={f.key} className="align-top even:bg-ink-paper/60">
                      <th scope="row" className="px-3 py-2 text-left font-semibold tabular-nums">
                        {f.frameCode}
                        {f.nhomSize.length > 0 && <div className="font-normal text-ink-muted">{f.nhomSize.join(', ')}</div>}
                        {f.sizeUnclear && <div className="font-normal text-amber-900">Lệnh chưa rõ size</div>}
                      </th>
                      <td className="px-3 py-2">{f.technology}</td>
                      <td className="px-3 py-2">
                        <div className="flex max-w-56 flex-wrap gap-x-2 gap-y-3">
                          {f.refs.map((ref) => (
                            <button key={ref} type="button" onClick={() => onOpen(ref)} className="tap-target font-semibold tabular-nums text-ink-cobalt underline underline-offset-2">{ref}</button>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2">{f.customers.join(', ') || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatVnDateFull(f.first.day)}{f.first.start && ` · ${f.first.start}`}</td>
                      <td className="px-3 py-2 font-semibold">{f.machines.join(', ') || 'Chưa có máy'}</td>
                      <td className="px-3 py-2 tabular-nums">{f.soKhung ?? '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{f.pcs.toLocaleString('vi-VN')}</td>
                      <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-md px-2 py-0.5 font-medium ${state.tone}`}>{state.label}</span>{drift && <div className="mt-0.5 whitespace-nowrap font-medium text-amber-900">{drift}</div>}{f.confirmedBy && <div className="mt-0.5 max-w-48 text-ink-muted">{f.confirmedBy}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.refsWithoutCode.length > 0 && (
          <details className="text-xs text-ink-charcoal">
            <summary className="cursor-pointer font-medium">{data.refsWithoutCode.length} mã hàng có lệnh chưa có mã khung</summary>
            <p className="mt-1 tabular-nums text-ink-muted">{data.refsWithoutCode.join(', ')}</p>
          </details>
        )}
      </div>
    </details>
  );
}
