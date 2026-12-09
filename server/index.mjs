import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.PORT || 8000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './server-data');
const DB_FILE = path.join(DATA_DIR, 'khungbang.db');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB (supports full API sync payloads)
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

function getTableCounts() {
  const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c ?? 0;
  return {
    accounts: count('user_accounts'),
    demands: count('demands_records'),
    requests: count('prep_requests_records'),
    disposals: count('disposal_records'),
    auditLogs: count('audit_logs_records'),
    apiSyncs: count('api_sync_records'),
  };
}

/**
 * Mirrors all operational entities from state into normalized relational SQLite tables
 * inside a single ACID transaction so every API import and every user action is directly queryable in SQL.
 */
function syncRelationalTables(state, nowIso) {
  const demands = Array.isArray(state.demands) ? state.demands : [];
  const requests = Array.isArray(state.requests) ? state.requests : [];
  const disposals = Array.isArray(state.disposals) ? state.disposals : [];
  const auditLogs = Array.isArray(state.auditLogs) ? state.auditLogs : [];

  const upsertDemand = db.prepare(`
    INSERT OR REPLACE INTO demands_records
    (id, style_code, po_number, customer, artwork_code, artwork_version, machine, production_date, needed_date, order_type, order_cancelled, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertRequest = db.prepare(`
    INSERT OR REPLACE INTO prep_requests_records
    (id, demand_order_id, style_code, customer, machine, request_type, group_size, frames_count, needed_date, planned_date, planned_shift, urgent, status, completed_frames_count, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertDisposal = db.prepare(`
    INSERT OR REPLACE INTO disposal_records
    (id, style_code, customer, condition, status, requested_by, approved_by, executed_by, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertAudit = db.prepare(`
    INSERT OR IGNORE INTO audit_logs_records
    (id, timestamp, actor, role, action, entity, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('DELETE FROM demands_records');
  for (const d of demands) {
    if (!d?.id) continue;
    upsertDemand.run(
      String(d.id),
      String(d.styleCode || ''),
      String(d.poNumber || ''),
      String(d.customer || ''),
      String(d.artworkCode || ''),
      String(d.artworkVersion || ''),
      String(d.machine || ''),
      String(d.productionDate || ''),
      String(d.neededDate || ''),
      String(d.type || 'SAN_XUAT'),
      d.orderCancelled ? 1 : 0,
      JSON.stringify(d),
      nowIso
    );
  }

  db.exec('DELETE FROM prep_requests_records');
  for (const r of requests) {
    if (!r?.id) continue;
    upsertRequest.run(
      String(r.id),
      r.demandOrderId ? String(r.demandOrderId) : null,
      String(r.styleCode || ''),
      String(r.customer || ''),
      String(r.machine || ''),
      String(r.type || 'SAN_XUAT'),
      String(r.groupSize || ''),
      Number(r.framesCount || 0),
      String(r.neededDate || ''),
      r.plannedDate ? String(r.plannedDate) : null,
      r.plannedShift ? String(r.plannedShift) : null,
      r.urgent ? 1 : 0,
      String(r.status || 'CHO_XEP'),
      Array.isArray(r.completedFrameIndices) ? r.completedFrameIndices.length : 0,
      JSON.stringify(r),
      nowIso
    );
  }

  db.exec('DELETE FROM disposal_records');
  for (const disp of disposals) {
    if (!disp?.id) continue;
    upsertDisposal.run(
      String(disp.id),
      String(disp.styleCode || ''),
      String(disp.customer || ''),
      String(disp.condition || 'NG'),
      String(disp.status || 'CHO_DUYET_NG'),
      String(disp.requestedBy || ''),
      disp.approvedBy ? String(disp.approvedBy) : null,
      disp.executedBy ? String(disp.executedBy) : null,
      JSON.stringify(disp),
      nowIso
    );
  }

  // Audit logs are append-only in DB (never deleted, retained permanently)
  for (const log of auditLogs) {
    if (!log?.id) continue;
    upsertAudit.run(
      String(log.id),
      String(log.timestamp || nowVnLabel()),
      String(log.actor || ''),
      String(log.role || ''),
      String(log.action || ''),
      String(log.entity || ''),
      String(log.detail || '')
    );
  }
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

    CREATE TABLE IF NOT EXISTS demands_records (
      id TEXT PRIMARY KEY,
      style_code TEXT NOT NULL,
      po_number TEXT NOT NULL,
      customer TEXT NOT NULL,
      artwork_code TEXT NOT NULL,
      artwork_version TEXT NOT NULL,
      machine TEXT NOT NULL,
      production_date TEXT NOT NULL,
      needed_date TEXT NOT NULL,
      order_type TEXT NOT NULL,
      order_cancelled INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prep_requests_records (
      id TEXT PRIMARY KEY,
      demand_order_id TEXT,
      style_code TEXT NOT NULL,
      customer TEXT NOT NULL,
      machine TEXT NOT NULL,
      request_type TEXT NOT NULL,
      group_size TEXT NOT NULL,
      frames_count INTEGER NOT NULL DEFAULT 0,
      needed_date TEXT NOT NULL,
      planned_date TEXT,
      planned_shift TEXT,
      urgent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      completed_frames_count INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS disposal_records (
      id TEXT PRIMARY KEY,
      style_code TEXT NOT NULL,
      customer TEXT NOT NULL,
      condition TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      executed_by TEXT,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs_records (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor TEXT NOT NULL,
      role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      detail TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_sync_records (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      ref_code TEXT,
      season TEXT,
      sync_run INTEGER,
      item_count INTEGER NOT NULL DEFAULT 0,
      imported_by TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      raw_payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS state_backups (
      day_key TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_demands_style ON demands_records (style_code);
    CREATE INDEX IF NOT EXISTS idx_demands_dates ON demands_records (production_date, needed_date);
    CREATE INDEX IF NOT EXISTS idx_req_demand ON prep_requests_records (demand_order_id);
    CREATE INDEX IF NOT EXISTS idx_req_style ON prep_requests_records (style_code);
    CREATE INDEX IF NOT EXISTS idx_req_planned ON prep_requests_records (planned_date, planned_shift);
    CREATE INDEX IF NOT EXISTS idx_req_status ON prep_requests_records (status, urgent, needed_date);
    CREATE INDEX IF NOT EXISTS idx_disp_style ON disposal_records (style_code);
    CREATE INDEX IF NOT EXISTS idx_disp_status ON disposal_records (status, condition);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs_records (entity);
    CREATE INDEX IF NOT EXISTS idx_sync_ref ON api_sync_records (ref_code);
    CREATE INDEX IF NOT EXISTS idx_sync_time ON api_sync_records (synced_at);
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
        counts: getTableCounts(),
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

    // Append a new sample request row into SharePoint Excel (via Power Automate Webhook or Microsoft Graph API)
    if (route === '/sharepoint/append-sample-row' && method === 'POST') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const body = await readBody(req);
      const row = body?.row && typeof body.row === 'object' ? body.row : null;
      if (!row || !row.styleCode) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu dữ liệu dòng đề nghị mẫu.' });
      }

      const webhookUrl = String(body.webhookUrl || process.env.SHAREPOINT_SAMPLE_WEBHOOK_URL || '').trim();
      const apiKey = String(body.apiKey || process.env.SHAREPOINT_SAMPLE_API_KEY || '').trim();
      const graphTenant = String(process.env.MS_GRAPH_TENANT_ID || '').trim();
      const graphClientId = String(process.env.MS_GRAPH_CLIENT_ID || '').trim();
      const graphSecret = String(process.env.MS_GRAPH_CLIENT_SECRET || '').trim();
      const spDriveId = String(process.env.SHAREPOINT_DRIVE_ID || '').trim();
      const spItemId = String(process.env.SHAREPOINT_ITEM_ID || '').trim();
      const spTable = String(process.env.SHAREPOINT_TABLE_NAME || 'Table1').trim();

      const recordSync = (statusTag, detail) => {
        const id = `SP-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        db.prepare(`
          INSERT INTO api_sync_records
          (id, source, ref_code, season, sync_run, item_count, imported_by, synced_at, raw_payload_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          'sharepoint-sample-append',
          String(row.styleCode || ''),
          statusTag,
          null,
          Number(row.framesCount || 1),
          caller.username,
          nowVnLabel(),
          JSON.stringify({ row, detail })
        );
      };

      // Mode 1: Power Automate / SharePoint HTTP Webhook
      if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
        try {
          const headers = { 'Content-Type': 'application/json' };
          if (apiKey) headers['X-API-Key'] = apiKey;
          const resp = await fetch(webhookUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              maPhieu: row.requestId,
              maMau: row.styleCode,
              khachHang: row.customer,
              boMay: row.machine,
              soKhung: row.framesCount,
              ngayCan: row.neededDate,
              mucUuTien: row.urgent ? 'KHẨN' : 'BÌNH THƯỜNG',
              ghiChu: row.note || '',
              nguoiDeNghi: row.createdBy,
              thoiGianTao: row.createdAt,
            }),
          });
          if (!resp.ok) {
            const msg = `Webhook SharePoint trả về HTTP ${resp.status}.`;
            recordSync('ERROR', msg);
            return sendJson(res, 200, { ok: true, mode: 'ERROR', message: msg });
          }
          const msg = 'Đã tự động thêm dòng vào file Excel SharePoint (qua Webhook).';
          recordSync('WEBHOOK_OK', msg);
          return sendJson(res, 200, { ok: true, mode: 'WEBHOOK', message: msg });
        } catch (err) {
          const msg = `Lỗi gọi Webhook SharePoint: ${err instanceof Error ? err.message : 'network error'}`;
          recordSync('ERROR', msg);
          return sendJson(res, 200, { ok: true, mode: 'ERROR', message: msg });
        }
      }

      // Mode 2: Microsoft Graph API (direct Excel table row append)
      if (graphTenant && graphClientId && graphSecret && spDriveId && spItemId) {
        try {
          const tokenResp = await fetch(
            `https://login.microsoftonline.com/${encodeURIComponent(graphTenant)}/oauth2/v2.0/token`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                client_id: graphClientId,
                client_secret: graphSecret,
                scope: 'https://graph.microsoft.com/.default',
                grant_type: 'client_credentials',
              }),
            }
          );
          const tokenJson = await tokenResp.json();
          if (!tokenResp.ok || !tokenJson?.access_token) {
            const msg = 'Không lấy được token Microsoft Graph API.';
            recordSync('ERROR', msg);
            return sendJson(res, 200, { ok: true, mode: 'ERROR', message: msg });
          }

          const graphResp = await fetch(
            `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(spDriveId)}/items/${encodeURIComponent(spItemId)}/workbook/tables/${encodeURIComponent(spTable)}/rows/add`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${tokenJson.access_token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                values: [[
                  row.createdAt || nowVnLabel(),
                  row.styleCode,
                  row.customer || '',
                  row.machine || '',
                  Number(row.framesCount || 1),
                  row.neededDate || '',
                  row.urgent ? 'KHẨN' : 'BÌNH THƯỜNG',
                  row.note || '',
                  row.createdBy || '',
                ]],
              }),
            }
          );
          if (!graphResp.ok) {
            const msg = `Microsoft Graph API trả về HTTP ${graphResp.status}.`;
            recordSync('ERROR', msg);
            return sendJson(res, 200, { ok: true, mode: 'ERROR', message: msg });
          }
          const msg = 'Đã tự động thêm dòng vào file Excel SharePoint (Microsoft Graph).';
          recordSync('GRAPH_OK', msg);
          return sendJson(res, 200, { ok: true, mode: 'GRAPH', message: msg });
        } catch (err) {
          const msg = `Lỗi gọi Microsoft Graph API: ${err instanceof Error ? err.message : 'network error'}`;
          recordSync('ERROR', msg);
          return sendJson(res, 200, { ok: true, mode: 'ERROR', message: msg });
        }
      }

      const msg = 'Đã lưu đề nghị mẫu vào hệ thống. Cần Admin gắn link Webhook SharePoint (Power Automate) hoặc Graph API để tự ghi dòng vào file Excel SharePoint.';
      recordSync('QUEUED_NO_WEBHOOK', msg);
      return sendJson(res, 200, { ok: true, mode: 'QUEUED_NO_WEBHOOK', message: msg });
    }

    // Store raw external API sync snapshots (Kế Hoạch / Phòng Bảng / Phát Triển Mẫu)
    if (route === '/api-sync-log' && method === 'POST') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const body = await readBody(req);
      const id = `SYNC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      db.prepare(`
        INSERT INTO api_sync_records
        (id, source, ref_code, season, sync_run, item_count, imported_by, synced_at, raw_payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        String(body.source || 'ke-hoach'),
        body.refCode ? String(body.refCode) : null,
        body.season ? String(body.season) : null,
        typeof body.syncRun === 'number' ? body.syncRun : null,
        Number(body.itemCount || 0),
        caller.username,
        nowVnLabel(),
        JSON.stringify(body.rawPayload ?? {})
      );
      return sendJson(res, 201, { ok: true, id });
    }

    if (route === '/api-sync-log' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const rows = db
        .prepare('SELECT id, source, ref_code, season, sync_run, item_count, imported_by, synced_at FROM api_sync_records ORDER BY synced_at DESC LIMIT 100')
        .all();
      return sendJson(res, 200, { ok: true, records: rows });
    }

    // Export database records by date range (?from=YYYY-MM-DD&to=YYYY-MM-DD)
    if (route === '/export' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });

      const fromIso = (url.searchParams.get('from') || '').trim();
      const toIso = (url.searchParams.get('to') || '').trim();
      const isoRe = /^\d{4}-\d{2}-\d{2}$/;
      if (!isoRe.test(fromIso) || !isoRe.test(toIso) || fromIso > toIso) {
        return sendJson(res, 400, { ok: false, error: 'Khoảng ngày xuất báo cáo không hợp lệ (YYYY-MM-DD).' });
      }

      const toIsoDateFromVn = (val) => {
        if (!val) return '';
        const str = String(val).trim();
        if (isoRe.test(str.slice(0, 10))) return str.slice(0, 10);
        const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
        return '';
      };

      const inRange = (...candidates) => {
        const valid = candidates.map(toIsoDateFromVn).filter(Boolean);
        if (valid.length === 0) return false;
        return valid.some((d) => d >= fromIso && d <= toIso);
      };

      const demands = db
        .prepare('SELECT payload_json, production_date, needed_date, updated_at FROM demands_records')
        .all()
        .filter((row) => inRange(row.production_date, row.needed_date, row.updated_at))
        .map((row) => JSON.parse(row.payload_json));

      const requests = db
        .prepare('SELECT payload_json, planned_date, needed_date, updated_at FROM prep_requests_records')
        .all()
        .filter((row) => inRange(row.planned_date, row.needed_date, row.updated_at))
        .map((row) => JSON.parse(row.payload_json));

      const disposals = db
        .prepare('SELECT payload_json, updated_at FROM disposal_records')
        .all()
        .filter((row) => {
          const obj = JSON.parse(row.payload_json);
          return inRange(obj.requestedAt, obj.approvedAt, obj.executedAt, row.updated_at);
        })
        .map((row) => JSON.parse(row.payload_json));

      const auditLogs = db
        .prepare('SELECT id, timestamp, actor, role, action, entity, detail FROM audit_logs_records ORDER BY rowid DESC')
        .all()
        .filter((row) => inRange(row.timestamp));

      const apiSyncs = db
        .prepare('SELECT id, source, ref_code, season, sync_run, item_count, imported_by, synced_at FROM api_sync_records ORDER BY rowid DESC')
        .all()
        .filter((row) => inRange(row.synced_at));

      return sendJson(res, 200, {
        ok: true,
        range: { from: fromIso, to: toIso },
        demands,
        requests,
        disposals,
        auditLogs,
        apiSyncs,
      });
    }

    // Cross-table lookup by styleCode / REF (?ref=357339)
    if (route === '/lookup' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const ref = (url.searchParams.get('ref') || '').trim();
      if (!ref) {
        return sendJson(res, 400, { ok: false, error: 'Vui lòng cung cấp tham số ref.' });
      }
      const likePattern = `%${ref}%`;

      const demands = db
        .prepare('SELECT payload_json FROM demands_records WHERE lower(style_code) = lower(?)')
        .all(ref)
        .map((r) => JSON.parse(r.payload_json));

      const requests = db
        .prepare('SELECT payload_json FROM prep_requests_records WHERE lower(style_code) = lower(?) ORDER BY needed_date ASC')
        .all(ref)
        .map((r) => JSON.parse(r.payload_json));

      const disposals = db
        .prepare('SELECT payload_json FROM disposal_records WHERE lower(style_code) = lower(?)')
        .all(ref)
        .map((r) => JSON.parse(r.payload_json));

      const apiSyncs = db
        .prepare('SELECT id, source, ref_code, season, sync_run, item_count, imported_by, synced_at FROM api_sync_records WHERE lower(ref_code) LIKE lower(?) ORDER BY rowid DESC LIMIT 20')
        .all(likePattern);

      const auditLogs = db
        .prepare('SELECT id, timestamp, actor, role, action, entity, detail FROM audit_logs_records WHERE lower(entity) LIKE lower(?) OR lower(detail) LIKE lower(?) ORDER BY rowid DESC LIMIT 50')
        .all(likePattern, likePattern);

      return sendJson(res, 200, {
        ok: true,
        ref,
        summary: {
          demands: demands.length,
          requests: requests.length,
          requestsDone: requests.filter((r) => r.status === 'DA_XONG').length,
          disposals: disposals.length,
          apiSyncs: apiSyncs.length,
          auditLogs: auditLogs.length,
        },
        demands,
        requests,
        disposals,
        apiSyncs,
        auditLogs,
      });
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

    // Operational state PUT (saves full snapshot + updates all relational tables atomically)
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

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          UPDATE app_state
          SET version = ?, updated_at = ?, updated_by = ?, payload_json = ?
          WHERE key = 'main'
        `).run(nextVersion, nowIso, caller.username, payloadJson);

        syncRelationalTables(body.state, nowIso);

        db.prepare(`
          INSERT OR REPLACE INTO state_backups (day_key, version, updated_at, payload_json)
          VALUES (?, ?, ?, ?)
        `).run(todayVnIso(), nextVersion, nowIso, payloadJson);

        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      return sendJson(res, 200, {
        ok: true,
        version: nextVersion,
        updatedAt: nowIso,
        counts: getTableCounts(),
      });
    }

    return sendJson(res, 404, { ok: false, error: 'Không tìm thấy endpoint API.' });
  } catch (err) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt giới hạn 5 MB.' });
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
