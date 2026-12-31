const KEEP_MS = 24 * 60 * 60_000;
const ONLINE_MS = 60_000;
const MAX_DEVICES = 20;

/**
 * Ai đang mở app, ở trang nào. Mỗi máy báo kèm lần hỏi dữ liệu định kỳ.
 * shortcut: chỉ nhớ trong RAM, khởi động lại server thì mất phần "đã rời đi"; cần lịch sử lâu dài thì ghi SQLite.
 */
export function createPresence(now = Date.now) {
  const accounts = new Map(); // accountId -> Map(máy -> { tab, at, left })
  return {
    seen(accountId, device, tab) {
      if (!/^[\w-]{1,40}$/.test(device ?? '') || !/^[a-z]{1,20}$/.test(tab ?? '')) return;
      const devices = accounts.get(accountId) ?? new Map();
      accounts.set(accountId, devices);
      devices.delete(device); // ghi lại ở cuối, để máy lâu không thấy nhất luôn đứng đầu
      devices.set(device, { tab, at: now(), left: false });
      if (devices.size > MAX_DEVICES) devices.delete(devices.keys().next().value);
    },
    /** Đăng xuất, đổi mật khẩu hoặc khóa tài khoản: mọi máy của tài khoản đều mất phiên. */
    left(accountId) {
      for (const d of accounts.get(accountId)?.values() ?? []) d.left = true;
    },
    list() {
      const out = [];
      for (const [accountId, devices] of accounts) {
        for (const [device, d] of devices) {
          const agoMs = now() - d.at;
          if (agoMs > KEEP_MS) devices.delete(device);
          else out.push({ accountId, device, tab: d.tab, agoMs, online: !d.left && agoMs <= ONLINE_MS });
        }
      }
      return out.sort((a, b) => a.agoMs - b.agoMs);
    },
  };
}
