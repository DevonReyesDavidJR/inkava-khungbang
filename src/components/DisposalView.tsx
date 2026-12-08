import React, { useState } from 'react';
import {
  Trash,
  ShieldCheck,
  WarningOctagon,
  CheckCircle,
  ClockCountdown,
  Plus,
  X,
  Recycle,
  XCircle,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { FrameCondition } from '../types/khungban';
import { getPermissions } from '../auth/permissions';

export const DisposalView: React.FC = () => {
  const {
    currentRole,
    disposals,
    createDisposalRequest,
    approveNgDisposal,
    decideOkDisposal,
    executeDisposalByWarehouse,
  } = useKhungBan();

  const [showCreate, setShowCreate] = useState(false);
  const [styleCode, setStyleCode] = useState('');
  const [customer, setCustomer] = useState('');
  const [artworkCode, setArtworkCode] = useState('');
  const [groupSize, setGroupSize] = useState('');
  const [colorLayer, setColorLayer] = useState('');
  const [condition, setCondition] = useState<FrameCondition>('NG');
  const [reason, setReason] = useState('');

  const [keepUntilMap, setKeepUntilMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [viewFilter, setViewFilter] = useState<'ALL' | 'NG' | 'AUTO_OK' | 'READY_TO_STRIP'>('ALL');

  const perms = getPermissions(currentRole);
  const canCreate = perms.canCreateDisposal;
  const canApproveNG = perms.canApproveNgDisposal;
  const canApproveOK = perms.canApproveOkDisposal;
  const canExecute = perms.canExecuteDisposal;

  const autoSuggestedOkList = disposals.filter(
    (d) => d.condition === 'OK' && d.autoSuggested && d.status === 'CHO_DUYET_OK'
  );
  const filteredDisposals = disposals.filter((d) => {
    if (viewFilter === 'NG') return d.condition === 'NG';
    if (viewFilter === 'AUTO_OK') return d.condition === 'OK';
    if (viewFilter === 'READY_TO_STRIP') return d.status === 'DA_DUYET_CHO_HUY';
    return true;
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!styleCode.trim() || !reason.trim()) return;
    createDisposalRequest({
      styleCode: styleCode.trim(),
      customer: customer.trim(),
      artworkCode: artworkCode.trim(),
      groupSize: groupSize.trim(),
      colorLayer: colorLayer.trim(),
      condition,
      reason: reason.trim(),
    });
    setReason('');
    setShowCreate(false);
  };

  const statusBadge = (status: (typeof disposals)[number]['status']) => {
    switch (status) {
      case 'CHO_DUYET_NG':
        return <span className="rounded-[2px] bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">Chờ TT canh khung duyệt (NG)</span>;
      case 'CHO_DUYET_OK':
        return <span className="rounded-[2px] bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">Chờ Kế hoạch xác nhận reorder (OK)</span>;
      case 'DA_DUYET_CHO_HUY':
        return <span className="rounded-[2px] bg-ink-cobalt-soft px-2 py-0.5 text-xs font-bold text-ink-cobalt">Đã duyệt - chờ gỡ bản thu hồi khung</span>;
      case 'DA_HUY':
        return (
          <span className="inline-flex items-center gap-1 rounded-[2px] bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
            <Recycle size={14} weight="bold" aria-hidden="true" /> Đã gỡ bản (thu hồi khung nhôm)
          </span>
        );
      case 'TU_CHOI_GIU_KHUNG':
        return (
          <span className="inline-flex items-center gap-1 rounded-[2px] bg-ink-well px-2 py-0.5 text-xs font-bold text-zinc-800">
            <ShieldCheck size={14} weight="fill" aria-hidden="true" /> Từ chối hủy - giữ khung
          </span>
        );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-[2px] border border-ink-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <img
            src="/assets/frame-recovery.svg"
            alt="Biểu tượng gỡ bản và thu hồi khung nhôm tái sử dụng"
            className="hidden h-14 w-14 shrink-0 rounded-[2px] border border-ink-border bg-white p-1 object-contain sm:block"
          />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">
              Đề nghị & duyệt hủy khung
            </h1>
            <p className="mt-0.5 text-sm text-ink-muted">
              Hủy khung là gỡ bản để dùng lại khung nhôm. Khung NG do Tổ trưởng canh khung duyệt; khung OK bắt buộc Kế hoạch xác nhận không reorder trong 3 tháng. Quá hạn 24 giờ mặc định không hủy.
            </p>
          </div>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="shrink-0 inline-flex items-center gap-2 rounded-[2px] bg-ink-cobalt px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-ink-cobalt-hover"
          >
            <Plus size={18} weight="bold" aria-hidden="true" />
            Lập đề nghị hủy khung
          </button>
        )}
      </div>

      {/* Two-branch rule summary */}
      <div className="grid grid-cols-1 divide-y divide-ink-border rounded-[2px] border border-ink-border bg-white md:grid-cols-2 md:divide-x md:divide-y-0">
        <div className="p-4">
          <div className="text-sm font-bold text-ink-charcoal">
            Nhánh 1: Khung NG (Hỏng / Không đạt chất lượng)
          </div>
          <p className="mt-1 text-xs text-ink-muted leading-relaxed">
            <strong>Tổ trưởng sản xuất</strong> kiểm thực tế và lập đề nghị hủy → <strong>Tổ trưởng phòng canh khung</strong> duyệt NG → Gỡ bản và giữ lại khung nhôm.
          </p>
        </div>
        <div className="bg-amber-50/40 p-4">
          <div className="text-sm font-bold text-amber-950">
            Nhánh 2: Khung OK (Tự động quét quá 3 tháng không chạy)
          </div>
          <p className="mt-1 text-xs text-amber-900 leading-relaxed">
            <strong>Hệ thống tự đối chiếu KHSX</strong> để gợi ý mã quá 3 tháng không có lịch chạy → <strong>Kế hoạch</strong> xác nhận không reorder → Gỡ bản thu hồi khung nhôm. Quá 24h mặc định giữ khung.
          </p>
        </div>
      </div>

      {autoSuggestedOkList.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[2px] border border-amber-400 border-l-2 border-l-amber-600 bg-amber-50 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-amber-950">
            <WarningOctagon size={18} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              <strong>Gợi ý tự động từ KHSX:</strong> Có{' '}
              <strong className="font-mono">{autoSuggestedOkList.length}</strong> bộ khung OK được hệ thống đối chiếu không phát sinh đơn mới trong 3 tháng - sẵn sàng để <strong>Kế hoạch</strong> rà soát xác nhận hủy thu hồi khung nhôm.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewFilter('AUTO_OK')}
            className="shrink-0 rounded-[2px] bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
          >
            Xem danh sách gợi ý ({autoSuggestedOkList.length})
          </button>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'ALL', label: `Tất cả (${disposals.length})` },
          { id: 'NG', label: `Khung NG - Hỏng (${disposals.filter((d) => d.condition === 'NG').length})` },
          { id: 'AUTO_OK', label: `Gợi ý hủy OK 3 tháng (${disposals.filter((d) => d.condition === 'OK').length})` },
          { id: 'READY_TO_STRIP', label: `Chờ gỡ bản (${disposals.filter((d) => d.status === 'DA_DUYET_CHO_HUY').length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setViewFilter(tab.id as typeof viewFilter)}
            className={`min-h-[38px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewFilter === tab.id
                ? 'border-ink-cobalt bg-ink-cobalt text-white'
                : 'border-ink-border bg-white text-zinc-700 hover:bg-ink-well'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Create form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-[2px] border-2 border-ink-cobalt/40 bg-white p-4 space-y-3.5">
          <div className="flex items-center justify-between border-b border-ink-border pb-2">
            <h2 className="text-sm font-bold text-ink-charcoal">Lập phiếu đề nghị hủy khung (gỡ bản)</h2>
            <button
              type="button"
              aria-label="Đóng biểu mẫu đề nghị hủy"
              onClick={() => setShowCreate(false)}
              className="rounded-[2px] p-1 text-zinc-600 hover:bg-ink-well"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="disp-style" className="mb-1 block text-xs font-semibold text-zinc-700">
                Mã hàng *
              </label>
              <input
                id="disp-style"
                type="text"
                required
                value={styleCode}
                onChange={(e) => setStyleCode(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 font-mono text-base sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="disp-customer" className="mb-1 block text-xs font-semibold text-zinc-700">
                Khách hàng *
              </label>
              <input
                id="disp-customer"
                type="text"
                required
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
            <div>
              <span className="mb-1 block text-xs font-semibold text-zinc-700">Tình trạng thực tế *</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={condition === 'NG'}
                  onClick={() => setCondition('NG')}
                  className={`rounded-[2px] border py-2 text-xs font-bold transition-colors ${
                    condition === 'NG' ? 'border-red-700 bg-red-700 text-white' : 'border-ink-border bg-white text-zinc-700'
                  }`}
                >
                  Khung NG (Hỏng)
                </button>
                <button
                  type="button"
                  aria-pressed={condition === 'OK'}
                  onClick={() => setCondition('OK')}
                  className={`rounded-[2px] border py-2 text-xs font-bold transition-colors ${
                    condition === 'OK' ? 'border-amber-700 bg-amber-700 text-white' : 'border-ink-border bg-white text-zinc-700'
                  }`}
                >
                  Khung OK (Còn tốt)
                </button>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="disp-art" className="mb-1 block text-xs font-semibold text-zinc-700">
                Hình in
              </label>
              <input
                id="disp-art"
                type="text"
                value={artworkCode}
                onChange={(e) => setArtworkCode(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="disp-gs" className="mb-1 block text-xs font-semibold text-zinc-700">
                Group size
              </label>
              <input
                id="disp-gs"
                type="text"
                value={groupSize}
                onChange={(e) => setGroupSize(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
            <div>
              <label htmlFor="disp-layer" className="mb-1 block text-xs font-semibold text-zinc-700">
                Màu / Lớp in
              </label>
              <input
                id="disp-layer"
                type="text"
                value={colorLayer}
                onChange={(e) => setColorLayer(e.target.value)}
                className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="disp-reason" className="mb-1 block text-xs font-semibold text-zinc-700">
              Lý do đề nghị hủy *
            </label>
            <input
              id="disp-reason"
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Mô tả tình trạng khung (rách lụa, tụt độ căng, hết mùa cần thu hồi khung nhôm...)"
              className="w-full rounded-[2px] border border-ink-border px-3 py-2 text-base sm:text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-[2px] border border-ink-border px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-ink-well"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-[2px] bg-ink-cobalt px-4 py-2 text-xs font-bold text-white hover:bg-ink-cobalt-hover"
            >
              Gửi đề nghị duyệt hủy
            </button>
          </div>
        </form>
      )}

      {/* Disposal Requests */}
      <div className="space-y-3">
        {filteredDisposals.length === 0 && (
          <div className="rounded-[2px] border border-dashed border-ink-border bg-white p-8 text-center text-sm text-ink-muted">
            Chưa có đề nghị hủy khung nào.
          </div>
        )}
        {filteredDisposals.map((d) => {
          const isOver24h = d.status === 'CHO_DUYET_OK' && (d.hoursWaiting ?? 0) >= 24;
          const ngNoteId = `ng-note-${d.id}`;
          const okDateId = `ok-date-${d.id}`;

          return (
            <article
              key={d.id}
              className={`rounded-[2px] border bg-white p-4 ${
                isOver24h ? 'border-red-400 bg-red-50/20' : 'border-ink-border'
              }`}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-ink-muted">{d.id}</span>
                    <span
                      className={`rounded-[2px] px-2 py-0.5 text-xs font-bold ${
                        d.condition === 'OK' ? 'bg-amber-100 text-amber-950' : 'bg-red-100 text-red-800'
                      }`}
                    >
                      Khung {d.condition}
                    </span>
                    <span className="font-mono text-base font-bold text-ink-charcoal">{d.styleCode}</span>
                    <span className="text-sm font-semibold text-zinc-700">{d.customer}</span>
                    {d.autoSuggested && (
                      <span className="rounded-[2px] border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-950">
                        {d.monthsInactive && d.monthsInactive >= 3
                          ? `Gợi ý hủy (${d.monthsInactive} tháng không chạy)`
                          : 'Hệ thống đối chiếu KHSX'}
                      </span>
                    )}
                    {statusBadge(d.status)}
                  </div>

                  <div className="text-xs text-ink-muted">
                    {d.artworkCode} - <strong className="text-ink-charcoal">{d.groupSize}</strong>, {d.colorLayer}
                  </div>
                  <div className="text-sm text-ink-charcoal">
                    <strong>Lý do:</strong> {d.reason}
                  </div>
                  <div className="text-xs text-ink-muted">
                    Đề nghị bởi {d.requestedBy} ({d.requestedAt})
                  </div>

                  {d.condition === 'OK' && (
                    <div className="mt-2 rounded-[2px] border border-amber-300 bg-amber-50/70 p-3 text-xs space-y-1">
                      <div className="font-bold text-amber-950">
                        Thông tin xét reorder 3 tháng tới:
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                          <span className="text-ink-muted">Chạy gần nhất:</span>{' '}
                          <strong className="font-mono text-ink-charcoal">{d.lastRunDate}</strong>
                        </div>
                        <div>
                          <span className="text-ink-muted">PO đang mở:</span>{' '}
                          <strong className={d.openPOs.length > 0 ? 'font-mono text-red-700' : 'text-emerald-800'}>
                            {d.openPOs.length > 0 ? d.openPOs.join(', ') : 'Không có'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-ink-muted">Dự báo:</span>{' '}
                          <strong className="text-ink-charcoal">{d.reorderForecast3M}</strong>
                        </div>
                      </div>
                      {isOver24h && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-[2px] bg-red-100 px-2 py-1 font-bold text-red-800">
                          <ClockCountdown size={15} weight="fill" aria-hidden="true" />
                          Đã chờ {d.hoursWaiting} giờ (&gt;24h) - mặc định không hủy cho đến khi Kế hoạch xác nhận.
                        </div>
                      )}
                    </div>
                  )}

                  {d.approvedBy && (
                    <div className="text-xs text-zinc-700">
                      <strong>Quyết định duyệt:</strong> {d.approvalNote} - <em>{d.approvedBy} ({d.approvedAt})</em>
                    </div>
                  )}
                  {d.executedBy && (
                    <div className="text-xs font-medium text-emerald-900">
                      <strong>Đã gỡ bản & thu hồi khung:</strong> {d.executionNote} - <em>{d.executedBy} ({d.executedAt})</em>
                    </div>
                  )}
                </div>

                {/* Action Panel */}
                <div className="shrink-0 lg:w-80">
                  {d.status === 'CHO_DUYET_NG' && (
                    <div className="rounded-[2px] border border-ink-border bg-ink-paper p-3 space-y-2">
                      <label htmlFor={ngNoteId} className="block text-xs font-bold text-ink-charcoal">
                        Tổ trưởng canh khung duyệt
                      </label>
                      {canApproveNG ? (
                        <>
                          <input
                            id={ngNoteId}
                            type="text"
                            placeholder="Ghi chú xác nhận NG..."
                            value={noteMap[d.id] ?? ''}
                            onChange={(e) => setNoteMap((p) => ({ ...p, [d.id]: e.target.value }))}
                            className="w-full rounded-[2px] border border-ink-border bg-white px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => approveNgDisposal(d.id, true, noteMap[d.id])}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-[2px] bg-red-700 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-red-800"
                            >
                              <Trash size={14} weight="bold" aria-hidden="true" /> Duyệt hủy NG
                            </button>
                            <button
                              type="button"
                              onClick={() => approveNgDisposal(d.id, false, noteMap[d.id])}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-[2px] border border-ink-border bg-white px-3 py-2 text-xs font-bold text-zinc-700 transition-colors hover:bg-ink-well"
                            >
                              <XCircle size={14} aria-hidden="true" /> Từ chối
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-ink-muted">
                          Chuyển sang vai trò <strong>Tổ trưởng canh khung</strong> để duyệt phiếu NG này.
                        </p>
                      )}
                    </div>
                  )}

                  {d.status === 'CHO_DUYET_OK' && (
                    <div className="rounded-[2px] border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                      <label htmlFor={okDateId} className="block text-xs font-bold text-amber-950">
                        Kế hoạch xác nhận reorder
                      </label>
                      {canApproveOK ? (
                        <>
                          <input
                            id={okDateId}
                            type="date"
                            value={keepUntilMap[d.id] ?? '2027-01-31'}
                            onChange={(e) => setKeepUntilMap((p) => ({ ...p, [d.id]: e.target.value }))}
                            className="w-full rounded-[2px] border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => decideOkDisposal(d.id, 'CO_REORDER_GIU', keepUntilMap[d.id])}
                              className="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-ink-cobalt px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-ink-cobalt-hover"
                            >
                              <ShieldCheck size={15} weight="fill" aria-hidden="true" /> Có reorder - giữ khung
                            </button>
                            <button
                              type="button"
                              onClick={() => decideOkDisposal(d.id, 'CHUA_CHAC_GIU_DEN_NGAY', keepUntilMap[d.id])}
                              className="inline-flex items-center justify-center gap-1.5 rounded-[2px] border border-amber-400 bg-white px-3 py-2 text-xs font-bold text-amber-950 transition-colors hover:bg-amber-100"
                            >
                              <ClockCountdown size={15} aria-hidden="true" /> Chưa chắc - giữ đến ngày chọn
                            </button>
                            <button
                              type="button"
                              disabled={d.openPOs.length > 0}
                              onClick={() => decideOkDisposal(d.id, 'KHONG_REORDER_HUY')}
                              className="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-red-700 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-red-800 disabled:bg-zinc-300 disabled:text-zinc-500"
                            >
                              <WarningOctagon size={15} weight="fill" aria-hidden="true" /> Không reorder 3T - đồng ý hủy
                            </button>
                            {d.openPOs.length > 0 && (
                              <span className="text-[11px] font-semibold text-red-700">
                                Mã đang có PO mở ({d.openPOs.join(', ')}) - không thể hủy khung OK.
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-amber-900">
                          Chuyển sang vai trò <strong>Kế hoạch</strong> để xác nhận reorder cho khung OK này.
                        </p>
                      )}
                    </div>
                  )}

                  {d.status === 'DA_DUYET_CHO_HUY' && (
                    <div className="rounded-[2px] border border-ink-border bg-ink-cobalt-soft/50 p-3 space-y-2">
                      <div className="text-xs font-bold text-ink-cobalt">
                        Thực hiện gỡ bản & thu hồi khung nhôm
                      </div>
                      {canExecute ? (
                        <button
                          type="button"
                          onClick={() => executeDisposalByWarehouse(d.id)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-emerald-700 px-3 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
                        >
                          <CheckCircle size={16} weight="fill" aria-hidden="true" />
                          Xác nhận đã gỡ bản & thu hồi khung nhôm
                        </button>
                      ) : (
                        <p className="text-xs text-ink-cobalt">
                          <strong>Tổ trưởng sản xuất</strong> hoặc <strong>Tổ trưởng phòng canh khung</strong> xác nhận sau khi gỡ bản và thu hồi khung nhôm.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
