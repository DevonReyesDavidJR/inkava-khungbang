// Kiểm tra các luật đọc API Kế hoạch và đối chiếu Phòng Bảng bằng dữ liệu cố định (các ca thật đã gặp).
// Chạy: npm run check
import assert from 'node:assert/strict';

(globalThis as any).window ??= globalThis;
(globalThis as any).localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const api = await import('../src/services/kehoachApi');
const st = await import('../src/utils/screenRoomStatus');

const row = (o: Record<string, unknown>) => ({
  bangFilm: '1/1', lua: '1500 XÉO', mesh: 1500, khungXeo: true, khungDp: null, tieuChuanChup: 'TPL/HV',
  doDayKhung: '141 +/- 5', soLanGat: '2', soLanIn: 1, soKhung: 1, codeMuc: 'LÓT BÓNG', ...o,
});
const job = (o: Record<string, unknown>) => ({
  source: 'lich', day: '2026-12-16', side: 'dec', machine: 'K3-01', machineType: 'k3', line: null, start: null, end: null,
  customer: 'ARENA', ref: '12557', model: '708', season: 'SS27', po: null, pcs: 300, due: null, orderKey: null,
  printId: 4948, print: 'AW+ILP', than: null, ...o,
});
const base = { from: '2026-12-15', to: '2026-12-28', today: '2026-12-15', asOf: { syncRun: 1, syncAt: '', datasetVersion: 1, datasetAsOf: '' }, count: 0 };
const item = (o: Record<string, unknown>) => ({
  machineType: 'k3', machineLabel: 'K3', khung: '131K_DB2C_AW+ILP', note: null, firstNeeded: '2026-12-16', firstNeededSource: 'lich',
  firstMachine: 'K3-01', chupKhung: { state: 'chua', label: 'Chưa', deadline: null }, prints: [], jobCount: 1, jobs: [], ...o,
});

// 1. "Tổng số khung": 12557 K3 lót bóng in 2 + màu in 3 = soKhung 5, Kế hoạch ghi 1 khung.
{
  const resp = api.normalizeKhungCanChupTotals({
    ...base,
    items: [item({
      soKhung: 5, tongSoKhung: 1,
      prints: [{ printId: 4948, print: 'AW+ILP', ref: '12557', season: 'SS27', soKhung: 5, tongSoKhung: 1, khungChiTiet: [
        row({ soLanIn: 2, soKhung: 2, nhomKhung: '1/1', tongSoKhungNhom: 1 }),
        row({ codeMuc: 'MÀU 2192C', soLanIn: 3, soKhung: 3, nhomKhung: '1/1', tongSoKhungNhom: 1 }),
      ] }],
      jobs: [job({ soKhung: 5, tongSoKhung: 1 })],
    })],
  } as any);
  const it = resp.items[0];
  assert.equal(it.soKhung, 1);
  assert.equal(it.jobs[0].soKhung, 1);
  assert.equal(it.prints[0].khungChiTiet!.length, 1);
  assert.equal(it.prints[0].khungChiTiet![0].codeMuc, 'LÓT BÓNG + MÀU 2192C');
  assert.equal(api.buildChecklistFromRows('AW+ILP', it.prints[0].khungChiTiet!).keys.length, 1);
}

// 2. 376313 Bàn: 3 nhóm băng film (1 + 2 + 1) = 4 khung, không gộp khác nhóm.
{
  const resp = api.normalizeKhungCanChupTotals({
    ...base,
    items: [item({ tongSoKhung: 4, soKhung: 12, prints: [{ printId: 3146, print: 'AW', ref: '376313', season: 'SS27', khungChiTiet: [
      row({ bangFilm: 'BL GIA', nhomKhung: 'BL GIA', tongSoKhungNhom: 1 }),
      row({ nhomKhung: '1/1', tongSoKhungNhom: 2, soKhung: 2 }),
      row({ codeMuc: 'CHỐNG NHIỄM', nhomKhung: '1/1', tongSoKhungNhom: 2, soKhung: 2 }),
      row({ bangFilm: '2/2', nhomKhung: '2/2', tongSoKhungNhom: 1 }),
    ] }] })],
  } as any);
  assert.equal(api.buildChecklistFromRows('AW', resp.items[0].prints[0].khungChiTiet!).keys.length, 4);
}

// 3. Lệnh Digital (OV14) API xếp dưới khung ghi MTĐ: nhận vào khung; lệnh đã có khung đúng công nghệ thì giữ nguyên.
{
  const ov = job({ jobId: 'A', machine: 'OV14', machineType: 'digital', ref: '309423' });
  const covered = job({ jobId: 'B', machine: 'OV14', machineType: 'digital', ref: '309423' });
  const resp = api.alignOvalFamilyJobs({
    ...base,
    items: [
      item({ machineType: 'mtd', khung: '244OV_G2_UPF', jobs: [ov, covered] }),
      item({ machineType: 'digital', khung: '244DI_G2_UPF', jobs: [covered] }),
    ],
  } as any);
  assert.equal(resp.items[0].jobs[0].machineType, 'mtd');
  assert.equal(resp.items[0].jobs[1].machineType, 'digital');
}

// 4. Lệnh chưa có mã khung: lên Lịch chụp, mỗi mùa một phiếu (345261 FW26 và SS27 không trùng mã phiếu).
{
  const { pendingRequests } = api.mapKhungCanChupToPrepRequests({
    ...base, items: [],
    chuaCoMaKhung: [
      job({ ref: '345261', model: '8927236', season: 'FW26', machine: 'B1', machineType: 'ban', print: 'ĐẦU GỐI PHẢI', printId: 10006 }),
      job({ ref: '345261', model: '8927236', season: 'SS27', machine: 'B1', machineType: 'ban', print: 'ĐẦU GỐI PHẢI', printId: 9614 }),
    ],
  } as any);
  const nf = pendingRequests.filter((r) => r.kehoachNoFrameCode);
  assert.equal(nf.length, 2);
  assert.notEqual(nf[0].id, nf[1].id);
}

// 4b. Chưa có khung cho công nghệ đang xếp nhưng đã có ở công nghệ khác (125452 OLAIAN: khung Bàn, lịch xếp Oval): ghi rõ khung đã có.
{
  const { pendingRequests } = api.mapKhungCanChupToPrepRequests({
    ...base, items: [], machines: { ban: 'Bàn', oval: 'Oval' },
    chuaCoMaKhung: [
      job({ ref: '125452', model: '8403240', season: 'SS27', machine: 'OV24', machineType: 'oval', print: 'OLAIAN', khungMayKhac: { ban: ['236B_G2_OL_SIZE XS-M', '236B_G2_OL_SIZE L-2XL'] } }),
      job({ ref: '125452', model: '8403240', season: 'SS27', machine: 'OV18', machineType: 'oval', print: '4.3MM', khungMayKhac: { ban: ['236B_G2_ND 4.3MM'], oval: ['KHONG_LAY'] } }),
      job({ ref: '343798', model: '8772939', season: 'SS27', machine: 'K3-04', machineType: 'k3', print: 'NABAIJI 13.5 CHÂN', khungMayKhac: {} }),
    ],
  } as any);
  const byRef = (ref: string) => pendingRequests.find((r) => r.styleCode === ref)!;
  assert.deepEqual(byRef('125452').kehoachOtherMachineFrames, ['Bàn: 236B_G2_OL_SIZE XS-M, 236B_G2_OL_SIZE L-2XL, 236B_G2_ND 4.3MM']);
  assert.equal(byRef('343798').kehoachOtherMachineFrames, undefined);
}

// 5. Hình in lẻ trái/phải lấy TLKT hình in chung; trái và phải cùng một bộ chỉ tính một lần (1 + 2 = 3 khung).
{
  const tl = (n: number) => ({ ban: { soKhung: n, khungChiTiet: [] } });
  const k = (print: string, soKhung?: ReturnType<typeof tl>) => ({ color: '8927236', season: 'FW26', print, soKhung });
  const resolved = api.resolveNoFrameCodeLabels(
    { kehoachSeason: 'FW26', selectedLayers: ['Màu 8927236 · ĐẦU GỐI TRÁI (chưa có TLKT) / ĐẦU GỐI PHẢI (chưa có TLKT) / SIZE QR (2 khung theo TLKT) · Không có mã khung'] },
    { items: [k('ĐẦU GỐI', tl(1)), k('ĐẦU GỐI PHẢI'), k('ĐẦU GỐI TRÁI'), k('SIZE QR', tl(2))] } as any,
    'ban'
  );
  assert.equal(resolved?.frames, 3);
  assert.match(resolved!.labels[0], /ĐẦU GỐI TRÁI \(1 khung theo TLKT hình in ĐẦU GỐI\)/);
}

// 6. Bộ khóa khung đổi hẳn: giữ số khung đã tích theo màu, tối đa bằng số khung mới.
{
  const done = api.remapCompletedFrames(
    ['a', 'b', 'c'], ['Màu 708 · x', 'Màu 708 · y', 'Màu 501 · z'], [0, 1],
    ['n1', 'n2'], ['Màu 708 · gộp', 'Màu 501 · gộp']
  );
  assert.deepEqual(done, [0]);
  assert.deepEqual(api.remapCompletedFrames(['a', 'b'], ['', ''], [1], ['b', 'z'], ['', '']), [0]);
}

// 7. Sheet Phòng Bảng: mã rút gọn chỉ nhận cùng khách; dòng không ghi màu tính cho màu của lệnh; MTĐ/Oval/Digital là một nhóm.
{
  const today = new Date().toISOString().slice(0, 10);
  const sheet = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 1, ref: '8105', customer: 'HADDAD', technology: 'OVAL DIGITAL',
    season: '', color: '', po: '', groupSize: '8-16A', frames: '6', detail: '', date: today, neededDate: '', shotDate: today, status: '', shotCompleted: true, ...o });
  const rows = st.pickScreenRowsForRef([sheet({}), sheet({ customer: 'KHÁC', row: 2 })] as any, 'LCB-TE8105', 'Haddad');
  assert.equal(rows.length, 1);
  assert.equal(st.colorShotFromPlan(rows, 'Digital', 'HBP', ['8A-16A']).status, 'done');
  assert.ok(st.sameTech('MTĐ', 'Oval'));
  assert.ok(!st.sameTech('Bàn', 'Oval'));
}

// 8. Gộp khi xung đột: máy B tích khung và lưu trước, máy A chỉ đổi cờ trễ trên cùng phiếu; cả hai thay đổi đều phải còn.
//    Đồng thời hai người sửa hai ngày khác nhau trong `days` cũng giữ đủ cả hai ngày.
{
  const { mergeStates } = await import('../src/utils/stateMerge');
  const base = {
    requests: [{ id: 'R1', completedFrameIndices: [] as number[], kehoachLate: false }],
    days: [
      { date: '2026-12-16', baseCapacity: 50, overtimeApproved: false },
      { date: '2026-12-17', baseCapacity: 50, overtimeApproved: false },
    ],
  };
  const remote = {
    requests: [{ id: 'R1', completedFrameIndices: [0], kehoachLate: false }],
    days: [
      { date: '2026-12-16', baseCapacity: 50, overtimeApproved: true },
      { date: '2026-12-17', baseCapacity: 50, overtimeApproved: false },
    ],
  };
  const local = {
    requests: [{ id: 'R1', completedFrameIndices: [] as number[], kehoachLate: true }],
    days: [
      { date: '2026-12-16', baseCapacity: 50, overtimeApproved: false },
      { date: '2026-12-17', baseCapacity: 60, overtimeApproved: false },
    ],
  };
  const merged = mergeStates(base, local, remote);
  assert.deepEqual(merged.requests, [{ id: 'R1', completedFrameIndices: [0], kehoachLate: true }]);
  assert.deepEqual(merged.days, [
    { date: '2026-12-16', baseCapacity: 50, overtimeApproved: true },
    { date: '2026-12-17', baseCapacity: 60, overtimeApproved: false },
  ]);
}

// 8b. Hai máy cùng ghi xác nhận chụp ngoài kế hoạch: giữ cả hai. Chỉ gửi phần thay đổi: server ghép ra đúng bản của máy gửi.
{
  const { mergeStates } = await import('../src/utils/stateMerge');
  const { diffState, applyStateDelta } = await import('../server/stateDelta.mjs');
  const merged = mergeStates({ extraShotConfirms: [] as { id: string }[] }, { extraShotConfirms: [{ id: 'a' }] }, { extraShotConfirms: [{ id: 'b' }] });
  assert.deepEqual(merged.extraShotConfirms.map((c) => c.id).sort(), ['a', 'b']);

  const before = {
    requests: [{ id: 'R1', n: 1 }, { id: 'R2', n: 2 }, { id: 'R3', n: 3 }], days: [{ date: '2026-12-26', ot: false }],
    dup: [{ id: 'X' }, { id: 'X' }], settings: { cap: 50 }, old: 1, logs: [{ id: 'L1' }],
  };
  const after = {
    requests: [{ id: 'R4', n: 4 }, { id: 'R3', n: 3 }, { id: 'R1', n: 9 }], days: [{ date: '2026-12-26', ot: true }, { date: '2026-12-27', ot: false }],
    dup: [{ id: 'X' }], settings: { cap: 60 }, logs: [], fresh: [{ id: 'N' }],
  };
  const delta = JSON.parse(JSON.stringify(diffState(before, after)));
  assert.deepEqual(delta.lists.requests.changed.map((r: { id: string }) => r.id), ['R4', 'R1']);
  assert.deepEqual(applyStateDelta(before, delta), after);
  assert.deepEqual(applyStateDelta(before, diffState(before, before)), before);
  assert.equal(applyStateDelta(null, delta), null);
  assert.equal(applyStateDelta({ ...before, requests: [] }, delta), null);
}

// 9. 12327 K3: tongSoKhung=1 nhưng API cũ gửi soKhungXeo=5 -> chuẩn hóa về 1 khung xéo; lệnh chưa có mã khung vẫn giữ soKhung=1.
{
  const resp = api.normalizeKhungCanChupTotals({
    ...base,
    items: [item({
      soKhung: 5, tongSoKhung: 1,
      prints: [{ printId: 4927, print: 'AW+ILP', ref: '12327', season: 'SS27', soKhung: 5, tongSoKhung: 1, soKhungXeo: 5, khungChiTiet: [
        row({ soLanIn: 1, soKhung: 1, nhomKhung: '1/1', tongSoKhungNhom: 1 }),
        row({ codeMuc: 'CHỐNG NHIỄM ĐEN', soLanIn: 1, soKhung: 1, nhomKhung: '1/1', tongSoKhungNhom: 1 }),
        row({ codeMuc: 'MÀU WHITE', soLanIn: 3, soKhung: 3, nhomKhung: '1/1', tongSoKhungNhom: 1 }),
      ] }],
      jobs: [],
    })],
    chuaCoMaKhung: [job({ ref: '12327', model: '501', print: 'AW+ILP', soKhung: 5, tongSoKhung: 1 })],
  } as any);
  assert.equal(resp.items[0].prints[0].soKhungXeo, 1);
  const assignments = api.getKehoachScheduledAssignments(resp);
  assert.equal(assignments[0].soKhung, 1);
}

// 10. 12328 K3-02 ngày 17/12: lệnh không có nhóm size, API gắn 2 bộ khung theo size -> vẫn lên lịch máy, không gắn khung, phiếu chụp như khi bỏ lệnh.
{
  const amb = job({ source: 'chot', day: '2026-12-17', machine: 'K3-02', ref: '12328', model: '508', khungUngVien: ['S75', 'S100'] });
  const resp = { ...base, items: ['S75', 'S100'].map((khung) => item({ khung, theoNhomSize: true, jobs: [amb] })) } as any;
  const assignments = api.getKehoachScheduledAssignments(resp);
  assert.equal(assignments.length, 1);
  assert.deepEqual([assignments[0].machine, assignments[0].frameCode, assignments[0].models?.[0].model], ['K3-02', null, '508']);
  assert.deepEqual(api.mapKhungCanChupToPrepRequests(resp), api.mapKhungCanChupToPrepRequests(api.dropAmbiguousSizeJobs(resp)));
  assert.ok(api.mapKhungCanChupToPrepRequests(resp).pendingRequests.every((r) => !r.kehoachColorDays?.['508']));
}

// 11. 12557 K3 xếp ngày 14/12, kế hoạch chạy 14, 16, 17/12: liệt kê (và đếm) ở 17/12; phiếu tồn chỉ nằm trong menu Tồn chưa chụp.
{
  const resp = { ...base, from: '2026-12-14', items: [item({ khung: '131K_DB2C_AW+ILP', jobs: ['2026-12-14', '2026-12-16', '2026-12-17'].map((day) => job({ source: 'chot', day })) })] } as any;
  const assignments = api.getKehoachScheduledAssignments(resp);
  const req = { id: assignments[0].requestId!, styleCode: '12557', machine: 'K3 (K3-02)', status: 'DA_XEP', plannedDate: '2026-12-14', neededDate: '2026-12-14' };
  const days = api.kehoachRequestDays(assignments, req);
  assert.deepEqual([...new Set(days)].sort(), ['2026-12-14', '2026-12-16', '2026-12-17']);
  assert.ok(api.isRequestListedOnDay(req, '2026-12-17', days));
  assert.ok(!api.isRequestListedOnDay(req, '2026-12-15', days));
  assert.ok(!api.isRequestListedOnDay({ ...req, status: 'CHO_XEP' }, '2026-12-17', days));
  assert.ok(!api.isRequestListedOnDay({ ...req, kehoachLate: true }, '2026-12-17', days));
}


// 12. Kho chứa khung: từ 01/01/2027, giữ 6 tháng gần nhất, bản không đọc được ngày vẫn giữ.
{
  const ds = await import('../src/utils/demandScope');
  assert.equal(ds.stampIsoDate('05/12/2026 08:30'), '2026-12-05');
  // Bản cũ ghi "dd/mm hh:mm" không có năm: lấy năm hôm nay, ngày sau hôm nay thì là năm trước.
  assert.equal(ds.stampIsoDate('10/12 08:23', '2026-12-22'), '2026-12-10');
  assert.equal(ds.stampIsoDate('23/12 08:23', '2026-12-22'), '2025-12-23');
  // Mốc không năm là dữ liệu cũ: sang 2027 vẫn đọc ra năm cũ, không quay lại kho.
  assert.equal(ds.stampIsoDate('15/03 09:00', '2027-03-20'), '2026-03-15');
  assert.equal(ds.stampIsoDate('28/12 09:00', '2027-06-01'), '2026-12-28');
  assert.equal(ds.frameWarehouseCutoff('2027-01-02'), '2027-01-01');
  assert.deepEqual(ds.pruneFrameWarehouse([{ verifiedAt: '10/12 08:23' }, { verifiedAt: '31/12/2026 23:00' }, { verifiedAt: '01/01/2027 07:00' }], '2027-01-02').map((v) => v.verifiedAt), ['01/01/2027 07:00']);
  assert.equal(ds.frameWarehouseCutoff('2027-08-17'), '2027-02-17');
  const kept = ds.pruneFrameWarehouse(
    [{ verifiedAt: '16/02/2027' }, { verifiedAt: '17/02/2027 07:00' }, { verifiedAt: '2027-08-01' }, { verifiedAt: 'Đã chụp trước' }],
    '2027-08-17'
  ).map((v) => v.verifiedAt);
  assert.deepEqual(kept, ['17/02/2027 07:00', '2027-08-01', 'Đã chụp trước']);
}

// 13. Mã khung theo lịch: tách đã chốt và chưa chốt, không cộng trùng hình in, 00:00-05:59 là cuối ngày sản xuất.
{
  const lich = (o: Record<string, unknown>) => job({ jobId: 'A', day: '2026-12-19', start: '22:42', pcs: 100, ...o });
  const resp = {
    ...base,
    items: [
      item({ khung: 'DEM', jobs: [lich({ start: '01:00' })] }),
      item({ khung: 'TOI', jobs: [lich({ jobId: 'B', day: '2026-12-21', machine: 'K3-02', pcs: 50 }), lich({ printId: 1 }), lich({ printId: 2 })] }),
      item({ khung: 'CHOT', jobs: [lich({ source: 'chot' }), lich({ source: 'book' })] }),
    ],
    chuaCoMaKhung: [lich({ ref: '347054' }), lich({ ref: '347054' }), lich({ ref: '999', source: 'book' })],
  } as any;
  const { frames, refsWithoutCode } = api.getPlannedFrames(resp, 'lich');
  assert.deepEqual(frames.map((f) => f.frameCode), ['TOI', 'DEM']);
  assert.equal(frames[0].pcs, 150);
  assert.deepEqual(frames[0].machines, ['K3-01', 'K3-02']);
  assert.equal(frames[0].first.day, '2026-12-19');
  assert.deepEqual(refsWithoutCode, ['347054']);
  assert.deepEqual(api.getPlannedFrames(resp, 'chot').frames.map((f) => f.frameCode), ['CHOT']);
  const scheduled = api.getKehoachScheduledAssignments({ ...resp, items: [item({ khung: 'C', jobs: [lich({ source: 'chot', day: '2026-12-18' }), lich({})] })] } as any);
  assert.deepEqual(scheduled.filter((a) => a.ref === '12557').map((a) => [a.day, Boolean(a.chot)]), [['2026-12-18', true], ['2026-12-19', false]]);
}

