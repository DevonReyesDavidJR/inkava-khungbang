import { countStyles, getInspectionWeekRange, getOpenShootKeys, getWeekPlannedStyles, inInspectionScope, isOpenUrgentRequest, isUnchecked, isWaitingRequest } from '../utils/demandScope';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Siren,
  UserCircle,
  List,
  X,
  Check,
  SignOut,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { useAuth } from '../auth/authStore';
import { formatVnDateFull, ROLES, TODAY } from '../data/seedData';
import { useFocusTrap } from '../motion/motionTokens';
import { getPermissions } from '../auth/permissions';
import { FeatureIcon } from './FeatureIcon';
import { NewVersionNotice } from './NewVersionNotice';

export type NavTab = 'samples' | 'dashboard' | 'inspection' | 'warehouse' | 'schedule' | 'disposal' | 'reports' | 'api' | 'accounts';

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
    requests,
    disposals,
    shortageAlerts,
    demands,
    kehoachAssignments,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    syncError,
    dayLoadSummaries,
  } = useKhungBan();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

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

  const isSampleTeam = currentRole === 'SAMPLE_TEAM';
  const scopedRequests =
    isSampleTeam
      ? requests.filter((r) => r.type === 'MAU' || r.createdBy === ROLES.SAMPLE_TEAM.userName)
      : requests;
  const waitingCount = scopedRequests.filter(isWaitingRequest).length;
  const urgentCount = scopedRequests.filter(isOpenUrgentRequest).length;
  // Badge Kế hoạch = số khung còn chụp hôm nay, khớp ô "Hôm nay" trên màn Kế hoạch; đỏ khi có phiếu khẩn.
  const todayRemaining = dayLoadSummaries.find((d) => d.date === TODAY)?.remaining ?? 0;
  const openShortageCount = shortageAlerts.filter((a) => a.status === 'OPEN').length;
  const pendingDisposalCount =
    disposals.filter(
      (d) => d.status === 'CHO_DUYET_NG' || d.status === 'CHO_DUYET_OK' || d.status === 'DA_DUYET_CHO_HUY'
    ).length + openShortageCount;
  const { weekStart: inspectionWeekStart, weekEnd: inspectionWeekEnd } = getInspectionWeekRange();
  const weekPlannedStyles = getWeekPlannedStyles(kehoachAssignments, inspectionWeekStart, inspectionWeekEnd);
  const openShootKeys = getOpenShootKeys(requests);
  const uncheckedCount = countStyles(
    demands.filter((d) => inInspectionScope(d, inspectionWeekStart, inspectionWeekEnd, weekPlannedStyles) && isUnchecked(d, openShootKeys))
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
      id: 'samples',
      label: 'Đề nghị mẫu',
      mobileLabel: 'Đề nghị mẫu',
      group: 'core',
    },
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
      label: 'Kế hoạch chụp',
      mobileLabel: 'Kế hoạch',
      group: 'core',
      badge: (isSampleTeam ? waitingCount : todayRemaining) || undefined,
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
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-ink-paper text-ink-charcoal flex flex-col">
      {/* Clean Minimalist Light Top Header */}
      <header className="fixed top-0 inset-x-0 z-40 w-full max-w-full overflow-x-clip border-b border-ink-border bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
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
              <div className="hidden text-xs font-medium text-ink-muted sm:block">
                Khung bảng · {formatVnDateFull(TODAY)}
              </div>
            </div>
          </a>

          {/* Right: Role Badge (chỉ đọc) + Urgent CTA + Notif + Logout */}
          <div className="flex min-w-0 items-center justify-end gap-2">
            <div className="flex h-10 min-w-0 max-w-[136px] items-center gap-1.5 rounded-lg border border-ink-border bg-ink-paper px-2.5 text-xs font-medium text-ink-charcoal sm:h-9 sm:max-w-[205px] sm:text-sm">
              <UserCircle size={16} weight="fill" className="hidden shrink-0 text-ink-accent sm:block" aria-hidden="true" />
              <span className="truncate">{roleMeta.label}</span>
            </div>

            {perms.canCreateAdHoc && (
              <button
                type="button"
                onClick={onOpenAdHoc}
                className="hidden h-9 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-xs font-medium text-red-800 transition-colors hover:bg-red-50 lg:inline-flex whitespace-nowrap"
              >
                <Siren size={15} weight="fill" aria-hidden="true" />
                Báo khung gấp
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
                className="relative inline-flex h-10 min-w-10 items-center justify-center rounded-lg border border-ink-border bg-white px-2 text-slate-600 transition-colors hover:bg-ink-well hover:text-ink-charcoal sm:h-9 sm:min-w-[36px]"
              >
                <Bell size={18} weight={unreadCount > 0 ? 'fill' : 'regular'} aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-red-700 px-1 tabular-nums text-xs leading-none font-medium text-white">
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
                    <span className="text-xs font-medium text-ink-charcoal">
                      Thông báo ({roleNotifications.length})
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-accent hover:underline"
                    >
                      <Check size={13} aria-hidden="true" /> Đọc tất cả
                    </button>
                  </div>
                  <div className="max-h-96 divide-y divide-ink-border overflow-y-auto">
                    {roleNotifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-ink-muted">Không có thông báo mới.</div>
                    ) : (
                      roleNotifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full text-left px-4 py-3 transition-colors hover:bg-ink-paper ${
                            n.read ? 'opacity-60' : 'bg-ink-accent-soft/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-medium ${
                                n.severity === 'CRITICAL'
                                  ? 'text-red-700'
                                  : n.severity === 'WARNING'
                                    ? 'text-amber-800'
                                    : n.severity === 'SUCCESS'
                                      ? 'text-emerald-800'
                                      : 'text-ink-accent'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="shrink-0 tabular-nums text-xs text-ink-muted">{n.createdAt}</span>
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
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ink-border bg-white text-slate-600 transition-colors hover:bg-ink-well hover:text-ink-charcoal sm:h-9 sm:w-9"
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
          className="fixed top-14 inset-x-0 z-30 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900"
        >
          Mất kết nối mạng. Đừng đóng hay tải lại trang: phần chưa lưu sẽ tự gửi khi có mạng.
        </div>
      )}

      {syncError && !isOffline && (
        <div
          role="alert"
          className="fixed top-14 inset-x-0 z-30 border-b border-red-200 bg-red-50 px-4 py-2 text-center text-xs font-medium text-red-900"
        >
          {syncError}
        </div>
      )}

      <NewVersionNotice />

      {/* Clean Spacious Main Shell */}
      <div className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-1 overflow-x-clip px-4 sm:px-6 lg:px-8 pt-[72px] lg:pt-[78px] pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-10 lg:gap-7">
        {/* Clean Light Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col lg:self-start lg:sticky lg:top-[78px]">
          <nav className="space-y-5" aria-label="Điều hướng chính">
            <div className="space-y-1">
              <div className="px-3 pb-1 text-xs font-medium text-ink-muted">
                Khung bảng
              </div>
              {coreNavItems.map((item) => {
                const active = activeTab === item.id || (activeTab === 'warehouse' && item.id === 'inspection');
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-colors ${
                      active
                        ? 'bg-ink-accent font-semibold text-white'
                        : 'font-medium text-slate-700 hover:bg-white hover:text-ink-charcoal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <FeatureIcon name={item.id} size="navigation" inherit active={active} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`ml-2 shrink-0 text-xs font-medium tabular-nums ${
                          item.badgeAlert
                            ? 'rounded-md bg-red-50 px-1.5 py-0.5 text-red-800 ring-1 ring-inset ring-red-200'
                            : active
                              ? 'text-white/75'
                              : 'text-ink-muted'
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
                <div className="px-3 pb-1 text-xs font-medium text-ink-muted">
                  Hệ thống
                </div>
                {systemNavItems.map((item) => {
                  const active = activeTab === item.id || (activeTab === 'warehouse' && item.id === 'inspection');
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={(e) => handleNavClick(e, item.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                        active
                          ? 'bg-ink-accent font-semibold text-white'
                          : 'font-medium text-slate-700 hover:bg-white hover:text-ink-charcoal'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <FeatureIcon name={item.id} size="navigation" inherit active={active} />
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
                    <div className="text-xs text-ink-muted">{roleMeta.shortLabel}</div>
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
                const active = activeTab === item.id || (activeTab === 'warehouse' && item.id === 'inspection');
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.id)}
                    className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold ${
                      active
                        ? 'bg-ink-accent text-white'
                        : 'text-slate-800 hover:bg-ink-paper'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <FeatureIcon name={item.id} size="navigation" inherit active={active} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className={`tabular-nums text-xs font-medium ${active ? 'text-white/75' : 'text-ink-muted'}`}>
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
                  className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-800"
                >
                  <Siren size={18} weight="fill" aria-hidden="true" />
                  <span>Báo khung gấp</span>
                </button>
              )}

              {systemNavItems.length > 0 && (
                <div className="mt-3 border-t border-ink-border pt-3 space-y-1">
                  <div className="px-3 pb-1 text-xs font-medium text-ink-muted">Hệ thống</div>
                  {systemNavItems.map((item) => {
                    const active = activeTab === item.id || (activeTab === 'warehouse' && item.id === 'inspection');
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => handleNavClick(e, item.id)}
                        className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold ${
                          active
                            ? 'bg-ink-accent text-white'
                            : 'text-slate-800 hover:bg-ink-paper'
                        }`}
                      >
                        <FeatureIcon name={item.id} size="navigation" inherit active={active} />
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

      {/* Thanh điều hướng dưới (điện thoại) */}
      <nav
        aria-label="Điều hướng nhanh di động"
        className="fixed bottom-0 inset-x-0 z-30 flex w-full max-w-full overflow-x-hidden border-t border-ink-border bg-white text-ink-muted pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {mobileBottomTabs.map((item) => {
          const active = activeTab === item.id || (activeTab === 'warehouse' && item.id === 'inspection');
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={active ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, item.id)}
              className={`relative flex min-w-0 flex-1 min-h-14 flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-medium transition-colors ${
                active ? 'font-semibold text-ink-accent' : 'text-ink-muted active:bg-ink-paper'
              }`}
            >
              <span className={`relative rounded-lg px-3.5 py-1 transition-colors ${active ? 'bg-ink-accent text-white' : ''}`}>
                <FeatureIcon name={item.id} size="navigation" inherit active={active} />
                {item.badge !== undefined && (
                  <span
                    className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-md px-1 tabular-nums text-xs leading-none font-medium text-white ${
                      item.badgeAlert ? 'bg-red-700' : 'bg-ink-accent'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full leading-tight">{item.mobileLabel}</span>
            </a>
          );
        })}

        {hasMoreMobileTabs && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Mở thêm mục điều hướng"
            className="relative flex min-w-0 flex-1 min-h-14 flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-medium text-ink-muted active:bg-ink-paper"
          >
            <span className="rounded-lg px-3.5 py-1">
              <List size={20} aria-hidden="true" />
            </span>
            <span className="max-w-full truncate leading-tight">Thêm</span>
          </button>
        )}
      </nav>
    </div>
  );
};
