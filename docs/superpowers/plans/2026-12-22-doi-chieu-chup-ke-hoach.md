# Đối chiếu chụp theo kế hoạch và phát sinh: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trên trang Tổng quan (chỉ admin) có một bảng đối chiếu mã kế hoạch với mã đã chụp, kèm % theo kế hoạch và % phát sinh tính trên tổng khung đã tô xanh.

**Architecture:** Server trả các dòng tô xanh theo khoảng ngày (`?from=&to=`). Một hàm thuần `buildPlanVsShot` trong `src/utils/planVsShot.ts` ghép phiếu kế hoạch với dòng xanh và dùng lại `shotsNotInPlan` để xác định phát sinh. Component `PlanVsShotPanel.tsx` hiển thị bảng, bộ lọc và nút xuất Excel.

**Tech Stack:** React 19, TypeScript, Tailwind v4, Node server (`server/index.mjs`), `xlsx`.

**Spec:** `docs/superpowers/specs/2026-12-22-doi-chieu-chup-ke-hoach-design.md`

## Global Constraints

- **Hiển thị:** chỉ admin thấy (`currentRole === 'ADMIN'`, `currentRole` lấy từ `useKhungBan()` như `DashboardView` đang dùng), đặt ngay dưới `<TodayShootSuggestions>` trong `DashboardView.tsx`.
- **Cách tính %:** % tính trên tổng khung đã tô xanh. Theo kế hoạch cộng phát sinh bằng 100%. Hàng `Chưa chụp` và `Đã xong trước kỳ` không tính vào %.
- **Kết quả của mỗi hàng:** `Đúng`, `Đúng · thiếu N`, `Đúng · dư N`, `Chưa chụp`, `Đã xong trước kỳ`, `Phát sinh · ngoài KH` (vàng), `Phát sinh · chụp thêm` (xám).
- **Khoảng ngày:** tối đa 186 ngày, không trước `2026-04-01`, mặc định là tuần này (thứ 2 đến chủ nhật).
- **Server:** tối đa 10000 dòng.
- **Làm mới:** mỗi 60 giây.
- **Chữ giao diện:** tiếng Việt, viết hoa chỉ chữ đầu câu, tên riêng giữ nguyên (Phòng Bảng, API Kế hoạch).
- **Kiểu thẻ:** `rounded-xl border border-ink-border bg-white shadow-2xs`, dùng token ink-*.

## Review Focus

- Mã chụp nhiều ngày trong khoảng, với kế hoạch đặt ở một ngày: chỉ ra **một** hàng, gộp khung.
- Kế hoạch tuần trước nhưng chụp tuần này: hàng `Đúng`, không bị coi là phát sinh.
- Một mã có 2 công nghệ (K3 và Oval) trong kế hoạch, chỉ chụp K3: ra 2 hàng, Oval là `Chưa chụp`.
- Dòng xanh không ghi số khung (`frames: ''`): tính 0 khung, hàng vẫn hiện.
- Khoảng ngày không có dòng xanh nào: % hiện `—`, không chia cho 0.

---

### Task 1: Server trả dòng xanh theo khoảng ngày

**Files:**
- Modify: `server/index.mjs` (handler `GET /sharepoint/screen-room-plan`, khoảng dòng 1562)
- Modify: `src/services/screenRoomPlan.ts`
- Test: `scripts/check-server.mjs`

**Interfaces:**
- Produces: `lookupScreenRoomShotsBetween(from: string, to: string, signal?: AbortSignal): Promise<ScreenRoomPlanLookup>`

- [ ] **Step 1: Viết test server** `GET /sharepoint/screen-room-plan?from=&to= trả dòng tô xanh trong khoảng ngày`
  - PUT 4 dòng: A1 ngày 2026-12-21, B2 ngày 2026-12-22, C3 ngày 2026-12-23, D4 ngày 2026-12-22 có `shotCompleted: false`.
  - `?from=2026-12-21&to=2026-12-22` → 200, refs sắp xếp là `['A1','B2']`.
  - `?from=2026-12-22&to=2026-12-21` → 400.
  - `?from=2026-01-01&to=2026-12-31` → 400 (quá 186 ngày).
  - `?from=21-12-2026&to=2026-12-22` → 400.
  - Không có token → 401.
