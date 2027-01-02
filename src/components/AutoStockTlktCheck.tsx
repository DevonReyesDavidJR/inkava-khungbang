import { useEffect, useRef } from 'react';
import { TODAY } from '../data/seedData';
import { fetchKhungByRef } from '../services/kehoachApi';
import { useKhungBan } from '../store/useKhungBanStore';
import { styleKey } from '../utils/demandScope';
import { checkStockRecord, inStock } from '../utils/stockTlkt';

const GAP_MS = 4_000; // API Kế hoạch cho 30 lượt/phút chung cả xưởng
const POLL_MS = 60_000;
const SAVE_EVERY = 10;

/** Tự so bộ khung chờ vào kho với TLKT, mỗi bộ một lần trong ngày. Khớp thì vào kho, chưa khớp thì ghi lý do. */
export function AutoStockTlktCheck() {
  const { verifiedFrames, requests, saveStockChecks } = useKhungBan();
  const ref = useRef({ verifiedFrames, requests, saveStockChecks });
  ref.current = { verifiedFrames, requests, saveStockChecks };

  useEffect(() => {
    let stopped = false;
    let running = false;
    const run = async () => {
      if (running || stopped) return;
      running = true;
      let results: Parameters<typeof saveStockChecks>[0] = [];
      const save = () => { if (results.length && !stopped) ref.current.saveStockChecks(results); results = []; };
      try {
        const due = (ref.current.verifiedFrames ?? []).filter((v) => !inStock(v) && v.tlktAt !== TODAY);
        const byStyle = new Map<string, typeof due>();
        for (const v of due) {
          const known = checkStockRecord(v, ref.current.requests, null);
          if (known) results.push({ id: v.id, verifiedAt: v.verifiedAt, ...known });
          else byStyle.set(styleKey(v.styleCode), [...(byStyle.get(styleKey(v.styleCode)) ?? []), v]);
        }
        save();
        let done = 0;
        for (const list of byStyle.values()) {
          if (stopped) return;
          const tlkt = await fetchKhungByRef(list[0].styleCode);
          for (const v of list) {
            const result = checkStockRecord(v, ref.current.requests, tlkt);
            if (result) results.push({ id: v.id, verifiedAt: v.verifiedAt, ...result });
          }
          done += 1;
          if (done % SAVE_EVERY === 0) save();
          await new Promise((resolve) => window.setTimeout(resolve, GAP_MS));
        }
      } catch {
        // API chưa trả lời: lần sau thử tiếp các bộ còn lại
      } finally {
        save();
        running = false;
      }
    };
    // Đợi trạng thái chung tải xong rồi mới chạy.
    const first = window.setTimeout(() => void run(), 25_000);
    const timer = window.setInterval(() => void run(), POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
