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
  CheckSquare,
  Square,
  FunnelSimple,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import {
  FACTORY_MACHINE_GROUPS,
  FACTORY_TECH_LABELS,
  formatVnDateFull,
  getFrameSizesForTech,
  getMachineTechnologies,
  TODAY,
} from '../data/seedData';
import { upcomingFrameCheck } from '../utils/demandScope';
import { FeatureIcon } from './FeatureIcon';
import { PageHeader } from './PageHeader';
import { MachineFilterBar, matchesMachineSelection } from './MachineFilterBar';
import { FrameShortageAlert } from '../types/khungban';
import { getPermissions } from '../auth/permissions';

interface ShortageCandidate {
  key: string;
  disposalId?: string;
  styleCode: string;
  customer: string;
  artworkCode: string;
  groupSize: string;
  colorLayer: string;
  machineTech: string;
  frameSize: string; // rỗng: kho không ghi kích thước
  framesCount: number;
  lastRunDate: string;
  monthsInactive: number;
  matchScore: number; // 2 = exact tech + size, 1 = same tech, 0 = other
  sourceLabel: string;
}

export const DisposalView: React.FC = () => {
  const {
    currentRole,
    demands,
    disposals,
    shortageAlerts,
    reportFrameShortageToPlanner,
    approveNgDisposal,
    decideOkDisposal,
    executeDisposalByWarehouse,
    approveShortageProposal,
    resolveShortageAlert,
    kehoachAssignments,
    nextWeekAssignments,
  } = useKhungBan();

  const [activeAlertId, setActiveAlertId] = useState<string | null>(null);
  const [selectedCandidateKeys, setSelectedCandidateKeys] = useState<Record<string, boolean>>({});
  const [proposalFeedback, setProposalFeedback] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);

  const techOptions = Array.from(
    new Set([
      ...FACTORY_TECH_LABELS,
      ...demands.flatMap((d) => getMachineTechnologies(d.machine)).filter((t) => t !== 'Chưa gán máy'),
    ])
  );

  const getTechOptionLabel = (tech: string) => {
    const group = FACTORY_MACHINE_GROUPS.find((g) => g.label === tech);
    return group ? `${group.label} (${group.machines.join(', ')})` : tech;
  };

  const defaultSize = (tech: string) => {
    const list = getFrameSizesForTech(tech);
    return list.includes('60x80 cm') ? '60x80 cm' : list[0] ?? '';
  };

  const [reqRows, setReqRows] = useState<
    Array<{ id: string; machineTech: string; frameSize: string; quantityNeeded: number }>
  >(() => [{ id: 'row-1', machineTech: '', frameSize: defaultSize(techOptions[0] || 'MTĐ'), quantityNeeded: 10 }]);

  const addReqRow = () => {
    const usedTechs = new Set(reqRows.map((r) => r.machineTech || techOptions[0] || 'MTĐ'));
    const nextTech = techOptions.find((t) => !usedTechs.has(t)) || techOptions[0] || 'MTĐ';
    setReqRows((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${prev.length + 1}`, machineTech: nextTech, frameSize: defaultSize(nextTech), quantityNeeded: 5 },
    ]);
  };

  const updateReqRow = (
    id: string,
    patch: Partial<{ machineTech: string; frameSize: string; quantityNeeded: number }>
  ) => {
    setReqRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeReqRow = (id: string) => {
    setReqRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const [keepUntilMap, setKeepUntilMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [viewFilter, setViewFilter] = useState<'ALL' | 'NG' | 'AUTO_OK' | 'READY_TO_STRIP'>('ALL');
  const [techFilter, setTechFilter] = useState<string>('ALL');
  const [machineFilter, setMachineFilter] = useState<string>('ALL');

  const perms = getPermissions(currentRole);
  const canCreate = perms.canCreateDisposal;
  const canApproveNG = perms.canApproveNgDisposal;
  const canApproveOK = perms.canApproveOkDisposal;
  const canExecute = perms.canExecuteDisposal;

  const openShortageAlerts = shortageAlerts.filter((a) => a.status === 'OPEN');

  const buildShortageCandidates = (alert: FrameShortageAlert): ShortageCandidate[] => {
    const targetTech = alert.machineTech.toLowerCase();
    const targetSize = alert.frameSize.toLowerCase();
    const list: ShortageCandidate[] = [];
    const isUpcoming = upcomingFrameCheck(demands, [...kehoachAssignments, ...nextWeekAssignments], TODAY);

    // 1. Existing pending OK disposals without open POs
    for (const d of disposals) {
      if (d.status !== 'CHO_DUYET_OK' || d.openPOs.length > 0 || isUpcoming(d.styleCode, d.groupSize)) continue;
      const dTech = d.machineTech || 'Chưa phân loại';
      const dSize = d.frameSize || '';
      const techMatch = dTech.toLowerCase().includes(targetTech) || targetTech.includes(dTech.toLowerCase());
      const sizeMatch = dSize.toLowerCase() === targetSize;
      list.push({
        key: `DISP:${d.id}`,
        disposalId: d.id,
        styleCode: d.styleCode,
        customer: d.customer,
        artworkCode: d.artworkCode,
        groupSize: d.groupSize,
        colorLayer: d.colorLayer,
        machineTech: dTech,
        frameSize: dSize,
        framesCount: d.framesCount ?? 1,
        lastRunDate: d.lastRunDate,
        monthsInactive: d.monthsInactive ?? 3,
        matchScore: techMatch && sizeMatch ? 2 : techMatch ? 1 : 0,
        sourceLabel: 'Kho khung OK quá 3T',
      });
    }

    // 2. Existing warehouse frames from demands (matched by printing technology)
    for (const dm of demands) {
      const techs = getMachineTechnologies(dm.machine);
      const techMatch = techs.some((t) => t.toLowerCase() === targetTech || t.toLowerCase().includes(targetTech));
      for (const gs of dm.groupSizes) {
        if (gs.inspectionStatus !== 'DU_KHUNG' || isUpcoming(dm.styleCode, gs.groupSize)) continue;
        const alreadyInDisposals = disposals.some(
          (d) => d.styleCode === dm.styleCode && d.groupSize === gs.groupSize && d.status !== 'TU_CHOI_GIU_KHUNG'
        );
        if (alreadyInDisposals) continue;
        const framesCount = Math.max(1, gs.framesRequired || gs.colorLayers.length || 1);
        list.push({
          key: `WH:${dm.id}:${gs.id}`,
          styleCode: dm.styleCode,
          customer: dm.customer,
          artworkCode: dm.artworkCode,
          groupSize: gs.groupSize,
          colorLayer: gs.colorLayers.slice(0, 3).join(', ') || `${framesCount} khung`,
          machineTech: techMatch ? alert.machineTech : techs[0],
          frameSize: '',
          framesCount,
          lastRunDate: dm.productionDate || 'Lưu kho',
          monthsInactive: 3,
          matchScore: techMatch ? 1 : 0,
          sourceLabel: 'Kho khung hiện có',
        });
      }
    }

    return list.sort(
      (a, b) =>
        b.matchScore - a.matchScore ||
        b.monthsInactive - a.monthsInactive ||
        a.lastRunDate.localeCompare(b.lastRunDate)
    );
  };

  const openShortageShortlist = (alert: FrameShortageAlert) => {
    const candidates = buildShortageCandidates(alert);
    const remaining = Math.max(1, alert.quantityNeeded - alert.approvedFrames);
    const preselected: Record<string, boolean> = {};
    let acc = 0;
    for (const c of candidates) {
      if (acc >= remaining || c.matchScore === 0) break; // đã xếp khớp trước: phần còn lại là công nghệ khác
      preselected[c.key] = true;
      acc += c.framesCount;
    }
    setActiveAlertId(alert.id);
    setSelectedCandidateKeys(preselected);
    setProposalFeedback(null);
  };

  const autoSuggestedOkList = disposals.filter(
    (d) => d.condition === 'OK' && d.autoSuggested && d.status === 'CHO_DUYET_OK'
  );
  const disposalTechCountMap = disposals.reduce((map, d) => {
    getMachineTechnologies(d.machineTech).forEach((tech) => {
      if (tech !== 'Chưa gán máy') map.set(tech, (map.get(tech) ?? 0) + 1);
    });
    return map;
  }, new Map<string, number>());

  const filteredDisposals = disposals.filter((d) => {
    if (viewFilter === 'NG' && d.condition !== 'NG') return false;
    if (viewFilter === 'AUTO_OK' && d.condition !== 'OK') return false;
    if (viewFilter === 'READY_TO_STRIP' && d.status !== 'DA_DUYET_CHO_HUY') return false;
    if (!matchesMachineSelection(d.machineTech, techFilter, machineFilter)) return false;
    return true;
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    let totalFrames = 0;
    const summaryParts: string[] = [];
    for (const row of reqRows) {
      const chosenTech = row.machineTech || techOptions[0] || 'MTĐ';
      const qty = Math.max(1, Math.round(row.quantityNeeded) || 1);
      totalFrames += qty;
      summaryParts.push(`${qty} khung ${chosenTech} (${row.frameSize})`);
      reportFrameShortageToPlanner({
        machineTech: chosenTech,
        frameSize: row.frameSize,
        quantityNeeded: qty,
      });
    }
    setProposalFeedback(
      `Đã gửi đề nghị hủy ${totalFrames} khung (${summaryParts.join(', ')}) sang Phòng Kế hoạch để chọn khung trong kho.`
    );
    setReqRows([{ id: `row-${Date.now()}`, machineTech: techOptions[0] || 'MTĐ', frameSize: defaultSize(techOptions[0] || 'MTĐ'), quantityNeeded: 10 }]);
    setShowCreate(false);
  };

  const statusBadge = (status: (typeof disposals)[number]['status']) => {
    switch (status) {
      case 'CHO_DUYET_NG':
        return <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950">Chờ TT căng khung duyệt (NG)</span>;
      case 'CHO_DUYET_OK':
        return <span className="rounded-lg bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">Chờ Kế hoạch xác nhận reorder (OK)</span>;
      case 'DA_DUYET_CHO_HUY':
        return <span className="rounded-lg bg-ink-accent-soft px-2 py-0.5 text-xs font-medium text-ink-accent">Đã duyệt - chờ gỡ bản thu hồi khung</span>;
      case 'DA_HUY':
        return (
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
            <Recycle size={14} weight="bold" aria-hidden="true" /> Đã gỡ bản (thu hồi khung nhôm)
          </span>
        );
      case 'TU_CHOI_GIU_KHUNG':
        return (
          <span className="inline-flex items-center gap-1 rounded-lg bg-ink-well px-2 py-0.5 text-xs font-medium text-slate-800">
            <ShieldCheck size={14} weight="fill" aria-hidden="true" /> Từ chối hủy - giữ khung
          </span>
        );
    }
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <PageHeader icon="disposal" title="Duyệt hủy khung">
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-ink-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-ink-accent-hover"
          >
            <Plus size={18} weight="bold" aria-hidden="true" />
            Lập đề nghị hủy khung
          </button>
        )}
      </PageHeader>

      {/* Active Frame Shortage Alerts from Screen Room -> Planner Auto-Shortlist */}
      {openShortageAlerts.length > 0 && (
        <section className="space-y-3 rounded-xl border border-red-300 bg-red-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
              <WarningOctagon size={18} weight="fill" className="text-red-600 shrink-0" aria-hidden="true" />
              Phòng bản báo thiếu khung ({openShortageAlerts.length} yêu cầu đang mở)
            </div>
            <span className="text-xs font-medium text-red-800">
              Kế hoạch lọc kho khung theo đúng công nghệ &amp; kích thước để đề xuất hủy đủ số lượng
            </span>
          </div>

          {proposalFeedback && (
            <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
              {proposalFeedback}
            </div>
          )}

          <div className="space-y-3">
            {openShortageAlerts.map((alert) => {
              const remaining = Math.max(0, alert.quantityNeeded - alert.approvedFrames);
              const isOpen = activeAlertId === alert.id;
              const candidates = isOpen ? buildShortageCandidates(alert) : [];
              const selectedList = candidates.filter((c) => Boolean(selectedCandidateKeys[c.key]));
              const selectedFramesTotal = selectedList.reduce((s, c) => s + c.framesCount, 0);

              return (
                <div key={alert.id} className="overflow-hidden rounded-xl border border-red-200 bg-white">
                  <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums text-xs font-medium text-red-700">{alert.id}</span>
                        <span className="rounded-md bg-ink-accent-soft px-2.5 py-0.5 text-xs font-medium text-ink-accent">
                          {alert.machineTech}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2.5 py-0.5 tabular-nums text-xs font-medium text-ink-charcoal">
                          KT: {alert.frameSize}
                        </span>
                        <span className="rounded-md bg-red-100 px-2.5 py-0.5 tabular-nums text-xs font-medium text-red-800">
                          Cần {alert.quantityNeeded} khung (đã duyệt {alert.approvedFrames}/{alert.quantityNeeded})
                        </span>
                      </div>
                      <div className="text-xs text-ink-muted">
                        Báo bởi {alert.reportedBy} lúc {alert.reportedAt}
                        {alert.note ? ` · ${alert.note}` : ''}
                      </div>
                    </div>

                    {canApproveOK && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => (isOpen ? setActiveAlertId(null) : openShortageShortlist(alert))}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-ink-accent px-3.5 py-1.5 text-xs font-medium text-white hover:bg-ink-accent-hover"
                        >
                          <FunnelSimple size={15} weight="bold" aria-hidden="true" />
                          {isOpen ? 'Thu gọn danh sách' : `Lọc kho & đề xuất đủ ${remaining} khung`}
                        </button>
                        <button
                          type="button"
                          onClick={() => resolveShortageAlert(alert.id)}
                          className="inline-flex min-h-9 items-center rounded-lg border border-ink-border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-ink-well"
                        >
                          Đóng
                        </button>
                      </div>
                    )}
                  </div>

                  {isOpen && canApproveOK && (
                    <div className="border-t border-ink-border bg-ink-paper/60 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ink-charcoal">
                          Kho khung đã sắp xếp ưu tiên theo <strong>{alert.machineTech}</strong> · <strong>{alert.frameSize}</strong>:
                          đang chọn{' '}
                          <strong className={`tabular-nums ${selectedFramesTotal >= remaining ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {selectedFramesTotal}/{remaining} khung
                          </strong>
                        </span>
                        <button
                          type="button"
                          disabled={selectedList.length === 0}
                          onClick={() => {
                            approveShortageProposal(alert.id, selectedList);
                            setProposalFeedback(
                              `Đã duyệt & đề xuất hủy ${selectedFramesTotal} khung (${alert.machineTech} · ${alert.frameSize}) gửi Phòng bản gỡ bản thu hồi.`
                            );
                            setActiveAlertId(null);
                          }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-ink-accent px-3.5 py-1.5 text-xs font-medium text-white hover:bg-ink-accent-hover disabled:opacity-45"
                        >
                          <CheckCircle size={15} weight="fill" aria-hidden="true" />
                          Duyệt đề xuất hủy ({selectedFramesTotal} khung)
                        </button>
                      </div>

                      {candidates.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-ink-border bg-white p-4 text-center text-xs text-ink-muted">
                          Chưa tìm thấy khung trống phù hợp trong danh sách hủy/kho hiện tại.
                        </div>
                      ) : (
                        <div className="max-h-64 divide-y divide-ink-border overflow-y-auto rounded-lg border border-ink-border bg-white">
                          {candidates.map((c) => {
                            const checked = Boolean(selectedCandidateKeys[c.key]);
                            return (
                              <button
                                key={c.key}
                                type="button"
                                aria-pressed={checked}
                                onClick={() =>
                                  setSelectedCandidateKeys((prev) => ({
                                    ...prev,
                                    [c.key]: !prev[c.key],
                                  }))
                                }
                                className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs transition-colors ${
                                  checked ? 'bg-emerald-50/70' : 'hover:bg-ink-paper'
                                }`}
                              >
                                {checked ? (
                                  <CheckSquare size={18} weight="fill" className="shrink-0 text-emerald-700" aria-hidden="true" />
                                ) : (
                                  <Square size={18} className="shrink-0 text-ink-muted" aria-hidden="true" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="tabular-nums font-semibold text-ink-charcoal">{c.styleCode}</span>
                                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                                      {c.machineTech} · {c.frameSize || 'chưa rõ kích thước'}
                                    </span>
                                    <span className="rounded-md bg-ink-accent-soft px-2 py-0.5 tabular-nums text-xs font-medium text-ink-accent">
                                      +{c.framesCount} khung
                                    </span>
                                    {c.matchScore === 2 && (
                                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
                                        Khớp công nghệ &amp; KT
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate text-xs text-ink-muted">
                                    {c.customer} · {c.groupSize} · {c.sourceLabel} · Chạy gần nhất: {formatVnDateFull(c.lastRunDate)}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {autoSuggestedOkList.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-400 border-l-2 border-l-amber-600 bg-amber-50 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-amber-950">
            <WarningOctagon size={18} weight="fill" className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              <strong>Gợi ý tự động từ KHSX:</strong> Có{' '}
              <strong className="tabular-nums">{autoSuggestedOkList.length}</strong> bộ khung OK quá 3 tháng không có đơn mới, chờ <strong>Kế hoạch</strong> xác nhận hủy để thu hồi khung nhôm.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewFilter('AUTO_OK')}
            className="shrink-0 rounded-lg bg-ink-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-ink-accent-hover"
          >
            Xem danh sách gợi ý ({autoSuggestedOkList.length})
          </button>
        </div>
      )}

      {/* Filter tabs + P2 Machine Filter */}
      <div className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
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
              className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                viewFilter === tab.id
                  ? 'border-ink-accent bg-ink-accent text-white'
                  : 'border-ink-border bg-white text-slate-700 hover:bg-ink-well'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <MachineFilterBar
          selectedTech={techFilter}
          onSelectTech={setTechFilter}
          selectedMachine={machineFilter}
          onSelectMachine={setMachineFilter}
          countsByTech={disposalTechCountMap}
          className="border-t border-ink-border pt-2.5"
        />
      </div>

      {/* Simple multi-row Create form for Screen Room -> Planner chooses specific frames */}
      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-xl border border-ink-accent/40 bg-white p-4 space-y-3.5 shadow-2xs">
          <div className="flex items-center justify-between border-b border-ink-border pb-2.5">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-ink-charcoal">
                <FeatureIcon name="disposal" size="section" />
                Đề nghị hủy khung gửi Kế hoạch
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Chỉ cần nhập công nghệ khung, kích thước và số lượng cần (có thể thêm nhiều dòng công nghệ) - Kế hoạch sẽ chọn khung cụ thể trong kho để duyệt hủy.
              </p>
            </div>
            <button
              type="button"
              aria-label="Đóng biểu mẫu đề nghị hủy"
              onClick={() => setShowCreate(false)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-ink-well"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5">
            {reqRows.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-1 gap-2.5 rounded-lg border border-ink-border bg-ink-paper/40 p-3 sm:grid-cols-[1fr_1fr_130px_auto] sm:items-end"
              >
                <div>
                  <label htmlFor={`disp-tech-${row.id}`} className="mb-1 block text-xs font-medium text-slate-700">
                    Công nghệ khung {reqRows.length > 1 ? `#${idx + 1}` : ''} *
                  </label>
                  <select
                    id={`disp-tech-${row.id}`}
                    value={row.machineTech || techOptions[0] || 'MTĐ'}
                    onChange={(e) => {
                      const tech = e.target.value;
                      // Đổi công nghệ thì kích thước phải thuộc danh sách của công nghệ đó.
                      updateReqRow(row.id, getFrameSizesForTech(tech).includes(row.frameSize)
                        ? { machineTech: tech }
                        : { machineTech: tech, frameSize: defaultSize(tech) });
                    }}
                    className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-sm font-semibold text-ink-charcoal"
                  >
                    {techOptions.map((tech) => (
                      <option key={tech} value={tech}>
                        {getTechOptionLabel(tech)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`disp-size-${row.id}`} className="mb-1 block text-xs font-medium text-slate-700">
                    Kích thước khung *
                  </label>
                  <select
                    id={`disp-size-${row.id}`}
                    value={row.frameSize}
                    onChange={(e) => updateReqRow(row.id, { frameSize: e.target.value })}
                    className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 tabular-nums text-sm font-semibold text-ink-charcoal"
                  >
                    {getFrameSizesForTech(row.machineTech || techOptions[0] || 'MTĐ').map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`disp-qty-${row.id}`} className="mb-1 block text-xs font-medium text-slate-700">
                    Số lượng *
                  </label>
                  <input
                    id={`disp-qty-${row.id}`}
                    type="number"
                    required
                    min={1}
                    max={200}
                    value={row.quantityNeeded}
                    onChange={(e) =>
                      updateReqRow(row.id, { quantityNeeded: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 tabular-nums text-sm font-semibold text-ink-charcoal"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  {idx === reqRows.length - 1 && (
                    <button
                      type="button"
                      onClick={addReqRow}
                      title="Thêm dòng công nghệ khung khác"
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-ink-accent/40 bg-ink-accent-soft px-3 text-xs font-medium text-ink-accent hover:bg-ink-accent hover:text-white transition-colors"
                    >
                      <Plus size={15} weight="bold" aria-hidden="true" />
                      Thêm
                    </button>
                  )}
                  {reqRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeReqRow(row.id)}
                      aria-label={`Xóa dòng ${idx + 1}`}
                      className="inline-flex h-9 w-10 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50"
                    >
                      <Trash size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-ink-muted">
              Tổng cộng:{' '}
              <strong className="tabular-nums text-ink-accent">
                {reqRows.length} dòng · {reqRows.reduce((s, r) => s + (r.quantityNeeded || 0), 0)} khung
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-ink-border px-4 py-2 text-xs font-medium text-slate-700 hover:bg-ink-well"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="rounded-lg bg-ink-accent px-4 py-2 text-xs font-medium text-white hover:bg-ink-accent-hover"
              >
                Gửi đề nghị hủy ({reqRows.reduce((s, r) => s + (r.quantityNeeded || 0), 0)} khung)
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Disposal Requests */}
      <div className="space-y-3">
        {filteredDisposals.length === 0 && (
          <div className="rounded-lg border border-dashed border-ink-border bg-white p-8 text-center text-sm text-ink-muted">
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
              className={`rounded-lg border bg-white p-4 ${
                isOver24h ? 'border-red-400 bg-red-50/20' : 'border-ink-border'
              }`}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-xs font-medium text-ink-muted">{d.id}</span>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-xs font-medium ${
                        d.condition === 'OK' ? 'bg-amber-100 text-amber-950' : 'bg-red-100 text-red-800'
                      }`}
                    >
                      Khung {d.condition}
                    </span>
                    <span className="tabular-nums text-base font-semibold text-ink-charcoal">{d.styleCode}</span>
                    <span className="text-sm font-semibold text-slate-700">{d.customer}</span>
                    {d.autoSuggested && (
                      <span className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-950">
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
                    Đề nghị bởi <strong className="font-medium text-ink-charcoal">{d.requestedBy}</strong>
                    {d.requestedAt ? <span className="tabular-nums"> · {d.requestedAt}</span> : null}
                  </div>

                  {d.condition === 'OK' && (
                    <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50/70 p-3 text-xs space-y-1">
                      <div className="font-semibold text-amber-950">
                        Thông tin xét reorder 3 tháng tới:
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                          <span className="text-ink-muted">Chạy gần nhất:</span>{' '}
                          <strong className="tabular-nums text-ink-charcoal">{formatVnDateFull(d.lastRunDate)}</strong>
                        </div>
                        <div>
                          <span className="text-ink-muted">PO đang mở:</span>{' '}
                          <strong className={d.openPOs.length > 0 ? 'tabular-nums text-red-700' : 'text-emerald-800'}>
                            {d.openPOs.length > 0 ? d.openPOs.join(', ') : 'Không có'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-ink-muted">Dự báo:</span>{' '}
                          <strong className="text-ink-charcoal">{d.reorderForecast3M}</strong>
                        </div>
                      </div>
                      {isOver24h && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-red-100 px-2 py-1 font-semibold text-red-800">
                          <ClockCountdown size={15} weight="fill" aria-hidden="true" />
                          Đã chờ {d.hoursWaiting} giờ (&gt;24h) - mặc định không hủy cho đến khi Kế hoạch xác nhận.
                        </div>
                      )}
                    </div>
                  )}

                  {d.approvedBy && (
                    <div className="text-xs text-slate-700">
                      <strong>Xác nhận duyệt:</strong> {d.approvalNote} — <strong className="font-medium text-ink-charcoal">{d.approvedBy}</strong>
                      {d.approvedAt ? <span className="tabular-nums text-ink-muted"> · {d.approvedAt}</span> : null}
                    </div>
                  )}
                  {d.executedBy && (
                    <div className="text-xs font-medium text-emerald-900">
                      <strong>Xác nhận gỡ bản &amp; thu hồi khung:</strong> {d.executionNote} — <strong>{d.executedBy}</strong>
                      {d.executedAt ? <span className="tabular-nums"> · {d.executedAt}</span> : null}
                    </div>
                  )}
                </div>

                {/* Action Panel */}
                <div className="w-full min-w-0 shrink-0 lg:w-80">
                  {d.status === 'CHO_DUYET_NG' && (
                    <div className="rounded-lg border border-ink-border bg-ink-paper p-3 space-y-2">
                      <label htmlFor={ngNoteId} className="block text-xs font-medium text-ink-charcoal">
                        Tổ trưởng căng khung duyệt
                      </label>
                      {canApproveNG ? (
                        <>
                          <input
                            id={ngNoteId}
                            type="text"
                            placeholder="Ghi chú xác nhận NG..."
                            value={noteMap[d.id] ?? ''}
                            onChange={(e) => setNoteMap((p) => ({ ...p, [d.id]: e.target.value }))}
                            className="w-full rounded-lg border border-ink-border bg-white px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => approveNgDisposal(d.id, true, noteMap[d.id])}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-red-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-800"
                            >
                              <Trash size={14} weight="bold" aria-hidden="true" /> Duyệt hủy NG
                            </button>
                            <button
                              type="button"
                              onClick={() => approveNgDisposal(d.id, false, noteMap[d.id])}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-ink-border bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-ink-well"
                            >
                              <XCircle size={14} aria-hidden="true" /> Từ chối
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-ink-muted">
                          Cần tài khoản <strong>Tổ trưởng căng khung</strong> để duyệt phiếu NG này.
                        </p>
                      )}
                    </div>
                  )}

                  {d.status === 'CHO_DUYET_OK' && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                      <label htmlFor={okDateId} className="block text-xs font-medium text-amber-950">
                        Kế hoạch xác nhận reorder
                      </label>
                      {canApproveOK ? (
                        <>
                          <input
                            id={okDateId}
                            type="date"
                            value={keepUntilMap[d.id] ?? '2027-01-31'}
                            onChange={(e) => setKeepUntilMap((p) => ({ ...p, [d.id]: e.target.value }))}
                            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 tabular-nums text-xs"
                          />
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => decideOkDisposal(d.id, 'CO_REORDER_GIU', keepUntilMap[d.id])}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-ink-accent px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-ink-accent-hover"
                            >
                              <ShieldCheck size={15} weight="fill" aria-hidden="true" /> Có reorder - giữ khung
                            </button>
                            <button
                              type="button"
                              onClick={() => decideOkDisposal(d.id, 'CHUA_CHAC_GIU_DEN_NGAY', keepUntilMap[d.id])}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs font-medium text-amber-950 transition-colors hover:bg-amber-100"
                            >
                              <ClockCountdown size={15} aria-hidden="true" /> Chưa chắc - giữ đến ngày chọn
                            </button>
                            <button
                              type="button"
                              disabled={d.openPOs.length > 0}
                              onClick={() => decideOkDisposal(d.id, 'KHONG_REORDER_HUY')}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-800 disabled:bg-slate-300 disabled:text-slate-500"
                            >
                              <WarningOctagon size={15} weight="fill" aria-hidden="true" /> Không reorder 3T - đồng ý hủy
                            </button>
                            {d.openPOs.length > 0 && (
                              <span className="text-xs font-medium text-red-700">
                                Mã đang có PO mở ({d.openPOs.join(', ')}) - không thể hủy khung OK.
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-amber-900">
                          Cần tài khoản <strong>Kế hoạch</strong> để xác nhận reorder cho khung OK này.
                        </p>
                      )}
                    </div>
                  )}

                  {d.status === 'DA_DUYET_CHO_HUY' && (
                    <div className="rounded-lg border border-ink-border bg-ink-accent-soft/50 p-3 space-y-2">
                      <div className="text-xs font-medium text-ink-accent">
                        Gỡ bản & thu hồi khung nhôm
                      </div>
                      {canExecute ? (
                        <button
                          type="button"
                          onClick={() => executeDisposalByWarehouse(d.id)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-ink-accent px-3 py-2.5 text-xs font-medium text-white transition-colors hover:bg-ink-accent-hover"
                        >
                          <CheckCircle size={16} weight="fill" aria-hidden="true" />
                          Xác nhận đã gỡ bản & thu hồi khung nhôm
                        </button>
                      ) : (
                        <p className="text-xs text-ink-accent">
                          <strong>Tổ trưởng sản xuất</strong> hoặc <strong>Tổ trưởng phòng căng khung</strong> xác nhận sau khi gỡ bản và thu hồi khung nhôm.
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