// 14. Mã khung chưa chốt: file Phòng Bảng tô xanh thì tự xác nhận đã chụp, chưa xanh / khác công nghệ / lần chụp quá cũ thì không.
{
  const tick = await import('../src/utils/screenRoomTick');
  const { TODAY, addIsoDays } = await import('../src/data/seedData');
  const day = addIsoDays(TODAY, 5);
  const resp = { ...base, from: TODAY, to: addIsoDays(TODAY, 13), today: TODAY, items: [item({
    firstNeeded: day,
    prints: [{ printId: 4948, print: 'AW+ILP', ref: '12557', season: 'SS27', soKhung: 1, khungChiTiet: [row({})] }],
    jobs: [job({ jobId: 'A', day })],
  })] } as any;
  const [frame] = api.getPlannedFrames(resp, 'lich').frames;
  const sheetRow = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', ref: '12557', customer: 'ARENA', technology: 'K3', color: '708', groupSize: '', detail: '', frames: '1', date: TODAY, neededDate: '', shotDate: TODAY, shotCompleted: true, ...o });
  const state = (rows: unknown[], requests: unknown[] = []) =>
    tick.plannedFrameState(frame, tick.getPlannedRequestProgress(resp, requests as any, rows as any, addIsoDays(TODAY, -60))).state;
  assert.equal(state([]), 'chua');
  assert.equal(state([sheetRow({})]), 'dat');
  assert.equal(state([sheetRow({ shotCompleted: false })]), 'chua');
  assert.equal(state([sheetRow({ technology: 'BTĐ' })]), 'chua');
  assert.equal(state([sheetRow({ date: addIsoDays(TODAY, -40) })]), 'chua');
  const [req] = api.mapKhungCanChupToPrepRequests(resp).pendingRequests;
  assert.equal(state([sheetRow({})], [{ ...req, screenTickManual: true }]), 'chua');
  assert.equal(state([], [{ ...req, status: 'DA_XONG' }]), 'dat');
}

// 15. File Phòng Bảng: chỉ đọc sheet NANG-LUC-CHUP-BANG, sheet khác đổi cột không làm hỏng đồng bộ, cột size đổi đuôi vẫn nhận.
{
  const xlsx = await import('xlsx');
  const X = ((xlsx as any).default ?? xlsx) as typeof import('xlsx');
  const { parseScreenRoomWorkbookData } = await import('../server/screenRoomWorkbook.mjs');
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([
    ['NGÀY CHỤP', 'KHÁCH HÀNG', 'MÃ HÀNG', 'MÀU VẢI', 'GROUP SIZE / CHI TIẾT', 'SỐ KHUNG', 'CÔNG NGHỆ', 'NGÀY CẦN'],
    ['2026-12-18', 'ARENA', '12557', '708', 'SIZE 8-16A', '1', 'K3', '2026-12-19'],
    ['30/12 + 2/1', 'ARENA', '8136', '', '', '21', 'K3', ''],
    ['3-Mar', 'ARENA', '12331', '', '', '6', 'K3', ''],
  ]), 'NANG-LUC-CHUP-BANG');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['MA HANG'], ['999']]), 'CANG_THEO_MA_HANG');
  const rows = parseScreenRoomWorkbookData(X, X.write(wb, { type: 'buffer', bookType: 'xlsx' }), 'buffer');
  assert.deepEqual(rows.map((r) => [r.ref, r.groupSize, r.date]), [['12557', 'SIZE 8-16A', '2026-12-18'], ['8136', '', '2027-01-02'], ['12331', '', '3-Mar']]);
}

// Chỉ xanh đậm 00B050 là đã chụp; xanh nhạt là màu phân ngày của lịch (12349 ngày 30/12). Soát lại phiếu do file tự đóng.
{
  const { default: Xs, ...rest } = await import('xlsx') as any;
  const X = Xs ?? rest;
  const { parseScreenRoomWorkbookData } = await import('../server/screenRoomWorkbook.mjs');
  const fill = (rgb: string) => ({ A2: { t: 's', v: '2026-12-30', s: { patternType: 'solid', fgColor: { rgb } } }, C2: { t: 's', v: '12349', s: { patternType: 'solid', fgColor: { rgb } } } });
  const heads = ['NGÀY CHỤP', 'KHÁCH HÀNG', 'MÃ HÀNG', 'SỐ KHUNG', 'CÔNG NGHỆ', 'NGÀY CẦN'];
  const parse = (rgb: string) => parseScreenRoomWorkbookData({ utils: X.utils, read: () => ({ Sheets: { 'NANG-LUC-CHUP-BANG': { ...X.utils.aoa_to_sheet([heads]), ...fill(rgb), '!ref': 'A1:F2' } } }) } as any, null as any)[0].shotCompleted;
  assert.deepEqual(['00B050', 'FF00B050', '92D050', 'A9D18E', 'FFFF00'].map(parse), [true, true, undefined, undefined, undefined]);

  const t = await import('../src/utils/screenRoomTick');
  const { addIsoDays, formatVnDateFull, TODAY } = await import('../src/data/seedData');
  const day = (n: number) => addIsoDays(TODAY, n);
  const row = (o = {}) => ({ sheet: 'NANG-LUC-CHUP-BANG', ref: '347516', customer: '', technology: 'OVAL', color: '', groupSize: '', note: '', frames: '4', date: day(-1), shotDate: day(-1), shotCompleted: true, ...o }) as any;
  const old = row({ ref: 'CU', date: '2026-05-01' });
  const closed = (o = {}) => ({ id: 'KCC-REQ:x', styleCode: '347516', customer: 'DECATHLON', machine: 'Oval (OV18)', groupSize: 'OV1', neededDate: TODAY, plannedDate: TODAY, status: 'DA_XONG', framesCount: 11,
    selectedLayers: Array.from({ length: 11 }, (_, i) => `Màu 8927301 · ${i}`), completedFrameIndices: Array.from({ length: 11 }, (_, i) => i),
    completedAt: `${formatVnDateFull(TODAY)} 09:34`, completedBy: 'Phòng Bảng (tô xanh màu 8927301 trong file)', ...o }) as any;
  const review = (r: any, rows: any[]) => t.reviewFileShots([r], rows, '2026-04-01')[0];
  const support = [old, row({ note: 'HỖ TRỢ', frames: '2' }), row({ note: 'HỖ TRỢ' })];
  const opened = review(closed(), support);
  assert.deepEqual([opened.status, opened.completedFrameIndices, opened.completedAt, opened.screenTickManual], ['DA_XEP', [], undefined, undefined]);
  assert.equal(review(opened, support), opened);
  // Đủ khung: giữ, giờ xong là ngày trong file; chạy lại không đổi. Thêm dòng chưa xanh sau đó hay lịch dời ngày vẫn giữ.
  const enough = [old, row({ frames: '11' })];
  const kept = review(closed(), enough);
  assert.deepEqual([kept.status, kept.completedAt], ['DA_XONG', formatVnDateFull(day(-1))]);
  assert.equal(review(kept, enough), kept);
  assert.equal(review({ ...kept, neededDate: day(60) }, [...enough, row({ shotCompleted: false, color: '8927301' })]).status, 'DA_XONG');
  // Người bấm, API xác nhận, đã sửa tay, hoặc file chưa có dòng cũ: không đụng.
  for (const o of [{ completedBy: 'Phòng Bảng' }, { completedBy: 'API Kế hoạch (Đạt)' }, { screenTickManual: true }]) { const r = closed(o); assert.equal(review(r, support), r); }
  const fresh = closed(); assert.equal(review(fresh, support.slice(1)), fresh);
  // Size: dòng xanh của size khác không giữ được phiếu.
  const s = closed({ groupSize: '72M_G2_SIZE S', framesCount: 4, selectedLayers: ['1', '2', '3', '4'], completedBy: 'Phòng Bảng (tô xanh size S trong file)' });
  assert.equal(review(s, [old, row({ groupSize: 'M-L', frames: '6' })]).status, 'DA_XEP');
  assert.equal(review(s, [old, row({ groupSize: 'S', frames: '4' })]).status, 'DA_XONG');
  const part = closed({ status: 'DA_XEP', completedFrameIndices: [0, 1], completedAt: undefined, completedBy: undefined, partialNote: 'Đã chụp theo file Phòng Bảng: màu 8927301', partialUpdatedAt: `${formatVnDateFull(TODAY)} 09:34` });
  assert.deepEqual([review(part, support).completedFrameIndices, review(part, support).partialNote], [[], undefined]);

  // Dòng hỗ trợ là báo khung gấp: hiện riêng dù mã có trong kế hoạch, trừ khi phiếu khẩn trên app đã xong ngày đó.
  const shots = (reqs: any[], split?: boolean) => t.shotsNotInPlan([...support, row({ frames: '11' })], reqs, day(-1), [], split).map((x) => [x.kind, x.frames, x.id.endsWith('|hotro')]);
  assert.deepEqual(shots([opened], true), [['SUPPORT', 6, true]]);
  assert.deepEqual(shots([opened]), []);
  assert.deepEqual(shots([opened, closed({ type: 'AD_HOC', completedAt: formatVnDateFull(day(-1)) })], true), []);
}

// 13. Dữ liệu chung: phiếu xong/hủy và lệnh cũ hơn 6 tháng bị bỏ; giữ phiếu mở, lệnh gốc của nó và lệnh còn khung đủ trong kho.
{
  const ds = await import('../src/utils/demandScope');
  const reqs = [
    { id: 'old-done', status: 'DA_XONG', plannedDate: '2026-06-01', neededDate: '2026-06-01', demandOrderId: 'D-old' },
    { id: 'old-cancel', status: 'CHO_XEP', orderCancelled: true, neededDate: '2026-05-01' },
    { id: 'old-open', status: 'CHO_XEP', neededDate: '2026-05-01', demandOrderId: 'D-open' },
    { id: 'new-done', status: 'DA_XONG', neededDate: '2026-12-01' },
    { id: 'no-date', status: 'DA_XONG', neededDate: '' },
  ];
  const dems = [{ id: 'D-old', neededDate: '2026-06-01', groupSizes: [{ inspectionStatus: 'CHUA_KIEM' }] }, { id: 'D-open', productionDate: '2026-05-01' }, { id: 'D-stock', productionDate: '2026-05-01', groupSizes: [{ inspectionStatus: 'DU_KHUNG' }] }, { id: 'D-new', neededDate: '2026-12-20' }, { id: 'D-none' }];
  const kept = ds.pruneOldRecords(reqs, dems, '2026-12-22');
  assert.deepEqual(kept.requests.map((r) => r.id), ['old-open', 'new-done', 'no-date']);
  assert.deepEqual(kept.demands.map((d) => d.id), ['D-open', 'D-stock', 'D-new', 'D-none']);
}

{
  // Một nguồn "đã chụp": ô tích theo mã khung trên phiếu, đọc qua frameShotSummary.
  const shot = await import('../src/utils/shotStatus');
  const req = (o: Record<string, unknown>) => ({
    id: 'R1', styleCode: '12557', machine: 'K3-01', status: 'DA_XEP', framesCount: 3,
    selectedLayers: ['A', 'B', 'C'], frameApprovalKeys: ['K1', 'K2', 'K3'], completedFrameIndices: [] as number[], ...o,
  }) as any;
  assert.equal(shot.frameShotSummary([], '12557', 'K3').status, 'unknown');
  assert.deepEqual(shot.frameShotSummary([req({ completedFrameIndices: [0, 1] })], '12557', 'K3'),
    { status: 'missing', planned: 3, shot: 2, missing: ['C'], extra: [], dropped: [] });
  assert.equal(shot.frameShotSummary([req({ status: 'DA_XONG' })], '12557', 'K3').status, 'done');
  assert.equal(shot.frameShotSummary([req({ status: 'DA_XONG' }), req({ id: 'R2', orderCancelled: true })], '12557', 'K3').planned, 3);
  assert.equal(shot.frameShotSummary([req({ machine: 'MTĐ-02', status: 'DA_XONG' })], '12557', 'K3').status, 'unknown');
  assert.equal(shot.frameShotSummary([req({ machine: 'MTĐ-02', status: 'DA_XONG' })], '12557', 'OVAL').status, 'done');
  const extra = { code: '131K_X', note: 'chụp thêm', by: 'PB', at: '22/12/2026 09:00' };
  const s = shot.frameShotSummary([req({ status: 'DA_XONG', extraShotFrames: [extra], droppedShotKeys: ['K9'] })], '12557', 'K3');
  assert.deepEqual([s.extra, s.dropped], [[extra], ['K9']]);
  // Kế hoạch bỏ khung K2 sau khi đã chụp K1, K2
  const prevReq = req({ completedFrameIndices: [0, 1] });
  const nextReq = req({ selectedLayers: ['A', 'C'], frameApprovalKeys: ['K1', 'K3'], framesCount: 2, completedFrameIndices: undefined });
  const merged = api.mergeKehoachRequestProgress(nextReq, prevReq);
  assert.deepEqual(merged.completedFrameIndices, [0]);
  assert.deepEqual(merged.droppedShotKeys, ['K2']);
  const keep = api.mergeKehoachRequestProgress(req({}), req({ extraShotFrames: [extra] }));
  assert.deepEqual(keep.extraShotFrames, [extra]);
  assert.equal(api.mergeKehoachRequestProgress(req({}), req({ completedFrameIndices: [0] })).droppedShotKeys, undefined);
  // Đã bỏ tích tay: tự tích theo file Phòng Bảng không tích lại
  const tick = await import('../src/utils/screenRoomTick');
  const manual = req({ screenTickManual: true, completedFrameIndices: [0], selectedLayers: ['708', '550', '509'] });
  const green = new Map([['12557', ['708', '550', '509'].map((color, i) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: i + 2, ref: '12557', customer: '', technology: 'K3', season: '', color, po: '', groupSize: '', frames: '1', detail: '', date: '2026-12-20', neededDate: '', shotDate: '2026-12-20', status: '', shotCompleted: true }))]]);
  const ticked = tick.tickRequestByScreenColors(manual, green as any, '2026-04-01', '22/12/2026 09:00');
  assert.equal(ticked?.changed, false);
  assert.deepEqual(ticked?.req.completedFrameIndices, [0]);
  // Có danh sách phiếu của dòng lịch: phiếu cũ cùng mã hàng không kéo trạng thái
  const stale = req({ id: 'OLD' });
  assert.equal(shot.frameShotSummary([stale, req({ status: 'DA_XONG' })], '12557', 'K3', new Set(['R1'])).status, 'done');
  assert.equal(shot.frameShotSummary([stale, req({ status: 'DA_XONG' })], '12557', 'K3', new Set(['NONE'])).status, 'missing');
  // Phiếu đã xong mà Kế hoạch đổi mã khung: mở lại và giữ khóa đã chụp bị bỏ
  const doneSwap = api.mergeKehoachRequestProgress(req({ selectedLayers: ['A', 'B', 'D'], frameApprovalKeys: ['K1', 'K2', 'K4'] }), req({ status: 'DA_XONG' }));
  assert.equal(doneSwap.status, 'CHO_XEP');
  assert.deepEqual(doneSwap.frameApprovalKeys, ['K1', 'K2', 'K4']);
  assert.deepEqual(doneSwap.completedFrameIndices, [0, 1]);
  assert.deepEqual(doneSwap.droppedShotKeys, ['K3']);
  // Chỉ đổi số khung, cùng mã: vẫn giữ Đã xong
  assert.equal(api.mergeKehoachRequestProgress(req({ framesCount: 5 }), req({ status: 'DA_XONG' })).status, 'DA_XONG');
  // Bản cũ bị nhân trùng theo màu (khóa P<id>|): không báo nhầm là Kế hoạch bỏ khung
  const dup = api.mergeKehoachRequestProgress(
    req({ framesCount: 2, selectedLayers: ['A', 'B'], frameApprovalKeys: ['K1', 'K2'] }),
    req({ status: 'DA_XONG', framesCount: 4, selectedLayers: ['A', 'B', 'A', 'B'], frameApprovalKeys: ['K1', 'K2', 'P5|K1', 'P5|K2'] }));
  assert.equal(dup.droppedShotKeys, undefined);
  // Kho chứa khung: chỉ ghi từ phiếu đã xong, bỏ phiếu hủy
  const recs = shot.shotRecordsFromRequests([req({ status: 'DA_XONG', groupSize: 'G1' }), req({ id: 'R2', groupSize: 'G2' }), req({ id: 'R3', status: 'DA_XONG', orderCancelled: true, groupSize: 'G3' })], '22/12/2026 09:00', 'PB');
  assert.deepEqual(recs.map((r) => r.groupSize), ['G1']);
  assert.deepEqual(recs[0], { styleCode: '12557', machine: 'K3-01', groupSize: 'G1', verifiedAt: '22/12/2026 09:00', verifiedBy: 'PB', source: 'SHOT' });
}

// 16. Việc phát sinh: đếm như cũ, đúng thứ tự; mỗi mã có nhãn, máy, ngày cần; tóm tắt theo hôm nay.
{
  const { workIncidents } = await import('../src/utils/workIncidents');
  const req = (o: Record<string, unknown>) => ({ styleCode: 'X', customer: 'ARENA', machine: 'K3-03', framesCount: 2, status: 'CHO_XEP', type: 'SAN_XUAT', neededDate: '2026-12-22', ...o }) as any;
  const out = workIncidents(
    [
      req({ id: 'a', styleCode: 'A1', type: 'AD_HOC', adHocReason: 'Khung rách lưới', neededDate: '2026-12-23' }),
      req({ id: 'b', type: 'AD_HOC', status: 'DA_XONG' }),
      req({ id: 'c', type: 'AD_HOC', orderCancelled: true }),
      req({ id: 'd', styleCode: 'M1', type: 'MAU', neededDate: '2026-12-24', kehoachSeason: 'SS27', customer: 'ARENA · SS27' }),
      req({ id: 'e', type: 'MAU', status: 'DA_XONG' }),
      req({ id: 'f', styleCode: 'U1', urgent: true, status: 'DA_XEP', kehoachLate: true, neededDate: '2026-12-21' }),
      req({ id: 'g', styleCode: 'M2', type: 'MAU', neededDate: '2026-12-29' }),
      // Cùng mã, máy khác: gộp một dòng; khách đã kèm mùa thì không ghi mùa lần nữa.
      req({ id: 'h', styleCode: 'U1', urgent: true, status: 'DA_XEP', machine: 'K3-04', neededDate: '2026-12-22', kehoachSeason: 'SS27' }),
      req({ id: 'i', styleCode: 'U1', urgent: true, status: 'DA_XEP', kehoachLate: true, neededDate: '2026-12-21', kehoachSeason: 'SS27' }),
    ],
    [{ id: 'x', styleCode: 'Z', status: 'CHO_DUYET_NG', framesCount: 3 }, { id: 'y', styleCode: 'Z', status: 'DA_HUY' }] as any,
    '2026-12-22',
  );
  assert.deepEqual(out.map((b) => b.id), ['urgent', 'sample', 'dispose']);
  assert.deepEqual(out.map((b) => b.items.length), [2, 2, 1]);
  assert.deepEqual(out.map((b) => b.tab), ['schedule', 'schedule', 'disposal']);
  const [urgent, sample, dispose] = out;
  // Đột xuất / hỗ trợ trước, rồi kế hoạch; cùng loại thì mã tồn lên đầu
  assert.deepEqual(urgent.items.map((i) => i.code), ['A1', 'U1']);
  assert.deepEqual(urgent.items[1].tags, ['TON', 'KHAN', 'SX']);
  assert.deepEqual(urgent.items[0].tags, ['DOT_XUAT']);
  assert.equal(urgent.items[0].meta, 'ARENA · K3-03 · Khung rách lưới');
  assert.equal(urgent.items[1].late, true);
  assert.equal(urgent.items[1].frames, 6); // 3 phiếu × 2 khung
  assert.equal(urgent.items[1].meta, 'ARENA · SS27 · K3-03, K3-04');
  assert.equal(urgent.items[1].due, '2026-12-21');
  assert.equal(urgent.frames, 8);
  assert.deepEqual(urgent.summary, ['1 tồn ngày trước', '1 đột xuất']);
  assert.equal(sample.items[0].meta, 'ARENA · SS27 · K3-03');
  assert.deepEqual(sample.summary, ['1 cần trong 2 ngày']);
  assert.equal(dispose.items[0].frames, 3);
}

// 17. Ngày mở mặc định của Kế hoạch chụp.
{
  const { initialScheduleDay } = await import('../src/utils/scheduleDay');
  const week = ['2026-12-21', '2026-12-22', '2026-12-23'];
  assert.equal(initialScheduleDay(null, week, '2026-12-22'), '2026-12-22');
  assert.equal(initialScheduleDay(null, week, '2026-12-27'), 'WEEK'); // hôm nay không có trên dải
  assert.equal(initialScheduleDay('WEEK', week, '2026-12-22'), 'WEEK');
  assert.equal(initialScheduleDay('2026-12-23', week, '2026-12-22'), '2026-12-23');
  assert.equal(initialScheduleDay('2026-11-01', week, '2026-12-22'), '2026-12-22'); // ngày lạ thì về hôm nay
}

