import { useId, useState, type FormEvent } from 'react';
import { ArrowSquareOut } from '@phosphor-icons/react';
import { getDataSourceInfo, normalizeImportUrl } from '../services/dataAdapter';
import { getKehoachApiLink } from '../services/kehoachApi';
import { useKhungBan } from '../store/useKhungBanStore';
import type { ImportSource } from '../types/khungban';
import { KehoachImportPanel } from './KehoachImportPanel';
import { SampleFileImport } from './SampleFileImport';
import { FeatureIcon } from './FeatureIcon';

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

export function ApiImportsView() {
  const { sharePointSampleUrl } = getDataSourceInfo();
  const { importSourceUrls } = useKhungBan();
  const kehoachUrl = importSourceUrls?.['ke-hoach'] ?? INITIAL_KEHOACH_URL;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <FeatureIcon name="api" />
        <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">API &amp; nhập dữ liệu</h1>
      </div>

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
        {(onSave) => <ApiSourceInput source="phat-trien-mau" label="Phát Triển Mẫu" initialUrl={normalizeImportUrl(sharePointSampleUrl) ?? ''} onSave={onSave} />}
      </SampleFileImport>
    </div>
  );
}
