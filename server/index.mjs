import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { assertSharePointUrl, getSharePointSourceFile, handleSharePointFile } from './sharepoint.mjs';
import { parseScreenRoomWorkbookData } from './screenRoomWorkbook.mjs';

const PORT = Number(process.env.PORT || 8000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './server-data');
const DB_FILE = path.join(DATA_DIR, 'khungbang.db');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB (supports full API sync payloads)
const HASH_SALT = 'inkava-screenops-v1::';
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_STEPS_MS = [30_000, 120_000, 600_000, 1_800_000];
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function recordAuthFailure(store, key) {
  const prev = store.get(key) || { count: 0, strikes: 0, lockedUntil: 0 };
  const nextCount = prev.count + 1;
  if (nextCount >= MAX_FAILED_LOGINS) {
    const strikes = Math.min(prev.strikes + 1, LOCKOUT_STEPS_MS.length);
    const lockMs = LOCKOUT_STEPS_MS[strikes - 1];
    store.set(key, { count: 0, strikes, lockedUntil: Date.now() + lockMs });
    return { locked: true, waitSec: Math.ceil(lockMs / 1000) };
  }
  store.set(key, { count: nextCount, strikes: prev.strikes, lockedUntil: 0 });
  return { locked: false, waitSec: 0 };
}

// Khóa theo tài khoản, không theo IP: IP lấy từ header X-Forwarded-For do người gửi tự đặt được.
const failedLoginsByUser = new Map();
// Mọi máy gọi cùng một URL trong 30 giây thì dùng chung một lần gọi API Kế hoạch (giới hạn 30 lần/phút cho cả khóa).
const KEHOACH_CACHE_MS = 30_000;
const kehoachCache = new Map();
let sessionSecret = process.env.SESSION_SECRET || '';
let db;

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function legacyPasswordHash(username, rawPassword) {
  return sha256Hex(`${HASH_SALT}${String(username).trim().toLowerCase()}::${rawPassword}`);
}

