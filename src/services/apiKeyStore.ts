import type { ImportSource } from '../types/khungban';
import { isServerApiMode, serverApiRequest } from './serverSync';

export type ApiKeyHeaderMode = 'X-API-Key' | 'Authorization-Bearer' | 'Query-api_key';

export interface ServerApiKeyStatus {
  configured: boolean;
  maskedKey: string | null;
  headerMode: ApiKeyHeaderMode;
  updatedAt: string | null;
  source: 'db' | 'env' | null;
}

const LEGACY_API_KEYS_STORAGE_KEY = 'ink_p2_api_keys_v1';

// Security hygiene: immediately purge any legacy client-side API key cache from localStorage
export function purgeLegacyClientApiKeys(): void {
  try {
    localStorage.removeItem(LEGACY_API_KEYS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

purgeLegacyClientApiKeys();

export async function fetchServerApiKeyStatus(): Promise<ServerApiKeyStatus> {
  if (!isServerApiMode()) {
    return {
      configured: true,
      maskedKey: 'Proxy nội bộ (.env.local)',
      headerMode: 'X-API-Key',
      updatedAt: 'Chế độ dev cục bộ (khóa nằm ở phía Node proxy, không lộ ra trình duyệt)',
      source: 'env',
    };
  }
  const res = await serverApiRequest<ServerApiKeyStatus>('/admin/api-key');
  if (res.ok && res.data) {
    return res.data;
  }
  return {
    configured: false,
    maskedKey: null,
    headerMode: 'X-API-Key',
    updatedAt: null,
    source: null,
  };
}

export async function saveServerApiKey(
  key: string,
  headerMode: ApiKeyHeaderMode
): Promise<{ ok: boolean; status?: ServerApiKeyStatus; error?: string }> {
  if (!isServerApiMode()) {
    return {
      ok: false,
      error: 'Chế độ dev cục bộ đọc khóa trực tiếp từ biến môi trường KEHOACH_API_KEY phía server (.env.local) để không lộ ra trình duyệt.',
    };
  }
  const res = await serverApiRequest<ServerApiKeyStatus>('/admin/api-key', {
    method: 'PUT',
    body: { key: key.trim(), headerMode },
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Không lưu được khóa API lên server.' };
  }
  return { ok: true, status: res.data };
}

export async function deleteServerApiKey(): Promise<{ ok: boolean; status?: ServerApiKeyStatus; error?: string }> {
  if (!isServerApiMode()) {
    return {
      ok: false,
      error: 'Chế độ dev cục bộ đọc khóa từ KEHOACH_API_KEY trong .env.local.',
    };
  }
  const res = await serverApiRequest<ServerApiKeyStatus>('/admin/api-key', {
    method: 'DELETE',
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Không xóa được khóa API trên server.' };
  }
  return { ok: true, status: res.data };
}

// Keep no-op pass-through for non-secret SharePoint links (SharePoint uses browser session/link, not client-exposed API keys)
export function applyApiKeyToRequest(
  _source: ImportSource,
  url: string,
  baseHeaders: Record<string, string> = {}
): { url: string; headers: Record<string, string>; hasKey: boolean } {
  return { url, headers: { ...baseHeaders }, hasKey: false };
}
