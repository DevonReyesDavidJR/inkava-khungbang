import React, { useEffect, useRef, useState } from 'react';
import { ArrowSquareOut, ArrowsClockwise, CheckCircle, Warning } from '@phosphor-icons/react';
import {
  fetchKhungByRef,
  getKehoachApiLink,
  mapKehoachResponseToDemandOrders,
  parseKehoachLookup,
  type KehoachKhungResponse,
} from '../services/kehoachApi';
import { useKhungBan } from '../store/useKhungBanStore';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { KehoachPreviewTable } from './KehoachPreviewTable';
import { FeatureIcon } from './FeatureIcon';

interface KehoachImportPanelProps {
  children?: (onSaveLink: (url: string) => void) => React.ReactNode;
  onImport?: (ref: string, message: string) => void;
  title?: string;
  previewEnabled?: boolean;
  savedRef?: { ref: string; seasons: string[] };
}

export function KehoachImportPanel({ children, onImport, savedRef, previewEnabled = true, title = 'Tra cứu và nạp bộ khung từ API Kế hoạch' }: KehoachImportPanelProps) {
  const { importDemandOrdersFromApi } = useKhungBan();
  const apiReadRef = useRef<AbortController | null>(null);
  const [importMessage, setImportMessage] = useState('');
  const [apiRefInput, setApiRefInput] = useState(() => new URLSearchParams(window.location.search).get('ref') ?? '');
  const [apiSeasonInput, setApiSeasonInput] = useState(() => new URLSearchParams(window.location.search).get('season') ?? '');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiResult, setApiResult] = useState<KehoachKhungResponse | null>(null);

  useEffect(() => () => {
    apiReadRef.current?.abort();
    apiReadRef.current = null;
  }, []);

  const clearApiPreview = () => {
    apiReadRef.current?.abort();
    apiReadRef.current = null;
    setApiLoading(false);
    setApiError(null);
    setApiResult(null);
    setImportMessage('');
  };

  const handleFetchKhungApi = async (selection?: { ref?: string; season?: string }) => {
    clearApiPreview();
    let lookup: ReturnType<typeof parseKehoachLookup>;
    try {
      lookup = parseKehoachLookup(selection?.ref ?? apiRefInput);
    } catch (error) {
      setApiError(error instanceof TypeError ? 'URL tra cứu bộ khung không hợp lệ.' : (error as Error).message);
      return;
    }
    if (!lookup.ref) {
      setApiError('Nhập mã hàng (REF) hoặc dán URL có tham số ref.');
      return;
    }
    const targetSeason = (selection?.season ?? lookup.season ?? (selection?.ref ? '' : apiSeasonInput)).trim();
    setApiRefInput(lookup.ref);
    if (selection || lookup.season) setApiSeasonInput(targetSeason);
    const read = new AbortController();
    apiReadRef.current = read;
    setApiLoading(true);
    try {
      const res = await fetchKhungByRef(lookup.ref, targetSeason, read.signal);
      if (apiReadRef.current === read) setApiResult(res);
    } catch (err) {
      if (apiReadRef.current === read) {
        setApiError(err instanceof Error ? err.message : 'Không kết nối được API kehoach.inkava.com.vn.');
      }
    } finally {
      if (apiReadRef.current === read) {
        apiReadRef.current = null;
        setApiLoading(false);
      }
    }
  };

  const handleSavedLink = (url: string) => {
    if (url) {
      void handleFetchKhungApi({ ref: url });
      return;
    }
    clearApiPreview();
    setApiRefInput('');
    setApiSeasonInput('');
  };

  const handleImportApiResult = () => {
    if (apiLoading || !apiResult || apiResult.items.length === 0) return;
    const mapped = mapKehoachResponseToDemandOrders(apiResult);
    const count = importDemandOrdersFromApi(
      mapped,
      `API kehoach.inkava.com.vn (${apiResult.ref} · ${apiResult.season})`
    );
    if (isServerApiMode()) {
      void serverApiRequest('/api-sync-log', {
        method: 'POST',
        body: {
          source: 'ke-hoach',
          refCode: apiResult.ref,
          season: apiResult.season,
          syncRun: apiResult.syncRun,
          itemCount: apiResult.items.length,
          rawPayload: apiResult,
        },
      });
    }
    const message = count > 0
      ? `Đã thêm ${count} mục mới của REF ${apiResult.ref} (${apiResult.season}) vào Kiểm kho.`
      : `Các mục của REF ${apiResult.ref} (${apiResult.season}) đã có trong Kiểm kho.`;
    if (onImport) onImport(apiResult.ref, message);
    else setImportMessage(message);
  };

  return (
    <section className="rounded-[2px] border border-ink-border bg-white p-4 space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <FeatureIcon name="production" size="section" />
          <div>
            <h2 className="text-base font-bold text-ink-charcoal">{title}</h2>
            <p className="text-xs text-ink-muted">
              Tra cứu và nạp mã khung theo REF và mùa từ kehoach.inkava.com.vn.
            </p>
          </div>
        </div>
        {previewEnabled && apiResult && (
          <span className="shrink-0 rounded-[2px] bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
            Sync #{apiResult.syncRun} · {apiResult.asOf}
          </span>
        )}
      </div>

      {children?.(handleSavedLink)}

      {previewEnabled && (
        <>
          {savedRef && (
            <ul aria-label={`Liên kết theo mùa của REF ${savedRef.ref}`} className="flex flex-wrap gap-2">
              {savedRef.seasons.map((season) => (
                <li key={season} className="inline-flex divide-x divide-ink-border rounded-[2px] border border-ink-border">
                  <button
                    type="button"
                    onClick={() => void handleFetchKhungApi({ ref: savedRef.ref, season })}
                    disabled={apiLoading}
                    className="min-h-10 px-2.5 text-xs font-semibold text-ink-cobalt hover:bg-ink-cobalt-soft disabled:opacity-50"
                  >
                    Xem bảng {season}
                  </button>
                  <a
                    href={getKehoachApiLink(savedRef.ref, season)}
                    aria-label={`JSON gốc ${season} (tab mới)`}
                    title={`JSON gốc ${season}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid min-w-10 place-items-center text-ink-muted hover:bg-ink-well hover:text-ink-cobalt"
                  >
                    <ArrowSquareOut size={15} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFetchKhungApi();
            }}
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div className="flex-1 max-w-xs">
              <label htmlFor="api-ref-input" className="mb-1 block text-xs font-semibold text-zinc-700">
                Mã hàng (REF) hoặc URL
              </label>
              <input
                id="api-ref-input"
                type="text"
                value={apiRefInput}
                disabled={apiLoading}
                onChange={(e) => {
                  setApiRefInput(e.target.value);
                  clearApiPreview();
                }}
                placeholder="Ví dụ 349874"
                className="h-10 w-full rounded-[2px] border border-ink-border bg-ink-paper/50 px-3 font-mono text-sm"
              />
            </div>
            <div className="w-full sm:w-36">
              <label htmlFor="api-season-input" className="mb-1 block text-xs font-semibold text-zinc-700">
                Mùa (Season)
              </label>
              <input
                id="api-season-input"
                type="text"
                value={apiSeasonInput}
                disabled={apiLoading}
                onChange={(e) => {
                  setApiSeasonInput(e.target.value);
                  clearApiPreview();
                }}
                placeholder="Tự chọn nếu bỏ trống"
                className="h-10 w-full rounded-[2px] border border-ink-border bg-ink-paper/50 px-3 font-mono text-sm uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={apiLoading}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[2px] bg-ink-cobalt px-4 text-xs font-bold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-50"
            >
              <ArrowsClockwise size={15} weight="bold" aria-hidden="true" />
              {apiLoading ? 'Đang gọi API...' : 'Tra cứu API'}
            </button>
            {apiResult && apiResult.items.length > 0 && (
              <button
                type="button"
                onClick={handleImportApiResult}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[2px] bg-emerald-700 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <CheckCircle size={15} weight="fill" aria-hidden="true" />
                Nạp vào Kiểm kho ({apiResult.items.length} mã/màu)
              </button>
            )}
          </form>

          {importMessage && (
            <div role="status" className="rounded-[2px] border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-950">
              {importMessage}
            </div>
          )}

          {apiError && (
            <div role="alert" className="flex items-center gap-2 rounded-[2px] border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <Warning size={16} weight="fill" className="shrink-0" aria-hidden="true" />
              {apiError}
            </div>
          )}

          {apiResult && (
            <div className="space-y-2.5 border-t border-ink-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-zinc-700">Mùa có dữ liệu cho {apiResult.ref}:</span>
                  {apiResult.seasonsForRef.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void handleFetchKhungApi({ season: s })}
                      className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-bold transition-colors ${
                        s === apiResult.season
                          ? 'border-ink-cobalt bg-ink-cobalt text-white'
                          : 'border-ink-border bg-ink-paper text-ink-charcoal hover:bg-ink-well'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-xs text-ink-muted">
                  Tìm thấy <strong>{apiResult.count}</strong> mã/màu
                </span>
              </div>

              {apiResult.items.length === 0 ? (
                <div className="rounded-[2px] bg-ink-paper px-3 py-2 text-xs text-ink-muted">
                  Không có dữ liệu khung nào cho REF {apiResult.ref} mùa {apiResult.season}.
                </div>
              ) : (
                <KehoachPreviewTable data={apiResult} />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
