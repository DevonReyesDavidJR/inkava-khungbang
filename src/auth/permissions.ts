import type { AccountPermissionOverrides, UserRole } from '../types/khungban';
import type { NavTab } from '../components/Layout';

export const NAV_TABS: NavTab[] = ['dashboard', 'week', 'inspection', 'warehouse', 'schedule', 'disposal', 'reports', 'api', 'accounts'];

export interface RolePermissions {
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
    defaultTab: 'week',
    allowedTabs: ['week', 'dashboard', 'schedule', 'disposal'],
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
    allowedTabs: ['inspection', 'warehouse', 'week', 'schedule', 'disposal', 'dashboard'],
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
    allowedTabs: ['dashboard', 'week', 'schedule', 'disposal'],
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
    defaultTab: 'dashboard',
    allowedTabs: ['dashboard'],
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
    allowedTabs: ['reports', 'dashboard', 'week', 'schedule', 'disposal'],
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
    allowedTabs: NAV_TABS,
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
export const PERMISSIONS_REV = 3;

/** Bản lưu cũ là snapshot đầy đủ: thêm tab mới (Việc tuần này) và gỡ quyền xếp lịch của Kế hoạch (chỉ xem). */
function migrateOverrides(role: UserRole, overrides: AccountPermissionOverrides): AccountPermissionOverrides {
  if (overrides.baseRev === PERMISSIONS_REV) return overrides;
  const next: AccountPermissionOverrides = { ...overrides };
  const rev = overrides.baseRev ?? 0;
  if (rev < 2) {
    if (next.allowedTabs && ROLE_PERMISSIONS[role].allowedTabs.includes('week') && !next.allowedTabs.includes('week')) {
      next.allowedTabs = [...next.allowedTabs, 'week'];
    }
    if (role === 'PLANNER') delete next.canSchedulePrep;
  }
  // Rev 3: ai đang được kiểm kho khung thì có thêm Kho chứa khung.
  if (rev < 3 && next.allowedTabs?.includes('inspection') && !next.allowedTabs.includes('warehouse')) {
    next.allowedTabs = [...next.allowedTabs, 'warehouse'];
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
