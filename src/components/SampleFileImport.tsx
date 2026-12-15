import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getPermissions } from '../auth/permissions';
import { getDataSourceInfo } from '../services/dataAdapter';
import { fetchSharePointFile, normalizeSharePointImportUrl, SHAREPOINT_TIMEOUT_MS } from '../services/sharePointFileApi';
import { useKhungBan } from '../store/useKhungBanStore';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { parseSampleExcelFile, type SampleExcelRow, type SampleParseResult } from '../utils/excelUtils';
import { FeatureIcon } from './FeatureIcon';
import { KehoachFrameListDialog } from './KehoachFrameListDialog';

interface SampleFilePreview {
  result: SampleParseResult;
  sourceName: string;
  apiUrl: string;
}

export function SampleFileImport({
  children,
  title = 'Nhập file Phát Triển Mẫu',
}: {
  children?: (ctx: { onSaveLink: (url: string) => void; onSyncNow: (url: string) => Promise<void>; syncing: boolean }) => ReactNode;
  title?: string;
}) {
  const { currentRole, importSourceUrls, importSampleRows } = useKhungBan();
  const canUpload = getPermissions(currentRole).canUploadSample;
  // Chế độ server: link cố định trên server, trình duyệt gửi link trống.
  const apiUrl = isServerApiMode()
    ? ''
    : normalizeSharePointImportUrl(importSourceUrls?.['phat-trien-mau'] ?? getDataSourceInfo().sharePointSampleUrl, 'phat-trien-mau');
  const readRef = useRef<AbortController | null>(null);
  const [reading, setReading] = useState(false);
  const [inspectedFile, setInspectedFile] = useState<SampleFilePreview | null>(null);
  const [readError, setReadError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const [inspectedRow, setInspectedRow] = useState<SampleExcelRow | null>(null);
  const closeFrameList = useCallback(() => setInspectedRow(null), []);
  const preview = inspectedFile?.apiUrl === apiUrl ? inspectedFile : null;
  const result = preview?.result;
  const totalFrames = result?.rows.reduce((sum, row) => sum + row.soMau, 0) ?? 0;

  useEffect(() => () => {
    readRef.current?.abort();
    readRef.current = null;
  }, []);

  const clearPreview = () => {
    readRef.current?.abort();
    readRef.current = null;
    setReading(false);
    setInspectedFile(null);
    setReadError('');
    setImportMessage('');
  };

  const readFile = async (sourceUrl: string) => {
    if (!canUpload) return;
    clearPreview();
    const controller = new AbortController();
    readRef.current = controller;
    setReading(true);
    const timer = window.setTimeout(() => controller.abort('timeout'), SHAREPOINT_TIMEOUT_MS);

    try {
      const file = await fetchSharePointFile(sourceUrl, 'phat-trien-mau', controller.signal);
      window.clearTimeout(timer);
      const parsed = await parseSampleExcelFile(file);
      if (readRef.current === controller && !controller.signal.aborted) {
        setInspectedFile({ result: parsed, sourceName: file.name, apiUrl: sourceUrl });
      }
    } catch (error) {
      if (readRef.current === controller) {
        if (controller.signal.reason === 'timeout') {
          setReadError('Hết thời gian tải file Phát Triển Mẫu.');
        } else if (!controller.signal.aborted) {
          setReadError(error instanceof Error ? error.message : 'Không đọc được file Phát Triển Mẫu. Kiểm tra định dạng và thử lại.');
        }
      }
    } finally {
      window.clearTimeout(timer);
      if (readRef.current === controller) {
        readRef.current = null;
        setReading(false);
      }
    }
  };

  const handleSavedLink = (url: string) => {
    if (url) void readFile(url);
    else clearPreview();
  };

  const handleImport = () => {
    if (!canUpload || !preview?.result.valid || preview.result.rows.length === 0) return;
    const { result } = preview;
    const { count, frames } = importSampleRows(result.rows, result.meta?.format ?? 'STANDARD', true);
    if (isServerApiMode()) {
      void serverApiRequest('/api-sync-log', {
        method: 'POST',
        body: {
          source: 'phat-trien-mau',
          refCode: preview.sourceName,
          season: result.meta?.format ?? 'STANDARD',
          itemCount: result.rows.length,
          rawPayload: {
            sourceName: preview.sourceName,
            importedCount: count,
            totalFrames: frames,
            meta: result.meta ?? null,
            rows: result.rows,
          },
        },
      });
    }
    const existing = result.rows.length - count;
    setImportMessage(
      count > 0
        ? `Đã nhập ${count} nhóm mẫu (${frames} khung).${existing > 0 ? ` ${existing} nhóm đã có trong kế hoạch.` : ''}`
        : 'Các nhóm mẫu trong file đã có trong kế hoạch.'
    );
    setInspectedFile(null);
  };

  return (
    <section className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink-charcoal">
          <FeatureIcon name="samples" size="section" />
          {title}
        </h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          Gắn link file hoặc thư mục SharePoint Phát Triển Mẫu và bấm Đồng bộ ngay để đọc danh sách khung mẫu.
        </p>
      </div>

      {children?.({
        onSaveLink: handleSavedLink,
        onSyncNow: readFile,
        syncing: reading,
      })}

      {reading && <p role="status" className="text-xs font-medium text-ink-muted">Đang đồng bộ dữ liệu từ file SharePoint…</p>}
      {readError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{readError}</p>}
      {importMessage && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">{importMessage}</p>}

      {preview && result?.valid && (
        <div className="space-y-3 rounded-lg border border-ink-border bg-ink-paper p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="break-all text-sm font-semibold text-ink-charcoal">{preview.sourceName}{result.meta && ` · Sheet ${result.meta.sheetName}`}</p>
              <p className="text-xs text-ink-muted">
                {result.rows.length} nhóm mẫu chờ xử lý · {totalFrames} khung
                {result.meta?.format === 'INKAVA_MAU' && ` · ${result.meta.skippedCompleted.toLocaleString('vi-VN')} dòng đã hoàn thành`}
              </p>
            </div>
            {result.rows.length > 0 && (
              <button
                type="button"
                disabled={!canUpload}
                onClick={handleImport}
                className="min-h-9 rounded-lg bg-ink-cobalt px-3 text-sm font-semibold text-white hover:bg-ink-cobalt-hover"
              >
                Nhập vào kế hoạch
              </button>
            )}
          </div>
          {result.rows.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs font-medium text-ink-cobalt">
                Xem {Math.min(result.rows.length, 10)} nhóm đầu
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full whitespace-nowrap text-left text-xs">
                  <thead className="border-b border-ink-border text-ink-muted">
                    <tr>
                      <th scope="col" className="p-1.5">REF</th>
                      <th scope="col" className="p-1.5">Khách hàng</th>
                      <th scope="col" className="p-1.5">Ngày cần</th>
                      <th scope="col" className="p-1.5 text-right">Số khung</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-border">
                    {result.rows.slice(0, 10).map((row, index) => (
                      <tr key={index}>
                        <td className="p-1.5 tabular-nums">
                          <button type="button" aria-haspopup="dialog" aria-label={`Đối chiếu khung mã ${row.maMau}`} onClick={() => setInspectedRow(row)} className="font-semibold text-ink-cobalt underline underline-offset-2">
                            {row.maMau}
                          </button>
                        </td>
                        <td className="p-1.5">{row.khachHang}</td>
                        <td className="p-1.5 tabular-nums">{row.ngayCanMau}</td>
                        <td className="p-1.5 text-right tabular-nums">{row.soMau}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}

      {result && !result.valid && (
        <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <p className="font-semibold">Cần kiểm tra {result.errors.length} lỗi trong file</p>
          <ul className="list-disc space-y-1 pl-4">
            {result.errors.slice(0, 10).map((error, index) => (
              <li key={index}>Dòng {error.row} · {error.column} · {error.message}</li>
            ))}
          </ul>
          {result.errors.length > 10 && <p>Đang hiển thị 10 lỗi đầu tiên.</p>}
        </div>
      )}

      {inspectedRow && <KehoachFrameListDialog
        key={inspectedRow.maMau}
        styleCode={inspectedRow.maMau}
        samples={[{ customer: inspectedRow.khachHang, technology: inspectedRow.congNghe, neededDate: inspectedRow.ngayCanMau }]}
        onClose={closeFrameList}
      />}
    </section>
  );
}
