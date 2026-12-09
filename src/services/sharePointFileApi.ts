import type { ImportSource } from '../types/khungban';
import { MAX_UPLOAD_BYTES } from '../utils/excelUtils';
import { getDataSourceInfo, normalizeImportUrl } from './dataAdapter';
import { getAuthToken, isServerApiMode } from './serverSync';

type SharePointSource = Exclude<ImportSource, 'ke-hoach'>;
const SHAREPOINT_HOST = /^[a-z0-9-]+\.sharepoint\.com$/i;
export const SHAREPOINT_TIMEOUT_MS = 65_000;

function isSharePointLink(url: string) {
  return !url.startsWith('/') && /(?:^|\.)sharepoint\.com\.?$/i.test(new URL(url).hostname);
}

export function normalizeSharePointImportUrl(value: string, source: SharePointSource): string | null {
  const url = normalizeImportUrl(value);
  if (!url) return url;
  if (!isSharePointLink(url)) return source === 'phat-trien-mau' ? url : null;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.port && SHAREPOINT_HOST.test(parsed.hostname) ? parsed.href : null;
}

export async function fetchSharePointFile(url: string, source: SharePointSource, signal: AbortSignal): Promise<File> {
  const fileUrl = normalizeSharePointImportUrl(url, source);
  if (fileUrl === null || (!fileUrl && source !== 'phong-bang')) throw new Error('Cần link SharePoint hợp lệ để đọc file Excel.');
  if (fileUrl && !isSharePointLink(fileUrl)) return fetchDirectSampleFile(fileUrl, signal);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const serverMode = isServerApiMode();
  const endpoint = serverMode
    ? `${getDataSourceInfo().apiBaseUrl}/sharepoint/source-file`
    : '/api/sharepoint/source-file';
  if (serverMode) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url: fileUrl, source }),
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Không kết nối được máy chủ đọc file SharePoint.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || `Máy chủ đọc SharePoint trả về HTTP ${response.status}.`);
  }
  const name = response.headers.get('X-Sp-File-Name');
  if (!name) throw new Error('Máy chủ chưa cung cấp dịch vụ đọc file SharePoint.');
  return readFileResponse(response, decodeURIComponent(name), source === 'phat-trien-mau' ? MAX_UPLOAD_BYTES : 30 * 1024 * 1024);
}

async function fetchDirectSampleFile(url: string, signal: AbortSignal): Promise<File> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Không tải được file từ API Phát Triển Mẫu. Kiểm tra link và quyền truy cập từ trang web.');
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error(`Link tải file Phát Triển Mẫu bị từ chối (HTTP ${response.status}). Kiểm tra quyền truy cập.`);
  }
  if (!response.ok) throw new Error(`API Phát Triển Mẫu trả về HTTP ${response.status}.`);
  const type = response.headers.get('Content-Type') ?? '';
  if (/\b(html|json)\b/i.test(type)) {
    if (/html/i.test(type)) throw new Error('Link mở trang web hoặc trang đăng nhập. Cần link tải trực tiếp file từ API Phát Triển Mẫu.');
    throw new Error('API trả về JSON. Cần endpoint trả trực tiếp file .xlsx, .xls hoặc .csv.');
  }
  return readFileResponse(response, 'Phát Triển Mẫu', MAX_UPLOAD_BYTES);
}

async function readFileResponse(response: Response, name: string, limit: number): Promise<File> {
  const fileTooLarge = () => new Error(`File vượt giới hạn ${limit / 1024 / 1024} MB.`);
  if (Number(response.headers.get('Content-Length')) > limit) {
    await response.body?.cancel();
    throw fileTooLarge();
  }

  const data = await response.blob();
  if (!data.size) throw new Error('Nguồn dữ liệu trả về file rỗng.');
  if (data.size > limit) throw fileTooLarge();
  return new File([data], name, { type: data.type });
}
