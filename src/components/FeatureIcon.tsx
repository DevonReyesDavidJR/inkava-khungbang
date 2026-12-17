import type { Icon } from '@phosphor-icons/react';
import {
  ChartBar, ClipboardText, CalendarBlank, CalendarCheck, Flask, FrameCorners, Factory, PlugsConnected, Recycle, SquaresFour, UsersThree, Warehouse,
} from '@phosphor-icons/react';

// Một bộ biểu tượng (Phosphor, nét thường) cho toàn app; màu theo chữ phụ.
const icons: Record<string, Icon> = {
  dashboard: SquaresFour,
  inspection: ClipboardText,
  warehouse: Warehouse,
  schedule: CalendarBlank,
  week: CalendarCheck,
  disposal: Recycle,
  reports: ChartBar,
  api: PlugsConnected,
  production: Factory,
  frames: FrameCorners,
  samples: Flask,
  accounts: UsersThree,
};

const sizes = { heading: 24, section: 20, navigation: 18 } as const;

export function FeatureIcon({
  name,
  size = 'heading',
  inherit = false,
  active = false,
}: {
  name: keyof typeof icons | 'dashboard' | 'inspection' | 'warehouse' | 'schedule' | 'week' | 'disposal' | 'reports' | 'api' | 'production' | 'frames' | 'samples' | 'accounts';
  size?: keyof typeof sizes;
  /** Lấy màu chữ của phần tử cha (dùng trong menu để theo trạng thái đang chọn). */
  inherit?: boolean;
  active?: boolean;
}) {
  const Glyph = icons[name] ?? SquaresFour;
  return <Glyph size={sizes[size]} weight={active ? 'fill' : 'regular'} aria-hidden="true" className={inherit ? 'shrink-0' : 'shrink-0 text-ink-muted'} />;
}
