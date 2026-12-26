// Nhiều máy hỏi cùng một URL thì dùng chung một lần gọi API Kế hoạch (giới hạn 30 lần/phút cho cả khóa), kể cả khi lần gọi đó chưa xong.
const PLAN_TTL_MS = 30_000;
const REF_TTL_MS = 10 * 60_000;

export function createKehoachCache(now = Date.now) {
  const entries = new Map();
  let datasetVersion = null;

  /** `load` trả { status, ok, text }. Lỗi thì không nhớ, lần hỏi sau gọi lại. */
  return function getShared(url, isRef, load) {
    for (const [key, entry] of entries) if (entry.expiresAt <= now()) entries.delete(key);
    const hit = entries.get(url);
    if (hit) return hit.promise;

    const entry = { isRef, expiresAt: Infinity, promise: null };
    const forget = () => { if (entries.get(url) === entry) entries.delete(url); };
    entry.promise = load().then((result) => {
      if (!result.ok) {
        forget();
        return result;
      }
      entry.expiresAt = now() + (isRef ? REF_TTL_MS : PLAN_TTL_MS);
      const version = isRef ? null : result.text.match(/"datasetVersion"\s*:\s*(\d+)/)?.[1];
      if (version && version !== datasetVersion) {
        // Kế hoạch có bản mới: chi tiết khung đã nhớ có thể cũ.
        datasetVersion = version;
        for (const [key, other] of entries) if (other.isRef) entries.delete(key);
      }
      return result;
    }, (err) => {
      forget();
      throw err;
    });
    entries.set(url, entry);
    return entry.promise;
  };
}