- [ ] **Step 2: Chạy test, phải thấy thất bại.** Lệnh `node --test scripts/check-server.mjs`. Kết quả mong đợi: test mới FAIL (trả 400 "Vui lòng cung cấp mã hàng").
- [ ] **Step 3: Sửa server.**
  - Đọc `from` và `to`. Có một trong hai thì phải có đủ cả hai, đúng định dạng ISO, `from <= to`, và số ngày (`to - from`) không quá 186. Nếu sai trả 400 `'Khoảng ngày không hợp lệ.'`.
  - Lọc `row.shotCompleted && from <= row.date && row.date <= to`, `.slice(0, 10000)`.
  - Khi có from/to thì không bắt buộc refs.
- [ ] **Step 4: Thêm hàm client `lookupScreenRoomShotsBetween`.** Viết giống `lookupScreenRoomShotsOn`. Chế độ server gọi `?from=&to=`, chế độ local lọc `readLocalPlan()` theo khoảng.
- [ ] **Step 5: Chạy lại.** Lệnh `node --test scripts/check-server.mjs` → toàn bộ pass (7/7). Lệnh `node node_modules/typescript/bin/tsc --noEmit` → không lỗi.
- [ ] **Step 6: Commit** `server/index.mjs src/services/screenRoomPlan.ts scripts/check-server.mjs` với message "Server: lấy dòng tô xanh Phòng Bảng theo khoảng ngày".

### Task 2: Hàm tính đối chiếu `buildPlanVsShot`

**Files:**
- Create: `src/utils/planVsShot.ts`
- Modify: `src/utils/screenRoomTick.ts` (thêm `export` cho `tokensMatchStyle`)
- Test: `scripts/check-kehoach.mts` (test 22)

**Interfaces:**
- Consumes: `getShotEntries`, `shotsNotInPlan`, `tokensMatchStyle`, `normalizeStyleKey` (`screenRoomTick.ts`), `refKey` (`screenRoomStatus.ts`), `getMachineTechnology`, `addIsoDays` (`data/seedData`).
- Produces:
```ts
export type PlanVsShotResult = 'DUNG' | 'THIEU' | 'DU' | 'CHUA_CHUP' | 'XONG_TRUOC_KY' | 'NGOAI_KH' | 'CHUP_THEM';
export interface PlanVsShotRow {
  key: string;                 // `${styleKey}|${tech}`
  plan: { styleCode: string; technology: string; frames: number; days: string[] } | null;
  shot: { ref: string; technology: string; frames: number; days: string[]; note?: string } | null;
  result: PlanVsShotResult;
  diff: number;                // shot.frames - plan.frames (0 khi một bên null)
}
export interface PlanVsShotSummary { shotFrames: number; planFrames: number; extraFrames: number; notInPlanFrames: number; extraShotFrames: number; rows: PlanVsShotRow[] }
export function buildPlanVsShot(rows: ScreenRoomPlanRow[], requests: PrepRequest[], from: string, to: string, schedule?: { ref: string; day: string }[]): PlanVsShotSummary
export function planVsShotLabel(row: PlanVsShotRow): string   // 'Đúng', 'Đúng · thiếu 3', 'Đúng · dư 2', 'Chưa chụp', 'Đã xong trước kỳ', 'Phát sinh · ngoài KH', 'Phát sinh · chụp thêm'
```

- [ ] **Step 1: Viết test 22** trong `check-kehoach.mts`. Dùng lại helper `g()` và `req()` theo kiểu test 20. Mỗi `req` có `machine` (vd `'Máy K3'`), `framesCount`, `status`. Khoảng ngày `2026-12-21`→`2026-12-27`.

  Dữ liệu và kết quả phải ra:
  - `125452` K3: kế hoạch 6, chụp 21/12 4 khung và 22/12 2 khung → **một** hàng `DUNG`, `shot.days` là `['2026-12-21','2026-12-22']`.
  - `302292` MTĐ: kế hoạch 8, chụp 5 → `THIEU`, `diff` bằng -3, nhãn `'Đúng · thiếu 3'`.
  - `347065` K3 và Oval: kế hoạch 4 + 4, chỉ chụp K3 4 → K3 `DUNG`, Oval `CHUA_CHUP`.
  - `411111`: kế hoạch `plannedDate` 2026-12-17 (tuần trước), chụp 21/12 → `DUNG`. Không nằm trong phát sinh.
  - `422222`: `status: 'DA_XONG'`, kế hoạch trong kỳ, không có dòng xanh → `XONG_TRUOC_KY`.
  - `999002` K3 chụp 3, không có phiếu, không có lịch → `NGOAI_KH`. `309514` Oval chụp 1, có trong `schedule` → `CHUP_THEM`.
  - `888888` chụp với `frames: ''` → hàng `NGOAI_KH`, `shot.frames` bằng 0.
  - Phiếu `orderCancelled: true` → không ra hàng.
  - Tổng: `shotFrames` bằng tổng khung xanh, `extraFrames` bằng `notInPlanFrames + extraShotFrames` bằng 4, `shotFrames - extraFrames` bằng tổng khung của các hàng `DUNG/THIEU/DU`.
  - Khoảng không có dòng xanh: `shotFrames` bằng 0, không ném lỗi.
