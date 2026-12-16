// Kiểm tra backend server/index.mjs & server/sharepoint.mjs trên SQLite tạm.
// Chạy: node --test scripts/check-server.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { assertSharePointUrl } from '../server/sharepoint.mjs';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}/api/v1/screen-ops`;
const ADMIN_PASS = 'TestAdmin123!';
let tmpDir;
let proc;
let adminToken;

async function api(route, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'khungbang-test-'));
  proc = spawn(process.execPath, ['server/index.mjs'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: tmpDir,
      INITIAL_ADMIN_USER: 'admin_test',
      INITIAL_ADMIN_PASS: ADMIN_PASS,
      SHAREPOINT_PHONG_BANG_URL: '',
      SHAREPOINT_MAU_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) break;
    } catch {
      // wait for server boot
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const login = await api('/auth/login', {
    method: 'POST',
    body: { username: 'admin_test', password: ADMIN_PASS },
  });
  assert.equal(login.status, 200);
  adminToken = login.json.token;
});

after(async () => {
  proc?.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 150));
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

test('chặn vai trò không hợp lệ khi tạo/sửa tài khoản và khóa sau 5 lần sai mật khẩu', async () => {
  const bad = await api('/accounts', {
    method: 'POST',
    token: adminToken,
    body: { username: 'badrole', password: 'pw1234', displayName: 'Bad', department: 'SX', role: 'SUPER_HACKER' },
  });
  assert.equal(bad.status, 400);

  const ok = await api('/accounts', {
    method: 'POST',
    token: adminToken,
    body: { username: 'sx1', password: 'pw1234', displayName: 'SX 1', department: 'SX', role: 'SX_LEAD' },
  });
  assert.equal(ok.status, 201);
  const sxAcc = ok.json.accounts.find((a) => a.username === 'sx1');
  const badPatch = await api(`/accounts/${sxAcc.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { role: 'INVALID_ROLE' },
  });
  assert.equal(badPatch.status, 400);

  for (let i = 0; i < 4; i += 1) {
    const fail = await api('/auth/login', { method: 'POST', body: { username: 'sx1', password: 'wrong' } });
    assert.equal(fail.status, 401);
  }
  const locked = await api('/auth/login', { method: 'POST', body: { username: 'sx1', password: 'wrong' } });
  assert.equal(locked.status, 429);
});

test('PUT /state bắt buộc baseVersion, phát hiện xung đột 409 và hoàn tác duyệt trái quyền', async () => {
  const missing = await api('/state', { method: 'PUT', token: adminToken, body: { state: { demands: [], requests: [] } } });
  assert.equal(missing.status, 400);

  const saved = await api('/state', {
    method: 'PUT',
    token: adminToken,
    body: { baseVersion: 0, state: { demands: [], requests: [], disposals: [], days: [{ date: '2026-12-16', overtimeApproved: false }] } },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.version, 1);

  const conflict = await api('/state', {
    method: 'PUT',
    token: adminToken,
    body: { baseVersion: 0, state: { demands: [], requests: [] } },
  });
  assert.equal(conflict.status, 409);

  // Tạo user SX_LEAD mới (không bị khóa) và thử tự duyệt tăng ca
  await api('/accounts', {
    method: 'POST',
    token: adminToken,
    body: { username: 'sx2', password: 'pw1234', displayName: 'SX 2', department: 'SX', role: 'SX_LEAD' },
  });
  const sxLogin = await api('/auth/login', { method: 'POST', body: { username: 'sx2', password: 'pw1234' } });
  assert.equal(sxLogin.status, 200);

  const sneaky = await api('/state', {
    method: 'PUT',
    token: sxLogin.json.token,
    body: { baseVersion: 1, state: { demands: [], requests: [], disposals: [], days: [{ date: '2026-12-16', overtimeApproved: true }] } },
  });
  assert.equal(sneaky.status, 200);
  assert.equal(sneaky.json.reverted, 1);

  const st = await api('/state', { token: adminToken });
  assert.equal(st.json.state.days[0].overtimeApproved, false);
});

test('lưu dữ liệu 6 tháng (180 ngày), khử trùng api-sync-log và chặn link ngoài SharePoint', async () => {
  // Chèn sẵn 1 backup quá 6 tháng và 1 backup trong 6 tháng
  const db = new DatabaseSync(path.join(tmpDir, 'khungbang.db'));
  db.prepare("INSERT INTO state_backups (day_key, version, updated_at, payload_json) VALUES ('2020-01-01', 1, '2020-01-01T00:00:00Z', '{}')").run();
  db.close();

  const cur = await api('/state', { token: adminToken });
  const put = await api('/state', {
    method: 'PUT',
    token: adminToken,
    body: { baseVersion: cur.json.version, state: cur.json.state },
  });
  assert.equal(put.status, 200);

  const dbCheck = new DatabaseSync(path.join(tmpDir, 'khungbang.db'));
  const oldBackup = dbCheck.prepare("SELECT day_key FROM state_backups WHERE day_key = '2020-01-01'").get();
  assert.equal(oldBackup, undefined);
  dbCheck.close();

  // Khử trùng api-sync-log cùng syncRun
  const s1 = await api('/api-sync-log', {
    method: 'POST',
    token: adminToken,
    body: { source: 'khung-can-chup', refCode: '2026-12-16..2026-12-22', season: 'v100', syncRun: 99, itemCount: 5 },
  });
  const s2 = await api('/api-sync-log', {
    method: 'POST',
    token: adminToken,
    body: { source: 'khung-can-chup', refCode: '2026-12-16..2026-12-22', season: 'v100', syncRun: 99, itemCount: 5 },
  });
  assert.equal(s1.status, 201);
  assert.equal(s2.status, 200);
  assert.equal(s2.json.deduped, true);

  // Chặn URL ngoài SharePoint
  assert.throws(() => assertSharePointUrl('http://127.0.0.1/evil.xlsx'));
  assert.throws(() => assertSharePointUrl('https://evil.example.com/a.xlsx'));
  const badLink = await api('/sharepoint/source-link', {
    method: 'PUT',
    token: adminToken,
    body: { source: 'phong-bang', url: 'https://evil.example.com/file.xlsx' },
  });
  assert.equal(badLink.status, 400);
});
