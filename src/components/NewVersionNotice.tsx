import { useEffect, useState } from 'react';

const CHECK_MS = 5 * 60_000;
const BUNDLE = /\/assets\/index-[^"']+\.js/;

/** Máy mở sẵn vẫn chạy bản cũ sau khi server cập nhật: so tên file JS đang chạy với bản trên server rồi nhắc tải lại. */
export function NewVersionNotice() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const running = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.src.match(BUNDLE)?.[0];
    if (!running) return; // chạy dev thì không có file đóng gói
    const check = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch('/', { cache: 'no-store' });
        const latest = res.ok ? (await res.text()).match(BUNDLE)?.[0] : undefined;
        if (latest) setStale(latest !== running);
      } catch {
        // mất mạng: lần sau kiểm lại
      }
    };
    const timer = window.setInterval(() => void check(), CHECK_MS);
    const onVisible = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!stale) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 shadow-lg"
    >
      Đã có bản mới. Tải lại để dữ liệu ghi đúng.
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-10 shrink-0 rounded-lg bg-ink-charcoal px-3 text-sm font-medium text-white"
      >
        Tải lại
      </button>
    </div>
  );
}
