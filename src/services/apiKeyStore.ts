import type { ImportSource } from '../types/khungban';

export type ApiKeyHeaderMode = 'X-API-Key' | 'Authorization-Bearer' | 'Query-api_key';

export interface ApiKeyConfig {
  key: string;
  headerMode: ApiKeyHeaderMode;
  updatedAt?: string;
}

export type ApiKeyMap = Partial<Record<ImportSource, ApiKeyConfig>>;

const API_KEYS_STORAGE_KEY = 'ink_p2_api_keys_v1';

export function loadStoredApiKeys(): ApiKeyMap {
  try {
    const raw = localStorage.getItem(API_KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ApiKeyMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function persistStoredApiKeys(map: ApiKeyMap): void {
  try {
    localStorage.setItem(API_KEYS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function getStoredApiKey(source: ImportSource): ApiKeyConfig | null {
  const map = loadStoredApiKeys();
  const cfg = map[source];
  if (cfg && cfg.key?.trim()) {
    return {
      key: cfg.key.trim(),
      headerMode: cfg.headerMode || 'X-API-Key',
      updatedAt: cfg.updatedAt,
    };
  }
  if (source === 'ke-hoach') {
    const envKey = (import.meta.env.VITE_KEHOACH_API_KEY as string | undefined)?.trim();
    if (envKey) {
      return {
        key: envKey,
        headerMode: 'X-API-Key',
        updatedAt: 'Cấu hình sẵn (.env.local)',
      };
    }
  }
  return null;
}

export function applyApiKeyToRequest(
  source: ImportSource,
  url: string,
  baseHeaders: Record<string, string> = {}
): { url: string; headers: Record<string, string>; hasKey: boolean } {
  const cfg = getStoredApiKey(source);
  const headers: Record<string, string> = { ...baseHeaders };
  if (!cfg) {
    return { url, headers, hasKey: false };
  }

  if (cfg.headerMode === 'Authorization-Bearer') {
    headers['Authorization'] = `Bearer ${cfg.key}`;
    return { url, headers, hasKey: true };
  }

  if (cfg.headerMode === 'Query-api_key') {
    const sep = url.includes('?') ? '&' : '?';
    return {
      url: `${url}${sep}api_key=${encodeURIComponent(cfg.key)}`,
      headers,
      hasKey: true,
    };
  }

  // Default: X-API-Key header
  headers['X-API-Key'] = cfg.key;
  return { url, headers, hasKey: true };
}
