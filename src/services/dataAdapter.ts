import { KhungBanState } from '../store/useKhungBanStore';

export type DataMode = 'local' | 'api';

export interface DataSourceInfo {
  mode: DataMode;
  apiBaseUrl: string;
  sharePointSampleUrl: string;
  syncIntervalSec: number;
  statusLabel: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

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

/**
 * Standard REST contract for linking Inkava Screen Ops with:
 * - INK-P2 Laravel Backend (KHSX & TLKT)
 * - SharePoint Lists / Excel Online (via Graph API or Power Automate webhook)
 * - Other internal factory ERP / MES modules
 */
export const API_ENDPOINTS = {
  bootstrap: '/bootstrap',               // GET: loads demands, requests, days, disposals, notifications, auditLogs
  syncKhsx: '/khsx/sync',                // POST: webhook/trigger to pull latest KHSX from internal API / ERP
  syncSharePointSamples: '/samples/sharepoint-sync', // POST: pull latest Sample Plan rows from SharePoint file
  inspectGroupSize: '/inspections',      // POST: record real warehouse inspection (DU_KHUNG / CAN_CANH)
  createRequest: '/requests',            // POST: create prep / ad-hoc request (Ad-hoc auto-priority, no approval)
  scheduleRequest: (id: string) => `/requests/${id}/schedule`, // PATCH: assign plannedDate + plannedShift
  savePartialProgress: (id: string) => `/requests/${id}/partial`, // PATCH: save partial frame checklist when interrupted
  completeRequest: (id: string) => `/requests/${id}/complete`, // PATCH: mark DA_XONG (all frames verified)
  createDisposal: '/disposals',          // POST: propose NG frame disposal (SX_LEAD)
  scanInactiveOkFrames: '/disposals/scan-inactive-3m', // GET: auto-suggest OK frames with >=3 months no KHSX runs
  decideDisposal: (id: string) => `/disposals/${id}/decide`,   // PATCH: approve/reject NG (TT Canh khung) or OK (Kế hoạch)
  executeDisposal: (id: string) => `/disposals/${id}/execute`, // PATCH: SX_LEAD / TT Canh khung confirms emulsion strip
  importSamples: '/samples/import',      // POST: bulk import validated sample rows (fallback Excel upload)
  toggleOvertime: (date: string) => `/capacity/${date}/overtime`, // PATCH: toggle OT capacity
} as const;

export async function fetchBootstrapFromApi(): Promise<Partial<KhungBanState> | null> {
  const info = getDataSourceInfo();
  if (info.mode !== 'api') return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${info.apiBaseUrl}${API_ENDPOINTS.bootstrap}`, {
      headers: { Accept: 'application/json' },
      credentials: 'include',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`API bootstrap failed (${res.status})`);
    }
    return (await res.json()) as Partial<KhungBanState>;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function postApiEvent<T = unknown>(
  endpoint: string,
  method: 'POST' | 'PATCH' | 'PUT',
  payload: unknown
): Promise<T | null> {
  const info = getDataSourceInfo();
  if (info.mode !== 'api') return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${info.apiBaseUrl}${endpoint}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`API ${method} ${endpoint} failed (${res.status})`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}
