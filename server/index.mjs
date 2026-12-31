import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { assertSharePointUrl, getSharePointSourceFile, handleSharePointFile } from './sharepoint.mjs';
import { MAX_SCREEN_ROOM_ROWS, parseScreenRoomWorkbookData, SCREEN_ROOM_SHEET } from './screenRoomWorkbook.mjs';
import { applyStateDelta } from './stateDelta.mjs';
import { createPresence } from './presence.mjs';
import { createKehoachCache, planRefs } from './kehoachCache.mjs';
import { limitSampleTeamChanges } from './sampleGuard.mjs';
import {
  getBearerToken,
  hashPassword,
  MAX_FAILED_LOGINS,
  recordAuthFailure,
  signToken,
  VALID_ROLES,
  verifyPassword,
  verifyToken,
} from './auth.mjs';

const PORT = Number(process.env.PORT || 8000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './server-data');
const DB_FILE = path.join(DATA_DIR, 'khungbang.db');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const MAX_BODY_BYTES = 20 * 1024 * 1024; // Khớp client_max_body_size trong nginx.conf
const RETENTION_DAYS = 180; // Giữ dữ liệu sao lưu & log đồng bộ trong 6 tháng

// Khóa theo tài khoản + IP từ X-Real-IP (Nginx tự ghi đè, người gửi không giả được), để người khác gõ sai không khóa được Admin thật.
const failedLoginsByUser = new Map();
// Bản TLKT lưu trong SQLite (nén gzip, khoảng 10 KB mỗi mã) để mở lại là có ngay, kể cả sau khi server khởi động lại.
const TLKT_KEEP_MS = 3 * 24 * 60 * 60_000;
const TLKT_WARM_MS = 24 * 60 * 60_000;
const TLKT_WARM_GAP_MS = 10_000; // tối đa 6 lần/phút, chừa phần lớn hạn mức 30 lần/phút cho người dùng
const getSharedKehoach = createKehoachCache(Date.now, {
  saved: {
    get(url) {
      const row = db.prepare('SELECT body FROM kehoach_tlkt WHERE url = ? AND saved_at > ?').get(url, Date.now() - TLKT_KEEP_MS);
      return row ? zlib.gunzipSync(row.body).toString('utf8') : null;
    },
    set(url, text) {
      db.prepare('DELETE FROM kehoach_tlkt WHERE saved_at <= ?').run(Date.now() - TLKT_KEEP_MS);
      db.prepare('INSERT OR REPLACE INTO kehoach_tlkt (url, saved_at, body) VALUES (?, ?, ?)').run(url, Date.now(), zlib.gzipSync(text));
    },
  },
  onNewPlan: (text) => void warmTlkt(text),
});

function getStoredKehoachSecret() {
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
}

const KEHOACH_TLKT_ROUTE = '/kehoach/public/khung';

/** Gọi API Kế hoạch bằng khóa của server, dùng chung kết quả giữa các máy. Khóa nhớ không chứa API key. */
function askKehoach(route, params, allowOld = false) {
  const upstreamUrl = new URL(`https://kehoach.inkava.com.vn${route.replace(/^\/kehoach/, '/api')}`);
  for (const [k, v] of params.entries()) {
    if (k.toLowerCase() !== 'api_key') upstreamUrl.searchParams.set(k, v);
  }
  const cacheKey = upstreamUrl.toString();
  const headers = { Accept: 'application/json' };
  const secret = getStoredKehoachSecret();
  if (secret?.key) {
    if (secret.headerMode === 'Authorization-Bearer') headers['Authorization'] = `Bearer ${secret.key}`;
    else if (secret.headerMode === 'Query-api_key') upstreamUrl.searchParams.set('api_key', secret.key);
    else headers['X-Api-Key'] = secret.key;
  }
  return getSharedKehoach(cacheKey, route === KEHOACH_TLKT_ROUTE, async () => {
    const upstreamResp = await fetch(upstreamUrl, { headers, signal: AbortSignal.timeout(40_000) });
    return { status: upstreamResp.status, ok: upstreamResp.ok, text: await upstreamResp.text() };
  }, allowOld);
}

// Tải sẵn TLKT các mã trong kế hoạch mà một ngày qua chưa tra, lần lượt từng mã. API báo lỗi thì dừng, đợi bản kế hoạch sau.
let warmingTlkt = false;
async function warmTlkt(planText) {
  if (warmingTlkt) return;
  warmingTlkt = true;
  try {
    const today = new Date(Date.now() + 7 * 60 * 60_000).toISOString().slice(0, 10); // giờ Việt Nam
    for (const ref of planRefs(planText, today)) {
      const params = new URLSearchParams({ ref });
      const recent = db.prepare('SELECT 1 FROM kehoach_tlkt WHERE url = ? AND saved_at > ?').get(`https://kehoach.inkava.com.vn/api/public/khung?${params}`, Date.now() - TLKT_WARM_MS);
      if (recent) continue;
      await new Promise((resolve) => setTimeout(resolve, TLKT_WARM_GAP_MS).unref());
      if (!(await askKehoach(KEHOACH_TLKT_ROUTE, params)).ok) break;
    }
  } catch (err) {
    console.error('[tlkt-warm]', err instanceof Error ? err.message : err);
  } finally {
    warmingTlkt = false;
  }
}
// Cache trong RAM cho kế hoạch Phòng Bảng (~1,6 MB JSON) để không JSON.parse lại trên mỗi request.
let cachedScreenRoomPlan = null;
let sessionSecret = process.env.SESSION_SECRET || '';
let db;

