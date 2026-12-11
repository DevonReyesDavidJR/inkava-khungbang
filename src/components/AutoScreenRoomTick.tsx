import { useEffect, useRef } from 'react';
import { lookupScreenRoomPlans } from '../services/screenRoomPlan';
import { useKhungBan } from '../store/useKhungBanStore';
import { refKey, shortRefKey } from '../utils/screenRoomStatus';

const POLL_MS = 3 * 60_000;

/**
 * Tự đối chiếu file Phòng Bảng: màu nào đã tô xanh thì tích luôn các khung của màu đó trong hệ thống
 * (không cần bấm duyệt tay). Đọc bản file server đã tải về; chạy khi danh sách mã chờ chụp đổi và định kỳ.
 */
export function AutoScreenRoomTick() {
  const { requests, reconcileScreenRoomShotRows } = useKhungBan();
  const reconcileRef = useRef(reconcileScreenRoomShotRows);
  reconcileRef.current = reconcileScreenRoomShotRows;

  const refs = Array.from(new Set(
    requests
      .filter((r) => r.status !== 'DA_XONG' && !r.orderCancelled)
      .flatMap((r) => [refKey(r.styleCode), shortRefKey(r.styleCode)])
      .filter((v): v is string => Boolean(v))
  )).sort();
  const refsKey = refs.join('|');
  const refsRef = useRef(refs);
  refsRef.current = refs;

  useEffect(() => {
    if (!refsKey) return;
    let stopped = false;
    let running = false;
    const run = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const res = await lookupScreenRoomPlans(refsRef.current);
        if (!stopped && res.rows.length > 0) reconcileRef.current(res.rows);
      } catch {
        // lần sau thử lại
      } finally {
        running = false;
      }
    };
    // Đợi trạng thái chung tải xong rồi mới chạy, để không ghi đè dữ liệu cũ.
    const first = window.setTimeout(() => void run(), 15_000);
    const timer = window.setInterval(() => void run(), POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refsKey]);

  return null;
}
