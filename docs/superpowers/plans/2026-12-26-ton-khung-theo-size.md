# Tích theo từng size và giữ hàng tồn: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chụp size nào chỉ xong size đó, và phiếu chưa chụp luôn nằm trong danh sách tồn đến khi được chụp hoặc có người bỏ.

**Architecture:** Luật "chung bộ khung" và giữ tồn nằm trong các hàm thuần ở `src/utils/` để `npm run check` kiểm được. `useKhungBanStore.tsx` chỉ gọi các hàm đó. Danh sách tồn dùng lại cờ `kehoachLate` sẵn có, nên tải trong ngày và Báo gấp tự đúng theo.

**Tech Stack:** React 19, TypeScript, Tailwind v4, `node:assert` chạy bằng vite-node.

**Spec:** `docs/superpowers/specs/2026-12-26-ton-khung-theo-size-design.md`

> **Đã làm khác kế hoạch (26/12):** Task 3 lưu ngày cần gốc theo từng màu (`kehoachDueDays`) và giữ phiếu tối đa 1 tháng. Task 5 là menu thả xuống `BacklogMenu`, gom theo mã hàng, thay cho `BacklogList` hiện sẵn; `removeFromBacklog` nhận nhiều id. Ô đánh dấu ở Task 3, 5, 6 không cập nhật.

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
4. Đã xong một size, chỉ còn một phiếu mở: mã đó vẫn tính là nhiều mã khung, file không được tự đóng phiếu cuối (Task 2).
5. Hai mã hàng chung một mã khung: số khung tồn chỉ đếm một lần (Task 5).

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

- [x] **Step 1: Viết kiểm tra, thêm trước dòng `console.log` cuối file**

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

- [x] **Step 2: Chạy `npm run check`.** Expected: FAIL, không tìm thấy `../src/utils/frameSet`.
- [x] **Step 3: Viết `src/utils/frameSet.ts`.** Thứ tự xét trong `sharesFrameSet`:
  1. Khác công nghệ: `false`.
  2. Cả hai có mã khung: `true` khi trùng `groupSize` (bỏ khoảng trắng đầu cuối, viết hoa). Mã dạng `GS<số>` thì phải cùng mã hàng nữa.
  3. Cả hai không có mã khung: `true` khi cùng mã hàng.
  4. Còn lại: chỉ xét ghi chú "CHUNG KHUNG:" như code cũ.
- [x] **Step 4: Sửa store.** Import ba hàm. Ở chỗ `hasActiveDamage`, dùng `sharesFrameSet(d, r) || sameStyleAndTech(d, r)` để báo hỏng vẫn chặn rộng như cũ.
- [x] **Step 5: Chạy `node node_modules/typescript/bin/tsc --noEmit && npm run check`.** Expected: không lỗi, `check-kehoach: OK`, server 7/7.
- [x] **Step 6: Commit** "Tích khung: chỉ đóng thay phiếu trùng mã khung".

---

### Task 2: Mã có nhiều mã khung thì chỉ tích trên app

File Phòng Bảng sẽ bị bỏ, nên không viết phần đọc size từ file. Mã hàng có hơn một mã khung ở cùng công nghệ: dòng tô xanh không tự tích. Mã hàng có một mã khung: giữ như cũ đến ngày bỏ file.

**Files:**
- Modify: `src/utils/screenRoomTick.ts`, `src/store/useKhungBanStore.tsx` (`applyMatches`, `applyDemandChecks`)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Produces: `multiFrameKeys(requests: PrepRequest[]): (r: PrepRequest) => boolean` trong `screenRoomTick.ts`: mã hàng + công nghệ của phiếu có hơn một mã khung, tính trên các phiếu chưa hủy, kể cả phiếu đã xong.

- [x] **Step 1: Viết kiểm tra** dùng `getPlannedRequestProgress`, mỗi ca chạy với dòng xanh có ghi màu và không ghi màu:
  - Một mã hàng có 5 mã khung `710M_G2_SIZE S…2XL`, dòng xanh ghi `S + L`, `S-2XL` hoặc trống: 0 phiếu `DA_XONG`, không khung nào được tích.
  - Một mã hàng có một mã khung, dòng xanh trống size: 1 phiếu `DA_XONG`.