- [ ] **Step 2: Chạy test, phải thấy thất bại.** Lệnh `npx vite-node scripts/check-kehoach.mts`. Kết quả mong đợi: FAIL, không tìm thấy module `planVsShot`.
- [ ] **Step 3: Viết `buildPlanVsShot`.**

  Thuật toán (test không tự quyết được phần này):
  1. Tạo danh sách ngày từ `from` đến `to`.
  2. Phát sinh: gom `shotsNotInPlan(rows, requests, day, schedule)` của từng ngày. Gộp theo `refKey(ref)|tech`. Khi gộp mà có lẫn loại thì `EXTRA` thắng.
  3. Các dòng xanh còn lại, tức `getShotEntries(rows, from)` có `date <= to`, trừ những id đã là phát sinh (id = `date|refKey(ref)|refKey(technology)`), là "theo kế hoạch".
  4. Phiếu ứng viên: không `orderCancelled`, và một trong hai điều kiện:
     - ngày `plannedDate || neededDate` nằm trong [from, to];
     - khớp một dòng xanh theo kế hoạch: `tokensMatchStyle` và công nghệ khớp theo quy tắc của `completeRequestByShot` (một bên là `'Chưa gán máy'` hoặc rỗng thì coi là khớp).
  5. Gộp phiếu theo `normalizeStyleKey(styleCode)|getMachineTechnology(machine)`, cộng `framesCount`.
  6. Gán từng dòng xanh theo kế hoạch vào nhóm phiếu đầu tiên khớp. Dòng không khớp nhóm nào (do quy tắc ghép của `shotsNotInPlan` lỏng hơn, không xét công nghệ) thì gắn vào nhóm phiếu cùng mã bất kỳ.
  7. Kết quả:
     - có cả hai bên: `DUNG`, `THIEU` hoặc `DU` theo `diff`;
     - chỉ có phiếu: `XONG_TRUOC_KY` nếu mọi phiếu `DA_XONG`, ngược lại `CHUA_CHUP`;
     - chỉ có dòng chụp: không thể xảy ra (đã xử lý ở bước 6).
  8. Sắp xếp: phát sinh trước, rồi `CHUA_CHUP`, rồi `THIEU/DU`, rồi `DUNG`. Cùng nhóm thì nhiều khung lên trên.
- [ ] **Step 4: Chạy lại.** Lệnh `npx vite-node scripts/check-kehoach.mts` → `check-kehoach: OK`.
- [ ] **Step 5: Commit** `src/utils/planVsShot.ts src/utils/screenRoomTick.ts scripts/check-kehoach.mts` với message "Hàm đối chiếu chụp theo kế hoạch và phát sinh".

### Task 3: Bảng trên Tổng quan và nút xuất Excel

**Files:**
- Create: `src/components/PlanVsShotPanel.tsx`
- Modify: `src/components/DashboardView.tsx` (gắn panel dưới `TodayShootSuggestions`, chỉ khi `currentRole === 'ADMIN'`)
- Modify: `src/utils/excelUtils.ts` (thêm `exportPlanVsShotExcel`)

**Interfaces:**
- Consumes: `lookupScreenRoomShotsBetween` (Task 1), `buildPlanVsShot`, `planVsShotLabel` (Task 2), `requests` và `kehoachAssignments` từ `useKhungBan()`, `KehoachFrameListDialog`.
- Produces: `PlanVsShotPanel(): JSX.Element` (không props, tự đọc store), `exportPlanVsShotExcel(summary: PlanVsShotSummary, from: string, to: string): void`

