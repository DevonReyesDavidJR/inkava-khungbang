# Một nguồn "đã chụp" duy nhất — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mọi trang hiện trạng thái "đã chụp" của một mã hàng từ cùng một nguồn, là các ô tích theo mã khung trên phiếu, và cho thấy chỗ lệch với kế hoạch.

**Architecture:** Thêm một hàm thuần `frameShotSummary` (file mới `src/utils/shotStatus.ts`) đọc phiếu (`PrepRequest`) và trả trạng thái của một mã hàng theo công nghệ. Các trang đang tự đoán từ file Phòng Bảng chuyển sang hàm này; file Phòng Bảng chỉ còn là nguồn tự tích (đã có ở `tickRequestByScreenColors`) và thông tin hiển thị. Phiếu lưu thêm mã chụp ngoài kế hoạch và mã đã chụp mà Kế hoạch bỏ đi.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind v4; test bằng `node:assert` trong `scripts/check-kehoach.mts` (chạy `npm run check`); typecheck `node node_modules/typescript/bin/tsc --noEmit`.

**Spec:** `docs/superpowers/specs/2026-12-22-nguon-da-chup-duy-nhat-design.md`

## Global Constraints

- Nguồn "đã chụp" duy nhất là ô tích theo mã khung (`completedFrameIndices`, gắn với `frameApprovalKeys`); file Phòng Bảng chỉ tự điền khi chưa ai tích, tích tay luôn thắng (`screenTickManual`).
- Không bắt Phòng Bảng ghi thêm cột trong Excel, không tách mã khung từ ghi chú.
- Không làm gọn trang Tổng quan, không đổi cách lấy API Kế hoạch hay lịch đồng bộ.
- State đi qua `PUT /state` (giới hạn 5 MB): trường mới trên phiếu chỉ lưu khi có dữ liệu (để `undefined` thay vì mảng rỗng).
- Mã hàng chưa có phiếu: trạng thái `'unknown'` ("Chưa rõ"), không đoán từ file.
- Giao diện theo `DESIGN.md`: chỉ dùng token `ink-*` và bốn họ màu emerald / amber / red / slate; nút chữ nhỏ trong bảng có `.tap-target`; ô trạng thái lấy màu từ `STATUS_TILE_TONE`.
- Thời điểm ghi bằng `nowFullStr()` ("dd/mm/yyyy hh:mm").

## Review Focus

- Phiếu đã hủy (`orderCancelled`) cùng mã hàng: không được tính vào số khung kế hoạch hay đã chụp. Test ở Task 1.
- Hai phiếu cùng mã hàng nhưng khác công nghệ (MTĐ và K3): mỗi công nghệ một trạng thái; MTĐ/Oval/Digital coi là một họ như `sameTech`. Test ở Task 1.
- Kế hoạch đổi mã khung của phiếu đã xong: phiếu mở lại (đã có), và mã đã chụp bị bỏ phải còn thấy được thay vì mất im lặng. Test ở Task 2.
- Người dùng bỏ tích một khung rồi file Phòng Bảng vẫn tô xanh: lần tự tích sau không được tích lại. Test ở Task 2.
- File Phòng Bảng tô xanh một mã chưa có phiếu tích: Kho chứa khung không được tự thêm bản ghi đã chụp từ đó. Test ở Task 5.

---

### Task 1: Hàm chung `frameShotSummary`

**Files:**
- Create: `src/utils/shotStatus.ts`
- Modify: `src/types/khungban.ts` (thêm kiểu `ExtraShotFrame`, hai trường mới trên `PrepRequest`)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `refKey`, `sameTech`, `ShotStatus` từ `src/utils/screenRoomStatus.ts`.
- Produces:
  - `export interface ExtraShotFrame { code: string; note: string; by: string; at: string }` trong `src/types/khungban.ts`.
  - Trên `PrepRequest`: `extraShotFrames?: ExtraShotFrame[]` (mã chụp ngoài kế hoạch) và `droppedShotKeys?: string[]` (khóa khung đã chụp mà Kế hoạch đã bỏ).
  - `export interface FrameShotSummary { status: ShotStatus; planned: number; shot: number; missing: string[]; extra: ExtraShotFrame[]; dropped: string[] }`
  - `export function frameShotSummary(requests: PrepRequest[], ref: string, tech: string): FrameShotSummary`

- [ ] **Step 1: Viết test hỏng**

Thêm khối test mới cuối `scripts/check-kehoach.mts` (trước dòng `console.log('check-kehoach: OK')`), import `const shot = await import('../src/utils/shotStatus');` và một hàm dựng phiếu tối thiểu:

```ts
const req = (o: Record<string, unknown>) => ({
  id: 'R1', styleCode: '12557', machine: 'K3-01', status: 'DA_XEP', framesCount: 3,
  selectedLayers: ['A', 'B', 'C'], frameApprovalKeys: ['K1', 'K2', 'K3'], completedFrameIndices: [] as number[], ...o,
}) as any;
// Chưa có phiếu -> chưa rõ
assert.equal(shot.frameShotSummary([], '12557', 'K3').status, 'unknown');
// Tích 2/3 -> còn thiếu đúng mã K3
assert.deepEqual(shot.frameShotSummary([req({ completedFrameIndices: [0, 1] })], '12557', 'K3'),
  { status: 'missing', planned: 3, shot: 2, missing: ['C'], extra: [], dropped: [] });
// Phiếu đã xong -> đủ
assert.equal(shot.frameShotSummary([req({ status: 'DA_XONG' })], '12557', 'K3').status, 'done');
// Phiếu hủy không tính
assert.equal(shot.frameShotSummary([req({ status: 'DA_XONG' }), req({ id: 'R2', orderCancelled: true })], '12557', 'K3').planned, 3);
// Khác công nghệ không lẫn; họ Oval gộp MTĐ
assert.equal(shot.frameShotSummary([req({ machine: 'MTĐ-02', status: 'DA_XONG' })], '12557', 'K3').status, 'unknown');
assert.equal(shot.frameShotSummary([req({ machine: 'MTĐ-02', status: 'DA_XONG' })], '12557', 'OVAL').status, 'done');
// Mã ngoài kế hoạch và mã bị bỏ đi qua nguyên vẹn
const extra = { code: '131K_X', note: 'chụp thêm', by: 'PB', at: '22/12/2026 09:00' };
const s = shot.frameShotSummary([req({ status: 'DA_XONG', extraShotFrames: [extra], droppedShotKeys: ['K9'] })], '12557', 'K3');
assert.deepEqual([s.extra, s.dropped], [[extra], ['K9']]);
```

- [ ] **Step 2: Chạy để thấy hỏng**

Run: `npm run check`
Expected: FAIL, không tìm thấy module `../src/utils/shotStatus`.

- [ ] **Step 3: Thêm kiểu và viết `frameShotSummary` trong `src/utils/shotStatus.ts`**

Lọc phiếu: `refKey(r.styleCode) === refKey(ref)`, `sameTech(r.machine, tech)`, bỏ `orderCancelled`. `planned` = tổng `framesCount`; khung đã chụp của một phiếu = mọi khung nếu `status === 'DA_XONG'`, ngược lại theo `completedFrameIndices`. `missing` = nhãn `selectedLayers` của khung chưa chụp, theo thứ tự phiếu rồi vị trí. `extra`/`dropped` nối từ các phiếu. Không phiếu nào: `status 'unknown'`; `shot >= planned && planned > 0`: `'done'`; còn lại `'missing'`.

- [ ] **Step 4: Chạy lại**

Run: `npm run check` và `node node_modules/typescript/bin/tsc --noEmit`
Expected: `check-kehoach: OK`, server 5 pass, tsc không lỗi.

- [ ] **Step 5: Commit**

```bash
git add src/utils/shotStatus.ts src/types/khungban.ts scripts/check-kehoach.mts
git commit -m "Add frameShotSummary: one shot status per ref and technology"
```

### Task 2: Giữ dấu mã đã chụp khi Kế hoạch đổi, và tích tay thắng tự tích

**Files:**
- Modify: `src/services/kehoachApi.ts` (`mergeKehoachRequestProgress`, khoảng dòng 1291–1365)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `PrepRequest.droppedShotKeys`, `PrepRequest.extraShotFrames` (Task 1).
- Produces: `mergeKehoachRequestProgress` trả phiếu có `droppedShotKeys` = các khóa khung đã chụp ở bản cũ (`oldKeys[i]` với `i` thuộc `oldIndices`) không còn trong `newKeys`, hợp với `previous.droppedShotKeys`, bỏ trùng; `undefined` nếu rỗng. Giữ nguyên `extraShotFrames` của bản cũ.

- [ ] **Step 1: Viết test hỏng**