- [x] **Step 2: Chạy `npm run check`.** Expected: FAIL ở ca 5 mã khung, vì hiện cả 5 phiếu tự xong.
- [x] **Step 3: Viết `multiFrameKeys`** và bỏ qua các phiếu đó trong `getPlannedRequestProgress` và `applyMatches`. Trong `applyDemandChecks`, bỏ qua lệnh có hơn một `groupSizes`.
- [x] **Step 4: Chạy lại lệnh ở Task 1 Step 5.** Expected: như Task 1. Các khối kiểm tra cũ về tô xanh vẫn qua.
- [x] **Step 5: Commit** "Mã nhiều mã khung: chỉ xác nhận trên app, không tự tích theo file".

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

### Task 4: Tích theo size trong hộp xác nhận

Hàng nút size hiện chỉ để xem từng size. Đổi thành ô tích: tích một size là tích hết khung của size đó, tích được nhiều size cùng lúc. Danh sách size lấy từ mã khung Kế hoạch trả về.

```
Tích size đã chụp:  [x] S 6/6   [ ] M 0/6   [x] L 6/6   [ ] XL 0/6   [ ] 2XL 0/6     Chọn tất cả
[x] S · 6/6 khung
    [x] #01 ...
[-] M · 2/6 khung
    ...
                                   [Hủy]  [Xác nhận size S, L (12 khung)]
```

**Files:**
- Modify: `src/components/ScheduleView.tsx`, `src/utils/scheduleGrouping.ts`
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Produces: `sizeTickState(keys: string[], checked: Record<string, boolean>): 'all' | 'some' | 'none'` trong `scheduleGrouping.ts`. Danh sách rỗng là `'none'`.

- [x] **Step 1: Viết kiểm tra `sizeTickState`:** đủ 6/6 ra `all`, 2/6 ra `some`, 0/6 ra `none`, rỗng ra `none`.
- [x] **Step 2: Chạy `npm run check`.** Expected: FAIL, `sizeTickState is not a function`.
- [x] **Step 3: Viết hàm và chạy lại.** Expected: `check-kehoach: OK`.
- [x] **Step 4: Đổi hàng nút size thành ô tích.**
  - Mỗi ô là `button role="checkbox"`, `aria-checked` là `true`, `false` hoặc `mixed`. Biểu tượng `CheckSquare`, `Square`, `MinusSquare` của bộ đang dùng. Cao tối thiểu 44 px trên điện thoại.
  - Bấm khi đang `all` thì bỏ tích cả size; còn lại thì tích cả size. Khung của phiếu `DA_XONG` không đổi khi bấm, sửa phiếu đã xong vẫn làm từng khung như cũ.
  - Hộp luôn hiện khung của mọi size, bỏ `selectedConfirmSize`. Mở từ nút của một size thì cuộn tới phần size đó.
- [x] **Step 5: Nút xác nhận.** Khi có size đủ khung và không size nào tích dở: nút chính là `Xác nhận size S, L (12 khung)`, gọi `markRequestDone` cho đúng các phiếu đủ khung, phiếu khác để nguyên. Có size tích dở thì dùng `Xác nhận tạm` như hiện nay, vốn đã đóng size đủ và lưu dở size còn lại. Đủ mọi size thì giữ nhãn cũ.
- [x] **Step 6: Sửa dòng "Cùng mã/bộ khung chỉ cần xác nhận 1 lần".** Đếm `sharedOthers` bằng `sharesFrameSet` (Task 1). Không còn phiếu nào chung mã khung thì ẩn dòng.
- [x] **Step 7: Chạy lệnh ở Task 1 Step 5, thêm `npx vite build`.** Expected: không lỗi.
- [x] **Step 8: Commit** "Hộp xác nhận: ô tích theo size".

---

