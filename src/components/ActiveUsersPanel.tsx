import { useEffect, useState } from 'react';
import { useAuth } from '../auth/authStore';
import { isServerApiMode, serverApiRequest } from '../services/serverSync';
import { useKhungBan } from '../store/useKhungBanStore';
import type { UserAccount } from '../types/khungban';
import { workOfDay } from '../utils/activity';
import { Dialog } from './Dialog';

const POLL_MS = 10_000;

interface Seen { accountId: string; device: string; tab: string; agoMs: number; online: boolean }

const vn = (ms: number, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', ...opts }).format(ms);
const dayOf = (ms: number) => vn(ms, { day: '2-digit', month: '2-digit', year: 'numeric' });
const clockOf = (ms: number) => vn(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Admin xem ai đang mở app, ở trang nào và việc gần nhất đã lưu. */
export function ActiveUsersPanel({ tabLabels }: { tabLabels: Record<string, string> }) {
  const { accounts, currentUser } = useAuth();
  const { auditLogs } = useKhungBan();
  const [data, setData] = useState<{ at: number; seen: Seen[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [openAccount, setOpenAccount] = useState<UserAccount | null>(null);

  useEffect(() => {
    if (!isServerApiMode()) return;
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      const res = await serverApiRequest<{ seen: Seen[] }>('/accounts/online');
      if (stopped) return;
      setFailed(!res.ok);
      if (res.ok && res.data) setData({ at: Date.now(), seen: res.data.seen });
    };
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  if (!isServerApiMode()) return null;

  const today = dayOf(Date.now());
  const rows = (data?.seen ?? []).flatMap((s) => {
    const account = accounts.find((a) => a.id === s.accountId);
    return account ? [{ ...s, account, lastAt: data!.at - s.agoMs }] : [];
  });
  // Xếp theo tên, không theo tín hiệu mới nhất, để các dòng không nhảy chỗ mỗi 10 giây.
  const online = rows.filter((r) => r.online).sort((a, b) => a.account.displayName.localeCompare(b.account.displayName, 'vi') || a.device.localeCompare(b.device));
  const people = new Set(online.map((r) => r.accountId)).size;
  // Người đã rời đi chỉ hiện một dòng (lần cuối), và chỉ khi không còn máy nào đang mở.
  const left = rows.filter((r, i) =>
    dayOf(r.lastAt) === today && !online.some((o) => o.accountId === r.accountId) && rows.findIndex((x) => x.accountId === r.accountId) === i);
  const openWork = openAccount ? workOfDay(auditLogs, openAccount.username, today) : [];

  const renderRow = (r: (typeof rows)[number]) => {
    const last = workOfDay(auditLogs, r.account.username, today)[0];
    return (
      <li key={`${r.accountId}-${r.device}`} className="grid gap-x-5 gap-y-1 px-4 py-3 text-sm md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.8fr)] md:items-center">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${r.online ? 'bg-emerald-600' : 'border-2 border-slate-400'}`} />
          <div className="min-w-0">
            <button type="button" onClick={() => setOpenAccount(r.account)} className="inline-flex min-h-9 max-w-full items-center text-left font-semibold text-ink-charcoal underline decoration-slate-300 underline-offset-4 hover:decoration-current">
              <span className="truncate">{r.account.displayName}</span>
            </button>
            <div className="truncate text-xs text-ink-muted">{r.account.username}{r.accountId === currentUser?.id ? ' (bạn)' : ''}, {r.account.department}</div>
          </div>
        </div>
        <div className="min-w-0 pl-5 md:pl-0">
          <span className="text-ink-muted">{r.online ? 'Đang xem: ' : 'Trang cuối: '}</span>
          <span className="font-medium text-ink-charcoal">{tabLabels[r.tab] ?? r.tab}</span>
          {!r.online && <div className="text-xs tabular-nums text-ink-muted">Rời đi lúc {clockOf(r.lastAt)}</div>}
        </div>
        <div className="min-w-0 pl-5 md:pl-0">
          {last ? (
            <>
              <div className="text-ink-charcoal"><span className="tabular-nums text-ink-muted">{last.timestamp.slice(11)}</span> {last.action}</div>
              <div className="truncate text-xs text-ink-muted" title={last.entity}>{last.entity}</div>
            </>
          ) : <span className="text-ink-muted">Hôm nay chưa lưu thay đổi nào</span>}
        </div>
      </li>
    );
  };

  return (
    <section className="overflow-hidden rounded-lg border border-ink-border bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink-border px-4 py-3">
        <h2 className="text-lg font-semibold text-ink-charcoal">Đang dùng hệ thống{data ? `: ${people} tài khoản${online.length > people ? `, ${online.length} máy` : ''}` : ''}</h2>
        {failed
          ? <p role="alert" className="text-sm font-medium text-red-700">Chưa tải được, đang thử lại{data ? `. Số liệu lúc ${clockOf(data.at)}` : ''}</p>
          : <p className="text-xs text-ink-muted">Tự cập nhật mỗi 10 giây. Bấm tên để xem việc hôm nay.</p>}
      </div>
      {data ? (
        <ul className="divide-y divide-ink-border">
          {online.length > 0 ? online.map(renderRow) : <li className="px-4 py-3 text-sm text-ink-muted">Chưa thấy ai đang mở app.</li>}
        </ul>
      ) : !failed && <p className="px-4 py-3 text-sm text-ink-muted">Đang tải...</p>}
      {left.length > 0 && (
        <>
          <h3 className="border-y border-ink-border bg-ink-paper px-4 py-2 text-sm font-semibold text-ink-charcoal">Đã rời đi hôm nay ({left.length})</h3>
          <ul className="divide-y divide-ink-border">{left.map(renderRow)}</ul>
        </>
      )}
      {openAccount && (
        <Dialog width="lg" title={openAccount.displayName} subtitle={`${openAccount.username}, đã lưu ${openWork.length} việc hôm nay`} onClose={() => setOpenAccount(null)}>
          {openWork.length === 0 ? (
            <p className="px-4 pb-5 text-sm text-ink-muted sm:px-5">Hôm nay chưa lưu thay đổi nào.</p>
          ) : (
            <ol className="divide-y divide-ink-border border-t border-ink-border">
              {openWork.map((log) => (
                <li key={log.id} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 px-4 py-3 text-sm sm:px-5">
                  <span className="tabular-nums text-ink-muted">{log.timestamp.slice(11)}</span>
                  <div className="min-w-0 break-words">
                    <div className="font-semibold text-ink-charcoal">{log.action}</div>
                    <div className="text-ink-charcoal">{log.entity}</div>
                    <div className="text-ink-muted">{log.detail}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Dialog>
      )}
    </section>
  );
}