// 18. Bỏ tab Việc tuần này: quyền cũ có 'week' chuyển thành 'schedule'.
{
  const { resolvePermissions, getPermissions, NAV_TABS } = await import('../src/auth/permissions');
  assert.ok(!(NAV_TABS as string[]).includes('week'));
  const onlyWeek = resolvePermissions('CANH_KHUNG_LEAD', { baseRev: 3, allowedTabs: ['week'] } as any);
  assert.deepEqual(onlyWeek.allowedTabs, ['schedule']);
  assert.equal(onlyWeek.defaultTab, 'schedule');
  const both = resolvePermissions('PLANNER', { baseRev: 3, allowedTabs: ['dashboard', 'week', 'schedule'] } as any);
  assert.deepEqual(both.allowedTabs, ['dashboard', 'schedule']); // không trùng 'schedule'
  const veryOld = resolvePermissions('PLANNER', { allowedTabs: ['dashboard'] } as any); // trước rev 2: chưa có tab tuần
  assert.deepEqual(veryOld.allowedTabs, ['dashboard', 'schedule']);
  assert.equal(getPermissions('CANH_KHUNG_LEAD').defaultTab, 'schedule');
}

// 19. Nút dưới danh sách: ô ở Kế hoạch chụp mở rộng tại chỗ khi quá 10 mục; ô hủy khung chuyển trang nếu được vào.
{
  const { incidentMoreAction } = await import('../src/utils/workIncidents');
  const block = (tab: 'schedule' | 'disposal', n: number) => ({ id: 'urgent', title: 'x', tab, items: Array.from({ length: n }, (_, i) => ({ id: `m${i}` })) }) as any;
  assert.equal(incidentMoreAction(block('schedule', 14), true), 'expand');
  assert.equal(incidentMoreAction(block('schedule', 10), true), null);
  assert.equal(incidentMoreAction(block('disposal', 3), true), 'navigate');
  assert.equal(incidentMoreAction(block('disposal', 3), false), null);
}

// 20. Mã tô xanh trong file Phòng Bảng mà không có trong kế hoạch tuần này: liệt kê riêng, gộp theo mã + công nghệ,
// kê từng dòng (màu, nhóm size, số khung, ghi chú) và tổng số khung như mã bình thường.
{
  const { shotsNotInPlan } = await import('../src/utils/screenRoomTick');
  const g = (o: Record<string, unknown>) => ({
    sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: 'ARENA', technology: 'K3', season: 'SS27', color: 'Đỏ', po: 'PO1',
    groupSize: 'S-M', frames: '2', detail: '', date: '2026-12-22', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o,
  }) as any;
  const req = (styleCode: string, plannedDate: string, extra: Record<string, unknown> = {}) => ({ styleCode, plannedDate, neededDate: plannedDate, ...extra }) as any;
  const rows = [
    g({ ref: '125452', color: 'Đỏ' }),                 // có trong kế hoạch tuần
    g({ ref: 'LCB-TE8105' }),                          // kế hoạch ghi mã đầy đủ, file ghi rút gọn ở dòng sau
    g({ ref: '8105' }),
    g({ ref: '999001', color: 'Đỏ', row: 5, frames: '3', note: 'Chụp lại', team: 'THU', priority: 'ƯU TIÊN 5' }),
    g({ ref: '999001', color: 'Xanh', row: 6, frames: '19', groupSize: '8-10A RIÊNG' }),
    g({ ref: '999001', technology: 'Bàn', color: 'Đen', row: 7, frames: '' }), // khác công nghệ: dòng riêng; không ghi số khung
    g({ ref: '777777', date: '2026-12-21' }),          // khác ngày: bỏ
    g({ ref: '555555', shotCompleted: false }),        // chưa tô xanh: bỏ
    g({ ref: '333333' }),                              // chỉ có ở tuần trước: vẫn báo
    g({ ref: '444444' }),                              // phiếu hủy: vẫn báo
  ];
  const requests = [
    req('125452', '2026-12-26'), req('LCB-TE8105', '2026-12-23'),
    req('333333', '2026-12-15'), req('444444', '2026-12-23', { orderCancelled: true }),
  ];
  const out = shotsNotInPlan(rows, requests, '2026-12-22');
  assert.deepEqual(out.map((o) => `${o.ref}|${o.technology}|${o.frames}`), ['333333|K3|2', '444444|K3|2', '999001|Bàn|0', '999001|K3|22']);
  const k3 = out[3];
  assert.equal(k3.date, '2026-12-22');
  assert.deepEqual(k3.lines.map((l) => [l.color, l.groupSize, l.frames, l.note ?? '', l.priority ?? '', l.team ?? '']), [
    ['Đỏ', 'S-M', 3, 'Chụp lại', 'ƯU TIÊN 5', 'THU'],
    ['Xanh', '8-10A RIÊNG', 19, '', '', ''],
  ]);
  assert.equal(out[0].customer, 'ARENA');
  assert.equal(out[0].season, 'SS27');
  // Mã có trên lịch API nhưng đã chụp xong (API không tạo phiếu chờ): vẫn là trong kế hoạch, ví dụ 309514 ngày 22/12.
  const withShot = [...rows, g({ ref: '309514', row: 9 })];
  assert.ok(shotsNotInPlan(withShot, requests, '2026-12-22').some((o) => o.ref === '309514'));
  const schedule = [{ ref: '309514', day: '2026-12-22' }, { ref: '999001', day: '2026-12-14' }] as any; // 999001 chỉ có tuần trước
  const withSchedule = shotsNotInPlan(withShot, requests, '2026-12-22', schedule);
  // Có trên lịch nhưng không có phiếu (API đã báo đủ khung): vẫn liệt kê, loại "chụp thêm".
  assert.equal(withSchedule.find((o) => o.ref === '309514')?.kind, 'EXTRA');
  assert.equal(withSchedule.find((o) => o.ref === '999001')?.kind, 'NOT_IN_PLAN');
  assert.equal(withSchedule.find((o) => o.ref === '309514')?.id, '2026-12-22|309514|K3');
  // Mã có phiếu trong tuần (đã hiện ở danh sách chính / Đã chụp hôm nay): không liệt kê.
  assert.ok(!withSchedule.some((o) => o.ref === '125452'));
}

// 21. Tự xác nhận đã chụp (ô tô xanh Phòng Bảng) cho khung chụp ngoài kế hoạch / chụp thêm: ghi một lần, giữ 180 ngày.
{
  const { confirmExtraShot } = await import('../src/utils/screenRoomTick');
  const item = { id: '2026-12-22|309514|OVAL', ref: '309514', technology: 'OVAL', frames: 1, kind: 'EXTRA', date: '2026-12-22' } as any;
  const old = { id: '2026-05-01|1|K3', day: '2026-05-01', ref: '1', technology: 'K3', frames: 1, kind: 'EXTRA', confirmedAt: 'x', confirmedBy: 'y' } as any;
  const once = confirmExtraShot([old], item, 'Tổ trưởng PB', '22/12/2026 10:00', '2026-12-22');
  assert.deepEqual(once.map((c) => c.id), ['2026-12-22|309514|OVAL']); // bản 01/05 quá 180 ngày: bỏ
  assert.deepEqual(once[0], { id: '2026-12-22|309514|OVAL', day: '2026-12-22', ref: '309514', technology: 'OVAL', frames: 1, kind: 'EXTRA', confirmedAt: '22/12/2026 10:00', confirmedBy: 'Tổ trưởng PB' });
  assert.equal(confirmExtraShot(once, item, 'Khác', 'sau', '2026-12-22'), once); // đã xác nhận: giữ nguyên người và giờ đầu
}

// Ghi chú mã đã chụp ngoài kế hoạch: nhận đúng phiếu ngoài kế hoạch, sửa thì thay bản cũ, hai máy ghi cùng lúc giữ cả hai.
{
  const { offPlanInfo, offPlanNoteProblem, saveOffPlanNotes } = await import('../src/utils/offPlanNotes');
  const { mergeStates } = await import('../src/utils/stateMerge');
  const r = (o: Record<string, unknown>) => ({ id: 'R', type: 'SAN_XUAT', ...o }) as any;
  assert.equal(offPlanInfo(r({})), null);
  assert.equal(offPlanInfo(r({ type: 'AD_HOC', adHocReason: 'Rách lưới', note: 'máy 2' }))?.note, 'Rách lưới. máy 2');
  assert.ok(offPlanInfo(r({ kehoachGone: true })));
  assert.equal(offPlanInfo(r({ extraShotFrames: [{ code: 'K1', note: 'thay khung' }, { code: 'K2', note: '' }] }))?.note, '', 'còn khung chưa ghi chú');

  const n = (id: string, day: string, reason = 'Làm gấp') => ({ id, day, reason, by: 'A', at: '' });
  const list = saveOffPlanNotes([n('cu', '2026-01-01'), n('a', '2026-12-25')], [n('a', '2026-12-26', 'Hỗ trợ')], '2026-12-26');
  assert.deepEqual(list.map((x) => [x.id, x.reason]), [['a', 'Hỗ trợ']]);
  const merged = mergeStates({ offPlanNotes: [] as typeof list }, { offPlanNotes: [n('a', '2026-12-26')] }, { offPlanNotes: [n('b', '2026-12-26')] });
  assert.equal(merged.offPlanNotes.length, 2);
  assert.ok(offPlanNoteProblem('', 'x'));
  assert.ok(offPlanNoteProblem('Khác', ' '));
  assert.equal(offPlanNoteProblem('Làm gấp', ''), null);
}

// 22. Đối chiếu chụp theo kế hoạch và phát sinh: mã trùng kế hoạch nằm cùng hàng; % tính trên tổng khung đã tô xanh.
{
  const { buildPlanVsShot, planVsShotLabel } = await import('../src/utils/planVsShot');
  const g = (o: Record<string, unknown>) => ({
    sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: 'ARENA', technology: 'K3', season: 'SS27', color: 'Đỏ', po: 'PO1',
    groupSize: 'S-M', frames: '2', detail: '', date: '2026-12-21', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o,
  }) as any;
  const req = (styleCode: string, machine: string, framesCount: number, plannedDate: string, extra: Record<string, unknown> = {}) =>
    ({ id: `${styleCode}-${machine}`, styleCode, machine, groupSize: '', framesCount, plannedDate, neededDate: plannedDate, status: 'CHO_CANH', ...extra }) as any;
  const rows = [
    g({ ref: '125452', frames: '4' }), g({ ref: '125452', frames: '2', date: '2026-12-22', row: 3 }),
    g({ ref: '302292', technology: 'MTĐ', frames: '5', row: 4 }),
    g({ ref: '347065', frames: '4', row: 5 }),
    g({ ref: '411111', frames: '2', row: 6 }),
    g({ ref: '999002', frames: '3', date: '2026-12-22', row: 7 }),
    g({ ref: '309514', technology: 'Oval', frames: '1', date: '2026-12-22', row: 8, note: 'HỖ TRỢ' }),
    g({ ref: '888888', frames: '', row: 9 }),
    g({ ref: '777777', frames: '9', date: '2026-12-28', row: 10 }), // ngoài khoảng: bỏ
    g({ ref: '455555', technology: 'MTĐ', frames: '6', row: 11 }),     // kế hoạch là Oval: cùng hàng, nhãn khác công nghệ
  ];
  const requests = [
    req('125452', 'K3', 6, '2026-12-21'),
    req('302292', 'MTD5', 8, '2026-12-21'),
    req('347065', 'K3', 4, '2026-12-22'), req('347065', 'Oval', 4, '2026-12-22'),
    req('411111', 'K3', 2, '2026-12-17'),
    req('422222', 'K3', 3, '2026-12-23', { status: 'DA_XONG' }),
    req('433333', 'K3', 5, '2026-12-23', { orderCancelled: true }),
    req('455555', 'Oval', 1, '2026-12-21'),
  ];
  const s = buildPlanVsShot(rows, requests, '2026-12-21', '2026-12-27', [{ ref: '309514', day: '2026-12-22' }]);
  const by = (ref: string, tech?: string) => s.rows.filter((r) => (r.plan?.styleCode ?? r.shot?.ref) === ref && (!tech || (r.plan?.technology ?? r.shot?.technology) === tech));
  assert.equal(by('125452').length, 1);
  assert.equal(by('125452')[0].result, 'DUNG');
  assert.deepEqual(by('125452')[0].shot?.days, ['2026-12-21', '2026-12-22']);
  assert.equal(by('125452')[0].shot?.frames, 6);
  assert.equal(by('302292')[0].result, 'THIEU');
  assert.equal(by('302292')[0].diff, -3);
  assert.equal(planVsShotLabel(by('302292')[0]), 'Đúng · thiếu 3');
  assert.equal(by('347065', 'K3')[0].result, 'DUNG');
  assert.equal(by('347065', 'Oval')[0].result, 'CHUA_CHUP');
  assert.equal(planVsShotLabel(by('347065', 'Oval')[0]), 'Chưa chụp');
  assert.equal(by('411111')[0].result, 'DUNG');
  assert.equal(by('422222')[0].result, 'XONG_TRUOC_KY');
  assert.equal(planVsShotLabel(by('422222')[0]), 'Đã xong trước kỳ');
  assert.equal(by('433333').length, 0);
  assert.equal(by('999002')[0].result, 'NGOAI_KH');
  assert.equal(by('999002')[0].plan, null);
  assert.equal(planVsShotLabel(by('999002')[0]), 'Ngoài kế hoạch');
  assert.equal(by('309514')[0].result, 'HO_TRO');
  assert.equal(by('309514')[0].plan, null);
  assert.equal(by('888888')[0].result, 'NGOAI_KH');
  assert.equal(by('888888')[0].shot?.frames, 0);
  assert.equal(by('777777').length, 0);
  assert.equal(by('455555').length, 1);
  assert.equal(by('455555')[0].result, 'KHAC_CN');
  assert.equal(planVsShotLabel(by('455555')[0]), 'Đúng mã · khác công nghệ');
  assert.equal(by('455555')[0].shot?.technology, 'MTĐ');
  assert.equal(s.shotFrames, 6 + 5 + 4 + 2 + 3 + 1 + 0 + 6);
  assert.equal(s.notInPlanFrames, 3);
  assert.equal(s.extraShotFrames, 0);
  assert.equal(s.supportFrames, 1);
  assert.equal(s.extraFrames, 4);
  const inPlan = s.rows.filter((r) => ['DUNG', 'THIEU', 'DU', 'KHAC_CN'].includes(r.result)).reduce((sum, r) => sum + (r.shot?.frames ?? 0), 0);
  assert.equal(s.shotFrames - s.extraFrames, inPlan);
  assert.equal(s.rows[0].result, 'HO_TRO'); // hỗ trợ lên đầu, rồi phát sinh
  assert.equal(s.rows[1].result, 'NGOAI_KH');
  const empty = buildPlanVsShot([], requests, '2026-12-28', '2026-12-31');
  assert.equal(empty.shotFrames, 0);
  assert.equal(empty.extraFrames, 0);
}

// 22a. Mỗi màu luôn đủ khung riêng; khung trùng film giữa các màu chỉ là đề xuất, Phòng Bảng tự chọn dùng chung.
{
  const { mapKhungCanChupToPrepRequests, mergeKehoachRequestProgress, physicalFrameKey } = await import('../src/services/kehoachApi');
  const row = (bangFilm: string, codeMuc: string, soKhung: number, o: Record<string, unknown> = {}) => ({ bangFilm, codeMuc, lua: '1000 - XÉO', mesh: 1000, khungXeo: true, khungDp: null, tieuChuanChup: 'TPL', doDayKhung: '122', soLanGat: '1', soLanIn: 1, soKhung, tongSoKhungNhom: soKhung, ...o });
  const print = (printId: number, color: string, rows: any[]) => ({ printId, print: 'A', ref: '830001', season: 'S27', color, mauModel: color, nhomSize: ['S'], sizes: ['S'], soKhung: rows.reduce((n, r) => n + r.soKhung, 0), tongSoKhung: rows.reduce((n, r) => n + r.soKhung, 0), khungChiTiet: rows });
  const job = (printId: number, color: string) => ({ source: 'chot', day: '2026-12-28', machine: 'OV18', ref: '830001', model: `${color} · S`, color, season: 'S27', customer: 'A', printId, machineType: 'oval', nhomSize: ['S'], sizes: ['S'], pcs: 1 });
  const ticket = (second: any[], image = 'A') => {
    const first = [row('1/2', 'PHỦ MỜ', 2), row('2/2', 'MÀU VÀNG', 1)];
    const prints = [print(1, 'S3C', first), { ...print(2, 'UGW', second), print: image }];
    return mapKhungCanChupToPrepRequests({ ...base, items: [{ chupKhung: { state: 'chua' }, machineType: 'oval', machineLabel: 'Oval', khung: '9OV_SIZE S', colors: ['S3C', 'UGW'], nhomSize: ['S'], sizes: ['S'], soKhung: 3, tongSoKhung: 3, firstNeeded: '2026-12-28T06:00', prints, jobs: [job(1, 'S3C'), job(2, 'UGW')] }] } as any).pendingRequests[0];
  };
  const { colorTwins, twinSavings, requestColorFrames } = await import('../src/utils/scheduleGrouping');
  const same = ticket([row('1/2', 'PHỦ MỜ', 2), row('2/2', 'MÀU VÀNG', 1)]);
  assert.equal(same.framesCount, 6);
  assert.deepEqual(requestColorFrames(same).map((c) => [c.color, c.total]), [['S3C', 3], ['UGW', 3]]);
  assert.deepEqual(colorTwins(same), [[0, 3], [1, 4], [2, 5]]);
  assert.deepEqual(colorTwins(same, ['S3C']), []);
  // Khác code mực, số lần gạt, khung dự phòng vẫn chung được; khung giống hệt được ghép trước.
  const inks = ticket([row('2/2', 'MÀU XANH', 1), row('1/2', 'PHỦ MỜ', 1, { lua: '1000-xéo', soLanGat: '2', khungDp: '1' })]);
  assert.deepEqual(colorTwins(inks), [[0, 4], [2, 3]]);
  assert.equal(twinSavings(colorTwins(inks)), 2);
  assert.equal(twinSavings(colorTwins(inks), (i) => i === 0 || i === 4 || i === 2), 1);
  // Khác film, lụa, độ dày hay khác hình in thì không đề xuất.
  assert.deepEqual(colorTwins(ticket([row('1/3', 'PHỦ MỜ', 1), row('1/2', 'PHỦ MỜ', 1, { doDayKhung: '152' }), row('2/2', 'MÀU VÀNG', 1, { lua: '1200' })])), []);
  assert.deepEqual(colorTwins(ticket([row('1/2', 'PHỦ MỜ', 2)], 'B')), []);
  // Phiếu cũ gộp sẵn hai màu trên một khung, đang tích dở: tách ra thì khung của cả hai màu vẫn là đã chụp.
  const old = { ...same, status: 'DA_XEP', framesCount: 3, frameApprovalKeys: same.frameApprovalKeys!.slice(0, 3), selectedLayers: same.selectedLayers.slice(0, 3).map((l: string) => l.replace('S3C', 'S3C, UGW')), completedFrameIndices: [0, 2] } as any;
  assert.deepEqual(mergeKehoachRequestProgress(same, old).completedFrameIndices, [0, 2, 3, 5]);
  // Lựa chọn dùng chung được giữ qua lần đồng bộ sau.
  const chosen = mergeKehoachRequestProgress(same, { ...same, status: 'DA_XEP', completedFrameIndices: [0, 3], sharedColors: ['S3C', 'UGW'] } as any);
  assert.deepEqual([chosen.sharedColors, chosen.completedFrameIndices], [['S3C', 'UGW'], [0, 3]]);
  // Báo hỗ trợ khung UGW: trỏ đúng khung của UGW, không lấy khung cùng thông số của S3C; đã chụp thì tạo phiếu mới.
  const { resolveSupport } = await import('../src/utils/supportRequests');
  const { getMachineTechnology } = await import('../src/data/seedData');
  const ask = { technology: getMachineTechnology(same.machine), frameCode: same.groupSize, sizes: ['S'], color: 'UGW', print: 'A', keys: same.frameApprovalKeys!.slice(0, 3), labels: same.selectedLayers.slice(3), picked: [2] } as any;
  const sr = { styleCode: same.styleCode, season: same.kehoachSeason ?? '', items: [ask] };
  assert.deepEqual(resolveSupport(sr, [same]), { links: [{ requestId: same.id, keys: [same.frameApprovalKeys![5]] }], fresh: [] });
  assert.equal(resolveSupport(sr, [{ ...same, completedFrameIndices: [5] }]).fresh.length, 1);
  assert.equal(physicalFrameKey('KCC-SLOT:oval:X:1/2'), null);
}

