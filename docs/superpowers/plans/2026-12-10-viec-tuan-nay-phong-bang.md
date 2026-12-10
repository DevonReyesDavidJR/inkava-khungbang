# Việc tuần này cho Phòng Bảng — Kế hoạch triển khai

> Thực hiện theo từng task, đánh dấu khi xong.

**Goal:** Phòng Bảng thấy cả tuần cần chụp gì và cái nào đã/chưa chụp; mọi bộ phận dùng cùng một cách tính "đã chụp" (tô xanh lá).

**Architecture:** Một bộ đọc workbook dùng chung cho server và trình duyệt. Server tự tải file SharePoint theo chu kỳ và lưu `screen_room_plan`. Màn mới chỉ đọc, ghép lịch API (`kehoachAssignments`) với dòng file Phòng Bảng.

**Tech Stack:** React 19, TypeScript, Node 22 (`server/index.mjs`), `xlsx` 0.18.5, SQLite.

**Spec:** [docs/superpowers/specs/2026-12-10-viec-tuan-nay-phong-bang-design.md](../specs/2026-12-10-viec-tuan-nay-phong-bang-design.md)

## Global Constraints

- Đã chụp = ô Mã hàng hoặc Ngày chụp tô xanh lá; mọi màu khác = chưa chụp.
- Hệ thống chỉ đọc API Kế hoạch; không tự xếp hay đổi lịch của ai.
- 1 bộ khung cho 1 mã + công nghệ, bất kể số máy hay số ngày.
- Mỗi mã cần thêm 1 khung rập (hiện ghi chú, chưa tính chung giữa hai mã).
- Giữ nguyên nhóm phân quyền/đăng nhập. Không commit khi chưa được yêu cầu.

## Review Focus

- File SharePoint tải lỗi/quá hạn: giữ bản cũ, màn báo giờ cập nhật cuối.
- Mã có trong API nhưng không có dòng file: tính chưa chụp.
- Hai máy cùng chạy một mã cùng công nghệ: chỉ đếm một bộ.
- Mã quá hạn chưa chụp: nhãn chữ, không chỉ dùng màu.
- Server chưa cấu hình `SHAREPOINT_PHONG_BANG_URL`: không chạy job, không lỗi.

### Task 1: Bộ đọc workbook dùng chung + server tự đồng bộ

**Files:** Create `server/screenRoomWorkbook.mjs`, `server/screenRoomWorkbook.d.mts`; Modify `src/utils/excelUtils.ts`, `server/index.mjs`, `server/Dockerfile`.

**Interfaces:** Produces `parseScreenRoomWorkbookData(XLSX, data, type): ScreenRoomPlanRow[]`, `normalizeHeaderKey`, `parseFlexibleDate`, `SCREEN_ROOM_SHOT_MIN_DATE`, `MAX_ROWS`.

- [ ] Chuyển logic đọc từ `parseScreenRoomWorkbook` sang module dùng chung, `parseScreenRoomWorkbook(file)` gọi lại nó.
- [ ] Kiểm: đọc file thật trong scratchpad bằng module, so số dòng/dòng xanh với bản trình duyệt cũ (6.050 dòng xanh ở sheet 1).
- [ ] Server: job mỗi `SCREEN_ROOM_SYNC_MINUTES` (mặc định 10) gọi `getSharePointSourceFile`, parse, ghi `screen_room_plan` (cùng hàm dùng cho PUT). Lỗi thì giữ bản cũ, ghi `last_error`.
- [ ] GET `/sharepoint/screen-room-plan` nhận nhiều `ref`, trả thêm `error`/`attemptedAt`.
- [ ] Dockerfile: copy package*.json, `npm ci --omit=dev`, copy hai file server mới.

### Task 2: Màn "Việc tuần này"

**Files:** Create `src/components/WeekWorkView.tsx`; Modify `src/components/Layout.tsx`, `src/App.tsx`, `src/auth/permissions.ts`, `src/services/screenRoomPlan.ts`.

**Interfaces:** Consumes `kehoachAssignments`, `lookupScreenRoomPlan`. Produces NavTab `'week'`.

- [ ] Tab `week` ("Việc tuần này"): mặc định cho CANH_KHUNG_LEAD; xem được với ADMIN, PLANNER, SX_LEAD, MANAGER.
- [ ] Bảng theo ngày cần: mã + công nghệ, số khung, mã khung, nhóm size nếu có, +1 khung rập, trạng thái xanh/vàng, nhãn "quá hạn".
- [ ] Khối đầu bảng: phiếu gấp/sự cố, mẫu, đề nghị hủy khung đang chờ.

### Task 3: Rà soát thống nhất và kiểm

- [ ] `npx tsc --noEmit`, `npx vite build`, `node --check server/index.mjs`, chạy bộ đọc dùng chung trên file thật.
- [ ] Viết báo cáo phần còn thiếu / cần thông tin.