```ts
// Kế hoạch bỏ khung K2 sau khi đã chụp K1, K2
const prevReq = req({ completedFrameIndices: [0, 1] });
const nextReq = req({ selectedLayers: ['A', 'C'], frameApprovalKeys: ['K1', 'K3'], framesCount: 2, completedFrameIndices: undefined });
const merged = api.mergeKehoachRequestProgress(nextReq, prevReq);
assert.deepEqual(merged.completedFrameIndices, [0]);
assert.deepEqual(merged.droppedShotKeys, ['K2']);
// Mã chụp ngoài kế hoạch không mất khi API cập nhật
const keep = api.mergeKehoachRequestProgress(req({}), req({ extraShotFrames: [extra] }));
assert.deepEqual(keep.extraShotFrames, [extra]);
// Không có gì bị bỏ -> không ghi trường rỗng
assert.equal(api.mergeKehoachRequestProgress(req({}), req({ completedFrameIndices: [0] })).droppedShotKeys, undefined);
// Đã bỏ tích tay: tự tích theo file Phòng Bảng không tích lại
const tick = await import('../src/utils/screenRoomTick');
const manual = req({ screenTickManual: true, completedFrameIndices: [0], selectedLayers: ['708', '550', '509'] });
const green = new Map([['12557', ['708', '550', '509'].map((color, i) => ({ sheet: 'NANG-LUC-CHUP-BANG', row: i + 2, ref: '12557', customer: '', technology: 'K3', season: '', color, po: '', groupSize: '', frames: '1', detail: '', date: '2026-12-20', neededDate: '', shotDate: '2026-12-20', status: '', shotCompleted: true }))]]);
const ticked = tick.tickRequestByScreenColors(manual, green as any, '2026-04-01', '22/12/2026 09:00');
assert.equal(ticked?.changed, false);
assert.deepEqual(ticked?.req.completedFrameIndices, [0]);
```

- [ ] **Step 2: Chạy để thấy hỏng**

Run: `npm run check`
Expected: FAIL ở `droppedShotKeys` (đang `undefined`) và `extraShotFrames`.

- [ ] **Step 3: Sửa `mergeKehoachRequestProgress`**

Tính `droppedShotKeys` sau khi có `doneIndices`, chỉ khi có cả `oldKeys` và `newKeys`; bỏ khóa tạm (`KCC-FALLBACK:`, `KCC-SLOT:`). Thêm `extraShotFrames: previous.extraShotFrames` vào đối tượng trả về.

- [ ] **Step 4: Chạy lại**

Run: `npm run check` và tsc.
Expected: OK, không lỗi.

- [ ] **Step 5: Commit**

```bash
git add src/services/kehoachApi.ts scripts/check-kehoach.mts
git commit -m "Keep track of shot frames the plan removed; carry extra shot frames"
```

### Task 3: Ghi mã chụp ngoài kế hoạch và hiện chỗ lệch trong hộp xác nhận

**Files:**
- Modify: `src/store/useKhungBanStore.tsx` (thêm hai hành động vào context)
- Modify: `src/components/ScheduleView.tsx` (hộp xác nhận khung, quanh `confirm-frames-title`, dòng ~1917–2250)

**Interfaces:**
- Consumes: `ExtraShotFrame`, `droppedShotKeys` (Task 1, 2).
- Produces trên context `useKhungBan()`:
  - `addExtraShotFrame(requestId: string, code: string, note: string): void` — bỏ khoảng trắng hai đầu, bỏ qua nếu `code` rỗng hoặc đã có (so `refKey`); `by` = tên người đăng nhập, `at` = `nowFullStr()`; ghi nhật ký như các hành động phiếu khác.
  - `removeExtraShotFrame(requestId: string, code: string): void` — xóa; mảng rỗng thì đặt `undefined`.

- [ ] **Step 1: Thêm hai hành động vào store** theo mẫu các hành động sửa phiếu sẵn có (cập nhật `requests`, ghi audit log).

- [ ] **Step 2: Thêm vào hộp xác nhận, dưới danh sách ô tích**
  - Khối "Chụp ngoài kế hoạch": ô nhập "Mã khung" (có `<label>`), ô "Ghi chú", nút "Thêm"; danh sách mã đã thêm, mỗi dòng có nút xóa (`aria-label="Xóa mã {code}"`).
  - Nếu `droppedShotKeys` có dữ liệu: khung cảnh báo amber theo quy ước DESIGN.md, chữ "Kế hoạch đã bỏ {n} khung đã chụp: {danh sách}".
  - Chỉ người có quyền xác nhận khung ở trang này mới thấy nút Thêm/Xóa (dùng điều kiện quyền đang dùng cho nút "Xác nhận đã xong").

- [ ] **Step 3: Kiểm tra**

Run: tsc, `npm run check`, `npx vite build`.
Mở app ở chế độ local (`VITE_DATA_MODE=local npx vite`), đăng nhập tài khoản mẫu, mở hộp xác nhận một mã: thêm một mã ngoài kế hoạch, tải lại trang, mã vẫn còn; xóa được. Expected: không lỗi console.

- [ ] **Step 4: Commit**

```bash
git add src/store/useKhungBanStore.tsx src/components/ScheduleView.tsx
git commit -m "Record frames shot outside the plan and show frames the plan dropped"
```