// 22b. Nhãn hỗ trợ và size đã chụp / còn thiếu.
{
  const { buildPlanVsShot, missingSizeLines, screenShotsBySize } = await import('../src/utils/planVsShot');
  const g = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: 'A', technology: 'K3', season: '', color: '', po: '',
    groupSize: '', frames: '6', detail: '', date: '2026-12-21', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o }) as any;
  const req = (styleCode: string, size: string, extra: Record<string, unknown> = {}) =>
    ({ id: `${styleCode}-${size}`, styleCode, machine: 'K3', groupSize: `${styleCode}_K_SIZE ${size}`, framesCount: 6, plannedDate: '2026-12-21', neededDate: '2026-12-21', status: 'DA_XEP', ...extra }) as any;
  const run = (rows: any[], reqs: any[], support = {}) => buildPlanVsShot(rows, reqs, '2026-12-21', '2026-12-27', [], '2026-12-21', support).rows;
  // Hộp chi tiết: khung Phòng Bảng đã tô xanh theo size; bỏ đợt cũ, dòng chưa tô, dòng hỗ trợ và công nghệ khác.
  const seen = screenShotsBySize([
    g({ groupSize: '12-16A', frames: '14' }), g({ groupSize: '8-10A', frames: '14', color: 'K96', date: '2026-12-22' }), g({ groupSize: '4-7A', shotCompleted: false }),
    g({ groupSize: '8-10A', date: '2026-10-10' }), g({ groupSize: '8-10A', note: 'HỖ TRỢ' }), g({ groupSize: '8-10A', technology: 'OVAL' }), g({ groupSize: '8-10A', date: '3-Mar' }),
  ], 'K3', ['4-7A', '8-10A', '12-16A'], '2026-11-29');
  assert.equal(seen.total, 28);
  assert.deepEqual([...seen.sizes], [['8-10A', { frames: 14, days: ['2026-12-22'], noColor: false }], ['12-16A', { frames: 14, days: ['2026-12-21'], noColor: true }]]);
  const sizes = (text: string, tags: string[], extra = {}) => missingSizeLines(run([g({ ref: '810001', groupSize: text, ...extra })], tags.map((t) => req('810001', t)))[0].detail!).map((l) => `${l.label}: ${l.text}`);
  assert.deepEqual(sizes('S + L', ['S', 'M', 'L', 'XL', '2XL']), ['Đã chụp: S, L', 'Chưa chụp: M (6 khung), XL (6 khung), 2XL (6 khung)']);
  assert.deepEqual(sizes('RẬP / XL-2XL', ['S', 'XL', '2XL', 'L']), ['Đã chụp: XL, 2XL', 'Chưa chụp: S (6 khung), L (6 khung)']);
  assert.deepEqual(sizes('S-XL', ['S', 'M', 'XL']), ['Đã chụp: S, XL', 'Chưa rõ: M (6 khung)']);
  assert.deepEqual(sizes('RẬP + BẢNG LỤA', ['S', 'L']), ['Chưa rõ size đã chụp: file Phòng Bảng không ghi size']);
  assert.deepEqual(sizes('1/4+2/4 SIZE - 8-16A', ['8-16A', '4-7A'], { frames: '2' }), ['Còn thiếu: 8-16A (2/6 khung)', 'Chưa chụp: 4-7A (6 khung)']);
  assert.deepEqual(sizes('2 BẢNG FIM 46', ['2', '46']), ['Chưa rõ size đã chụp: file Phòng Bảng không ghi size']);
  // Hai màu chung một mã khung: tách từng màu; file không ghi màu thì không gán bừa cho màu nào.
  const two = (size: string, extra = {}) => req('810003', size, { framesCount: 4, selectedLayers: ['Màu S3C · A #1 · Film 1', 'Màu S3C · A #1 · Film 2', 'Màu UGW · A #2 · Film 1', 'Màu UGW · A #2 · Film 2'], ...extra });
  const colors = (row: Record<string, unknown>, reqs: any[]) => missingSizeLines(run([g({ ref: '810003', ...row })], reqs)[0].detail!).map((l) => `${l.label}: ${l.text}`);
  assert.deepEqual(colors({ groupSize: '2-3A', frames: '3' }, [two('2-3A'), two('4-7A')]), ['Chưa rõ màu: 2-3A đã chụp 3 khung, cần 4 (S3C 2, UGW 2)', 'Chưa chụp: S3C: 4-7A (2 khung); UGW: 4-7A (2 khung)']);
  assert.deepEqual(colors({ groupSize: '2-3A', frames: '4' }, [two('2-3A'), two('4-7A')])[0], 'Đã chụp: S3C: 2-3A; UGW: 2-3A');
  assert.deepEqual(colors({ groupSize: '2-3A', color: 'UGW', frames: '2' }, [two('2-3A')]), ['Đã chụp: UGW: 2-3A', 'Chưa chụp: S3C: 2-3A (2 khung)']);
  const mix = (size: string) => two(size, { framesCount: 3, selectedLayers: ['Màu S3C, UGW · A #1 · Film 1', 'Màu S3C · A #1 · Film 2', 'Màu UGW · A #2 · Film 2'] });
  assert.deepEqual(colors({ groupSize: '2-3A', frames: '2' }, [mix('2-3A'), mix('4-7A')]), ['Chưa rõ màu: 2-3A đã chụp 2 khung, cần 3 (S3C 2, UGW 2)', 'Chưa chụp: S3C: 4-7A (2 khung, 1 khung chung); UGW: 4-7A (2 khung, 1 khung chung)']);
  assert.deepEqual(colors({ groupSize: 'RẬP', frames: '1' }, [two('2-3A', { completedFrameIndices: [0, 1] })]), ['Đã chụp: S3C: 2-3A', 'Chưa rõ: UGW: 2-3A (2 khung)']);

  // Tích trong app cũng tính là đã chụp; size có ngày sau hôm nay không tính thiếu.
  const ticked = run([g({ ref: '810002', groupSize: 'SIZE M' })], [req('810002', 'S', { completedFrameIndices: [0, 1] }), req('810002', 'M'), req('810002', 'L', { plannedDate: '2026-12-23' })])[0];
  assert.deepEqual(missingSizeLines(ticked.detail!).map((l) => l.text), ['M', 'S (2/6 khung)']);

  // Mã ghi kèm PO vẫn cùng hàng với mã kế hoạch.
  assert.deepEqual(run([g({ ref: 'VTS001 - PO02', groupSize: 'XL-2XL' })], [req('VTS001', 'XL'), req('VTS001', 'S')]).map((r) => r.result), ['THIEU']);

  // ...nhưng không được tự đóng phiếu, vì có thể là PO khác.
  const { completeRequestByShot, getShotEntries } = await import('../src/utils/screenRoomTick');
  assert.equal(completeRequestByShot(req('VTS001', 'XL'), getShotEntries([g({ ref: 'VTS001 - PO02' })], '2026-04-01'), '2026-04-01', ''), null);

  // Nhãn "Tuần sau": tính theo ngày sớm nhất, tuần từ thứ Hai đến Chủ Nhật.
  const { isNextWeek } = await import('../src/data/seedData');
  assert.deepEqual([['2027-01-03'], ['2027-01-04'], ['2027-01-10'], ['2027-01-11'], ['2027-01-05', '2026-12-31'], []].map((d) => isNextWeek(d, '2026-12-30')), [false, true, true, false, false, false]);

  // Mã có trong kế hoạch tuần sau (cùng công nghệ) là chụp trước, tách khỏi ngoài kế hoạch và tính theo kế hoạch.
  const early2 = (o: Record<string, unknown>, label = 'K3') => {
    const s = buildPlanVsShot([g({ ref: '840001', ...o })], [], '2026-12-14', '2026-12-27', [], '2026-12-21', { nextWeek: [{ ref: 'LCB-840001', technologyLabel: label }] });
    return [s.rows[0].result, s.extraFrames];
  };
  assert.deepEqual(early2({}), ['TUAN_SAU', 0]);
  assert.deepEqual(early2({}, 'Oval'), ['NGOAI_KH', 6]);
  assert.deepEqual(early2({ date: '2026-12-18' }), ['NGOAI_KH', 6]);
  // File không ghi size: chưa chắc thiếu, để nhóm "Chưa rõ".
  assert.equal(run([g({ ref: '840002', groupSize: 'RẬP' })], [req('840002', 'S'), req('840002', 'L')])[0].result, 'CHUA_RO');

  // Tô xanh là đã chụp: ngày trong file sau hôm nay là chụp trước, giờ xong lấy lúc đối chiếu; chưa tô thì không tính.
  const { colorShotFromPlan } = await import('../src/utils/screenRoomStatus');
  const ahead = (shotCompleted?: boolean) => g({ ref: '830001', date: '2999-01-02', shotCompleted });
  const early = completeRequestByShot(req('830001', 'S'), getShotEntries([ahead(true)], '2026-04-01'), '2026-04-01', 'lúc đối chiếu');
  assert.deepEqual([early?.status, early?.completedAt], ['DA_XONG', 'lúc đối chiếu']);
  assert.equal(completeRequestByShot(req('830001', 'S'), getShotEntries([ahead()], '2026-04-01'), '2026-04-01', ''), null);
  assert.equal(colorShotFromPlan([ahead(true)], 'K3', 'S3C').status, 'done');
  assert.equal(colorShotFromPlan([ahead()], 'K3', 'S3C').status, 'unknown');

  const tag = (rows: any[], reqs: any[], support = {}) => Boolean(run(rows, reqs, support)[0].support);
  assert.equal(tag([g({ ref: '820001', note: 'HỔ TRỢ' })], []), true);
  assert.equal(tag([g({ ref: '820001', groupSize: 'HỘ TRỢ RẬP' })], []), true);
  assert.equal(tag([g({ ref: '820001', note: 'CHÂN' })], []), false);
  // Hỗ trợ chụp khung lẻ: hàng riêng, không trừ vào kế hoạch của mã.
  const odd = run([g({ ref: '820002', note: 'HỖ TRỢ', groupSize: 'CHÂN', frames: '1' })], [req('820002', 'S')]);
  assert.deepEqual(odd.map((r) => [r.result, r.plan?.frames ?? 0, r.shot?.frames ?? 0]).sort(), [['CHUA_CHUP', 6, 0], ['HO_TRO', 0, 1]]);
  assert.equal(odd.find((r) => r.result === 'HO_TRO')!.detail!.lines[0].text, 'CHÂN');
  const both = run([g({ ref: '820002', note: 'HỖ TRỢ', frames: '1' }), g({ ref: '820002', row: 3 })], [req('820002', 'S')]);
  assert.deepEqual(both.map((r) => r.result).sort(), ['DUNG', 'HO_TRO']);
  // Mã chỉ có phiếu báo khung gấp: chụp xong là hỗ trợ, không phải theo kế hoạch.
  assert.deepEqual(run([g({ ref: '820002' })], [req('820002', 'S', { type: 'AD_HOC' })]).map((r) => r.result), ['HO_TRO']);
  const sr = { id: 's', styleCode: '820003', neededDate: '2026-12-22', items: [{ technology: 'K3' }], status: 'CHO' };
  assert.equal(tag([], [req('820003', 'S')], { requests: [sr] }), true);
  assert.equal(tag([g({ ref: '820003' })], [], { requests: [sr] }), true);
  assert.equal(tag([], [req('820003', 'S')], { requests: [{ ...sr, status: 'RUT' }] }), false);
  assert.equal(tag([], [req('820003', 'S')], { requests: [{ ...sr, neededDate: '2026-12-01' }] }), false);
  assert.equal(tag([], [req('820003', 'S')], { notes: [{ id: '820003-S', reason: 'Hỗ trợ' }] }), true);
}

// 23. Đối chiếu: phiếu cũ đã xong không "hút" lần chụp lại/hỗ trợ; không phụ thuộc thứ tự phiếu; hai % cộng đúng 100.
{
  const { buildPlanVsShot, planVsShotPercents } = await import('../src/utils/planVsShot');
  const g = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: 'A', technology: 'K3', season: '', color: 'Đỏ', po: '',
    groupSize: '', frames: '2', detail: '', date: '2026-12-21', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o }) as any;
  const req = (id: string, styleCode: string, framesCount: number, plannedDate: string, extra: Record<string, unknown> = {}) =>
    ({ id, styleCode, machine: 'K3', groupSize: '', framesCount, plannedDate, neededDate: plannedDate, status: 'CHO_CANH', ...extra }) as any;
  // Chụp lại mã đã xong từ tháng 8, không có kế hoạch mới: phát sinh.
  const a = buildPlanVsShot([g({ ref: '500001', frames: '4' })], [req('o', '500001', 4, '2026-08-10', { status: 'DA_XONG' })], '2026-12-21', '2026-12-27');
  assert.deepEqual(a.rows.map((r) => r.result), ['NGOAI_KH']);
  assert.equal(a.extraFrames, 4);
  // Hỗ trợ mã có lịch in, phiếu cũ đã xong: chụp thêm.
  const a2 = buildPlanVsShot([g({ ref: '500002', frames: '1' })], [req('o', '500002', 3, '2026-11-02', { status: 'DA_XONG' })], '2026-12-21', '2026-12-27', [{ ref: '500002', day: '2026-12-21' }]);
  assert.deepEqual(a2.rows.map((r) => r.result), ['CHUP_THEM']);
  // Phiếu tuần trước đã được tích xong bằng chính lần chụp này: vẫn theo kế hoạch.
  const carry = buildPlanVsShot([g({ ref: '500003', frames: '2', date: '2026-12-22' })],
    [req('c', '500003', 2, '2026-12-18', { status: 'DA_XONG', completedAt: '22/12/2026' })], '2026-12-21', '2026-12-27');
  assert.deepEqual(carry.rows.map((r) => r.result), ['DUNG']);
  // Phiếu cũ + phiếu tuần này cùng mã: kết quả như nhau dù thứ tự nào.
  for (const order of [0, 1]) {
    const o = req('o', '600001', 6, '2026-10-05', { status: 'DA_XONG' });
    const n = req('n', '600001', 6, '2026-12-21');
    const b = buildPlanVsShot([g({ ref: '600001', frames: '6' })], order ? [n, o] : [o, n], '2026-12-21', '2026-12-27');
    assert.deepEqual(b.rows.map((r) => [r.result, r.plan?.frames]), [['DUNG', 6]]);
  }
  // 7 + 1 khung: 88% + 12%, không phải 88% + 13%.
  const c = buildPlanVsShot([g({ ref: '700001', frames: '7' }), g({ ref: '700002', frames: '1', row: 3 })], [req('a', '700001', 7, '2026-12-21')], '2026-12-21', '2026-12-27');
  assert.deepEqual(planVsShotPercents(c), { inPlan: '88%', extra: '12%' });
  assert.deepEqual(planVsShotPercents(buildPlanVsShot([], [], '2026-12-21', '2026-12-27')), { inPlan: '—', extra: '—' });
}

// 24. Đối chiếu 6 tháng (10000 dòng xanh × 3000 phiếu) phải đủ nhanh để không treo trang (trước đây ~5,6 giây).
{
  const { buildPlanVsShot } = await import('../src/utils/planVsShot');
  const { addIsoDays } = await import('../src/data/seedData');
  const from = '2026-06-20';
  const rows = Array.from({ length: 10000 }, (_, i) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: i, ref: String(300000 + (i % 4000)), customer: '', technology: i % 2 ? 'K3' : 'Oval',
    season: '', color: '', po: '', groupSize: '', frames: '2', detail: '', date: addIsoDays(from, i % 187), neededDate: '', shotDate: '', status: '', shotCompleted: true })) as any[];
  const reqs = Array.from({ length: 3000 }, (_, i) => ({ id: `r${i}`, styleCode: String(300000 + i), machine: i % 2 ? 'K3' : 'Oval', framesCount: 2,
    plannedDate: addIsoDays(from, i % 187), neededDate: addIsoDays(from, i % 187), status: 'CHO_CANH' })) as any[];
  const t = performance.now();
  buildPlanVsShot(rows, reqs, from, addIsoDays(from, 186));
  assert.ok(performance.now() - t < 2000, `buildPlanVsShot chậm: ${Math.round(performance.now() - t)} ms`);
}

// 25. Thiếu/dư: mã gộp trong file ("13865 + 13867") là một hàng gộp; kế hoạch sau hôm nay không tính là thiếu.
{
  const { buildPlanVsShot, planVsShotLabel } = await import('../src/utils/planVsShot');
  const g = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: '', technology: 'Máy K3', season: '', color: '', po: '',
    groupSize: '', frames: '2', detail: '', date: '2026-12-22', neededDate: '', shotDate: '', status: '', shotCompleted: true, ...o }) as any;
  const req = (styleCode: string, framesCount: number, plannedDate: string) =>
    ({ id: `${styleCode}|${plannedDate}`, styleCode, machine: 'Máy K3', groupSize: '', framesCount, plannedDate, neededDate: plannedDate, status: 'CHO_CHUP' }) as any;
  const view = (rows: any[], reqs: any[], from = '2026-12-21', to = '2026-12-27') =>
    buildPlanVsShot(rows, reqs, from, to, [], '2026-12-22').rows.map((r) => [r.plan?.styleCode ?? '', r.plan?.frames ?? 0, r.shot?.frames ?? 0, planVsShotLabel(r)]);
  // Mã gộp: một hàng, kế hoạch cộng cả hai mã.
  assert.deepEqual(view([g({ ref: '13865 + 13867', frames: '2' })], [req('13865', 1, '2026-12-22'), req('13867', 1, '2026-12-22')]), [['13865 + 13867', 2, 2, 'Đúng']]);
  // Mã gộp chỉ một mã có kế hoạch: giữ như mã đơn.
  assert.deepEqual(view([g({ ref: 'AW107+AW108', frames: '3' })], [req('AW107', 3, '2026-12-22')]), [['AW107', 3, 3, 'Đúng']]);
  // Kế hoạch 26/12 (sau hôm nay 22/12) chưa tới ngày: không tính thiếu.
  const two = [req('111111', 10, '2026-12-22'), req('111111', 8, '2026-12-26')];
  assert.deepEqual(view([g({ ref: '111111', frames: '10' })], two), [['111111', 18, 10, 'Đúng · còn 8 khung ngày sau']]);
  assert.deepEqual(view([g({ ref: '111111', frames: '7' })], two), [['111111', 18, 7, 'Đúng · thiếu 3']]);
  assert.deepEqual(view([g({ ref: '111111', frames: '20' })], two), [['111111', 18, 20, 'Đúng · dư 2']]);
  assert.deepEqual(view([g({ ref: '111111', frames: '18' })], two), [['111111', 18, 18, 'Đúng']]);
  // Chưa chụp mà kế hoạch còn ở sau hôm nay: chưa tới ngày, không đỏ.
  const s = buildPlanVsShot([], [req('222222', 4, '2026-12-25'), req('333333', 4, '2026-12-21')], '2026-12-21', '2026-12-27', [], '2026-12-22');
  assert.deepEqual(s.rows.map((r) => [r.plan?.styleCode, r.result, planVsShotLabel(r)]), [['333333', 'CHUA_CHUP', 'Chưa chụp'], ['222222', 'CHUA_TOI_NGAY', 'Chưa tới ngày']]);
}

// 26. Hình in mẫu không so sánh: phiếu mẫu không vào kế hoạch; dòng xanh của mẫu (trùng khách + ngày cần + công nghệ, hoặc trùng mã mẫu) bị loại.
{
  const { buildPlanVsShot } = await import('../src/utils/planVsShot');
  const g = (o: Record<string, unknown>) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: 2, ref: 'X', customer: 'ARENA', technology: 'Máy K3', season: '', color: '', po: '',
    groupSize: '', frames: '2', detail: '', date: '2026-12-22', neededDate: '2026-12-24', shotDate: '', status: '', shotCompleted: true, ...o }) as any;
  const req = (styleCode: string, type: string, extra: Record<string, unknown> = {}) =>
    ({ id: styleCode, styleCode, type, customer: 'ARENA', machine: 'Máy K3', framesCount: 2, plannedDate: '2026-12-22', neededDate: '2026-12-24', status: 'CHO_CHUP', ...extra }) as any;
  const reqs = [req('500100', 'SAN_XUAT'), req('ARTWORK RACKET CLUB', 'MAU'), req('MAU-77', 'MAU', { customer: 'DECATHLON', neededDate: '2026-12-26' })];
  const rows = [
    g({ ref: '500100', row: 3 }),                                                // sản xuất đúng kế hoạch
    g({ ref: 'ARTWORK RACKET CLUB W 1 - 275mm', row: 4, frames: '4' }),        // mẫu: trùng khách + ngày cần + công nghệ
    g({ ref: 'MAU-77', row: 5, customer: 'KHÁC', neededDate: '', frames: '1' }), // mẫu: trùng mã mẫu
    g({ ref: '999999', row: 6, customer: 'NIKE', neededDate: '2026-12-30' }),   // ngoài kế hoạch thật
  ];
  const s = buildPlanVsShot(rows, reqs, '2026-12-21', '2026-12-27');
  assert.deepEqual(s.rows.map((r) => [r.plan?.styleCode ?? r.shot?.ref, r.result]), [['999999', 'NGOAI_KH'], ['500100', 'DUNG']]);
  assert.equal(s.shotFrames, 4);
}

