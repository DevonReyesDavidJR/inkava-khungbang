import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { AccountPermissionOverrides, UserAccount, UserRole } from '../types/khungban';
import { ROLES, TODAY, formatVnDateFull } from '../data/seedData';
import { setActivePermissionOverrides } from './permissions';
import { getAuthToken, isServerApiMode, serverApiRequest, setAuthToken } from '../services/serverSync';

const AUTH_ACCOUNTS_KEY = 'ink_p2_screenops_accounts_v2';
const AUTH_SESSION_KEY = 'ink_p2_screenops_session_v2';
const AUTH_LOGIN_GUARD_KEY = 'ink_p2_screenops_login_guard_v1';
const HASH_SALT = 'inkava-screenops-v1::';
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 30_000;

interface LoginGuardState {
  failedCount: number;
  lockedUntil: number;
}

function loadLoginGuard(): LoginGuardState {
  try {
    const raw = localStorage.getItem(AUTH_LOGIN_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LoginGuardState;
      if (typeof parsed.failedCount === 'number' && typeof parsed.lockedUntil === 'number') {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { failedCount: 0, lockedUntil: 0 };
}

function saveLoginGuard(state: LoginGuardState): void {
  try {
    localStorage.setItem(AUTH_LOGIN_GUARD_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

/**
 * Pure-JS SHA-256 (used only in local offline mode; online API mode hashes on server).
 */
function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(padLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function hashPassword(username: string, rawPassword: string): string {
  return sha256Hex(`${HASH_SALT}${username.trim().toLowerCase()}::${rawPassword}`);
}

function nowVnLabel(): string {
  const d = new Date();
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${formatVnDateFull(TODAY)} ${time}`;
}

// Chỉ có khi chạy dev: bản đóng gói ai cũng tải được nên không chứa mật khẩu mẫu.
const DEFAULT_ACCOUNTS_SEED: Array<{
  id: string;
  username: string;
  initialPassword: string;
  displayName: string;
  department: string;
  role: UserRole;
  isRootAdmin?: boolean;
}> = import.meta.env.DEV ? [
  {
    id: 'ACC-ADMIN',
    username: 'inkava',
    initialPassword: 'inkava',
    displayName: 'Quản trị hệ thống (Admin)',
    department: 'Quản trị hệ thống',
    role: 'ADMIN',
    isRootAdmin: true,
  },
] : [];

function createDefaultAccounts(): UserAccount[] {
  const createdAt = formatVnDateFull(TODAY);
  return DEFAULT_ACCOUNTS_SEED.map((seed) => ({
    id: seed.id,
    username: seed.username,
    passwordHash: hashPassword(seed.username, seed.initialPassword),
    displayName: seed.displayName,
    department: seed.department,
    role: seed.role,
    active: true,
    isRootAdmin: seed.isRootAdmin,
    createdAt,
  }));
}

function loadLocalAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(AUTH_ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as UserAccount[];
      if (Array.isArray(parsed) && parsed.some((a) => a.isRootAdmin)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultAccounts();
}

function loadLocalSessionAccountId(): string | null {
  try {
    return localStorage.getItem(AUTH_SESSION_KEY);
  } catch {
    return null;
  }
}

type AuthActionResult = Promise<{ ok: boolean; error?: string }>;

interface AuthContextValue {
  accounts: UserAccount[];
  currentUser: UserAccount | null;
  isAdmin: boolean;
  authReady: boolean;
  login: (username: string, password: string) => AuthActionResult;
  logout: () => void;
  changeOwnPassword: (oldPassword: string, newPassword: string) => AuthActionResult;
  createAccount: (params: {
    username: string;
    password: string;
    displayName: string;
    department: string;
    role: UserRole;
  }) => AuthActionResult;
  updateAccount: (
    accountId: string,
    patch: {
      displayName?: string;
      department?: string;
      role?: UserRole;
      customPermissions?: AccountPermissionOverrides | undefined;
    }
  ) => AuthActionResult;
  toggleAccountActive: (accountId: string) => AuthActionResult;
  resetAccountPassword: (accountId: string, newPassword: string) => AuthActionResult;
  deleteAccount: (accountId: string) => AuthActionResult;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const apiMode = isServerApiMode();
  const [accounts, setAccounts] = useState<UserAccount[]>(() => (apiMode ? [] : loadLocalAccounts()));
  const [sessionId, setSessionId] = useState<string | null>(() => (apiMode ? null : loadLocalSessionAccountId()));
  const [serverUser, setServerUser] = useState<UserAccount | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(() => !apiMode);

  // Restore online session on mount in API mode
  useEffect(() => {
    if (!apiMode) return;
    let cancelled = false;
    const bootstrapOnlineAuth = async () => {
      const token = getAuthToken();
      if (!token) {
        if (!cancelled) setAuthReady(true);
        return;
      }
      const meRes = await serverApiRequest<{ user: UserAccount }>('/auth/me');
      if (cancelled) return;
      if (meRes.ok && meRes.data?.user) {
        const u = { ...meRes.data.user, passwordHash: '' };
        setServerUser(u);
        if (u.role === 'ADMIN') {
          const listRes = await serverApiRequest<{ accounts: UserAccount[] }>('/accounts');
          if (!cancelled && listRes.ok && listRes.data?.accounts) {
            setAccounts(listRes.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
          }
        }
      } else {
        setAuthToken(null);
        setServerUser(null);
      }
      if (!cancelled) setAuthReady(true);
    };
    bootstrapOnlineAuth();
    return () => {
      cancelled = true;
    };
  }, [apiMode]);

  const currentUser = useMemo(() => {
    if (apiMode) return serverUser;
    if (!sessionId) return null;
    const found = accounts.find((a) => a.id === sessionId);
    if (!found || !found.active) return null;
    return found;
  }, [apiMode, serverUser, accounts, sessionId]);

  useEffect(() => {
    if (apiMode) return;
    try {
      localStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch {
      // ignore
    }
  }, [apiMode, accounts]);

  useEffect(() => {
    if (apiMode) return;
    try {
      if (currentUser) localStorage.setItem(AUTH_SESSION_KEY, currentUser.id);
      else localStorage.removeItem(AUTH_SESSION_KEY);
    } catch {
      // ignore
    }
  }, [apiMode, currentUser]);

  useEffect(() => {
    setActivePermissionOverrides(currentUser?.customPermissions);
  }, [currentUser]);

  const login: AuthContextValue['login'] = async (username, password) => {
    if (apiMode) {
      const res = await serverApiRequest<{ token: string; user: UserAccount }>('/auth/login', {
        method: 'POST',
        body: { username, password },
        withAuth: false,
      });
      if (!res.ok || !res.data?.token || !res.data?.user) {
        return { ok: false, error: res.error ?? 'Đăng nhập thất bại.' };
      }
      setAuthToken(res.data.token);
      const loggedInUser = { ...res.data.user, passwordHash: '' };
      setServerUser(loggedInUser);
      if (loggedInUser.role === 'ADMIN') {
        const listRes = await serverApiRequest<{ accounts: UserAccount[] }>('/accounts');
        if (listRes.ok && listRes.data?.accounts) {
          setAccounts(listRes.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
        }
      }
      return { ok: true };
    }

    // Local mode
    const now = Date.now();
    const guard = loadLoginGuard();
    if (guard.lockedUntil > now) {
      const waitSec = Math.ceil((guard.lockedUntil - now) / 1000);
      return { ok: false, error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Vui lòng thử lại sau ${waitSec} giây.` };
    }

    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      return { ok: false, error: 'Vui lòng nhập đầy đủ mã nhân viên và mật khẩu.' };
    }

    const recordFailure = (): { ok: false; error: string } => {
      const nextCount = guard.failedCount + 1;
      if (nextCount >= MAX_FAILED_LOGINS) {
        saveLoginGuard({ failedCount: 0, lockedUntil: Date.now() + LOCKOUT_MS });
        return {
          ok: false,
          error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Tạm khóa đăng nhập trong ${LOCKOUT_MS / 1000} giây.`,
        };
      }
      saveLoginGuard({ failedCount: nextCount, lockedUntil: 0 });
      return { ok: false, error: 'Mã nhân viên hoặc mật khẩu không đúng.' };
    };

    const account = accounts.find((a) => a.username.toLowerCase() === cleanUser);
    if (!account) return recordFailure();
    if (!account.active) {
      return { ok: false, error: 'Tài khoản này đã bị Admin tạm khóa. Liên hệ quản trị hệ thống.' };
    }
    if (hashPassword(account.username, password) !== account.passwordHash) {
      return recordFailure();
    }

    saveLoginGuard({ failedCount: 0, lockedUntil: 0 });
    const loginTime = nowVnLabel();
    setAccounts((prev) =>
      prev.map((a) => (a.id === account.id ? { ...a, lastLoginAt: loginTime } : a))
    );
    setSessionId(account.id);
    return { ok: true };
  };

  const logout = () => {
    if (apiMode && getAuthToken()) {
      void serverApiRequest('/auth/logout', { method: 'POST' });
    }
    setAuthToken(null);
    setServerUser(null);
    setSessionId(null);
    setActivePermissionOverrides(undefined);
  };

  const changeOwnPassword: AuthContextValue['changeOwnPassword'] = async (oldPassword, newPassword) => {
    if (!currentUser) return { ok: false, error: 'Chưa đăng nhập.' };
    if (apiMode) {
      const res = await serverApiRequest<{ token?: string }>('/auth/password', {
        method: 'PATCH',
        body: { oldPassword, newPassword },
      });
      if (res.ok && res.data?.token) setAuthToken(res.data.token);
      return res.ok ? { ok: true } : { ok: false, error: res.error };
    }
    if (newPassword.length < 4) {
      return { ok: false, error: 'Mật khẩu mới cần tối thiểu 4 ký tự.' };
    }
    if (hashPassword(currentUser.username, oldPassword) !== currentUser.passwordHash) {
      return { ok: false, error: 'Mật khẩu hiện tại không đúng.' };
    }
    const nextHash = hashPassword(currentUser.username, newPassword);
    setAccounts((prev) =>
      prev.map((a) => (a.id === currentUser.id ? { ...a, passwordHash: nextHash } : a))
    );
    return { ok: true };
  };

  const createAccount: AuthContextValue['createAccount'] = async (params) => {
    if (currentUser?.role !== 'ADMIN') {
      return { ok: false, error: 'Chỉ tài khoản Admin mới có quyền tạo tài khoản.' };
    }
    if (apiMode) {
      const res = await serverApiRequest<{ accounts: UserAccount[] }>('/accounts', {
        method: 'POST',
        body: params,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.data?.accounts) setAccounts(res.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
      return { ok: true };
    }

    const rawCode = params.username.trim();
    if (!/^[A-Za-z0-9._-]{2,32}$/.test(rawCode)) {
      return { ok: false, error: 'Mã nhân viên gồm 2-32 ký tự chữ, số hoặc dấu . _ -' };
    }
    if (accounts.some((a) => a.username.toLowerCase() === rawCode.toLowerCase())) {
      return { ok: false, error: `Mã nhân viên "${rawCode}" đã tồn tại.` };
    }
    if (params.password.length < 4) {
      return { ok: false, error: 'Mật khẩu cần tối thiểu 4 ký tự.' };
    }
    if (!params.displayName.trim()) {
      return { ok: false, error: 'Vui lòng nhập chức danh / tên hiển thị.' };
    }

    const newAcc: UserAccount = {
      id: `ACC-${Date.now().toString(36).toUpperCase()}`,
      username: rawCode,
      passwordHash: hashPassword(rawCode, params.password),
      displayName: params.displayName.trim(),
      department: params.department.trim() || ROLES[params.role].department,
      role: params.role,
      active: true,
      createdAt: formatVnDateFull(TODAY),
    };
    setAccounts((prev) => [...prev, newAcc]);
    return { ok: true };
  };

  const updateAccount: AuthContextValue['updateAccount'] = async (accountId, patch) => {
    if (currentUser?.role !== 'ADMIN') {
      return { ok: false, error: 'Chỉ tài khoản Admin mới có quyền phân quyền.' };
    }
    if (apiMode) {
      const res = await serverApiRequest<{ accounts: UserAccount[] }>(`/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        body: patch,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.data?.accounts) setAccounts(res.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
      return { ok: true };
    }

    const target = accounts.find((a) => a.id === accountId);
    if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
    if (target.isRootAdmin && patch.role && patch.role !== 'ADMIN') {
      return { ok: false, error: 'Không thể hạ quyền tài khoản Admin gốc.' };
    }
    setAccounts((prev) =>
      prev.map((a) => {
        if (a.id !== accountId) return a;
        const nextRole = target.isRootAdmin ? 'ADMIN' : patch.role ?? a.role;
        return {
          ...a,
          displayName: patch.displayName !== undefined ? patch.displayName.trim() || a.displayName : a.displayName,
          department: patch.department !== undefined ? patch.department.trim() || a.department : a.department,
          role: nextRole,
          customPermissions:
            nextRole === 'ADMIN'
              ? undefined
              : 'customPermissions' in patch
                ? patch.customPermissions
                : a.customPermissions,
        };
      })
    );
    return { ok: true };
  };

  const toggleAccountActive: AuthContextValue['toggleAccountActive'] = async (accountId) => {
    if (currentUser?.role !== 'ADMIN') {
      return { ok: false, error: 'Chỉ Admin mới có quyền khóa/mở tài khoản.' };
    }
    if (apiMode) {
      const res = await serverApiRequest<{ accounts: UserAccount[] }>(
        `/accounts/${encodeURIComponent(accountId)}/toggle`,
        { method: 'PATCH' }
      );
      if (!res.ok) return { ok: false, error: res.error };
      if (res.data?.accounts) setAccounts(res.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
      return { ok: true };
    }

    const target = accounts.find((a) => a.id === accountId);
    if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
    if (target.isRootAdmin) {
      return { ok: false, error: 'Không thể khóa tài khoản Admin gốc.' };
    }
    setAccounts((prev) =>
      prev.map((a) => (a.id === accountId ? { ...a, active: !a.active } : a))
    );
    return { ok: true };
  };

  const resetAccountPassword: AuthContextValue['resetAccountPassword'] = async (accountId, newPassword) => {
    if (currentUser?.role !== 'ADMIN') {
      return { ok: false, error: 'Chỉ Admin mới có quyền đặt lại mật khẩu.' };
    }
    if (apiMode) {
      const res = await serverApiRequest<{ accounts: UserAccount[] }>(
        `/accounts/${encodeURIComponent(accountId)}/password`,
        { method: 'PATCH', body: { newPassword } }
      );
      if (!res.ok) return { ok: false, error: res.error };
      if (res.data?.accounts) setAccounts(res.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
      return { ok: true };
    }

    if (newPassword.length < 4) {
      return { ok: false, error: 'Mật khẩu mới cần tối thiểu 4 ký tự.' };
    }
    const target = accounts.find((a) => a.id === accountId);
    if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
    const nextHash = hashPassword(target.username, newPassword);
    setAccounts((prev) =>
      prev.map((a) => (a.id === accountId ? { ...a, passwordHash: nextHash } : a))
    );
    return { ok: true };
  };

  const deleteAccount: AuthContextValue['deleteAccount'] = async (accountId) => {
    if (currentUser?.role !== 'ADMIN') {
      return { ok: false, error: 'Chỉ Admin mới có quyền xóa tài khoản.' };
    }
    if (apiMode) {
      const res = await serverApiRequest<{ accounts: UserAccount[] }>(
        `/accounts/${encodeURIComponent(accountId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return { ok: false, error: res.error };
      if (res.data?.accounts) setAccounts(res.data.accounts.map((a) => ({ ...a, passwordHash: '' })));
      return { ok: true };
    }

    const target = accounts.find((a) => a.id === accountId);
    if (!target) return { ok: false, error: 'Không tìm thấy tài khoản.' };
    if (target.isRootAdmin) {
      return { ok: false, error: 'Không thể xóa tài khoản Admin gốc.' };
    }
    if (target.id === currentUser.id) {
      return { ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập.' };
    }
    setAccounts((prev) => prev.filter((a) => a.id !== accountId));
    return { ok: true };
  };

  const value: AuthContextValue = {
    accounts,
    currentUser,
    isAdmin: currentUser?.role === 'ADMIN',
    authReady,
    login,
    logout,
    changeOwnPassword,
    createAccount,
    updateAccount,
    toggleAccountActive,
    resetAccountPassword,
    deleteAccount,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
