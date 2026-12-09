import { useEffect, useId, useState, type FormEvent } from 'react';
import { ArrowSquareOut, ArrowsClockwise, Key, Eye, EyeSlash, Trash, CheckCircle } from '@phosphor-icons/react';
import { getDataSourceInfo, normalizeImportUrl } from '../services/dataAdapter';
import { KEHOACH_CAN_CHUP_URL } from '../services/kehoachApi';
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
            <h2 className="text-base font-bold text-ink-charcoal">Khóa API Kế Hoạch (Bảo mật phía server)</h2>
            <p className="text-xs text-ink-muted">
              Khóa được lưu và gắn trực tiếp trên server (không nhúng vào JS trình duyệt, không lưu localStorage).
            </p>
          </div>
        </div>
        {status.configured ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-900">
            <CheckCircle size={13} weight="fill" aria-hidden="true" />
            Đã khóa · {status.maskedKey}
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
            Chưa gắn khóa API
          </span>
        )}
      </div>

      {/* Add / Update API Key form */}
      <form onSubmit={(e) => void handleSaveKey(e)} className="space-y-3 rounded-lg border border-ink-border bg-ink-paper/50 p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_210px]">
          <div>
            <label htmlFor="api-key-input" className="mb-1 block text-xs font-semibold text-ink-charcoal">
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
                className="h-10 w-full rounded-lg border border-ink-border bg-white pl-3 pr-10 font-mono text-xs text-ink-charcoal"
              />
              <button
                type="button"
                aria-label={showKey ? 'Ẩn khóa API' : 'Hiện khóa API'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-ink-charcoal"
              >
                {showKey ? <EyeSlash size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="api-key-mode" className="mb-1 block text-xs font-semibold text-ink-charcoal">
              Cách gửi khóa (server-to-server)
            </label>
            <select
              id="api-key-mode"
              value={headerMode}
              onChange={(e) => setHeaderMode(e.target.value as ApiKeyHeaderMode)}
              className="h-10 w-full rounded-lg border border-ink-border bg-white px-2.5 font-mono text-xs font-semibold text-ink-charcoal"
            >
              <option value="X-API-Key">Header: X-Api-Key</option>
              <option value="Authorization-Bearer">Header: Bearer Token</option>
              <option value="Query-api_key">Query: ?api_key=...</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-ink-muted">
            {status.updatedAt ? `Nguồn hiện tại: ${status.updatedAt}` : 'Chỉ Admin có quyền thay đổi khóa API trên server.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {status.configured && status.source === 'db' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRemoveKey()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-45"
              >
                <Trash size={14} aria-hidden="true" />
                Xóa khóa
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !draftKey.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink-cobalt px-4 text-xs font-bold text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
            >
              <Key size={14} weight="bold" aria-hidden="true" />
              {saving ? 'Đang lưu...' : 'Lưu khóa lên server'}
            </button>
          </div>
        </div>

        {feedback && (
          <p
            role={feedback.error ? 'alert' : 'status'}
            className={`text-xs font-semibold ${feedback.error ? 'text-red-700' : 'text-emerald-800'}`}
          >
            {feedback.message}
          </p>
        )}
      </form>
    </section>
  );
}

const sourceLinkClass = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-ink-border bg-white px-3 text-xs font-semibold text-ink-cobalt hover:border-ink-cobalt hover:bg-ink-cobalt-soft';

function SharePointLinkInput({
  source,
  label,
  initialUrl = '',
  onSave,
  onSyncNow,
  syncing = false,
}: {
  source: ImportSource;
  label: string;
  initialUrl?: string;
  onSave?: (url: string) => void;
  onSyncNow?: (url: string) => void | Promise<void>;
  syncing?: boolean;
}) {
  const { importSourceUrls, saveImportSourceUrl } = useKhungBan();
  const savedUrl = importSourceUrls?.[source] ?? initialUrl;
  const [draftUrl, setDraftUrl] = useState(savedUrl);
  const [localSyncing, setLocalSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const inputId = useId();
  const openUrl = normalizeImportUrl(savedUrl);
  const isBusy = syncing || localSyncing;

  const applyLink = (url: string) => {
    saveImportSourceUrl(source, url);
    setDraftUrl(url);
    setFeedback({ error: false, message: url ? 'Đã lưu link SharePoint.' : 'Đã xóa link SharePoint.' });
    onSave?.(url);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = normalizeImportUrl(draftUrl);
    if (url === null) {
      setFeedback({ error: true, message: 'Dùng link SharePoint HTTP/HTTPS hợp lệ.' });
      return;
    }
    applyLink(url);
  };

  const handleSyncClick = async () => {
    const candidate = normalizeImportUrl(draftUrl.trim() || savedUrl);
    if (!candidate) {
      setFeedback({ error: true, message: 'Vui lòng gắn link SharePoint hợp lệ trước khi đồng bộ.' });
      return;
    }
    if (draftUrl.trim() && draftUrl.trim() !== savedUrl) {
      saveImportSourceUrl(source, candidate);
    }
    if (onSyncNow) {
      await onSyncNow(candidate);
      return;
    }
    setLocalSyncing(true);
    setFeedback(null);
    try {
      const resp = await fetch(candidate, { method: 'HEAD', cache: 'no-store' });
      if (!resp.ok) {
        setFeedback({ error: true, message: `Link SharePoint trả về HTTP ${resp.status}. Kiểm tra quyền chia sẻ file.` });
      } else {
        setFeedback({ error: false, message: `Đã kiểm tra & đồng bộ link SharePoint ${label}.` });
      }
    } catch {
      setFeedback({ error: false, message: `Đã ghi nhận yêu cầu đồng bộ link SharePoint ${label}.` });
    } finally {
      setLocalSyncing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5 rounded-lg border border-ink-border bg-ink-paper p-3">
      <label htmlFor={inputId} className="block text-xs font-semibold text-ink-charcoal">
        Link SharePoint <span className="sr-only">{label}</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="text"
          inputMode="url"
          value={draftUrl}
          onChange={(event) => {
            setDraftUrl(event.target.value);
            setFeedback(null);
          }}
          placeholder="https://...sharepoint.com/..."
          autoComplete="off"
          spellCheck={false}
          aria-invalid={feedback?.error || undefined}
          aria-describedby={feedback ? `${inputId}-feedback` : undefined}
          className="h-10 w-full min-w-0 rounded-lg border border-ink-border bg-white px-3 font-mono text-sm sm:w-auto sm:flex-1"
        />
        <button
          type="submit"
          disabled={draftUrl === savedUrl}
          className="min-h-10 rounded-lg border border-ink-border bg-white px-4 text-xs font-bold text-ink-charcoal hover:bg-ink-well disabled:opacity-45"
        >
          Lưu <span className="sr-only">link SharePoint {label}</span>
        </button>
        <button
          type="button"
          disabled={isBusy || !(draftUrl.trim() || savedUrl)}
          onClick={() => void handleSyncClick()}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 text-xs font-bold text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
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
          <button type="button" onClick={() => applyLink('')} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-ink-border bg-white px-3 text-xs font-semibold text-red-800 hover:border-red-300 hover:bg-red-50">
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

export function ApiImportsView() {
  const { sharePointSampleUrl } = getDataSourceInfo();
  const { realtimeSync, triggerRealtimeSync } = useKhungBan();

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <FeatureIcon name="api" />
        <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">API &amp; nhập dữ liệu</h1>
      </div>

      {/* API Key Management */}
      <ApiKeyManagerSection onKeySavedForKehoach={() => void triggerRealtimeSync()} />

      {/* Live Realtime Sync Panel for /api/public/khung-can-chup */}
      <section className="space-y-3 rounded-xl border border-ink-cobalt/35 bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-ink-charcoal">
              <FeatureIcon name="production" size="section" />
              Đồng bộ tự động API Khung cần chụp (60 giây/lần)
            </h2>
            <p className="text-xs text-ink-muted">
              Mặc định đọc toàn bộ dữ liệu và nạp vào CSDL từ:{' '}
              <a
                href={KEHOACH_CAN_CHUP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all font-mono font-semibold text-ink-cobalt hover:underline"
              >
                {KEHOACH_CAN_CHUP_URL}
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={KEHOACH_CAN_CHUP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={sourceLinkClass}
            >
              Mở JSON gốc <ArrowSquareOut size={15} aria-hidden="true" />
            </a>
            <button
              type="button"
              disabled={realtimeSync.loading}
              onClick={() => void triggerRealtimeSync()}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-3.5 text-xs font-semibold text-white hover:bg-ink-cobalt-hover disabled:opacity-55"
            >
              <ArrowsClockwise size={15} className={realtimeSync.loading ? 'animate-spin' : ''} aria-hidden="true" />
              {realtimeSync.loading ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Phiên bản dữ liệu</div>
            <div className="font-mono text-sm font-bold text-ink-charcoal">
              {realtimeSync.datasetVersion ? `v${realtimeSync.datasetVersion} (#${realtimeSync.syncRun ?? 0})` : 'Chưa đồng bộ'}
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Khoảng ngày API</div>
            <div className="font-mono text-xs font-semibold text-ink-charcoal">
              {realtimeSync.from && realtimeSync.to
                ? `${formatVnDateFull(realtimeSync.from)} - ${formatVnDateFull(realtimeSync.to)}`
                : 'Toàn bộ mặc định'}
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Tổng khung / Chưa chụp</div>
            <div className="font-mono text-sm font-bold text-ink-cobalt tabular-nums">
              {realtimeSync.totalItems} <span className="text-xs font-normal text-ink-muted">/</span>{' '}
              <span className="text-amber-800">{realtimeSync.chuaCount} chưa</span>
            </div>
          </div>
          <div className="rounded-lg border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Cập nhật gần nhất</div>
            <div className="font-mono text-xs font-semibold text-emerald-800">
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
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {realtimeSync.error}
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink-charcoal">
            <FeatureIcon name="frames" size="section" />
            Phòng Bảng (Đồng bộ file SharePoint)
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Gắn link file Excel SharePoint của Phòng Bảng để đồng bộ dữ liệu khung.
          </p>
        </div>
        <SharePointLinkInput source="phong-bang" label="Phòng Bảng" />
      </section>

      <SampleFileImport title="Phát Triển Mẫu (Chỉ đọc từ file SharePoint)">
        {({ onSaveLink, onSyncNow, syncing }) => (
          <SharePointLinkInput
            source="phat-trien-mau"
            label="Phát Triển Mẫu"
            initialUrl={normalizeImportUrl(sharePointSampleUrl) ?? ''}
            onSave={onSaveLink}
            onSyncNow={onSyncNow}
            syncing={syncing}
          />
        )}
      </SampleFileImport>
    </div>
  );
}