- [ ] **Step 1: Viết `exportPlanVsShotExcel`.**
  - Một sheet tên `Đối chiếu`.
  - Các cột: `Mã kế hoạch`, `Công nghệ`, `Khung KH`, `Ngày KH`, `Mã đã chụp`, `Khung đã chụp`, `Ngày chụp`, `Kết quả`, `Ghi chú`.
  - Tên file: `Doi_chieu_chup_${from}_${to}.xlsx`.
- [ ] **Step 2: Viết `PlanVsShotPanel`.**
  - Tiêu đề: `Chụp theo kế hoạch và phát sinh`.
  - Chọn kỳ bằng `[Tuần | Tháng | Tùy chọn]`. Tùy chọn dùng 2 ô `type="date"`, `min` bằng max(`2026-04-01`, hôm nay trừ 6 tháng), khoảng tối đa 186 ngày.
  - Nút `Xuất Excel`.
  - Dòng tổng: `{shotFrames} khung đã chụp`. Thanh tỉ lệ có 2 phần, kèm `Theo kế hoạch N khung · X%` và `Phát sinh M khung · Y%`. Dòng phụ: `ngoài kế hoạch a · chụp thêm b`. Khi `shotFrames` bằng 0 thì % hiện `—`.
  - Chip lọc: `Tất cả · Đúng · Chưa chụp · Phát sinh`, kèm số hàng. Nhóm "Đúng" gồm cả DUNG, THIEU và DU.
  - Ô `Tìm mã`.
  - Bảng có 3 cột `Kế hoạch | Đã chụp | Kết quả`. Bên nào trống thì hiện `—`. Nhãn kết quả: vàng cho NGOAI_KH, xám (`bg-ink-well text-ink-muted ring-1 ring-ink-border`) cho CHUP_THEM, emerald cho DUNG, amber cho THIEU/DU, đỏ nhạt cho CHUA_CHUP, xám nhạt cho XONG_TRUOC_KY.
  - Thân bảng có `max-h-[28rem] overflow-y-auto`.
  - Dưới `sm`: mỗi hàng là một thẻ, dòng kế hoạch ở trên, dòng chụp ở dưới.
  - Ghi chú nhỏ dưới bảng: `Lịch in API chỉ có cho đợt hiện tại nên kỳ cũ phần lớn phát sinh hiện là ngoài kế hoạch.`
  - Bấm vào mã thì mở `KehoachFrameListDialog` với ref đó, truyền props theo cách `DashboardView` đang dùng ở dòng khoảng 1196.
  - Tải dữ liệu bằng `lookupScreenRoomShotsBetween` khi mở và mỗi 60 giây (mẫu `setInterval` và `AbortController` như `ShotsNotInPlan.tsx`). Lỗi thì hiện `role="alert"` kèm thông điệp.
- [ ] **Step 3: Gắn vào `DashboardView`.** Chèn `{currentRole === 'ADMIN' && <PlanVsShotPanel />}` ngay dưới `<TodayShootSuggestions ... />`.
- [ ] **Step 4: Kiểm tra.** Chạy `node node_modules/typescript/bin/tsc --noEmit && npm run check && npx vite build`. Kết quả mong đợi: không lỗi, `check-kehoach: OK`, server 7/7 pass.
- [ ] **Step 5: Xem trên trình duyệt** (chế độ local, cổng 5179, seed IndexedDB `ink_p2_screen_room_workbook`; kiểm tra `location.origin === 'http://localhost:5179'` trước mọi lệnh JS).
  - Seed 3 dòng: 125452, 999002, 309514.
  - Kiểm tra % cộng lại bằng 100, mỗi bộ lọc ra đúng hàng, bố cục 375 px là thẻ, nút xuất Excel tải được file.
  - Xong thì dọn seed, dừng preview, xóa `.claude/launch.json`.
- [ ] **Step 6: Commit** `src/components/PlanVsShotPanel.tsx src/components/DashboardView.tsx src/utils/excelUtils.ts` với message "Tổng quan: bảng đối chiếu chụp theo kế hoạch và phát sinh (admin)".