### Task 4: Việc tuần này, Lịch máy theo tuần, Khung kế hoạch đọc từ hàm chung

**Files:**
- Modify: `src/components/WeekWorkView.tsx` (khối `rows` ~dòng 265–281)
- Modify: `src/components/KehoachWeekByMachine.tsx` (~dòng 117)
- Modify: `src/components/PlannedFramesPanel.tsx` (chỗ dùng `screenRowsForRef`/`shotStatusFromPlan`)

**Interfaces:**
- Consumes: `frameShotSummary(requests, ref, tech)` (Task 1); `requests` lấy từ `useKhungBan()`.
- Produces: không có hàm mới.

- [ ] **Step 1: WeekWorkView** — `status` của mỗi dòng = `frameShotSummary(requests, i.ref, i.tech).status`. Giữ phần màu theo file Phòng Bảng (`colorSets[].shots`) chỉ để hiện chi tiết; không dùng nó để quyết định `status`. Bỏ phụ thuộc `planReady` khi tính `status` (trạng thái có ngay cả khi file chưa tải). Nhãn ghi chú "ô xanh là đã chụp" đổi thành "ô xanh là đã tích chụp".

- [ ] **Step 2: KehoachWeekByMachine** — thay `shotStatusFromPlan(...)` bằng `frameShotSummary(requests, ref, cell.tech).status`.

- [ ] **Step 3: PlannedFramesPanel** — trạng thái mỗi mã lấy từ `frameShotSummary`; nếu có `missing`, `extra` hoặc `dropped` thì hiện số đếm ngắn cạnh trạng thái ("thiếu 2 · ngoài KH 1 · KH bỏ 1").

- [ ] **Step 4: Kiểm tra nhất quán**

Run: tsc, `npm run check`, build.
Mở app local; với 3 mã hàng bất kỳ, so trạng thái ở Việc tuần này, Lịch máy theo tuần, Khung kế hoạch, Kế hoạch chụp và Tổng quan. Expected: cùng một trạng thái ở mọi trang.

- [ ] **Step 5: Bỏ import thừa**, chạy `grep -rn "shotStatusFromPlan\|colorShotFromPlan" src/components` — chỉ còn chỗ dùng để hiện chi tiết màu (WeekWorkView) hoặc không còn. Nếu `shotStatusFromPlan` không còn ai gọi thì xóa khỏi `screenRoomStatus.ts`.

- [ ] **Step 6: Commit**

```bash
git add src/components/WeekWorkView.tsx src/components/KehoachWeekByMachine.tsx src/components/PlannedFramesPanel.tsx src/utils/screenRoomStatus.ts
git commit -m "Read shot status from frame ticks on week, machine and planned-frame views"
```

### Task 5: Kho chứa khung chỉ ghi "đã chụp" từ ô tích

**Files:**
- Modify: `src/utils/shotStatus.ts`
- Modify: `src/store/useKhungBanStore.tsx` (`applyDemandChecks` ~dòng 2187–2254; xác nhận phiếu ~dòng 1708; backfill ~dòng 665–703)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: `PrepRequest`.
- Produces: `export function shotRecordsFromRequests(requests: PrepRequest[], at: string, by: string): Array<{ styleCode: string; machine: string; groupSize: string; verifiedAt: string; verifiedBy: string; source: 'SHOT' }>` — một bản ghi cho mỗi phiếu `DA_XONG` không hủy (đúng dạng `upsertVerifiedFrames` đang nhận).

- [ ] **Step 1: Viết test hỏng**

```ts
const recs = shot.shotRecordsFromRequests([req({ status: 'DA_XONG', groupSize: 'G1' }), req({ id: 'R2', groupSize: 'G2' }), req({ id: 'R3', status: 'DA_XONG', orderCancelled: true, groupSize: 'G3' })], '22/12/2026 09:00', 'PB');
assert.deepEqual(recs.map((r) => r.groupSize), ['G1']);
```

- [ ] **Step 2: Chạy để thấy hỏng** — `npm run check`, FAIL vì chưa có hàm.

- [ ] **Step 3: Viết `shotRecordsFromRequests`, dùng nó ở chỗ xác nhận phiếu (~1708)**, và bỏ việc `applyDemandChecks` đẩy bản ghi `source: 'SHOT'` vào `verifiedFrames` (giữ phần đánh dấu kiểm khung của nhu cầu như cũ; chỉ không ghi vào kho).

- [ ] **Step 4: Chạy lại** — `npm run check`, tsc, build. Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/utils/shotStatus.ts src/store/useKhungBanStore.tsx scripts/check-kehoach.mts
git commit -m "Frame warehouse records shots only from ticked requests"
```
