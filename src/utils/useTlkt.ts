import { useEffect, useState } from 'react';
import { fetchKhungByRef, type KehoachKhungResponse } from '../services/kehoachApi';

interface TlktState {
  ref: string;
  data: KehoachKhungResponse | null;
  error: string;
  /** Đang xem bản đã lưu, hoặc bản mới vừa khác bản đã lưu. */
  note: string;
  /** Tăng khi bản mới khác bản đang xem: lựa chọn theo bản cũ không còn chắc đúng. */
  changes: number;
}

const builtAt = (r: KehoachKhungResponse) => {
  const at = r.builtAt ? new Date(r.builtAt) : null;
  return at && !Number.isNaN(at.getTime())
    ? ` lúc ${at.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }).replace('-', '/')}` : '';
};

/** TLKT của một mã: hiện ngay bản server đã lưu (nếu có), rồi thay bằng bản mới khi API Kế hoạch trả lời. */
export function useTlkt(ref: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<TlktState>({ ref: '', data: null, error: '', note: '', changes: 0 });

  useEffect(() => {
    if (!ref) return;
    const controller = new AbortController();
    let old: KehoachKhungResponse | null = null;
    setState({ ref, data: null, error: '', note: '', changes: 0 });
    fetchKhungByRef(ref, undefined, controller.signal, (saved) => {
      if (controller.signal.aborted) return;
      old = saved;
      setState({ ref, data: saved, error: '', note: `Đang xem TLKT${builtAt(saved)}, app đang kiểm tra bản mới.`, changes: 0 });
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        const same = !old || JSON.stringify(old.items) === JSON.stringify(data.items);
        setState({ ref, data: old && same ? old : data, error: '', note: same ? '' : 'TLKT vừa có bản mới.', changes: same ? 0 : 1 });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (old) setState((s) => ({ ...s, note: `Đang xem TLKT${builtAt(old!)}. Chưa lấy được bản mới từ API Kế hoạch.` }));
        else setState({ ref, data: null, error: e instanceof Error && e.name !== 'AbortError' ? e.message : 'API Kế hoạch chưa trả lời.', note: '', changes: 0 });
      });
    return () => controller.abort();
  }, [ref, attempt]);

  const current = state.ref === ref ? state : { data: null, error: '', note: '', changes: 0 };
  return { ...current, retry: () => setAttempt((n) => n + 1) };
}
