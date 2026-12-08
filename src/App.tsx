import React, { useEffect, useRef, useState } from 'react';
import { KhungBanProvider, useKhungBan } from './store/useKhungBanStore';
import { Layout, NavTab } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { InspectionView } from './components/InspectionView';
import { ScheduleView } from './components/ScheduleView';
import { DisposalView } from './components/DisposalView';
import { SamplePlanView } from './components/SamplePlanView';
import { ReportsView } from './components/ReportsView';
import { AdHocModal } from './components/AdHocModal';
import { ViewStage } from './components/ViewStage';
import { getPermissions } from './auth/permissions';

const VALID_TABS: NavTab[] = ['dashboard', 'inspection', 'schedule', 'disposal', 'sample', 'reports'];

function getTabFromHash(): NavTab {
  const hash = window.location.hash.replace('#', '') as NavTab;
  return VALID_TABS.includes(hash) ? hash : 'dashboard';
}

const AppContent: React.FC = () => {
  const { currentRole } = useKhungBan();
  const perms = getPermissions(currentRole);
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const initial = getTabFromHash();
    return perms.allowedTabs.includes(initial) ? initial : perms.defaultTab;
  });
  const [adHocOpen, setAdHocOpen] = useState(false);
  const prevRoleRef = useRef(currentRole);

  useEffect(() => {
    const onHashChange = () => {
      const next = getTabFromHash();
      setActiveTab((prev) => (perms.allowedTabs.includes(next) ? next : prev));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [perms.allowedTabs]);

  // When user switches role, automatically jump to that role's primary screen
  useEffect(() => {
    if (prevRoleRef.current !== currentRole) {
      prevRoleRef.current = currentRole;
      const target = perms.defaultTab;
      setActiveTab(target);
      setAdHocOpen(false);
      if (window.location.hash !== `#${target}`) {
        window.history.replaceState(null, '', `#${target}`);
      }
    }
  }, [currentRole, perms.defaultTab]);

  const handleNavigate = (tab: NavTab) => {
    if (!perms.allowedTabs.includes(tab)) return;
    setActiveTab(tab);
    if (window.location.hash !== `#${tab}`) {
      window.history.pushState(null, '', `#${tab}`);
    }
  };

  return (
    <>
      <Layout
        activeTab={activeTab}
        onChangeTab={handleNavigate}
        onOpenAdHoc={() => {
          if (perms.canCreateAdHoc) setAdHocOpen(true);
        }}
      >
        <ViewStage viewKey={`${currentRole}-${activeTab}`}>
          {activeTab === 'dashboard' && (
            <DashboardView
              onNavigate={(tab) => handleNavigate(tab as NavTab)}
              onOpenAdHoc={() => {
                if (perms.canCreateAdHoc) setAdHocOpen(true);
              }}
            />
          )}
          {activeTab === 'inspection' && <InspectionView />}
          {activeTab === 'schedule' && <ScheduleView />}
          {activeTab === 'disposal' && <DisposalView />}
          {activeTab === 'sample' && <SamplePlanView />}
          {activeTab === 'reports' && <ReportsView />}
        </ViewStage>
      </Layout>

      {perms.canCreateAdHoc && (
        <AdHocModal open={adHocOpen} onClose={() => setAdHocOpen(false)} />
      )}
    </>
  );
};

export const App: React.FC = () => {
  return (
    <KhungBanProvider>
      <AppContent />
    </KhungBanProvider>
  );
};

export default App;
