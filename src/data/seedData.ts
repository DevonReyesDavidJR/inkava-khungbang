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
import { getVietnamDate } from '../utils/prepSchedule';

const WEEKDAY_LABELS = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

export function addIsoDays(isoDate: string, offset: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

export function buildWeekDays(startIso: string, count = 7): Array<{ date: string; shortLabel: string; fullLabel: string }> {
  return Array.from({ length: count }, (_, idx) => {
    const date = addIsoDays(startIso, idx);
    const [y, m, d] = date.split('-').map(Number);
    const weekday = WEEKDAY_LABELS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    const prefix = idx === 0 ? 'Hôm nay' : idx === 1 ? 'Ngày mai' : weekday;
    return {
      date,
      shortLabel: `${prefix} (${formatVnDateShort(date)})`,
      fullLabel: `${prefix} (${formatVnDateFull(date)})`,
    };
  });
}

export function formatVnDateShort(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function formatVnDateFull(isoDate?: string | null): string {
  if (!isoDate) return '';
  const clean = isoDate.trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return clean;
  const [, y, m, d] = match;
  return `${d}/${m}/${y}`;
}

export function buildRollingDays(startIso: string, count = 5): DayCapacityConfig[] {
  return Array.from({ length: count }, (_, idx) => {
    const date = addIsoDays(startIso, idx);
    const short = formatVnDateFull(date);
    const [y, m, d] = date.split('-').map(Number);
    const weekday = WEEKDAY_LABELS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    const prefix = idx === 0 ? 'Hôm nay' : idx === 1 ? 'Ngày mai' : weekday;
    return {
      date,
      label: `${prefix} (${short})`,
      baseCapacity: 50,
      overtimeApproved: false,
      overtimeCapacity: 60,
    };
  });
}

export const TODAY = getVietnamDate();

export const ROLES: Record<UserRole, RoleMeta> = {
  CANH_KHUNG_LEAD: {
    id: 'CANH_KHUNG_LEAD',
    label: 'Tổ trưởng phòng căng khung',
    shortLabel: 'TT Căng khung',
    userName: 'Tổ trưởng căng khung',
    department: 'Phòng căng khung bản',
    permissionsSummary: 'Xếp & chốt kế hoạch căng, xử lý đột xuất, duyệt hủy khung NG',
  },
  SX_LEAD: {
    id: 'SX_LEAD',
    label: 'Tổ trưởng sản xuất (Tổ in)',
    shortLabel: 'TT Sản xuất',
    userName: 'Tổ trưởng SX (Line 3 · OVAL)',
    department: 'Xưởng in lụa',
    permissionsSummary: 'Kiểm tra sẵn sàng tại kho, gửi yêu cầu căng, báo đột xuất (ưu tiên ngay), đề nghị & xác nhận gỡ bản hủy khung',
  },
  PLANNER: {
    id: 'PLANNER',
    label: 'Kế hoạch',
    shortLabel: 'Kế hoạch',
    userName: 'Kế hoạch',
    department: 'Phòng Kế hoạch SX',
    permissionsSummary: 'Duyệt hủy khung (3 tháng), dời lịch chụp khung và báo in khẩn',
  },
  SAMPLE_TEAM: {
    id: 'SAMPLE_TEAM',
    label: 'Phòng mẫu / Phát triển mẫu',
    shortLabel: 'Phòng mẫu',
    userName: 'Phòng mẫu',
    department: 'Phòng Mẫu',
    permissionsSummary: 'Theo dõi tiến độ khung mẫu và báo yêu cầu đột xuất',
  },
  MANAGER: {
    id: 'MANAGER',
    label: 'Quản lý xưởng / BGĐ',
    shortLabel: 'Quản lý xưởng',
    userName: 'Quản lý xưởng',
    department: 'Ban Giám đốc',
    permissionsSummary: 'Xem báo cáo vận hành, duyệt tăng ca và chỉnh giới hạn năng lực mẫu',
  },
  ADMIN: {
    id: 'ADMIN',
    label: 'Admin',
    shortLabel: 'Admin',
    userName: 'Admin',
    department: 'Quản trị hệ thống',
    permissionsSummary: 'Toàn quyền vận hành và quản lý nguồn API, dữ liệu nhập',
  },
};

export const INITIAL_SETTINGS: SystemSettings = {
  defaultDailyCapacity: 50,
  sampleMaxPercent: 20,
  bufferDays: 1,
  reorderWindowMonths: 3,
};

export const INITIAL_DAYS: DayCapacityConfig[] = buildRollingDays(TODAY, 5);

// Dữ liệu thật: bắt đầu trống, nạp từ API Kế hoạch (kehoach.inkava.com.vn), file SharePoint Phòng Mẫu
// hoặc do người dùng thao tác trực tiếp trên hệ thống.
export const INITIAL_DEMANDS: DemandOrder[] = [];

export const INITIAL_REQUESTS: PrepRequest[] = [];

export const INITIAL_DISPOSALS: DisposalRequest[] = [];

export const INITIAL_NOTIFICATIONS: AppNotification[] = [];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];