### Task 5: Danh sách tồn và nút bỏ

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
  - Size lấy từ `parseFrameSizeFamily(groupSize)?.sizeTag` (export thêm từ `scheduleGrouping.ts`), bỏ chữ `SIZE` ở đầu; không có thì hiện nguyên mã khung.
  - Mỗi dòng có `data-style-code`, để bấm mã ở "Báo gấp" vẫn nhảy tới đúng chỗ.
  - `Xác nhận` chỉ hiện khi `canConfirm`. `Bỏ` chỉ hiện khi `canConfirm` và phiếu có `kehoachGone`.
  - Dưới `md` mỗi phiếu là một khối hai dòng, không cuộn ngang. Danh sách trống thì không hiện gì.
- [ ] **Step 6: Gắn vào `ScheduleView`.**
  - Đặt dưới danh sách trong ngày, ẩn với đội mẫu, áp `matchesFilters`.
  - `onConfirm` mở hộp xác nhận với mọi phiếu tồn cùng nhóm của phiếu đó (nhóm lấy từ `groupRequestsByStyle(backlogRequests(...), false)`), để tích nhiều size một lần.
  - `syncedRequests` đang ẩn phiếu `KCC-REQ:` không có trong lịch API: chừa phiếu `kehoachGone`, nếu không phiếu "Kế hoạch không còn" sẽ không hiện.
  - `onRemove` hỏi qua `ConfirmDialog`: tiêu đề `Bỏ khỏi danh sách tồn?`, nội dung `VTS001 · 710M_G2_SIZE M còn 6 khung chưa chụp. Kế hoạch trả lại mã này thì phiếu tự mở lại.`, nút `Bỏ khỏi tồn`.
  - Gỡ `showBacklog`, nút "Tồn từ trước" và nhánh `backlog` trong `inDay`.
  - Danh sách chờ xếp bỏ phiếu `kehoachGone`, vì không xếp ngày được nữa.
  - `grep -rn "\.backlog" src`: không còn nơi nào đọc `DayLoadSummary.backlog` thì xóa trường đó và đoạn tính nó.
- [ ] **Step 7: Chạy lệnh ở Task 1 Step 5, thêm `npx vite build`.** Expected: không lỗi.
- [ ] **Step 8: Commit** "Kế hoạch chụp: danh sách tồn hiện sẵn, có nút bỏ".

---

### Task 6: Kiểm tra toàn bộ

- [ ] **Step 1: Chạy trên dữ liệu thật, chỉ đọc.** Lấy `/khung-can-chup` và file Phòng Bảng 30 ngày, so số phiếu tự tích trước và sau. Mốc trước khi sửa (26/12): 51 phiếu tự xong, 30 phiếu thuộc mã có nhiều mã khung. Expected: 21 phiếu của mã một mã khung không đổi. Nhóm 30 về 0. Liệt kê các phiếu đó để báo người dùng tích trên app.
- [ ] **Step 2: Xem trên trình duyệt,** chế độ local, cổng 5179, bản sao API có VTS001 đủ 5 size. Kiểm tra `location.origin === 'http://localhost:5179'` trước mọi lệnh JS.
  - Tích size S và L bằng ô tích, xác nhận, đồng bộ lại: S và L xong, M, XL, 2XL còn mở và nằm trong tồn.
  - Tích 2/6 ở M, bỏ M khỏi dữ liệu, đồng bộ: M hiện `còn 4/6 khung` và `Kế hoạch không còn`.
  - Bấm Bỏ, rồi trả M lại: phiếu mở lại, còn 2 khung đã tích.
  - Tài khoản không có quyền xác nhận: không thấy nút nào.
  - Bố cục 1280 và 375 px không tràn ngang.
  - Xong thì dọn dữ liệu, dừng preview, xóa `.claude/launch.json`.
- [ ] **Step 3: Chạy lại toàn bộ:** `node node_modules/typescript/bin/tsc --noEmit && npm run check && npx vite build`. Expected: không lỗi.

## Khi đưa lên server

- Sau khi deploy, mọi máy đang mở app phải tải lại trang. Máy còn chạy bản cũ vẫn xóa phiếu tồn khi đồng bộ.
- Phiếu đã bị xóa hoặc tự đóng nhầm trước đó không khôi phục được. Phòng Bảng rà lại VTS001 và TS201.