// Chung bộ khung: chỉ khi trùng mã khung. Size khác, PO khác thì không đóng thay nhau.
{
  const { sharesFrameSet } = await import('../src/utils/frameSet');
  const r = (styleCode: string, groupSize: string, o: Record<string, unknown> = {}) => ({ id: 'T', styleCode, groupSize, machine: 'MTĐ (MTD5)', ...o }) as any;
  const S = r('VTS001', '710M_G2_SIZE S');
  assert.equal(sharesFrameSet(S, r('VTS001', '710M_G2_SIZE M')), false);
  assert.equal(sharesFrameSet(S, r('VTS001', '77M_G2_SIZE S')), false);
  assert.equal(sharesFrameSet(S, r('TS201', '710M_G2_SIZE S')), true);
  assert.equal(sharesFrameSet(S, r('VTS001', '710M_G2_SIZE S', { machine: 'Bàn' })), false);
  assert.equal(sharesFrameSet(S, r('TS201', '710M_G2_SIZE M', { note: 'Lịch · Chung khung: VTS001' })), false);
  assert.equal(sharesFrameSet(r('VTS001', 'Không có mã khung'), r('VTS001', 'Không có mã khung')), true);
  assert.equal(sharesFrameSet(S, r('VTS001', 'Không có mã khung')), false);
  const noCode = (kehoachSeason: string) => r('345261', 'Không có mã khung', { kehoachSeason });
  assert.equal(sharesFrameSet(noCode('FW26'), noCode('SS27')), false);
  assert.equal(sharesFrameSet(noCode('FW26'), noCode('FW26')), true);
}

// "Khung hỏng" phải là từ đứng riêng: "chưa", "như", "không", "đúng" từng bị nhận nhầm và tạo phiếu hủy khung tốt.
{
  const { isDamagedFrameText } = await import('../src/utils/screenRoomTick');
  for (const text of ['Chưa có khung, cần chụp', 'Không tìm thấy khung', 'Làm như mẫu', 'Đúng màu trắng', 'API: lệnh chưa có mã khung', '', undefined]) {
    assert.equal(isDamagedFrameText(text), false, String(text));
  }
  for (const text of ['Khung rách giữa ca', 'Khung hỏng / Tụt độ căng', 'hư', 'Khung bị hư.', 'khung NG', 'NG, căng lại', 'vỡ góc', 'hỏng'.normalize('NFD')]) {
    assert.equal(isDamagedFrameText(text), true, text);
  }
}

// Mã hàng có nhiều mã khung: dòng xanh chỉ tích đúng size nó ghi rõ, không rõ thì tích trên app. Một mã khung thì vẫn tự tích.
{
  const tick = await import('../src/utils/screenRoomTick');
  const { TODAY, addIsoDays } = await import('../src/data/seedData');
  const day = addIsoDays(TODAY, 2);
  const frame = (size: string) => item({
    machineType: 'mtd', machineLabel: 'MTĐ', khung: `710M_G2_SIZE ${size}`, firstNeeded: day, sizes: [size], nhomSize: [size],
    prints: [{ printId: 9496, print: 'NHAN CARE', ref: 'VTS001', season: 'S2', soKhung: 1, khungChiTiet: [row({})] }],
    jobs: [job({ jobId: size, day, ref: 'VTS001', season: 'S2', machine: 'MTD5', machineType: 'mtd', model: `Black · ${size}`, printId: 9496, sizes: [size], nhomSize: [size] })],
  });
  const done = (sizes: string[], groupSize: string, color: string) => {
    const resp = { ...base, from: TODAY, to: addIsoDays(TODAY, 13), today: TODAY, items: sizes.map(frame) } as any;
    const green = { sheet: 'NANG-LUC-CHUP-BANG', ref: 'VTS001', customer: '', technology: 'MTĐ', color, groupSize, detail: '', frames: '6', date: TODAY, neededDate: '', shotDate: TODAY, shotCompleted: true };
    const progress = [...tick.getPlannedRequestProgress(resp, [], [green] as any, addIsoDays(TODAY, -60)).values()];
    assert.equal(progress.length, sizes.length);
    return progress.filter((r) => r.status === 'DA_XONG' || r.completedFrameIndices?.length).length;
  };
  for (const color of ['Black', '']) {
    for (const [groupSize, count] of [['S + L', 2], ['S-2XL', 0], ['', 0]] as const) assert.equal(done(['S', 'M', 'L', 'XL', '2XL'], groupSize, color), count, groupSize);
    assert.equal(done(['S'], '', color), 1);
  }
  // Còn một phiếu mở, các size kia đã xong: vẫn là mã nhiều mã khung.
  const isMulti = tick.multiFrameSizes([
    { styleCode: 'VTS001', machine: 'MTĐ (MTD5)', groupSize: '710M_G2_SIZE S', status: 'DA_XONG' },
    { styleCode: 'VTS001', machine: 'MTĐ (MTD3)', groupSize: '710M_G2_SIZE M', status: 'DA_XEP' },
    { styleCode: 'TS201', machine: 'MTĐ', groupSize: '79M_G2_SIZE S', status: 'DA_XEP' },
  ] as any);
  assert.equal(isMulti({ styleCode: 'VTS001', machine: 'MTĐ' } as any)?.join(), 'S,M');
  assert.equal(isMulti({ styleCode: 'TS201', machine: 'MTĐ' } as any), null);
  // Mã khung của đợt đã xong từ lâu không tính.
  const old = { styleCode: 'TS201', machine: 'MTĐ', groupSize: '72M_G2_SIZE S', status: 'DA_XONG', neededDate: addIsoDays(TODAY, -60) };
  const now = { ...old, groupSize: '79M_G2_SIZE S', status: 'DA_XEP', neededDate: TODAY };
  assert.equal(tick.multiFrameSizes([old, now] as any)(now as any), null);

  // Mã 8129: 8-10A đủ khung thì tự xong; 2-3A hai màu mà file chỉ 19 khung, không ghi màu: tích tay kèm lý do; 4-7A chưa xanh.
  const tags = ['2-3A', '4-7A', '8-10A'];
  const ticket = (size: string, colors: string[], o = {}) => ({ id: size, styleCode: 'LCB-TE8129', customer: 'LACOSTE · X', machine: 'Oval (OV18M)', groupSize: `314OV_G2_SIZE ${size}`, neededDate: TODAY, status: 'CHO_XEP',
    framesCount: colors.length * 17, selectedLayers: colors.flatMap((c) => Array.from({ length: 17 }, (_, i) => `Màu ${c} · Cá sấu #${i + 1}`)), ...o }) as any;
  const line = (groupSize: string, o = {}) => ({ sheet: 'NANG-LUC-CHUP-BANG', ref: '8129', customer: '', technology: 'OVAL', color: '', groupSize, frames: '19', date: TODAY, shotCompleted: true, ...o }) as any;
  const run = (req: any, lines: any[], sizes = tags) => {
    const { req: r } = tick.tickRequestBySize(req, sizes, new Map([['8129', lines]]), addIsoDays(TODAY, -60), 'x');
    return [r.status, r.completedFrameIndices?.length ?? 0, r.screenTickNote];
  };
  const sheet = [line('8-10A RIÊNG'), line('2-3A CHUNG BẢNG 7947'), line('4-7A', { shotCompleted: false }), line('SIZE 4-7A', { note: 'HỖ TRỢ' })];
  assert.deepEqual(run(ticket('8-10A', ['S3C']), sheet), ['DA_XONG', 17, undefined]);
  assert.deepEqual(run(ticket('4-7A', ['S3C', 'UGW']), sheet), ['CHO_XEP', 0, undefined]);
  assert.deepEqual(run(ticket('2-3A', ['S3C', 'UGW']), sheet), ['CHO_XEP', 0, 'Phòng Bảng đã tô xanh size 2-3A 19 khung, không ghi màu; kế hoạch cần 34 khung cho 2 màu']);
  // Dòng ghi màu nào thì chỉ tích màu đó; dòng cùng size chưa xanh, dòng quá 30 ngày, size có hai mã khung, chưa có số khung: không tích.
  assert.deepEqual(run(ticket('2-3A', ['S3C', 'UGW']), [line('2-3A', { color: 'UGW' })]).slice(0, 2), ['CHO_XEP', 17]);
  assert.equal(run(ticket('8-10A', ['S3C']), [line('8-10A'), line('8-10A', { shotCompleted: false, date: '' })])[1], 0);
  assert.deepEqual(run(ticket('8-10A', ['S3C']), [line('8-10A', { date: addIsoDays(TODAY, -31) })]), ['CHO_XEP', 0, undefined]);
  assert.equal(run(ticket('8-10A', ['S3C']), sheet, [...tags, '8-10A'])[1], 0);
  assert.equal(run(ticket('8-10A', ['S3C'], { frameApprovalKeys: ['KCC-FALLBACK:1'] }), sheet)[1], 0);
}

// Ô tích theo size: đủ, một phần, chưa có.
{
  const { sizeTickState } = await import('../src/utils/scheduleGrouping');
  assert.equal(sizeTickState(['a', 'b'], { a: true, b: true }), 'all');
  assert.equal(sizeTickState(['a', 'b'], { a: true, b: false, c: true }), 'some');
  assert.equal(sizeTickState(['a', 'b'], {}), 'none');
  assert.equal(sizeTickState([], {}), 'none');
}

// Báo lỗi: hai máy báo cùng lúc giữ cả hai; đã sửa rồi mở lại được; lỗi đã sửa quá 1 tháng thì bỏ, chưa sửa thì giữ mãi.
{
  const { mergeStates } = await import('../src/utils/stateMerge');
  const { errorReportProblem, errorReportText, errorReportsForCodes, parseRefs, pruneErrorReports, setErrorReportResolved } = await import('../src/utils/errorReports');
  const report = (id: string, extra = {}) => ({ id, scope: 'CODE' as const, day: '2026-12-26', refs: ['VTS001'], kind: 'SAI_SO_KHUNG' as const, side: 'KE_HOACH' as const, shownFrames: 30, correctFrames: 18, reportedBy: 'A', reportedAt: '', ...extra });
  const both = mergeStates({ errorReports: [] as ReturnType<typeof report>[] }, { errorReports: [report('1')] }, { errorReports: [report('2')] });
  assert.deepEqual(both.errorReports.map((r) => r.id).sort(), ['1', '2']);

  const fixed = setErrorReportResolved(both.errorReports, '1', { by: 'B', at: '', day: '2026-12-26' });
  assert.deepEqual(errorReportsForCodes(fixed, [' vts001']).map((r) => r.id), ['2']);
  assert.equal(errorReportsForCodes(setErrorReportResolved(fixed, '1', null), ['VTS001']).length, 2);
  assert.equal(pruneErrorReports(fixed, '2027-01-26').length, 2, 'đúng 1 tháng vẫn còn');
  assert.deepEqual(pruneErrorReports(fixed, '2027-01-27').map((r) => r.id), ['2']);

  assert.equal(errorReportText(report('1')), 'Sai số khung: app 30, đúng 18, bên Kế hoạch');
  assert.equal(errorReportProblem(report('1')), null);
  assert.ok(errorReportProblem(report('1', { correctFrames: 30 })), 'số đúng trùng số app hiện');
  assert.ok(errorReportProblem(report('1', { correctFrames: undefined })));
  assert.ok(errorReportProblem(report('1', { kind: 'THIEU_MA', refs: [] })));
  assert.ok(errorReportProblem(report('1', { kind: 'KHAC', note: ' ' })));
  assert.deepEqual(parseRefs('TS201, ts201;VTS001\n'), ['TS201', 'VTS001']);
}

// Chi tiết khung trong hộp thoại: tách nhãn về đúng các cột tài liệu kỹ thuật.
{
  const { buildChecklistFromRows, parseFrameLabel } = await import('../src/services/kehoachApi');
  const row = { bangFilm: '1/6', codeMuc: 'MÀU 1', lua: '1500', mesh: null, khungXeo: true, khungDp: '1 xéo', tieuChuanChup: 'TPL/HV', doDayKhung: '30-35', soLanGat: '2', soLanIn: 1, soKhung: 2 };
  const { labels } = buildChecklistFromRows('Màu Black · NHAN CARE #1', [row]);
  assert.deepEqual(parseFrameLabel(labels[1]), { head: 'Màu Black · NHAN CARE #1', film: '1/6', ink: 'MÀU 1', mesh: '1500, khung xéo', dp: '1 xéo', standard: 'TPL/HV', thickness: '30-35', strokes: '2', prints: '1', copy: '2/2' });
  // Thiếu mã mực: không lấy nhầm hình in làm mực.
  assert.equal(parseFrameLabel(buildChecklistFromRows('Màu Black · NHAN CARE #1', [{ ...row, codeMuc: null }]).labels[0])?.ink, '');
  assert.equal(parseFrameLabel('415B_L · AW0103 (Chưa có chi tiết số khung từ API)'), null);
}

// Gộp khung (VTS001 PO02): M+L và XL+2XL chụp chung, S riêng. Mỗi size vẫn đủ 6/6, cả mã 30 khung, khung thật 18.
{
  const { groupRequestsByStyle, mergedSizeSets, realFrameCount } = await import('../src/utils/scheduleGrouping');
  const { mergeKehoachRequestProgress } = await import('../src/services/kehoachApi');
  const code = (s: string) => `710M_G2_SIZE ${s}`;
  const req = (s: string, set?: string[], o = {}) => ({ id: `KCC-REQ:${s}`, styleCode: 'VTS001', customer: '', machine: 'MTĐ', groupSize: code(s), type: 'SAN_XUAT', status: 'DA_XONG',
    framesCount: 6, selectedLayers: ['1', '2', '3', '4', '5', '6'], frameApprovalKeys: ['1', '2', '3', '4', '5', '6'], completedFrameIndices: [0, 1, 2, 3, 4, 5], neededDate: '2026-12-28', mergedFrameCodes: set?.map(code), ...o }) as any;
  const all = [req('S'), req('M', ['M', 'L']), req('L', ['M', 'L']), req('XL', ['XL', '2XL']), req('2XL', ['XL', '2XL'])];
  const real = (reqs: any[]) => {
    const [g] = groupRequestsByStyle(reqs);
    return [g.doneFrames, realFrameCount(Object.fromEntries(g.sizeVariants.map((v) => [v.frameCode, v.doneFrames])), mergedSizeSets(g.sizeVariants))];
  };
  assert.deepEqual(real(all), [30, 18]);
  // L mở lại: bộ M + L hết hiệu lực dù phiếu M còn ghi; xác nhận L riêng cũng vậy.
  assert.deepEqual(real(all.map((r) => (r.groupSize === code('L') ? req('L', undefined, { status: 'DA_XEP', completedFrameIndices: [] }) : r))), [24, 18]);
  assert.deepEqual(real(all.map((r) => (r.groupSize === code('L') ? req('L') : r))), [30, 24]);
  // Đồng bộ API giữ dấu gộp của phiếu đã xong, bỏ khi phiếu bị mở lại vì đổi mã khung.
  const incoming = req('M', undefined, { status: 'DA_XEP', completedFrameIndices: undefined });
  assert.deepEqual(mergeKehoachRequestProgress(incoming, all[1]).mergedFrameCodes, ['M', 'L'].map(code));
  assert.equal(mergeKehoachRequestProgress({ ...incoming, frameApprovalKeys: ['1', '2', '3', '4', '5', '7'] }, all[1]).mergedFrameCodes, undefined);
}

// Giữ tồn: phiếu chưa chụp không mất khi API thôi trả về, ngày tồn không bị dời, giữ tối đa 1 tháng.
{
  const { backlogRequests, missedBacklogRequests, retainMissingRequests, withBacklogFlag } = await import('../src/utils/backlog');
  const r = (o: Record<string, unknown> = {}) => ({ id: 'KCC-REQ:M', styleCode: 'VTS001', groupSize: '710M_G2_SIZE M', machine: 'MTĐ (MTD5)', customer: '', demandOrderId: 'D', type: 'SAN_XUAT',
    status: 'DA_XEP', framesCount: 6, selectedLayers: ['1', '2', '3', '4', '5', '6'], frameApprovalKeys: ['1', '2', '3', '4', '5', '6'], completedFrameIndices: [0, 1],
    neededDate: '2026-12-26', plannedDate: '2026-12-26', kehoachDueDays: { '': '2026-12-26' }, ...o }) as any;
  const none = new Set<string>();
  const keep = (prev: any[], inc: any[] = [], done = none, full = true, today = '2026-12-27') => retainMissingRequests(prev, inc, done, full, today);
  const [kept] = keep([r()]);
  assert.equal(kept.kehoachGone, true);
  assert.deepEqual(kept.completedFrameIndices, [0, 1]);
  assert.deepEqual(keep([r()], [], none, false), [r()]); // chỉ tải một khoảng ngày: không gắn nhãn
  assert.equal(keep([r()], [], new Set(['KCC-REQ:M']))[0].kehoachGone, undefined); // API báo đã chụp
  // Hạn 1 tháng tính từ ngày bắt đầu tồn.
  assert.equal(keep([r()], [], none, true, '2027-01-26').length, 1);
  assert.equal(keep([r()], [], none, true, '2027-01-27').length, 0);
  // Lệnh book chưa từng lên máy thì không thành tồn; phiếu lưu trước bản này mà đã xếp ngày thì có.
  assert.equal(keep([r({ kehoachDueDays: undefined, status: 'CHO_XEP', plannedDate: undefined, completedFrameIndices: [] })]).length, 0);
  assert.equal(keep([r({ kehoachDueDays: undefined })]).length, 1);
  // API trả lại: bỏ nhãn, mở lại phiếu đã bấm bỏ, giữ khung đã tích.
  const back = api.mergeKehoachRequestProgress(r({ completedFrameIndices: undefined, kehoachDueDays: { '': '2026-12-28' } }), { ...kept, orderCancelled: true }, '2026-12-28');
  assert.equal(back.kehoachGone, undefined);
  assert.equal(back.orderCancelled, undefined);
  assert.deepEqual(back.completedFrameIndices, [0, 1]);
  assert.equal(api.kehoachDueSince(back), '2026-12-26');
  // Dời ngày hai lần sau khi đã trễ: vẫn tồn từ 26/12. Chưa trễ mà dời thì theo ngày mới.
  const move = (prev: any, day: string, today: string) => api.mergeKehoachRequestProgress(r({ kehoachDueDays: { '': day }, neededDate: day }), prev, today);
  assert.equal(api.kehoachDueSince(move(move(r(), '2026-12-28', '2026-12-28'), '2026-12-30', '2026-12-29')), '2026-12-26');
  assert.equal(api.kehoachDueSince(move(r(), '2026-12-30', '2026-12-25')), '2026-12-30');
  // Đơn cũ đã xong rồi đặt lại: tính từ đơn mới.
  assert.equal(api.kehoachDueSince(move(r({ status: 'DA_XONG', kehoachDueDays: { '': '2026-10-01' } }), '2026-12-30', '2026-12-28')), '2026-12-30');
  // Hai màu: chụp xong màu trễ thì phần còn lại không còn là tồn.
  const two = (done: number[]) => r({ framesCount: 2, selectedLayers: ['Màu A · Film 1/1', 'Màu B · Film 1/1'], completedFrameIndices: done, kehoachDueDays: { '': '2026-12-26', A: '2026-12-26', B: '2027-01-10' } });
  assert.equal(api.kehoachDueSince(two([])), '2026-12-26');
  assert.equal(api.kehoachDueSince(two([0])), '2027-01-10');
  // Cờ tồn
  const here = new Set(['KCC-REQ:M']);
  assert.equal(withBacklogFlag(r(), none, here, '2026-12-27').kehoachLate, true);
  assert.equal(withBacklogFlag(r({ kehoachLate: true }), none, here, '2026-12-26').kehoachLate, undefined);
  assert.equal(withBacklogFlag(r({ status: 'DA_XONG' }), none, here, '2026-12-27').kehoachLate, undefined);
  assert.equal(withBacklogFlag(kept, none, none, '2026-12-26').kehoachLate, true);
  // Đồng bộ bù: lấy phiếu tuần trước mà hệ thống không còn bản ghi; không lấy phiếu đã có, đã chụp, chưa từng lên máy, chưa có mã khung, quá 1 tháng.
  const past = [r({ id: 'KCC-REQ:L' }), r(), r({ id: 'KCC-REQ:XONG' }), r({ id: 'KCC-REQ:BOOK', kehoachDueDays: undefined, plannedDate: undefined, completedFrameIndices: [] }),
    r({ id: 'KCC-REQ:KOMA', kehoachNoFrameCode: true }), r({ id: 'KCC-REQ:CU', kehoachDueDays: { '': '2026-11-01' } })];
  const got = missedBacklogRequests(past, [r()], new Set(['KCC-REQ:XONG']), '2026-12-27');
  assert.deepEqual(got.map((q: any) => [q.id, q.kehoachGone]), [['KCC-REQ:L', true]]);
  // Group size: đủ mọi size, kể cả 0 pcs, không có lịch máy, hoặc Kế hoạch chưa rõ trạng thái.
  const sz = (size: string, o = {}) => r({ id: `KCC-REQ:mtd:77M_G2_SIZE%20${size}:VTS001`, groupSize: `77M_G2_SIZE ${size}`, kehoachSeason: 'SCAVT001', completedFrameIndices: [], ...o });
  const noSchedule = { kehoachDueDays: undefined, plannedDate: undefined, status: 'CHO_XEP' };
  assert.deepEqual(keep([sz('S'), sz('M', noSchedule), sz('L', { ...noSchedule, kehoachSeason: 'SCAVT009' })]).map((q: any) => q.groupSize), ['77M_G2_SIZE S', '77M_G2_SIZE M']);
  assert.deepEqual(missedBacklogRequests([sz('S'), sz('M', noSchedule)], [], new Set(), '2026-12-27').map((q: any) => q.groupSize), ['77M_G2_SIZE S', '77M_G2_SIZE M']);
  const item = (size: string, state: string, jobs: boolean) => ({ machineType: 'mtd', machineLabel: 'MTĐ', khung: `77M_G2_SIZE ${size}`, note: null, firstNeeded: '2026-12-26', firstNeededSource: 'chot', firstMachine: null,
    nhomSize: [size], chupKhung: { state, label: state, deadline: null }, jobCount: jobs ? 1 : 0, prints: [{ printId: 1, print: 'P', ref: 'VTS001', season: 'SCAVT001' }],
    jobs: jobs ? [{ source: 'chot', day: '2026-12-26', machine: 'MTD5', machineType: 'mtd', ref: 'VTS001', season: 'SCAVT001', customer: 'C', model: 'White', pcs: 0 }] : [] });
  const group = api.mapKhungCanChupToPrepRequests({ from: '2026-12-21', to: '2026-12-27', today: '2026-12-27', machines: {},
    items: [item('S', 'chua', true), item('M', 'khong_ro', false), item('L', 'dat', true), item('XL', 'khong_ap_dung', false)] } as any);
  assert.deepEqual(group.pendingRequests.map((q) => q.groupSize).sort(), ['77M_G2_SIZE M', '77M_G2_SIZE S']);
  for (const q of group.pendingRequests) assert.deepEqual(q.kehoachClosedSizes, [{ size: 'L', label: 'đã chụp' }, { size: 'XL', label: 'không cần chụp' }]);
  // Phiếu chưa có mã khung được API bổ sung mã thì phiếu mới thay; đã tích dở thì giữ.
  const noCode = r({ id: 'KCC-REQ:N', groupSize: 'Không có mã khung', kehoachNoFrameCode: true, completedFrameIndices: [] });
  assert.equal(keep([noCode], [r()]).length, 0);
  assert.equal(keep([{ ...noCode, completedFrameIndices: [0] }], [r()]).length, 1);
  // Danh sách: lâu nhất lên đầu; bỏ phiếu đã xong, đã bỏ, và phiếu ngoài Kế hoạch quá 1 tháng.
  const late = (id: string, day: string, o = {}) => r({ id: `KCC-REQ:${id}`, kehoachLate: true, kehoachDueDays: { '': day }, ...o });
  const adHoc = (id: string, day: string) => r({ id, type: 'AD_HOC', plannedDate: day, neededDate: day, kehoachDueDays: undefined });
  assert.deepEqual(
    backlogRequests([late('a', '2026-12-27'), late('b', '2026-12-26'), late('c', '2026-12-20', { status: 'DA_XONG' }), late('d', '2026-12-20', { orderCancelled: true }),
      adHoc('x', '2026-12-25'), adHoc('y', '2026-12-28'), adHoc('z', '2026-11-01')], '2026-12-28').map((q) => q.id),
    ['x', 'KCC-REQ:b', 'KCC-REQ:a']
  );
  // Hai mã hàng chung một mã khung: khung còn lại chỉ đếm một lần.
  const { groupRequestsByStyle } = await import('../src/utils/scheduleGrouping');
  const shared = groupRequestsByStyle([late('s1', '2026-12-26'), late('s2', '2026-12-26', { styleCode: 'TS201' })], false);
  assert.equal(shared.reduce((n, g) => n + g.totalFrames - g.doneFrames, 0), 4);
}

