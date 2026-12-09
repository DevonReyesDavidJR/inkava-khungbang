import { useId, useState, type FormEvent } from 'react';
import { ArrowSquareOut, ArrowsClockwise, Key, Eye, EyeSlash, Trash, CheckCircle } from '@phosphor-icons/react';
import { getDataSourceInfo, normalizeImportUrl } from '../services/dataAdapter';
import { getKehoachApiLink, KEHOACH_CAN_CHUP_URL } from '../services/kehoachApi';
import { getStoredApiKey, type ApiKeyHeaderMode } from '../services/apiKeyStore';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ImportSource } from '../types/khungban';
import { KehoachImportPanel } from './KehoachImportPanel';
import { SampleFileImport } from './SampleFileImport';
import { FeatureIcon } from './FeatureIcon';

const API_SOURCE_LABELS: Record<ImportSource, string> = {
  'ke-hoach': 'Kế Hoạch (kehoach.inkava.com.vn)',
  'phong-bang': 'Phòng Bảng',
  'phat-trien-mau': 'Phát Triển Mẫu',
};

function maskApiKey(key: string): string {
  const k = key.trim();
  if (k.length <= 8) return '••••••••';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function ApiKeyManagerSection({ onKeySavedForKehoach }: { onKeySavedForKehoach: () => void }) {
  const { importApiKeys, saveImportApiKey } = useKhungBan();
  const [selectedSource, setSelectedSource] = useState<ImportSource>('ke-hoach');
  const existingCfg = importApiKeys?.[selectedSource] ?? getStoredApiKey(selectedSource) ?? undefined;
  const [draftKey, setDraftKey] = useState(existingCfg?.key ?? '');
  const [headerMode, setHeaderMode] = useState<ApiKeyHeaderMode>(existingCfg?.headerMode ?? 'X-API-Key');
  const [showKey, setShowKey] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: boolean; message: string } | null>(null);

  const handleSelectSource = (next: ImportSource) => {
    setSelectedSource(next);
    const cfg = importApiKeys?.[next] ?? getStoredApiKey(next) ?? undefined;
    setDraftKey(cfg?.key ?? '');
    setHeaderMode(cfg?.headerMode ?? 'X-API-Key');
    setShowKey(false);
    setFeedback(null);
  };

  const handleSaveKey = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = draftKey.trim();
    if (!cleaned) {
      setFeedback({ error: true, message: 'Vui lòng nhập khóa API Key trước khi lưu.' });
      return;
    }
    saveImportApiKey(selectedSource, { key: cleaned, headerMode });
    setFeedback({
      message: `Đã lưu khóa API cho ${API_SOURCE_LABELS[selectedSource]} (${headerMode}).`,
    });
    if (selectedSource === 'ke-hoach') {
      onKeySavedForKehoach();
    }
  };

  const handleRemoveKey = (src: ImportSource) => {
    saveImportApiKey(src, null);
    if (src === selectedSource) {
      setDraftKey('');
    }
    setFeedback({ message: `Đã gỡ khóa API khỏi ${API_SOURCE_LABELS[src]}.` });
  };

  return (
    <section className="space-y-3.5 rounded-xl border border-ink-border bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-cobalt-soft text-ink-cobalt">
            <Key size={18} weight="bold" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-ink-charcoal">Khóa API (API Key) đọc dữ liệu</h2>
            <p className="text-xs text-ink-muted">
              Thêm khóa API để hệ thống tự động gắn xác thực khi đọc dữ liệu từ server Kế Hoạch, Phòng Bảng hoặc Phát Triển Mẫu.
            </p>
          </div>
        </div>
      </div>

      {/* Status chips for each API source */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(Object.keys(API_SOURCE_LABELS) as ImportSource[]).map((src) => {
          const cfg = importApiKeys?.[src] ?? getStoredApiKey(src) ?? undefined;
          const isSelected = selectedSource === src;
          return (
            <button
              key={src}
              type="button"
              onClick={() => handleSelectSource(src)}
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                isSelected
                  ? 'border-ink-cobalt bg-ink-cobalt-soft/40'
                  : 'border-ink-border bg-ink-paper/50 hover:bg-ink-well/50'
              }`}
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-ink-charcoal">{API_SOURCE_LABELS[src]}</div>
                <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                  {cfg?.key ? `${maskApiKey(cfg.key)} · ${cfg.headerMode}` : 'Chưa gắn khóa API'}
                </div>
              </div>
              {cfg?.key ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                  <CheckCircle size={12} weight="fill" aria-hidden="true" /> Đã khóa
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Trống
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Add / Update API Key form */}
      <form onSubmit={handleSaveKey} className="space-y-3 rounded-lg border border-ink-border bg-ink-paper/50 p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_210px]">
          <div>
            <label htmlFor="api-key-input" className="mb-1 block text-xs font-semibold text-ink-charcoal">
              Khóa API Key cho <span className="text-ink-cobalt">{API_SOURCE_LABELS[selectedSource]}</span>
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
                placeholder="Dán API Key vào đây (vd: inkava_live_...)"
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
              Cách gửi khóa
            </label>
            <select
              id="api-key-mode"
              value={headerMode}
              onChange={(e) => setHeaderMode(e.target.value as ApiKeyHeaderMode)}
              className="h-10 w-full rounded-lg border border-ink-border bg-white px-2.5 font-mono text-xs font-semibold text-ink-charcoal"
            >
              <option value="X-API-Key">Header: X-API-Key</option>
              <option value="Authorization-Bearer">Header: Bearer Token</option>
              <option value="Query-api_key">Query: ?api_key=...</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-ink-muted">
            {existingCfg?.updatedAt ? `Cập nhật lúc: ${existingCfg.updatedAt}` : 'Khóa sẽ được đồng bộ tới các máy trong hệ thống để đọc dữ liệu tự động.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {existingCfg?.key && (
              <button
                type="button"
                onClick={() => handleRemoveKey(selectedSource)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                <Trash size={14} aria-hidden="true" />
                Xóa khóa
              </button>
            )}
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink-cobalt px-4 text-xs font-bold text-white hover:bg-ink-cobalt-hover"
            >
              <Key size={14} weight="bold" aria-hidden="true" />
              Lưu khóa API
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

const SAVED_API_REF = '349874';
const SAVED_API_SEASONS = ['SS25', 'SS26', 'SS27'];
const INITIAL_KEHOACH_URL = getKehoachApiLink(SAVED_API_REF, 'SS27');
const sourceLinkClass = 'inline-flex min-h-10 items-center gap-2 rounded-[2px] border border-ink-border bg-white px-3 text-xs font-semibold text-ink-cobalt hover:border-ink-cobalt hover:bg-ink-cobalt-soft';

function ApiSourceInput({ source, label, initialUrl = '', onSave }: { source: ImportSource; label: string; initialUrl?: string; onSave?: (url: string) => void }) {
  const { importSourceUrls, saveImportSourceUrl } = useKhungBan();
  const savedUrl = importSourceUrls?.[source] ?? initialUrl;
  const [draftUrl, setDraftUrl] = useState(savedUrl);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const inputId = useId();
  const openUrl = normalizeImportUrl(savedUrl);

  const applyLink = (url: string) => {
    saveImportSourceUrl(source, url);
    setDraftUrl(url);
    setFeedback({ error: false, message: url ? 'Đã lưu link API.' : 'Đã xóa link API.' });
    onSave?.(url);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = normalizeImportUrl(draftUrl);
    if (url === null) {
      setFeedback({ error: true, message: 'Dùng link HTTP/HTTPS hoặc đường dẫn cùng máy chủ bắt đầu bằng /.' });
      return;
    }
    applyLink(url);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5 rounded-[2px] border border-ink-border bg-ink-paper p-3">
      <label htmlFor={inputId} className="block text-xs font-semibold text-ink-charcoal">
        Link API <span className="sr-only">{label}</span>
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
          placeholder="https://…"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={feedback?.error || undefined}
          aria-describedby={feedback ? `${inputId}-feedback` : undefined}
          className="h-10 w-full min-w-0 rounded-[2px] border border-ink-border bg-white px-3 font-mono text-sm sm:w-auto sm:flex-1"
        />
        <button
          type="submit"
          disabled={draftUrl === savedUrl && (!onSave || !savedUrl)}
          className="min-h-10 rounded-[2px] bg-ink-cobalt px-4 text-sm font-semibold text-white hover:bg-ink-cobalt-hover disabled:opacity-45"
        >
          {onSave && draftUrl.trim() ? 'Lưu và đọc' : 'Lưu'} <span className="sr-only">link API {label}</span>
        </button>
        {openUrl && (
          <a href={openUrl} target="_blank" rel="noopener noreferrer" className={sourceLinkClass}>
            Mở link <span className="sr-only">API {label} (tab mới)</span>
            <ArrowSquareOut size={15} aria-hidden="true" />
          </a>
        )}
        {savedUrl && (
          <button type="button" onClick={() => applyLink('')} className="inline-flex min-h-10 items-center gap-2 rounded-[2px] border border-ink-border bg-white px-3 text-xs font-semibold text-red-800 hover:border-red-300 hover:bg-red-50">
            Xóa link <span className="sr-only">API {label}</span>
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

function SharePointWebhookInput() {
  const { sharepointSampleWebhookUrl, saveSharePointWebhookUrl } = useKhungBan();
  const saved = sharepointSampleWebhookUrl ?? '';
  const [draft, setDraft] = useState(saved);
  const [feedback, setFeedback] = useState<{ error?: boolean; message: string } | null>(null);
  const inputId = useId();

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (cleaned && !/^https?:\/\//i.test(cleaned)) {
      setFeedback({ error: true, message: 'Link Webhook phải bắt đầu bằng https:// (Power Automate / SharePoint HTTP trigger).' });
      return;
    }
    saveSharePointWebhookUrl(cleaned);
    setFeedback({
      message: cleaned
        ? 'Đã lưu Webhook ghi dòng Excel SharePoint. Mỗi đề nghị mẫu mới sẽ tự thêm dòng vào file Excel.'
        : 'Đã xóa Webhook SharePoint.',
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2 rounded-lg border border-ink-border bg-ink-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label htmlFor={inputId} className="text-xs font-semibold text-ink-charcoal">
          Webhook tự động thêm dòng vào Excel SharePoint (Power Automate)
        </label>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            saved ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {saved ? 'Đã kết nối ghi dòng' : 'Chưa gắn Webhook'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="text"
          inputMode="url"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setFeedback(null);
          }}
          placeholder="https://prod-xx.southeastasia.logic.azure.com/workflows/..."
          autoComplete="off"
          spellCheck={false}
          className="h-10 w-full min-w-0 rounded-lg border border-ink-border bg-white px-3 font-mono text-xs sm:w-auto sm:flex-1"
        />
        <button
          type="submit"
          className="min-h-10 rounded-lg bg-ink-cobalt px-4 text-xs font-bold text-white hover:bg-ink-cobalt-hover"
        >
          Lưu Webhook
        </button>
        {saved && (
          <button
            type="button"
            onClick={() => {
              setDraft('');
              saveSharePointWebhookUrl('');
              setFeedback({ message: 'Đã gỡ Webhook SharePoint.' });
            }}
            className="min-h-10 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            Xóa
          </button>
        )}
      </div>
      <p className="text-[11px] text-ink-muted">
        Payload JSON tự gửi khi bấm Đề nghị mẫu: <code className="font-mono">maPhieu, maMau, khachHang, boMay, soKhung, ngayCan, mucUuTien, ghiChu, nguoiDeNghi, thoiGianTao</code>.
      </p>
      {feedback && (
        <p role={feedback.error ? 'alert' : 'status'} className={`text-xs font-semibold ${feedback.error ? 'text-red-700' : 'text-emerald-800'}`}>
          {feedback.message}
        </p>
      )}
    </form>
  );
}

export function ApiImportsView() {
  const { sharePointSampleUrl } = getDataSourceInfo();
  const { importSourceUrls, realtimeSync, triggerRealtimeSync } = useKhungBan();
  const kehoachUrl = importSourceUrls?.['ke-hoach'] ?? INITIAL_KEHOACH_URL;
  const [syncFrom, setSyncFrom] = useState('');
  const [syncTo, setSyncTo] = useState('');

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <FeatureIcon name="api" />
        <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">API &amp; nhập dữ liệu</h1>
      </div>

      {/* API Key Management */}
      <ApiKeyManagerSection
        onKeySavedForKehoach={() => void triggerRealtimeSync(syncFrom || undefined, syncTo || undefined)}
      />

      {/* Live Realtime Sync Panel for /api/public/khung-can-chup */}
      <section className="space-y-3 rounded-[2px] border border-ink-cobalt/35 bg-white p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-ink-charcoal">
              <FeatureIcon name="production" size="section" />
              Đồng bộ tự động API Khung cần chụp (60 giây/lần)
            </h2>
            <p className="text-xs text-ink-muted">
              Link API đang gắn trực tiếp:{' '}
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
              href={
                syncFrom || syncTo
                  ? `${KEHOACH_CAN_CHUP_URL}?${new URLSearchParams({
                      ...(syncFrom ? { from: syncFrom } : {}),
                      ...(syncTo ? { to: syncTo } : {}),
                    }).toString()}`
                  : KEHOACH_CAN_CHUP_URL
              }
              target="_blank"
              rel="noopener noreferrer"
              className={sourceLinkClass}
            >
              Mở JSON gốc <ArrowSquareOut size={15} aria-hidden="true" />
            </a>
            <button
              type="button"
              disabled={realtimeSync.loading}
              onClick={() => void triggerRealtimeSync(syncFrom || undefined, syncTo || undefined)}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[2px] bg-ink-cobalt px-3.5 text-xs font-semibold text-white hover:bg-ink-cobalt-hover disabled:opacity-55"
            >
              <ArrowsClockwise size={15} className={realtimeSync.loading ? 'animate-spin' : ''} aria-hidden="true" />
              {realtimeSync.loading ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-[2px] border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Phiên bản dữ liệu</div>
            <div className="font-mono text-sm font-bold text-ink-charcoal">
              {realtimeSync.datasetVersion ? `v${realtimeSync.datasetVersion} (#${realtimeSync.syncRun ?? 0})` : 'Chưa đồng bộ'}
            </div>
          </div>
          <div className="rounded-[2px] border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Khoảng ngày API</div>
            <div className="font-mono text-xs font-semibold text-ink-charcoal">
              {realtimeSync.from && realtimeSync.to ? `${realtimeSync.from} → ${realtimeSync.to}` : '7 ngày mặc định'}
            </div>
          </div>
          <div className="rounded-[2px] border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Tổng khung / Chưa chụp</div>
            <div className="font-mono text-sm font-bold text-ink-cobalt tabular-nums">
              {realtimeSync.totalItems} <span className="text-xs font-normal text-ink-muted">/</span>{' '}
              <span className="text-amber-800">{realtimeSync.chuaCount} chưa</span>
            </div>
          </div>
          <div className="rounded-[2px] border border-ink-border bg-ink-paper px-3 py-2">
            <div className="text-[11px] text-ink-muted">Cập nhật gần nhất</div>
            <div className="font-mono text-xs font-semibold text-emerald-800">
              {realtimeSync.lastSyncAt ? realtimeSync.lastSyncAt : 'Đang chờ...'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2.5 border-t border-ink-border pt-3 text-xs">
          <div>
            <label htmlFor="kcc-from" className="mb-1 block font-semibold text-zinc-700">Từ ngày (tùy chọn)</label>
            <input
              id="kcc-from"
              type="date"
              value={syncFrom}
              onChange={(e) => setSyncFrom(e.target.value)}
              className="h-9 rounded-[2px] border border-ink-border bg-white px-2.5 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="kcc-to" className="mb-1 block font-semibold text-zinc-700">Đến ngày (tùy chọn)</label>
            <input
              id="kcc-to"
              type="date"
              value={syncTo}
              onChange={(e) => setSyncTo(e.target.value)}
              className="h-9 rounded-[2px] border border-ink-border bg-white px-2.5 font-mono text-xs"
            />
          </div>
          {(syncFrom || syncTo) && (
            <button
              type="button"
              onClick={() => {
                setSyncFrom('');
                setSyncTo('');
                void triggerRealtimeSync();
              }}
              className="h-9 rounded-[2px] border border-ink-border bg-ink-paper px-2.5 font-semibold text-zinc-700 hover:bg-ink-well"
            >
              Về 7 ngày mặc định
            </button>
          )}
          {realtimeSync.chuaCoMaKhungCount > 0 && (
            <span className="ml-auto text-xs font-medium text-amber-900">
              Lưu ý: API báo {realtimeSync.chuaCoMaKhungCount} job chưa có mã khung.
            </span>
          )}
        </div>

        {realtimeSync.error && (
          <p role="alert" className="rounded-[2px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {realtimeSync.error}
          </p>
        )}
      </section>

      <KehoachImportPanel title="Kế Hoạch" previewEnabled={Boolean(kehoachUrl)} savedRef={{ ref: SAVED_API_REF, seasons: SAVED_API_SEASONS }}>
        {(onSave) => <ApiSourceInput source="ke-hoach" label="Kế Hoạch" initialUrl={INITIAL_KEHOACH_URL} onSave={onSave} />}
      </KehoachImportPanel>

      <section className="space-y-3 rounded-[2px] border border-ink-border bg-white p-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-ink-charcoal">
          <FeatureIcon name="frames" size="section" />
          Phòng Bảng
        </h2>
        <ApiSourceInput source="phong-bang" label="Phòng Bảng" />
      </section>

      <SampleFileImport title="Phát Triển Mẫu">
        {(onSave) => (
          <div className="space-y-3">
            <ApiSourceInput source="phat-trien-mau" label="Phát Triển Mẫu" initialUrl={normalizeImportUrl(sharePointSampleUrl) ?? ''} onSave={onSave} />
            <SharePointWebhookInput />
          </div>
        )}
      </SampleFileImport>
    </div>
  );
}
