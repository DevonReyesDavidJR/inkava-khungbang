# Tích theo từng size và giữ hàng tồn: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chụp size nào chỉ xong size đó, và phiếu chưa chụp luôn nằm trong danh sách tồn đến khi được chụp hoặc có người bỏ.

**Architecture:** Luật "chung bộ khung", đọc size và giữ tồn nằm trong ba file hàm thuần ở `src/utils/` để `npm run check` kiểm được. `useKhungBanStore.tsx` chỉ gọi các hàm đó. Danh sách tồn dùng lại cờ `kehoachLate` sẵn có, nên tải trong ngày và Báo gấp tự đúng theo.

**Tech Stack:** React 19, TypeScript, Tailwind v4, `node:assert` chạy bằng vite-node.

**Spec:** `docs/superpowers/specs/2026-12-26-ton-khung-theo-size-design.md`

## Global Constraints

- Nhánh `feat/ton-theo-size`. Không commit lên `main`, chỉ merge khi người dùng bảo.
- Chữ trên giao diện: tiếng Việt, theo DESIGN.md, không thêm họ màu, nút nhỏ dùng `.tap-target`.
- Chỉ đọc API Kế hoạch và file Phòng Bảng. Không in giá trị trong `.env.local`.
- Không tự suy size từ group. Không đổi cách đếm hai màu chung mã khung.
- Phiếu tồn không tính vào tải trong ngày.
- Mỗi commit kết thúc bằng `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. API trả danh sách rỗng một lần: phiếu phải còn và trở lại bình thường ở lần đồng bộ sau (Task 3).
2. Mã đặt lại sau khi đã chụp xong: ngày tồn tính từ đơn mới, không lấy ngày của đơn cũ (Task 3).
3. SX báo hỏng khung một size: các phiếu cùng mã không được tự đóng (Task 1).
4. Mã khung không ghi size (`39OV_L_S1`, `296OV_G2_TAY`): "S1" không bị đọc thành size S (Task 2).
5. Hai mã hàng chung một mã khung: số khung tồn chỉ đếm một lần (Task 4).

---

### Task 1: Chỉ đóng thay khi trùng mã khung

**Files:**
- Create: `src/utils/frameSet.ts`
- Modify: `src/store/useKhungBanStore.tsx` (bỏ `isNoFrameCodeRequest`, `sharesFrameSet` ở dòng 95–118; sửa nơi gọi ở 823)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Produces:
  - `isNoFrameCodeRequest(r: Pick<PrepRequest, 'kehoachNoFrameCode' | 'groupSize'>): boolean`
  - `sameStyleAndTech(a: PrepRequest, b: PrepRequest): boolean`
  - `sharesFrameSet(a: PrepRequest, b: PrepRequest): boolean`

- [ ] **Step 1: Viết kiểm tra, thêm trước dòng `console.log` cuối file**

```ts
// Chung bộ khung: chỉ khi trùng mã khung. Size khác, PO khác thì không đóng thay nhau.
{
  const { sharesFrameSet } = await import('../src/utils/frameSet');
  const r = (styleCode: string, groupSize: string, o: Record<string, unknown> = {}) => ({ styleCode, groupSize, machine: 'MTĐ (MTD5)', ...o }) as any;
  const S = r('VTS001', '710M_G2_SIZE S');
  assert.equal(sharesFrameSet(S, r('VTS001', '710M_G2_SIZE M')), false);
  assert.equal(sharesFrameSet(S, r('VTS001', '77M_G2_SIZE S')), false);
  assert.equal(sharesFrameSet(S, r('TS201', '710M_G2_SIZE S')), true);
  assert.equal(sharesFrameSet(S, r('VTS001', '710M_G2_SIZE S', { machine: 'Bàn' })), false);
  assert.equal(sharesFrameSet(S, r('TS201', '710M_G2_SIZE M', { note: 'Lịch · Chung khung: VTS001' })), false);
  assert.equal(sharesFrameSet(r('VTS001', 'Không có mã khung'), r('VTS001', 'Không có mã khung')), true);
  assert.equal(sharesFrameSet(S, r('VTS001', 'Không có mã khung')), false);
}
```

- [ ] **Step 2: Chạy `npm run check`.** Expected: FAIL, không tìm thấy `../src/utils/frameSet`.
- [ ] **Step 3: Viết `src/utils/frameSet.ts`.** Thứ tự xét trong `sharesFrameSet`:
  1. Khác công nghệ: `false`.
  2. Cả hai có mã khung: `true` khi trùng `groupSize` (bỏ khoảng trắng đầu cuối, viết hoa). Mã dạng `GS<số>` thì phải cùng mã hàng nữa.
  3. Cả hai không có mã khung: `true` khi cùng mã hàng.
  4. Còn lại: chỉ xét ghi chú "CHUNG KHUNG:" như code cũ.
- [ ] **Step 4: Sửa store.** Import ba hàm. Ở chỗ `hasActiveDamage`, dùng `sharesFrameSet(d, r) || sameStyleAndTech(d, r)` để báo hỏng vẫn chặn rộng như cũ.
- [ ] **Step 5: Chạy `node node_modules/typescript/bin/tsc --noEmit && npm run check`.** Expected: không lỗi, `check-kehoach: OK`, server 7/7.
- [ ] **Step 6: Commit** "Tích khung: chỉ đóng thay phiếu trùng mã khung".

---

### Task 2: File Phòng Bảng tô xanh theo đúng size

**Files:**
- Create: `src/utils/frameSize.ts`
- Modify: `src/utils/scheduleGrouping.ts` (export `parseFrameSizeFamily`), `src/utils/screenRoomTick.ts`, `src/store/useKhungBanStore.tsx` (`applyMatches`, `applyDemandChecks`)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `parseFrameSizeFamily(groupSize): { baseCode: string; sizeTag: string } | null`
- Produces:
  - `frameSizes(frameCode: string): string[] | null`: size của mã khung. Dấu gạch trong mã khung là khoảng.
  - `shotRowSizes(text: string): string[] | null`: size một dòng Phòng Bảng ghi. `null` là không rõ.
  - `shotRowCoversFrame(text: string, frameCode: string): boolean`: `true` khi đọc được cả hai và mọi size của mã khung nằm trong dòng.
  - `multiFrameKeys(requests: PrepRequest[]): (r: PrepRequest) => boolean`: mã hàng + công nghệ của phiếu có hơn một mã khung.
  - `tickRequestByScreenColors(..., stamp, needsSize = false)` và `completeRequestByShot(..., stamp, needsSize = false)`

- [ ] **Step 1: Viết kiểm tra**

```ts
// Size trong file Phòng Bảng: cách ghi lấy từ file thật tháng 12/2026.
{
  const { frameSizes, shotRowSizes, shotRowCoversFrame } = await import('../src/utils/frameSize');
  assert.deepEqual(frameSizes('710M_G2_SIZE S'), ['S']);
  assert.deepEqual(frameSizes('72M_G2_SIZE3XL'), ['3XL']);
  assert.deepEqual(frameSizes('236B_G2_OL_SIZE XS-M'), ['XS', 'S', 'M']);
  assert.equal(frameSizes('39OV_L_S1'), null);
  assert.equal(frameSizes('296OV_G2_TAY'), null);
  assert.deepEqual(shotRowSizes('S + L'), ['S', 'L']);
  assert.deepEqual(shotRowSizes('RẬP + BẢNG SIZE L + XL'), ['L', 'XL']);
  assert.deepEqual(shotRowSizes('S-M-L-XL-2XL'), ['S', 'M', 'L', 'XL', '2XL']);
  assert.deepEqual(shotRowSizes('L-XL ( TẬN DỤNG BẢNG PILOT )'), ['L', 'XL']);
  assert.equal(shotRowSizes('M - 2XL'), null);
  assert.equal(shotRowSizes('RẬP + BẢNG'), null);
  assert.equal(shotRowSizes('2XL ( CHỤP CHUNG SIZE S CỦA VT001 )')?.includes('S'), false);
  assert.ok(shotRowCoversFrame('SIZE - 8-16A', '313OV_G2_SIZE 12-16A'));
  assert.ok(!shotRowCoversFrame('4-7A', '313OV_G2_SIZE 12-16A'));
  assert.ok(!shotRowCoversFrame('XL', '710M_G2_SIZE 2XL'));
}
```

  Thêm một khối nữa dùng `getPlannedRequestProgress` với một mã hàng có 5 mã khung `710M_G2_SIZE S…2XL` và một dòng xanh. Số phiếu `DA_XONG` mong đợi theo `groupSize` của dòng: `S` ra 1, `S + L` ra 2 (đúng hai phiếu S và L; M, XL, 2XL vẫn mở và nằm trong tồn), `S-M-L-XL-2XL` ra 5, `M - 2XL` ra 0, trống ra 0. Chạy hai lần: dòng có ghi màu và dòng không ghi màu.

- [ ] **Step 2: Chạy `npm run check`.** Expected: FAIL, không tìm thấy `../src/utils/frameSize`.
- [ ] **Step 3: Viết `src/utils/frameSize.ts`.**
  - Thứ tự size chữ: `XXS XS S M L XL 2XL 3XL 4XL 5XL`. `XXL` đọc là `2XL`.
  - Size chữ chỉ nhận khi đứng riêng, không dính chữ hay số khác.
  - Trong dòng Phòng Bảng: bỏ phần trong ngoặc trước khi đọc. Nối bằng `+`, `,` hoặc từ ba size trở lên nối bằng gạch là danh sách. Đúng hai size nối bằng gạch mà không liền nhau thì trả `null` cho cả dòng.
  - Size số: chỉ nhận dạng khoảng `<số>A?-<số>A?`, trải thành từng số. Hai bên so bằng số.
  - Mã khung: đọc từ `parseFrameSizeFamily(code)?.sizeTag`, bỏ chữ `SIZE` ở đầu (hàm này trả cả chữ đó, ví dụ `SIZE S`).
- [ ] **Step 4: Nối vào hai hàm tích.** Khi `needsSize`, chỉ xét dòng có `shotRowCoversFrame(row.groupSize + ' ' + row.detail, req.groupSize)`. Không còn dòng nào thì phiếu giữ nguyên, không lùi về cách xét cả màu.
- [ ] **Step 5: Nối nơi gọi.** `getPlannedRequestProgress` và `applyMatches` tính `multiFrameKeys` một lần trên toàn bộ phiếu chưa hủy rồi truyền vào. Trong `applyDemandChecks`, khi lệnh có hơn một `groupSizes`, thay `covers` bằng `matches.some((m) => shotRowCoversFrame(m.groupText, g.groupSize))`.
- [ ] **Step 6: Chạy lại lệnh ở Task 1 Step 5.** Expected: như Task 1. Các khối kiểm tra cũ về tô xanh vẫn qua.
- [ ] **Step 7: Commit** "Đối chiếu Phòng Bảng: tô xanh size nào chỉ tích size đó".

---

### Task 3: Không mất phiếu tồn khi đồng bộ

**Files:**
- Create: `src/utils/backlog.ts`
- Modify: `src/types/khungban.ts`, `src/services/kehoachApi.ts` (hai chỗ tạo phiếu và `mergeKehoachRequestProgress`), `src/store/useKhungBanStore.tsx` (dòng 773–785 và 853–859)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `isNoFrameCodeRequest`, `sameStyleAndTech` (Task 1)
- Produces:
  - Trường mới trên `PrepRequest`: `kehoachDueSince?: string` (ngày cần gốc, YYYY-MM-DD), `kehoachGone?: boolean` (Kế hoạch không còn trả về).
  - `carryDueSince(previous: PrepRequest, incoming: PrepRequest, today: string): string | undefined`
  - `retainMissingRequests(previous: PrepRequest[], incoming: PrepRequest[], completedIds: ReadonlySet<string>, isFullSync: boolean): PrepRequest[]`: các phiếu cũ không có trong `incoming` cần giữ.
  - `withBacklogFlag(r: PrepRequest, lateIds: ReadonlySet<string>, today: string): PrepRequest`
  - `mergeKehoachRequestProgress(incoming, previous, today = TODAY)`

- [ ] **Step 1: Viết kiểm tra**

```ts
// Giữ tồn: phiếu chưa chụp không mất khi API thôi trả về, ngày tồn không bị dời.
{
  const { carryDueSince, retainMissingRequests, withBacklogFlag } = await import('../src/utils/backlog');
  const r = (o: Record<string, unknown> = {}) => ({ id: 'KCC-REQ:M', styleCode: 'VTS001', groupSize: '710M_G2_SIZE M', machine: 'MTĐ (MTD5)', customer: '', demandOrderId: 'D',
    status: 'DA_XEP', framesCount: 6, selectedLayers: ['1', '2', '3', '4', '5', '6'], frameApprovalKeys: ['1', '2', '3', '4', '5', '6'], completedFrameIndices: [0, 1],
    neededDate: '2026-12-26', plannedDate: '2026-12-26', kehoachDueSince: '2026-12-26', ...o }) as any;
  const none = new Set<string>();
  const [kept] = retainMissingRequests([r()], [], none, true);
  assert.equal(kept.kehoachGone, true);
  assert.equal(kept.status, 'CHO_XEP');
  assert.equal(kept.plannedDate, undefined);
  assert.deepEqual(kept.completedFrameIndices, [0, 1]);
  // Chỉ tải một khoảng ngày: giữ nguyên, không gắn nhãn.
  assert.deepEqual(retainMissingRequests([r()], [], none, false), [r()]);
  // API trả lại: bỏ nhãn, mở lại phiếu đã bấm bỏ, giữ khung đã tích.
  const back = api.mergeKehoachRequestProgress(r({ completedFrameIndices: undefined }), { ...kept, orderCancelled: true }, '2026-12-28');
  assert.equal(back.kehoachGone, undefined);
  assert.equal(back.orderCancelled, undefined);
  assert.deepEqual(back.completedFrameIndices, [0, 1]);
  // Dời ngày hai lần sau khi đã trễ: vẫn tồn từ 26/12. Chưa trễ mà dời thì theo ngày mới.
  const d28 = r({ kehoachDueSince: carryDueSince(r(), r({ kehoachDueSince: '2026-12-28' }), '2026-12-28') });
  assert.equal(carryDueSince(d28, r({ kehoachDueSince: '2026-12-30' }), '2026-12-30'), '2026-12-26');
  assert.equal(carryDueSince(r(), r({ kehoachDueSince: '2026-12-30' }), '2026-12-25'), '2026-12-30');
  // Đơn cũ đã xong, nay đặt lại: tính từ đơn mới.
  assert.equal(carryDueSince(r({ status: 'DA_XONG', kehoachDueSince: '2026-10-01' }), r({ kehoachDueSince: '2026-12-30' }), '2026-12-28'), '2026-12-30');
  // Cờ tồn
  assert.equal(withBacklogFlag(r(), none, '2026-12-27').kehoachLate, true);
  assert.equal(withBacklogFlag(r({ kehoachLate: true }), none, '2026-12-26').kehoachLate, undefined);
  assert.equal(withBacklogFlag(kept, none, '2026-12-26').kehoachLate, true);
  // Phiếu chưa có mã khung được API bổ sung mã thì phiếu mới thay; đã tích dở thì giữ.
  const noCode = r({ id: 'KCC-REQ:N', groupSize: 'Không có mã khung', kehoachNoFrameCode: true, completedFrameIndices: [] });
  assert.equal(retainMissingRequests([noCode], [r()], none, true).length, 0);
  assert.equal(retainMissingRequests([{ ...noCode, completedFrameIndices: [0] }], [r()], none, true).length, 1);
}
```

- [ ] **Step 2: Chạy `npm run check`.** Expected: FAIL, không tìm thấy `../src/utils/backlog`.
- [ ] **Step 3: Viết `src/utils/backlog.ts`.**
  - `retainMissingRequests` chỉ gắn nhãn khi đủ cả: `isFullSync`, id bắt đầu bằng `KCC-REQ:`, chưa `DA_XONG`, chưa `orderCancelled`, không có trong `completedIds`. Phiếu khác trả nguyên.
  - "Được thay" nghĩa là cùng mã hàng, cùng công nghệ, `kehoachSeason` trùng nhau hoặc một bên trống.
  - `carryDueSince` lấy `previous.kehoachDueSince ?? previous.neededDate` cho phiếu lưu trước bản này.
  - `withBacklogFlag` trả nguyên phiếu không phải `KCC-REQ:`. Trễ khi `kehoachGone`, hoặc có trong `lateIds`, hoặc chưa xong và `kehoachDueSince < today`.
- [ ] **Step 4: Sửa `kehoachApi.ts`.** Hai chỗ tạo phiếu ghi `kehoachDueSince` là ngày nhỏ nhất của `xDay || day` trên các lệnh đang dùng để tính `planDate`. Khi gộp: `kehoachDueSince: carryDueSince(previous, incoming, today)`, `orderCancelled: previous.kehoachGone ? undefined : previous.orderCancelled`.
- [ ] **Step 5: Sửa store.** Thay bộ lọc ở `preservedReqs` bằng `retainMissingRequests(...)`, giữ nguyên phần `.map` phía sau. Thay khối gắn cờ trễ bằng `withBacklogFlag(r, lateIds, TODAY)`.
- [ ] **Step 6: Chạy lại lệnh ở Task 1 Step 5.** Expected: như Task 1.
- [ ] **Step 7: Commit** "Đồng bộ Kế hoạch: giữ phiếu chưa chụp khi API thôi trả về".

---

### Task 4: Danh sách tồn và nút bỏ

```
Tồn chưa chụp · 3 phiếu · 16 khung
VTS001 · size M    MTĐ   tồn từ 26/12   còn 6/6 khung                        [Xác nhận]
VTS001 · size L    MTĐ   tồn từ 26/12   còn 4/6 khung                        [Xác nhận]
TS201  · size S    MTĐ   tồn từ 27/12   còn 6/6 khung  Kế hoạch không còn    [Xác nhận] [Bỏ]
```

**Files:**
- Create: `src/components/BacklogList.tsx`
- Modify: `src/utils/backlog.ts`, `src/store/useKhungBanStore.tsx`, `src/components/ScheduleView.tsx`
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `kehoachGone`, `kehoachDueSince`, `kehoachLate` (Task 3), `openConfirmGroupModal(group)` và `ConfirmDialog` sẵn có
- Produces:
  - `backlogRequests(requests: PrepRequest[]): PrepRequest[]`: có `kehoachLate`, chưa xong, chưa bỏ; xếp theo `kehoachDueSince`, rồi mã hàng, rồi `groupSize`.
  - `backlogFrames(requests: PrepRequest[]): number`: tổng khung còn lại. Cùng công nghệ và cùng mã khung chỉ đếm một lần, lấy phiếu còn nhiều nhất.
  - `removeFromBacklog(requestId: string): void` trong `KhungBanContextValue`
  - `BacklogList({ requests, canConfirm, onConfirm, onRemove })`, `onConfirm` và `onRemove` nhận `PrepRequest`

- [ ] **Step 1: Viết kiểm tra** cho hai hàm:
  - Ba phiếu ngày 27, 26, 26: ra đúng thứ tự 26, 26, 27.
  - Phiếu 6 khung đã tích 2 thì còn 4.
  - VTS001 và TS201 cùng `710M_G2_SIZE S`, cùng MTĐ, mỗi phiếu 6 khung: tổng 6.
  - Phiếu `orderCancelled` và `DA_XONG` không có trong danh sách.
- [ ] **Step 2: Chạy `npm run check`.** Expected: FAIL, `backlogRequests is not a function`.
- [ ] **Step 3: Viết hai hàm và chạy lại.** Expected: `check-kehoach: OK`.
- [ ] **Step 4: Viết `removeFromBacklog`.** Chỉ chạy khi `getPermissions(prev.currentRole).canConfirmPrep`, phiếu có `kehoachGone` và chưa `DA_XONG`. Đặt `orderCancelled: true`. Ghi nhật ký bằng `pushLogAndNotif` với action `Bỏ khỏi tồn`, entity là mã hàng, detail gồm mã khung, ngày tồn và số khung còn lại.
- [ ] **Step 5: Viết `BacklogList`.**
  - Size lấy từ `parseFrameSizeFamily(groupSize)?.sizeTag`, bỏ chữ `SIZE` ở đầu; không có thì hiện nguyên mã khung.
  - Mỗi dòng có `data-style-code`, để bấm mã ở "Báo gấp" vẫn nhảy tới đúng chỗ.
  - `Xác nhận` chỉ hiện khi `canConfirm`. `Bỏ` chỉ hiện khi `canConfirm` và phiếu có `kehoachGone`.
  - Dưới `md` mỗi phiếu là một khối hai dòng, không cuộn ngang. Danh sách trống thì không hiện gì.
- [ ] **Step 6: Gắn vào `ScheduleView`.**
  - Đặt dưới danh sách trong ngày, ẩn với đội mẫu, áp `matchesFilters`.
  - `onConfirm` mở hộp tích khung hiện có bằng `groupRequestsByStyle([r], false)[0]`.
  - `onRemove` hỏi qua `ConfirmDialog`: tiêu đề `Bỏ khỏi danh sách tồn?`, nội dung `VTS001 · 710M_G2_SIZE M còn 6 khung chưa chụp. Kế hoạch trả lại mã này thì phiếu tự mở lại.`, nút `Bỏ khỏi tồn`.
  - Gỡ `showBacklog`, nút "Tồn từ trước" và nhánh `backlog` trong `inDay`.
  - Danh sách chờ xếp bỏ phiếu `kehoachGone`, vì không xếp ngày được nữa.
  - `grep -rn "\.backlog" src`: không còn nơi nào đọc `DayLoadSummary.backlog` thì xóa trường đó và đoạn tính nó.
- [ ] **Step 7: Chạy lệnh ở Task 1 Step 5, thêm `npx vite build`.** Expected: không lỗi.
- [ ] **Step 8: Commit** "Kế hoạch chụp: danh sách tồn hiện sẵn, có nút bỏ".

---

### Task 5: Kiểm tra toàn bộ

- [ ] **Step 1: Chạy trên dữ liệu thật, chỉ đọc.** Lấy `/khung-can-chup` và file Phòng Bảng 30 ngày, so số phiếu tự tích trước và sau. Mốc trước khi sửa (26/12): 51 phiếu tự xong, 30 phiếu thuộc mã có nhiều mã khung. Expected: 21 phiếu của mã một mã khung không đổi. Liệt kê từng phiếu trong nhóm 30 không còn tự tích để báo người dùng.
- [ ] **Step 2: Xem trên trình duyệt,** chế độ local, cổng 5179, bản sao API có VTS001 đủ 5 size. Kiểm tra `location.origin === 'http://localhost:5179'` trước mọi lệnh JS.
  - Tích xong S, đồng bộ lại: 4 phiếu còn mở.
  - Tích 2/6 ở M, bỏ M khỏi dữ liệu, đồng bộ: M hiện `còn 4/6 khung` và `Kế hoạch không còn`.
  - Bấm Bỏ, rồi trả M lại: phiếu mở lại, còn 2 khung đã tích.
  - Tài khoản không có quyền xác nhận: không thấy nút nào.
  - Bố cục 1280 và 375 px không tràn ngang.
  - Xong thì dọn dữ liệu, dừng preview, xóa `.claude/launch.json`.
- [ ] **Step 3: Chạy lại toàn bộ:** `node node_modules/typescript/bin/tsc --noEmit && npm run check && npx vite build`. Expected: không lỗi.

## Khi đưa lên server

- Sau khi deploy, mọi máy đang mở app phải tải lại trang. Máy còn chạy bản cũ vẫn xóa phiếu tồn khi đồng bộ.
- Phiếu đã bị xóa hoặc tự đóng nhầm trước đó không khôi phục được. Phòng Bảng rà lại VTS001 và TS201.