// Đề nghị chụp hỗ trợ
{
  const sup = await import('../src/utils/supportRequests');
  const { mergeStates } = await import('../src/utils/stateMerge');
  const row = (codeMuc: string, soKhung = 1) => ({ bangFilm: '1', lua: '1000', mesh: null, khungDp: null, tieuChuanChup: '15', doDayKhung: null, soLanGat: null, soLanIn: 1, soKhung, codeMuc });
  const print = (o: any) => ({ customer: 'DEC', ref: 'M1', color: 'C1', sku: 'x', than: null, khungChung: [], khungNhomKhac: [],
    sizeGroups: o.code ? [{ groupSizeId: 1, groupSize: 'S-M', sizes: ['S', 'M'], khung: [{ rowId: 1, note: null, khung: { oval: o.code } }] }] : [],
    soKhung: { oval: { soKhung: o.rows.reduce((n: number, q: any) => n + q.soKhung, 0), khungChiTiet: o.rows } }, ...o });
  const resp = { seasonsForRef: [], machines: {}, items: [
    print({ season: 'FW26', printId: 1, print: 'YULEX', code: 'OV1', rows: [row('LOT'), row('MAU', 2)] }),
    print({ season: 'FW26', printId: 2, print: 'YULEX + 2MM', rows: [row('LOT'), row('MAU', 2)] }),
    print({ season: 'SS27', printId: 3, print: 'YULEX', code: 'OV1', rows: [row('LOT'), row('MAU', 3)] }),
    print({ season: 'FW26', printId: 4, print: 'YULEX', color: 'C2', code: 'OV1', rows: [row('KHAC')] }),
  ] } as any;
  assert.deepEqual(sup.seasonsOf(resp), ['FW26', 'SS27']);
  assert.deepEqual(sup.colorsOf(resp, 'FW26'), ['C1', 'C2']);
  // Nút mùa ghi luôn màu đang có lệnh in; lệnh gộp mùa tính cho cả hai mùa.
  const job = (season: string, ...models: string[]) => ({ season, models: models.map((model) => ({ model, note: null, name: null })) });
  const jobs = [job('SS27', 'UGW', 'F9W'), job('SS26, SS27', 'UGW', 'GH0'), job('SS25')];
  assert.deepEqual(['SS27', 'SS26', 'SS25', 'FW26'].map((s) => sup.seasonPlanLabel(s, jobs)),
    ['SS27 - Đang có lệnh in - Màu F9W, GH0, UGW', 'SS26 - Đang có lệnh in - Màu GH0, UGW', 'SS25 - Đang có lệnh in', 'FW26']);
  const [set, ...rest] = sup.tlktFrameSets(resp, 'FW26', 'C1');
  assert.equal(rest.length, 0); // hình in gộp cùng thông số là một bộ
  assert.deepEqual([set.technology, set.frameCode, set.keys.length, set.print], ['Oval', 'OV1', 3, 'YULEX, YULEX + 2MM']);
  assert.equal(sup.tlktFrameSets(resp, 'SS27', 'C1')[0].keys.length, 4);

  const ticket = (o: any = {}) => ({ id: 'T', styleCode: 'm1', machine: 'Oval (OV18)', kehoachSeason: 'FW26', groupSize: 'OV1', status: 'DA_XEP', framesCount: 3,
    frameApprovalKeys: set.keys, selectedLayers: set.labels, ...o }) as any;
  const item = { ...set, picked: [0, 1] };
  const sr = { id: 'HT1', styleCode: 'M1', customer: '', season: 'FW26', items: [item], neededDate: '2026-12-26', neededTime: '15:30', reason: 'Hỗ trợ sản xuất', status: 'CHO', requestedBy: 'A', requestedRole: 'SX_LEAD', requestedAt: '' } as any;
  // Khung đã có phiếu: không tạo thêm. Đã chụp, khác mùa hoặc khác màu: cần phiếu mới.
  assert.deepEqual(sup.resolveSupport(sr, [ticket()]), { links: [{ requestId: 'T', keys: [set.keys[0], set.keys[1]] }], fresh: [] });
  assert.deepEqual(sup.resolveSupport(sr, [ticket({ completedFrameIndices: [0] })]).fresh[0].picked, [0]);
  assert.deepEqual(sup.resolveSupport(sr, [ticket({ kehoachSeason: 'SS27' })]).fresh[0].picked, [0, 1]);
  assert.deepEqual(sup.resolveSupport(sr, [ticket({ status: 'DA_XONG' })]).fresh[0].picked, [0, 1]);
  const [c2] = sup.tlktFrameSets(resp, 'FW26', 'C2');
  assert.equal(sup.resolveSupport({ ...sr, items: [{ ...c2, picked: [0] }] }, [ticket()]).fresh.length, 1);
  // Phiếu gộp hai màu: khung của màu sau có tiền tố hình in.
  const two = ticket({ frameApprovalKeys: [...set.keys, `P4|${c2.keys[0]}`], selectedLayers: [...set.labels, ...c2.labels], framesCount: 4 });
  assert.deepEqual(sup.resolveSupport({ ...sr, items: [{ ...c2, picked: [0] }] }, [two]).links, [{ requestId: 'T', keys: [`P4|${c2.keys[0]}`] }]);
  const made = sup.supportTicket(sr, item, 'ADH1', '2026-12-26', '');
  assert.deepEqual([made.framesCount, made.type, made.adHocReason, made.plannedDate], [2, 'AD_HOC', 'Hỗ trợ sản xuất', '2026-12-26']);
  // Nhắc kiểm tra khi bộ khung chưa có trong kế hoạch: phiếu đã chụp vẫn là có; khác màu, khác công nghệ, phiếu đột xuất là chưa có.
  const miss = (o: any) => sup.setsNotInPlan(sr, [ticket({ type: 'SAN_XUAT', ...o })]).length;
  assert.deepEqual([{}, { status: 'DA_XONG' }, { kehoachSeason: 'SS27' }, { machine: 'K3-01' }, { groupSize: 'OV9' }, { selectedLayers: c2.labels }, { orderCancelled: true }].map(miss), [0, 0, 1, 1, 1, 1, 1]);
  assert.equal(sup.setsNotInPlan(sr, [ticket({ type: 'SAN_XUAT', styleCode: 'M2' }), ticket({ type: 'AD_HOC' })]).length, 1);
  assert.equal(sup.setsNotInPlan(sr, []).length, 0);
  // Số lượng: bản đầu trỏ về phiếu kế hoạch đang mở, bản thêm thành khung riêng phải tích đủ mới xong.
  const many = sup.withCopies(set, { 0: 3, 2: 1 });
  assert.deepEqual([sup.supportFrames({ items: [many] }), sup.setFrameCount(many), new Set(many.keys).size], [4, 3, 5]);
  const split = sup.resolveSupport({ ...sr, items: [many] }, [ticket()]);
  assert.deepEqual(split.links, [{ requestId: 'T', keys: [set.keys[0], set.keys[2]] }]);
  const extra = sup.supportTicket(sr, split.fresh[0], 'ADH2', '2026-12-26', '');
  assert.deepEqual([extra.framesCount, extra.selectedLayers.map((l) => l.split(' · ').pop())], [2, ['Bản 2/3', 'Bản 3/3']]);
  assert.equal(sup.resolveSupport({ ...sr, items: [many] }, [ticket({ frameApprovalKeys: [] })]).fresh[0].picked.length, 2);
  const { physicalFrameKey } = await import('../src/services/kehoachApi');
  assert.equal(physicalFrameKey(extra.frameApprovalKeys![0]), physicalFrameKey(set.keys[0]));
  assert.deepEqual(sup.withCopies(set, { 1: 1 }), { ...set, picked: [1] });
  // Khung dự phòng (12349: TLKT 4 khung, sản xuất chỉ cần 3 khung chính).
  const { isSpareFrame, frameSplitText } = await import('../src/services/kehoachApi');
  const dpRow = (codeMuc: string, soKhung: number, khungDp: string | null) => ({ ...row(codeMuc, soKhung), khungDp });
  const sets349 = (rows: any[]) => sup.tlktFrameSets({ ...resp, items: [print({ season: 'SS27', printId: 9, print: 'AW', code: 'OV9', rows })] } as any, 'SS27', 'C1')[0];
  const s349 = sets349([dpRow('LOT', 1, null), dpRow('MAU', 2, '1 XÉO'), dpRow('PHU', 1, null)]);
  assert.deepEqual([s349.labels.map(isSpareFrame), frameSplitText(s349.labels), frameSplitText(set.labels)], [[false, false, true, false], '3 chính + 1 dự phòng', '']);
  const spareOf = (n: number, dp: string) => sets349([dpRow('M', n, dp)]).labels.filter(isSpareFrame).length;
  assert.deepEqual([spareOf(3, '2 THƯỜNG XÉO'), spareOf(2, '1200 XÉO'), spareOf(2, '1-1000 xéo'), spareOf(1, '1 XÉO'), spareOf(2, '2 XÉO')], [2, 1, 1, 0, 0]);
  const mainOnly = { ...s349, picked: [0, 1, 3] };
  assert.deepEqual([[0, 1, 3], [0, 1, 2, 3], [0], [2]].map((picked) => sup.supportItemText({ ...s349, picked })),
    ['3 khung chính, không chụp dự phòng (TLKT 4 khung)', '3 khung chính, 1 khung dự phòng (TLKT 4 khung)', '1 khung chính (TLKT 4 khung)', '1 khung dự phòng (TLKT 4 khung)']);
  assert.equal(sup.supportItemText(item), '2/3 khung');
  assert.equal(sup.supportItemText(sup.withCopies(s349, { 0: 2, 1: 1, 3: 1 })), '4 khung chính, không chụp dự phòng, có bản chụp thêm (TLKT 4 khung)');
  assert.ok(sup.supportSummary({ season: 'SS27', items: [mainOnly] }).endsWith('3 khung, không chụp dự phòng'));
  const t349 = sup.supportTicket({ ...sr, note: 'gấp' }, mainOnly, 'ADH3', '2026-12-26', '');
  assert.deepEqual([t349.framesCount, t349.note, sup.supportTicket(sr, item, 'ADH4', '2026-12-26', '').note], [3, 'gấp. Không chụp dự phòng (TLKT 4 khung)', undefined]);
  // Chụp đủ các khung đã chọn thì xong, dù phiếu còn khung khác.
  const taken = { ...sr, status: 'NHAN', links: [{ requestId: 'T', keys: [set.keys[0], set.keys[1]] }] };
  assert.equal(sup.supportDone(taken, [ticket({ completedFrameIndices: [0] })]), false);
  assert.equal(sup.supportDone(taken, [ticket({ completedFrameIndices: [0, 1] })]), true);
  assert.equal(sup.supportDone(taken, []), false);
  // Thiếu giờ, giờ đã qua, trùng khung đang chờ.
  const now = '2026-12-26T14:00';
  assert.equal(sup.supportProblem(sr, [], now), null);
  assert.match(sup.supportProblem({ ...sr, neededTime: '' }, [], now)!, /Chọn ngày và giờ/);
  assert.match(sup.supportProblem({ ...sr, neededTime: '14:00' }, [], now)!, /đã qua/);
  assert.match(sup.supportProblem(sr, [sr], now)!, /đã có đề nghị/);
  assert.equal(sup.supportProblem({ ...sr, items: [{ ...set, picked: [2] }] }, [sr], now), null);
  assert.equal(sup.supportProblem(sr, [{ ...sr, status: 'RUT' }], now), null);
  // Dữ liệu cũ bị báo "không kịp": quay lại chờ nhận, chặn gửi trùng như đề nghị đang mở.
  const old = [{ ...sr, status: 'KHONG_KIP', answeredBy: 'PB', answeredAt: 'x' }] as any;
  assert.deepEqual(sup.reviveDeclined(old).map((q) => [q.status, q.answeredBy, sup.isOpenSupport(q)]), [['CHO', undefined, true]]);
  assert.equal(sup.reviveDeclined([sr]).length, 1);
  const clean = [sr];
  assert.equal(sup.reviveDeclined(clean), clean);
  assert.equal(sup.pruneSupportRequests([sr], '2027-01-27').length, 0);
  // Hai máy gửi cùng lúc: giữ cả hai.
  assert.equal(mergeStates({ supportRequests: [] as any[] }, { supportRequests: [sr] }, { supportRequests: [{ ...sr, id: 'HT2' }] }).supportRequests.length, 2);
}

