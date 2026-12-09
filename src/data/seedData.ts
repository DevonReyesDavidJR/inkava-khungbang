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

export function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = CN, 1 = T2 ... 6 = T7
}

export function getWeekMonday(isoDate: string): string {
  const dow = getIsoWeekday(isoDate);
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addIsoDays(isoDate, diffToMonday);
}

export function buildWeekDays(
  refIso: string,
  scheduledDates?: Set<string>
): Array<{ date: string; shortLabel: string; fullLabel: string; isSundayOvertime?: boolean }> {
  const monday = getWeekMonday(refIso);
  const shortDayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const days: Array<{ date: string; shortLabel: string; fullLabel: string; isSundayOvertime?: boolean }> = [];

  // T2 -> T7 (offsets 0..5)
  for (let i = 0; i < 6; i++) {
    const date = addIsoDays(monday, i);
    const dow = getIsoWeekday(date);
    const prefix = date === TODAY ? 'Hôm nay' : shortDayNames[dow];
    days.push({
      date,
      shortLabel: `${prefix} (${formatVnDateShort(date)})`,
      fullLabel: `${WEEKDAY_LABELS[dow]} (${formatVnDateFull(date)})`,
    });
  }

  // CN (offset 6): chỉ hiển thị khi kế hoạch có xếp tăng ca ngày CN
  const sunday = addIsoDays(monday, 6);
  if (scheduledDates?.has(sunday)) {
    days.push({
      date: sunday,
      shortLabel: `CN tăng ca (${formatVnDateShort(sunday)})`,
      fullLabel: `Chủ Nhật tăng ca (${formatVnDateFull(sunday)})`,
      isSundayOvertime: true,
    });
  }

  return days;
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

export function getMachineTechnologies(machine?: string | null): string[] {
  const raw = (machine ?? '').trim();
  if (!raw || raw.toLowerCase() === 'chưa gán máy') return ['Chưa gán máy'];
  const parts = raw
    .split('/')
    .map((segment) => {
      const s = segment.trim();
      const parenIdx = s.indexOf('(');
      return (parenIdx > 0 ? s.slice(0, parenIdx) : s).trim();
    })
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : ['Chưa gán máy'];
}

export function getMachineTechnology(machine?: string | null): string {
  return getMachineTechnologies(machine)[0];
}

export function buildRollingDays(startIso: string, count = 6): DayCapacityConfig[] {
  const result: DayCapacityConfig[] = [];
  let offset = 0;
  while (result.length < count) {
    const date = addIsoDays(startIso, offset);
    offset += 1;
    const dow = getIsoWeekday(date);
    if (dow === 0) continue; // Nghỉ Chủ Nhật (chỉ xếp T2 -> T7)
    const short = formatVnDateFull(date);
    const prefix = date === startIso ? 'Hôm nay' : result.length === 1 && offset <= 2 ? 'Ngày mai' : WEEKDAY_LABELS[dow];
    result.push({
      date,
      label: `${prefix} (${short})`,
      baseCapacity: 50,
      overtimeApproved: false,
      overtimeCapacity: 60,
    });
  }
  return result;
}

export const TODAY = getVietnamDate();

export const ROLES: Record<UserRole, RoleMeta> = {
  CANH_KHUNG_LEAD: {
    id: 'CANH_KHUNG_LEAD',
    label: 'Tổ trưởng phòng căng khung',
    shortLabel: 'TT Căng khung',
    userName: 'Tổ trưởng căng khung',
    department: 'Phòng căng khung bản',
    permissionsSummary: 'Chụp đủ khung theo ngày, xử lý khung gấp và báo động thiếu khung để Kế hoạch duyệt hủy khung',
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

export const INITIAL_DAYS: DayCapacityConfig[] = buildRollingDays(TODAY, 6);

// Dữ liệu thật: bắt đầu trống, nạp từ API Kế hoạch (kehoach.inkava.com.vn), file SharePoint Phòng Mẫu
// hoặc do người dùng thao tác trực tiếp trên hệ thống.
export const INITIAL_DEMANDS: DemandOrder[] = [];

export const INITIAL_REQUESTS: PrepRequest[] = [];

export const INITIAL_DISPOSALS: DisposalRequest[] = [];

export const INITIAL_NOTIFICATIONS: AppNotification[] = [];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];
