import { useEffect, useId, useState, type FormEvent } from 'react';
import { ArrowSquareOut, ArrowsClockwise, Key, Eye, EyeSlash, Trash, CheckCircle } from '@phosphor-icons/react';
import { getDataSourceInfo } from '../services/dataAdapter';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { fetchKhungCanChupRawJson, KEHOACH_CAN_CHUP_URL } from '../services/kehoachApi';
import { fetchSharePointFile, normalizeSharePointImportUrl, SHAREPOINT_TIMEOUT_MS } from '../services/sharePointFileApi';
import { saveScreenRoomPlan } from '../services/screenRoomPlan';
import { parseScreenRoomWorkbook } from '../utils/excelUtils';
import {
  deleteServerApiKey,
  fetchServerApiKeyStatus,
  saveServerApiKey,
  type ApiKeyHeaderMode,
  type ServerApiKeyStatus,
} from '../services/apiKeyStore';
import { formatVnDateFull } from '../data/seedData';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ImportSource } from '../types/khungban';
import { SampleFileImport } from './SampleFileImport';
import { FeatureIcon } from './FeatureIcon';
import { PageHeader } from './PageHeader';

function ApiKeyManagerSection({ onKeySavedForKehoach }: { onKeySavedForKehoach: () => void }) {
  const [status, setStatus] = useState<ServerApiKeyStatus>({
    configured: false,
    maskedKey: null,
    headerMode: 'X-API-Key',
    updatedAt: null,
    source: null,
  });
  const [draftKey, setDraftKey] = useState('');
  const [headerMode, setHeaderMode] = useState<ApiKeyHeaderMode>('X-API-Key');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: boolean; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    void fetchServerApiKeyStatus().then((s) => {
      if (!active) return;
      setStatus(s);
      setHeaderMode(s.headerMode || 'X-API-Key');
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveKey = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = draftKey.trim();
    if (!cleaned) {
      setFeedback({ error: true, message: 'Vui lòng nhập khóa API Kế Hoạch mới để lưu lên server.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await saveServerApiKey(cleaned, headerMode);
    setSaving(false);
    if (!res.ok || !res.status) {
      setFeedback({ error: true, message: res.error || 'Không lưu được khóa API.' });
      return;
    }
    setStatus(res.status);
    setDraftKey('');
    setShowKey(false);
    setFeedback({
      message: `Đã lưu an toàn khóa API Kế Hoạch trên server (${res.status.maskedKey} · ${headerMode}). Khóa không hiển thị trên trình duyệt.`,
    });
    onKeySavedForKehoach();
  };

  const handleRemoveKey = async () => {
    setSaving(true);
    setFeedback(null);
    const res = await deleteServerApiKey();
    setSaving(false);
    if (!res.ok || !res.status) {
      setFeedback({ error: true, message: res.error || 'Không xóa được khóa API.' });
      return;
    }
    setStatus(res.status);
    setDraftKey('');
    setFeedback({ message: 'Đã gỡ khóa API Kế Hoạch lưu trong CSDL server.' });
  };

  return (
    <section className="space-y-3.5 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-cobalt-soft text-ink-cobalt">
            <Key size={18} weight="bold" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink-charcoal">Khóa API Kế Hoạch (Bảo mật phía server)</h2>
            <p className="text-xs text-ink-muted">
              Khóa được lưu và gắn trực tiếp trên server (không nhúng vào JS trình duyệt, không lưu localStorage).
            </p>
          </div>
        </div>
        {status.configured ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-900">
            <CheckCircle size={13} weight="fill" aria-hidden="true" />
            Đã khóa · {status.maskedKey}
          </span>
        ) : (
          <span className="shrink-0 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Chưa gắn khóa API
          </span>
        )}
      </div>

      {/* Add / Update API Key form */}
      <form onSubmit={(e) => void handleSaveKey(e)} className="space-y-3 rounded-lg border border-ink-border bg-ink-paper/50 p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_210px]">
          <div>
            <label htmlFor="api-key-input" className="mb-1 block text-xs font-medium text-ink-charcoal">
              Nhập khóa API Key mới (Kế Hoạch)
            </label>
            <div className="relative flex items-center">
              <input
                id="api-key-input"
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => {
                  setDraftKey(e.target.value);
                  setFeedback(null);
                }}
                placeholder={status.configured ? 'Đã lưu khóa trên server - nhập khóa mới nếu cần thay đổi...' : 'Dán API Key vào đây (vd: ink_...)'}
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full rounded-lg border border-ink-border bg-white pl-3 pr-10 tabular-nums text-xs text-ink-charcoal"
              />
              <button
                type="button"
                aria-label={showKey ? 'Ẩn khóa API' : 'Hiện khóa API'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 rounded-md p-1 text-ink-muted hover:bg-slate-100 hover:text-ink-charcoal"
              >
                {showKey ? <EyeSlash size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="api-key-mode" className="mb-1 block text-xs font-medium text-ink-charcoal">
              Cách gửi khóa (server-to-server)
            </label>
            <select
              id="api-key-mode"
              value={headerMode}
              onChange={(e) => setHeaderMode(e.target.value as ApiKeyHeaderMode)}
              className="h-9 w-full rounded-lg border border-ink-border bg-white px-2.5 tabular-nums text-xs font-medium text-ink-charcoal"
            >
              <option value="X-API-Key">Header: X-Api-Key</option>
              <option value="Authorization-Bearer">Header: Bearer Token</option>
              <option value="Query-api_key">Query: ?api_key=...</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-ink-muted">
            {status.updatedAt ? `Nguồn hiện tại: ${status.updatedAt}` : 'Chỉ Admin có quyền thay đổi khóa API trên server.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {status.configured && status.source === 'db' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRemoveKey()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-45"
              >
                <Trash size={14} aria-hidden="true" />
                Xóa khóa
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !draftKey.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink-cobalt px-4 text-xs font-medium text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
            >
              <Key size={14} weight="bold" aria-hidden="true" />
              {saving ? 'Đang lưu...' : 'Lưu khóa lên server'}
            </button>
          </div>
        </div>

        {feedback && (
          <p
            role={feedback.error ? 'alert' : 'status'}
            className={`text-xs font-medium ${feedback.error ? 'text-red-700' : 'text-emerald-800'}`}
          >
            {feedback.message}
          </p>
        )}
      </form>
    </section>
  );
}

const sourceLinkClass = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-ink-border bg-white px-3 text-xs font-semibold text-ink-cobalt hover:border-ink-cobalt hover:bg-ink-cobalt-soft';

/** Link cố định trên server; nhập đúng mã PIN (SHAREPOINT_LINK_PIN) mới đổi được. Link không gửi về trình duyệt. */
function PinLinkEditor({ source, label, disabled }: { source: Exclude<ImportSource, 'ke-hoach'>; label: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const urlId = useId();
  const pinId = useId();

  const save = async (nextUrl: string) => {
    const normalized = nextUrl ? normalizeSharePointImportUrl(nextUrl, source) : '';
    if (normalized === null || (nextUrl && !normalized)) {
      setFeedback({ error: true, message: 'Dùng link HTTPS SharePoint hợp lệ.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await serverApiRequest<{ custom: boolean }>('/sharepoint/source-link', {
      method: 'PUT',
      body: { source, url: normalized, pin },
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ error: true, message: res.error || 'Không đổi được link.' });
      return;
    }
    setPin('');
    setUrl('');
    setOpen(false);
    setFeedback({ error: false, message: res.data?.custom ? 'Đã đổi link. Bấm Đồng bộ ngay để đọc file mới.' : 'Đã dùng lại link mặc định của server.' });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-ink-muted">Link cố định theo cấu hình server.</p>
        <button
          type="button"
          disabled={disabled || saving}
          aria-expanded={open}
          onClick={() => {
            setOpen((v) => !v);
            setFeedback(null);
          }}
          className="min-h-9 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-charcoal hover:bg-ink-well disabled:opacity-45"
        >
          {open ? 'Đóng' : 'Đổi link (cần mã PIN)'} <span className="sr-only">{label}</span>
        </button>
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-ink-border bg-white p-2.5">
          <label htmlFor={urlId} className="w-full text-xs font-medium text-ink-charcoal sm:w-auto sm:flex-1">
            Link mới
            <input
              id={urlId}
              type="text"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://...sharepoint.com/..."
              autoComplete="off"
              spellCheck={false}
              className="mt-1 h-9 w-full min-w-0 rounded-lg border border-ink-border bg-white px-3 text-sm"
            />
          </label>
          <label htmlFor={pinId} className="text-xs font-medium text-ink-charcoal">
            Mã PIN
            <input
              id={pinId}
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoComplete="off"
              className="mt-1 block h-9 w-28 rounded-lg border border-ink-border bg-white px-3 text-sm"
            />
          </label>
          <button
            type="button"
            disabled={saving || !pin || !url.trim()}
            onClick={() => void save(url.trim())}
            className="min-h-9 rounded-lg bg-ink-cobalt px-3.5 text-xs font-medium text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
          >
            {saving ? 'Đang lưu...' : 'Lưu link'}
          </button>
          <button
            type="button"
            disabled={saving || !pin}
            onClick={() => void save('')}
            className="min-h-9 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-ink-charcoal hover:bg-ink-well disabled:opacity-45"
          >
            Dùng link mặc định
          </button>
        </div>
      )}
      {feedback && (
        <p role={feedback.error ? 'alert' : 'status'} className={`text-xs ${feedback.error ? 'text-red-800' : 'text-emerald-800'}`}>
          {feedback.message}
        </p>
      )}
    </div>
  );
}

function SharePointLinkInput({
  source,
  label,
  initialUrl = '',
  onSave,
  onSyncNow,
  syncing = false,
  useServerDefault = false,
}: {
  source: Exclude<ImportSource, 'ke-hoach'>;
  label: string;
  initialUrl?: string;
  onSave?: (url: string) => void;
  onSyncNow: (url: string) => Promise<string | void>;
  syncing?: boolean;
  useServerDefault?: boolean;
}) {
  const { importSourceUrls, saveImportSourceUrl } = useKhungBan();
  // Chế độ server: link cố định theo cấu hình server, không sửa trên app.
  const fixed = isServerApiMode();
  const savedUrl = fixed ? '' : importSourceUrls?.[source] ?? initialUrl;
  const [draft, setDraft] = useState<string | null>(null);
  const [localSyncing, setLocalSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const inputId = useId();
  const draftUrl = draft ?? savedUrl;
  const openUrl = normalizeSharePointImportUrl(savedUrl, source);
  const isBusy = syncing || localSyncing;

  const applyLink = (url: string) => {
    saveImportSourceUrl(source, url);
    setDraft(null);
    setFeedback({ error: false, message: url ? 'Đã lưu link SharePoint.' : 'Đã xóa link SharePoint.' });
    onSave?.(url);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = normalizeSharePointImportUrl(draftUrl, source);
    if (url === null) {
      setFeedback({ error: true, message: 'Dùng link HTTPS SharePoint hoặc link tải file được hỗ trợ.' });
      return;
    }
    applyLink(url);
  };

  const handleSyncClick = async () => {
    const candidate = normalizeSharePointImportUrl(draftUrl, source);
    if (candidate === null || (!candidate && !useServerDefault && !fixed)) {
      setFeedback({ error: true, message: 'Vui lòng gắn link SharePoint hợp lệ trước khi đồng bộ.' });
      return;
    }
    if (!fixed && candidate !== savedUrl) {
      saveImportSourceUrl(source, candidate);
    }
    setDraft(null);
    setLocalSyncing(true);
    setFeedback(null);
    try {
      const message = await onSyncNow(candidate);
      if (message) setFeedback({ error: false, message });
    } catch (error) {
      const message = error instanceof Error && error.name === 'TimeoutError'
        ? 'Hết thời gian tải file từ SharePoint.'
        : error instanceof Error ? error.message : 'Không đọc được file SharePoint.';
      setFeedback({ error: true, message });
    } finally {
      setLocalSyncing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5 rounded-lg border border-ink-border bg-ink-paper p-3">
      <label htmlFor={fixed ? undefined : inputId} className="block text-xs font-medium text-ink-charcoal">
        Link SharePoint <span className="sr-only">{label}</span>
      </label>
      {fixed && <PinLinkEditor source={source} label={label} disabled={isBusy} />}
      <div className="flex flex-wrap items-center gap-2">
        {!fixed && <input
          id={inputId}
          type="text"
          inputMode="url"
          value={draftUrl}
          disabled={isBusy}
          onChange={(event) => {
            setDraft(event.target.value);
            setFeedback(null);
          }}
          placeholder={useServerDefault ? 'Để trống để dùng nguồn trên server' : 'https://...sharepoint.com/...'}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={feedback?.error || undefined}
          aria-describedby={feedback ? `${inputId}-feedback` : undefined}
          className="h-9 w-full min-w-0 rounded-lg border border-ink-border bg-white px-3 tabular-nums text-sm sm:w-auto sm:flex-1"
        />}
        {!fixed && <button
          type="submit"
          disabled={isBusy || draftUrl === savedUrl}
          className="min-h-9 rounded-lg border border-ink-border bg-white px-4 text-xs font-medium text-ink-charcoal hover:bg-ink-well disabled:opacity-45"
        >
          Lưu <span className="sr-only">link SharePoint {label}</span>
        </button>}
        <button
          type="button"
          disabled={isBusy || (!useServerDefault && !fixed && !draftUrl.trim())}
          onClick={() => void handleSyncClick()}
          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 text-xs font-medium text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
        >
          <ArrowsClockwise size={15} className={isBusy ? 'animate-spin' : ''} aria-hidden="true" />
          {isBusy ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
        </button>
        {openUrl && (
          <a href={openUrl} target="_blank" rel="noopener noreferrer" className={sourceLinkClass}>
            Mở file <span className="sr-only">SharePoint {label} (tab mới)</span>
            <ArrowSquareOut size={15} aria-hidden="true" />
          </a>
        )}
        {savedUrl && (
          <button type="button" disabled={isBusy} onClick={() => applyLink('')} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-ink-border bg-white px-3 text-xs font-medium text-red-800 hover:border-red-300 hover:bg-red-50 disabled:opacity-45">
            Xóa link <span className="sr-only">SharePoint {label}</span>
          </button>
        )}
      </div>
      {feedback && (
        <p id={`${inputId}-feedback`} role={feedback.error ? 'alert' : 'status'} className={`text-xs ${feedback.error ? 'text-red-800' : 'text-emerald-800'}`}>
          {feedback.message}
        </p>
      )}
    </form>
  );
}

async function readScreenRoomWorkbook(
  url: string,
  reconcileShotRows: (rows: import('../types/khungban').ScreenRoomPlanRow[]) => number
) {
  const file = await fetchSharePointFile(url, 'phong-bang', AbortSignal.timeout(SHAREPOINT_TIMEOUT_MS));
  const rows = await parseScreenRoomWorkbook(file);
  const saved = await saveScreenRoomPlan(file.name, rows);
  const greenCount = rows.filter((row) => row.shotCompleted).length;
  const reconciled = reconcileShotRows(rows);
  return `Đã đồng bộ ${saved.rows.toLocaleString('vi-VN')} dòng (${greenCount.toLocaleString('vi-VN')} dòng tích xanh đã chụp) cho ${saved.refs.toLocaleString('vi-VN')} mã hàng từ ${file.name}.${reconciled > 0 ? ` Đã tự động chuyển Đã xong ${reconciled} lệnh khớp trên kế hoạch.` : ''}`;
}

export function ApiImportsView() {
  const { sharePointSampleUrl } = getDataSourceInfo();
  const { realtimeSync, triggerRealtimeSync, reconcileScreenRoomShotRows } = useKhungBan();
  const [openingJson, setOpeningJson] = useState(false);
  const [jsonError, setJsonError] = useState('');

  const openOriginalJson = async () => {
    setJsonError('');
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      setJsonError('Trình duyệt đã chặn tab mới. Cho phép mở cửa sổ bật lên rồi thử lại.');
      return;
    }
    tab.opener = null;
    tab.document.body.textContent = 'Đang tải JSON gốc từ API Kế hoạch…';
    setOpeningJson(true);
    try {
      const json = await fetchKhungCanChupRawJson();
      if (!tab.closed) {
        const url = URL.createObjectURL(json);
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        tab.location.replace(url);
      }
    } catch (error) {
      tab.close();
      setJsonError(error instanceof Error && error.name !== 'AbortError'
        ? error.message
        : 'Không tải được JSON gốc từ API Kế hoạch. Vui lòng thử lại.');
    } finally {
      setOpeningJson(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader icon="api" title="Kết nối API" />

      {/* API Key Management */}
      <ApiKeyManagerSection onKeySavedForKehoach={() => void triggerRealtimeSync()} />

      {/* Live Realtime Sync Panel for /api/public/khung-can-chup */}
      <section className="space-y-3 rounded-xl border border-ink-cobalt/35 bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink-charcoal">
              <FeatureIcon name="production" size="section" />
              Đồng bộ tự động API Khung cần chụp (60 giây/lần)
            </h2>
            <p className="text-xs text-ink-muted">
              Mặc định đọc toàn bộ dữ liệu và nạp vào CSDL từ:{' '}
              <code className="break-all tabular-nums font-semibold text-ink-cobalt">
                {KEHOACH_CAN_CHUP_URL}
              </code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void openOriginalJson()}
              disabled={openingJson}
              className={`${sourceLinkClass} disabled:opacity-55`}
            >
              {openingJson ? 'Đang tải JSON…' : 'Mở JSON gốc'} <ArrowSquareOut size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={realtimeSync.loading}
              onClick={() => void triggerRealtimeSync()}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 text-xs font-medium text-white hover:bg-ink-cobalt-hover disabled:opacity-55"
            >
              <ArrowsClockwise size={15} className={realtimeSync.loading ? 'animate-spin' : ''} aria-hidden="true" />
              {realtimeSync.loading ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
            </button>
          </div>
        </div>

        {jsonError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
            {jsonError}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-xs text-ink-muted">Phiên bản dữ liệu</div>
            <div className="tabular-nums text-sm font-semibold text-ink-charcoal">
              {realtimeSync.datasetVersion ? `v${realtimeSync.datasetVersion} (#${realtimeSync.syncRun ?? 0})` : 'Chưa đồng bộ'}
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-xs text-ink-muted">Khoảng ngày API</div>
            <div className="tabular-nums text-xs font-medium text-ink-charcoal">
              {realtimeSync.from && realtimeSync.to
                ? `${formatVnDateFull(realtimeSync.from)} - ${formatVnDateFull(realtimeSync.to)}`
                : 'Toàn bộ mặc định'}
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-xs text-ink-muted">Tổng khung / Chưa chụp</div>
            <div className="text-sm font-semibold text-ink-cobalt tabular-nums">
              {realtimeSync.totalItems} <span className="text-xs font-normal text-ink-muted">/</span>{' '}
              <span className="text-amber-800">{realtimeSync.chuaCount} chưa</span>
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-xs text-ink-muted">Cập nhật gần nhất</div>
            <div className="tabular-nums text-xs font-medium text-emerald-800">
              {realtimeSync.lastSyncAt ? realtimeSync.lastSyncAt : 'Đang chờ...'}
            </div>
          </div>
        </div>

        {realtimeSync.chuaCoMaKhungCount > 0 && (
          <div className="text-xs font-medium text-amber-900">
            Lưu ý: API báo {realtimeSync.chuaCoMaKhungCount} job chưa có mã khung.
          </div>
        )}

        {realtimeSync.error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
            {realtimeSync.error}
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink-charcoal">
            <FeatureIcon name="frames" size="section" />
            Kế hoạch chụp khung Phòng Bảng
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Đồng bộ workbook SharePoint để đối chiếu theo mã hàng với lịch và yêu cầu mẫu.
          </p>
        </div>
        <SharePointLinkInput
          source="phong-bang"
          label="Phòng Bảng"
          useServerDefault
          onSyncNow={(url) => readScreenRoomWorkbook(url, reconcileScreenRoomShotRows)}
        />
      </section>

      <SampleFileImport title="Phát Triển Mẫu (Chỉ đọc từ file SharePoint)">
        {({ onSaveLink, onSyncNow, syncing }) => (
          <SharePointLinkInput
            source="phat-trien-mau"
            label="Phát Triển Mẫu"
            initialUrl={normalizeSharePointImportUrl(sharePointSampleUrl, 'phat-trien-mau') ?? ''}
            onSave={onSaveLink}
            onSyncNow={onSyncNow}
            syncing={syncing}
          />
        )}
      </SampleFileImport>
    </div>
  );
}
