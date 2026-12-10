import { KehoachWeekByMachine } from './KehoachWeekByMachine';
import { styleKey } from '../utils/demandScope';
import React, { useCallback, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import {
  WarningOctagon,
  ArrowRight,
  CheckCircle,
  Lightning,
  CalendarBlank,
  ClockCountdown,
  ClipboardText,
  ChartBar,
  PlugsConnected,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { buildWeekDays, formatVnDateFull, getMachineTechnologies, ROLES, TODAY } from '../data/seedData';
import { MOTION, useReducedMotion } from '../motion/motionTokens';
import { LOAD_BAR_THRESHOLD_LABEL, TechLoadBar } from './TechLoadBar';
import { getPermissions } from '../auth/permissions';
import { FeatureIcon } from './FeatureIcon';
import { EmptyFrameIllustration } from './ScreenMotif';
import { TodayShootSuggestions } from './TodayShootSuggestions';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';
import type { DisposalRequest, PrepRequest, UserRole } from '../types/khungban';

gsap.registerPlugin(useGSAP);

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
  onOpenAdHoc: () => void;
}

interface KpiCardItem {
  label: string;
  value: React.ReactNode;
  unit?: string;
  meta: React.ReactNode;
  accentClass: string;
  /** Bấm vào thẻ để xem chi tiết từng mã. */
  detailKey?: 'week' | 'unchecked';
}

const ROLE_DASHBOARD_COPY: Record<UserRole, { title: string; subtitle: string }> = {
  CANH_KHUNG_LEAD: {
    title: 'Phòng căng khung - Tiến trình hôm nay',
    subtitle: 'Theo dõi tiến trình chụp khung hôm nay, khung gấp từ sản xuất và tiến trình xác nhận hủy khung.',
  },
  SX_LEAD: {
    title: 'Tổ trưởng sản xuất - Kế hoạch tuần này & kiểm khung',
    subtitle: 'Xem trước các mã lên máy tuần này từ Kế hoạch để sắp xếp đi kiểm khung và báo phòng bảng sớm.',
  },
  PLANNER: {
    title: 'Kế hoạch - Tiến độ chụp khung hôm nay',
    subtitle: 'Theo dõi hôm nay cần chụp khung gì, tiến độ hoàn thành bao nhiêu, dời lịch, báo in khẩn và duyệt hủy khung.',
  },
  SAMPLE_TEAM: {
    title: 'Theo dõi chụp khung mẫu',
    subtitle: 'Chỉ đọc danh sách mẫu đồng bộ từ file SharePoint (Admin quản lý) và theo dõi xác nhận từ Phòng bản.',
  },
  MANAGER: {
    title: 'Điều hành xưởng - Năng lực & điểm nghẽn',
    subtitle: 'Giám sát hiệu suất tải, điểm quá tải, đơn khẩn và phê duyệt tăng ca, hạn mức mẫu.',
  },
  ADMIN: {
    title: 'Tổng quan hệ thống & nguồn dữ liệu',
    subtitle: 'Theo dõi tình trạng kết nối API, dữ liệu vận hành và cân đối tải toàn xưởng.',
  },
};

function getPrepStatusLabel(req: PrepRequest): { label: string; badgeClass: string } {
  if (req.status === 'DA_XONG') {
    return { label: 'Đã xong', badgeClass: 'bg-emerald-100 text-emerald-900' };
  }
  const doneFrames = req.completedFrameIndices?.length ?? 0;
  if (req.status === 'DA_XEP' && doneFrames > 0 && doneFrames < req.framesCount) {
    return {
      label: `Xác nhận tạm (${doneFrames}/${req.framesCount})`,
      badgeClass: 'bg-amber-100 text-amber-950',
    };
  }
  if (req.status === 'DA_XEP') {
    return {
      label: `Đã xếp ${formatVnDateFull(req.plannedDate)}`.trim(),
      badgeClass: 'bg-sky-100 text-sky-900',
    };
  }
  return { label: 'Chờ xếp lịch', badgeClass: 'bg-slate-100 text-slate-800' };
}

function getDisposalStatusLabel(d: DisposalRequest): string {
  if (d.status === 'CHO_DUYET_NG') return 'Chờ TT căng khung';
  if (d.status === 'CHO_DUYET_OK') return 'Chờ Kế hoạch (3T)';
  if (d.status === 'DA_DUYET_CHO_HUY') return 'Chờ gỡ bản thu hồi';
  if (d.status === 'DA_HUY') return 'Đã gỡ bản';
  return 'Giữ khung';
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const [openKpi, setOpenKpi] = useState<'week' | 'unchecked' | null>(null);
  const [inspectedStyleCode, setInspectedStyleCode] = useState<string | null>(null);
  const closeFrameList = useCallback(() => setInspectedStyleCode(null), []);

  const renderStyleCode = (styleCode: string, sizeClass = 'text-sm') => (
    <button
      type="button"
      aria-label={`Xem chi tiết khung mã ${styleCode}`}
      aria-haspopup="dialog"
      onClick={() => setInspectedStyleCode(styleCode)}
      className={`max-w-full break-all text-left font-mono ${sizeClass} font-semibold text-ink-cobalt underline decoration-ink-cobalt/35 underline-offset-2 hover:decoration-ink-cobalt`}
    >
      {styleCode}
    </button>
  );
  const {
    currentRole,
    dayLoadSummaries,
    requests,
    disposals,
    shortageAlerts,
    demands,
    settings,
    importSourceUrls,
    updateSettings,
    toggleDayOvertime,
    scheduleRequest,
    kehoachAssignments,
    realtimeSync,
  } = useKhungBan();

  const perms = getPermissions(currentRole);
  const canApproveOT = perms.canApproveOvertime;
  const headerCopy = ROLE_DASHBOARD_COPY[currentRole];

  const activeRequests = requests.filter((r) => !r.orderCancelled);
  const waitingRequests = activeRequests
    .filter((r) => r.status === 'CHO_XEP')
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));
  const doneRequests = activeRequests.filter((r) => r.status === 'DA_XONG');

  const openUrgentRequests = activeRequests.filter(
    (r) => r.status !== 'DA_XONG' && (r.urgent || r.type === 'AD_HOC')
  );

  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const overloadDays = dayLoadSummaries.filter((d) => d.over > 0);

  // Today's shooting progress (used by PLANNER dashboard)
  const todayScheduledReqs = activeRequests.filter(
    (r) => r.status !== 'CHO_XEP' && r.plannedDate === TODAY
  );
  const todayPlannedFrames = todayScheduledReqs.reduce((s, r) => s + r.framesCount, 0);
  const todayDoneFrames = todayScheduledReqs.reduce(
    (s, r) => s + (r.status === 'DA_XONG' ? r.framesCount : (r.completedFrameIndices?.length ?? 0)),
    0
  );
  const todayRemainingFrames = Math.max(0, todayPlannedFrames - todayDoneFrames);
  const todayProgressPct =
    todayPlannedFrames > 0 ? Math.round((todayDoneFrames / todayPlannedFrames) * 100) : 0;
  const todayStyleCount = new Set(todayScheduledReqs.map((r) => r.styleCode)).size;

  // Disposals segmented by ownership
  const pendingNgDisposals = disposals.filter((d) => d.status === 'CHO_DUYET_NG');
  const pendingOkDisposals = disposals.filter((d) => d.status === 'CHO_DUYET_OK');
  const overdueOkDisposals = pendingOkDisposals.filter((d) => (d.hoursWaiting ?? 0) >= 24);
  const awaitingStripDisposals = disposals.filter((d) => d.status === 'DA_DUYET_CHO_HUY');
  const completedDisposals = disposals.filter((d) => d.status === 'DA_HUY');
  const pendingDisposals = disposals.filter(
    (d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY'
  );
  const openShortageAlerts = shortageAlerts.filter((a) => a.status === 'OPEN');
  const canhKhungDisposals = [...awaitingStripDisposals, ...pendingOkDisposals, ...pendingNgDisposals];
  const sxDisposals = [...awaitingStripDisposals, ...pendingNgDisposals.filter((d) => d.requestedRole === 'SX_LEAD')];

  // Demands & SX readiness (T2 - T7 weekly plan; CN only when scheduled overtime)
  const allActiveDemands = demands.filter((d) => !d.orderCancelled);
  const activeDemandDates = new Set(allActiveDemands.map((d) => d.productionDate || d.neededDate).filter(Boolean));
  const sxWeekDays = buildWeekDays(TODAY, activeDemandDates);
  const weekStartDate = sxWeekDays[0]?.date ?? TODAY;
  const weekEndDate = sxWeekDays[sxWeekDays.length - 1]?.date ?? TODAY;
  // Thu thập từ tuần này: lệnh có lịch trước đầu tuần không tính vào các chỉ số kiểm khung (khớp trang Kiểm kho khung).
  const activeDemands = allActiveDemands.filter((d) => {
    const target = d.productionDate || d.neededDate;
    return !target || target >= weekStartDate;
  });
  const weeklyDemands = activeDemands
    .filter((d) => {
      const target = d.productionDate || d.neededDate;
      if (!target) return true;
      return target >= weekStartDate && target <= weekEndDate;
    })
    .sort((a, b) => (a.productionDate || a.neededDate || '9999-99-99').localeCompare(b.productionDate || b.neededDate || '9999-99-99'));
  const uncheckedDemands = activeDemands.filter((d) =>
    d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
  );
  const weeklyUncheckedDemands = weeklyDemands.filter((d) =>
    d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM')
  );
  const awaitingFinalConfirmItems = activeDemands.flatMap((d) =>
    d.groupSizes
      .filter((g) => g.awaitingFinalConfirm)
      .map((g) => ({ demand: d, groupSize: g }))
  );
  const styleKeyOf = styleKey;
  const weeklyStyleCount = new Set(weeklyDemands.map((d) => styleKeyOf(d.styleCode))).size;
  const weeklyUncheckedStyleCount = new Set(weeklyUncheckedDemands.map((d) => styleKeyOf(d.styleCode))).size;
  const weeklySetCount = weeklyDemands.reduce((sum, d) => sum + d.groupSizes.length, 0);
  const weeklyUncheckedSetCount = weeklyUncheckedDemands.reduce(
    (sum, d) => sum + d.groupSizes.filter((g) => g.inspectionStatus === 'CHUA_KIEM').length, 0);
  const styleDetailRows = (source: typeof weeklyDemands, onlyUnchecked: boolean) => {
    const map = new Map<string, { styleCode: string; customer: string; date: string; techs: Map<string, { sets: number; frames: number; unchecked: number }> }>();
    for (const d of source) {
      const key = styleKeyOf(d.styleCode);
      const row = map.get(key) ?? { styleCode: d.styleCode, customer: d.customer, date: d.productionDate || d.neededDate || '', techs: new Map() };
      const date = d.productionDate || d.neededDate || '';
      if (date && (!row.date || date < row.date)) row.date = date;
      const gs = onlyUnchecked ? d.groupSizes.filter((g) => g.inspectionStatus === 'CHUA_KIEM') : d.groupSizes;
      if (gs.length === 0) continue;
      const tech = getMachineTechnologies(d.machine)[0] ?? 'Chưa gán máy';
      const t = row.techs.get(tech) ?? { sets: 0, frames: 0, unchecked: 0 };
      t.sets += gs.length;
      t.frames += gs.reduce((n, g) => n + g.framesRequired, 0);
      t.unchecked += gs.filter((g) => g.inspectionStatus === 'CHUA_KIEM').length;
      row.techs.set(tech, t);
      map.set(key, row);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || a.styleCode.localeCompare(b.styleCode));
  };
  const sxActiveRequests = activeRequests
    .filter((r) => (r.type === 'SAN_XUAT' || r.type === 'AD_HOC') && r.status !== 'DA_XONG')
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));

  // Sample Team specific slices
  const sampleRequests = activeRequests
    .filter((r) => r.type === 'MAU' || r.createdBy === ROLES.SAMPLE_TEAM.userName)
    .sort((a, b) => {
      const order = { CHO_XEP: 0, DA_XEP: 1, DA_XONG: 2 };
      return order[a.status] - order[b.status] || a.neededDate.localeCompare(b.neededDate);
    });
  const sampleWaiting = sampleRequests.filter((r) => r.status === 'CHO_XEP');
  const sampleScheduled = sampleRequests.filter((r) => r.status === 'DA_XEP');
  const sampleDone = sampleRequests.filter((r) => r.status === 'DA_XONG');

  // Manager summary
  const completionPct =
    activeRequests.length > 0 ? Math.round((doneRequests.length / activeRequests.length) * 100) : 0;

  // Admin API source status
  const apiSources = [
    { key: 'ke-hoach' as const, label: 'Kế Hoạch', url: importSourceUrls?.['ke-hoach'] ?? '' },
    { key: 'phong-bang' as const, label: 'Phòng Bảng', url: importSourceUrls?.['phong-bang'] ?? '' },
    { key: 'phat-trien-mau' as const, label: 'Phát Triển Mẫu', url: importSourceUrls?.['phat-trien-mau'] ?? '' },
  ];
  const configuredApiCount = apiSources.filter((s) => Boolean(s.url.trim())).length;

  const showCapacityLedger =
    currentRole === 'MANAGER' ||
    currentRole === 'ADMIN';
  const showTodayShootList =
    showCapacityLedger || currentRole === 'PLANNER' || currentRole === 'CANH_KHUNG_LEAD';

  const kpiSectionRef = useRef<HTMLElement | null>(null);
  const capacitySectionRef = useRef<HTMLElement | null>(null);
  const reducedMotion = useReducedMotion();

  useGSAP(
    () => {
      const cards = gsap.utils.toArray<HTMLElement>('.ink-kpi-card', kpiSectionRef.current);
      if (cards.length === 0) return;
      if (reducedMotion) {
        gsap.set(cards, { opacity: 1, y: 0, clearProps: 'transform,opacity' });
        return;
      }
      gsap.fromTo(
        cards,
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.28,
          stagger: 0.055,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform,opacity',
        }
      );
    },
    { scope: kpiSectionRef, dependencies: [reducedMotion, currentRole], revertOnUpdate: true }
  );

  useGSAP(
    () => {
      if (!showCapacityLedger) return;
      const bars = gsap.utils.toArray<HTMLElement>('.capacity-bar-fill', capacitySectionRef.current);
      if (bars.length === 0) return;
      if (reducedMotion) {
        gsap.set(bars, { scaleX: 1, clearProps: 'transform' });
        return;
      }
      gsap.fromTo(
        bars,
        { scaleX: 0, transformOrigin: 'left center' },
        {
          scaleX: 1,
          duration: MOTION.DURATION_BAR,
          stagger: MOTION.STAGGER_TIGHT,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform',
        }
      );
    },
    { scope: capacitySectionRef, dependencies: [reducedMotion, currentRole, showCapacityLedger], revertOnUpdate: true }
  );

  // Build role-specific KPI cards (strictly 4 cards per role)
  const kpiCards: KpiCardItem[] = (() => {
    switch (currentRole) {
      case 'CANH_KHUNG_LEAD':
        return [
          {
            label: 'Tiến trình chụp hôm nay',
            value: `${todayProgressPct}%`,
            unit: `${todayDoneFrames}/${todayPlannedFrames} khung`,
            meta: (
              <span className="text-ink-muted">
                Còn <strong className="font-mono text-ink-charcoal">{todayRemainingFrames}</strong> khung ({todayStyleCount} mã)
              </span>
            ),
            accentClass: todayProgressPct === 100 && todayPlannedFrames > 0 ? 'border-t-emerald-600' : 'border-t-ink-cobalt',
          },
          {
            label: 'Khung gấp từ sản xuất',
            value: openUrgentRequests.length,
            unit: `đơn (${openUrgentRequests.reduce((s, r) => s + r.framesCount, 0)} khung)`,
            meta:
              openUrgentRequests.length > 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <Lightning size={12} weight="fill" aria-hidden="true" />
                  Ưu tiên chụp ngay
                </span>
              ) : (
                <span className="text-emerald-800">Không có khung gấp</span>
              ),
            accentClass: openUrgentRequests.length > 0 ? 'border-t-red-600' : 'border-t-emerald-600',
          },
          {
            label: 'Chờ Kế hoạch duyệt hủy',
            value: pendingOkDisposals.length,
            unit: 'phiếu',
            meta: (
              <span className="text-ink-muted">
                Đang chờ Kế hoạch xác nhận hủy
              </span>
            ),
            accentClass: pendingOkDisposals.length > 0 ? 'border-t-amber-500' : 'border-t-slate-400',
          },
          {
            label: 'Đã duyệt - chờ gỡ bản',
            value: awaitingStripDisposals.length,
            unit: `phiếu (đã gỡ ${completedDisposals.length})`,
            meta: (
              <span className="text-ink-muted">
                Thu hồi khung nhôm trống
              </span>
            ),
            accentClass: awaitingStripDisposals.length > 0 ? 'border-t-sky-500' : 'border-t-emerald-600',
          },
        ];

      case 'SX_LEAD':
        return [
          {
            label: 'Mã SX tuần này',
            value: weeklyStyleCount,
            unit: `mã hàng · ${weeklySetCount} bộ khung`,
            detailKey: 'week' as const,
            meta: (
              <span className="text-ink-muted">
                T2 - T7 ({formatVnDateFull(weekStartDate)} - {formatVnDateFull(weekEndDate)})
              </span>
            ),
            accentClass: 'border-t-ink-cobalt',
          },
          {
            label: 'Chưa kiểm khung',
            value: weeklyUncheckedStyleCount,
            unit: `mã · ${weeklyUncheckedSetCount} bộ khung`,
            detailKey: 'unchecked' as const,
            meta:
              weeklyUncheckedStyleCount > 0 ? (
                <span className="font-semibold text-amber-900">Sắp xếp đi kiểm để báo phòng bảng</span>
              ) : (
                <span className="text-emerald-800">Đã kiểm đủ mã tuần này</span>
              ),
            accentClass: weeklyUncheckedStyleCount > 0 ? 'border-t-amber-500' : 'border-t-emerald-600',
          },
          {
            label: 'Đã báo phòng bảng',
            value: sxActiveRequests.length,
            unit: `(${sxActiveRequests.reduce((s, r) => s + r.framesCount, 0)} khung)`,
            meta:
              sxActiveRequests.filter((r) => r.urgent).length > 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <Lightning size={12} weight="fill" aria-hidden="true" />
                  {sxActiveRequests.filter((r) => r.urgent).length} đột xuất / khẩn
                </span>
              ) : (
                <span className="text-ink-muted">Đang chờ / đang chụp khung</span>
              ),
            accentClass: sxActiveRequests.some((r) => r.urgent) ? 'border-t-red-600' : 'border-t-sky-500',
          },
          {
            label: 'Chờ xác nhận đủ khung',
            value: awaitingFinalConfirmItems.length,
            unit: 'nhóm size',
            meta:
              awaitingFinalConfirmItems.length > 0 ? (
                <span className="font-semibold text-ink-cobalt">Phòng bảng báo xong - chờ SX kiểm lại</span>
              ) : (
                <span className="text-ink-muted">Chưa có bộ khung chờ nhận</span>
              ),
            accentClass: awaitingFinalConfirmItems.length > 0 ? 'border-t-ink-cobalt' : 'border-t-emerald-600',
          },
        ];

      case 'PLANNER':
        return [
          {
            label: 'Cần chụp hôm nay',
            value: todayPlannedFrames,
            unit: `khung (${todayStyleCount} mã)`,
            meta: (
              <span className="text-ink-muted">
                Ngày {formatVnDateFull(TODAY)}
              </span>
            ),
            accentClass: 'border-t-ink-cobalt',
          },
          {
            label: 'Tiến độ hôm nay',
            value: `${todayProgressPct}%`,
            unit: `${todayDoneFrames}/${todayPlannedFrames}`,
            meta: (
              <span className={todayProgressPct === 100 && todayPlannedFrames > 0 ? 'font-semibold text-emerald-800' : 'text-ink-muted'}>
                {todayProgressPct === 100 && todayPlannedFrames > 0 ? 'Đã hoàn thành lịch hôm nay' : `Đã xong ${todayDoneFrames} khung`}
              </span>
            ),
            accentClass: todayProgressPct === 100 && todayPlannedFrames > 0 ? 'border-t-emerald-600' : 'border-t-sky-500',
          },
          {
            label: 'Còn lại hôm nay',
            value: todayRemainingFrames,
            unit: 'khung',
            meta: (
              <span className="text-ink-muted">
                Chưa xác nhận hoàn thành
              </span>
            ),
            accentClass: todayRemainingFrames > 0 ? 'border-t-amber-500' : 'border-t-emerald-600',
          },
          {
            label: 'Chờ duyệt hủy OK (3T)',
            value: pendingOkDisposals.length,
            unit: 'phiếu',
            meta:
              overdueOkDisposals.length > 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <ClockCountdown size={12} aria-hidden="true" />
                  {overdueOkDisposals.length} phiếu quá 24h
                </span>
              ) : (
                <span className="text-ink-muted">Xét reorder trong 3 tháng</span>
              ),
            accentClass: overdueOkDisposals.length > 0 ? 'border-t-red-600' : 'border-t-zinc-800',
          },
        ];

      case 'SAMPLE_TEAM':
        return [
          {
            label: 'Khung mẫu chờ chụp',
            value: sampleWaiting.length + sampleScheduled.length,
            unit: `(${[...sampleWaiting, ...sampleScheduled].reduce((s, r) => s + r.framesCount, 0)} khung)`,
            meta:
              [...sampleWaiting, ...sampleScheduled].some((r) => r.urgent) ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <Lightning size={12} weight="fill" aria-hidden="true" />
                  {[...sampleWaiting, ...sampleScheduled].filter((r) => r.urgent).length} mẫu gấp
                </span>
              ) : (
                <span className="text-ink-muted">Đang chờ Phòng bản chụp &amp; xác nhận</span>
              ),
            accentClass: [...sampleWaiting, ...sampleScheduled].some((r) => r.urgent) ? 'border-t-red-600' : 'border-t-amber-500',
          },
          {
            label: 'Phòng bản đã xác nhận xong',
            value: sampleDone.length,
            unit: `(${sampleDone.reduce((s, r) => s + r.framesCount, 0)} khung)`,
            meta: (
              <span className="text-emerald-800">
                Sẵn sàng nhận khung in mẫu
              </span>
            ),
            accentClass: 'border-t-emerald-600',
          },
          {
            label: 'Tổng mã mẫu đang theo dõi',
            value: sampleRequests.length,
            unit: `(${sampleRequests.reduce((s, r) => s + r.framesCount, 0)} khung)`,
            meta: (
              <span className="text-ink-muted">
                Nạp từ API / file Phát Triển Mẫu
              </span>
            ),
            accentClass: 'border-t-ink-cobalt',
          },
        ];

      case 'MANAGER':
        return [
          {
            label: 'Hiệu suất tải hôm nay',
            value: `${todaySummary?.utilizationPct ?? 0}%`,
            unit: `${todaySummary?.total ?? 0}/${todaySummary?.capacity ?? 50}`,
            meta: (
              <span className="text-ink-muted">
                Chuẩn {settings.defaultDailyCapacity} khung/ngày · Mẫu {settings.sampleMaxPercent}%
              </span>
            ),
            accentClass: (todaySummary?.over ?? 0) > 0 ? 'border-t-red-600' : 'border-t-ink-cobalt',
          },
          {
            label: 'Ngày quá tải (5 ngày)',
            value: overloadDays.length,
            unit: '/ 5 ngày',
            meta:
              overloadDays.length > 0 ? (
                <span className="font-semibold text-red-700">
                  Vượt {overloadDays.reduce((s, d) => s + d.over, 0)} khung - cần duyệt tăng ca
                </span>
              ) : (
                <span className="text-emerald-800">Không có ngày quá tải</span>
              ),
            accentClass: overloadDays.length > 0 ? 'border-t-red-600' : 'border-t-emerald-600',
          },
          {
            label: 'Đột xuất / Khẩn đang mở',
            value: openUrgentRequests.length,
            unit: 'đơn',
            meta:
              openUrgentRequests.length > 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <Lightning size={12} weight="fill" aria-hidden="true" />
                  Ưu tiên xử lý ngay
                </span>
              ) : (
                <span className="text-emerald-800">Không phát sinh đột xuất mở</span>
              ),
            accentClass: openUrgentRequests.length > 0 ? 'border-t-red-600' : 'border-t-sky-500',
          },
          {
            label: 'Tiến độ hoàn thành',
            value: `${completionPct}%`,
            unit: `${doneRequests.length}/${activeRequests.length} đơn`,
            meta: (
              <span className="text-ink-muted">
                {pendingDisposals.length} phiếu hủy khung đang mở
              </span>
            ),
            accentClass: 'border-t-zinc-800',
          },
        ];

      case 'ADMIN':
      default:
        return [
          {
            label: 'Nguồn API đã kết nối',
            value: `${configuredApiCount}/3`,
            unit: 'nguồn',
            meta: (
              <span className="text-ink-muted">
                Kế Hoạch · Phòng Bảng · Phát Triển Mẫu
              </span>
            ),
            accentClass: configuredApiCount > 0 ? 'border-t-ink-cobalt' : 'border-t-amber-500',
          },
          {
            label: 'Dữ liệu đang vận hành',
            value: activeDemands.length,
            unit: `mã · ${activeRequests.length} YC`,
            meta: (
              <span className="text-ink-muted">
                {waitingRequests.length} chờ xếp · {uncheckedDemands.length} chưa kiểm kho
              </span>
            ),
            accentClass: 'border-t-sky-500',
          },
          {
            label: 'Tải hôm nay & Quá tải',
            value: `${todaySummary?.utilizationPct ?? 0}%`,
            unit: `${todaySummary?.total ?? 0}/${todaySummary?.capacity ?? 50}`,
            meta:
              overloadDays.length > 0 ? (
                <span className="font-semibold text-red-700">{overloadDays.length} ngày quá tải</span>
              ) : (
                <span className="text-emerald-800">Chưa có quá tải</span>
              ),
            accentClass: overloadDays.length > 0 ? 'border-t-red-600' : 'border-t-emerald-600',
          },
          {
            label: 'Hủy khung mở',
            value: pendingDisposals.length,
            unit: 'phiếu',
            meta: (
              <span className="text-ink-muted">
                {pendingOkDisposals.length} OK · {pendingNgDisposals.length} NG · {awaitingStripDisposals.length} gỡ bản
              </span>
            ),
            accentClass: 'border-t-zinc-800',
          },
        ];
    }
  })();

  const workTypeBreakdown = [
    {
      label: 'Sản xuất',
      dotClass: 'bg-ink-cobalt',
      items: activeRequests.filter((r) => r.type === 'SAN_XUAT'),
    },
    {
      label: 'Hàng mẫu',
      dotClass: 'bg-amber-500',
      items: activeRequests.filter((r) => r.type === 'MAU'),
    },
    {
      label: 'Đột xuất',
      dotClass: 'bg-red-600',
      items: activeRequests.filter((r) => r.type === 'AD_HOC'),
    },
  ];

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden">
      {/* Role-Specific Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <FeatureIcon name="dashboard" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink-charcoal">
              {headerCopy.title}
            </h1>
            <p className="mt-0.5 text-sm text-ink-muted">
              {headerCopy.subtitle}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentRole === 'SX_LEAD' && perms.allowedTabs.includes('inspection') && (
            <button
              type="button"
              onClick={() => onNavigate('inspection')}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
            >
              <ClipboardText size={16} weight="bold" aria-hidden="true" />
              Kiểm kho khung
            </button>
          )}
          {currentRole === 'MANAGER' && perms.allowedTabs.includes('reports') && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
            >
              <ChartBar size={16} weight="bold" aria-hidden="true" />
              Báo cáo vận hành
            </button>
          )}
          {currentRole === 'ADMIN' && perms.allowedTabs.includes('api') && (
            <button
              type="button"
              onClick={() => onNavigate('api')}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
            >
              <PlugsConnected size={16} weight="bold" aria-hidden="true" />
              API &amp; nhập dữ liệu
            </button>
          )}
          {perms.allowedTabs.includes('schedule') && (
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-ink-border bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
            >
              <CalendarBlank size={16} weight="bold" aria-hidden="true" />
              Bảng kế hoạch
            </button>
          )}
        </div>
      </div>

      {/* Role-Specific KPI Cards - Clean Airy Minimalist Grid */}
      <section
        ref={kpiSectionRef}
        aria-label={`Chỉ số theo dõi - ${ROLES[currentRole].shortLabel}`}
        className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
      >
        {kpiCards.map((card) => {
          const body = (
            <>
              <div className="text-xs font-medium text-ink-muted">{card.label}</div>
              <div className="my-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="font-mono text-2xl sm:text-[26px] font-semibold leading-none text-ink-charcoal tabular-nums">
                  {card.value}
                </span>
                {card.unit && <span className="text-xs text-ink-muted">{card.unit}</span>}
              </div>
              <div className="text-xs break-words">{card.meta}</div>
            </>
          );
          const cls = `ink-kpi-card flex min-w-0 min-h-[104px] flex-col justify-between rounded-xl border border-ink-border border-t-[3px] bg-white p-3.5 sm:p-4 shadow-2xs ${card.accentClass}`;
          if (!card.detailKey) return <div key={card.label} className={cls}>{body}</div>;
          const active = openKpi === card.detailKey;
          return (
            <button
              key={card.label}
              type="button"
              aria-expanded={active}
              onClick={() => setOpenKpi(active ? null : card.detailKey!)}
              className={`${cls} text-left transition-colors hover:bg-ink-paper focus-visible:outline-2 focus-visible:outline-ink-cobalt ${active ? 'ring-2 ring-ink-cobalt' : ''}`}
            >
              {body}
            </button>
          );
        })}
      </section>

      {openKpi && (
        <section aria-label="Chi tiết theo mã" className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
          <div className="flex items-center justify-between border-b border-ink-border px-4 py-2.5">
            <h2 className="text-sm font-semibold text-ink-charcoal">
              {openKpi === 'week' ? 'Mã sản xuất tuần này' : 'Mã chưa kiểm khung tuần này'}
            </h2>
            <button type="button" onClick={() => setOpenKpi(null)} className="min-h-8 rounded-lg px-2 text-xs font-semibold text-ink-muted hover:bg-ink-well">Đóng</button>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-max text-left text-xs">
              <thead className="sticky top-0 border-b border-ink-border bg-ink-paper">
                <tr>
                  <th scope="col" className="px-3 py-2">Mã hàng</th>
                  <th scope="col" className="px-3 py-2">Khách hàng</th>
                  <th scope="col" className="px-3 py-2">Ngày</th>
                  <th scope="col" className="px-3 py-2">Công nghệ · bộ khung · số khung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-border">
                {styleDetailRows(openKpi === 'week' ? weeklyDemands : weeklyUncheckedDemands, openKpi === 'unchecked').map((row) => (
                  <tr key={row.styleCode} className="align-top">
                    <th scope="row" className="px-3 py-2 text-left font-mono font-semibold">
                      <button type="button" onClick={() => setInspectedStyleCode(row.styleCode)} className="text-ink-cobalt underline underline-offset-2">{row.styleCode}</button>
                    </th>
                    <td className="px-3 py-2">{row.customer}</td>
                    <td className="px-3 py-2 font-mono">{row.date ? formatVnDateFull(row.date) : '–'}</td>
                    <td className="px-3 py-2">
                      <ul className="space-y-0.5">
                        {Array.from(row.techs.entries()).map(([tech, t]) => (
                          <li key={tech}>
                            <span className="font-semibold">{tech}</span> · {t.sets} bộ · {t.frames} khung
                            {t.unchecked > 0 && <span className="ml-1 text-amber-900">({t.unchecked} chưa kiểm)</span>}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* PLANNER: Active Frame Shortage Alerts from Screen Room */}
      {currentRole === 'PLANNER' && openShortageAlerts.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-red-300 bg-red-50/70 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
              <WarningOctagon size={18} weight="fill" className="text-red-600 shrink-0" aria-hidden="true" />
              Phòng bản báo thiếu khung ({openShortageAlerts.length}) - cần lọc kho &amp; đề xuất hủy khung
            </div>
            <button
              type="button"
              onClick={() => onNavigate('disposal')}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Lọc kho &amp; đề xuất hủy <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-red-200/70 bg-white">
            {openShortageAlerts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-red-700">{a.id}</span>
                  <span className="rounded-full bg-ink-cobalt-soft px-2 py-0.5 font-semibold text-ink-cobalt">{a.machineTech}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono font-semibold text-ink-charcoal">KT: {a.frameSize}</span>
                  <span className="font-semibold text-red-800">
                    Thiếu {Math.max(0, a.quantityNeeded - a.approvedFrames)}/{a.quantityNeeded} khung
                  </span>
                </div>
                <span className="text-ink-muted">{a.reportedAt}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* CANH_KHUNG_LEAD: Urgent Frame Alerts from Production right at the top */}
      {currentRole === 'CANH_KHUNG_LEAD' && (
        <section
          className={`overflow-hidden rounded-xl border bg-white shadow-2xs ${
            openUrgentRequests.length > 0 ? 'border-red-300' : 'border-ink-border'
          }`}
        >
          <div
            className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${
              openUrgentRequests.length > 0 ? 'border-red-200 bg-red-50/70' : 'border-ink-border bg-ink-paper/60'
            }`}
          >
            <h2 className={`flex items-center gap-2 text-sm font-semibold ${openUrgentRequests.length > 0 ? 'text-red-900' : 'text-ink-charcoal'}`}>
              <Lightning size={16} weight="fill" className={openUrgentRequests.length > 0 ? 'text-red-600' : 'text-slate-400'} aria-hidden="true" />
              Thông báo khung gấp từ Sản xuất ({openUrgentRequests.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="ink-link-arrow inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
            >
              Mở lịch chụp <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {openUrgentRequests.length === 0 ? (
              <div className="px-4 py-4 text-xs text-ink-muted">
                Hiện không có yêu cầu khung gấp nào từ tổ sản xuất.
              </div>
            ) : (
              openUrgentRequests.slice(0, 5).map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-red-600 bg-red-50/20 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">Khẩn</span>
                      {renderStyleCode(r.styleCode)}
                      <span className="rounded-full bg-ink-cobalt-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt">
                        {r.framesCount} khung
                      </span>
                    </div>
                    <div className="mt-0.5 text-ink-muted">
                      {r.customer} · {r.machine} · Cần ngày <strong className="font-mono text-red-700">{formatVnDateFull(r.neededDate)} {r.neededTime ?? ''}</strong>
                      {r.note ? ` · ${r.note}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('schedule')}
                    className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Xử lý ngay
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Today Shoot Suggestions from live /api/public/khung-can-chup */}
      {showTodayShootList && (
        <TodayShootSuggestions
          onOpenSchedule={() => onNavigate('schedule')}
          onInspectStyle={(code) => setInspectedStyleCode(code)}
        />
      )}

      {/* 5-Day Capacity Ledger - Shown only for CANH_KHUNG_LEAD, PLANNER, MANAGER, ADMIN */}
      {showCapacityLedger && (
        <section ref={capacitySectionRef} className="ink-card-lift overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
          <div className="flex flex-col gap-2 border-b border-ink-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm sm:text-base font-semibold text-ink-charcoal">
                <FeatureIcon name="dashboard" size="section" />
                Cân đối năng lực 5 ngày tới
              </h2>
              <p className="text-xs text-ink-muted">
                Tỷ lệ tải tính theo năng lực ngày: vạch đen là mốc 100%, vùng đỏ bên phải là phần vượt tải.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3.5 text-xs font-medium text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-ink-cobalt" /> Sản xuất
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-amber-500" /> Mẫu
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-red-600" /> Đột xuất
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-[2px] bg-slate-900" /> Mốc 100%
              </span>
            </div>
          </div>

          {perms.canConfigSampleCap && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink-border px-4 py-2.5">
              <label htmlFor="sample-cap-range" className="text-xs font-semibold text-ink-charcoal">
                Giới hạn năng lực mẫu / ngày
              </label>
              <input
                id="sample-cap-range"
                type="range"
                min={10}
                max={40}
                step={5}
                value={settings.sampleMaxPercent}
                onChange={(event) => updateSettings({ sampleMaxPercent: Number(event.target.value) })}
                className="w-36 accent-amber-700"
              />
              <output htmlFor="sample-cap-range" className="font-mono text-xs font-semibold text-amber-900 tabular-nums">
                {settings.sampleMaxPercent}% ({Math.floor((settings.defaultDailyCapacity * settings.sampleMaxPercent) / 100)} khung)
              </output>
            </div>
          )}

          {/* Mobile Stacked View (< md) */}
          <div className="divide-y divide-ink-border md:hidden">
            {dayLoadSummaries.map((d) => {
              const isOver = d.over > 0;
              return (
                <div
                  key={d.date}
                  className={`p-3.5 space-y-2.5 border-l-2 ${
                    isOver ? 'border-l-red-700 bg-red-50/40' : 'border-l-transparent'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-ink-charcoal">{d.label}</span>
                      <span className="ml-2 font-mono text-xs text-ink-muted">{formatVnDateFull(d.date)}</span>
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      <span className={isOver ? 'text-red-700' : 'text-ink-charcoal'}>{d.total}</span>
                      <span className="font-normal text-ink-muted">/{d.capacity}</span>
                    </div>
                  </div>

                  <TechLoadBar
                    dayLabel={d.label}
                    sanXuat={d.sanXuat}
                    mau={d.mau}
                    adHoc={d.adHoc}
                    capacity={d.capacity}
                    sampleCap={d.sampleCap}
                    utilizationPct={d.utilizationPct}
                    compact
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3 font-mono text-slate-700 tabular-nums">
                      <span>SX: <strong>{d.sanXuat}</strong></span>
                      <span>Mẫu: <strong>{d.mau}/{d.sampleCap}</strong></span>
                      <span>Đột xuất: <strong className="text-red-700">{d.adHoc}</strong></span>
                    </div>
                    {canApproveOT ? (
                      <button
                        type="button"
                        onClick={() => toggleDayOvertime(d.date)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          d.overtimeApproved
                            ? 'border-ink-cobalt bg-ink-cobalt text-white'
                            : 'border-ink-border bg-white text-ink-charcoal'
                        }`}
                      >
                        {d.overtimeApproved ? 'Tăng ca: 60' : 'Duyệt tăng ca'}
                      </button>
                    ) : (
                      <span className="font-mono text-xs text-ink-muted">
                        {d.overtimeApproved ? 'Tăng ca: 60' : 'Chuẩn: 50'}
                      </span>
                    )}
                  </div>

                  <div className="text-xs">
                    {isOver ? (
                      <span className="font-semibold text-red-800">
                        Vượt {d.over} khung - cần dời lịch hoặc báo Kế hoạch
                      </span>
                    ) : (
                      <span className="text-emerald-800">Còn trống {d.under} khung</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Sharp Table (md+) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-slate-700">
                  <th className="px-4 py-3 whitespace-nowrap">Ngày</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Sản xuất</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Mẫu</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Đột xuất</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Tổng / Năng lực</th>
                  <th className="w-[280px] px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="flex flex-1 items-center gap-1">
                        <div className="flex flex-[10] items-center justify-between pr-1">
                          <span>Biểu đồ tải</span>
                          <span className="font-mono text-[11px] font-semibold text-slate-900">
                            {LOAD_BAR_THRESHOLD_LABEL}
                          </span>
                        </div>
                        <span className="flex-[4] text-right font-mono text-[11px] font-semibold text-red-700">
                          Vượt
                        </span>
                      </div>
                      <span className="w-12 text-center font-mono text-[11px] text-ink-muted">%</span>
                    </div>
                  </th>
                  <th className="px-4 py-3">Gợi ý xử lý</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Tăng ca</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {dayLoadSummaries.map((d) => {
                  const isOver = d.over > 0;
                  return (
                    <tr key={d.date} className={isOver ? 'bg-red-50/45' : 'hover:bg-ink-paper/60'}>
                      <td className="px-4 py-3 font-semibold text-ink-charcoal">
                        <div>{d.label}</div>
                        <div className="font-mono text-xs font-normal text-ink-muted">{formatVnDateFull(d.date)}</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium text-ink-charcoal tabular-nums">
                        {d.sanXuat}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <span className={d.sampleExceeded ? 'bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900' : 'text-slate-800'}>
                          {d.mau}
                        </span>
                        <span className="ml-1 text-[11px] text-ink-muted">/{d.sampleCap}</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium text-red-700 tabular-nums">
                        {d.adHoc}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        <span className={isOver ? 'text-red-700' : 'text-ink-charcoal'}>{d.total}</span>
                        <span className="font-normal text-ink-muted">/{d.capacity}</span>
                      </td>
                      <td className="px-4 py-3">
                        <TechLoadBar
                          dayLabel={d.label}
                          sanXuat={d.sanXuat}
                          mau={d.mau}
                          adHoc={d.adHoc}
                          capacity={d.capacity}
                          sampleCap={d.sampleCap}
                          utilizationPct={d.utilizationPct}
                        />
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {isOver ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-red-800">
                            <WarningOctagon size={14} weight="fill" aria-hidden="true" />
                            Vượt {d.over} khung - cần dời lịch hoặc báo Kế hoạch
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                            <CheckCircle size={14} weight="fill" aria-hidden="true" />
                            Còn trống {d.under} khung
                          </span>
                        )}
                        {d.sampleExceeded && (
                          <div className="mt-0.5 text-[11px] font-semibold text-amber-800">
                            Vượt giới hạn mẫu ({d.mau}/{d.sampleCap} khung)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                        {canApproveOT ? (
                          <button
                            type="button"
                            onClick={() => toggleDayOvertime(d.date)}
                            title="Bật hoặc tắt tăng ca (+10 khung)"
                            className={`inline-flex min-w-[112px] items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              d.overtimeApproved
                                ? 'border-ink-cobalt bg-ink-cobalt text-white hover:bg-ink-cobalt-hover'
                                : 'border-ink-border bg-white text-ink-charcoal hover:bg-ink-well'
                            }`}
                          >
                            {d.overtimeApproved ? 'Tăng ca: 60' : 'Duyệt tăng ca'}
                          </button>
                        ) : (
                          <span
                            className={`inline-block font-mono text-xs font-semibold ${
                              d.overtimeApproved ? 'text-ink-cobalt' : 'text-ink-muted'
                            }`}
                          >
                            {d.overtimeApproved ? 'Tăng ca: 60' : 'Chuẩn: 50'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* ROLE-SPECIFIC LOWER PANELS                                            */}
      {/* ===================================================================== */}

      {/* 1. CANH_KHUNG_LEAD: Disposal Approval & Strip Progress */}
      {currentRole === 'CANH_KHUNG_LEAD' && (
        <section className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-ink-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-charcoal">
                Tiến trình xác nhận hủy khung ({canhKhungDisposals.length} đang xử lý)
              </h2>
              <p className="text-[11px] text-ink-muted">
                Chờ Kế hoạch duyệt: <strong>{pendingOkDisposals.length}</strong> · Đã duyệt chờ gỡ bản: <strong>{awaitingStripDisposals.length}</strong> · Đã gỡ thu hồi: <strong>{completedDisposals.length}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('disposal')}
              className="ink-link-arrow inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
            >
              Mở hủy khung <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {canhKhungDisposals.length === 0 ? (
              <div className="p-5 text-center text-xs text-ink-muted">
                Chưa có phiếu hủy khung nào đang chờ xác nhận hoặc gỡ bản.
              </div>
            ) : (
              canhKhungDisposals.slice(0, 5).map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          d.condition === 'NG' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-950'
                        }`}
                      >
                        Khung {d.condition}
                      </span>
                      {renderStyleCode(d.styleCode)}
                      <span className="text-xs text-ink-muted">{d.groupSize}</span>
                    </div>
                    <div title={d.reason} className="mt-0.5 truncate text-xs text-slate-600">
                      {d.reason}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      d.status === 'DA_DUYET_CHO_HUY'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-ink-well text-slate-700'
                    }`}
                  >
                    {getDisposalStatusLabel(d)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* 2. SX_LEAD: Warehouse Inspection & Final Confirm + SX Prep Progress + Strip Queue */}
      {currentRole === 'SX_LEAD' && (
        <KehoachWeekByMachine
          assignments={kehoachAssignments}
          lastSyncAt={realtimeSync.lastSyncAt}
          stale={Boolean(realtimeSync.error)}
          onOpen={(ref) => setInspectedStyleCode(ref)}
        />
      )}

      {currentRole === 'SX_LEAD' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            <section className="overflow-hidden rounded-xl border border-ink-border bg-white shadow-2xs">
              <div className="flex items-center justify-between gap-2 border-b border-ink-border bg-ink-paper/60 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink-charcoal">
                    Kế hoạch SX tuần này ({weeklyDemands.length} mã)
                  </h2>
                  <p className="text-[11px] text-ink-muted">
                    T2 - T7 ({formatVnDateFull(weekStartDate)} - {formatVnDateFull(weekEndDate)}) · {weeklyUncheckedDemands.length} mã chưa kiểm khung
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inspection')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ink-cobalt px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
                >
                  Đi kiểm khung <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-slate-100 bg-white">
                {weeklyDemands.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    <EmptyFrameIllustration compact />
                    Chưa có mã sản xuất nào trong tuần này từ Kế hoạch.
                  </div>
                ) : (
                  weeklyDemands.slice(0, 10).map((d) => {
                    const uncheckedGs = d.groupSizes.filter((g) => g.inspectionStatus === 'CHUA_KIEM').length;
                    const needPrepGs = d.groupSizes.filter((g) => g.inspectionStatus === 'CAN_CANH').length;
                    return (
                      <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {renderStyleCode(d.styleCode)}
                            <span className="truncate text-slate-600">{d.customer} · {d.machine}</span>
                          </div>
                          <div className="mt-0.5 text-ink-muted">
                            Lên máy: <strong className="font-mono text-ink-charcoal">{formatVnDateFull(d.productionDate || d.neededDate) || 'Chưa gắn ngày'}</strong>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            uncheckedGs > 0
                              ? 'bg-amber-100 text-amber-900'
                              : needPrepGs > 0
                                ? 'bg-sky-100 text-sky-900'
                                : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {uncheckedGs > 0
                            ? `Chưa kiểm (${uncheckedGs}/${d.groupSizes.length})`
                            : needPrepGs > 0
                              ? `Đã báo phòng bảng`
                              : 'Đủ khung'}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-lg border border-ink-border bg-white">
              <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-charcoal">
                  Chờ Tổ SX kiểm lại &amp; xác nhận đủ khung ({awaitingFinalConfirmItems.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('inspection')}
                  className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                >
                  Xác nhận ngay <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-slate-200">
                {awaitingFinalConfirmItems.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    Chưa có bộ khung nào vừa căng xong chờ xác nhận.
                  </div>
                ) : (
                  awaitingFinalConfirmItems.slice(0, 5).map(({ demand, groupSize }) => (
                    <div key={`${demand.id}-${groupSize.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div className="min-w-0">
                        {renderStyleCode(demand.styleCode)}
                        <span className="ml-2 font-medium text-slate-700">{groupSize.groupSize}</span>
                        <div className="mt-0.5 text-ink-muted">{demand.customer} · {demand.machine}</div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                        Tổ căng báo xong
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          <div className="space-y-5">
            <section className="rounded-lg border border-ink-border bg-white">
              <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-charcoal">
                  Tiến độ khung sản xuất &amp; đột xuất ({sxActiveRequests.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('schedule')}
                  className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                >
                  Xem lịch căng <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-slate-200">
                {sxActiveRequests.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    Không có yêu cầu khung sản xuất nào đang chờ hoặc đang căng.
                  </div>
                ) : (
                  sxActiveRequests.slice(0, 6).map((r) => {
                    const st = getPrepStatusLabel(r);
                    return (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between gap-3 border-l-2 px-4 py-2.5 ${
                          r.urgent ? 'border-l-red-700 bg-red-50/30' : 'border-l-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {r.urgent && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                                <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                              </span>
                            )}
                            {renderStyleCode(r.styleCode)}
                            <span className="text-xs text-slate-700">{r.groupSize}</span>
                            <span className="font-mono text-xs font-semibold text-ink-cobalt tabular-nums">
                              {r.framesCount} khung
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-ink-muted">
                            {r.machine} - Cần trước <span className="font-mono font-semibold text-ink-charcoal">{formatVnDateFull(r.neededDate)}</span>
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-lg border border-ink-border bg-white">
              <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-charcoal">
                  Gỡ bản thu hồi khung ({sxDisposals.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('disposal')}
                  className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                >
                  Mở danh sách hủy <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-slate-200">
                {sxDisposals.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    Chưa có khung nào chờ gỡ bản thu hồi.
                  </div>
                ) : (
                  sxDisposals.slice(0, 4).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div className="min-w-0">
                        {renderStyleCode(d.styleCode)}
                        <span className="ml-2 text-ink-muted">{d.groupSize}</span>
                        <div className="mt-0.5 truncate text-slate-600">{d.reason}</div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-ink-well px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                        {getDisposalStatusLabel(d)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 3. PLANNER: OK Disposal Approval (3M) only */}
      {currentRole === 'PLANNER' && (
        <section className="rounded-lg border border-ink-border bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-ink-border px-4 py-3">
            <h2 className="text-sm font-semibold text-ink-charcoal">
              Đề nghị hủy khung OK chờ duyệt - xét reorder 3T ({pendingOkDisposals.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('disposal')}
              className="ink-link-arrow inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
            >
              Duyệt ngay <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="divide-y divide-slate-200">
            {pendingOkDisposals.length === 0 ? (
              <div className="p-5 text-center text-sm text-ink-muted">
                Không có phiếu hủy khung OK nào đang chờ Kế hoạch duyệt.
              </div>
            ) : (
              pendingOkDisposals.slice(0, 5).map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950">
                        Khung OK
                      </span>
                      {renderStyleCode(d.styleCode)}
                      <span className="text-xs text-ink-muted">{d.groupSize}</span>
                    </div>
                    <div title={d.reason} className="mt-0.5 truncate text-xs text-slate-600">
                      {d.reason}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="inline-block rounded-lg bg-ink-well px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                      Chờ Kế hoạch
                    </span>
                    {(d.hoursWaiting ?? 0) >= 24 && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                        <ClockCountdown size={12} aria-hidden="true" /> Quá 24h (giữ khung)
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* 4. SAMPLE_TEAM: Pending Sample Requests waiting for Screen Room confirmation */}
      {currentRole === 'SAMPLE_TEAM' && (() => {
        const pendingSamples = sampleRequests
          .filter((r) => r.status !== 'DA_XONG')
          .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.neededDate.localeCompare(b.neededDate));

        return (
          <div className="space-y-5">
            <section className="rounded-xl border border-ink-border bg-white shadow-2xs overflow-hidden">
              <div className="border-b border-ink-border px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-charcoal">
                  Mẫu đang chờ (Pending) đợi Phòng bản xác nhận ({pendingSamples.length} mã)
                </h2>
                <p className="text-xs text-ink-muted">
                  Các mẫu khẩn được ưu tiên lên đầu - tự động chuyển sang Đã xác nhận ngay khi Phòng bản chụp xong.
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {pendingSamples.length === 0 ? (
                  <div className="p-8 text-center text-sm text-ink-muted space-y-1.5">
                    <EmptyFrameIllustration compact />
                    <div className="font-semibold text-ink-charcoal">
                      Hiện không có mẫu nào đang chờ Phòng bản xác nhận.
                    </div>
                    <p className="text-xs text-ink-muted">
                      Dữ liệu đề nghị mẫu được đọc tự động từ file Excel SharePoint do Admin cấu hình.
                    </p>
                  </div>
                ) : (
                  pendingSamples.map((r) => {
                    const doneCount = r.completedFrameIndices?.length ?? 0;
                    const isPartial = doneCount > 0;
                    return (
                      <div
                        key={r.id}
                        className={`flex flex-col gap-2 border-l-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                          r.urgent ? 'border-l-red-600 bg-red-50/35' : 'border-l-amber-500'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                              Pending
                            </span>
                            {r.urgent && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                                <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                              </span>
                            )}
                            {renderStyleCode(r.styleCode)}
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {r.machine}
                            </span>
                            <span className="font-mono text-xs font-semibold text-ink-cobalt tabular-nums">
                              {doneCount}/{r.framesCount} khung
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-ink-muted">
                            {r.customer}
                            {r.note ? ` · ${r.note}` : ''} · Cần ngày{' '}
                            <span className="font-mono font-semibold text-ink-charcoal">
                              {formatVnDateFull(r.neededDate)}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            isPartial ? 'bg-amber-100 text-amber-950' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {isPartial
                            ? `Phòng bản đang chụp (${doneCount}/${r.framesCount})`
                            : 'Đợi Phòng bản xác nhận'}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {sampleDone.length > 0 && (
              <section className="rounded-xl border border-ink-border bg-white shadow-2xs overflow-hidden">
                <div className="border-b border-ink-border px-4 py-3">
                  <h2 className="text-sm font-semibold text-emerald-900">
                    Phòng bản đã xác nhận xong ({sampleDone.length} mã)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {sampleDone.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-col gap-1.5 border-l-2 border-l-emerald-600 bg-emerald-50/20 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {renderStyleCode(r.styleCode)}
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {r.machine}
                          </span>
                          <span className="font-mono text-xs font-semibold text-emerald-800">
                            {r.framesCount}/{r.framesCount} khung
                          </span>
                        </div>
                        <div className="text-xs text-ink-muted">
                          {r.customer} · Cần ngày {formatVnDateFull(r.neededDate)}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                        Đã xác nhận xong
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        );
      })()}

      {/* 5. MANAGER: Bottlenecks & Alerts + Summary by Work Order Type */}
      {currentRole === 'MANAGER' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border border-ink-border bg-white">
            <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
              <h2 className="text-sm font-semibold text-ink-charcoal">
                Điểm nghẽn cần chú ý ({openUrgentRequests.length + overdueOkDisposals.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
              >
                Xem chi tiết lịch <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {openUrgentRequests.length === 0 && overdueOkDisposals.length === 0 ? (
                <div className="p-6 text-center text-sm text-ink-muted">
                  Không có đơn khẩn mở hoặc phiếu hủy quá hạn 24h.
                </div>
              ) : (
                <>
                  {openUrgentRequests.slice(0, 4).map((r) => {
                    const st = getPrepStatusLabel(r);
                    return (
                      <div key={r.id} className="flex items-center justify-between gap-3 border-l-2 border-l-red-700 bg-red-50/25 px-4 py-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                              <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                            </span>
                            {renderStyleCode(r.styleCode)}
                            <span className="font-mono text-xs font-semibold text-ink-cobalt">{r.framesCount} khung</span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-ink-muted">
                            {r.customer}, {r.machine} - Cần trước {formatVnDateFull(r.neededDate)}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>
                    );
                  })}
                  {overdueOkDisposals.slice(0, 2).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 border-l-2 border-l-amber-600 bg-amber-50/40 px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950">
                            Hủy OK quá 24h
                          </span>
                          {renderStyleCode(d.styleCode)}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-ink-muted">{d.reason}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('disposal')}
                        className="shrink-0 text-xs font-semibold text-ink-cobalt hover:underline"
                      >
                        Xem phiếu
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>

          <section className="rounded-lg border border-ink-border bg-white">
            <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
              <h2 className="text-sm font-semibold text-ink-charcoal">
                Cơ cấu tiến độ theo loại đơn
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
              >
                Mở báo cáo <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {workTypeBreakdown.map((row) => {
                const waiting = row.items.filter((r) => r.status === 'CHO_XEP').length;
                const scheduled = row.items.filter((r) => r.status === 'DA_XEP').length;
                const done = row.items.filter((r) => r.status === 'DA_XONG').length;
                const totalFrames = row.items.reduce((s, r) => s + r.framesCount, 0);
                return (
                  <div key={row.label} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 ${row.dotClass}`} />
                      <span className="text-sm font-semibold text-ink-charcoal">{row.label}</span>
                      <span className="font-mono text-xs text-ink-muted tabular-nums">({totalFrames} khung)</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                      <span className="text-slate-700">Chờ: <strong>{waiting}</strong></span>
                      <span className="text-ink-cobalt">Đã xếp: <strong>{scheduled}</strong></span>
                      <span className="text-emerald-800">Xong: <strong>{done}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 6. ADMIN: Full Operational Queues */}
      {currentRole === 'ADMIN' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border border-ink-border bg-white">
            <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
              <h2 className="text-sm font-semibold text-ink-charcoal">
                Yêu cầu chờ xếp ({waitingRequests.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
              >
                Xem tất cả <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {waitingRequests.length === 0 ? (
                <div className="p-6 text-center text-sm text-ink-muted">
                  <EmptyFrameIllustration compact />
                  Tất cả yêu cầu căng khung đã được xếp lịch.
                </div>
              ) : (
                waitingRequests.slice(0, 5).map((r) => (
                  <div
                    key={r.id}
                    className={`flex flex-col gap-2.5 border-l-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                      r.urgent ? 'border-l-red-700 bg-red-50/30' : 'border-l-transparent'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {r.urgent && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                            <Lightning size={11} weight="fill" aria-hidden="true" /> Khẩn
                          </span>
                        )}
                        {renderStyleCode(r.styleCode)}
                        <span className="text-xs font-medium text-slate-700">{r.groupSize}</span>
                        <span className="font-mono text-xs font-semibold text-ink-cobalt tabular-nums">
                          {r.framesCount} khung
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        {r.customer}, {r.machine} - Cần trước{' '}
                        <span className="font-mono font-semibold text-ink-charcoal">
                          {formatVnDateFull(r.neededDate)} {r.neededTime ?? ''}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => scheduleRequest(r.id, TODAY, 'CA_1')}
                      className="min-h-9 shrink-0 rounded-lg bg-ink-cobalt px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-ink-cobalt-hover"
                    >
                      Xếp hôm nay
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <div className="space-y-5">
            <section className="rounded-lg border border-ink-border bg-white">
              <div className="flex items-center justify-between border-b border-ink-border px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-charcoal">
                  Đề nghị hủy khung mở ({pendingDisposals.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('disposal')}
                  className="ink-link-arrow inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                >
                  Xem quy trình duyệt <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-slate-200">
                {pendingDisposals.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    Không có phiếu hủy khung đang mở.
                  </div>
                ) : (
                  pendingDisposals.slice(0, 3).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-lg px-1.5 py-0.5 text-[11px] font-semibold ${
                              d.condition === 'OK' ? 'bg-amber-100 text-amber-950' : 'bg-red-100 text-red-800'
                            }`}
                          >
                            Khung {d.condition}
                          </span>
                          {renderStyleCode(d.styleCode)}
                          <span className="text-xs text-ink-muted">{d.groupSize}</span>
                        </div>
                        <div title={d.reason} className="mt-0.5 truncate text-xs text-slate-600">
                          {d.reason}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-ink-well px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                        {getDisposalStatusLabel(d)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-lg border border-amber-300 border-l-2 border-l-amber-600 bg-amber-50/60 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-amber-950">
                  Mã sắp lên máy chưa kiểm kho ({uncheckedDemands.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('inspection')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-950 underline-offset-2 hover:underline"
                >
                  Vào kiểm kho <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="mt-2.5 divide-y divide-amber-200 rounded-lg border border-amber-200 bg-white">
                {uncheckedDemands.length === 0 ? (
                  <div className="p-4 text-center text-xs text-ink-muted">
                    Không có mã nào chưa kiểm kho.
                  </div>
                ) : (
                  uncheckedDemands.slice(0, 4).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        {renderStyleCode(d.styleCode, 'text-xs')}
                        <span className="ml-2 text-slate-700 break-words">{d.customer} ({d.machine})</span>
                      </div>
                      <div className="shrink-0 font-mono font-semibold text-amber-900">
                        {formatVnDateFull(d.productionDate) || 'Chưa gắn ngày'}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}
      {inspectedStyleCode && (
        <KehoachFrameListDialog
          key={inspectedStyleCode}
          styleCode={inspectedStyleCode}
          onClose={closeFrameList}
        />
      )}
    </div>
  );
};