// 23. Đề nghị mẫu nhập tay, theo các cột của sheet Mẫu.
{
  const { buildSampleRequest, sampleProblems, draftFromSample, canChangeSample, canWithdrawSample, applySampleDraft, sampleRows, sampleSheetOf, sampleState } = await import('../src/utils/sampleRequests');
  const meta0 = { id: 'x', by: 'Hoa', at: 'moi', requester: 'Hoa' };
  const { sharesFrameSet } = await import('../src/utils/frameSet');
  const { groupRequestsByStyle } = await import('../src/utils/scheduleGrouping');
  const { applySampleRows } = await import('../src/store/useKhungBanStore');
  const { parseSampleExcelFile } = await import('../src/utils/excelUtils');
  const { resolvePermissions } = await import('../src/auth/permissions');
  const { addIsoDays, TODAY } = await import('../src/data/seedData');
  const line = { detail: 'AW1', frames: 1, frameSize: '45*65', film: 'BL GIA', mesh: '1200', standard: 'TPL', thickness: '152', note: 'ĐÃ CỘNG LỤA' };
  const d = { styleCode: ' M01 ', customer: 'ARENA', season: 'SS28', technology: 'K3', neededDate: '2026-12-31', neededTime: '08:00', urgent: true, reshoot: '',
    lines: [line, { ...line, film: '1/1', mesh: '1200 XÉO', frames: 2 }] };
  const now = '2026-12-30T10:00';
  const r = buildSampleRequest(d, { id: 'MAU-TAY-1', by: 'Lan (@lan)', at: '30/12/2026 10:00', requester: 'Lan' });
  assert.deepEqual([r.sampleSheet?.requester, r.sampleSheet?.requestedAt], ['Lan', '30/12/2026 10:00']); // theo tài khoản và giờ hệ thống
  assert.deepEqual([r.type, r.status, r.styleCode, r.machine, r.artworkCode, r.framesCount, r.plannedDate, r.neededTime, r.urgent, r.createdBy, r.note],
    ['MAU', 'DA_XEP', 'M01', 'K3', 'AW1', 3, '2026-12-31', '08:00', true, 'Lan (@lan)', 'ĐÃ CỘNG LỤA | Mùa: SS28']);
  // Nhãn khung giống nhãn đọc từ file, để Phòng Bảng xem như cũ.
  assert.deepEqual(r.selectedLayers, [
    'Film BL GIA · Khung 45*65 · Lụa 1200 · TC TPL · 152',
    'Film 1/1 · Khung 45*65 · Lụa 1200 XÉO · TC TPL · 152 (#1/2)',
    'Film 1/1 · Khung 45*65 · Lụa 1200 XÉO · TC TPL · 152 (#2/2)',
  ]);
  assert.deepEqual(draftFromSample(r), { ...d, styleCode: 'M01' });

  // Ô bắt buộc của phần chung và từng dòng khung.
  assert.deepEqual(sampleProblems(d, [], now), {});
  assert.deepEqual(Object.keys(sampleProblems({ ...d, styleCode: ' ', customer: '', technology: '', neededDate: '', neededTime: '', lines: [line, { ...line, frames: NaN, frameSize: '', film: ' ' }] }, [], now)).sort(),
    ['customer', 'lines.1.film', 'lines.1.frameSize', 'lines.1.frames', 'neededDate', 'neededTime', 'styleCode', 'technology']);
  assert.ok(sampleProblems({ ...d, lines: [{ ...line, frames: 1.5 }] }, [], now)['lines.0.frames']);
  assert.match(sampleProblems({ ...d, lines: [{ ...line, frames: 30 }, { ...line, frames: 21 }] }, [], now)['lines.1.frames'], /50/);
  assert.ok(sampleProblems({ ...d, neededDate: '2026-12-29' }, [], now).neededDate);
  assert.ok(sampleProblems({ ...d, neededDate: '2026-12-30', neededTime: '09:00' }, [], now).neededTime);

  // Trùng với đề nghị đang mở, không phân biệt hoa thường và khoảng trắng.
  assert.match(sampleProblems({ ...d, styleCode: 'm01' }, [r], now).styleCode, /của Lan,/);
  assert.deepEqual(sampleProblems(d, [r], now, 'MAU-TAY-1'), {});
  assert.deepEqual(sampleProblems(d, [{ ...r, status: 'DA_XONG' }], now), {});
  assert.deepEqual(sampleProblems({ ...d, technology: 'Oval' }, [r], now), {});
  assert.deepEqual([r, { ...r, completedFrameIndices: [0] }, { ...r, status: 'DA_XONG' as const }, { ...r, id: 'MAU-AUTO-1' }].map((q) => [canChangeSample(q), canWithdrawSample(q)]), [[true, true], [false, false], [false, false], [true, false]]);

  // Tổng quan: đếm khung đã chụp theo từng dòng.
  const part = { ...r, completedFrameIndices: [0, 2] };
  assert.deepEqual(sampleRows(part).map((l) => [l.film, l.done, l.frames]), [['BL GIA', 1, 1], ['1/1', 1, 2]]);
  assert.deepEqual([r, part, { ...r, status: 'DA_XONG' as const }].map(sampleState), ['CHUA', 'DANG', 'XONG']);
  // Phiếu nạp trước khi có chi tiết dòng: tách lại các cột từ nhãn khung và ghi chú, không dồn vào cột Film.
  const old = { ...part, sampleSheet: undefined };
  assert.deepEqual(sampleRows(old).map(({ done, ...l }) => [done, l]), [
    [1, { ...line, detail: 'AW1' }],
    [1, { ...line, detail: '', note: '', film: '1/1', mesh: '1200 XÉO', frames: 2 }],
  ]);
  assert.deepEqual([sampleSheetOf(old).season, sampleSheetOf(old).requestedAt], ['SS28', '']); // giờ nạp file không phải giờ đề nghị
  assert.equal(sampleSheetOf({ ...old, note: 'Đề nghị: NHI | Ưu tiên: TRUNG_BINH' }).requester, 'NHI');
  assert.deepEqual(sampleRows({ ...old, selectedLayers: ['4 màu theo file mẫu'], framesCount: 1 }).map((l) => l.film), ['4 màu theo file mẫu']);

  // Chụp lần hai không tự xong theo lần một; mẫu khác, và lệnh sản xuất trùng mã, không gộp vào nhau.
  assert.equal(sharesFrameSet({ ...r, id: 'MAU-TAY-2', neededDate: '2027-01-05' }, r), false);
  const other = buildSampleRequest({ ...d, styleCode: 'M02' }, { id: 'MAU-TAY-3', by: 'Lan', at: '', requester: 'Lan' });
  const production = { ...r, id: 'KCC-REQ:1', type: 'SAN_XUAT' as const, kehoachNoFrameCode: true };
  assert.equal(groupRequestsByStyle([r, other, production], false).length, 3);
  assert.deepEqual(groupRequestsByStyle([r, { ...r, id: 'MAU-TAY-2' }], false).map((g) => g.totalFrames), [6]);

  // File Mẫu: giữ đủ cột theo từng dòng; phiếu đã nạp trước đó được bổ sung chi tiết.
  const XLSX = await import('xlsx');
  const head = ['NGÀY ĐN', 'GIỜ ĐN', 'NGÀY CẦN\n KHUNG', 'KHUNG GIỜ', 'NGƯỜI \nĐỀ NGHỊ', 'KHÁCH HÀNG', 'MÙA', 'REF', 'CHI TIẾT - KÍCH THƯỚC HÌNH IN', 'SỐ \nKHUNG', 'CÔNG \nNGHỆ', 'KÍCH THƯỚC \nKHUNG', 'FILM', 'LỤA ', 'TIÊU CHUẨN \nCHỤP', 'ĐỘ \nDÀY (um)', 'NOTE', 'CHỤP LẠI\nGHI RÕ LÝ DO', 'ĐÃ XẾP KH CHỤP', 'đã hoàn thành'];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head,
    ['30/12/2099', '9H', '31/12/2099', '8H', 'NHI', 'ARENA', 'SS28', 'M01', 'AW1', 1, 'K3', '45*65', 'BL GIA', '1200', 'TPL', '152', 'ĐÃ CỘNG LỤA', '', 'X', 'X'],
    ['30/12/2099', '9H', '31/12/2099', '8H', 'NHI', 'ARENA', 'SS28', 'M01', 'AW1', 2, 'K3', '45*65', '1/1', '1200 XÉO', 'TPL', '152', 'ĐÃ CỘNG LỤA', '', 'X', ''],
  ]), 'MẪU');
  const parsed = await parseSampleExcelFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'mau.xlsx'));
  assert.equal(parsed.valid, true);
  const imported = applySampleRows({ requests: [], days: [], currentRole: 'ADMIN' } as any, parsed.rows, 'INKAVA_MAU', true, '').requests;
  assert.deepEqual(imported[0].sampleSheet, { requestedAt: '30/12/2099 9H', season: 'SS28', requester: 'NHI', reshoot: '', lines: d.lines });
  assert.deepEqual(imported[0].selectedLayers, r.selectedLayers);
  assert.deepEqual(sampleRows(imported[0]).map((l) => l.done), [1, 0]);
  const again = applySampleRows({ requests: [{ ...imported[0], sampleSheet: undefined }], days: [], currentRole: 'ADMIN' } as any, parsed.rows, 'INKAVA_MAU', true, '');
  assert.deepEqual([again.added.length, again.updated, again.requests[0].sampleSheet?.lines.length], [0, 1, 2]);
  assert.equal(applySampleRows({ requests: again.requests, days: [], currentRole: 'ADMIN' } as any, parsed.rows, 'INKAVA_MAU', true, '').updated, 0);
  // Mẫu xong đã lâu: không nạp thành phiếu mới, chỉ bổ sung chi tiết cho phiếu cũ khớp từng khung.
  const oldBook = XLSX.utils.book_new();
  const oldDay = addIsoDays(TODAY, -20).split('-').reverse().join('/');
  XLSX.utils.book_append_sheet(oldBook, XLSX.utils.aoa_to_sheet([head, [oldDay, '9H', oldDay, '8H', 'NHI', 'ARENA', 'SS28', 'M09', 'AW1', 1, 'K3', '45*65', 'BL GIA', '1200', 'TPL', '152', 'ĐÃ CỘNG LỤA', '', 'X', 'X'],
    [TODAY.split('-').reverse().join('/'), '9H', TODAY.split('-').reverse().join('/'), '8H', 'NHI', 'ARENA', '', 'M10', '', 1, 'K3', '45*65', '1/1', '1200', 'TPL', '152', '', '', 'X', '']]), 'MẪU');
  const oldParsed = await parseSampleExcelFile(new File([XLSX.write(oldBook, { type: 'array', bookType: 'xlsx' })], 'mau.xlsx'));
  assert.deepEqual([oldParsed.rows.map((q) => q.maMau), oldParsed.history?.map((q) => q.maMau)], [['M10'], ['M09']]);
  const shotLong = { ...imported[0], id: 'MAU-AUTO-9', styleCode: 'M09', neededDate: addIsoDays(TODAY, -20), status: 'DA_XONG' as const, framesCount: 1, selectedLayers: [r.selectedLayers[0]], sampleSheet: undefined };
  const filled = applySampleRows({ requests: [shotLong], days: [], currentRole: 'ADMIN' } as any, [...oldParsed.rows, ...oldParsed.history!], 'INKAVA_MAU', true, '');
  assert.deepEqual([filled.added.map((q) => q.styleCode), filled.updated], [['M10'], 1]);
  assert.deepEqual({ ...filled.requests[1], sampleSheet: undefined }, shotLong);
  assert.equal(filled.requests[1].sampleSheet?.requester, 'NHI');
  // Sửa phiếu nạp từ file (sai năm): giữ bản sửa khi đọc lại file, không tạo lại phiếu cũ; giữ người và giờ đề nghị trong file.
  const wrong = { ...r, id: 'MAU-AUTO-7', styleCode: 'M10', neededDate: '2026-01-02', plannedDate: '2026-01-02', createdAt: 'lúc nạp', sampleSheet: { ...r.sampleSheet!, requestedAt: '30/12/2026 09:00', requester: 'NHI' } };
  const fixDraft = { ...draftFromSample(wrong), neededDate: '2027-01-02' };
  const [fixed] = applySampleDraft([wrong], fixDraft, meta0, now, wrong.id)!;
  assert.deepEqual([fixed.id, fixed.neededDate, fixed.plannedDate, fixed.sampleSheet?.requestedAt, fixed.sampleSheet?.requester], ['MAU-AUTO-7', '2027-01-02', '2027-01-02', '30/12/2026 09:00', 'NHI']);
  const fileRow = { ...oldParsed.rows[0], maMau: 'M10', khachHang: wrong.customer, ngayCanMau: '2026-01-02', congNghe: wrong.machine, soMau: 1, frameDetails: ['Film cũ'], doneFrameIndices: [] as number[], sampleSheet: { ...oldParsed.rows[0].sampleSheet!, lines: [line] } };
  const reread = (row: typeof fileRow) => applySampleRows({ requests: [fixed], days: [], currentRole: 'ADMIN' } as any, [row], 'INKAVA_MAU', true, '');
  assert.deepEqual([reread(fileRow).added.length, reread(fileRow).updated, reread(fileRow).requests[0]], [0, 0, fixed]);
  assert.equal(reread({ ...fileRow, ngayCanMau: '2027-01-02' }).added.length, 0); // Phòng Mẫu sửa luôn trong file
  assert.equal(reread({ ...fileRow, doneFrameIndices: [0] }).requests[0].status, 'DA_XONG'); // file ghi xong hết thì vẫn tính xong
  // Mẫu đã trễ: sửa thông tin khác mà không phải dời ngày; ngày Phòng Bảng đã xếp giữ nguyên.
  const moved = { ...wrong, plannedDate: '2027-01-05' };
  assert.equal(applySampleDraft([moved], { ...draftFromSample(moved), season: 'FW27' }, meta0, now, moved.id)?.[0].plannedDate, '2027-01-05');
  // Dòng trùng với đề nghị nhập tay: không tạo phiếu thứ hai, không đè.
  const mine = { ...r, neededDate: '2099-12-31', framesCount: 3 };
  const fromFile = applySampleRows({ requests: [mine], days: [], currentRole: 'ADMIN' } as any, parsed.rows, 'INKAVA_MAU', true, '');
  assert.deepEqual([fromFile.added.length, fromFile.updated, fromFile.requests[0]], [0, 0, mine]);

  // Một ref hai hình in (309423): mỗi hình in một phiếu, ô chi tiết trống theo dòng trên.
  {
    const parse = async (body: unknown[][]) => {
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([head, ...body]), 'MẪU');
      return (await parseSampleExcelFile(new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'mau.xlsx'))).rows;
    };
    const fileLine = (detail: string, frames: number, film: string, x: string, hour = '8H') =>
      ['30/12/2099', '9H', '31/12/2099', hour, 'NHI', 'ARENA', 'SS27', '309423', detail, frames, 'BÀN', '45*65', film, '1200', 'TPL', '140', '', '', 'X', x];
    const two = await parse([fileLine('AW CẦU VỒNG', 1, 'BL=', 'X'), fileLine('', 3, 'P1.5', 'X'), fileLine('AW SƯ TỬ', 1, 'BL=', '', '14H'), fileLine('aw sư  tử', 7, '1.7', '')]);
    assert.deepEqual(two.map((q) => [q.hinhIn, q.soMau, q.doneFrameIndices?.length ?? 0]), [['AW CẦU VỒNG', 4, 4], ['AW SƯ TỬ', 8, 0]]);
    const load = (requests: any[], rows = two) => applySampleRows({ requests, days: [], currentRole: 'ADMIN' } as any, rows, 'INKAVA_MAU', true, 'nay');
    const brief = (list: any[]) => list.map((q) => [q.artworkCode, q.status, q.completedFrameIndices?.length ?? 0, q.framesCount, q.neededTime]);
    const fresh = load([]);
    const want = [['AW CẦU VỒNG', 'DA_XONG', 4, 4, '8H'], ['AW SƯ TỬ', 'DA_XEP', 0, 8, '14H']];
    assert.deepEqual(brief(fresh.requests), want);
    assert.deepEqual([load(fresh.requests).added.length, load(fresh.requests).updated], [0, 0]);
    assert.equal(sharesFrameSet(fresh.requests[0], { ...fresh.requests[1], groupSize: fresh.requests[0].groupSize }), false);
    assert.equal(groupRequestsByStyle(fresh.requests, false).length, 2);

    // Phiếu cũ đang gộp 12 khung: tách ra, dấu tích theo đúng vị trí dù hai hình in có nhãn khung giống nhau.
    const [cv, st] = fresh.requests;
    const merged = { ...cv, id: 'MAU-AUTO-CU', status: 'DA_XEP' as const, framesCount: 12, completedFrameIndices: [0, 1, 2, 3, 6], completedAt: undefined, completedBy: undefined,
      selectedLayers: [...cv.selectedLayers, ...st.selectedLayers], sampleSheet: { ...cv.sampleSheet!, lines: [...cv.sampleSheet!.lines, ...st.sampleSheet!.lines] } };
    const cut = load([merged]);
    assert.deepEqual([brief(cut.requests), cut.added.length], [[want[0], ['AW SƯ TỬ', 'DA_XEP', 1, 8, '14H']], 0]);
    assert.deepEqual([cut.requests[0].id, cut.requests[1].id, cut.requests[1].completedFrameIndices], ['MAU-AUTO-CU', st.id, [2]]);
    assert.deepEqual([load(cut.requests).added.length, load(cut.requests).updated], [0, 0]);
    assert.deepEqual(brief(load([{ ...merged, sampleSheet: undefined }]).requests), brief(cut.requests)); // phiếu chưa lưu từng dòng
    // Máy còn mở bản cũ gộp lại cả hai phiếu: lần đọc sau tách lại, không sinh phiếu thứ ba.
    assert.deepEqual(brief(load([{ ...merged, completedFrameIndices: [0, 1, 2, 3] }, { ...merged, id: st.id, completedFrameIndices: [0, 1, 2, 3] }]).requests), want);
    // Phòng Mẫu đã sửa tay lúc còn gộp: để nguyên, không tạo thêm.
    const byHand = { ...merged, sampleFileKey: JSON.stringify(['309423', 'ARENA', '2099-12-31', 'BÀN']) };
    assert.deepEqual([load([byHand]).requests, load([byHand]).added.length], [[byHand], 0]);

    // Bản cũ đổi máy của mẫu theo lịch sản xuất cùng ref (BÀN thành Oval): trả lại máy, tách, và gộp phiếu trùng đã lỡ sinh ra.
    const baseId = 'MAU-AUTO-' + (() => { let h = 5381; const t = JSON.stringify(['309423', 'ARENA', '2099-12-31', 'BÀN']); for (let i = 0; i < t.length; i += 1) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36).toUpperCase(); })();
    const oval = { ...merged, id: baseId, machine: 'Oval (OV24) / Oval (OV28)' };
    for (const start of [[oval], [cv, st, oval], [oval, ...fresh.requests.map((q) => ({ ...q, machine: oval.machine }))]]) {
      const healed = load(start);
      assert.deepEqual([healed.requests.map((q) => [q.artworkCode, q.machine, q.status, q.completedFrameIndices?.length ?? 0]).sort(), healed.added.length],
        [[['AW CẦU VỒNG', 'BÀN', 'DA_XONG', 4], ['AW SƯ TỬ', 'BÀN', 'DA_XEP', 1]], 0]);
      assert.deepEqual([load(healed.requests).added.length, load(healed.requests).updated], [0, 0]);
    }

    // File sửa chữ ở ô chi tiết: vẫn là phiếu cũ.
    const typo = await parse([fileLine('AW CẦU VỒNG', 1, 'BL=', 'X'), fileLine('', 3, 'P1.5', 'X'), fileLine('AW SƯ TỬ V2', 1, 'BL=', '', '14H'), fileLine('', 7, '1.7', '')]);
    const fixedName = load(fresh.requests, typo);
    assert.deepEqual([fixedName.added.length, fixedName.requests.map((q) => [q.id, q.artworkCode])], [0, [[cv.id, 'AW CẦU VỒNG'], [st.id, 'AW SƯ TỬ V2']]]);
    // Đã chụp mà film khác thì là hình in mới.
    const swap = await parse([fileLine('AW KHÁC', 2, 'BL=', '')]);
    assert.deepEqual(load([cv], swap).added.map((q) => q.artworkCode), ['AW KHÁC']);

    // Nhập tay: hình in khác không bị chặn, trùng hình in thì chặn; một form hai hình in thành hai phiếu.
    const m2 = { id: 'MAU-TAY-20', by: 'Hoa', at: 'moi', requester: 'Hoa' };
    const second = { ...d, lines: [{ ...line, detail: 'AW2' }] };
    assert.deepEqual(sampleProblems(second, [r], now), {});
    assert.ok(sampleProblems({ ...d, lines: [{ ...line, detail: 'aw1' }] }, [r], now).styleCode);
    const both = { ...d, lines: [line, { ...line, detail: 'AW2', frames: 3 }] };
    assert.deepEqual(applySampleDraft([], both, m2, now)!.map((q) => [q.id, q.artworkCode, q.framesCount]), [['MAU-TAY-20', 'AW1', 1], ['MAU-TAY-20-2', 'AW2', 3]]);
    assert.deepEqual(applySampleDraft([r], { ...both, lines: [both.lines[1], line] }, m2, now, r.id)!.map((q) => [q.id, q.artworkCode]), [['MAU-TAY-20', 'AW2'], [r.id, 'AW1']]);
  }

  // Gửi, sửa.
  const meta = { id: 'MAU-TAY-9', by: 'Hoa', at: 'moi', requester: 'Hoa' };
  assert.deepEqual(applySampleDraft([other], d, meta, now)!.map((q) => q.id), ['MAU-TAY-9', 'MAU-TAY-3']);
  const edited = applySampleDraft([other, r], { ...d, lines: [line] }, meta, now, 'MAU-TAY-1')!;
  assert.deepEqual([edited[1].id, edited[1].createdBy, edited[1].createdAt, edited[1].framesCount, edited[1].sampleSheet?.requester], ['MAU-TAY-1', 'Lan (@lan)', '30/12/2026 10:00', 1, 'Lan']);
  assert.equal(applySampleDraft([r], d, meta, now), null);
  assert.equal(applySampleDraft([], d, meta, now, 'MAU-TAY-1'), null);
  assert.equal(applySampleDraft([{ ...r, completedFrameIndices: [0] }], { ...d, lines: [line] }, meta, now, 'MAU-TAY-1'), null);

  // Hai mục của Phòng Mẫu; tài khoản đã chỉnh quyền từ trước cũng có mục mới, bộ phận khác thì không.
  assert.deepEqual(resolvePermissions('SAMPLE_TEAM').allowedTabs, ['samples', 'dashboard']);
  assert.deepEqual(resolvePermissions('SAMPLE_TEAM', { baseRev: 4, allowedTabs: ['dashboard'] }).allowedTabs, ['samples', 'dashboard']);
  assert.equal(resolvePermissions('ADMIN').allowedTabs.includes('samples'), false);
}

{
  // Hỗ trợ > kế hoạch > mẫu; mẫu khẩn vẫn sau kế hoạch, phiếu kế hoạch được đề nghị hỗ trợ lên đầu.
  const { shootTier } = await import('../src/utils/prepSchedule');
  const list = [{ id: 'mau', type: 'MAU', urgent: true }, { id: 'kh', type: 'SAN_XUAT' }, { id: 'kh-hotro', type: 'SAN_XUAT' }, { id: 'dx', type: 'AD_HOC' }] as const;
  const support = new Set(['kh-hotro']);
  assert.deepEqual([...list].sort((a, b) => shootTier(a, support) - shootTier(b, support)).map((r) => r.id), ['kh-hotro', 'dx', 'kh', 'mau']);
}