function retentionCutoffIso(days = RETENTION_DAYS) {
  const d = new Date(Date.now() - days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
}

function parseVnTimestampToIsoDate(val) {
  const str = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function pruneOldRetentionRows() {
  const cutoff = retentionCutoffIso();
  db.prepare('DELETE FROM state_backups WHERE day_key < ?').run(cutoff);
  const syncRows = db.prepare('SELECT rowid, synced_at FROM api_sync_records').all();
  const deleteSync = db.prepare('DELETE FROM api_sync_records WHERE rowid = ?');
  for (const row of syncRows) {
    const iso = parseVnTimestampToIsoDate(row.synced_at);
    if (iso && iso < cutoff) deleteSync.run(row.rowid);
  }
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
// shortcut: server chỉ kiểm 3 việc duyệt (hủy NG, hủy OK, tăng ca) và phạm vi của Phòng Mẫu; các sửa khác vẫn tin trình duyệt. Muốn chặn hết thì phải tách API theo thao tác.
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
      // Đã duyệt thì ai được giao cũng báo gỡ bản xong; mọi lần đổi khác đều là quyết định duyệt.
      if (d.status === old.status || (old.status === 'DA_DUYET_CHO_HUY' && d.status === 'DA_HUY')) return d;
      const isNg = old.status === 'CHO_DUYET_NG' || (old.status !== 'CHO_DUYET_OK' && old.condition === 'NG');
      if (accountCan(account, isNg ? 'canApproveNgDisposal' : 'canApproveOkDisposal')) return d;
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

// Link SharePoint cố định: lấy link Admin đã lưu trên server nếu có, không thì theo biến môi trường.
const SHAREPOINT_LINK_ENV = { 'phong-bang': 'SHAREPOINT_PHONG_BANG_URL', 'phat-trien-mau': 'SHAREPOINT_MAU_URL' };

function getSharePointUrl(source) {
  if (!SHAREPOINT_LINK_ENV[source]) return '';
  const row = db.prepare('SELECT secret_value FROM server_secrets WHERE key_name = ?').get(`sharepoint-link:${source}`);
  return row?.secret_value || process.env[SHAREPOINT_LINK_ENV[source]] || '';
}

function syncRelationalTables(prevState, state, nowIso, caller) {
  const demands = Array.isArray(state.demands) ? state.demands : [];
  const requests = Array.isArray(state.requests) ? state.requests : [];
  const disposals = Array.isArray(state.disposals) ? state.disposals : [];
  const auditLogs = Array.isArray(state.auditLogs) ? state.auditLogs : [];

  const demandsChanged = !prevState || JSON.stringify(prevState.demands ?? []) !== JSON.stringify(demands);
  const requestsChanged = !prevState || JSON.stringify(prevState.requests ?? []) !== JSON.stringify(requests);
  const disposalsChanged = !prevState || JSON.stringify(prevState.disposals ?? []) !== JSON.stringify(disposals);

  if (demandsChanged) {
    const upsertDemand = db.prepare(`
      INSERT OR REPLACE INTO demands_records
      (id, style_code, po_number, customer, artwork_code, artwork_version, machine, production_date, needed_date, order_type, order_cancelled, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
  }

  if (requestsChanged) {
    const upsertRequest = db.prepare(`
      INSERT OR REPLACE INTO prep_requests_records
      (id, demand_order_id, style_code, customer, machine, request_type, group_size, frames_count, needed_date, planned_date, planned_shift, urgent, status, completed_frames_count, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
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
  }

  if (disposalsChanged) {
    const upsertDisposal = db.prepare(`
      INSERT OR REPLACE INTO disposal_records
      (id, style_code, customer, condition, status, requested_by, approved_by, executed_by, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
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
  }

  // Audit logs are append-only in DB; new rows always record the authenticated caller to prevent actor spoofing
  const upsertAudit = db.prepare(`
    INSERT OR IGNORE INTO audit_logs_records
    (id, timestamp, actor, role, action, entity, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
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

    CREATE TABLE IF NOT EXISTS kehoach_tlkt (
      url TEXT PRIMARY KEY,
      saved_at INTEGER NOT NULL,
      body BLOB NOT NULL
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

const presence = createPresence();

function authenticateRequest(req) {
  const token = getBearerToken(req);
  const payload = verifyToken(token, sessionSecret);
  if (!payload) return null;
  const account = getAccountById(payload.sub);
  if (!account || !account.active) return null;
  if (payload.tv !== account.tokenVersion) return null;
  return account;
}

function authenticateExternalApi(req) {
  const expected = String(process.env.EXTERNAL_API_KEY || '').trim();
  const headerKey = String(req.headers['x-api-key'] || '').trim();
  const bearer = getBearerToken(req) || '';
  const provided = headerKey || bearer;
  if (expected && provided) {
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    if (crypto.timingSafeEqual(a, b)) return { kind: 'api-key' };
  }
  const user = authenticateRequest(req);
  return user ? { kind: 'user', user } : null;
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

      const lockKey = `${username.toLowerCase()}|${String(req.headers['x-real-ip'] || '')}`;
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

      const token = signToken(account, sessionSecret);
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
      presence.left(account.id);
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
      return sendJson(res, 200, { ok: true, token: signToken(refreshed, sessionSecret) });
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

    // Admin: ai đang mở app, ở trang nào
    if (route === '/accounts/online' && method === 'GET') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới xem được ai đang dùng hệ thống.' });
      return sendJson(res, 200, { ok: true, seen: presence.list() });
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
      if (!VALID_ROLES.has(role)) {
        return sendJson(res, 400, { ok: false, error: 'Vai trò tài khoản không hợp lệ.' });
      }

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
        presence.left(target.id);
        return sendJson(res, 200, { ok: true, accounts: getAllAccounts().map(sanitizeAccountForClient) });
      }

      if (subAction === '/toggle' && method === 'PATCH') {
        if (target.isRootAdmin) {
          return sendJson(res, 400, { ok: false, error: 'Không thể khóa tài khoản Admin gốc.' });
        }
        db.prepare('UPDATE user_accounts SET active = ?, token_version = token_version + 1 WHERE id = ?').run(target.active ? 0 : 1, target.id);
        presence.left(target.id);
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
        if (!VALID_ROLES.has(nextRole)) {
          return sendJson(res, 400, { ok: false, error: 'Vai trò tài khoản không hợp lệ.' });
        }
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
      const source = String(body.source || 'ke-hoach');
      const refCode = body.refCode ? String(body.refCode) : null;
      const season = body.season ? String(body.season) : null;
      const syncRun = typeof body.syncRun === 'number' ? body.syncRun : null;
      // Nhiều tab cùng đồng bộ một phiên bản dataset API Kế hoạch chỉ ghi 1 dòng log.
      if (source === 'khung-can-chup' && syncRun !== null) {
        const dup = db
          .prepare('SELECT id FROM api_sync_records WHERE source = ? AND ref_code IS ? AND season IS ? AND sync_run = ? ORDER BY rowid DESC LIMIT 1')
          .get(source, refCode, season, syncRun);
        if (dup) return sendJson(res, 200, { ok: true, id: dup.id, deduped: true });
      }
      const id = `SYNC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      db.prepare(`
        INSERT INTO api_sync_records
        (id, source, ref_code, season, sync_run, item_count, imported_by, synced_at, raw_payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        source,
        refCode,
        season,
        syncRun,
        Number(body.itemCount || 0),
        caller.username,
        nowVnLabel(),
        JSON.stringify(body.rawPayload ?? {})
      );
      pruneOldRetentionRows();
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

    // External integration API: trả toàn bộ thông tin hệ thống chi tiết theo từng mã hàng (chụp khung, từng khung chi tiết, kiểm kho, hủy khung, khung rập, Phòng Bảng).
    const normPublicRef = (val) => String(val || '').trim().normalize('NFC').toUpperCase();
    // Khớp khóa khung rập của app: "MÃ|BỘSIZE", bản ghi cũ chỉ có "MÃ".
    const registerKey = (val) => String(val || '').trim().toUpperCase().replace(/\s+/g, '');
    const parsePublicQuery = () => {
      const refFilter = (url.searchParams.get('ref') || '').trim().toLowerCase();
      const frameFilter = (url.searchParams.get('frameCode') || '').trim().toLowerCase();
      const techFilter = (url.searchParams.get('tech') || url.searchParams.get('machine') || '').trim().toLowerCase();
      const fromIso = (url.searchParams.get('from') || '').trim();
      const toIso = (url.searchParams.get('to') || '').trim();
      const isoRe = /^\d{4}-\d{2}-\d{2}$/;
      if ((fromIso && !isoRe.test(fromIso)) || (toIso && !isoRe.test(toIso))) return null;
      return { refFilter, frameFilter, techFilter, fromIso, toIso };
    };
    const loadPublicPrepRows = (q) => {
      const rows = q.refFilter
        ? db.prepare('SELECT payload_json, updated_at FROM prep_requests_records WHERE lower(style_code) = ? ORDER BY needed_date ASC, id ASC').all(q.refFilter)
        : db.prepare('SELECT payload_json, updated_at FROM prep_requests_records ORDER BY needed_date ASC, id ASC').all();
      const out = [];
      for (const row of rows) {
        let r;
        try { r = JSON.parse(row.payload_json); } catch { continue; }
        if (q.frameFilter && String(r.groupSize || '').trim().toLowerCase() !== q.frameFilter) continue;
        if (q.techFilter && !String(r.machine || '').toLowerCase().includes(q.techFilter)) continue;
        const refDay = r.plannedDate || r.neededDate || String(row.updated_at || '').slice(0, 10);
        if (q.fromIso && refDay && refDay < q.fromIso) continue;
        if (q.toIso && refDay && refDay > q.toIso) continue;
        out.push({ r, updatedAt: row.updated_at });
      }
      return out;
    };

    // Public API chỉ trả các khung ĐÃ CHỤP (kèm đầy đủ chi tiết từng khung), mở công khai theo yêu cầu.
    if (route === '/public/shot-frames' && method === 'GET') {
      const q = parsePublicQuery();
      if (!q) return sendJson(res, 400, { ok: false, error: 'Tham số from/to phải có dạng YYYY-MM-DD.' });
      const fullOnlyParam = (url.searchParams.get('fullOnly') || '').trim().toLowerCase();
      const fullOnly = fullOnlyParam === '1' || fullOnlyParam === 'true';

      const appStateSnapshot = getAppState();
      const registerFrames = Array.isArray(appStateSnapshot.state?.registerFrames) ? appStateSnapshot.state.registerFrames : [];
      const registerById = new Map(registerFrames.map((rf) => [rf.id, rf]));

      const frames = [];
      const styleSet = new Set();
      const requestSet = new Set();
      let fullSetFrames = 0;
      let partialSetFrames = 0;

      for (const { r, updatedAt } of loadPublicPrepRows(q)) {
        if (r.orderCancelled) continue;
        const isFullDone = r.status === 'DA_XONG';
        if (fullOnly && !isFullDone) continue;

        const framesTotal = Number(r.framesCount || 0);
        const layers = Array.isArray(r.selectedLayers) ? r.selectedLayers : [];
        const keys = Array.isArray(r.frameApprovalKeys) ? r.frameApprovalKeys : [];
        const totalSlots = Math.max(framesTotal, layers.length);

        const shotIndices = isFullDone
          ? Array.from({ length: totalSlots }, (_, i) => i)
          : Array.isArray(r.completedFrameIndices)
            ? Array.from(new Set(r.completedFrameIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < totalSlots))).sort((a, b) => a - b)
            : [];
        if (shotIndices.length === 0) continue;

        const registerFrame = registerById.get(`${registerKey(r.styleCode)}|${registerKey(r.groupSize)}`) || registerById.get(registerKey(r.styleCode)) || null;
        const shotBy = isFullDone ? (r.completedBy || r.partialUpdatedBy || null) : (r.partialUpdatedBy || null);
        const shotAt = isFullDone ? (r.completedAt || r.partialUpdatedAt || null) : (r.partialUpdatedAt || null);
        const colors = Object.keys(r.kehoachColorDays || {});

        styleSet.add(normPublicRef(r.styleCode));
        requestSet.add(r.id);

        for (const idx of shotIndices) {
          if (isFullDone) fullSetFrames += 1;
          else partialSetFrames += 1;

          frames.push({
            frameId: `${r.id}:${idx}`,
            requestId: r.id,
            demandOrderId: r.demandOrderId || null,
            groupSizeId: r.groupSizeId || null,
            ref: r.styleCode,
            customer: r.customer || '',
            season: r.kehoachSeason || null,
            poNumber: r.poNumber || '',
            type: r.type || 'SAN_XUAT',
            machine: r.machine || '',
            artworkCode: r.artworkCode || '',
            frameCode: r.kehoachNoFrameCode ? null : (r.groupSize || null),
            noFrameCode: Boolean(r.kehoachNoFrameCode),
            frameIndex: idx,
            frameNumber: idx + 1,
            frameLabel: layers[idx] || `Khung #${idx + 1}`,
            approvalKey: keys[idx] || null,
            framesTotalInSet: framesTotal,
            framesShotInSet: shotIndices.length,
            nhomSize: r.nhomSize || [],
            sizes: r.sizes || [],
            theoNhomSize: Boolean(r.theoNhomSize),
            colors,
            colorDays: r.kehoachColorDays || {},
            requestStatus: r.status || 'CHO_XEP',
            confirmationType: isFullDone ? 'FULL' : 'PARTIAL',
            shotBy,
            shotAt,
            plannedDate: r.plannedDate || null,
            plannedShift: r.plannedShift || null,
            neededDate: r.neededDate || null,
            neededTime: r.neededTime || null,
            productionDate: r.productionDate || null,
            registerFrame,
            urgent: Boolean(r.urgent),
            artworkLocked: Boolean(r.artworkLocked),
            note: r.note || null,
            partialNote: r.partialNote || null,
            editedBy: r.screenEditedBy || null,
            editedAt: r.screenEditedAt || null,
            updatedAt,
          });
        }
      }

      return sendJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        filters: {
          ref: q.refFilter || null,
          frameCode: q.frameFilter || null,
          tech: q.techFilter || null,
          from: q.fromIso || null,
          to: q.toIso || null,
          fullOnly,
        },
        summary: {
          totalShotFrames: frames.length,
          fullSetFrames,
          partialSetFrames,
          totalRequests: requestSet.size,
          totalStyles: styleSet.size,
        },
        frames,
      });
    }

    // Xác thực bằng header X-Api-Key (EXTERNAL_API_KEY) hoặc Bearer token đăng nhập.
    if (route === '/public/confirmations' && method === 'GET') {
      const auth = authenticateExternalApi(req);
      if (!auth) {
        return sendJson(res, 401, { ok: false, error: 'Thiếu hoặc sai X-Api-Key / Bearer token.' });
      }

      const q = parsePublicQuery();
      if (!q) return sendJson(res, 400, { ok: false, error: 'Tham số from/to phải có dạng YYYY-MM-DD.' });
      const { refFilter, frameFilter, techFilter, fromIso, toIso } = q;
      const statusFilter = (url.searchParams.get('status') || '').trim().toUpperCase();
      const confirmedParam = (url.searchParams.get('confirmed') || '').trim().toLowerCase();

      const normRef = normPublicRef;
      const appStateSnapshot = getAppState();
      const registerFrames = Array.isArray(appStateSnapshot.state?.registerFrames) ? appStateSnapshot.state.registerFrames : [];
      const publicRegister = (rf) => ({ size: rf.size || null, status: rf.status, sharedWith: rf.sharedWith || null, updatedBy: rf.updatedBy || null, updatedAt: rf.updatedAt || null });
      const registerById = new Map(registerFrames.map((rf) => [rf.id, rf]));

      loadScreenRoomPlan();

      const items = [];
      for (const { r, updatedAt } of loadPublicPrepRows(q)) {
        if (statusFilter && statusFilter !== 'ALL' && String(r.status || '').toUpperCase() !== statusFilter) continue;
        const confirmed = r.status === 'DA_XONG';
        if (confirmedParam === '1' || confirmedParam === 'true') {
          if (!confirmed) continue;
        } else if (confirmedParam === '0' || confirmedParam === 'false') {
          if (confirmed) continue;
        }

        const framesTotal = Number(r.framesCount || 0);
        const confirmedIndices = confirmed
          ? Array.from({ length: framesTotal }, (_, i) => i)
          : Array.isArray(r.completedFrameIndices)
            ? r.completedFrameIndices
            : [];
        const doneSet = new Set(confirmedIndices);
        const layers = Array.isArray(r.selectedLayers) ? r.selectedLayers : [];
        const keys = Array.isArray(r.frameApprovalKeys) ? r.frameApprovalKeys : [];
        const frameDetails = Array.from({ length: Math.max(framesTotal, layers.length) }, (_, idx) => ({
          index: idx,
          label: layers[idx] || `Khung #${idx + 1}`,
          approvalKey: keys[idx] || null,
          confirmed: doneSet.has(idx),
        }));

        items.push({
          id: r.id,
          demandOrderId: r.demandOrderId || null,
          groupSizeId: r.groupSizeId || null,
          ref: r.styleCode,
          customer: r.customer || '',
          season: r.kehoachSeason || null,
          poNumber: r.poNumber || '',
          machine: r.machine || '',
          artworkCode: r.artworkCode || '',
          frameCode: r.kehoachNoFrameCode ? null : (r.groupSize || null),
          noFrameCode: Boolean(r.kehoachNoFrameCode),
          nhomSize: r.nhomSize || [],
          sizes: r.sizes || [],
          theoNhomSize: Boolean(r.theoNhomSize),
          type: r.type || 'SAN_XUAT',
          status: r.status || 'CHO_XEP',
          confirmed,
          urgent: Boolean(r.urgent),
          late: Boolean(r.kehoachLate),
          artworkLocked: Boolean(r.artworkLocked),
          orderCancelled: Boolean(r.orderCancelled),
          framesTotal,
          framesConfirmed: confirmedIndices.length,
          confirmedFrameIndices: confirmedIndices,
          frames: frameDetails,
          colors: Object.keys(r.kehoachColorDays || {}),
          colorDays: r.kehoachColorDays || {},
          productionDate: r.productionDate || null,
          neededDate: r.neededDate || null,
          neededTime: r.neededTime || null,
          plannedDate: r.plannedDate || null,
          plannedShift: r.plannedShift || null,
          createdBy: r.createdBy || null,
          createdAt: r.createdAt || null,
          confirmedBy: r.completedBy || null,
          confirmedAt: r.completedAt || null,
          partialBy: r.partialUpdatedBy || null,
          partialAt: r.partialUpdatedAt || null,
          partialNote: r.partialNote || null,
          editedBy: r.screenEditedBy || null,
          editedAt: r.screenEditedAt || null,
          note: r.note || null,
          updatedAt,
        });
      }

      const demRows = refFilter
        ? db.prepare('SELECT payload_json, updated_at FROM demands_records WHERE lower(style_code) = ?').all(refFilter)
        : db.prepare('SELECT payload_json, updated_at FROM demands_records').all();
      const demandsList = [];
      const inspections = [];
      for (const row of demRows) {
        let d;
        try {
          d = JSON.parse(row.payload_json);
        } catch {
          continue;
        }
        if (techFilter && !String(d.machine || '').toLowerCase().includes(techFilter)) continue;
        const refDay = d.productionDate || d.neededDate || String(row.updated_at || '').slice(0, 10);
        if (fromIso && refDay && refDay < fromIso) continue;
        if (toIso && refDay && refDay > toIso) continue;
        const matchedGs = (d.groupSizes || []).filter(
          (g) => !frameFilter || String(g.groupSize || '').trim().toLowerCase() === frameFilter
        );
        if (frameFilter && matchedGs.length === 0) continue;
        demandsList.push({
          id: d.id,
          ref: d.styleCode,
          poNumber: d.poNumber || '',
          customer: d.customer || '',
          artworkCode: d.artworkCode || '',
          artworkVersion: d.artworkVersion || '',
          artworkLocked: Boolean(d.artworkLocked),
          artworkLockDate: d.artworkLockDate || null,
          machine: d.machine || '',
          parallelMachines: Boolean(d.parallelMachines),
          productionDate: d.productionDate || null,
          productionTime: d.productionTime || null,
          neededDate: d.neededDate || null,
          quantity: d.quantity ?? null,
          type: d.type || 'SAN_XUAT',
          orderCancelled: Boolean(d.orderCancelled),
          groupSizes: matchedGs.map((g) => ({
            id: g.id,
            frameCode: g.groupSize,
            framesRequired: Number(g.framesRequired || 0),
            framesToPrep: Number(g.framesToPrep || 0),
            colorLayers: g.colorLayers || [],
            inspectionStatus: g.inspectionStatus,
            ready: g.inspectionStatus === 'DU_KHUNG',
            awaitingFinalConfirm: Boolean(g.awaitingFinalConfirm),
            inspectedBy: g.inspectedBy || null,
            inspectedAt: g.inspectedAt || null,
            inspectionNote: g.inspectionNote || null,
            nhomSize: g.nhomSize || [],
            sizes: g.sizes || [],
            theoNhomSize: Boolean(g.theoNhomSize),
          })),
          updatedAt: row.updated_at,
        });
        for (const g of matchedGs) {
          inspections.push({
            demandId: d.id,
            groupSizeId: g.id,
            ref: d.styleCode,
            customer: d.customer || '',
            machine: d.machine || '',
            frameCode: g.groupSize,
            inspectionStatus: g.inspectionStatus,
            ready: g.inspectionStatus === 'DU_KHUNG',
            framesRequired: Number(g.framesRequired || 0),
            framesToPrep: Number(g.framesToPrep || 0),
            inspectedBy: g.inspectedBy || null,
            inspectedAt: g.inspectedAt || null,
            inspectionNote: g.inspectionNote || null,
            updatedAt: row.updated_at,
          });
        }
      }

      const dispRows = refFilter
        ? db.prepare('SELECT payload_json, updated_at FROM disposal_records WHERE lower(style_code) = ?').all(refFilter)
        : db.prepare('SELECT payload_json, updated_at FROM disposal_records').all();
      const disposalsList = [];
      for (const row of dispRows) {
        let disp;
        try {
          disp = JSON.parse(row.payload_json);
        } catch {
          continue;
        }
        if (frameFilter && String(disp.groupSize || '').trim().toLowerCase() !== frameFilter) continue;
        if (techFilter && !String(disp.machineTech || '').toLowerCase().includes(techFilter)) continue;
        disposalsList.push({
          id: disp.id,
          ref: disp.styleCode,
          customer: disp.customer || '',
          artworkCode: disp.artworkCode || '',
          frameCode: disp.groupSize || '',
          colorLayer: disp.colorLayer || '',
          machineTech: disp.machineTech || null,
          frameSize: disp.frameSize || null,
          framesCount: disp.framesCount ?? null,
          condition: disp.condition,
          reason: disp.reason || '',
          status: disp.status,
          requestedBy: disp.requestedBy || null,
          requestedAt: disp.requestedAt || null,
          approvedBy: disp.approvedBy || null,
          approvedAt: disp.approvedAt || null,
          okDecision: disp.okDecision || null,
          keepUntilDate: disp.keepUntilDate || null,
          approvalNote: disp.approvalNote || null,
          executedBy: disp.executedBy || null,
          executedAt: disp.executedAt || null,
          executionNote: disp.executionNote || null,
          updatedAt: row.updated_at,
        });
      }

      // Gom toàn bộ dữ liệu chi tiết theo từng mã hàng (ref)
      const stylesMap = new Map();
      const ensureStyle = (refRaw, customer = '') => {
        const key = normRef(refRaw);
        let entry = stylesMap.get(key);
        if (!entry) {
          const rf = registerById.get(registerKey(refRaw)) || null;
          const srpRows = Object.hasOwn(cachedScreenRoomPlan.rowsByRef, key) ? cachedScreenRoomPlan.rowsByRef[key] : [];
          entry = {
            ref: String(refRaw || key).trim(),
            customer,
            seasons: [],
            machines: [],
            framesTotal: 0,
            framesConfirmed: 0,
            confirmedAll: false,
            registerFrame: rf ? publicRegister(rf) : null,
            registerFrames: registerFrames.filter((x) => registerKey(x.ref || x.id) === registerKey(refRaw)).map(publicRegister),
            requests: [],
            demands: [],
            disposals: [],
            screenRoomPlan: srpRows,
          };
          stylesMap.set(key, entry);
        } else if (!entry.customer && customer) {
          entry.customer = customer;
        }
        return entry;
      };

      for (const it of items) {
        const s = ensureStyle(it.ref, it.customer);
        s.requests.push(it);
        if (it.season && !s.seasons.includes(it.season)) s.seasons.push(it.season);
        if (it.machine && !s.machines.includes(it.machine)) s.machines.push(it.machine);
        if (!it.orderCancelled) {
          s.framesTotal += it.framesTotal;
          s.framesConfirmed += it.framesConfirmed;
        }
      }
      for (const d of demandsList) {
        const s = ensureStyle(d.ref, d.customer);
        s.demands.push(d);
        if (d.machine && !s.machines.includes(d.machine)) s.machines.push(d.machine);
      }
      for (const disp of disposalsList) {
        const s = ensureStyle(disp.ref, disp.customer);
        s.disposals.push(disp);
      }

      const styles = Array.from(stylesMap.values())
        .map((s) => ({
          ...s,
          seasons: s.seasons.sort(),
          confirmedAll: s.requests.some((r) => !r.orderCancelled) && s.requests.filter((r) => !r.orderCancelled).every((r) => r.confirmed),
        }))
        .sort((a, b) => a.ref.localeCompare(b.ref, 'vi', { numeric: true }));

      const shortageAlerts = Array.isArray(appStateSnapshot.state?.shortageAlerts) ? appStateSnapshot.state.shortageAlerts : [];

      return sendJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        stateVersion: appStateSnapshot.version,
        stateUpdatedAt: appStateSnapshot.updatedAt,
        count: items.length,
        confirmedCount: items.filter((it) => it.confirmed).length,
        summary: {
          stylesCount: styles.length,
          requestsTotal: items.length,
          requestsConfirmed: items.filter((it) => it.confirmed).length,
          demandsTotal: demandsList.length,
          inspectionsTotal: inspections.length,
          disposalsTotal: disposalsList.length,
          shortageAlertsOpen: shortageAlerts.filter((a) => a.status === 'OPEN').length,
        },
        system: {
          settings: appStateSnapshot.state?.settings || null,
          days: appStateSnapshot.state?.days || [],
          shortageAlerts,
          screenRoomPlanMeta: {
            sourceName: cachedScreenRoomPlan.fileName,
            syncedAt: cachedScreenRoomPlan.syncedAt,
          },
        },
        styles,
        items,
        inspections,
        disposals: disposalsList,
      });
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
        .prepare(`
          SELECT payload_json, production_date, needed_date, updated_at
          FROM demands_records
          WHERE (production_date BETWEEN ? AND ?)
             OR (needed_date BETWEEN ? AND ?)
             OR (production_date = '' AND needed_date = '')
        `)
        .all(fromIso, toIso, fromIso, toIso)
        .filter((row) => inRangeOrUpdated(row, row.production_date, row.needed_date))
        .map((row) => JSON.parse(row.payload_json));

      const requests = db
        .prepare(`
          SELECT payload_json, planned_date, needed_date, updated_at
          FROM prep_requests_records
          WHERE (planned_date BETWEEN ? AND ?)
             OR (needed_date BETWEEN ? AND ?)
             OR ((planned_date IS NULL OR planned_date = '') AND needed_date = '')
        `)
        .all(fromIso, toIso, fromIso, toIso)
        .filter((row) => inRangeOrUpdated(row, row.planned_date, row.needed_date))
        .map((row) => JSON.parse(row.payload_json));

      const disposals = db
        .prepare('SELECT payload_json, updated_at FROM disposal_records')
        .all()
        .map((row) => ({ row, obj: JSON.parse(row.payload_json) }))
        .filter(({ row, obj }) => inRangeOrUpdated(row, obj.requestedAt, obj.approvedAt, obj.executedAt))
        .map(({ obj }) => obj);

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

    // Admin đổi link SharePoint cố định lưu trên server. Link trống = dùng lại link mặc định của server.
    if (route === '/sharepoint/source-link' && method === 'PUT') {
      const caller = authenticateRequest(req);
      if (!caller) return sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập.' });
      if (caller.role !== 'ADMIN') {
        return sendJson(res, 403, { ok: false, error: 'Chỉ Admin mới có quyền đổi link SharePoint.' });
      }
      const body = await readBody(req);
      const source = String(body?.source || '');
      if (!SHAREPOINT_LINK_ENV[source]) return sendJson(res, 400, { ok: false, error: 'Nguồn không hợp lệ.' });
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
        const shotDate = url.searchParams.get('shotDate');
        const refs = url.searchParams.getAll('ref').map(screenRoomRefKey).filter(Boolean).slice(0, 500);
        if (shotDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(shotDate)) return sendJson(res, 400, { ok: false, error: 'Ngày chụp không hợp lệ.' });
        const from = url.searchParams.get('from');
        const to = url.searchParams.get('to');
        const hasRange = from !== null || to !== null;
        if (hasRange) {
          const iso = /^\d{4}-\d{2}-\d{2}$/;
          const span = iso.test(from ?? '') && iso.test(to ?? '') ? (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 : NaN;
          if (!(span >= 0 && span <= 186)) return sendJson(res, 400, { ok: false, error: 'Khoảng ngày không hợp lệ.' });
        }
        if (shotDate === null && !hasRange && !refs.length) return sendJson(res, 400, { ok: false, error: 'Vui lòng cung cấp mã hàng.' });
        loadScreenRoomPlan();
        const sync = db.prepare('SELECT attempted_at, error FROM screen_room_sync WHERE id = 1').get();
        // shotDate: mọi dòng đã tô xanh của ngày đó, để thấy cả mã không có trong kế hoạch.
        // from/to: mọi dòng đã tô xanh trong khoảng, cho bảng đối chiếu chụp theo kế hoạch.
        const rows = hasRange
          ? Object.values(cachedScreenRoomPlan.rowsByRef).flat().filter((row) => row.shotCompleted && row.date >= from && row.date <= to).slice(0, MAX_SCREEN_ROOM_ROWS) // = cả sheet: không bao giờ cắt bớt
          : shotDate !== null
          ? Object.values(cachedScreenRoomPlan.rowsByRef).flat().filter((row) => row.shotCompleted && row.date === shotDate).slice(0, 2000)
          : refs.flatMap((ref) => (Object.hasOwn(cachedScreenRoomPlan.rowsByRef, ref) ? cachedScreenRoomPlan.rowsByRef[ref] : []));
        return sendJson(res, 200, {
          sourceName: cachedScreenRoomPlan.fileName,
          syncedAt: cachedScreenRoomPlan.syncedAt,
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

      try {
        const allowOld = url.searchParams.get('old') === '1';
        url.searchParams.delete('old');
        const { status, text, old } = await askKehoach(route, url.searchParams, allowOld);
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          ...(old && { 'X-Tlkt-Old': '1' }),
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
      presence.seen(caller.id, url.searchParams.get('device'), url.searchParams.get('tab'));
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
      const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
      if (!isObject(body?.state) && !isObject(body?.delta)) {
        return sendJson(res, 400, { ok: false, error: 'Dữ liệu trạng thái không hợp lệ.' });
      }

      if (!Number.isInteger(body.baseVersion)) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu phiên bản cơ sở (baseVersion) hợp lệ.' });
      }
      const prev = getAppState();
      if (body.baseVersion !== prev.version) {
        return sendJson(res, 409, {
          ok: false,
          conflict: true,
          version: prev.version,
          error: "Dữ liệu đã được người khác cập nhật. Hệ thống sẽ gộp thay đổi và lưu lại.",
        });
      }
      const nextState = body.delta ? applyStateDelta(prev.state, body.delta) : body.state;
      if (!nextState) {
        return sendJson(res, 422, { ok: false, error: 'Phần thay đổi không khớp dữ liệu trên server. Cần gửi lại toàn bộ.' });
      }
      // Never persist client-supplied API secrets inside shared app_state
      const sanitizedState = { ...nextState };
      delete sanitizedState.importApiKeys;
      const reverted = revertUnauthorizedApprovals(prev.state, sanitizedState, caller) + limitSampleTeamChanges(prev.state, sanitizedState, caller);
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

        syncRelationalTables(prev.state, sanitizedState, nowIso, caller);

        db.prepare(`
          INSERT OR REPLACE INTO state_backups (day_key, version, updated_at, payload_json)
          VALUES (?, ?, ?, ?)
        `).run(todayVnIso(), nextVersion, nowIso, payloadJson);

        db.prepare('DELETE FROM state_backups WHERE day_key < ?').run(retentionCutoffIso());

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
      return sendJson(res, 413, { ok: false, error: 'Dữ liệu gửi lên vượt giới hạn 20 MB.' });
    }
    if (err?.message === 'INVALID_JSON') {
      return sendJson(res, 400, { ok: false, error: 'Nội dung JSON không hợp lệ.' });
    }
    console.error('[screen-ops-api]', err);
    return sendJson(res, 500, { ok: false, error: 'Lỗi xử lý trên máy chủ cơ sở dữ liệu.' });
  }
});

function loadScreenRoomPlan() {
  if (cachedScreenRoomPlan) return cachedScreenRoomPlan;
  const plan = db.prepare('SELECT file_name, synced_at, rows_by_ref_json FROM screen_room_plan WHERE id = 1').get();
  cachedScreenRoomPlan = plan
    ? { fileName: plan.file_name, syncedAt: plan.synced_at, rowsByRef: JSON.parse(plan.rows_by_ref_json) }
    : { fileName: null, syncedAt: null, rowsByRef: {} };
  return cachedScreenRoomPlan;
}

const screenRoomRefKey = (ref) => ref.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

function storeScreenRoomPlan(sourceName, rows) {
  const rowsByRef = Object.create(null);
  for (const row of rows) {
    if (typeof row?.ref !== 'string' || !screenRoomRefKey(row.ref) || !Number.isInteger(row.row) || row.row < 2 ||
        row.sheet !== SCREEN_ROOM_SHEET) {
      throw new Error('Một dòng trong kế hoạch Phòng Bảng thiếu mã hàng hoặc vị trí nguồn.');
    }
    (rowsByRef[screenRoomRefKey(row.ref)] ??= []).push(row);
  }
  const syncedAt = new Date().toISOString();
  lastScreenRoomHash = ''; // Admin nạp tay thì lần tự đồng bộ sau đọc lại file SharePoint.
  db.prepare(`INSERT OR REPLACE INTO screen_room_plan (id, file_name, synced_at, rows_by_ref_json)
              VALUES (1, ?, ?, ?)`).run(sourceName.trim(), syncedAt, JSON.stringify(rowsByRef));
  cachedScreenRoomPlan = { fileName: sourceName.trim(), syncedAt, rowsByRef };
  return { rows: rows.length, refs: Object.keys(rowsByRef).length };
}

// Tự đọc file Phòng Bảng trên SharePoint theo chu kỳ. Lỗi thì giữ bản cũ và ghi lại lý do.
let screenRoomSyncing = false;
// Dấu vân tay file lần trước: file không đổi thì không đọc lại Excel (việc đọc chặn mọi request khác trong lúc chạy).
let lastScreenRoomHash = '';
async function syncScreenRoomPlanFromSharePoint() {
  const url = getSharePointUrl('phong-bang');
  if (!url) return 'Server chưa cấu hình link SharePoint Phòng Bảng.';
  if (screenRoomSyncing) return 'Server đang đọc file, vui lòng đợi.';
  screenRoomSyncing = true;
  let error = null;
  try {
    const file = await getSharePointSourceFile({ url, source: 'phong-bang' });
    const hash = crypto.createHash('sha256').update(Buffer.from(file.buffer)).digest('hex');
    if (hash !== lastScreenRoomHash) {
      const XLSX = await import('xlsx');
      const rows = parseScreenRoomWorkbookData(XLSX, file.buffer, 'buffer');
      storeScreenRoomPlan(file.name, rows);
      lastScreenRoomHash = hash;
    }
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
  if (!url) return null;
  if (sampleSyncing) return 'Server đang đọc file Phòng Mẫu, vui lòng đợi.';
  sampleSyncing = true;
  let error = null;
  try {
    const file = await getSharePointSourceFile({ url, source: 'phat-trien-mau' });
    // Chỉ đổi giờ cập nhật khi nội dung file thật sự đổi, để trình duyệt không nạp lại file cũ mỗi chu kỳ.
    const current = db.prepare('SELECT data FROM sample_file WHERE id = 1').get();
    if (!current || !Buffer.from(current.data).equals(Buffer.from(file.buffer))) {
      db.prepare('INSERT OR REPLACE INTO sample_file (id, file_name, synced_at, data) VALUES (1, ?, ?, ?)')
        .run(file.name, new Date().toISOString(), file.buffer);
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.error('[sample-sync]', error);
  } finally {
    sampleSyncing = false;
  }
  return error;
}

const DB_BACKUPS_KEPT = 14;
/** Mỗi ngày một file sao lưu riêng trong DATA_DIR/backups: dữ liệu chung, tài khoản, nhật ký (không kèm bảng state_backups cho nhẹ). */
async function backupDatabaseFile() {
  const dir = path.join(DATA_DIR, 'backups');
  const file = path.join(dir, `khungbang-${todayVnIso()}.db`);
  const tmp = `${file}.tmp`;
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if ((await fs.readdir(dir)).includes(path.basename(file))) return;
    await fs.rm(tmp, { force: true });
    db.prepare('VACUUM INTO ?').run(tmp);
    const copy = new DatabaseSync(tmp);
    try {
      copy.exec('DELETE FROM state_backups; VACUUM;');
    } finally {
      copy.close();
    }
    await fs.chmod(tmp, 0o600);
    await fs.rename(tmp, file);
    const old = (await fs.readdir(dir)).filter((name) => /^khungbang-\d{4}-\d{2}-\d{2}\.db$/.test(name)).sort().slice(0, -DB_BACKUPS_KEPT);
    for (const name of old) await fs.rm(path.join(dir, name));
  } catch (err) {
    console.error('[db-backup]', err);
  }
}

function startScreenRoomSync() {
  const minutes = Math.max(1, Number(process.env.SCREEN_ROOM_SYNC_MINUTES) || 1);
  // Luôn hẹn giờ: link có thể được Admin đặt sau trên giao diện; chưa có link thì hàm đồng bộ tự bỏ qua.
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
    void backupDatabaseFile();
    setInterval(() => void backupDatabaseFile(), 60 * 60_000).unref();
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[inkava-screen-ops-api] Listening on :${PORT} | SQLite DB: ${DB_FILE}`);
    });
  })
  .catch((err) => {
    console.error('[inkava-screen-ops-api] Failed to start:', err);
    process.exit(1);
  });
