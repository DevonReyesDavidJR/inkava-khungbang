import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './auth/authStore';
import { KhungBanProvider, useKhungBan } from './store/useKhungBanStore';
import { Layout, NavTab } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { SampleOverview } from './components/SampleOverview';
import { SampleRequestView } from './components/SampleRequestView';
import { AdHocModal } from './components/AdHocModal';
import { ViewStage } from './components/ViewStage';
import { LoginView } from './components/LoginView';
import { getPermissions, NAV_TABS } from './auth/permissions';
import { AutoSampleSync } from './components/AutoSampleSync';
import { AutoStockTlktCheck } from './components/AutoStockTlktCheck';
import { AutoScreenRoomTick } from './components/AutoScreenRoomTick';

const InspectionView = lazy(() =>
  import('./components/InspectionView').then((m) => ({ default: m.InspectionView }))
);
const ScheduleView = lazy(() =>
  import('./components/ScheduleView').then((m) => ({ default: m.ScheduleView }))
);
const DisposalView = lazy(() =>
  import('./components/DisposalView').then((m) => ({ default: m.DisposalView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const ApiImportsView = lazy(() =>
  import('./components/ApiImportsView').then((m) => ({ default: m.ApiImportsView }))
);
const AccountsView = lazy(() =>
  import('./components/AccountsView').then((m) => ({ default: m.AccountsView }))
);

/** Địa chỉ luôn ghi đúng trang đang hiện (link cũ, link tới trang không được vào). */
function syncHash(tab: NavTab): void {
  if (window.location.hash !== `#${tab}`) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${tab}`);
  }
}

function getTabFromHash(): NavTab {
  const raw = window.location.hash.replace('#', '');
  const hash = (raw === 'week' ? 'schedule' : raw) as NavTab; // link cũ #week: trang đã gộp vào Kế hoạch chụp
  return NAV_TABS.includes(hash) ? hash : 'dashboard';
}

const ViewLoadingFallback: React.FC = () => (
  <div className="rounded-[2px] border border-ink-border bg-white p-6 text-sm text-ink-muted">
    Đang tải màn hình...
  </div>
);

/** Tắt hoàn toàn chức năng đổi chức vụ; luôn dùng đúng chức vụ của tài khoản đang đăng nhập. */
const ROLE_SWITCH_ENABLED = false;

const AppContent: React.FC = () => {
  const { currentUser, isAdmin, authReady } = useAuth();
  const { currentRole, setCurrentRole } = useKhungBan();

  // Đăng nhập thì lấy chức vụ của tài khoản. Chỉ bản chạy local (vite dev) mới được đổi chức vụ ở thanh trên.
  const prevUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (currentUser && (prevUserIdRef.current !== currentUser.id || (!ROLE_SWITCH_ENABLED && currentRole !== currentUser.role))) {
      prevUserIdRef.current = currentUser.id;
      setCurrentRole(currentUser.role);
    }
    if (!currentUser) {
      prevUserIdRef.current = null;
    }
  }, [currentUser, currentRole, setCurrentRole]);

  const effectiveRole = !ROLE_SWITCH_ENABLED && currentUser ? currentUser.role : currentRole;
  const perms = getPermissions(effectiveRole);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const initial = getTabFromHash();
    return perms.allowedTabs.includes(initial) ? initial : perms.defaultTab;
  });
  const [adHocOpen, setAdHocOpen] = useState(false);
  const prevRoleRef = useRef(effectiveRole);
  const activeTabRef = useRef(activeTab);

  useEffect(() => {
    activeTabRef.current = activeTab;
    syncHash(activeTab);
  }, [activeTab]);

  useEffect(() => {
    const onHashChange = () => {
      const next = getTabFromHash();
      const tab = perms.allowedTabs.includes(next) ? next : activeTabRef.current;
      setActiveTab(tab);
      syncHash(tab);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [perms.allowedTabs]);

  // When role or account changes, jump to that role's primary screen
  useEffect(() => {
    if (prevRoleRef.current !== effectiveRole || !perms.allowedTabs.includes(activeTab)) {
      prevRoleRef.current = effectiveRole;
      const target = perms.defaultTab;
      setActiveTab(target);
      setAdHocOpen(false);
      if (window.location.hash !== `#${target}`) {
        window.history.replaceState(null, '', `#${target}`);
      }
    }
  }, [effectiveRole, perms.defaultTab, perms.allowedTabs, activeTab]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-ink-paper flex items-center justify-center p-6">
        <div className="rounded-[2px] border border-ink-border bg-white px-5 py-4 text-sm font-medium text-ink-muted">
          Đang kết nối máy chủ hệ thống...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginView />;
  }

  const handleNavigate = (tab: NavTab) => {
    if (!perms.allowedTabs.includes(tab)) return;
    setActiveTab(tab);
    if (window.location.hash !== `#${tab}`) {
      window.history.pushState(null, '', `#${tab}`);
    }
  };

  return (
    <>
      {/* Phòng Mẫu chỉ gửi đề nghị: không tự nạp file, không tự tích phiếu. */}
      {effectiveRole !== 'SAMPLE_TEAM' && (
        <>
          <AutoSampleSync />
          <AutoScreenRoomTick />
          <AutoStockTlktCheck />
        </>
      )}
      <Layout
        activeTab={activeTab}
        onChangeTab={handleNavigate}
        onOpenAdHoc={() => {
          if (perms.canCreateAdHoc) setAdHocOpen(true);
        }}
      >
        <ViewStage viewKey={`${currentUser.id}-${effectiveRole}-${activeTab}`}>
          <Suspense fallback={<ViewLoadingFallback />}>
            {activeTab === 'samples' && perms.allowedTabs.includes('samples') && <SampleRequestView />}
            {activeTab === 'dashboard' && effectiveRole === 'SAMPLE_TEAM' && <SampleOverview />}
            {activeTab === 'dashboard' && effectiveRole !== 'SAMPLE_TEAM' && (
              <DashboardView
                onNavigate={(tab) => handleNavigate(tab as NavTab)}
                onOpenAdHoc={() => {
                  if (perms.canCreateAdHoc) setAdHocOpen(true);
                }}
              />
            )}
            {activeTab === 'inspection' && perms.allowedTabs.includes('inspection') && <InspectionView />}
            {/* Kho chứa khung nay là tab của Kiểm kho khung; link #warehouse cũ mở thẳng tab đó. */}
            {activeTab === 'warehouse' && perms.allowedTabs.includes('warehouse') && <InspectionView initialTab="STORE" />}
            {activeTab === 'schedule' && perms.allowedTabs.includes('schedule') && (
              <ScheduleView
                onOpenAdHoc={() => {
                  if (perms.canCreateAdHoc) setAdHocOpen(true);
                }}
              />
            )}
            {activeTab === 'disposal' && perms.allowedTabs.includes('disposal') && <DisposalView />}
            {activeTab === 'reports' && perms.allowedTabs.includes('reports') && <ReportsView />}
            {activeTab === 'api' && perms.allowedTabs.includes('api') && <ApiImportsView />}
            {activeTab === 'accounts' && isAdmin && <AccountsView />}
          </Suspense>
        </ViewStage>
      </Layout>

      {perms.canCreateAdHoc && adHocOpen && (
        <AdHocModal onClose={() => setAdHocOpen(false)} />
      )}
    </>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <KhungBanProvider>
        <AppContent />
      </KhungBanProvider>
    </AuthProvider>
  );
};

export default App;
