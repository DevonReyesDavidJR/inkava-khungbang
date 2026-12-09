import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.PORT || 8000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './server-data');
const DB_FILE = path.join(DATA_DIR, 'khungbang.db');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const HASH_SALT = 'inkava-screenops-v1::';
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 30_000;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const failedLoginsByIp = new Map();
let sessionSecret = process.env.SESSION_SECRET || '';
let db;

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function hashPassword(username, rawPassword) {
  return sha256Hex(`${HASH_SALT}${String(username).trim().toLowerCase()}::${rawPassword}`);
}

function nowVnLabel() {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return `${datePart} ${timePart}`;
}

function todayVnDate() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
}

function todayVnIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function mapAccountRow(row) {
  if (!row) return null;
  let customPermissions;
  if (row.custom_permissions_json) {
    try {
      customPermissions = JSON.parse(row.custom_permissions_json);
    } catch {
      customPermissions = undefined;
    }
  }
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    displayName: row.display_name,
    department: row.department,
    role: row.role,
    active: Boolean(row.active),
    isRootAdmin: Boolean(row.is_root_admin),
    ...(customPermissions ? { customPermissions } : {}),
    createdAt: row.created_at,
    ...(row.last_login_at ? { lastLoginAt: row.last_login_at } : {}),
  };
}

function sanitizeAccountForClient(acc) {
  const { passwordHash: _omit, ...safe } = acc;
  return safe;
}

function getAllAccounts() {
  const rows = db.prepare('SELECT * FROM user_accounts ORDER BY is_root_admin DESC, created_at ASC, id ASC').all();
  return rows.map(mapAccountRow);
}

function getAccountById(id) {
  const row = db.prepare('SELECT * FROM user_accounts WHERE id = ?').get(id);
  return mapAccountRow(row);
}

function getAccountByUsername(username) {
  const row = db.prepare('SELECT * FROM user_accounts WHERE lower(username) = lower(?)').get(username);
  return mapAccountRow(row);
}

function getAppState() {
  const row = db.prepare("SELECT version, updated_at, updated_by, payload_json FROM app_state WHERE key = 'main'").get();
  if (!row) return { version: 0, updatedAt: null, updatedBy: null, state: null };
  let state = null;
  if (row.payload_json) {
    try {
      state = JSON.parse(row.payload_json);
    } catch {
      state = null;
    }
  }
  return {
    version: row.version || 0,
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by || null,
    state,
  };
}

