import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import {
  Bell,
  Siren,
  UserCircle,
  List,
  X,
  Check,
  Cpu,
  Lightning,
  WarningOctagon,
  CaretDown,
  SignOut,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { useAuth } from '../auth/authStore';
import { formatVnDateFull, ROLES, TODAY } from '../data/seedData';
import { UserRole } from '../types/khungban';
import { MOTION, useFocusTrap, useReducedMotion } from '../motion/motionTokens';
import { getPermissions } from '../auth/permissions';
import { getDataSourceInfo } from '../services/dataAdapter';
import { FeatureIcon } from './FeatureIcon';

gsap.registerPlugin(useGSAP);

export type NavTab = 'dashboard' | 'inspection' | 'schedule' | 'disposal' | 'reports' | 'api' | 'accounts';

interface LayoutProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  onOpenAdHoc: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onChangeTab,
  onOpenAdHoc,
  children,
}) => {
  const { logout } = useAuth();
  const {
    currentRole,
    setCurrentRole,
    requests,
    disposals,
    demands,
    settings,
    dayLoadSummaries,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    realtimeSync,
  } = useKhungBan();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useFocusTrap(mobileNavOpen, mobileDrawerRef, () => setMobileNavOpen(false));

  useGSAP(
    () => {
      if (!mobileNavOpen || !mobileDrawerRef.current) return;
      if (reducedMotion) {
        gsap.set(mobileDrawerRef.current, { xPercent: 0, clearProps: 'transform' });
        return;
      }
      gsap.fromTo(
        mobileDrawerRef.current,
        { xPercent: -100 },
        { xPercent: 0, duration: MOTION.DURATION_MODAL, ease: MOTION.EASE_OUT, clearProps: 'transform' }
      );
    },
    { scope: mobileDrawerRef, dependencies: [mobileNavOpen, reducedMotion], revertOnUpdate: true }
  );

  useEffect(() => {
    if (!notifOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        bellButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [notifOpen]);

  const waitingCount = requests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled).length;
  const urgentCount = requests.filter((r) => r.status === 'CHO_XEP' && r.urgent && !r.orderCancelled).length;
  const pendingDisposalCount = disposals.filter(
    (d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY'
  ).length;
  const uncheckedCount = demands.filter(
    (d) => !d.orderCancelled && d.groupSizes.some((g) => g.inspectionStatus === 'CHUA_KIEM' || g.awaitingFinalConfirm)
  ).length;

  const todaySummary = dayLoadSummaries.find((d) => d.date === TODAY) ?? dayLoadSummaries[0];
  const overloadCount = dayLoadSummaries.filter((d) => d.over > 0).length;

  const perms = getPermissions(currentRole);
  const roleNotifications = perms.canViewAllNotifications
    ? notifications
    : notifications.filter((n) => n.targetRoles.includes(currentRole));
  const unreadCount = roleNotifications.filter((n) => !n.read).length;

  const navItems: Array<{
    id: NavTab;
    label: string;
    mobileLabel: string;
    group: 'core' | 'system';
    badge?: number;
    badgeAlert?: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Tổng quan',
      mobileLabel: 'Tổng quan',
      group: 'core',
    },
    {
      id: 'inspection',
      label: 'Kiểm kho khung',
      mobileLabel: 'Kiểm kho',
      group: 'core',
      badge: uncheckedCount || undefined,
    },
    {
      id: 'schedule',
      label: 'Kế hoạch căng khung',
      mobileLabel: 'Kế hoạch',
      group: 'core',
      badge: waitingCount || undefined,
      badgeAlert: urgentCount > 0,
    },
    {
      id: 'disposal',
      label: 'Duyệt hủy khung',
      mobileLabel: 'Hủy khung',
      group: 'core',
      badge: pendingDisposalCount || undefined,
    },
    {
      id: 'reports',
      label: 'Báo cáo & Excel',
      mobileLabel: 'Báo cáo',
      group: 'system',
    },
    {
      id: 'api',
      label: 'Kết nối API',
      mobileLabel: 'API',
      group: 'system',
    },
    {
      id: 'accounts',
      label: 'Tài khoản',
      mobileLabel: 'Tài khoản',
      group: 'system',
    },
  ];

  const visibleNavItems = navItems.filter((item) => perms.allowedTabs.includes(item.id));
  const coreNavItems = visibleNavItems.filter((item) => item.group === 'core');
  const systemNavItems = visibleNavItems.filter((item) => item.group === 'system');
  const activeNav = visibleNavItems.find((i) => i.id === activeTab) ?? visibleNavItems[0];
  const roleMeta = ROLES[currentRole];
  const dataSource = getDataSourceInfo();

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, tab: NavTab) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onChangeTab(tab);
    setMobileNavOpen(false);
  };

  const todayPct = todaySummary?.utilizationPct ?? 0;
  const filledSegments = Math.min(10, Math.round(todayPct / 10));

  const mobileBottomTabs = coreNavItems.length > 0 ? coreNavItems.slice(0, 4) : visibleNavItems.slice(0, 4);
  const hasMoreMobileTabs = systemNavItems.length > 0 || perms.canCreateAdHoc;

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-ink-paper text-ink-charcoal flex flex-col">
      {/* FIXED Top Command & Telemetry Status Bar - locked identically across all roles & devices */}
      <header className="tech-chrome fixed top-0 inset-x-0 z-40 w-full max-w-full overflow-x-clip border-b border-tech-border bg-tech-bar text-slate-100 pt-[env(safe-area-inset-top)]">
        {/* Top 2px precision accent hairline */}
        <div className="h-[2px] w-full bg-gradient-to-r from-ink-cobalt via-sky-400 to-ink-cobalt" aria-hidden="true" />

        {/* Row 1: Fixed 3-Column Grid on Desktop (1fr / auto / 1fr) so center & right NEVER shift on role switch */}
        <div className="mx-auto flex h-12 max-w-[1600px] items-center justify-between gap-1.5 px-2.5 sm:px-6 lg:grid lg:h-14 lg:grid-cols-[1fr_auto_1fr] lg:gap-2 lg:px-8">
          {/* Col 1 (Left): Brand Mark + Active Screen */}
          <div className="flex h-9 items-center gap-2 min-w-0">
            <a
              href="#dashboard"
              onClick={(e) => handleNavClick(e, 'dashboard')}
              className="inline-flex h-9 items-center gap-2 min-w-0"
            >
              <img
                src="/assets/inkava-logo-light.png"
                alt="Inkava"
                className="block h-[16px] sm:h-[18px] w-auto shrink-0 -translate-y-[2px] object-contain"
              />
              <span className="hidden h-3.5 w-[1px] shrink-0 bg-slate-700 sm:inline-block" aria-hidden="true" />
              <span className="hidden font-mono text-xs font-semibold leading-none tracking-tight text-sky-400 whitespace-nowrap sm:inline">
                Screen Ops
              </span>
            </a>
            <span className="hidden text-xs leading-none text-slate-600 xl:inline" aria-hidden="true">/</span>
            <span className="hidden truncate text-xs font-medium leading-none text-slate-300 xl:inline">
              {activeNav.mobileLabel}
            </span>
          </div>

          {/* Col 2 (Center - Desktop lg+): IDENTICAL 3-slot Telemetry Dock across EVERY role (never shifts!) */}
          <div
            role="group"
            aria-label="Thanh trạng thái vận hành trực tiếp"
            className="hidden lg:flex h-9 items-stretch divide-x divide-tech-border rounded-[2px] border border-tech-border bg-tech-surface text-xs"
          >
            <button
              type="button"
              onClick={() => onChangeTab('dashboard')}
              className="flex items-center gap-2.5 px-3 transition-colors hover:bg-slate-800/80 whitespace-nowrap"
              title="Xem biểu đồ tải 5 ngày tới"
            >
              <span className="text-slate-400">Tải hôm nay</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {todaySummary?.total ?? 0}/{todaySummary?.capacity ?? 50}
              </span>
              <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
                {Array.from({ length: 10 }, (_, idx) => {
                  const on = idx < filledSegments;
                  const segColor =
                    !on
                      ? 'bg-slate-800'
                      : todayPct > 100
                        ? 'bg-red-500'
                        : idx >= 8
                          ? 'bg-amber-400'
                          : 'bg-sky-400';
                  return <span key={idx} className={`h-2.5 w-1 ${segColor}`} />;
                })}
              </span>
              <span className="font-mono text-[11px] font-bold text-sky-400 tabular-nums w-8 text-right">
                {todayPct}%
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (perms.allowedTabs.includes('schedule')) onChangeTab('schedule');
              }}
              className="flex items-center gap-2 px-3 transition-colors hover:bg-slate-800/80 whitespace-nowrap"
              title="Danh sách việc chờ xếp"
            >
              <span className="text-slate-400">Chờ xếp</span>
              <span className="font-mono font-bold text-white tabular-nums">{waitingCount}</span>
              {urgentCount > 0 && (
                <span className="ink-urgent-pulse inline-flex items-center gap-1 rounded-[2px] bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  <Lightning size={10} weight="fill" aria-hidden="true" />
                  {urgentCount} khẩn
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('dashboard')}
              className="flex items-center gap-1.5 px-3 transition-colors hover:bg-slate-800/80 whitespace-nowrap"
              title="Tình trạng quá tải 5 ngày tới"
            >
              {overloadCount > 0 ? (
                <>
                  <span className="ink-live-beacon text-amber-400" aria-hidden="true" />
                  <WarningOctagon size={14} weight="fill" className="text-amber-400" aria-hidden="true" />
                  <span className="font-mono font-bold text-amber-400 tabular-nums">
                    Quá tải {overloadCount} ngày
                  </span>
                </>
              ) : (
                <span className="font-mono font-semibold text-emerald-400">Năng lực ổn định</span>
              )}
            </button>
          </div>

          {/* Col 3 (Right): Role Switcher + Notif + Logout */}
          <div className="flex min-w-0 items-center justify-end gap-1 sm:gap-2">
            {/* Compact on narrow mobile so Row 1 always fits inside 360px */}
            <div className="relative flex h-9 w-[124px] min-w-0 items-center sm:w-[205px]">
              <UserCircle
                size={16}
                weight="fill"
                className="pointer-events-none absolute left-2.5 hidden text-sky-400 sm:block"
                aria-hidden="true"
              />
              <label htmlFor="role-switcher" className="sr-only">
                Chuyển chức vụ hiển thị
              </label>
              <select
                id="role-switcher"
                value={currentRole}
                onChange={(e) => setCurrentRole(e.target.value as UserRole)}
                className="h-9 w-full min-w-0 max-w-full appearance-none truncate rounded-[2px] border border-tech-border bg-tech-surface pl-2.5 pr-7 text-xs font-semibold text-slate-100 transition-colors hover:border-slate-500 sm:pl-8 sm:pr-8 sm:text-[13px] [&>option]:bg-slate-900 [&>option]:text-white"
              >
                {(Object.keys(ROLES) as UserRole[]).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {ROLES[roleKey].label}
                  </option>
                ))}
              </select>
              <CaretDown
                size={13}
                weight="bold"
                className="pointer-events-none absolute right-2.5 text-slate-400"
                aria-hidden="true"
              />
            </div>

            {perms.canCreateAdHoc && (
              <button
                type="button"
                onClick={onOpenAdHoc}
                className="hidden h-9 items-center gap-1.5 rounded-[2px] bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-500 lg:inline-flex whitespace-nowrap"
              >
                <Siren size={15} weight="fill" aria-hidden="true" />
                Báo đột xuất
              </button>
            )}

            {/* Notifications */}
            <div ref={notifContainerRef} className="relative">
              <button
                ref={bellButtonRef}
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Thông báo và cảnh báo"
                aria-expanded={notifOpen}
                aria-controls="notif-popover"
                className="relative inline-flex h-9 min-w-[36px] items-center justify-center rounded-[2px] border border-tech-border bg-tech-surface px-2 text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
              >
                <Bell size={18} weight={unreadCount > 0 ? 'fill' : 'regular'} aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-[2px] bg-red-600 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  id="notif-popover"
                  role="region"
                  aria-label="Danh sách thông báo"
                  className="ink-panel-in absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-sm overflow-hidden rounded-[2px] border border-ink-border bg-white text-ink-charcoal shadow-2xl z-50"
                >
                  <div className="flex items-center justify-between border-b border-ink-border bg-ink-paper px-3.5 py-2.5">
                    <span className="text-xs font-bold text-ink-charcoal">
                      Thông báo ({roleNotifications.length})
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                    >
                      <Check size={13} aria-hidden="true" /> Đọc tất cả
                    </button>
                  </div>
                  <div className="max-h-96 divide-y divide-slate-200 overflow-y-auto">
                    {roleNotifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-ink-muted">Không có thông báo mới.</div>
                    ) : (
                      roleNotifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full text-left px-3.5 py-3 transition-colors hover:bg-ink-paper ${
                            n.read ? 'opacity-60' : 'bg-ink-cobalt-soft/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-bold ${
                                n.severity === 'CRITICAL'
                                  ? 'text-red-700'
                                  : n.severity === 'WARNING'
                                    ? 'text-amber-800'
                                    : n.severity === 'SUCCESS'
                                      ? 'text-emerald-800'
                                      : 'text-ink-cobalt'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-ink-muted">{n.createdAt}</span>
                          </div>
                          <p className="mt-1 text-xs text-slate-700 leading-relaxed">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={logout}
              title="Đăng xuất tài khoản"
              aria-label="Đăng xuất tài khoản"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-[2px] border border-tech-border bg-tech-surface text-xs font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:text-white xl:w-auto xl:px-2.5"
            >
              <SignOut size={16} aria-hidden="true" />
              <span className="hidden xl:inline">Đăng xuất</span>
            </button>
          </div>
        </div>

        {/* Row 2 (Mobile & Tablet < lg): FIXED 3-column Equal-Width Telemetry Status Bar */}
        <div
          aria-label="Thanh trạng thái di động"
          className="grid h-10 grid-cols-3 divide-x divide-tech-border border-t border-tech-border bg-tech-surface text-[11px] sm:text-xs lg:hidden"
        >
          <button
            type="button"
            onClick={() => onChangeTab('dashboard')}
            className="flex min-w-0 items-center justify-center gap-1 px-1 active:bg-slate-800"
          >
            <span className="text-slate-400">Tải</span>
            <span className="truncate font-mono font-bold text-white tabular-nums">
              {todaySummary?.total ?? 0}/{todaySummary?.capacity ?? 50}
            </span>
            <span className="hidden font-mono text-[11px] font-bold text-sky-400 tabular-nums xs:inline sm:inline">
              {todayPct}%
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (perms.allowedTabs.includes('schedule')) onChangeTab('schedule');
            }}
            className="flex min-w-0 items-center justify-center gap-1 px-1 active:bg-slate-800"
          >
            <span className="text-slate-400">Chờ</span>
            <span className="font-mono font-bold text-white tabular-nums">{waitingCount}</span>
            {urgentCount > 0 && (
              <span className="truncate rounded-[2px] bg-red-600 px-1 py-0.5 font-mono text-[10px] font-bold text-white">
                {urgentCount}K
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('dashboard')}
            className="flex min-w-0 items-center justify-center gap-1 px-1 active:bg-slate-800"
          >
            {overloadCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-400 tabular-nums">
                <WarningOctagon size={13} weight="fill" aria-hidden="true" />
                Vượt {overloadCount} ngày
              </span>
            ) : (
              <span className="font-mono font-semibold text-emerald-400">Ổn định</span>
            )}
          </button>
        </div>
      </header>

      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[90px] lg:top-[58px] inset-x-0 z-30 border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-950"
        >
          Mất kết nối mạng - Dữ liệu cục bộ vẫn được giữ, thao tác gọi API sẽ hoạt động lại khi có mạng.
        </div>
      )}

      {/* Main Shell - exact top offset for fixed header (mobile 90px / desktop 58px) */}
      <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-1 overflow-x-hidden px-2.5 sm:px-6 lg:px-8 pt-[100px] lg:pt-[76px] pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-14 lg:gap-7">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col lg:gap-5">
          <nav className="sticky top-[76px] space-y-5" aria-label="Điều hướng chính">
            <div className="space-y-0.5">
              <div className="px-3 pb-1 text-[11px] font-semibold text-ink-muted">
                Khung bảng
              </div>
              {coreNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.id)}
                    className={`flex w-full items-center justify-between border-l-2 px-3 py-2.5 text-[13px] transition-[transform,background-color,border-color,color] duration-150 ${
                      active
                        ? 'ink-nav-active border-transparent bg-white font-bold text-ink-charcoal shadow-2xs'
                        : 'border-transparent font-medium text-slate-600 hover:translate-x-[2px] hover:border-slate-400 hover:bg-white/80 hover:text-ink-charcoal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <FeatureIcon name={item.id} size="navigation" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`ml-2 shrink-0 rounded-[2px] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                          item.badgeAlert
                            ? 'bg-red-700 text-white'
                            : active
                              ? 'bg-ink-cobalt text-white'
                              : 'bg-ink-well text-slate-800'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>

            {systemNavItems.length > 0 && (
              <div className="border-t border-ink-border pt-3 space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-semibold text-ink-muted">
                  Hệ thống
                </div>
                {systemNavItems.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={(e) => handleNavClick(e, item.id)}
                      className={`flex w-full items-center justify-between border-l-2 px-3 py-2 text-[13px] transition-[transform,background-color,border-color,color] duration-150 ${
                        active
                          ? 'ink-nav-active border-transparent bg-white font-bold text-ink-charcoal shadow-2xs'
                          : 'border-transparent font-medium text-slate-600 hover:translate-x-[2px] hover:border-slate-400 hover:bg-white/80 hover:text-ink-charcoal'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <FeatureIcon name={item.id} size="navigation" />
                        <span className="truncate">{item.label}</span>
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </nav>
        </aside>

        {/* Mobile Full Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Đóng menu điều hướng"
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-slate-950/65"
            />
            <nav
              ref={mobileDrawerRef}
              aria-label="Menu mở rộng di động"
              className="relative z-10 flex h-full w-72 flex-col bg-tech-bar text-slate-100 p-4 pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl border-r border-tech-border space-y-1"
            >
              <div className="flex items-center justify-between border-b border-tech-border pb-3 mb-2">
                <div className="flex h-8 items-center gap-2.5">
                  <img
                    src="/assets/inkava-logo-light.png"
                    alt="Inkava"
                    className="block h-[18px] w-auto -translate-y-[2px] object-contain"
                  />
                  <span className="h-3.5 w-[1px] bg-slate-700" aria-hidden="true" />
                  <span className="font-mono text-xs font-semibold leading-none text-sky-400">Screen Ops</span>
                </div>
                <button
                  type="button"
                  aria-label="Đóng menu"
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded-[2px] p-2 text-slate-400 hover:bg-tech-surface hover:text-white"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
              {coreNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.id)}
                    className={`flex min-h-[44px] w-full items-center justify-between border-l-2 px-3 py-2 text-sm font-semibold ${
                      active
                        ? 'border-sky-400 bg-tech-surface text-white'
                        : 'border-transparent text-slate-300 hover:bg-tech-surface/60 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <FeatureIcon name={item.id} size="navigation" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-[2px] bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-slate-100">
                        {item.badge}
                      </span>
                    )}
                  </a>
                );
              })}

              {perms.canCreateAdHoc && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAdHoc();
                  }}
                  className="mt-2 flex min-h-[44px] w-full items-center gap-2.5 rounded-[2px] bg-red-700 px-3 py-2 text-sm font-bold text-white"
                >
                  <Siren size={18} weight="fill" aria-hidden="true" />
                  <span>Báo căng đột xuất</span>
                </button>
              )}

              {systemNavItems.length > 0 && (
                <div className="mt-3 border-t border-tech-border pt-3 space-y-1">
                  <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400">Hệ thống</div>
                  {systemNavItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => handleNavClick(e, item.id)}
                        className={`flex min-h-[42px] w-full items-center gap-2.5 border-l-2 px-3 py-2 text-sm font-semibold ${
                          active
                            ? 'border-sky-400 bg-tech-surface text-white'
                            : 'border-transparent text-slate-300 hover:bg-tech-surface/60 hover:text-white'
                        }`}
                      >
                        <FeatureIcon name={item.id} size="navigation" />
                        <span>{item.label}</span>
                      </a>
                    );
                  })}
                </div>
              )}

              <div className="mt-auto border-t border-tech-border pt-3 text-xs text-slate-400 space-y-1">
                <div className="font-semibold text-slate-200">{roleMeta.label}</div>
                <div className="font-mono text-[11px] text-sky-400">{dataSource.statusLabel}</div>
              </div>
            </nav>
          </div>
        )}

        {/* Main Content */}
        <main className="w-full min-w-0 max-w-full flex-1">{children}</main>
      </div>

      {/* Pinned Desktop Tech System Status Bar */}
      <footer
        aria-label="Thanh trạng thái hệ thống"
        className="fixed bottom-0 inset-x-0 z-20 hidden h-8 border-t border-tech-border bg-tech-bar text-[11px] text-slate-400 lg:block"
      >
        <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center divide-x divide-tech-border">
            <span className="flex items-center gap-1.5 pr-3 font-medium text-slate-200">
              <Cpu size={13} weight="fill" className="text-sky-400" aria-hidden="true" />
              Inkava - Screen Ops
            </span>
            <span className="px-3">
              Vai trò: <strong className="text-slate-200">{roleMeta.label}</strong>
            </span>
            <span className="px-3 font-mono tabular-nums">
              Năng lực chuẩn: <strong className="text-slate-200">{settings.defaultDailyCapacity}</strong> khung/ngày · Mẫu ≤ <strong className="text-slate-200">{settings.sampleMaxPercent}%</strong>
            </span>
          </div>

          <div className="flex items-center divide-x divide-tech-border font-mono tabular-nums">
            <span className="px-3 text-emerald-400">
              {realtimeSync.datasetVersion
                ? `Live API v${realtimeSync.datasetVersion} · ${realtimeSync.chuaCount} chưa chụp`
                : dataSource.statusLabel}
            </span>
            <span className="px-3">Lưu lịch sử: 24 tháng</span>
            <span className="pl-3 text-slate-200">Ca 1 · {formatVnDateFull(TODAY)}</span>
          </div>
        </div>
      </footer>

      {/* Mobile-First Fixed Bottom Navigation Dock (with safe-area inset + direct Ad-hoc button when permitted) */}
      <nav
        aria-label="Điều hướng nhanh di động"
        className="tech-chrome fixed bottom-0 inset-x-0 z-30 flex w-full max-w-full overflow-x-hidden border-t border-tech-border bg-tech-bar text-slate-400 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {mobileBottomTabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, item.id)}
              className={`relative flex min-w-0 flex-1 min-h-[60px] flex-col items-center justify-center gap-1 border-t-2 px-1 py-2 text-[11px] font-semibold transition-colors ${
                active
                  ? 'border-sky-400 bg-tech-surface text-white'
                  : 'border-transparent text-slate-400 active:bg-slate-900'
              }`}
            >
              <span className="relative">
                <FeatureIcon name={item.id} size="navigation" />
                {item.badge !== undefined && (
                  <span
                    className={`absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-[2px] px-1 font-mono text-[9px] font-bold text-white ${
                      item.badgeAlert ? 'bg-red-600' : 'bg-sky-600'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full leading-none">{item.mobileLabel}</span>
            </a>
          );
        })}

        {hasMoreMobileTabs && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Mở thêm mục điều hướng"
            className="flex min-w-0 flex-1 min-h-[60px] flex-col items-center justify-center gap-1 border-t-2 border-transparent px-1 py-2 text-[11px] font-semibold text-slate-400 active:bg-slate-900"
          >
            <List size={20} aria-hidden="true" />
            <span className="max-w-full truncate leading-none">Thêm</span>
          </button>
        )}
      </nav>
    </div>
  );
};
