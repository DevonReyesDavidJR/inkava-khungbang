import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CloudArrowDown, UploadSimple } from '@phosphor-icons/react';
import { getPermissions } from '../auth/permissions';
import { getDataSourceInfo, normalizeImportUrl } from '../services/dataAdapter';
import { fetchSampleFile } from '../services/sampleFileApi';
import { useKhungBan } from '../store/useKhungBanStore';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { parseSampleExcelFile, type SampleParseResult } from '../utils/excelUtils';
import { FeatureIcon } from './FeatureIcon';

interface SampleFilePreview {
  result: SampleParseResult;
  sourceName: string;
  apiUrl?: string;
}

export function SampleFileImport({ children, title = 'Nhập file Phát Triển Mẫu' }: { children?: (onSaveLink: (url: string) => void) => ReactNode; title?: string }) {
  const { currentRole, importSourceUrls, importSampleRows } = useKhungBan();
  const canUpload = getPermissions(currentRole).canUploadSample;
  const apiUrl = normalizeImportUrl(importSourceUrls?.['phat-trien-mau'] ?? getDataSourceInfo().sharePointSampleUrl);
  const inputRef = useRef<HTMLInputElement>(null);
  const readRef = useRef<AbortController | null>(null);
  const [reading, setReading] = useState(false);
  const [inspectedFile, setInspectedFile] = useState<SampleFilePreview | null>(null);
  const [readError, setReadError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const preview = inspectedFile?.apiUrl && inspectedFile.apiUrl !== apiUrl ? null : inspectedFile;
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
    if (inputRef.current) inputRef.current.value = '';
  };

  const readFile = async (source: File | string) => {
    if (!canUpload) return;
    clearPreview();
    const controller = new AbortController();
    const sourceUrl = typeof source === 'string' ? source : undefined;
    readRef.current = controller;
    setReading(true);
    const timer = sourceUrl ? window.setTimeout(() => controller.abort('timeout'), 30_000) : undefined;

    try {
      const file = typeof source === 'string' ? await fetchSampleFile(source, controller.signal) : source;
      window.clearTimeout(timer);
      const parsed = await parseSampleExcelFile(file);
      if (readRef.current === controller && !controller.signal.aborted) {
        setInspectedFile({ result: parsed, sourceName: sourceUrl ? 'API Phát Triển Mẫu' : file.name, apiUrl: sourceUrl });
      }
    } catch (error) {
      if (readRef.current === controller) {
        if (controller.signal.reason === 'timeout') {
          setReadError('Hết thời gian tải file từ API Phát Triển Mẫu.');
        } else if (!controller.signal.aborted) {
          setReadError(error instanceof Error && sourceUrl ? error.message : 'Không đọc được file Phát Triển Mẫu. Kiểm tra định dạng và thử lại.');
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
    const { count, frames } = importSampleRows(result.rows, result.meta?.format ?? 'STANDARD', Boolean(preview.apiUrl));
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
    <section className="space-y-4 rounded-[2px] border border-ink-border bg-white p-5">
      <div className="flex items-center gap-2.5">
        <FeatureIcon name="samples" size="section" />
        <h2 className="text-base font-bold text-ink-charcoal">{title}</h2>
      </div>

      {children?.(handleSavedLink)}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={!canUpload || reading || !apiUrl}
          onClick={() => { if (apiUrl) void readFile(apiUrl); }}
          className="inline-flex min-h-11 items-center gap-2 rounded-[2px] bg-ink-cobalt px-4 text-sm font-bold text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
        >
          <CloudArrowDown size={19} aria-hidden="true" />
          Đọc file từ API
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void readFile(file);
          }}
          aria-label="Chọn file Phát Triển Mẫu đã tải về"
          className="hidden"
        />
        <button
          type="button"
          disabled={!canUpload || reading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-11 items-center gap-2 rounded-[2px] border border-ink-border px-4 text-sm font-semibold text-ink-charcoal hover:bg-ink-well disabled:opacity-45"
        >
          <UploadSimple size={18} aria-hidden="true" />
          Chọn file đã tải từ server
        </button>
      </div>

      {!apiUrl && <p className="text-xs text-ink-muted">Link tải file Phát Triển Mẫu được lưu trong Admin → API &amp; nhập dữ liệu.</p>}
      {reading && <p role="status" className="text-sm text-ink-muted">Đang đọc file Phát Triển Mẫu…</p>}
      {readError && <p role="alert" className="rounded-[2px] border border-red-200 bg-red-50 p-3 text-sm text-red-900">{readError}</p>}
      {importMessage && <p role="status" className="rounded-[2px] border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">{importMessage}</p>}

      {preview && result?.valid && (
        <div className="space-y-3 rounded-[2px] border border-ink-border bg-ink-paper p-3">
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
                className="min-h-10 rounded-[2px] bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Nhập vào kế hoạch
              </button>
            )}
          </div>
          {result.rows.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs font-semibold text-ink-cobalt">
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
                        <td className="p-1.5 font-mono">{row.maMau}</td>
                        <td className="p-1.5">{row.khachHang}</td>
                        <td className="p-1.5 font-mono">{row.ngayCanMau}</td>
                        <td className="p-1.5 text-right font-mono">{row.soMau}</td>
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
        <div role="alert" className="space-y-2 rounded-[2px] border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <p className="font-bold">Cần kiểm tra {result.errors.length} lỗi trong file</p>
          <ul className="list-disc space-y-1 pl-4">
            {result.errors.slice(0, 10).map((error, index) => (
              <li key={index}>Dòng {error.row} · {error.column} · {error.message}</li>
            ))}
          </ul>
          {result.errors.length > 10 && <p>Đang hiển thị 10 lỗi đầu tiên.</p>}
        </div>
      )}
    </section>
  );
}