// scrypt với muối riêng từng tài khoản; hash SHA-256 cũ vẫn đăng nhập được và được băm lại khi đăng nhập đúng.
function hashPassword(_username, rawPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(String(rawPassword), salt, 32).toString('hex')}`;
}

function verifyPassword(account, rawPassword) {
  const stored = String(account.passwordHash || '');
  if (!stored.startsWith('scrypt$')) return legacyPasswordHash(account.username, rawPassword) === stored;
  const [, salt, hex] = stored.split('$');
  const expected = Buffer.from(hex || '', 'hex');
  const actual = crypto.scryptSync(String(rawPassword), salt || '', 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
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
    tokenVersion: Number(row.token_version || 1),
    ...(customPermissions ? { customPermissions } : {}),
    createdAt: row.created_at,
    ...(row.last_login_at ? { lastLoginAt: row.last_login_at } : {}),
  };
}

function sanitizeAccountForClient(acc) {
  const { passwordHash: _omit, tokenVersion: _tv, ...safe } = acc;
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

function getAppStateVersion() {
  const row = db.prepare("SELECT version, updated_at FROM app_state WHERE key = 'main'").get();
  return { version: row?.version || 0, updatedAt: row?.updated_at || null };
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
// shortcut: server chỉ kiểm 3 việc duyệt (hủy NG, hủy OK, tăng ca); các sửa khác vẫn tin trình duyệt. Muốn chặn hết thì phải tách API theo thao tác.
// Vai trò mặc định chép từ ROLE_PERMISSIONS (src/auth/permissions.ts): đổi ở đó thì đổi ở đây.
const APPROVER_ROLES = {
  canApproveNgDisposal: ['ADMIN'],
  canApproveOkDisposal: ['ADMIN', 'PLANNER'],
  canApproveOvertime: ['ADMIN', 'MANAGER'],
};

function accountCan(account, flag) {
  if (account.role === 'ADMIN') return true;
  const override = account.customPermissions?.[flag];
  return typeof override === 'boolean' ? override : APPROVER_ROLES[flag].includes(account.role);
}

/** Trả bản ghi về như cũ nếu người lưu đổi trạng thái duyệt mà không có quyền. Sửa thẳng next; trả về số chỗ đã trả lại. */
function revertUnauthorizedApprovals(prevState, next, account) {
  let reverted = 0;
  const prevDisposals = new Map((prevState?.disposals ?? []).map((d) => [d?.id, d]));
  if (Array.isArray(next.disposals)) {
    next.disposals = next.disposals.map((d) => {
      const old = prevDisposals.get(d?.id);
      if (!old) {
        const pendingStatus = d?.condition === 'NG' ? 'CHO_DUYET_NG' : 'CHO_DUYET_OK';
        if (d?.status === 'CHO_DUYET_NG' || d?.status === 'CHO_DUYET_OK') return d;
        const flag = d?.condition === 'NG' ? 'canApproveNgDisposal' : 'canApproveOkDisposal';
        if (accountCan(account, flag)) return d;
        reverted += 1;
        const { approvedBy: _a, approvedAt: _b, executedBy: _c, executedAt: _d, ...rest } = d;
        return { ...rest, status: pendingStatus };
      }
      const flag = old.status === 'CHO_DUYET_NG' ? 'canApproveNgDisposal' : old.status === 'CHO_DUYET_OK' ? 'canApproveOkDisposal' : null;
      if (!flag || d.status === old.status || accountCan(account, flag)) return d;
      reverted += 1;
      return old;
    });
  }
  const prevDays = new Map((prevState?.days ?? []).map((d) => [d?.date, d]));
  if (Array.isArray(next.days) && !accountCan(account, 'canApproveOvertime')) {
    next.days = next.days.map((d) => {
      const old = prevDays.get(d?.date);
      if (!old) {
        if (!d?.overtimeApproved) return d;
        reverted += 1;
        return { ...d, overtimeApproved: false };
      }
      if (Boolean(old.overtimeApproved) === Boolean(d?.overtimeApproved)) return d;
      reverted += 1;
      return { ...d, overtimeApproved: old.overtimeApproved };
    });
  }
  return reverted;
}

// Link SharePoint cố định: lấy link đã đổi bằng mã PIN (lưu trên server) nếu có, không thì theo biến môi trường.
const SHAREPOINT_LINK_ENV = { 'phong-bang': 'SHAREPOINT_PHONG_BANG_URL', 'phat-trien-mau': 'SHAREPOINT_MAU_URL' };
const failedPinByUser = new Map();

function getSharePointUrl(source) {
  if (!SHAREPOINT_LINK_ENV[source]) return '';
  const row = db.prepare('SELECT secret_value FROM server_secrets WHERE key_name = ?').get(`sharepoint-link:${source}`);
  return row?.secret_value || process.env[SHAREPOINT_LINK_ENV[source]] || '';
}

function syncRelationalTables(state, nowIso, caller) {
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

  // Audit logs are append-only in DB; new rows always record the authenticated caller to prevent actor spoofing
  for (const log of auditLogs) {
    if (!log?.id) continue;
    upsertAudit.run(
      String(log.id),
      String(log.timestamp || nowVnLabel()),
      String(caller?.username || log.actor || ''),
      String(caller?.role || log.role || ''),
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
      token_version INTEGER NOT NULL DEFAULT 1,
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

    CREATE TABLE IF NOT EXISTS server_secrets (
      key_name TEXT PRIMARY KEY,
      secret_value TEXT NOT NULL,
      header_mode TEXT NOT NULL DEFAULT 'X-API-Key',
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screen_room_plan (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      file_name TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      rows_by_ref_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sample_file (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      file_name TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      data BLOB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screen_room_sync (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      attempted_at TEXT NOT NULL,
      error TEXT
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

  try {
    db.exec('ALTER TABLE user_accounts ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  } catch {
    // Column already exists on upgraded databases
  }

  const hasRoot = db.prepare('SELECT id FROM user_accounts WHERE is_root_admin = 1 LIMIT 1').get();
  if (!hasRoot) {
    const adminUser = (process.env.INITIAL_ADMIN_USER || 'inkava').trim();
    let adminPass = process.env.INITIAL_ADMIN_PASS || '';
    if (!adminPass) {
      adminPass = crypto.randomBytes(9).toString('base64url');
      console.log(`[inkava-screen-ops-api] Chưa đặt INITIAL_ADMIN_PASS: mật khẩu admin "${adminUser}" lần đầu là ${adminPass} (đổi ngay sau khi đăng nhập).`);
    }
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
    tv: Number(account.tokenVersion || 1),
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
  if (payload.tv !== account.tokenVersion) return null;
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
      const caller = authenticateRequest(req);
      if (caller?.role !== 'ADMIN') {
        return sendJson(res, 200, { ok: true });
      }
      const st = getAppStateVersion();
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
      const body = await readBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return sendJson(res, 400, { ok: false, error: 'Vui lòng nhập đầy đủ mã nhân viên và mật khẩu.' });
      }

      const lockKey = username.toLowerCase();
      const now = Date.now();
      const guard = failedLoginsByUser.get(lockKey) || { count: 0, lockedUntil: 0 };
      if (guard.lockedUntil > now) {
        const waitSec = Math.ceil((guard.lockedUntil - now) / 1000);
        return sendJson(res, 429, {
          ok: false,
          error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Vui lòng thử lại sau ${waitSec} giây.`,
        });
      }

      const account = getAccountByUsername(username);
      const recordFail = () => {
        // Chỉ đếm tài khoản có thật, để tên bịa không làm bảng đếm phình ra.
        if (!account) return sendJson(res, 401, { ok: false, error: 'Mã nhân viên hoặc mật khẩu không đúng.' });
        const { locked, waitSec } = recordAuthFailure(failedLoginsByUser, lockKey);
        if (locked) {
          return sendJson(res, 429, {
            ok: false,
            error: `Nhập sai quá ${MAX_FAILED_LOGINS} lần. Tạm khóa đăng nhập trong ${waitSec} giây.`,
          });
        }
        return sendJson(res, 401, { ok: false, error: 'Mã nhân viên hoặc mật khẩu không đúng.' });
      };

      if (!account) return recordFail();
      if (!account.active) {
        return sendJson(res, 403, {
          ok: false,
          error: 'Tài khoản này đã bị Admin tạm khóa. Liên hệ quản trị hệ thống.',
        });
      }
      if (!verifyPassword(account, password)) {
        return recordFail();
      }

      failedLoginsByUser.delete(lockKey);
      if (!account.passwordHash.startsWith('scrypt$')) {
        db.prepare('UPDATE user_accounts SET password_hash = ? WHERE id = ?').run(hashPassword(account.username, password), account.id);
      }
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

    // Logout (revokes current and other tokens for this account)
    if (route === '/auth/logout' && method === 'POST') {
      const account = authenticateRequest(req);
      if (!account) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      db.prepare('UPDATE user_accounts SET token_version = token_version + 1 WHERE id = ?').run(account.id);
      return sendJson(res, 200, { ok: true });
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
      if (!verifyPassword(account, oldPassword)) {
        return sendJson(res, 400, { ok: false, error: 'Mật khẩu hiện tại không đúng.' });
      }
      db.prepare('UPDATE user_accounts SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(
        hashPassword(account.username, newPassword),
        account.id
      );
      const refreshed = getAccountById(account.id);
      return sendJson(res, 200, { ok: true, token: signToken(refreshed) });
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
        db.prepare('UPDATE user_accounts SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(
          hashPassword(target.username, newPassword),
          target.id
        );
        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }

      if (subAction === '/toggle' && method === 'PATCH') {
        if (target.isRootAdmin) {
          return sendJson(res, 400, { ok: false, error: 'Không thể khóa tài khoản Admin gốc.' });
        }
        db.prepare('UPDATE user_accounts SET active = ?, token_version = token_version + 1 WHERE id = ?').run(target.active ? 0 : 1, target.id);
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
        .prepare('SELECT id, source, ref_code, season, sync_run, item_count, imported_by, synced_at FROM api_sync_records ORDER BY rowid DESC LIMIT 100')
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

      // Ngày dạng ISO, dd/mm/yyyy, hoặc dd/mm hh:mm (app ghi giờ không kèm năm). Dạng thiếu năm thử cả năm của đầu và cuối khoảng.
      const rangeYears = Array.from(new Set([fromIso.slice(0, 4), toIso.slice(0, 4)]));
      const toIsoDatesFromVn = (val, refIso) => {
        if (!val) return [];
        const str = String(val).trim();
        if (isoRe.test(str.slice(0, 10))) return [str.slice(0, 10)];
        const full = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (full) return [`${full[3]}-${full[2].padStart(2, '0')}-${full[1].padStart(2, '0')}`];
        const short = str.match(/^(\d{1,2})\/(\d{1,2})(?!\d|\/)/);
        if (short) {
          const md = `${short[2].padStart(2, '0')}-${short[1].padStart(2, '0')}`;
          // Ngày không ghi năm do app ghi lúc cập nhật bản ghi: lấy năm của ngày cập nhật (lùi một năm nếu ngày ghi rơi sau ngày cập nhật).
          const ref = typeof refIso === 'string' && isoRe.test(refIso.slice(0, 10)) ? refIso.slice(0, 10) : null;
          if (ref) {
            const y = Number(ref.slice(0, 4));
            return [`${md > ref.slice(5) ? y - 1 : y}-${md}`];
          }
          return rangeYears.map((y) => `${y}-${md}`);
        }
        return [];
      };

      const inRange = (refIso, ...candidates) => {
        const valid = candidates.flatMap((c) => toIsoDatesFromVn(c, refIso));
        if (valid.length === 0) return false;
        return valid.some((d) => d >= fromIso && d <= toIso);
      };
      // Bản ghi không có ngày nghiệp vụ nào (vd. lệnh nạp từ API) thì dùng ngày cập nhật gần nhất để không bị loại hết.
      const inRangeOrUpdated = (row, ...candidates) =>
        candidates.some((c) => toIsoDatesFromVn(c, row.updated_at).length > 0)
          ? inRange(row.updated_at, ...candidates)
          : inRange(null, row.updated_at);

      const demands = db
        .prepare('SELECT payload_json, production_date, needed_date, updated_at FROM demands_records')
        .all()
        .filter((row) => inRangeOrUpdated(row, row.production_date, row.needed_date))
        .map((row) => JSON.parse(row.payload_json));

      const requests = db
        .prepare('SELECT payload_json, planned_date, needed_date, updated_at FROM prep_requests_records')
        .all()
        .filter((row) => inRangeOrUpdated(row, row.planned_date, row.needed_date))
        .map((row) => JSON.parse(row.payload_json));

      const disposals = db
        .prepare('SELECT payload_json, updated_at FROM disposal_records')
        .all()
        .filter((row) => {
          const obj = JSON.parse(row.payload_json);
          return inRangeOrUpdated(row, obj.requestedAt, obj.approvedAt, obj.executedAt);
        })
        .map((row) => JSON.parse(row.payload_json));

      const auditLogs = db
        .prepare('SELECT id, timestamp, actor, role, action, entity, detail FROM audit_logs_records ORDER BY rowid DESC')
        .all()
        .filter((row) => inRange(row.timestamp, row.timestamp));

      const apiSyncs = db
        .prepare('SELECT id, source, ref_code, season, sync_run, item_count, imported_by, synced_at FROM api_sync_records ORDER BY rowid DESC')
        .all()
        .filter((row) => inRange(row.synced_at, row.synced_at));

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

    // Đổi link SharePoint cố định bằng mã PIN (SHAREPOINT_LINK_PIN). Link trống = dùng lại link mặc định của server.
    if (route === '/sharepoint/source-link' && method === 'PUT') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền đổi link SharePoint.' });
      }
      const body = await readBody(req);
      const source = String(body?.source || '');
      if (!SHAREPOINT_LINK_ENV[source]) return sendJson(res, 400, { ok: false, error: 'Nguồn không hợp lệ.' });
      const pin = String(process.env.SHAREPOINT_LINK_PIN || '');
      if (!pin) return sendJson(res, 403, { ok: false, error: 'Server chưa đặt mã PIN đổi link (SHAREPOINT_LINK_PIN).' });
      const guard = failedPinByUser.get(caller.id) || { count: 0, strikes: 0, lockedUntil: 0 };
      if (guard.lockedUntil > Date.now()) {
        return sendJson(res, 429, { ok: false, error: `Nhập sai mã PIN quá ${MAX_FAILED_LOGINS} lần. Thử lại sau ${Math.ceil((guard.lockedUntil - Date.now()) / 1000)} giây.` });
      }
      const given = crypto.createHash('sha256').update(String(body?.pin ?? '')).digest();
      const expected = crypto.createHash('sha256').update(pin).digest();
      if (!crypto.timingSafeEqual(given, expected)) {
        const { locked, waitSec } = recordAuthFailure(failedPinByUser, caller.id);
        if (locked) {
          return sendJson(res, 429, { ok: false, error: `Nhập sai mã PIN quá ${MAX_FAILED_LOGINS} lần. Tạm khóa trong ${waitSec} giây.` });
        }
        return sendJson(res, 403, { ok: false, error: 'Mã PIN không đúng.' });
      }
      failedPinByUser.delete(caller.id);
      const url = String(body?.url || '').trim();
      const keyName = `sharepoint-link:${source}`;
      if (url) {
        try {
          assertSharePointUrl(url);
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: err.message });
        }
        db.prepare(`
          INSERT OR REPLACE INTO server_secrets (key_name, secret_value, header_mode, updated_at, updated_by)
          VALUES (?, ?, 'link', ?, ?)
        `).run(keyName, url, nowVnLabel(), caller.username);
      } else {
        db.prepare('DELETE FROM server_secrets WHERE key_name = ?').run(keyName);
      }
      return sendJson(res, 200, { ok: true, configured: Boolean(getSharePointUrl(source)), custom: Boolean(url) });
    }

    if (route === '/sharepoint/source-file' && method === 'POST') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền đồng bộ file SharePoint.' });
      return await handleSharePointFile(req, res, getSharePointUrl);
    }

    // Ép server đọc lại file Phòng Bảng ngay (nút "Đồng bộ ngay"); giãn tối thiểu 60 giây để tránh bị SharePoint chặn.
    if (route === '/sharepoint/screen-room-sync' && method === 'POST') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (!['ADMIN', 'CANH_KHUNG_LEAD'].includes(caller.role)) {
        return sendJson(res, 403, { ok: false, error: 'Chỉ Admin hoặc Phòng Bảng mới được đồng bộ ngay.' });
      }
      const last = db.prepare('SELECT attempted_at FROM screen_room_sync WHERE id = 1').get();
      const waitMs = last ? 60_000 - (Date.now() - Date.parse(last.attempted_at)) : 0;
      if (waitMs > 0) return sendJson(res, 429, { ok: false, error: `Vừa đồng bộ xong, thử lại sau ${Math.ceil(waitMs / 1000)} giây.` });
      await syncSampleFileFromSharePoint();
      const error = await syncScreenRoomPlanFromSharePoint();
      return error ? sendJson(res, 502, { ok: false, error }) : sendJson(res, 200, { ok: true });
    }

    // File Phòng Mẫu đã tải về server: ?meta=1 chỉ trả tên và giờ cập nhật; không có meta thì trả file.
    if (route === '/sharepoint/sample-file' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      const meta = url.searchParams.get('meta') === '1';
      const row = meta
        ? db.prepare('SELECT file_name, synced_at FROM sample_file WHERE id = 1').get()
        : db.prepare('SELECT file_name, synced_at, data FROM sample_file WHERE id = 1').get();
      if (!row) return sendJson(res, 404, { ok: false, error: 'Server chưa có file Phòng Mẫu.' });
      if (meta) return sendJson(res, 200, { name: row.file_name, syncedAt: row.synced_at });
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': row.data.length,
        'Cache-Control': 'no-store',
        'X-Sp-File-Name': encodeURIComponent(row.file_name),
        'Access-Control-Expose-Headers': 'X-Sp-File-Name',
      });
      return res.end(row.data);
    }

    if (route === '/sharepoint/screen-room-plan' && (method === 'GET' || method === 'PUT')) {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (method === 'GET') {
        const refs = url.searchParams.getAll('ref').map(screenRoomRefKey).filter(Boolean).slice(0, 500);
        if (!refs.length) return sendJson(res, 400, { ok: false, error: 'Vui lòng cung cấp mã hàng.' });
        const plan = db.prepare('SELECT file_name, synced_at, rows_by_ref_json FROM screen_room_plan WHERE id = 1').get();
        const sync = db.prepare('SELECT attempted_at, error FROM screen_room_sync WHERE id = 1').get();
        const rowsByRef = plan ? JSON.parse(plan.rows_by_ref_json) : {};
        const rows = refs.flatMap((ref) => (Object.hasOwn(rowsByRef, ref) ? rowsByRef[ref] : []));
        return sendJson(res, 200, {
          sourceName: plan?.file_name ?? null,
          syncedAt: plan?.synced_at ?? null,
          attemptedAt: sync?.attempted_at ?? null,
          syncError: sync?.error ?? null,
          rows,
        });
      }

      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền đồng bộ kế hoạch Phòng Bảng.' });
      const { sourceName, rows } = (await readBody(req)) ?? {};
      if (typeof sourceName !== 'string' || !sourceName.trim() || !Array.isArray(rows) || !rows.length || rows.length > 30_000) {
        return sendJson(res, 400, { ok: false, error: 'Dữ liệu kế hoạch Phòng Bảng không hợp lệ.' });
      }
      try {
        return sendJson(res, 200, storeScreenRoomPlan(sourceName, rows));
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    // Admin-only API Key management (stored exclusively in SQLite server_secrets; raw key is NEVER sent back to browser)
    const maskSecret = (val) => {
      const k = String(val || '').trim();
      if (!k) return null;
      if (k.length <= 8) return '••••••••';
      return `${k.slice(0, 4)}••••${k.slice(-4)}`;
    };

    const getStoredKehoachSecret = () => {
      const row = db
        .prepare('SELECT secret_value, header_mode, updated_at, updated_by FROM server_secrets WHERE key_name = ?')
        .get('ke-hoach');
      if (row && row.secret_value) {
        return {
          key: String(row.secret_value).trim(),
          headerMode: String(row.header_mode || 'X-API-Key'),
          updatedAt: String(row.updated_at || ''),
          source: 'db',
        };
      }
      const envKey = String(process.env.KEHOACH_API_KEY || '').trim();
      if (envKey) {
        return {
          key: envKey,
          headerMode: 'X-API-Key',
          updatedAt: 'Biến môi trường server (KEHOACH_API_KEY)',
          source: 'env',
        };
      }
      return null;
    };

    if (route === '/admin/api-key' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền quản lý khóa API.' });
      const secret = getStoredKehoachSecret();
      return sendJson(res, 200, {
        ok: true,
        configured: Boolean(secret?.key),
        maskedKey: secret ? maskSecret(secret.key) : null,
        headerMode: secret?.headerMode ?? 'X-API-Key',
        updatedAt: secret?.updatedAt ?? null,
        source: secret?.source ?? null,
      });
    }

    if (route === '/admin/api-key' && method === 'PUT') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền cập nhật khóa API.' });
      const body = await readBody(req);
      const key = String(body?.key || '').trim();
      const headerMode = ['X-API-Key', 'Authorization-Bearer', 'Query-api_key'].includes(body?.headerMode)
        ? body.headerMode
        : 'X-API-Key';
      if (!key) return sendJson(res, 400, { ok: false, error: 'Vui lòng nhập khóa API hợp lệ.' });
      const updatedAt = nowVnLabel();
      db.prepare(`
        INSERT OR REPLACE INTO server_secrets (key_name, secret_value, header_mode, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?)
      `).run('ke-hoach', key, headerMode, updatedAt, caller.username);
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        maskedKey: maskSecret(key),
        headerMode,
        updatedAt,
        source: 'db',
      });
    }

    if (route === '/admin/api-key' && method === 'DELETE') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền xóa khóa API.' });
      db.prepare('DELETE FROM server_secrets WHERE key_name = ?').run('ke-hoach');
      const fallback = getStoredKehoachSecret();
      return sendJson(res, 200, {
        ok: true,
        configured: Boolean(fallback?.key),
        maskedKey: fallback ? maskSecret(fallback.key) : null,
        headerMode: fallback?.headerMode ?? 'X-API-Key',
        updatedAt: fallback?.updatedAt ?? null,
        source: fallback?.source ?? null,
      });
    }

    // Authenticated server-to-server proxy for kehoach.inkava.com.vn (API key NEVER leaves the server)
    if (
      (route === '/kehoach/public/khung-can-chup' || route === '/kehoach/public/khung') &&
      method === 'GET'
    ) {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });

      const upstreamPath = route.replace(/^\/kehoach/, '/api');
      const upstreamUrl = new URL(`https://kehoach.inkava.com.vn${upstreamPath}`);
      for (const [k, v] of url.searchParams.entries()) {
        if (k.toLowerCase() !== 'api_key') upstreamUrl.searchParams.set(k, v);
      }

      const headers = { Accept: 'application/json' };
      const secret = getStoredKehoachSecret();
      if (secret?.key) {
        if (secret.headerMode === 'Authorization-Bearer') {
          headers['Authorization'] = `Bearer ${secret.key}`;
        } else if (secret.headerMode === 'Query-api_key') {
          upstreamUrl.searchParams.set('api_key', secret.key);
        } else {
          headers['X-Api-Key'] = secret.key;
        }
      }

      const cacheKey = upstreamUrl.toString();
      const cached = kehoachCache.get(cacheKey);
      if (cached && Date.now() - cached.at < KEHOACH_CACHE_MS) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.end(cached.text);
      }
      try {
        const upstreamResp = await fetch(upstreamUrl.toString(), {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        const text = await upstreamResp.text();
        if (upstreamResp.ok) {
          if (kehoachCache.size >= 300) kehoachCache.clear();
          kehoachCache.set(cacheKey, { at: Date.now(), text });
        }
        res.writeHead(upstreamResp.status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(text);
        return;
      } catch (err) {
        return sendJson(res, 502, {
          ok: false,
          error: `Không kết nối được server Kế Hoạch: ${err instanceof Error ? err.message : 'timeout'}`,
        });
      }
    }

    // Operational state GET
    if (route === '/state' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      // Máy đã có đúng phiên bản này thì không gửi lại cả khối dữ liệu (khoảng 1,4 MB).
      const known = url.searchParams.get('v');
      const current = getAppStateVersion();
      if (known !== null && Number(known) === current.version) {
        return sendJson(res, 200, { ok: true, version: current.version, updatedAt: current.updatedAt, unchanged: true });
      }
      const st = getAppState();
      const safeState = st.state && typeof st.state === 'object' ? { ...st.state } : st.state;
      if (safeState && 'importApiKeys' in safeState) delete safeState.importApiKeys;
      return sendJson(res, 200, {
        ok: true,
        version: st.version,
        updatedAt: st.updatedAt,
        state: safeState,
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

      // Never persist client-supplied API secrets inside shared app_state
      const sanitizedState = { ...body.state };
      delete sanitizedState.importApiKeys;

      const prev = getAppState();
      const reverted = revertUnauthorizedApprovals(prev.state, sanitizedState, caller);
      const baseVersion = Number.isInteger(body.baseVersion) ? body.baseVersion : null;
      if (baseVersion !== null && baseVersion !== prev.version) {
        return sendJson(res, 409, {
          ok: false,
          conflict: true,
          version: prev.version,
          error: "Dữ liệu đã được người khác cập nhật. Hệ thống sẽ gộp thay đổi và lưu lại.",
        });
      }
      const nextVersion = prev.version + 1;
      const nowIso = new Date().toISOString();
      const payloadJson = JSON.stringify(sanitizedState);

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          UPDATE app_state
          SET version = ?, updated_at = ?, updated_by = ?, payload_json = ?
          WHERE key = 'main'
        `).run(nextVersion, nowIso, caller.username, payloadJson);

        syncRelationalTables(sanitizedState, nowIso, caller);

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
        ...(reverted ? { reverted } : {}),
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

const screenRoomRefKey = (ref) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();
const SCREEN_ROOM_SHEET_NAMES = ['NANG-LUC-CHUP-BANG', 'CANG_THEO_MA_HANG'];

function storeScreenRoomPlan(sourceName, rows) {
  const rowsByRef = Object.create(null);
  for (const row of rows) {
    if (typeof row?.ref !== 'string' || !screenRoomRefKey(row.ref) || !Number.isInteger(row.row) || row.row < 2 ||
        !SCREEN_ROOM_SHEET_NAMES.includes(row.sheet)) {
      throw new Error('Một dòng trong kế hoạch Phòng Bảng thiếu mã hàng hoặc vị trí nguồn.');
    }
    (rowsByRef[screenRoomRefKey(row.ref)] ??= []).push(row);
  }
  db.prepare(`INSERT OR REPLACE INTO screen_room_plan (id, file_name, synced_at, rows_by_ref_json)
              VALUES (1, ?, ?, ?)`).run(sourceName.trim(), new Date().toISOString(), JSON.stringify(rowsByRef));
  return { rows: rows.length, refs: Object.keys(rowsByRef).length };
}

// Tự đọc file Phòng Bảng trên SharePoint theo chu kỳ. Lỗi thì giữ bản cũ và ghi lại lý do.
let screenRoomSyncing = false;
async function syncScreenRoomPlanFromSharePoint() {
  const url = getSharePointUrl('phong-bang');
  if (!url) return 'Server chưa cấu hình link SharePoint Phòng Bảng.';
  if (screenRoomSyncing) return 'Server đang đọc file, vui lòng đợi.';
  screenRoomSyncing = true;
  let error = null;
  try {
    const file = await getSharePointSourceFile({ url, source: 'phong-bang' });
    const XLSX = await import('xlsx');
    const rows = parseScreenRoomWorkbookData(XLSX, file.buffer, 'buffer');
    storeScreenRoomPlan(file.name, rows);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.error('[screen-room-sync]', error);
  } finally {
    screenRoomSyncing = false;
    db.prepare(`INSERT OR REPLACE INTO screen_room_sync (id, attempted_at, error) VALUES (1, ?, ?)`)
      .run(new Date().toISOString(), error);
  }
  return error;
}

// File đề nghị khung bảng mẫu (Phòng Mẫu): server tải về và giữ bản mới nhất; trình duyệt tự đọc và nạp vào kế hoạch mẫu.
let sampleSyncing = false;
async function syncSampleFileFromSharePoint() {
  const url = getSharePointUrl('phat-trien-mau');
  if (!url || sampleSyncing) return;
  sampleSyncing = true;
  try {
    const file = await getSharePointSourceFile({ url, source: 'phat-trien-mau' });
    // Chỉ đổi giờ cập nhật khi nội dung file thật sự đổi, để trình duyệt không nạp lại file cũ mỗi chu kỳ.
    const current = db.prepare('SELECT data FROM sample_file WHERE id = 1').get();
    if (!current || !Buffer.from(current.data).equals(Buffer.from(file.buffer))) {
      db.prepare('INSERT OR REPLACE INTO sample_file (id, file_name, synced_at, data) VALUES (1, ?, ?, ?)')
        .run(file.name, new Date().toISOString(), file.buffer);
    }
  } catch (err) {
    console.error('[sample-sync]', err instanceof Error ? err.message : err);
  } finally {
    sampleSyncing = false;
  }
}

function startScreenRoomSync() {
  const minutes = Math.max(1, Number(process.env.SCREEN_ROOM_SYNC_MINUTES) || 60);
  // Luôn hẹn giờ: link có thể được đặt sau bằng mã PIN; chưa có link thì hàm đồng bộ tự bỏ qua.
  const run = () => {
    if (getSharePointUrl('phong-bang')) void syncScreenRoomPlanFromSharePoint();
    void syncSampleFileFromSharePoint();
  };
  run();
  setInterval(run, minutes * 60_000).unref();
}

initDatabase()
  .then(() => {
    startScreenRoomSync();
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[inkava-screen-ops-api] Listening on :${PORT} | SQLite DB: ${DB_FILE}`);
    });
  })
  .catch((err) => {
    console.error('[inkava-screen-ops-api] Failed to start:', err);
    process.exit(1);
  });
