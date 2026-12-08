import React, { useState } from 'react';
import {
  CheckCircle,
  Wrench,
  Warning,
  MagnifyingGlass,
  LockKey,
  LockKeyOpen,
  CalendarPlus,
  ArrowsClockwise,
  CopySimple,
  Prohibit,
  CheckFat,
  Siren,
  CloudArrowDown,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { DemandOrder, GroupSizeDemand } from '../types/khungban';
import { getPermissions } from '../auth/permissions';
import {
  extractMachineFrameEntries,
  fetchKhungByRef,
  KehoachKhungResponse,
  mapKehoachResponseToDemandOrders,
} from '../services/kehoachApi';

export const InspectionView: React.FC = () => {
  const {
    currentRole,
    demands,
    requests,
    markGroupSizeReady,
    submitInspectionNeedPrep,
    confirmFinalReadyAfterPrep,
    importDemandOrdersFromApi,
    simulateKhsxChange,
  } = useKhungBan();

  const [apiRefInput, setApiRefInput] = useState('');
  const [apiSeasonInput, setApiSeasonInput] = useState('');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiResult, setApiResult] = useState<{ data: KehoachKhungResponse; fromCache: boolean } | null>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'UNCHECKED' | 'NEED_PREP' | 'AWAITING_CONFIRM'>('ALL');
  const [activeEditGs, setActiveEditGs] = useState<{ demandId: string; gsId: string } | null>(null);
  const [framesCount, setFramesCount] = useState(1);
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);
  const [neededDate, setNeededDate] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState('');
  const [frameInUseMachine, setFrameInUseMachine] = useState('');
  const [expectedReturnTime, setExpectedReturnTime] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);

  const perms = getPermissions(currentRole);
  const canInspect = perms.canInspectWarehouse;
  const isPlanner = perms.canEditKhsx;

  const handleFetchKhungApi = async (overrideSeason?: string) => {
    if (apiLoading) return;
    const targetRef = apiRefInput.trim();
    const targetSeason = (overrideSeason ?? apiSeasonInput).trim();
    setApiResult(null);
    if (!targetRef) {
      setApiError('Vui lòng nhập mã hàng (REF), ví dụ 349874.');
      return;
    }
    setApiLoading(true);
    setApiError(null);
    try {
      const res = await fetchKhungByRef(targetRef, targetSeason);
      setApiResult(res);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Không kết nối được API kehoach.inkava.com.vn.');
    } finally {
      setApiLoading(false);
    }
  };

  const handleImportApiResult = () => {
    if (apiLoading || !apiResult || apiResult.data.items.length === 0) return;
    const mapped = mapKehoachResponseToDemandOrders(apiResult.data);
    const count = importDemandOrdersFromApi(
      mapped,
      `API kehoach.inkava.com.vn (${apiResult.data.ref} · ${apiResult.data.season})`
    );
    setFeedbackBanner({
      type: 'success',
      text: count > 0
        ? `Đã thêm ${count} mục mới của REF ${apiResult.data.ref} (${apiResult.data.season}) vào Kiểm kho.`
        : `Các mục của REF ${apiResult.data.ref} (${apiResult.data.season}) đã có trong Kiểm kho.`,
    });
    setSearch(apiResult.data.ref);
    setFilterMode('ALL');
  };

  const openPrepPanel = (demand: DemandOrder, gs: GroupSizeDemand) => {
    setActiveEditGs({ demandId: demand.id, gsId: gs.id });
    setFramesCount(gs.framesToPrep > 0 ? gs.framesToPrep : 1);
    setSelectedLayers([]);
    setNeededDate(demand.neededDate);
    setUrgent(false);
    setNote(gs.inspectionNote ?? '');
    setFrameInUseMachine(gs.frameInUseAtMachine ?? '');
    setExpectedReturnTime(gs.expectedReturnTime ?? '');
    setFeedbackBanner(null);
  };

  const toggleLayer = (layer: string) => {
    setSelectedLayers((prev) => {
      const next = prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer];
      if (next.length > 0) setFramesCount(next.length);
      return next;
    });
  };

  const handleSendPrepRequest = (demand: DemandOrder, gs: GroupSizeDemand) => {
    const res = submitInspectionNeedPrep({
      demandId: demand.id,
      gsId: gs.id,
      framesCount,
      selectedLayers,
      neededDate,
      urgent,
      note: note.trim() || undefined,
      frameInUseAtMachine: frameInUseMachine.trim() || undefined,
      expectedReturnTime: expectedReturnTime.trim() || undefined,
    });
    setActiveEditGs(null);
    if (res.duplicateWarning) {
      setFeedbackBanner({
        type: 'warning',
        text: `Đã gửi phiếu ${res.requestId} cho Tổ trưởng canh khung. ${res.duplicateWarning}`,
      });
    } else {
      setFeedbackBanner({
        type: 'success',
        text: `Đã gửi yêu cầu canh ${framesCount} khung (${demand.styleCode} - ${gs.groupSize}) tới Tổ trưởng canh khung (${res.requestId}).`,
      });
    }
  };

  const filteredDemands = demands.filter((d) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      d.styleCode.toLowerCase().includes(q) ||
      d.customer.toLowerCase().includes(q) ||
      d.poNumber.toLowerCase().includes(q) ||
      d.machine.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filterMode === 'UNCHECKED') return d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM');
    if (filterMode === 'NEED_PREP') return d.groupSizes.some((g) => g.inspectionStatus === 'CAN_CANH');
    if (filterMode === 'AWAITING_CONFIRM') return d.groupSizes.some((g) => g.awaitingFinalConfirm);
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-[2px] border border-ink-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">
            Kiểm tra sẵn sàng khung tại kho
          </h1>
          <p className="text-sm text-ink-muted">
            Danh sách khung lấy từ KHSX và TLKT theo từng group size. Kết quả dựa trên kiểm tra thực tế tại kho, không đọc tồn kho hệ thống.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-zinc-700">
            <span>• Độ căng lụa chuẩn (N/cm)</span>
            <span>• Lụa không rách, không chùng</span>
            <span>• Bản không lỗ kim, đúng phiên bản rập</span>
            <span>• Khung nhôm phẳng, dấu canh rõ</span>
          </div>
        </div>
        <img
          src="/assets/frame-inspection.webp"
          alt="Minh họa khung in lụa và đồng hồ đo độ căng lưới"
          className="hidden h-24 w-32 shrink-0 rounded-[2px] border border-ink-border bg-ink-paper object-contain sm:block"
        />
      </div>

      {feedbackBanner && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-[2px] border p-3.5 text-sm ${
            feedbackBanner.type === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-emerald-300 bg-emerald-50 text-emerald-950'
          }`}
        >
          {feedbackBanner.type === 'warning' ? (
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          ) : (
            <CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          )}
          <div className="flex-1 font-medium">{feedbackBanner.text}</div>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="text-xs font-bold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Live API Sync Panel (kehoach.inkava.com.vn) */}
      <section className="rounded-[2px] border border-ink-border bg-white p-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CloudArrowDown size={20} weight="fill" className="shrink-0 text-ink-cobalt" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-ink-charcoal">
                Tra cứu & nạp bộ khung thật từ API Kế hoạch (kehoach.inkava.com.vn)
              </h2>
              <p className="text-xs text-ink-muted">
                Kết nối trực tiếp qua proxy chống CORS + cache 5 phút (tuân thủ giới hạn 30 lượt/phút).
              </p>
            </div>
          </div>
          {apiResult && (
            <span className="shrink-0 rounded-[2px] bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
              Sync #{apiResult.data.syncRun} · {apiResult.data.asOf}
              {apiResult.fromCache ? ' (cache)' : ''}
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFetchKhungApi();
          }}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <div className="flex-1 max-w-xs">
            <label htmlFor="api-ref-input" className="mb-1 block text-xs font-semibold text-zinc-700">
              Mã hàng (REF)
            </label>
            <input
              id="api-ref-input"
              type="text"
              value={apiRefInput}
              disabled={apiLoading}
              onChange={(e) => {
                setApiRefInput(e.target.value);
                setApiResult(null);
                setApiError(null);
              }}
              placeholder="Vd: 349874"
              className="h-10 w-full rounded-[2px] border border-ink-border bg-ink-paper/50 px-3 font-mono text-sm"
            />
          </div>
          <div className="w-full sm:w-36">
            <label htmlFor="api-season-input" className="mb-1 block text-xs font-semibold text-zinc-700">
              Mùa (Season)
            </label>
            <input
              id="api-season-input"
              type="text"
              value={apiSeasonInput}
              disabled={apiLoading}
              onChange={(e) => {
                setApiSeasonInput(e.target.value);
                setApiResult(null);
                setApiError(null);
              }}
              placeholder="Tự chọn nếu bỏ trống"
              className="h-10 w-full rounded-[2px] border border-ink-border bg-ink-paper/50 px-3 font-mono text-sm uppercase"
            />
          </div>
          <button
            type="submit"
            disabled={apiLoading}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[2px] bg-ink-cobalt px-4 text-xs font-bold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-50"
          >
            <ArrowsClockwise size={15} weight="bold" aria-hidden="true" />
            {apiLoading ? 'Đang gọi API...' : 'Tra cứu API'}
          </button>
          {apiResult && apiResult.data.items.length > 0 && (
            <button
              type="button"
              onClick={handleImportApiResult}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[2px] bg-emerald-700 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
            >
              <CheckCircle size={15} weight="fill" aria-hidden="true" />
              Nạp vào Kiểm kho ({apiResult.data.items.length} mã/màu)
            </button>
          )}
        </form>

        {apiError && (
          <div role="alert" className="flex items-center gap-2 rounded-[2px] border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            <Warning size={16} weight="fill" className="shrink-0" aria-hidden="true" />
            {apiError}
          </div>
        )}

        {apiResult && (
          <div className="space-y-2.5 border-t border-ink-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-zinc-700">Mùa có dữ liệu cho {apiResult.data.ref}:</span>
                {apiResult.data.seasonsForRef.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setApiSeasonInput(s);
                      void handleFetchKhungApi(s);
                    }}
                    className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-bold transition-colors ${
                      s === apiResult.data.season
                        ? 'border-ink-cobalt bg-ink-cobalt text-white'
                        : 'border-ink-border bg-ink-paper text-ink-charcoal hover:bg-ink-well'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs text-ink-muted">
                Tìm thấy <strong>{apiResult.data.count}</strong> mã/màu
              </span>
            </div>

            {apiResult.data.items.length === 0 ? (
              <div className="rounded-[2px] bg-ink-paper px-3 py-2 text-xs text-ink-muted">
                Không có dữ liệu khung nào cho REF {apiResult.data.ref} mùa {apiResult.data.season}.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                {apiResult.data.items.map((item) => (
                  <div
                    key={`${item.sku}-${item.printId}`}
                    className="rounded-[2px] border border-ink-border bg-ink-paper/60 p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-ink-charcoal">
                        {item.ref} · {item.color}
                      </span>
                      <span className="rounded-[2px] bg-white border border-ink-border px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt">
                        {item.customer}
                      </span>
                    </div>
                    <div className="text-ink-muted">
                      <strong>{item.print}</strong> ({item.than})
                    </div>
                    {item.sizeGroups.map((sg) => (
                      <div key={sg.groupSizeId} className="rounded-[2px] bg-white border border-ink-border/70 p-2 space-y-1">
                        <div className="font-mono text-[11px] font-bold text-ink-charcoal">
                          Size: {sg.groupSize} ({sg.sizes.length} size)
                        </div>
                        {sg.khung.map((kr) => (
                          <div key={kr.rowId} className="flex flex-wrap gap-1">
                            {extractMachineFrameEntries(kr, apiResult.data.machines).map((entry) => (
                              <span
                                key={entry}
                                className="rounded-[2px] bg-ink-cobalt-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt"
                              >
                                {entry}
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Search & Filter bar */}
      <div className="flex flex-col gap-3 rounded-[2px] border border-ink-border bg-white p-3.5 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="inspection-search" className="sr-only">
            Tìm mã hàng, PO, khách hàng hoặc máy in
          </label>
          <MagnifyingGlass
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            id="inspection-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã hàng, Model, khách hàng, máy..."
            className="w-full rounded-[2px] border border-ink-border bg-ink-paper/50 py-2.5 pl-9 pr-3 text-base sm:text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'ALL', label: 'Tất cả mã' },
            { id: 'UNCHECKED', label: 'Chưa kiểm kho' },
            { id: 'NEED_PREP', label: 'Cần canh khung' },
            { id: 'AWAITING_CONFIRM', label: 'Chờ xác nhận đủ khung' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id as typeof filterMode)}
              className={`min-h-[42px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                filterMode === f.id
                  ? 'border-ink-cobalt bg-ink-cobalt text-white'
                  : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Demand Orders */}
      <div className="space-y-4">
        {filteredDemands.length === 0 && demands.length === 0 && (
          <div className="rounded-[2px] border border-dashed border-ink-border bg-white p-8 text-center space-y-1.5">
            <div className="text-sm font-semibold text-ink-charcoal">
              Chưa có mã hàng nào trong danh sách kiểm kho.
            </div>
            <p className="text-xs text-ink-muted">
              Nhập mã hàng (REF) và mùa ở khung tra cứu API phía trên, bấm <strong>Tra cứu API</strong> rồi <strong>Nạp vào Kiểm kho</strong>.
            </p>
          </div>
        )}
        {filteredDemands.length === 0 && demands.length > 0 && (
          <div className="rounded-[2px] border border-ink-border bg-white p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-ink-charcoal">
              Không tìm thấy mã hàng nào khớp bộ lọc hiện tại.
            </div>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilterMode('ALL');
              }}
              className="rounded-[2px] border border-ink-border bg-ink-paper px-3.5 py-1.5 text-xs font-semibold text-ink-charcoal hover:bg-ink-well"
            >
              Xóa bộ lọc
            </button>
          </div>
        )}
        {filteredDemands.map((demand) => {
          const totalReq = demand.groupSizes.reduce((s, g) => s + g.framesRequired, 0);
          const totalNeedPrep = demand.groupSizes.reduce((s, g) => s + g.framesToPrep, 0);
          return (
            <article
              key={demand.id}
              className={`overflow-hidden rounded-[2px] border bg-white ${
                demand.orderCancelled
                  ? 'border-zinc-300 opacity-75'
                  : demand.artworkChangedWarning
                    ? 'border-amber-500'
                    : 'border-ink-border'
              }`}
            >
              {/* Order Header */}
              <div className="flex flex-col gap-3 border-b border-ink-border bg-ink-paper px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-bold text-ink-charcoal">{demand.styleCode}</span>
                    <span className="rounded-[2px] bg-white border border-ink-border px-2 py-0.5 font-mono text-xs font-semibold text-ink-cobalt">
                      {demand.poNumber}
                    </span>
                    <span className="text-sm font-semibold text-zinc-800">{demand.customer}</span>
                    <span className="rounded-[2px] bg-ink-well px-2 py-0.5 text-xs font-medium text-zinc-800">
                      {demand.machine}
                    </span>
                    {demand.parallelMachines && (
                      <span className="rounded-[2px] bg-purple-100 px-2 py-0.5 text-xs font-bold text-purple-900">
                        Song song 2 máy (×2 bộ)
                      </span>
                    )}
                    {demand.orderCancelled && (
                      <span className="rounded-[2px] bg-red-700 px-2 py-0.5 text-xs font-bold text-white">
                        Đơn hàng đã hủy
                      </span>
                    )}
                    {!demand.artworkLocked && !demand.orderCancelled && (
                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                        <LockKeyOpen size={14} weight="fill" aria-hidden="true" /> Chưa chốt rập/artwork
                      </span>
                    )}
                    {demand.artworkChangedWarning && (
                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">
                        <Warning size={14} weight="fill" aria-hidden="true" /> Đổi phiên bản artwork ({demand.artworkVersion}) - Cần kiểm lại khung cũ
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                    <span>
                      Hình in: <strong className="text-ink-charcoal">{demand.artworkCode}</strong> ({demand.artworkVersion})
                    </span>
                    <span>
                      Lên máy: <strong className="font-mono text-ink-charcoal">{demand.productionDate} {demand.productionTime}</strong>
                    </span>
                    <span>
                      Ngày cần khung: <strong className="font-mono text-ink-cobalt">{demand.neededDate}</strong>
                    </span>
                    <span>
                      Số lượng: <strong className="font-mono text-ink-charcoal">{demand.quantity.toLocaleString('vi-VN')} áo</strong>
                    </span>
                  </div>
                </div>

                <div className="shrink-0 rounded-[2px] border border-ink-border bg-white px-3.5 py-2 text-right">
                  <div className="text-xs text-ink-muted">Tổng bộ khung</div>
                  <div className="font-mono text-sm font-bold text-ink-charcoal tabular-nums">
                    {totalReq} khung{' '}
                    {totalNeedPrep > 0 && (
                      <span className="text-amber-800">({totalNeedPrep} cần canh)</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Planner-only KHSX simulation bar */}
              {isPlanner && !demand.orderCancelled && (
                <div className="flex flex-wrap items-center gap-2 border-b border-ink-border bg-ink-cobalt-soft/50 px-4 py-2 text-xs">
                  <span className="font-semibold text-ink-cobalt">Cập nhật KHSX (Kế hoạch):</span>
                  <button
                    type="button"
                    onClick={() => simulateKhsxChange(demand.id, 'SHIFT_DATE')}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1 font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
                  >
                    <CalendarPlus size={14} aria-hidden="true" /> Dời lịch +2 ngày
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateKhsxChange(demand.id, 'CHANGE_ARTWORK')}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-950 transition-colors hover:bg-amber-50"
                  >
                    <ArrowsClockwise size={14} aria-hidden="true" /> Đổi bản artwork
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateKhsxChange(demand.id, 'TOGGLE_PARALLEL')}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-ink-border bg-white px-2.5 py-1 font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
                  >
                    <CopySimple size={14} aria-hidden="true" /> {demand.parallelMachines ? 'Tắt chạy song song' : 'Chạy song song 2 máy'}
                  </button>
                  {!demand.artworkLocked && (
                    <button
                      type="button"
                      onClick={() => simulateKhsxChange(demand.id, 'LOCK_ARTWORK')}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-emerald-400 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
                    >
                      <LockKey size={14} aria-hidden="true" /> Chốt rập/artwork
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Xác nhận hủy đơn hàng ${demand.styleCode} (${demand.poNumber})? Các yêu cầu chưa canh sẽ được gỡ bỏ, khung đã canh giữ lại chờ duyệt hủy.`)) {
                        simulateKhsxChange(demand.id, 'CANCEL_ORDER');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-700 transition-colors hover:bg-red-50"
                  >
                    <Prohibit size={14} aria-hidden="true" /> Hủy đơn hàng
                  </button>
                </div>
              )}

              {/* Group Size Rows */}
              <div className="divide-y divide-zinc-200/80">
                {demand.groupSizes.map((gs) => {
                  const isEditing = activeEditGs?.demandId === demand.id && activeEditGs?.gsId === gs.id;
                  const noteInputId = `note-${gs.id}`;
                  const machineInputId = `machine-${gs.id}`;
                  const returnInputId = `return-${gs.id}`;
                  const countInputId = `count-${gs.id}`;
                  const dateInputId = `date-${gs.id}`;
                  const partialReq = requests.find(
                    (req) =>
                      req.status !== 'DA_XONG' &&
                      (req.completedFrameIndices?.length ?? 0) > 0 &&
                      (req.demandOrderId
                        ? req.demandOrderId === demand.id && req.groupSizeId === gs.id
                        : req.styleCode === demand.styleCode && req.groupSize === gs.groupSize)
                  );
                  const partialDoneCount = partialReq?.completedFrameIndices?.length ?? 0;

                  return (
                    <div key={gs.id} className="px-4 py-3.5">
                      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-ink-charcoal">{gs.groupSize}</span>
                            <span className="rounded-[2px] bg-ink-well px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800">
                              Cần {gs.framesRequired} khung
                            </span>
                            {gs.inspectionStatus === 'CHUA_KIEM' && (
                              <span className="rounded-[2px] bg-zinc-200 px-2 py-0.5 text-xs font-semibold text-zinc-800">
                                Chưa kiểm tra
                              </span>
                            )}
                            {gs.inspectionStatus === 'DU_KHUNG' && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                                <CheckCircle size={14} weight="fill" aria-hidden="true" /> Đủ khung (OK)
                              </span>
                            )}
                            {gs.inspectionStatus === 'CAN_CANH' && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                                <Wrench size={14} weight="fill" aria-hidden="true" /> Cần canh {gs.framesToPrep} khung
                              </span>
                            )}
                            {partialReq && (
                              <span className="inline-flex items-center gap-1 rounded-[2px] border border-amber-400 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
                                <Warning size={14} weight="fill" className="text-amber-700" aria-hidden="true" />
                                Khung chụp chưa xong ({partialDoneCount}/{partialReq.framesCount}) - chưa xác nhận đủ khung
                              </span>
                            )}
                            {gs.awaitingFinalConfirm && (
                              <span className="rounded-[2px] bg-ink-cobalt px-2 py-0.5 text-xs font-bold text-white">
                                Đã canh xong - chờ kiểm lại
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {gs.colorLayers.map((c) => (
                              <span key={c} className="rounded-[2px] border border-ink-border bg-ink-paper px-2 py-0.5 text-[11px] text-zinc-800">
                                {c}
                              </span>
                            ))}
                          </div>

                          {gs.frameInUseAtMachine && (
                            <div className="text-xs font-medium text-amber-900">
                              Khung đang dùng tại <strong>{gs.frameInUseAtMachine}</strong>
                              {gs.expectedReturnTime ? `, dự kiến trả lúc ${gs.expectedReturnTime}` : ''}
                            </div>
                          )}

                          {gs.inspectionNote && (
                            <div className="text-xs text-ink-muted">
                              Ghi chú ({gs.inspectedAt}, {gs.inspectedBy}): {gs.inspectionNote}
                            </div>
                          )}
                        </div>

                        {/* Action buttons - large touch targets >= 44px for tablet in warehouse */}
                        {!demand.orderCancelled && canInspect && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {gs.awaitingFinalConfirm ? (
                              <button
                                type="button"
                                onClick={() => confirmFinalReadyAfterPrep(demand.id, gs.id)}
                                className="inline-flex min-h-[44px] items-center gap-2 rounded-[2px] bg-emerald-700 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
                              >
                                <CheckFat size={18} weight="fill" aria-hidden="true" />
                                Kiểm thực tế & xác nhận đủ khung
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    markGroupSizeReady(demand.id, gs.id);
                                    setActiveEditGs(null);
                                  }}
                                  className={`inline-flex min-h-[44px] min-w-[126px] items-center justify-center gap-1.5 rounded-[2px] border px-4 py-2 text-sm font-bold transition-colors ${
                                    gs.inspectionStatus === 'DU_KHUNG'
                                      ? 'border-emerald-700 bg-emerald-700 text-white'
                                      : 'border-emerald-400 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                                  }`}
                                >
                                  <CheckCircle size={18} weight="bold" aria-hidden="true" />
                                  Đủ khung
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openPrepPanel(demand, gs)}
                                  className={`inline-flex min-h-[44px] min-w-[156px] items-center justify-center gap-1.5 rounded-[2px] border px-4 py-2 text-sm font-bold transition-colors ${
                                    isEditing
                                      ? 'border-ink-cobalt bg-ink-cobalt text-white'
                                      : 'border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100'
                                  }`}
                                >
                                  <Wrench size={18} weight="bold" aria-hidden="true" />
                                  Cần canh khung
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Inline Need-Prep Form */}
                      {isEditing && (
                        <div className="mt-3.5 rounded-[2px] border-2 border-ink-cobalt/40 bg-ink-cobalt-soft/45 p-4 space-y-3.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-ink-charcoal">
                              Báo thiếu / khung không đạt - gửi thẳng Tổ canh khung
                            </h4>
                            <button
                              type="button"
                              onClick={() => setActiveEditGs(null)}
                              className="text-xs font-semibold text-ink-muted hover:text-ink-charcoal"
                            >
                              Đóng
                            </button>
                          </div>

                          <div>
                            <div className="mb-1.5 text-xs font-semibold text-zinc-700">
                              Chọn màu / lớp in thiếu hoặc hư (tự cộng số khung):
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {gs.colorLayers.map((layer) => {
                                const active = selectedLayers.includes(layer);
                                return (
                                  <button
                                    key={layer}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => toggleLayer(layer)}
                                    className={`min-h-[42px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                      active
                                        ? 'border-ink-cobalt bg-ink-cobalt text-white'
                                        : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                                    }`}
                                  >
                                    {layer}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label htmlFor={countInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Số khung cần canh *
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-label="Giảm số khung"
                                  onClick={() => setFramesCount((c) => Math.max(1, c - 1))}
                                  className="flex h-11 w-11 items-center justify-center rounded-[2px] border border-ink-border bg-white text-lg font-bold text-ink-charcoal hover:bg-ink-well"
                                >
                                  −
                                </button>
                                <input
                                  id={countInputId}
                                  type="number"
                                  min={1}
                                  max={gs.framesRequired * 2}
                                  value={framesCount}
                                  onChange={(e) => setFramesCount(Math.max(1, Number(e.target.value)))}
                                  className="h-11 w-20 rounded-[2px] border border-ink-border bg-white text-center font-mono text-base font-bold"
                                />
                                <button
                                  type="button"
                                  aria-label="Tăng số khung"
                                  onClick={() => setFramesCount((c) => c + 1)}
                                  className="flex h-11 w-11 items-center justify-center rounded-[2px] border border-ink-border bg-white text-lg font-bold text-ink-charcoal hover:bg-ink-well"
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div>
                              <label htmlFor={dateInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Ngày cần khung (gợi ý D-1) *
                              </label>
                              <input
                                id={dateInputId}
                                type="date"
                                value={neededDate}
                                onChange={(e) => setNeededDate(e.target.value)}
                                className="h-11 w-full rounded-[2px] border border-ink-border bg-white px-3 font-mono text-sm"
                              />
                            </div>

                            <div className="flex items-end">
                              <label className="flex h-11 w-full items-center justify-between rounded-[2px] border border-red-300 bg-white px-3 text-xs font-bold text-red-800">
                                <span className="inline-flex items-center gap-1.5">
                                  <Siren size={16} weight="fill" className="text-red-700" aria-hidden="true" />
                                  Khẩn - Máy đang chờ
                                </span>
                                <input
                                  type="checkbox"
                                  checked={urgent}
                                  onChange={(e) => setUrgent(e.target.checked)}
                                  className="h-5 w-5 accent-red-700"
                                />
                              </label>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label htmlFor={noteInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                Ghi chú / Lý do (tùy chọn)
                              </label>
                              <input
                                id={noteInputId}
                                type="text"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder='Ví dụ: Thiếu màu 3 trắng lót, khung bị rách góc'
                                className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label htmlFor={machineInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                  Đang ở máy khác
                                </label>
                                <input
                                  id={machineInputId}
                                  type="text"
                                  value={frameInUseMachine}
                                  onChange={(e) => setFrameInUseMachine(e.target.value)}
                                  placeholder="Ví dụ: OVAL 18M L1"
                                  className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                                />
                              </div>
                              <div>
                                <label htmlFor={returnInputId} className="mb-1 block text-xs font-semibold text-zinc-700">
                                  Giờ dự kiến trả
                                </label>
                                <input
                                  id={returnInputId}
                                  type="text"
                                  value={expectedReturnTime}
                                  onChange={(e) => setExpectedReturnTime(e.target.value)}
                                  placeholder="Ví dụ: 17:00"
                                  className="w-full rounded-[2px] border border-ink-border bg-white px-3 py-2 text-base sm:text-sm"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveEditGs(null)}
                              className="min-h-[44px] rounded-[2px] border border-ink-border bg-white px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-ink-well"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendPrepRequest(demand, gs)}
                              className="min-h-[44px] rounded-[2px] bg-ink-cobalt px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-ink-cobalt-hover"
                            >
                              Gửi yêu cầu canh ({framesCount} khung)
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
