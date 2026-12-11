import { countStyles, getInspectionWeekStart, inInspectionScope, isUnchecked } from '../utils/demandScope';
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
  CaretDown,
  SignOut,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { useAuth } from '../auth/authStore';
import { formatVnDateFull, ROLES, TODAY } from '../data/seedData';
import { UserRole } from '../types/khungban';
import { MOTION, useFocusTrap, useReducedMotion } from '../motion/motionTokens';
import { getPermissions } from '../auth/permissions';
import { FeatureIcon } from './FeatureIcon';

gsap.registerPlugin(useGSAP);

export type NavTab = 'dashboard' | 'week' | 'inspection' | 'schedule' | 'disposal' | 'reports' | 'api' | 'accounts';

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
    shortageAlerts,
    demands,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    syncError,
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

  const scopedRequests =
    currentRole === 'SAMPLE_TEAM'
      ? requests.filter((r) => r.type === 'MAU' || r.createdBy === ROLES.SAMPLE_TEAM.userName)
      : requests;
  const waitingCount = scopedRequests.filter((r) => r.status === 'CHO_XEP' && !r.orderCancelled).length;
  const urgentCount = scopedRequests.filter(
    (r) => (r.status === 'CHO_XEP' || r.status === 'DA_XEP') && r.urgent && !r.orderCancelled
  ).length;
  const openShortageCount = shortageAlerts.filter((a) => a.status === 'OPEN').length;
  const pendingDisposalCount =
    disposals.filter(
      (d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY'
    ).length + openShortageCount;
  const inspectionWeekStart = getInspectionWeekStart(demands);
  const uncheckedCount = countStyles(
    demands.filter((d) => inInspectionScope(d, inspectionWeekStart) && isUnchecked(d))
  );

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
      id: 'week',
      label: 'Việc tuần này',
      mobileLabel: 'Tuần này',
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
      label: currentRole === 'SAMPLE_TEAM' ? 'Đề nghị mẫu' : 'Kế hoạch chụp khung',
      mobileLabel: currentRole === 'SAMPLE_TEAM' ? 'Đề nghị mẫu' : 'Kế hoạch',
      group: 'core',
      badge: (waitingCount || urgentCount) || undefined,
      badgeAlert: urgentCount > 0,
    },
    {
      id: 'disposal',
      label: 'Duyệt hủy khung',
      mobileLabel: 'Hủy khung',
      group: 'core',
      badge: pendingDisposalCount || undefined,
      badgeAlert: openShortageCount > 0,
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
  const roleMeta = ROLES[currentRole];

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, tab: NavTab) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onChangeTab(tab);
    setMobileNavOpen(false);
  };

  const mobileBottomTabs = coreNavItems.length > 0 ? coreNavItems.slice(0, 4) : visibleNavItems.slice(0, 4);
  const hasMoreMobileTabs = systemNavItems.length > 0 || perms.canCreateAdHoc;

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-ink-paper text-ink-charcoal flex flex-col">
      {/* Clean Minimalist Light Top Header */}
      <header className="fixed top-0 inset-x-0 z-40 w-full max-w-full overflow-x-clip border-b border-ink-border bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
          {/* Left: Crisp Brand Mark */}
          <a
            href="#dashboard"
            onClick={(e) => handleNavClick(e, perms.defaultTab)}
            className="inline-flex items-center gap-2.5 min-w-0"
          >
            <img
              src="/assets/inkava-favicon-64.png"
              alt="Inkava"
              className="h-8 w-8 shrink-0 rounded-lg"
            />
            <div className="min-w-0 leading-tight">
              <div className="text-sm font-semibold tracking-tight text-ink-charcoal">Inkava</div>
              <div className="hidden text-[11px] font-medium text-ink-muted sm:block">
                Khung bảng · {formatVnDateFull(TODAY)}
              </div>
            </div>
          </a>

          {/* Right: Role Switcher (chỉ local) + Urgent CTA + Notif + Logout */}
          <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2">
            {import.meta.env.DEV ? (
              <div className="relative flex h-9 w-[132px] min-w-0 items-center sm:w-[205px]">
                <UserCircle
                  size={16}
                  weight="fill"
                  className="pointer-events-none absolute left-2.5 hidden text-ink-cobalt sm:block"
                  aria-hidden="true"
                />
                <label htmlFor="role-switcher" className="sr-only">
                  Chuyển chức vụ hiển thị
                </label>
                <select
                  id="role-switcher"
                  value={currentRole}
                  onChange={(e) => setCurrentRole(e.target.value as UserRole)}
                  className="h-9 w-full min-w-0 max-w-full appearance-none truncate rounded-lg border border-ink-border bg-ink-paper pl-2.5 pr-7 text-xs font-semibold text-ink-charcoal transition-colors hover:border-slate-300 sm:pl-8 sm:pr-8 sm:text-[13px]"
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
                  className="pointer-events-none absolute right-2.5 text-ink-muted"
                  aria-hidden="true"
                />
              </div>
            ) : (
              <div className="flex h-9 min-w-0 max-w-[132px] items-center gap-1.5 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-semibold text-ink-charcoal sm:max-w-[205px] sm:text-[13px]">
                <UserCircle size={16} weight="fill" className="hidden shrink-0 text-ink-cobalt sm:block" aria-hidden="true" />
                <span className="truncate">{roleMeta.label}</span>
              </div>
            )}

            {perms.canCreateAdHoc && (
              <button
                type="button"
                onClick={onOpenAdHoc}
                className="hidden h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-700 lg:inline-flex whitespace-nowrap"
              >
                <Siren size={15} weight="fill" aria-hidden="true" />
                Báo in khẩn
              </button>
            )}

            {/* Notifications */}
            <div ref={notifContainerRef} className="relative">
              <button
                ref={bellButtonRef}
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Thông báo"
                aria-expanded={notifOpen}
                aria-controls="notif-popover"
                className="relative inline-flex h-9 min-w-[36px] items-center justify-center rounded-lg border border-ink-border bg-white px-2 text-slate-600 transition-colors hover:bg-ink-well hover:text-ink-charcoal"
              >
                <Bell size={18} weight={unreadCount > 0 ? 'fill' : 'regular'} aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[11px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  id="notif-popover"
                  role="region"
                  aria-label="Danh sách thông báo"
                  className="ink-panel-in absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-sm overflow-hidden rounded-xl border border-ink-border bg-white text-ink-charcoal shadow-xl z-50"
                >
                  <div className="flex items-center justify-between border-b border-ink-border bg-ink-paper px-4 py-2.5">
                    <span className="text-xs font-semibold text-ink-charcoal">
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
                  <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                    {roleNotifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-ink-muted">Không có thông báo mới.</div>
                    ) : (
                      roleNotifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full text-left px-4 py-3 transition-colors hover:bg-ink-paper ${
                            n.read ? 'opacity-60' : 'bg-ink-cobalt-soft/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-semibold ${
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
                          <p className="mt-1 text-xs text-slate-600 leading-relaxed">{n.message}</p>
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
              title="Đăng xuất"
              aria-label="Đăng xuất"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ink-border bg-white text-slate-600 transition-colors hover:bg-ink-well hover:text-ink-charcoal"
            >
              <SignOut size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 inset-x-0 z-30 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-900"
        >
          Mất kết nối mạng - Dữ liệu cục bộ vẫn được giữ.
        </div>
      )}

      {syncError && !isOffline && (
        <div
          role="alert"
          className="fixed top-14 inset-x-0 z-30 border-b border-red-200 bg-red-50 px-4 py-2 text-center text-xs font-semibold text-red-900"
        >
          {syncError}
        </div>
      )}

      {/* Clean Spacious Main Shell */}
      <div className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-1 overflow-x-hidden px-3 sm:px-6 lg:px-8 pt-[70px] lg:pt-[78px] pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-10 lg:gap-7">
        {/* Clean Light Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col">
          <nav className="sticky top-[78px] space-y-5" aria-label="Điều hướng chính">
            <div className="space-y-1">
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
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-[13px] transition-colors ${
                      active
                        ? 'bg-ink-cobalt-soft font-semibold text-ink-cobalt'
                        : 'font-medium text-slate-600 hover:bg-white hover:text-ink-charcoal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <FeatureIcon name={item.id} size="navigation" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`ml-2 shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                          item.badgeAlert
                            ? 'bg-red-600 text-white'
                            : active
                              ? 'bg-ink-cobalt text-white'
                              : 'bg-slate-200/80 text-slate-700'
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
              <div className="border-t border-ink-border pt-4 space-y-1">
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
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors ${
                        active
                          ? 'bg-ink-cobalt-soft font-semibold text-ink-cobalt'
                          : 'font-medium text-slate-600 hover:bg-white hover:text-ink-charcoal'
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

        {/* Clean Light Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-slate-900/35"
            />
            <nav
              ref={mobileDrawerRef}
              aria-label="Menu mở rộng di động"
              className="relative z-10 flex h-full w-72 flex-col bg-white text-ink-charcoal p-4 pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl border-r border-ink-border space-y-1"
            >
              <div className="flex items-center justify-between border-b border-ink-border pb-3 mb-2">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/assets/inkava-favicon-64.png"
                    alt="Inkava"
                    className="h-8 w-8 rounded-lg"
                  />
                  <div>
                    <div className="text-sm font-semibold text-ink-charcoal">Inkava</div>
                    <div className="text-[11px] text-ink-muted">{roleMeta.shortLabel}</div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Đóng menu"
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded-lg p-2 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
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
                    className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold ${
                      active
                        ? 'bg-ink-cobalt-soft text-ink-cobalt'
                        : 'text-slate-700 hover:bg-ink-paper'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <FeatureIcon name={item.id} size="navigation" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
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
                  className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white"
                >
                  <Siren size={18} weight="fill" aria-hidden="true" />
                  <span>Báo in khẩn</span>
                </button>
              )}

              {systemNavItems.length > 0 && (
                <div className="mt-3 border-t border-ink-border pt-3 space-y-1">
                  <div className="px-3 pb-1 text-[11px] font-semibold text-ink-muted">Hệ thống</div>
                  {systemNavItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => handleNavClick(e, item.id)}
                        className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold ${
                          active
                            ? 'bg-ink-cobalt-soft text-ink-cobalt'
                            : 'text-slate-600 hover:bg-ink-paper'
                        }`}
                      >
                        <FeatureIcon name={item.id} size="navigation" />
                        <span>{item.label}</span>
                      </a>
                    );
                  })}
                </div>
              )}
            </nav>
          </div>
        )}

        {/* Main Content */}
        <main className="w-full min-w-0 max-w-full flex-1">{children}</main>
      </div>

      {/* Clean White Mobile Bottom Navigation */}
      <nav
        aria-label="Điều hướng nhanh di động"
        className="fixed bottom-0 inset-x-0 z-30 flex w-full max-w-full overflow-x-hidden border-t border-ink-border bg-white text-slate-500 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {mobileBottomTabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, item.id)}
              className={`relative flex min-w-0 flex-1 min-h-14 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold transition-colors ${
                active ? 'text-ink-cobalt' : 'text-slate-500 active:bg-ink-paper'
              }`}
            >
              <span className={`relative rounded-full px-2.5 py-0.5 ${active ? 'bg-ink-cobalt-soft' : ''}`}>
                <FeatureIcon name={item.id} size="navigation" />
                {item.badge !== undefined && (
                  <span
                    className={`absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[11px] font-semibold text-white ${
                      item.badgeAlert ? 'bg-red-600' : 'bg-ink-cobalt'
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
            className="flex min-w-0 flex-1 min-h-14 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold text-slate-500 active:bg-ink-paper"
          >
            <List size={20} aria-hidden="true" />
            <span className="max-w-full truncate leading-none">Thêm</span>
          </button>
        )}
      </nav>
    </div>
  );
};