async function initDatabase() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  if (!sessionSecret) {
    try {
      sessionSecret = (await fs.readFile(SECRET_FILE, 'utf8')).trim();
    } catch {
      sessionSecret = crypto.randomBytes(32).toString('hex');
      await fs.writeFile(SECRET_FILE, sessionSecret, { mode: 0o600 });
    }
  }

  db = new DatabaseSync(DB_FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS user_accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      department TEXT NOT NULL,
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      is_root_admin INTEGER NOT NULL DEFAULT 0,
      custom_permissions_json TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      updated_by TEXT,
      payload_json TEXT
    );

    CREATE TABLE IF NOT EXISTS state_backups (
      day_key TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
  `);

  const hasRoot = db.prepare('SELECT id FROM user_accounts WHERE is_root_admin = 1 LIMIT 1').get();
  if (!hasRoot) {
    const adminUser = (process.env.INITIAL_ADMIN_USER || 'inkava').trim();
    const adminPass = process.env.INITIAL_ADMIN_PASS || 'inkava';
    db.prepare(`
      INSERT OR REPLACE INTO user_accounts
      (id, username, password_hash, display_name, department, role, active, is_root_admin, custom_permissions_json, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 1, NULL, ?, NULL)
    `).run(
      'ACC-ADMIN',
      adminUser,
      hashPassword(adminUser, adminPass),
      'Quản trị hệ thống (Admin)',
      'Quản trị hệ thống',
      'ADMIN',
      todayVnDate()
    );
  }

  const hasState = db.prepare("SELECT key FROM app_state WHERE key = 'main'").get();
  if (!hasState) {
    db.prepare("INSERT INTO app_state (key, version, updated_at, updated_by, payload_json) VALUES ('main', 0, ?, NULL, NULL)").run(
      new Date().toISOString()
    );
  }
}

function signToken(account) {
  const payload = {
    sub: account.id,
    username: account.username,
    role: account.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function getBearerToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function authenticateRequest(req) {
  const token = getBearerToken(req);
  const payload = verifyToken(token);
  if (!payload) return null;
  const account = getAccountById(payload.sub);
  if (!account || !account.active) return null;
  return account;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();

    const route = pathname.startsWith('/api/v1/screen-ops')
      ? pathname.slice('/api/v1/screen-ops'.length) || '/'
      : pathname;

    if (route === '/health' && method === 'GET') {
      const st = getAppState();
      return sendJson(res, 200, {
        ok: true,
        database: 'sqlite',
        dbFile: path.basename(DB_FILE),
        version: st.version,
        updatedAt: st.updatedAt,
      });
    }

    // Login
    if (route === '/auth/login' && method === 'POST') {
      const ip = getClientIp(req);
      const now = Date.now();
      const guard = failedLoginsByIp.get(ip) || { count: 0, lockedUntil: 0 };
      if (guard.lockedUntil > now) {
        const waitSec = Math.ceil((guard.lockedUntil - now) / 1000);
        return sendJson(res, 429, {
          ok: false,
          error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Vui lòng thử lại sau ${waitSec} giây.`,
        });
      }

      const body = await readBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return sendJson(res, 400, { ok: false, error: 'Vui lòng nhập đầy đủ mã nhân viên và mật khẩu.' });
      }

      const recordFail = () => {
        const nextCount = guard.count + 1;
        if (nextCount >= MAX_FAILED_LOGINS) {
          failedLoginsByIp.set(ip, { count: 0, lockedUntil: Date.now() + LOCKOUT_MS });
          return sendJson(res, 429, {
            ok: false,
            error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Tạm khóa đăng nhập trong ${LOCKOUT_MS / 1000} giây.`,
          });
        }
        failedLoginsByIp.set(ip, { count: nextCount, lockedUntil: 0 });
        return sendJson(res, 401, { ok: false, error: 'Mã nhân viên hoặc mật khẩu không đúng.' });
      };

      const account = getAccountByUsername(username);
      if (!account) return recordFail();
      if (!account.active) {
        return sendJson(res, 403, {
          ok: false,
          error: 'Tài khoản này đã bị Admin tạm khóa. Liên hệ quản trị hệ thống.',
        });
      }
      if (hashPassword(account.username, password) !== account.passwordHash) {
        return recordFail();
      }

      failedLoginsByIp.delete(ip);
      const loginTime = nowVnLabel();
      db.prepare('UPDATE user_accounts SET last_login_at = ? WHERE id = ?').run(loginTime, account.id);
      account.lastLoginAt = loginTime;

      const token = signToken(account);
      return sendJson(res, 200, {
        ok: true,
        token,
        user: sanitizeAccountForClient(account),
      });
    }

    // Current session
    if (route === '/auth/me' && method === 'GET') {
      const account = authenticateRequest(req);
      if (!account) return sendJson(res, 401, { ok: false, error: 'Phiên đăng nhập đã hết hạn.' });
      return sendJson(res, 200, { ok: true, user: sanitizeAccountForClient(account) });
    }

    // Change own password
    if (route === '/auth/password' && method === 'PATCH') {
      const account = authenticateRequest(req);
      if (!account) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const body = await readBody(req);
      const oldPassword = String(body.oldPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 4) {
        return sendJson(res, 400, { ok: false, error: 'Mật khẩu mới cần tối thiểu 4 ký tự.' });
      }
      if (hashPassword(account.username, oldPassword) !== account.passwordHash) {
        return sendJson(res, 400, { ok: false, error: 'Mật khẩu hiện tại không đúng.' });
      }
      db.prepare('UPDATE user_accounts SET password_hash = ? WHERE id = ?').run(
        hashPassword(account.username, newPassword),
        account.id
      );
      return sendJson(res, 200, { ok: true });
    }

    // Admin: list accounts
    if (route === '/accounts' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền xem danh sách tài khoản.' });
      }
      return sendJson(res, 200, {
        ok: true,
        accounts: getAllAccounts().map(sanitizeAccountForClient),
      });
    }

    // Admin: create account
    if (route === '/accounts' && method === 'POST') {
      const caller = authenticateRequest(req);
      if (!caller || caller.role !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Chỉ tài khoản Admin mới có quyền tạo tài khoản.' });
      }
      const body = await readBody(req);
      const rawCode = String(body.username || '').trim();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim();
      const department = String(body.department || '').trim();
      const role = String(body.role || 'SX_LEAD');

      if (!/^[A-Za-z0-9._-]{2,32}$/.test(rawCode)) {
        return sendJson(res, 400, { ok: false, error: 'Mã nhân viên gồm 2-32 ký tự chữ, số hoặc dấu . _ -' });
      }
      if (password.length < 4) {
        return sendJson(res, 400, { ok: false, error: 'Mật khẩu cần tối thiểu 4 ký tự.' });
      }
      if (!displayName) {
        return sendJson(res, 400, { ok: false, error: 'Vui lòng nhập chức danh / tên hiển thị.' });
      }
      if (getAccountByUsername(rawCode)) {
        return sendJson(res, 409, { ok: false, error: `Mã nhân viên "${rawCode}" đã tồn tại.` });
      }

      const id = `ACC-${Date.now().toString(36).toUpperCase()}`;
      db.prepare(`
        INSERT INTO user_accounts
        (id, username, password_hash, display_name, department, role, active, is_root_admin, custom_permissions_json, created_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, 0, NULL, ?, NULL)
      `).run(
        id,
        rawCode,
        hashPassword(rawCode, password),
        displayName,
        department,
        role,
        todayVnDate()
      );

      return sendJson(res, 201, {
        ok: true,
        accounts: getAllAccounts().map(sanitizeAccountForClient),
      });
    }

    // Admin: update / password / toggle / delete account
    const accMatch = route.match(/^\/accounts\/([^/]+)(\/password|\/toggle)?$/);
    if (accMatch) {
      const caller = authenticateRequest(req);
      if (!caller || caller.role !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền chỉnh sửa tài khoản.' });
      }
      const targetId = decodeURIComponent(accMatch[1]);
      const subAction = accMatch[2] || '';
      const target = getAccountById(targetId);
      if (!target) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy tài khoản.' });

      if (subAction === '/password' && method === 'PATCH') {
        const body = await readBody(req);
        const newPassword = String(body.newPassword || '');
        if (newPassword.length < 4) {
          return sendJson(res, 400, { ok: false, error: 'Mật khẩu mới cần tối thiểu 4 ký tự.' });
        }
        db.prepare('UPDATE user_accounts SET password_hash = ? WHERE id = ?').run(
          hashPassword(target.username, newPassword),
          target.id
        );
        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }

      if (subAction === '/toggle' && method === 'PATCH') {
        if (target.isRootAdmin) {
          return sendJson(res, 400, { ok: false, error: 'Không thể khóa tài khoản Admin gốc.' });
        }
        db.prepare('UPDATE user_accounts SET active = ? WHERE id = ?').run(target.active ? 0 : 1, target.id);
        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }

      if (!subAction && method === 'PATCH') {
        const body = await readBody(req);
        if (target.isRootAdmin && body.role && body.role !== 'ADMIN') {
          return sendJson(res, 400, { ok: false, error: 'Không thể hạ quyền tài khoản Admin gốc.' });
        }
        const nextDisplay = typeof body.displayName === 'string' && body.displayName.trim() ? body.displayName.trim() : target.displayName;
        const nextDept = typeof body.department === 'string' && body.department.trim() ? body.department.trim() : target.department;
        const nextRole = target.isRootAdmin ? 'ADMIN' : typeof body.role === 'string' ? body.role : target.role;
        const nextPermsJson =
          nextRole === 'ADMIN'
            ? null
            : 'customPermissions' in body
              ? body.customPermissions
                ? JSON.stringify(body.customPermissions)
                : null
              : target.customPermissions
                ? JSON.stringify(target.customPermissions)
                : null;

        db.prepare(`
          UPDATE user_accounts
          SET display_name = ?, department = ?, role = ?, custom_permissions_json = ?
          WHERE id = ?
        `).run(nextDisplay, nextDept, nextRole, nextPermsJson, target.id);

        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }

      if (!subAction && method === 'DELETE') {
        if (target.isRootAdmin) {
          return sendJson(res, 400, { ok: false, error: 'Không thể xóa tài khoản Admin gốc.' });
        }
        if (target.id === caller.id) {
          return sendJson(res, 400, { ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
        }
        db.prepare('DELETE FROM user_accounts WHERE id = ?').run(target.id);
        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }
    }

    // Operational state GET
    if (route === '/state' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const st = getAppState();
      return sendJson(res, 200, {
        ok: true,
        version: st.version,
        updatedAt: st.updatedAt,
        state: st.state,
      });
    }

    // Operational state PUT
    if (route === '/state' && method === 'PUT') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const body = await readBody(req);
      if (!body || typeof body.state !== 'object' || !body.state) {
        return sendJson(res, 400, { ok: false, error: 'Dữ liệu trạng thái không hợp lệ.' });
      }

      const prev = getAppState();
      const nextVersion = prev.version + 1;
      const nowIso = new Date().toISOString();
      const payloadJson = JSON.stringify(body.state);

      db.prepare(`
        UPDATE app_state
        SET version = ?, updated_at = ?, updated_by = ?, payload_json = ?
        WHERE key = 'main'
      `).run(nextVersion, nowIso, caller.username, payloadJson);

      // Automatic daily snapshot inside dedicated SQLite DB
      db.prepare(`
        INSERT OR REPLACE INTO state_backups (day_key, version, updated_at, payload_json)
        VALUES (?, ?, ?, ?)
      `).run(todayVnIso(), nextVersion, nowIso, payloadJson);

      return sendJson(res, 200, {
        ok: true,
        version: nextVersion,
        updatedAt: nowIso,
      });
    }

    return sendJson(res, 404, { ok: false, error: 'Không tìm thấy endpoint API.' });
  } catch (err) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt giới hạn 2 MB.' });
    }
    if (err?.message === 'INVALID_JSON') {
      return sendJson(res, 400, { ok: false, error: 'Nội dung JSON không hợp lệ.' });
    }
    console.error('[screen-ops-api]', err);
    return sendJson(res, 500, { ok: false, error: 'Lỗi xử lý trên máy chủ cơ sở dữ liệu.' });
  }
});

initDatabase()
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[inkava-screen-ops-api] Listening on :${PORT} | SQLite DB: ${DB_FILE}`);
    });
  })
  .catch((err) => {
    console.error('[inkava-screen-ops-api] Failed to start:', err);
    process.exit(1);
  });
