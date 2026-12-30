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

function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = CN, 1 = T2 ... 6 = T7
}

export function getWeekMonday(isoDate: string): string {
  const dow = getIsoWeekday(isoDate);
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addIsoDays(isoDate, diffToMonday);
}

/** Ngày sớm nhất rơi vào tuần sau (thứ Hai đến Chủ Nhật kế tiếp). */
export function isNextWeek(days: string[], today = TODAY): boolean {
  const first = days.filter(Boolean).sort()[0];
  return Boolean(first) && getWeekMonday(first) === addIsoDays(getWeekMonday(today), 7);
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

interface FactoryMachineGroup {
  id: string;
  label: string;
  subtitle: string;
  machines: string[];
  aliases: string[];
}

export const FACTORY_MACHINE_GROUPS: FactoryMachineGroup[] = [
  {
    id: 'mtd',
    label: 'MTĐ',
    subtitle: 'Máy in tự động',
    machines: ['MTD1', 'MTD2', 'MTD3', 'MTD4', 'MTD5'],
    aliases: ['mtđ', 'mtd', 'mtd1', 'mtd2', 'mtd3', 'mtd4', 'mtd5', 'máy in tự động'],
  },
  {
    id: 'oval',
    label: 'Oval',
    subtitle: 'Gồm OV14 khi in oval',
    machines: ['OV14', 'OV18', 'OV18M', 'OV24', 'OV28'],
    aliases: ['oval', 'máy oval', 'ov14', 'ov16', 'ov18', 'ov18m', 'ov24', 'ov28'],
  },
  {
    id: 'k3',
    label: 'K3',
    subtitle: 'In lưới',
    machines: ['K3-01', 'K3-02', 'K3-03', 'K3-04'],
    aliases: ['k3', 'k3-01', 'k3-02', 'k3-03', 'k3-04', 'in lưới'],
  },
  {
    id: 'ban',
    label: 'Bàn in tay',
    subtitle: 'B1, B2',
    machines: ['B1', 'B2'],
    aliases: ['bàn in tay', 'bàn', 'ban', 'bàn dài', 'b1', 'b2'],
  },
  {
    id: 'btd',
    label: 'BTĐ',
    subtitle: 'Bán tự động',
    machines: ['BTD-1', 'BTD-2', 'BTD-3'],
    aliases: ['btđ', 'btd', 'btd-1', 'btd-2', 'btd-3', 'bán tự động'],
  },
  {
    id: 'digital',
    label: 'Digital',
    subtitle: 'OV14 (= OV16)',
    machines: ['OV14 (OV16)'],
    aliases: ['digital', 'máy digital'],
  },
];

export const FACTORY_TECH_LABELS: string[] = FACTORY_MACHINE_GROUPS.map((g) => g.label);

/** Kích thước khung nhôm theo công nghệ (Phòng Bảng báo), dùng khi chọn khung hủy. */
const FRAME_SIZES_BY_TECH: Record<string, string[]> = {
  'Bàn in tay': ['40x50 cm', '45x65 cm', '60x80 cm', '67x87 cm', '80x100 cm'],
  Oval: ['60x80 cm', '67x87 cm', '70x100 cm', '90x110 cm'],
  'MTĐ': ['60x80 cm', '67x87 cm', '70x100 cm', '90x110 cm'],
  K3: ['70x1250 cm', '90x1250 cm'],
  'BTĐ': ['50x70 cm', '60x80 cm'],
};

/** Kích thước khung của một công nghệ; công nghệ chưa có danh sách (vd. Digital) thì trả mọi kích thước. */
export function getFrameSizesForTech(tech: string): string[] {
  const list = FRAME_SIZES_BY_TECH[normalizeMachineTechLabel(tech)] ?? FRAME_SIZES_BY_TECH[tech];
  if (list) return list;
  return Array.from(new Set(Object.values(FRAME_SIZES_BY_TECH).flat())).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
}

function normalizeMachineTechLabel(segment: string): string {
  const clean = segment.trim();
  if (!clean) return 'Chưa gán máy';
  const parenIdx = clean.indexOf('(');
  const head = (parenIdx > 0 ? clean.slice(0, parenIdx) : clean).trim();
  const lowerHead = head.toLowerCase();
  const lowerFull = clean.toLowerCase();

  for (const group of FACTORY_MACHINE_GROUPS) {
    if (
      group.aliases.some(
        (alias) =>
          lowerHead === alias ||
          lowerHead.startsWith(`${alias}-`) ||
          lowerHead.startsWith(`${alias} `) ||
          lowerFull === alias
      )
    ) {
      return group.label;
    }
  }
  return head || clean;
}

export function getMachineTechnologies(machine?: string | null): string[] {
  const raw = (machine ?? '').trim();
  if (!raw || raw.toLowerCase() === 'chưa gán máy') return ['Chưa gán máy'];
  const parts = raw
    .split('/')
    .map((segment) => normalizeMachineTechLabel(segment))
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : ['Chưa gán máy'];
}

export function getMachineTechnology(machine?: string | null): string {
  return getMachineTechnologies(machine)[0];
}

export function buildRollingDays(refIso: string, count = 6): DayCapacityConfig[] {
  // Hiển thị cố định theo tuần lịch (Thứ 2 -> Thứ 7 của tuần hiện tại), không trượt 7 ngày từ hôm nay.
  const monday = getWeekMonday(refIso);
  const tomorrow = addIsoDays(refIso, 1);
  const result: DayCapacityConfig[] = [];
  let offset = 0;
  while (result.length < count) {
    const date = addIsoDays(monday, offset);
    offset += 1;
    const dow = getIsoWeekday(date);
    if (dow === 0) continue; // Nghỉ Chủ Nhật (chỉ xếp T2 -> T7)
    const short = formatVnDateFull(date);
    const prefix = date === refIso ? 'Hôm nay' : date === tomorrow ? 'Ngày mai' : WEEKDAY_LABELS[dow];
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

// Live binding: refreshed at midnight by the store so screens left open overnight roll over to the new day.
export let TODAY = getVietnamDate();

export function refreshToday(): boolean {
  const next = getVietnamDate();
  if (next === TODAY) return false;
  TODAY = next;
  return true;
}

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
    label: 'Phòng Mẫu / Phát Triển Mẫu',
    shortLabel: 'Phòng Mẫu',
    userName: 'Phòng Mẫu',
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