// Soát logic 30/12: phiếu báo thiếu, khung đã gỡ bản, dòng hỗ trợ, thiếu khung, trùng đuôi mã, khung sắp chạy, cuối tháng.
{
  const t = await import('../src/utils/screenRoomTick');
  const { reopenStripped, strippedAfterShot } = await import('../src/utils/frameSet');
  const { monthsAgoIso, nextPrintDay } = await import('../src/utils/demandScope');
  const { sameCustomer } = await import('../src/utils/screenRoomStatus');
  const req = (o = {}) => ({ id: 'KCC-REQ:x', styleCode: 'LCB-TE8136', customer: 'LACOSTE · FW26', machine: 'Oval (OV18)', groupSize: '315OV_G2_OR', neededDate: '2026-12-30', status: 'DA_XEP',
    framesCount: 4, selectedLayers: ['Màu A1 · x', 'Màu A1 · y', 'Màu B1 · x', 'Màu B1 · y'], ...o }) as any;
  const line = (o = {}) => ({ sheet: 'NANG-LUC-CHUP-BANG', ref: '8136', customer: '', technology: 'OVAL', color: '', groupSize: '', note: '', frames: '4', date: '2026-12-29', shotCompleted: true, ...o }) as any;
  const byColor = (lines: any[], o = {}) => { const r = t.tickRequestByScreenColors(req(o), new Map([['8136', lines]]), '2026-11-01', 'x')!.req; return [r.status, r.completedFrameIndices?.length ?? 0, r.screenTickNote]; };
  assert.deepEqual(byColor([line()], { screenTickNote: 'cũ' }), ['DA_XONG', 4, undefined]);
  assert.deepEqual(byColor([line({ frames: '2' })]), ['DA_XEP', 0, 'Phòng Bảng đã tô xanh 2 khung, không ghi màu; kế hoạch cần 4 khung cho 2 màu']);
  assert.deepEqual(byColor([line({ note: 'HỖ TRỢ' })]), ['DA_XEP', 0, undefined]);
  assert.deepEqual(byColor([line(), line({ note: 'HỖ TRỢ', shotCompleted: false })]).slice(0, 2), ['DA_XONG', 4]);
  assert.deepEqual(byColor([line({ color: 'A1', frames: '2' }), line({ color: 'B1', frames: '1' })]), ['DA_XEP', 2, 'Phòng Bảng đã tô xanh màu B1 1 khung; kế hoạch cần 2 khung']);

  const plain = req({ selectedLayers: ['1', '2', '3', '4'] });
  const byRef = (lines: any[]) => { const r = t.completeRequestByShot(plain, t.getShotEntries(lines, '2026-11-01'), '2026-11-01', 'x'); return r && [r.status, r.screenTickNote]; };
  assert.deepEqual(byRef([line({ frames: '3' }), line({ frames: '1' })]), ['DA_XONG', undefined]);
  assert.deepEqual(byRef([line({ frames: '3' })]), ['DA_XEP', 'Phòng Bảng đã tô xanh 3 khung; kế hoạch cần 4 khung']);
  assert.equal(byRef([line({ note: 'HỖ TRỢ' })]), null);
  assert.equal(byRef([line({ customer: 'NIKE' })]), null);
  assert.deepEqual([sameCustomer('DEC', 'Decathlon'), sameCustomer('', 'NIKE'), sameCustomer('DEC', 'NIKE')], [true, true, false]);

  assert.equal(t.isDamagedOrReplacementRequest(req({ id: 'REQ-1' })), true);
  assert.equal(t.isDamagedOrReplacementRequest(req()), false);

  const done = req({ status: 'DA_XONG', completedAt: '10/10/2026 10:00', completedFrameIndices: [0, 1, 2, 3] });
  const strip = (o = {}) => [{ status: 'DA_HUY', condition: 'OK', styleCode: 'LCB-TE8136', groupSize: '315OV_G2_OR', machineTech: 'Oval', executedAt: '02/12/2026 08:00', ...o }] as any;
  const again = reopenStripped(done, strip());
  assert.deepEqual([again.status, again.completedFrameIndices, again.screenTickManual, again.screenTickNote], ['CHO_XEP', [], true, 'Khung cũ đã gỡ bản 02/12/2026, phải chụp mới']);
  // Chụp lại sau khi gỡ (kể cả cùng ngày), khung hỏng có phiếu bù riêng, mới duyệt chưa gỡ, khác công nghệ: giữ Đã xong.
  assert.equal(strippedAfterShot({ ...done, completedAt: '02/12/2026 09:00' }, strip()), undefined);
  for (const o of [{ condition: 'NG' }, { status: 'DA_DUYET_CHO_HUY' }, { machineTech: 'K3' }, { groupSize: 'KHAC' }]) assert.equal(reopenStripped(done, strip(o)), done);

  const soon = nextPrintDay([{ styleCode: 'A', productionDate: '2026-12-31', groupSizes: [{ groupSize: 'KH1' }] }, { styleCode: 'B', productionDate: '2026-12-02', groupSizes: [{ groupSize: 'KH2' }] }] as any, [{ ref: 'C', day: '2027-01-05', frameCode: 'KH3' }], '2026-12-30');
  assert.deepEqual([soon('A', 'x'), soon('Z', 'KH1'), soon('B', 'KH2'), soon('C', ''), soon('Z', 'KH3')], ['2026-12-31', '2026-12-31', '', '2027-01-05', '2027-01-05']);

  // Khung trong kho chờ hủy: hết lịch in lên trước, bộ có phiếu hủy đang mở thì ẩn, đã gỡ rồi chụp lại thì hiện lại.
  const { stockFrameRows } = await import('../src/utils/stockDisposal');
  const rec = (styleCode: string, groupSize: string, verifiedAt: string, machineTech = 'Oval') => ({ id: `${styleCode}|${machineTech.toUpperCase()}|${groupSize}`, styleCode, machineTech, groupSize, verifiedAt, verifiedBy: 'x', source: 'SHOT', okBy: 'TLKT' });
  const dis = (styleCode: string, groupSize: string, status: string, o = {}) => ({ styleCode, groupSize, status, machineTech: 'Oval', ...o });
  const stock = (disposals: any[]) => stockFrameRows({
    verifiedFrames: [rec('C', 'KH3', '05/12/2026'), rec('M', 'KHM', '20/12/2026'), rec('N', 'KHM', '10/12/2026'), rec('M', 'KHM', '21/12/2026', 'K3')] as any, disposals,
    requests: [{ id: 'R', styleCode: 'N', machine: 'Oval', groupSize: 'KHM', status: 'DA_XONG', customer: 'KH', artworkCode: 'AW', framesCount: 6 }] as any, demands: [],
  }, soon, '2026-12-30');
  assert.deepEqual(stock([]).map((r) => [r.styleCode, r.machineTech, r.printDay, r.framesCount, r.sharedWith.join()]),
    [['N', 'Oval', '', 6, 'M'], ['M', 'Oval', '', undefined, 'N'], ['M', 'K3', '', undefined, ''], ['C', 'Oval', '2027-01-05', undefined, '']]);
  for (const st of ['CHO_DUYET_OK', 'CHO_DUYET_NG', 'DA_DUYET_CHO_HUY']) assert.deepEqual(stock([dis('M', 'KHM', st)]).map((r) => r.styleCode + r.machineTech), ['NOval', 'MK3', 'COval']);
  assert.equal(stock([dis('M', 'KHM', 'DA_HUY')]).length, 4);
  assert.deepEqual(stock([dis('N', 'KHM', 'TU_CHOI_GIU_KHUNG', { keepUntilDate: '2027-01-31' })]).map((r) => r.keptUntil), ['2027-01-31', undefined, undefined, undefined]);
  assert.deepEqual([['2027-03-31', 1], ['2028-03-30', 1], ['2027-05-31', 1], ['2026-12-30', 1], ['2027-01-31', 2]].map(([d, n]) => monthsAgoIso(d as string, n as number)), ['2027-02-28', '2028-02-29', '2027-04-30', '2026-11-30', '2026-11-30']);
}

// Kho chứa khung: chỉ bộ khớp TLKT hoặc có người kiểm mới tính là có trong kho.
{
  const { checkStockRecord, checkTicketTlkt, dropWrongTechStock, inStock, ticketMachine } = await import('../src/utils/stockTlkt');
  const { stockFrameRows } = await import('../src/utils/stockDisposal');
  const row = (bangFilm: string, lua: string, soKhung: number, codeMuc = 'M', soKhungDp = 0) => ({ bangFilm, lua, mesh: null, khungDp: soKhungDp ? `${soKhungDp} XÉO` : null, soKhungDp, tieuChuanChup: 'TPL', doDayKhung: '135', soLanGat: '2', soLanIn: 1, soKhung, codeMuc });
  const item = (color: string, rows: any[], season = 'SS27', code = 'KH1') => ({ ref: 'A', color, season, print: 'P', printId: 1, than: null, sizeGroups: [{ groupSizeId: 1, groupSize: 'S', sizes: ['S'], khung: [{ rowId: 1, khung: { oval: code }, note: null }] }], khungChung: [], khungNhomKhac: [], soKhung: { oval: { soKhung: rows.reduce((n, r) => n + r.soKhung, 0), khungChiTiet: rows } } });
  const v = { id: 'A|OVAL|KH1', styleCode: 'A', machineTech: 'Oval', groupSize: 'KH1', verifiedAt: '05/12/2026', verifiedBy: 'x', source: 'SHOT' } as any;
  const check = (framesCount: number, items: any[], customer = 'KH · SS27') => checkTicketTlkt({ framesCount, customer }, v, { items } as any);
  // RED: 6 khung theo TLKT, 5 khung khi gộp hai dòng mực cùng film 1/1, lụa 1200. BLUE: 6 khung.
  const red = item('RED', [row('BL', '1000', 1), row('1/1', '1200', 1, 'LÓT'), row('1/1', '1200', 1, 'MÀU'), row('2/2', '1500', 3, 'MÀU', 1)]);
  const blue = item('BLUE', [row('BL', '1000', 1), row('9/9', '1200', 5)]);
  assert.deepEqual([6, 12, 5, 7, 8, 13, 4, 1].map((n) => check(n, [red, blue]).ok), [true, true, true, true, false, true, false, false]);
  assert.equal(check(5, [item('RED', [row('BL', '1000', 2), row('2/2', '1500', 4, 'MÀU', 1)])]).note, 'Thiếu khung dự phòng: phiếu 5, TLKT 6 khung');
  assert.equal(check(6, [red], 'KH · FW26').note, 'Đúng số khung nhưng TLKT của mùa khác');
  assert.equal(check(6, [red], 'KH · SS26, SS27').ok, true);
  assert.equal(check(6, [item('RED', [row('BL', '1000', 6)], 'SS27', 'KHAC')]).note, 'TLKT không có mã khung này');
  assert.equal(check(6, []).note, 'Chưa có TLKT');

  // Công nghệ lấy từ mã phiếu, không theo cột máy đã bị đổi.
  const ticket = { id: 'KCC-REQ:oval:KH1:A', type: 'SAN_XUAT', styleCode: 'A', machine: 'Bàn (B1)', groupSize: 'KH1', framesCount: 6, customer: 'KH · SS27', status: 'DA_XONG' } as any;
  assert.deepEqual([ticketMachine(ticket), ticketMachine({ id: 'MAU-1', machine: 'K3' })], ['Oval', 'K3']);
  // Máy trên phiếu: đúng công nghệ gốc, không mượn máy của công nghệ khác cùng mã hàng.
  const { withLiveMachine } = await import('../src/utils/stockTlkt');
  const { TODAY } = await import('../src/data/seedData');
  const live = [{ technology: 'ban', technologyLabel: 'Bàn', machine: 'B1', day: '2026-12-29' }, { technology: 'oval', technologyLabel: 'Oval', machine: 'OV18', day: '2026-12-30', requestId: ticket.id }, { technology: 'oval', technologyLabel: 'Oval', machine: 'OV28', day: '2026-12-30', requestId: 'KCC-REQ:oval:KHAC:A' }] as any[];
  const machineOf = (r: any, l = live) => withLiveMachine({ ...ticket, ...r }, l).machine;
  assert.deepEqual([machineOf({}), machineOf({}, live.slice(0, 1)), machineOf({}, []), machineOf({ machine: 'Oval (OV24)' }, live.slice(0, 1)), machineOf({}, live.slice(2))], ['Oval (OV18)', 'Oval', 'Oval', 'Oval (OV24)', 'Oval']);
  assert.equal(machineOf({ id: 'HT-1', machine: '' }, live.slice(0, 1)), 'Bàn (B1)');
  assert.equal(machineOf({ completedBy: 'Phòng Bảng (tích xanh, tự xác nhận)', completedAt: TODAY.split('-').reverse().join('/') + ' 08:00' }), 'Bàn (B1)');
  const wrong = { ...v, id: 'A|BÀN IN TAY|KH1', machineTech: 'Bàn in tay' };
  assert.deepEqual(dropWrongTechStock([v, wrong, { ...wrong, okBy: 'NGUOI' }], [ticket])!.map((x) => [x.machineTech, x.okBy]), [['Oval', undefined], ['Bàn in tay', 'NGUOI']]);
  assert.equal(checkStockRecord(v, [ticket], null), null);
  assert.equal(checkStockRecord(v, [{ ...ticket, id: 'HT-1', machine: 'Oval', framesCount: 2 }, ticket], { items: [red] } as any)!.ok, true);
  assert.equal(checkStockRecord(v, [], null)!.ok, false);
  assert.equal(checkStockRecord(v, [{ ...ticket, type: 'MAU' }], null)!.ok, false);

  const by = (verifiedBy: string, o = {}) => inStock({ ...v, source: 'INSPECTION', verifiedBy, ...o });
  assert.deepEqual([by('Tổ trưởng SX (@a)'), by('API Kế hoạch (Đạt)'), by('Phòng Bảng (tích xanh, tự xác nhận)'), by('Đã kiểm kho'), inStock(v), inStock({ ...v, okBy: 'TLKT' })], [true, false, false, false, false, true]);
  assert.equal(stockFrameRows({ verifiedFrames: [v], disposals: [], requests: [ticket], demands: [] }, () => '', '2026-12-30').length, 0);
}

// Hai người cùng tích một phiếu: không ai mất khung đã tích.
{
  const { mergeStates } = await import('../src/utils/stateMerge');
  const run = (b: any, l: any, r: any) => {
    const of = (x: any) => ({ requests: x ? [{ id: 'R', status: 'DA_XEP', framesCount: 4, frameApprovalKeys: ['a', 'b', 'c', 'd'], ...x }] : [] });
    const m = mergeStates(of(b), of(l), of(r)).requests[0] as any;
    return [m.status, m.completedFrameIndices];
  };
  const t = (...completedFrameIndices: number[]) => ({ completedFrameIndices });
  const done = { status: 'DA_XONG', ...t(0, 1, 2, 3) };
  assert.deepEqual(run({}, t(0, 1), t(2, 3)), ['DA_XEP', [0, 1, 2, 3]]);
  assert.deepEqual(run(t(0, 1), t(1), t(0, 1, 2)), ['DA_XEP', [1, 2]]);
  assert.deepEqual(run({}, t(0), done), ['DA_XONG', [0, 1, 2, 3]]);
  assert.deepEqual(run(t(0), t(), done), ['DA_XONG', [0, 1, 2, 3]]);
  assert.deepEqual(run(t(0), done, t(0, 1)), ['DA_XONG', [0, 1, 2, 3]]);
  assert.deepEqual(run(done, t(0, 1), t(1, 2)), ['DA_XEP', [1]]);
  // Phiếu hai máy cùng tạo từ API, chưa có bản chung.
  assert.deepEqual(run(null, {}, t(2)), ['DA_XEP', [2]]);
  assert.deepEqual(run(null, {}, done), ['DA_XONG', [0, 1, 2, 3]]);
  // Bộ khung hai bên khác nhau: giữ bản máy này.
  assert.deepEqual(run({}, t(0), { ...t(1), frameApprovalKeys: ['x'], framesCount: 1 }), ['DA_XEP', [0]]);
}

// "Chung khung" chỉ nhận đúng mã trong danh sách, không nhận mã nằm trong mã khác.
{
  const { sharesFrameSet } = await import('../src/utils/frameSet');
  const q = (styleCode: string, groupSize: string, note = '') => ({ id: styleCode, styleCode, groupSize, note, machine: 'K3-01' }) as any;
  const open = q('8105', 'Không có mã khung');
  const with_ = (note: string) => sharesFrameSet(q('9000', '283K_G7'  , note), open);
  assert.deepEqual(['Lịch · Chung khung: 81055', 'Lịch · Chung khung: 777, 8105', 'Lịch · Chung khung: 8105 · ghi chú', 'Lịch · Chung khung: 777 · xem 8105'].map(with_), [false, true, true, false]);
}

// Việc trong ngày của một tài khoản: đúng người, đúng ngày, bỏ việc app tự ghi.
{
  const { workOfDay } = await import('../src/utils/activity');
  const log = (id: string, actor: string, action: string, detail = '', timestamp = '30/12/2026 14:32') => ({ id, actor, action, detail, timestamp, role: 'ADMIN', entity: '' }) as any;
  const logs = [
    log('1', 'Tổ A (@9014)', 'Báo Đã xong căng khung'), log('2', 'Tổ B (@19014)', 'Báo Đã xong căng khung'),
    log('3', 'Tổ A (@9014)', 'Đối chiếu tích xanh Phòng Bảng'), log('4', 'Tổ A (@9014)', 'Tự xác nhận chụp ngoài kế hoạch'),
    log('5', 'Tổ A (@9014)', 'Nhập Kế hoạch Mẫu', 'Nạp 2 nhóm mẫu từ API Phát Triển Mẫu.'), log('6', 'Tổ A (@9014)', 'Nhập Kế hoạch Mẫu', 'Nạp 2 nhóm mẫu từ file Phát Triển Mẫu.'),
    log('7', 'Tổ A (@9014)', 'Bỏ khỏi tồn', '', '29/12/2026 10:00'),
  ];
  assert.deepEqual(workOfDay(logs, '9014', '30/12/2026').map((l) => l.id), ['1', '6']);
}

// Chung mã khung: khác tiêu chuẩn thì chụp bộ khác; khác mã hàng phải biết chắc cùng thông số.
{
  const fs_ = await import('../src/utils/frameSet');
  const { groupRequestsByStyle } = await import('../src/utils/scheduleGrouping');
  const key = (standard: string, ink = 'RED') => JSON.stringify(['1/1', ink, '1200', '1200', 'false', '', standard, '140', '1', '1']);
  const q = (styleCode: string, keys: string[], o: Record<string, unknown> = {}) => ({ id: `KCC-REQ:oval:X:${styleCode}`, type: 'SAN_XUAT', styleCode, machine: 'Oval', groupSize: '25OV_G2_OR', frameApprovalKeys: keys, selectedLayers: keys.map(() => 'K'), framesCount: keys.length, status: 'CHO_XEP', neededDate: '2026-12-31', productionDate: '2026-12-31', customer: 'ARENA', ...o }) as any;
  const a = q('A', [key('TPL')]);
  assert.equal(fs_.sharesFrameSet(a, q('B', [key('TPL', 'BLUE')])), true);
  assert.equal(fs_.sharesFrameSet(a, q('B', [key('HV')])), false);
  assert.equal(fs_.sharesFrameSet(a, q('A', [key('HV')])), false);
  assert.equal(groupRequestsByStyle([a, q('B', [key('TPL', 'BLUE')])]).length, 1);
  assert.equal(groupRequestsByStyle([a, q('B', [key('HV')])]).length, 2);

  // Bỏ xác nhận app tự đoán; người kiểm hoặc người bấm thì giữ.
  const done = (styleCode: string, completedBy: string) => q(styleCode, [key('TPL')], { status: 'DA_XONG', completedBy, plannedDate: '2026-12-31' });
  const gs = (inspectedBy: string) => ({ id: inspectedBy, groupSize: 'G', inspectionStatus: 'DU_KHUNG', inspectedBy });
  const out = fs_.dropAssumedConfirmations({
    requests: [done('B', 'Tổ A (dùng chung bộ khung A)'), done('A', 'Tổ A (dùng chung bộ khung A)'), done('C', 'Tổ A (Dùng chung bộ khung A)'), done('D', 'Tổ A')],
    demands: [{ styleCode: 'Z', machine: 'Oval', groupSizes: [gs('Đã xác nhận trước tuần này'), gs('Tổ SX')] }] as any,
    verifiedFrames: [{ id: 'z', verifiedBy: 'Đã xác nhận trước tuần này' }, { id: 'B|OVAL|25OV_G2_OR', verifiedBy: 'Tổ A (dùng chung bộ khung A)' }, { id: 'y', verifiedBy: 'Tổ SX' }] as any,
  }, '2026-12-31');
  assert.deepEqual(out.requests.map((r) => r.status), ['DA_XEP', 'DA_XONG', 'DA_XONG', 'DA_XONG']);
  assert.deepEqual(out.demands[0].groupSizes.map((g) => g.inspectionStatus), ['CHUA_KIEM', 'DU_KHUNG']);
  assert.deepEqual(out.verifiedFrames!.map((v) => v.id), ['y']);
}

// Khung rập theo bộ size (TE8131: mỗi size 8 khung + 1 rập riêng).
{
  const rap = await import('../src/utils/registerFrame');
  const t = (groupSize: string) => ({ styleCode: 'LCB-TE8131', groupSize, nhomSize: [], sizes: [] });
  const sets = rap.registerSets([t('318OV_G2_SIZE 4-7A'), t('318OV_G2_SIZE 2-3A'), t('318OV_G2_SIZE 2-3A')]);
  assert.deepEqual(sets.map((x) => x.size), ['318OV_G2_SIZE 2-3A', '318OV_G2_SIZE 4-7A']);
  const rec = (id: string, status: 'DA_CO' | 'CHUA_CO') => ({ id, ref: 'LCB-TE8131', status, updatedAt: '', updatedBy: '' });
  const [a, b] = sets;
  const own = [rec(rap.registerSetKey(a.ref, a.size), 'DA_CO')];
  assert.equal(rap.getRegisterFrame(own, a.ref, a.size)?.status, 'DA_CO');
  assert.equal(rap.getRegisterFrame(own, b.ref, b.size), null);
  // Bản ghi cũ theo cả mã áp cho bộ size chưa chọn riêng; chọn riêng thì thắng bản cũ.
  const old = [rec('LCB-TE8131', 'DA_CO'), rec(rap.registerSetKey(b.ref, b.size), 'CHUA_CO')];
  assert.equal(rap.getRegisterFrame(old, a.ref, a.size)?.status, 'DA_CO');
  assert.equal(rap.getRegisterFrame(old, b.ref, b.size)?.status, 'CHUA_CO');
}

console.log('check-kehoach: OK');
