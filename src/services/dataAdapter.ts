export type DataMode = 'local' | 'api';

export interface DataSourceInfo {
  mode: DataMode;
  apiBaseUrl: string;
  sharePointSampleUrl: string;
  syncIntervalSec: number;
  statusLabel: string;
}

export function normalizeImportUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return '';

  try {
    if (trimmed.startsWith('/')) {
      if (/^\/[\\/]/.test(trimmed)) return null;
      const base = 'https://same-origin.invalid';
      const url = new URL(trimmed, base);
      return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : null;
    }
    const url = new URL(trimmed);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

function sanitizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  // Allow same-origin relative paths (/api/...) or explicit https/http origins; reject protocol-relative //
  if (trimmed.startsWith('//')) return '/api/v1/screen-ops';
  if (trimmed.startsWith('/') || /^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed;
  return '/api/v1/screen-ops';
}

export function getDataSourceInfo(): DataSourceInfo {
  const rawMode = (import.meta.env.VITE_DATA_MODE as string | undefined)?.toLowerCase();
  const mode: DataMode = rawMode === 'api' ? 'api' : 'local';
  const apiBaseUrl = sanitizeBaseUrl(
    (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1/screen-ops'
  );
  const sharePointSampleUrl = (
    (import.meta.env.VITE_SHAREPOINT_SAMPLE_URL as string | undefined) || ''
  ).trim();
  const syncIntervalSec = Math.max(5, Number(import.meta.env.VITE_SYNC_INTERVAL_SEC || 10));

  return {
    mode,
    apiBaseUrl,
    sharePointSampleUrl,
    syncIntervalSec,
    statusLabel: mode === 'api' ? 'Trực tuyến · Đồng bộ server' : 'Hệ thống sẵn sàng',
  };
}

/** Link mặc định của 3 nguồn; dùng khi dữ liệu app chưa có link (hoặc bị ghi đè bằng giá trị trống). */
export function getDefaultImportSourceUrls(): Record<'ke-hoach' | 'phong-bang' | 'phat-trien-mau', string> {
  return {
    'ke-hoach': 'https://kehoach.inkava.com.vn/api/public/khung-can-chup',
    'phong-bang': ((import.meta.env.VITE_DEFAULT_PHONG_BANG_URL as string | undefined) ?? '').trim(),
    'phat-trien-mau': (
      ((import.meta.env.VITE_DEFAULT_MAU_URL as string | undefined) || (import.meta.env.VITE_SHAREPOINT_SAMPLE_URL as string | undefined)) ?? ''
    ).trim(),
  };
}

/** Giữ link đã lưu; nguồn nào trống thì điền link mặc định. */
export function withDefaultImportSourceUrls(
  saved?: Partial<Record<'ke-hoach' | 'phong-bang' | 'phat-trien-mau', string>>
) {
  const defaults = getDefaultImportSourceUrls();
  return Object.fromEntries(
    (Object.keys(defaults) as (keyof typeof defaults)[]).map((key) => [key, saved?.[key]?.trim() ? saved[key] : defaults[key]])
  ) as Record<keyof typeof defaults, string>;
}
