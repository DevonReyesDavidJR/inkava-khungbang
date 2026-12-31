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
import { createPresence } from '../server/presence.mjs';
import { createKehoachCache, planRefs } from '../server/kehoachCache.mjs';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}/api/v1/screen-ops`;
const ADMIN_PASS = 'TestAdmin123!';
const EXT_KEY = 'ext-confirm-secret-test-key';
let tmpDir;
let proc;
let adminToken;

async function api(route, { method = 'GET', token, body, ip } = {}) {
  const headers = { Accept: 'application/json' };
  if (ip) headers['X-Real-IP'] = ip;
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
      EXTERNAL_API_KEY: EXT_KEY,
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
  // Máy khác (IP khác) vẫn đăng nhập được: người gõ sai không khóa được chủ tài khoản.
  const other = await api('/auth/login', { method: 'POST', ip: '10.0.0.9', body: { username: 'sx1', password: 'pw1234' } });
  assert.equal(other.status, 200);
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

test('GET /public/confirmations xác thực bằng X-Api-Key và lọc đúng dữ liệu xác nhận khung', async () => {
  // Chưa có key -> 401
  const noAuth = await api('/public/confirmations');
  assert.equal(noAuth.status, 401);

  // Sai key -> 401
  const badKeyRes = await fetch(`${BASE}/public/confirmations`, { headers: { 'X-Api-Key': 'wrong-key' } });
  assert.equal(badKeyRes.status, 401);

  // Ghi 2 phiếu mẫu (1 đã xong, 1 chưa xong) + 1 demand kiểm kho
  const cur = await api('/state', { token: adminToken });
  const put = await api('/state', {
    method: 'PUT',
    token: adminToken,
    body: {
      baseVersion: cur.json.version,
      state: {
        ...cur.json.state,
        requests: [
          {
            id: 'REQ-DONE-1',
            styleCode: '12557',
            customer: 'ARENA · SS27',
            kehoachSeason: 'SS27',
            poNumber: 'PO 05OWSS27',
            machine: 'K3 (K3-04)',
            artworkCode: 'AW+ILP',
            groupSize: '131K_DB2C_AW+ILP',
            framesCount: 1,
            neededDate: '2026-12-16',
            plannedDate: '2026-12-16',
            status: 'DA_XONG',
            completedBy: 'Admin (@admin_test)',
            completedAt: '16/12/2026 09:00',
            kehoachColorDays: { '708': '2026-12-16' },
            selectedLayers: ['Màu 708'],
            urgent: false,
            type: 'SAN_XUAT',
            artworkLocked: true,
          },
          {
            id: 'REQ-OPEN-2',
            styleCode: '12327',
            customer: 'ARENA · SS27',
            kehoachSeason: 'SS27',
            poNumber: 'PO 05OWSS27',
            machine: 'K3 (K3-01)',
            artworkCode: 'AW+ILP',
            groupSize: 'Không có mã khung',
            kehoachNoFrameCode: true,
            framesCount: 1,
            neededDate: '2026-12-16',
            plannedDate: '2026-12-16',
            status: 'DA_XEP',
            kehoachColorDays: { '501': '2026-12-16' },
            selectedLayers: ['Màu 501'],
            urgent: false,
            type: 'SAN_XUAT',
            artworkLocked: true,
          },
        ],
        demands: [
          {
            id: 'DEM-1',
            styleCode: '12557',
            poNumber: 'SS27',
            customer: 'ARENA',
            artworkCode: 'AW+ILP',
            artworkVersion: 'v1',
            machine: 'K3',
            productionDate: '2026-12-16',
            neededDate: '2026-12-15',
            type: 'SAN_XUAT',
            groupSizes: [
              {
                id: 'GS-1',
                groupSize: '131K_DB2C_AW+ILP',
                framesRequired: 1,
                framesToPrep: 0,
                inspectionStatus: 'DU_KHUNG',
                inspectedBy: 'SX (@sx1)',
                inspectedAt: '16/12/2026 08:30',
              },
            ],
          },
        ],
      },
    },
  });
  assert.equal(put.status, 200);

  const okRes = await fetch(`${BASE}/public/confirmations?confirmed=1`, {
    headers: { 'X-Api-Key': EXT_KEY },
  });
  assert.equal(okRes.status, 200);
  const data = await okRes.json();
  assert.equal(data.ok, true);
  assert.equal(data.count, 1);
  assert.equal(data.confirmedCount, 1);
  assert.equal(data.summary.stylesCount, 1);
  assert.equal(data.styles[0].ref, '12557');
  assert.equal(data.styles[0].confirmedAll, true);
  assert.equal(data.styles[0].requests[0].frames.length, 1);
  assert.equal(data.styles[0].requests[0].frames[0].confirmed, true);
  assert.equal(data.styles[0].demands.length, 1);
  assert.equal(data.items[0].ref, '12557');
  assert.equal(data.items[0].frameCode, '131K_DB2C_AW+ILP');
  assert.equal(data.items[0].confirmed, true);
  assert.equal(data.items[0].confirmedBy, 'Admin (@admin_test)');
  assert.equal(data.items[0].confirmedAt, '16/12/2026 09:00');
  assert.equal(data.inspections.length, 1);
  assert.equal(data.inspections[0].ready, true);
  assert.equal(data.inspections[0].inspectedBy, 'SX (@sx1)');
  assert.ok(Array.isArray(data.disposals));
  assert.ok(Array.isArray(data.system.days));
});

test('GET /public/shot-frames mở public và chỉ trả các khung đã chụp (đủ bộ & chụp tạm) kèm chi tiết từng khung', async () => {
  // Thêm 1 phiếu chụp tạm (1/2 khung đã chụp) vào state hiện có
  const cur = await api('/state', { token: adminToken });
  const put = await api('/state', {
    method: 'PUT',
    token: adminToken,
    body: {
      baseVersion: cur.json.version,
      state: {
        ...cur.json.state,
        requests: [
          ...(cur.json.state.requests || []),
          {
            id: 'REQ-PARTIAL-3',
            styleCode: '310977',
            customer: 'Decathlon',
            kehoachSeason: 'SS27',
            poNumber: 'PO-310977',
            machine: 'Oval (OV24)',
            artworkCode: 'OR+NEO',
            groupSize: '285OV_DB2C_OR+NEO',
            framesCount: 2,
            neededDate: '2026-12-16',
            plannedDate: '2026-12-16',
            status: 'DA_XEP',
            completedFrameIndices: [1],
            partialUpdatedBy: 'Tổ trưởng (@lead1)',
            partialUpdatedAt: '16/12/2026 10:15',
            selectedLayers: ['Khung 1 - Lót', 'Khung 2 - Màu trắng'],
            frameApprovalKeys: ['KEY-1', 'KEY-2'],
            nhomSize: ['XS->XL'],
            sizes: ['XS', 'S', 'M', 'L', 'XL'],
            kehoachColorDays: { '8562352': ['2026-12-16'] },
            urgent: false,
            type: 'SAN_XUAT',
            artworkLocked: true,
          },
        ],
      },
    },
  });
  assert.equal(put.status, 200);

  // Gọi trực tiếp không cần X-Api-Key: trả cả khung đã chốt đủ (12557: 1 khung) + khung chụp tạm (310977: chỉ khung #2), bỏ qua 12327 chưa chụp
  const res = await fetch(`${BASE}/public/shot-frames`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.summary.totalShotFrames, 2);
  assert.equal(body.summary.fullSetFrames, 1);
  assert.equal(body.summary.partialSetFrames, 1);
  assert.equal(body.frames.length, 2);

  const f1 = body.frames.find((f) => f.ref === '12557');
  assert.ok(f1);
  assert.equal(f1.frameCode, '131K_DB2C_AW+ILP');
  assert.equal(f1.confirmationType, 'FULL');
  assert.equal(f1.shotBy, 'Admin (@admin_test)');
  assert.equal(f1.shotAt, '16/12/2026 09:00');

  const f2 = body.frames.find((f) => f.ref === '310977');
  assert.ok(f2);
  assert.equal(f2.frameIndex, 1);
  assert.equal(f2.frameNumber, 2);
  assert.equal(f2.frameLabel, 'Khung 2 - Màu trắng');
  assert.equal(f2.approvalKey, 'KEY-2');
  assert.equal(f2.confirmationType, 'PARTIAL');
  assert.equal(f2.framesShotInSet, 1);
  assert.equal(f2.framesTotalInSet, 2);
  assert.equal(f2.shotBy, 'Tổ trưởng (@lead1)');

  // ?fullOnly=1 chỉ lấy khung của bộ đã chốt xong (DA_XONG)
  const fullRes = await fetch(`${BASE}/public/shot-frames?fullOnly=1`);
  assert.equal(fullRes.status, 200);
  const fullBody = await fullRes.json();
  assert.equal(fullBody.summary.totalShotFrames, 1);
  assert.equal(fullBody.frames[0].ref, '12557');
});

test('GET /sharepoint/screen-room-plan?shotDate= trả mọi dòng tô xanh đúng ngày chụp, không cần mã hàng', async () => {
  const row = (o) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'A1', customer: 'C', technology: 'K3', season: '', color: 'Đỏ', po: '',
    groupSize: '', frames: '', detail: '', date: '2026-12-22', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o });
  const put = await api('/sharepoint/screen-room-plan', { method: 'PUT', token: adminToken, body: { sourceName: 'pb.xlsx', rows: [
    row({ ref: 'A1', row: 2 }), row({ ref: 'B2', row: 3 }), row({ ref: 'B2', row: 4, shotCompleted: false }), row({ ref: 'C3', row: 5, date: '2026-12-21' }),
  ] } });
  assert.equal(put.status, 200);
  const got = await api('/sharepoint/screen-room-plan?shotDate=2026-12-22', { token: adminToken });
  assert.equal(got.status, 200);
  assert.deepEqual(got.json.rows.map((r) => `${r.ref}:${r.row}`).sort(), ['A1:2', 'B2:3']);
  assert.equal((await api('/sharepoint/screen-room-plan?shotDate=22-12-2026', { token: adminToken })).status, 400);
  assert.equal((await api('/sharepoint/screen-room-plan?shotDate=2026-12-22')).status, 401);
});

test('GET /sharepoint/screen-room-plan?from=&to= trả dòng tô xanh trong khoảng ngày', async () => {
  const row = (o) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'A1', customer: 'C', technology: 'K3', season: '', color: 'Đỏ', po: '',
    groupSize: '', frames: '', detail: '', date: '2026-12-22', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o });
  const put = await api('/sharepoint/screen-room-plan', { method: 'PUT', token: adminToken, body: { sourceName: 'pb.xlsx', rows: [
    row({ ref: 'A1', row: 2, date: '2026-12-21' }), row({ ref: 'B2', row: 3 }), row({ ref: 'C3', row: 4, date: '2026-12-23' }), row({ ref: 'D4', row: 5, shotCompleted: false }),
  ] } });
  assert.equal(put.status, 200);
  const got = await api('/sharepoint/screen-room-plan?from=2026-12-21&to=2026-12-22', { token: adminToken });
  assert.equal(got.status, 200);
  assert.deepEqual(got.json.rows.map((r) => r.ref).sort(), ['A1', 'B2']);
  assert.equal((await api('/sharepoint/screen-room-plan?from=2026-12-22&to=2026-12-21', { token: adminToken })).status, 400);
  assert.equal((await api('/sharepoint/screen-room-plan?from=2026-01-01&to=2026-12-31', { token: adminToken })).status, 400);
  assert.equal((await api('/sharepoint/screen-room-plan?from=21-12-2026&to=2026-12-22', { token: adminToken })).status, 400);
  assert.equal((await api('/sharepoint/screen-room-plan?from=2026-12-21', { token: adminToken })).status, 400);
  assert.equal((await api('/sharepoint/screen-room-plan?from=2026-12-21&to=2026-12-22')).status, 401);
});

test('PUT /state nhận phần thay đổi, từ chối khi không khớp và vẫn chặn duyệt trái quyền', async () => {
  const { json: { version } } = await api('/state', { token: adminToken });
  const full = { requests: [{ id: 'D1' }, { id: 'D2' }], demands: [], disposals: [{ id: 'H1', condition: 'NG', status: 'CHO_DUYET_NG' }], days: [] };
  const saved = await api('/state', { method: 'PUT', token: adminToken, body: { baseVersion: version, state: full } });
  assert.equal(saved.status, 200);

  const login = await api('/auth/login', { method: 'POST', ip: '10.0.0.8', body: { username: 'sx2', password: 'pw1234' } });
  const put = (delta, baseVersion) => api('/state', { method: 'PUT', token: login.json.token, body: { baseVersion, delta } });
  const ok = await put({
    set: {}, removed: [],
    lists: {
      requests: { order: ['D3', 'D1'], changed: [{ id: 'D3', styleCode: 'MOI' }] },
      disposals: { order: ['H1'], changed: [{ id: 'H1', condition: 'NG', status: 'DA_DUYET_CHO_HUY' }] },
    },
  }, version + 1);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.reverted, 1);
  const { json: { state } } = await api('/state', { token: adminToken });
  assert.deepEqual(state.requests, [{ id: 'D3', styleCode: 'MOI' }, { id: 'D1' }]);
  assert.equal(state.disposals[0].status, 'CHO_DUYET_NG');

  const mismatch = await put({ set: {}, removed: [], lists: { requests: { order: ['KHONG-CO'], changed: [] } } }, version + 2);
  assert.equal(mismatch.status, 422);
  assert.equal((await put({ set: {}, removed: [], lists: {} }, version)).status, 409);
});

test('không đảo được quyết định hủy khung khi không có quyền, vẫn báo gỡ bản xong được', async () => {
  const login = await api('/auth/login', { method: 'POST', ip: '10.0.0.8', body: { username: 'sx2', password: 'pw1234' } });
  const run = async (from, to) => {
    const { json: { version } } = await api('/state', { token: adminToken });
    const state = (status) => ({ requests: [], demands: [], days: [], disposals: [{ id: 'H9', condition: 'OK', status }] });
    await api('/state', { method: 'PUT', token: adminToken, body: { baseVersion: version, state: state(from) } });
    await api('/state', { method: 'PUT', token: login.json.token, body: { baseVersion: version + 1, state: state(to) } });
    return (await api('/state', { token: adminToken })).json.state.disposals[0].status;
  };
  assert.equal(await run('TU_CHOI_GIU_KHUNG', 'DA_DUYET_CHO_HUY'), 'TU_CHOI_GIU_KHUNG');
  assert.equal(await run('DA_HUY', 'TU_CHOI_GIU_KHUNG'), 'DA_HUY');
  assert.equal(await run('DA_DUYET_CHO_HUY', 'DA_HUY'), 'DA_HUY');
});

test('Phòng Mẫu chỉ thêm, sửa, rút được đề nghị mẫu chưa chụp', async () => {
  const mau = (id, o = {}) => ({ id, type: 'MAU', status: 'DA_XEP', styleCode: id, framesCount: 4, ...o });
  const load = async () => (await api('/state', { token: adminToken })).json;
  await api('/accounts', { method: 'POST', token: adminToken, body: { username: 'mau1', password: 'pw1234', displayName: 'Mẫu 1', department: 'Mẫu', role: 'SAMPLE_TEAM' } });
  const login = await api('/auth/login', { method: 'POST', ip: '10.0.0.7', body: { username: 'mau1', password: 'pw1234' } });
  const before = await load();
  const seed = await api('/state', { method: 'PUT', token: adminToken, body: { baseVersion: before.version, state: {
    ...before.state,
    demands: [{ id: 'DM1' }],
    requests: [{ id: 'SX1', type: 'SAN_XUAT', status: 'DA_XEP', framesCount: 6 }, mau('MAU-TAY-1'), mau('MAU-TAY-2', { completedFrameIndices: [0] }), mau('MAU-AUTO-1')],
  } } });
  assert.equal(seed.status, 200);

  // Mỗi lần: lấy bản mới nhất, đổi, gửi bằng tài khoản Phòng Mẫu, đọc lại.
  const send = async (change) => {
    const { version, state } = await load();
    const res = await api('/state', { method: 'PUT', token: login.json.token, body: { baseVersion: version, state: change(state) } });
    assert.equal(res.status, 200);
    const after = (await load()).state;
    return { reverted: res.json.reverted, after, get: (id) => after.requests.find((r) => r.id === id) };
  };
  const patch = (id, o) => (s) => ({ ...s, requests: s.requests.map((r) => (r.id === id ? { ...r, ...o } : r)) });
  const add = (r) => (s) => ({ ...s, requests: [r, ...s.requests] });
  const drop = (id) => (s) => ({ ...s, requests: s.requests.filter((r) => r.id !== id) });

  let r = await send((s) => ({ ...add(mau('MAU-TAY-3'))(s), auditLogs: [{ id: 'LOG-MAU' }], notifications: [{ id: 'TB-MAU' }] }));
  assert.equal(r.reverted, undefined);
  assert.equal(r.after.requests[0].id, 'MAU-TAY-3');
  assert.equal(r.after.auditLogs[0].id, 'LOG-MAU');
  assert.equal(r.after.notifications[0].id, 'TB-MAU');

  r = await send(patch('MAU-TAY-1', { framesCount: 5 }));
  assert.deepEqual([r.reverted, r.get('MAU-TAY-1').framesCount], [undefined, 5]);

  r = await send(drop('MAU-TAY-2'));
  assert.equal(r.reverted, 1);
  assert.deepEqual(r.get('MAU-TAY-2').completedFrameIndices, [0]);

  r = await send((s) => ({ ...patch('SX1', { framesCount: 1 })(s), demands: [] }));
  assert.deepEqual([r.reverted, r.get('SX1').framesCount, r.after.demands.length], [undefined, 6, 1]);

  // Không tự đánh dấu đã chụp, không vượt 50 khung, không đụng mẫu từ file, không tạo phiếu sản xuất.
  for (const bad of [mau('MAU-TAY-4', { status: 'DA_XONG' }), mau('MAU-TAY-4', { completedFrameIndices: [0] }), mau('MAU-TAY-4', { framesCount: 51 })]) {
    r = await send(add(bad));
    assert.deepEqual([r.reverted, r.get('MAU-TAY-4')], [1, undefined]);
  }
  r = await send(patch('MAU-TAY-1', { completedFrameIndices: [0] }));
  assert.deepEqual([r.reverted, r.get('MAU-TAY-1').completedFrameIndices], [1, undefined]);
  // Mẫu từ file: sửa được khi chưa chụp (phải ghi khóa của dòng file), không rút được.
  r = await send(patch('MAU-AUTO-1', { framesCount: 7 }));
  assert.deepEqual([r.reverted, r.get('MAU-AUTO-1').framesCount], [1, 4]);
  r = await send(patch('MAU-AUTO-1', { framesCount: 7, sampleFileKey: 'k' }));
  assert.deepEqual([r.reverted, r.get('MAU-AUTO-1').framesCount], [undefined, 7]);
  r = await send(drop('MAU-AUTO-1'));
  assert.ok(r.get('MAU-AUTO-1'));
  r = await send(add({ id: 'SX2', type: 'SAN_XUAT', status: 'DA_XEP', framesCount: 3 }));
  assert.equal(r.get('SX2'), undefined);

  r = await send(drop('MAU-TAY-1'));
  assert.deepEqual([r.reverted, r.get('MAU-TAY-1')], [undefined, undefined]);
});

test('sao lưu mỗi ngày ra file riêng, có tài khoản, không kèm state_backups', async () => {
  const dir = path.join(tmpDir, 'backups');
  const files = await fs.readdir(dir);
  assert.equal(files.length, 1);
  assert.match(files[0], /^khungbang-\d{4}-\d{2}-\d{2}\.db$/);
  const copy = new DatabaseSync(path.join(dir, files[0]), { readOnly: true });
  assert.ok(copy.prepare('SELECT COUNT(*) AS c FROM user_accounts').get().c >= 1);
  assert.equal(copy.prepare('SELECT COUNT(*) AS c FROM state_backups').get().c, 0);
  copy.close();
});

test('nhiều máy hỏi cùng một mã chỉ gọi API Kế hoạch một lần; lỗi không bị nhớ; bản mới thì bỏ chi tiết cũ', async () => {
  let clock = 0;
  let calls = 0;
  const get = createKehoachCache(() => clock);
  const load = (text, ok = true) => async () => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return { status: ok ? 200 : 502, ok, text }; };
  await Promise.all([get('ref', true, load('a')), get('ref', true, load('a')), get('ref', true, load('a'))]);
  assert.equal(calls, 1);
  await get('plan', false, load('{"datasetVersion":1}')); // bản đầu tiên biết được cũng bỏ chi tiết đã nhớ
  await get('ref', true, load('a'));
  clock = 60_000;
  await get('ref', true, load('a'));
  assert.equal(calls, 3);
  await get('plan', false, load('{"datasetVersion":2}'));
  await get('ref', true, load('b'));
  assert.equal(calls, 5);
  await get('hong', true, load('', false));
  await get('hong', true, load('', false));
  assert.equal(calls, 7);
  await assert.rejects(get('mat-mang', true, async () => { throw new Error('mạng'); }));
  assert.equal((await get('mat-mang', true, load('ok'))).text, 'ok');
});

test('TLKT: trả ngay bản đã lưu khi được phép, vẫn tải bản mới ở phía sau; mã sắp cần được tải sẵn trước', async () => {
  const db = new Map();
  const plans = [];
  let clock = 0;
  const get = createKehoachCache(() => clock, { saved: { get: (u) => db.get(u) ?? null, set: (u, t) => db.set(u, t) }, onNewPlan: (t) => plans.push(t) });
  const load = (text, ok = true) => async () => { await new Promise((r) => setTimeout(r, 5)); return { status: ok ? 200 : 502, ok, text }; };
  assert.deepEqual(await get('ref', true, load('v1'), true), { status: 200, ok: true, text: 'v1' }); // chưa có bản lưu thì đợi bản mới
  assert.equal((await get('ref', true, load('x'), true)).old, undefined); // bản đang nhớ còn mới
  clock = 11 * 60_000;
  assert.deepEqual(await get('ref', true, load('v2'), true), { status: 200, ok: true, text: 'v1', old: true });
  assert.equal((await get('ref', true, load('x'))).text, 'v2'); // hỏi bản mới thì dùng chung lần tải phía sau
  assert.equal(db.get('ref'), 'v2');
  clock = 22 * 60_000;
  assert.equal((await get('ref', true, load('', false), true)).text, 'v2'); // API lỗi vẫn xem được bản cũ
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await get('ref', true, load('', false))).ok, false); // nhưng hỏi bản mới thì báo lỗi
  assert.equal(db.get('ref'), 'v2');
  await get('plan', false, load('{"datasetVersion":1}'));
  await get('plan2', false, load('{"datasetVersion":1}'));
  assert.equal(plans.length, 1);

  const item = (firstNeeded, ...refs) => ({ firstNeeded, prints: refs.map((ref) => ({ ref })) });
  assert.deepEqual(planRefs(JSON.stringify({ items: [item('2026-12-28', 'CU'), item('2027-01-02', 'B', 'A'), item('2026-12-30', 'A'), item('2026-12-28', 'B'), {}] }), '2026-12-30'), ['A', 'B', 'CU']);
  assert.deepEqual(planRefs('{}', '2026-12-30'), []);
});

test('ai đang dùng: 1 phút không tín hiệu là rời đi, đăng xuất thì rời ngay, chỉ admin xem được', async () => {
  let clock = 0;
  const p = createPresence(() => clock);
  p.seen('A', 'may-1', 'dashboard');
  p.seen('A', 'may-2', 'schedule');
  p.seen('B', 'may-3', '<script>');
  p.seen('B', null, null);
  assert.equal(p.list().length, 2);
  clock = 60_000;
  p.seen('A', 'may-2', 'reports');
  clock = 60_001;
  assert.deepEqual(p.list().map((s) => [s.device, s.tab, s.online]), [['may-2', 'reports', true], ['may-1', 'dashboard', false]]);
  p.left('A');
  assert.ok(p.list().every((s) => !s.online));
  p.seen('A', 'may-2', 'reports'); // đăng nhập lại
  assert.equal(p.list()[0].online, true);
  for (let i = 0; i < 50; i += 1) p.seen('A', `m${i}`, 'reports');
  assert.equal(p.list().length, 20);
  clock += 25 * 60 * 60_000;
  assert.equal(p.list().length, 0);

  const user = { username: 'xem_online', password: 'pw123456', displayName: 'Phòng Bảng', department: 'PB', role: 'CANH_KHUNG_LEAD' };
  const made = await api('/accounts', { method: 'POST', token: adminToken, body: user });
  assert.ok(made.status < 300);
  const { json: { token } } = await api('/auth/login', { method: 'POST', body: user });
  await api('/state?device=may-x&tab=schedule', { token });
  assert.equal((await api('/accounts/online')).status, 401);
  assert.equal((await api('/accounts/online', { token })).status, 403);
  const find = async () => (await api('/accounts/online', { token: adminToken })).json.seen.find((s) => s.device === 'may-x');
  assert.deepEqual([(await find()).tab, (await find()).online], ['schedule', true]);
  await api('/auth/logout', { method: 'POST', token });
  assert.equal((await find()).online, false);
});
