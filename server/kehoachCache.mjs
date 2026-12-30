// Nhiều máy hỏi cùng một URL thì dùng chung một lần gọi API Kế hoạch (giới hạn 30 lần/phút cho cả khóa), kể cả khi lần gọi đó chưa xong.
const PLAN_TTL_MS = 30_000;
const REF_TTL_MS = 10 * 60_000;

/**
 * `saved` ({ get(url), set(url, text) }) giữ bản TLKT gần nhất qua lần khởi động lại: API mất 4 đến 10 giây cho lần tra đầu của mỗi mã.
 * `onNewPlan(text)` chạy khi Kế hoạch có bản mới.
 */
export function createKehoachCache(now = Date.now, { saved, onNewPlan } = {}) {
  const entries = new Map();
  let datasetVersion = null;

  /**
   * `load` trả { status, ok, text }. Lỗi thì không nhớ, lần hỏi sau gọi lại.
   * `allowOld`: chưa có bản mới thì trả ngay bản đã lưu kèm `old: true`, vẫn gọi API ở phía sau. Nơi hỏi phải tự hỏi lại bản mới.
   */
  return function getShared(url, isRef, load, allowOld = false) {
    for (const [key, entry] of entries) if (entry.expiresAt <= now()) entries.delete(key);
    let entry = entries.get(url);
    if (!entry) {
      entry = { isRef, expiresAt: Infinity, promise: null };
      const mine = entry;
      const forget = () => { if (entries.get(url) === mine) entries.delete(url); };
      mine.promise = load().then((result) => {
        if (!result.ok) {
          forget();
          return result;
        }
        mine.expiresAt = now() + (isRef ? REF_TTL_MS : PLAN_TTL_MS);
        if (isRef) saved?.set(url, result.text);
        const version = isRef ? null : result.text.match(/"datasetVersion"\s*:\s*(\d+)/)?.[1];
        if (version && version !== datasetVersion) {
          // Kế hoạch có bản mới: chi tiết khung đã nhớ có thể cũ.
          datasetVersion = version;
          for (const [key, other] of entries) if (other.isRef) entries.delete(key);
          onNewPlan?.(result.text);
        }
        return result;
      }, (err) => {
        forget();
        throw err;
      });
      entries.set(url, mine);
    }
    if (allowOld && isRef && entry.expiresAt === Infinity) {
      const text = saved?.get(url);
      if (text) {
        entry.promise.catch(() => {}); // lỗi sẽ báo ở lần hỏi bản mới
        return Promise.resolve({ status: 200, ok: true, text, old: true });
      }
    }
    return entry.promise;
  };
}

/** Các mã trong kế hoạch: mã cần từ hôm nay xếp trước (gần nhất trước), mã đã qua ngày xuống cuối. */
export function planRefs(planText, today) {
  const dayOf = new Map();
  for (const item of JSON.parse(planText).items ?? []) {
    const day = String(item?.firstNeeded ?? '').slice(0, 10);
    const rank = day >= today ? `0${day}` : `1${day}`;
    for (const print of item?.prints ?? []) {
      const ref = String(print?.ref ?? '').trim();
      if (ref && !(dayOf.get(ref) <= rank)) dayOf.set(ref, rank);
    }
  }
  return [...dayOf].sort((a, b) => a[1].localeCompare(b[1])).map(([ref]) => ref);
}
