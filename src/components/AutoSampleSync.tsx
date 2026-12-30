import { useEffect, useRef } from 'react';
import { getDataSourceInfo } from '../services/dataAdapter';
import { getAuthToken, isServerApiMode, serverApiRequest } from '../services/serverSync';
import { useKhungBan } from '../store/useKhungBanStore';
import { parseSampleExcelFile } from '../utils/excelUtils';

// v5: nạp lại một lần để trả đúng công nghệ cho mẫu và tách phiếu cũ gộp nhiều hình in.
const MARKER_KEY = 'ink_sample_file_synced_at_v5';
const POLL_MS = 60_000;

/**
 * Tự nạp danh sách mã mẫu từ file Phòng Mẫu mà server đã tải về.
 * Chỉ nạp khi file trên server đổi; mã đã có trong kế hoạch mẫu thì bỏ qua.
 */
export function AutoSampleSync() {
  const { importSampleRows } = useKhungBan();
  const importRef = useRef(importSampleRows);
  importRef.current = importSampleRows;

  useEffect(() => {
    if (!isServerApiMode()) return;
    let stopped = false;
    let running = false;

    const check = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const meta = await serverApiRequest<{ name: string; syncedAt: string }>('/sharepoint/sample-file?meta=1');
        if (!meta.ok || !meta.data) return; // server chưa có file thì thôi
        if (localStorage.getItem(MARKER_KEY) === meta.data.syncedAt) return;
        const token = getAuthToken();
        const res = await fetch(`${getDataSourceInfo().apiBaseUrl}/sharepoint/sample-file`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (!res.ok) return;
        const file = new File([await res.blob()], meta.data.name, { type: 'application/octet-stream' });
        const parsed = await parseSampleExcelFile(file);
        if (stopped || !parsed.valid || parsed.rows.length === 0) return;
        importRef.current([...parsed.rows, ...(parsed.history ?? [])], parsed.meta?.format ?? 'STANDARD', true, true);
        localStorage.setItem(MARKER_KEY, meta.data.syncedAt);
      } catch {
        // lần sau thử lại
      } finally {
        running = false;
      }
    };

    // Đợi dữ liệu chung tải xong rồi mới nạp, để không ghi đè trạng thái cũ.
    const first = window.setTimeout(() => void check(), 20_000);
    const timer = window.setInterval(() => void check(), POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
