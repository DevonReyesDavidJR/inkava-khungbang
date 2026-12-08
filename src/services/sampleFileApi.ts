import { normalizeImportUrl } from './dataAdapter';
import { MAX_UPLOAD_BYTES } from '../utils/excelUtils';

export async function fetchSampleFile(url: string, signal: AbortSignal): Promise<File> {
  const fileUrl = normalizeImportUrl(url);
  if (!fileUrl) throw new Error('Cần lưu link API tải file trong mục Phát Triển Mẫu của Admin.');

  let response: Response;
  try {
    response = await fetch(fileUrl, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Không tải được file từ API Phát Triển Mẫu. Kiểm tra link và quyền truy cập từ trang web.');
  }

  if (!response.ok) throw new Error(`API Phát Triển Mẫu trả về HTTP ${response.status}.`);
  const type = response.headers.get('Content-Type') ?? '';
  if (/\b(html|json)\b/i.test(type)) {
    if (/html/i.test(type)) throw new Error('Link mở trang web hoặc trang đăng nhập. Cần link tải trực tiếp file từ API Phát Triển Mẫu.');
    throw new Error('API trả về JSON. Cần endpoint trả trực tiếp file .xlsx, .xls hoặc .csv.');
  }
  if (Number(response.headers.get('Content-Length')) > MAX_UPLOAD_BYTES) {
    throw new Error('File từ API vượt giới hạn 10 MB.');
  }

  const data = await response.blob();
  if (!data.size) throw new Error('API Phát Triển Mẫu trả về file rỗng.');
  if (data.size > MAX_UPLOAD_BYTES) throw new Error('File từ API vượt giới hạn 10 MB.');
  return new File([data], 'Phát Triển Mẫu', { type });
}
