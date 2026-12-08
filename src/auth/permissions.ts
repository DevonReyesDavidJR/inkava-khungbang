import { UserRole } from '../types/khungban';
import { NavTab } from '../components/Layout';

export interface RolePermissions {
  defaultTab: NavTab;
  allowedTabs: NavTab[];
  canCreateAdHoc: boolean;       // Đề nghị canh đột xuất (Tổ trưởng SX, Phòng mẫu)
  canInspectWarehouse: boolean;  // Kiểm tra sẵn sàng tại kho (Tổ trưởng SX)
  canEditKhsx: boolean;          // Sửa KHSX: dời lịch, đổi artwork, song song, chốt rập, hủy đơn (Kế hoạch)
  canSchedulePrep: boolean;      // Xếp ngày/ca & báo Đã xong (Tổ trưởng phòng canh khung)
  canApproveOvertime: boolean;   // Duyệt tăng ca nâng năng lực 50 -> 60 (Kế hoạch, Quản lý xưởng)
  canCreateDisposal: boolean;    // Lập đề nghị hủy khung (Tổ trưởng SX, TT Canh khung)
  canApproveNgDisposal: boolean; // Duyệt hủy khung NG (Tổ trưởng phòng canh khung)
  canApproveOkDisposal: boolean; // Duyệt hủy khung OK - xét reorder 3T (Kế hoạch)
  canExecuteDisposal: boolean;   // Thực hiện gỡ bản & thu hồi khung nhôm (Tổ trưởng SX, TT Canh khung)
  canUploadSample: boolean;      // Upload file Excel kế hoạch mẫu (Phòng mẫu)
  canConfigSampleCap: boolean;   // Chỉnh giới hạn % năng lực mẫu (Kế hoạch, Quản lý xưởng)
  canExportSchedule: boolean;    // Xuất Excel kế hoạch canh khung
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  CANH_KHUNG_LEAD: {
    defaultTab: 'dashboard',
    allowedTabs: ['dashboard', 'schedule', 'disposal', 'sample', 'reports'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: true,
    canApproveOvertime: false,
    canCreateDisposal: true,
    canApproveNgDisposal: true,
    canApproveOkDisposal: false,
    canExecuteDisposal: true,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: true,
  },
  SX_LEAD: {
    defaultTab: 'inspection',
    allowedTabs: ['inspection', 'schedule', 'disposal', 'dashboard'],
    canCreateAdHoc: true,
    canInspectWarehouse: true,
    canEditKhsx: false,
    canSchedulePrep: false,
    canApproveOvertime: false,
    canCreateDisposal: true,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: true,
    canUploadSample: false,
    canConfigSampleCap: false,
    canExportSchedule: false,
  },
  PLANNER: {
    defaultTab: 'dashboard',
    allowedTabs: ['dashboard', 'inspection', 'schedule', 'disposal', 'sample', 'reports'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: true,
    canSchedulePrep: false,
    canApproveOvertime: true,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: true,
    canExecuteDisposal: false,
    canUploadSample: false,
    canConfigSampleCap: true,
    canExportSchedule: true,
  },
  SAMPLE_TEAM: {
    defaultTab: 'sample',
    allowedTabs: ['sample', 'schedule', 'dashboard'],
    canCreateAdHoc: true,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canApproveOvertime: false,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: false,
    canUploadSample: true,
    canConfigSampleCap: false,
    canExportSchedule: false,
  },
  MANAGER: {
    defaultTab: 'reports',
    allowedTabs: ['reports', 'dashboard', 'schedule', 'disposal'],
    canCreateAdHoc: false,
    canInspectWarehouse: false,
    canEditKhsx: false,
    canSchedulePrep: false,
    canApproveOvertime: true,
    canCreateDisposal: false,
    canApproveNgDisposal: false,
    canApproveOkDisposal: false,
    canExecuteDisposal: false,
    canUploadSample: false,
    canConfigSampleCap: true,
    canExportSchedule: true,
  },
};

export function getPermissions(role: UserRole): RolePermissions {
  return ROLE_PERMISSIONS[role];
}
