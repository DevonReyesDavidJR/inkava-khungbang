import type { AccountPermissionOverrides, UserRole } from '../types/khungban';
import type { NavTab } from '../components/Layout';

export const NAV_TABS: NavTab[] = ['samples', 'dashboard', 'inspection', 'warehouse', 'schedule', 'disposal', 'reports', 'api', 'accounts'];

interface RolePermissions {
  defaultTab: NavTab;
  allowedTabs: NavTab[];
  canCreateAdHoc: boolean;       // Đề nghị căng đột xuất (Tổ trưởng SX, Phòng mẫu)
  canInspectWarehouse: boolean;  // Kiểm tra sẵn sàng tại kho (Tổ trưởng SX)
  canEditKhsx: boolean;          // Sửa KHSX: dời lịch, đổi artwork, song song, chốt rập, hủy đơn (Kế hoạch)
  canSchedulePrep: boolean;      // Xếp ngày cho phiếu chờ (Kế hoạch, Admin)
  canConfirmPrep: boolean;       // Kiểm & xác nhận hoàn thành khung chụp (Tổ trưởng phòng căng khung, Admin)
  canReschedulePlan: boolean;    // Dời ngày kế hoạch chụp khung (Kế hoạch)
  canApproveOvertime: boolean;   // Duyệt tăng ca nâng năng lực 50 -> 60 (Quản lý xưởng)
  canCreateDisposal: boolean;    // Lập đề nghị hủy khung (Tổ trưởng SX, TT Căng khung)
  canApproveNgDisposal: boolean; // Duyệt hủy khung NG (Tổ trưởng phòng căng khung)
  canApproveOkDisposal: boolean; // Duyệt hủy khung OK - xét reorder 3T (Kế hoạch)
  canExecuteDisposal: boolean;   // Thực hiện gỡ bản & thu hồi khung nhôm (Tổ trưởng SX, TT Căng khung)
  canUploadSample: boolean;      // Nhập file kế hoạch mẫu
  canConfigSampleCap: boolean;   // Chỉnh giới hạn % năng lực mẫu (Kế hoạch, Quản lý xưởng)
  canExportSchedule: boolean;    // Xuất Excel kế hoạch căng khung
  canViewAllNotifications: boolean;
  canManageAccounts: boolean;    // Quản lý tài khoản & phân quyền (chỉ Admin)
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  CANH_KHUNG_LEAD: {
    defaultTab: 'schedule',
    allowedTabs: ['schedule', 'dashboard', 'disposal'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canConfirmPrep: true,
    canReschedulePlan: false,
    canApproveOvertime: false,
    canCreateDisposal: true,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: true,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: false,
    canViewAllNotifications: false,
    canManageAccounts: false,
  },
  SX_LEAD: {
    defaultTab: 'dashboard',
    allowedTabs: ['inspection', 'warehouse', 'schedule', 'disposal', 'dashboard'],
    canCreateAdHoc: true,
    canInspectWarehouse: true,
    canEditKhsx: false,
    canSchedulePrep: false,
    canConfirmPrep: false,
    canReschedulePlan: false,
    canApproveOvertime: false,
    canCreateDisposal: true,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: true,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: false,
    canViewAllNotifications: false,
    canManageAccounts: false,
  },
  PLANNER: {
    defaultTab: 'dashboard',
    allowedTabs: ['dashboard', 'schedule', 'disposal'],
    canCreateAdHoc: true,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canConfirmPrep: false,
    canReschedulePlan: false,
    canApproveOvertime: false,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: true,
    canExecuteDisposal: false,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: false,
    canViewAllNotifications: false,
    canManageAccounts: false,
  },
  SAMPLE_TEAM: {
    defaultTab: 'samples',
    allowedTabs: ['samples', 'dashboard'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canConfirmPrep: false,
    canReschedulePlan: false,
    canApproveOvertime: false,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: false,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: false,
    canViewAllNotifications: false,
    canManageAccounts: false,
  },
  MANAGER: {
    defaultTab: 'reports',
    allowedTabs: ['reports', 'dashboard', 'schedule', 'disposal'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canConfirmPrep: false,
    canReschedulePlan: false,
    canApproveOvertime: true,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: false,
    canUploadSample: false,
    canConfigSampleCap: true,
    canExportSchedule: true,
    canViewAllNotifications: false,
    canManageAccounts: false,
  },
  ADMIN: {
    defaultTab: 'dashboard',
    allowedTabs: NAV_TABS.filter((t) => t !== 'samples'), // chỉ Phòng Mẫu gửi đề nghị mẫu
    canCreateAdHoc: true,
    canInspectWarehouse: true,
    canEditKhsx: true,
    canSchedulePrep: true,
    canConfirmPrep: true,
    canReschedulePlan: true,
    canApproveOvertime: true,
    canCreateDisposal: true,
    canApproveNgDisposal: true,
    canApproveOkDisposal: true,
    canExecuteDisposal: true,
    canUploadSample: true,
    canConfigSampleCap: true,
    canExportSchedule: true,
    canViewAllNotifications: true,
    canManageAccounts: true,
  },
};

let activePermissionOverrides: AccountPermissionOverrides | undefined;

export function setActivePermissionOverrides(overrides?: AccountPermissionOverrides): void {
  activePermissionOverrides = overrides;
}

/** Tăng khi đổi mặc định quyền của vai trò; quyền đã lưu ở bản cũ được chuyển theo (xem migrateOverrides). */
export const PERMISSIONS_REV = 5;

/** Bản lưu cũ là snapshot đầy đủ: chuyển tab theo các lần đổi mặc định (rev 2 đến 5) và gỡ quyền xếp lịch của Kế hoạch (chỉ xem). */
function migrateOverrides(role: UserRole, overrides: AccountPermissionOverrides): AccountPermissionOverrides {
  if (overrides.baseRev === PERMISSIONS_REV) return overrides;
  const next: AccountPermissionOverrides = { ...overrides };
  const rev = overrides.baseRev ?? 0;
  if (rev < 2) {
    // Rev 2 thêm Việc tuần này; trang đó nay gộp vào Kế hoạch chụp (rev 4), nên thêm thẳng Kế hoạch chụp.
    if (next.allowedTabs && ROLE_PERMISSIONS[role].allowedTabs.includes('schedule') && !next.allowedTabs.includes('schedule')) {
      next.allowedTabs = [...next.allowedTabs, 'schedule'];
    }
    if (role === 'PLANNER') delete next.canSchedulePrep;
  }
  // Rev 3: ai đang được kiểm kho khung thì có thêm Kho chứa khung.
  if (rev < 3 && next.allowedTabs?.includes('inspection') && !next.allowedTabs.includes('warehouse')) {
    next.allowedTabs = [...next.allowedTabs, 'warehouse'];
  }
  // Rev 4: Việc tuần này gộp vào Kế hoạch chụp.
  if (rev < 4 && next.allowedTabs?.includes('week')) {
    const tabs = next.allowedTabs.filter((t) => t !== 'week');
    next.allowedTabs = tabs.includes('schedule') ? tabs : [...tabs, 'schedule'];
  }
  // Rev 5: Phòng Mẫu có thêm Đề nghị mẫu.
  if (rev < 5 && role === 'SAMPLE_TEAM' && next.allowedTabs && !next.allowedTabs.includes('samples')) {
    next.allowedTabs = ['samples', ...next.allowedTabs];
  }
  return next;
}

export function resolvePermissions(
  role: UserRole,
  overrides?: AccountPermissionOverrides
): RolePermissions {
  const base = ROLE_PERMISSIONS[role];
  if (role === 'ADMIN' || !overrides) {
    return base;
  }
  overrides = migrateOverrides(role, overrides);

  const validTabs = overrides.allowedTabs
    ? (overrides.allowedTabs.filter((t): t is NavTab =>
        NAV_TABS.includes(t as NavTab) && t !== 'accounts'
      ) as NavTab[])
    : base.allowedTabs;

  const allowedTabs: NavTab[] = validTabs.length > 0 ? validTabs : ['dashboard'];
  const defaultTab = allowedTabs.includes(base.defaultTab) ? base.defaultTab : allowedTabs[0];

  return {
    ...base,
    ...overrides,
    allowedTabs,
    defaultTab,
    canManageAccounts: false,
  };
}

export function getPermissions(role: UserRole): RolePermissions {
  return resolvePermissions(role, activePermissionOverrides);
}
