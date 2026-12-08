import {
  AppNotification,
  AuditLogEntry,
  DayCapacityConfig,
  DemandOrder,
  DisposalRequest,
  PrepRequest,
  RoleMeta,
  SystemSettings,
  UserRole,
} from '../types/khungban';

export const TODAY = '2026-12-08';

export const ROLES: Record<UserRole, RoleMeta> = {
  CANH_KHUNG_LEAD: {
    id: 'CANH_KHUNG_LEAD',
    label: 'Tổ trưởng phòng canh khung',
    shortLabel: 'TT Canh khung',
    userName: 'Tổ trưởng canh khung (Ca 1)',
    department: 'Phòng canh khung bản',
    permissionsSummary: 'Xếp & chốt kế hoạch canh, xử lý đột xuất, duyệt hủy khung NG',
  },
  SX_LEAD: {
    id: 'SX_LEAD',
    label: 'Tổ trưởng sản xuất (Tổ in)',
    shortLabel: 'TT Sản xuất',
    userName: 'Tổ trưởng SX (Line 3 · OVAL)',
    department: 'Xưởng in lụa',
    permissionsSummary: 'Kiểm tra sẵn sàng tại kho, gửi yêu cầu canh, báo đột xuất (ưu tiên ngay), đề nghị & xác nhận gỡ bản hủy khung',
  },
  PLANNER: {
    id: 'PLANNER',
    label: 'Kế hoạch',
    shortLabel: 'Kế hoạch',
    userName: 'Kế hoạch',
    department: 'Phòng Kế hoạch SX',
    permissionsSummary: 'Người duy nhất sửa KHSX, duyệt hủy khung OK (xét reorder 3 tháng), duyệt ưu tiên quá tải',
  },
  SAMPLE_TEAM: {
    id: 'SAMPLE_TEAM',
    label: 'Phòng mẫu / Phát triển mẫu',
    shortLabel: 'Phòng mẫu',
    userName: 'Phòng mẫu',
    department: 'Phòng Mẫu',
    permissionsSummary: 'Tải lên Excel kế hoạch mẫu, theo dõi tiến độ khung mẫu',
  },
  MANAGER: {
    id: 'MANAGER',
    label: 'Quản lý xưởng / BGĐ',
    shortLabel: 'Quản lý xưởng',
    userName: 'Quản lý xưởng',
    department: 'Ban Giám đốc',
    permissionsSummary: 'Xem báo cáo tải, tồn đọng, tỷ lệ hủy; duyệt tăng ca nâng năng lực',
  },
};

export const INITIAL_SETTINGS: SystemSettings = {
  defaultDailyCapacity: 50,
  sampleMaxPercent: 20,
  bufferDays: 1,
  reorderWindowMonths: 3,
};

export const INITIAL_DAYS: DayCapacityConfig[] = [
  { date: '2026-12-08', label: 'Hôm nay (08/12)', baseCapacity: 50, overtimeApproved: false, overtimeCapacity: 60 },
  { date: '2026-12-09', label: 'Ngày mai (09/12)', baseCapacity: 50, overtimeApproved: false, overtimeCapacity: 60 },
  { date: '2026-12-10', label: 'Thứ Năm (10/12)', baseCapacity: 50, overtimeApproved: false, overtimeCapacity: 60 },
  { date: '2026-12-11', label: 'Thứ Sáu (11/12)', baseCapacity: 50, overtimeApproved: false, overtimeCapacity: 60 },
  { date: '2026-12-12', label: 'Thứ Bảy (12/12)', baseCapacity: 50, overtimeApproved: false, overtimeCapacity: 60 },
];

// Dữ liệu thật: bắt đầu trống, nạp từ API Kế hoạch (kehoach.inkava.com.vn), file SharePoint Phòng Mẫu
// hoặc do người dùng thao tác trực tiếp trên hệ thống.
export const INITIAL_DEMANDS: DemandOrder[] = [];

export const INITIAL_REQUESTS: PrepRequest[] = [];

export const INITIAL_DISPOSALS: DisposalRequest[] = [];

export const INITIAL_NOTIFICATIONS: AppNotification[] = [];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];
