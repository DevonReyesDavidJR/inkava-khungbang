import { getDataSourceInfo } from './dataAdapter';

const AUTH_TOKEN_KEY = 'ink_p2_screenops_token_v1';

export function isServerApiMode(): boolean {
  return getDataSourceInfo().mode === 'api';
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

const DEVICE_KEY = 'ink_device_id';
let deviceId = '';

/** Trang đang xem và mã máy, gửi kèm lần hỏi dữ liệu định kỳ để admin biết ai đang dùng app. */
export function presenceQuery(): string {
  if (!deviceId) {
    // Không dùng crypto.randomUUID: app chạy http trong mạng nội bộ thì không có.
    const fresh = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      deviceId = localStorage.getItem(DEVICE_KEY) || fresh;
      localStorage.setItem(DEVICE_KEY, deviceId);
    } catch {
      deviceId = fresh;
    }
  }
  return `device=${deviceId}&tab=${encodeURIComponent(window.location.hash.slice(1))}`;
}

interface ApiJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export async function serverApiRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
    withAuth?: boolean;
  } = {}
): Promise<ApiJsonResult<T>> {
  const { apiBaseUrl } = getDataSourceInfo();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.withAuth !== false) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`${apiBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      signal: options.signal,
    });
    const json = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error || `Máy chủ trả về mã lỗi HTTP ${res.status}.`,
      };
    }
    return { ok: true, status: res.status, data: json };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Không kết nối được máy chủ lưu trữ nội bộ. Kiểm tra mạng LAN hoặc trạng thái server.',
    };
  }
}
