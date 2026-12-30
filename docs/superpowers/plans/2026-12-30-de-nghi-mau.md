# Đề nghị mẫu nhập tay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tài khoản Phòng Mẫu đăng nhập, nhập tay mẫu cần chụp bằng một hộp thoại đầy đủ, và Phòng Bảng thấy ngay trong Kế hoạch chụp.

**Architecture:** Đề nghị mẫu là một `PrepRequest` loại `MAU` bình thường, id bắt đầu bằng `MAU-TAY-`, nên Kế hoạch chụp, tải trong ngày và việc tích khung dùng lại nguyên. Quy tắc kiểm và dựng phiếu nằm trong một file thuần `src/utils/sampleRequests.ts`. Máy chủ chặn riêng: tài khoản Phòng Mẫu chỉ thêm, sửa, rút được phiếu `MAU-TAY-` chưa tích khung nào.

**Tech Stack:** React 19, TypeScript, Tailwind v4, Node server `server/index.mjs` với SQLite, test bằng `vite-node` và `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-30-bo-file-phong-bang-va-mau-design.md`, chỉ mục "Bước 3. Đề nghị mẫu". Bước 1, 2, 4 không nằm trong kế hoạch này.

## Global Constraints

- Bắt buộc: mã mẫu, khách hàng, hình in, công nghệ, số khung, ngày cần. Số khung từ 1 đến 50. Ngày cần từ hôm nay trở đi.
- Trùng mã, khách hàng, công nghệ và ngày cần với đề nghị đang mở: báo trùng và không gửi.
- Sửa hoặc rút chỉ khi chưa khung nào được tích.
- Không thêm bước duyệt. Hàng mẫu không tính vào bảng so sánh kế hoạch.
- Chữ trên màn hình là tiếng Việt, gọi "Phòng Bảng". Dùng `Dialog`, `dialogBtn`, `dialogInput`, `dialogCheckbox` có sẵn; không tràn ngang ở 375 px; vùng chạm 44 px.
- Không thêm thư viện. Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- File Mẫu vẫn chạy song song đến khi có công tắc ở Bước 4.

## Review Focus

1. Mẫu chụp lần hai (cùng mã, khác ngày) không được tự xong theo phiếu lần một. Test ở Task 1.
2. File Mẫu có dòng trùng với đề nghị nhập tay: không tạo phiếu thứ hai, không đè phiếu nhập tay. Test ở Task 1.
3. Phòng Bảng vừa tích khung thì Phòng Mẫu bấm Rút: khung đã tích phải còn. Test ở Task 2.
4. Máy Phòng Mẫu mở suốt ngày không được làm đổi phiếu sản xuất. Test ở Task 2.
5. Hai mẫu khác nhau cùng size "S" không bị gộp thành một bộ khung ở Kế hoạch chụp. Test ở Task 1.

---

### Task 1: Quy tắc đề nghị mẫu

**Files:**
- Create: `src/utils/sampleRequests.ts`
- Modify: `src/utils/frameSet.ts` (`sharesFrameSet`), `src/store/useKhungBanStore.tsx` (`applySampleRows`, export để test)
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Produces:
  - `interface SampleDraft { styleCode: string; customer: string; print: string; technology: string; size: string; frames: number; neededDate: string; neededTime: string; urgent: boolean; note: string }`
  - `type SampleField = keyof SampleDraft`
  - `sampleProblems(d: SampleDraft, requests: PrepRequest[], now: string, editingId?: string): Partial<Record<SampleField, string>>`; `now` dạng `YYYY-MM-DDTHH:mm`
  - `buildSampleRequest(d: SampleDraft, meta: { id: string; by: string; at: string }): PrepRequest`
  - `draftFromSample(r: PrepRequest): SampleDraft`
  - `isManualSample(r: { id: string }): boolean`, đúng khi id bắt đầu bằng `MAU-TAY-`
  - `canChangeSample(r: PrepRequest): boolean`

- [ ] **Step 1: Viết test**

Thêm khối "23. Đề nghị mẫu nhập tay" vào `scripts/check-kehoach.mts`:

```ts
const d = { styleCode: ' M01 ', customer: 'ARENA', print: 'LOGO', technology: 'K3', size: 'S', frames: 4, neededDate: '2026-12-31', neededTime: '', urgent: true, note: '' };
const now = '2026-12-30T10:00';
const r = buildSampleRequest(d, { id: 'MAU-TAY-1', by: 'Lan', at: '30/12/2026 10:00' });
assert.deepEqual([r.type, r.status, r.styleCode, r.machine, r.artworkCode, r.groupSize, r.framesCount, r.plannedDate, r.urgent, r.createdBy],
  ['MAU', 'DA_XEP', 'M01', 'K3', 'LOGO', 'M01 SIZE S', 4, '2026-12-31', true, 'Lan']);
assert.deepEqual(r.selectedLayers, ['LOGO · Khung 1/4', 'LOGO · Khung 2/4', 'LOGO · Khung 3/4', 'LOGO · Khung 4/4']);
assert.deepEqual(draftFromSample(r), { ...d, styleCode: 'M01' });
assert.deepEqual(sampleProblems(d, [], now), {});
assert.deepEqual(Object.keys(sampleProblems({ ...d, styleCode: ' ', customer: '', print: '', technology: '', frames: 0, neededDate: '' }, [], now)).sort(),
  ['customer', 'frames', 'neededDate', 'print', 'styleCode', 'technology']);
assert.ok(sampleProblems({ ...d, frames: 51 }, [], now).frames);
assert.ok(sampleProblems({ ...d, frames: 1.5 }, [], now).frames);
assert.ok(sampleProblems({ ...d, neededDate: '2026-12-29' }, [], now).neededDate);
assert.ok(sampleProblems({ ...d, neededDate: '2026-12-30', neededTime: '09:00' }, [], now).neededTime);
assert.ok(sampleProblems({ ...d, styleCode: 'm01' }, [r], now).styleCode);                       // trùng, không phân biệt hoa thường
assert.deepEqual(sampleProblems(d, [r], now, 'MAU-TAY-1'), {});                                 // đang sửa chính nó
assert.deepEqual(sampleProblems(d, [{ ...r, status: 'DA_XONG' }], now), {});                    // đề nghị cũ đã xong
assert.deepEqual(sampleProblems({ ...d, technology: 'Oval' }, [r], now), {});
assert.deepEqual([canChangeSample(r), canChangeSample({ ...r, completedFrameIndices: [0] }), canChangeSample({ ...r, status: 'DA_XONG' }), canChangeSample({ ...r, id: 'MAU-AUTO-1' })], [true, false, false, false]);
// Chụp lần hai không tự xong theo lần một
assert.equal(sharesFrameSet({ ...r, id: 'MAU-TAY-2', neededDate: '2027-01-05' }, r), false);
// Hai mẫu khác nhau cùng size không gộp
const other = buildSampleRequest({ ...d, styleCode: 'M02' }, { id: 'MAU-TAY-3', by: 'Lan', at: '' });
assert.equal(groupRequestsByStyle([r, other], false).length, 2);
```

Cùng khối, gọi `applySampleRows` với state có `requests: [r]` và một dòng file `{ maMau: 'M01', khachHang: 'ARENA', hinhIn: 'KHAC', groupSize: 'S', soMau: 9, ngayCanMau: '2026-12-31', congNghe: 'K3', nguoiPhuTrach: '', mucUuTien: 'THAP' }`, định dạng `'INKAVA_MAU'`, `auto = true`. Kiểm: `added.length === 0`, `updated === 0`, `requests[0]` giữ `framesCount` 4.

- [ ] **Step 2: Chạy, thấy lỗi**

Run: `npx vite-node scripts/check-kehoach.mts`
Expected: FAIL, không tìm thấy `src/utils/sampleRequests`.

- [ ] **Step 3: Viết `src/utils/sampleRequests.ts`** theo chữ ký ở Interfaces. `groupSize` là `<mã> SIZE <size>`, không có size thì là mã. `productionDate`, `neededDate`, `plannedDate` đều là ngày cần; `plannedShift` là `CA_1`; `poNumber` là `MẪU-` cộng 3 chữ đầu của khách, viết hoa; `artworkLocked: true`. Lưu size vào `sizes: [size]` để `draftFromSample` đọc lại. Trùng thì báo ở ô mã mẫu: `Đã có đề nghị này của <createdBy>, Phòng Bảng chưa chụp xong.`

- [ ] **Step 4: Sửa `sharesFrameSet`:** trả `false` nếu một trong hai phiếu là `isManualSample`. Sửa `applySampleRows`: bỏ qua phiếu `isManualSample` ở phần cập nhật theo file.

- [ ] **Step 5: Chạy lại**

Run: `npx vite-node scripts/check-kehoach.mts && node node_modules/typescript/bin/tsc --noEmit`
Expected: `check-kehoach: OK`, tsc không báo lỗi.

- [ ] **Step 6: Commit** `Đề nghị mẫu: quy tắc kiểm và dựng phiếu nhập tay`

### Task 2: Máy chủ chặn đúng phạm vi Phòng Mẫu

**Files:**
- Create: `server/sampleGuard.mjs`
- Modify: `server/index.mjs` (ngay sau `revertUnauthorizedApprovals` trong `PUT /state`, cộng vào `reverted`), `server/Dockerfile` nếu file này liệt kê từng file server
- Test: `scripts/check-server.mjs`

**Interfaces:**
- Consumes: id `MAU-TAY-` và hình dạng phiếu ở Task 1.
- Produces: `limitSampleTeamChanges(prevState, next, account): number`, sửa thẳng `next`, trả số phiếu mẫu bị trả lại.

Quy tắc:
- Chỉ áp cho `account.role === 'SAMPLE_TEAM'` không có quyền riêng nào bật `true` trong `customPermissions`.
- Mọi khóa của `next` lấy lại từ `prevState`, trừ `requests`, `auditLogs`, `notifications`.
- `requests` dựng lại từ `prevState.requests`: phiếu `MAU-TAY-` chưa tích và chưa xong thì được sửa hoặc xóa; phiếu khác giữ nguyên bản cũ.
- Phiếu mới chỉ nhận khi id bắt đầu `MAU-TAY-`, `type` là `MAU`, `status` là `DA_XEP`, không có `completedFrameIndices`, `framesCount` nguyên từ 1 đến 50. Bản sửa cũng phải đạt các điều kiện này.
- Chỉ đếm vào số trả lại khi phiếu `MAU` bị từ chối. Khác biệt ở phiếu sản xuất thì giữ bản server, không báo lỗi.

- [ ] **Step 1: Viết test** `Phòng Mẫu chỉ thêm, sửa, rút được đề nghị mẫu chưa chụp` trong `scripts/check-server.mjs`. Tạo tài khoản `mau1` vai trò `SAMPLE_TEAM`. State gốc do admin lưu: `SX1` (`SAN_XUAT`, `framesCount: 6`), `MAU-TAY-1` (chưa tích), `MAU-TAY-2` (`completedFrameIndices: [0]`). Mỗi dòng là một lần PUT bằng `mau1`, rồi đọc lại bằng admin:

| Việc gửi lên | Kết quả trên server | `reverted` |
|---|---|---|
| Thêm `MAU-TAY-3` hợp lệ | có `MAU-TAY-3` | không có |
| Sửa `MAU-TAY-1` thành `framesCount: 5` | là 5 | không có |
| Xóa `MAU-TAY-2` | vẫn còn, `completedFrameIndices` là `[0]` | 1 |
| Đổi `SX1.framesCount` thành 1 và xóa `demands` | `SX1` vẫn 6, `demands` còn nguyên | không có |
| Thêm `MAU-TAY-4` với `status: 'DA_XONG'` | không có `MAU-TAY-4` | 1 |
| Xóa `MAU-TAY-1` | không còn | không có |

- [ ] **Step 2: Chạy, thấy lỗi**

Run: `node --test scripts/check-server.mjs`
Expected: FAIL ở dòng xóa `MAU-TAY-2`.

- [ ] **Step 3: Viết `limitSampleTeamChanges` và gọi trong `PUT /state`.**

- [ ] **Step 4: Chạy lại**

Run: `node --test scripts/check-server.mjs`
Expected: `pass 11`, `fail 0`.

- [ ] **Step 5: Commit** `Máy chủ: Phòng Mẫu chỉ sửa được đề nghị mẫu chưa chụp`

### Task 3: Thao tác gửi, sửa, rút

**Files:**
- Modify: `src/store/useKhungBanStore.tsx`, `src/App.tsx`
- Test: `scripts/check-kehoach.mts`

**Interfaces:**
- Consumes: mọi hàm của Task 1.
- Produces, trong `KhungBanContextValue`:
  - `saveSampleRequest: (draft: SampleDraft, editingId?: string) => void`
  - `withdrawSampleRequest: (id: string) => void`
  - Hàm thuần trong `src/utils/sampleRequests.ts`: `applySampleDraft(requests: PrepRequest[], draft: SampleDraft, meta: { id: string; by: string; at: string }, now: string, editingId?: string): PrepRequest[] | null`; `null` là không đổi gì.

- [ ] **Step 1: Viết test** cho `applySampleDraft`: thêm mới đứng đầu danh sách; sửa giữ nguyên id, `createdBy`, `createdAt` và vị trí; trả `null` khi còn lỗi, khi `editingId` không còn, và khi phiếu đang sửa đã có khung tích.

- [ ] **Step 2: Chạy, thấy lỗi**

Run: `npx vite-node scripts/check-kehoach.mts`
Expected: FAIL, `applySampleDraft` không phải hàm.

- [ ] **Step 3: Viết `applySampleDraft` và hai thao tác trong store.** Chỉ chạy khi `currentRole` là `SAMPLE_TEAM`. Rút là xóa phiếu khi `canChangeSample`. Mỗi thao tác ghi nhật ký và gửi thông báo cho `CANH_KHUNG_LEAD` qua `pushLogAndNotif`:
  - Gửi: `Đề nghị mẫu mới: <mã>`, nội dung `<n> khung <công nghệ>, cần <dd/mm/yyyy>`, mức `CRITICAL` nếu gấp, còn lại `INFO`.
  - Sửa: `Phòng Mẫu sửa đề nghị: <mã>`. Rút: `Phòng Mẫu rút đề nghị: <mã>`.

- [ ] **Step 4: Tài khoản Phòng Mẫu không chạy đồng bộ chung.** `triggerRealtimeSync` thoát sớm khi vai trò là `SAMPLE_TEAM`; `App.tsx` không gắn `AutoSampleSync` và `AutoScreenRoomTick` cho vai trò này.

- [ ] **Step 5: Chạy lại**

Run: `npx vite-node scripts/check-kehoach.mts && node node_modules/typescript/bin/tsc --noEmit`
Expected: `check-kehoach: OK`, tsc không báo lỗi.

- [ ] **Step 6: Commit** `Đề nghị mẫu: gửi, sửa, rút và báo Phòng Bảng`

### Task 4: Trang và hộp thoại của Phòng Mẫu

**Files:**
- Create: `src/components/SampleRequestView.tsx` (trang và hộp thoại)
- Modify: `src/App.tsx` (tab `dashboard` của `SAMPLE_TEAM` mở trang này), `src/components/Layout.tsx` (menu đó tên "Đề nghị mẫu"), `src/components/DashboardView.tsx` (bỏ phần riêng của `SAMPLE_TEAM`, nay không còn mở tới), `src/data/seedData.ts` (`permissionsSummary`: "Nhập đề nghị mẫu và theo dõi khung mẫu đã chụp")

**Interfaces:**
- Consumes: `saveSampleRequest`, `withdrawSampleRequest`, `sampleProblems`, `draftFromSample`, `canChangeSample`.
- Produces: `SampleRequestView()`.

- [ ] **Step 1: Dựng hộp thoại "Đề nghị mẫu mới"** (sửa thì là "Sửa đề nghị mẫu"), thứ tự ô đúng như hình trong spec. Hai cột từ `sm`, một cột ở điện thoại.
  - Công nghệ là danh sách chọn từ `FACTORY_TECH_LABELS`. Khách hàng gợi ý bằng `datalist` từ các phiếu mẫu đã có. Ngày cần mặc định hôm nay.
  - Lỗi hiện dưới từng ô sau lần bấm gửi đầu tiên, có `aria-invalid` và `aria-describedby`, con trỏ nhảy tới ô lỗi đầu tiên.
  - Nút: "Hủy", "Gửi và nhập tiếp" (ẩn khi sửa), "Gửi Phòng Bảng" (khi sửa là "Lưu thay đổi").
  - "Gửi và nhập tiếp" giữ mã mẫu, khách hàng, ngày cần; xóa ô còn lại; báo `Đã gửi <mã>, <n> khung <công nghệ>.`; con trỏ về ô hình in.

- [ ] **Step 2: Dựng trang.** `PageHeader` "Đề nghị mẫu" với nút chính "Đề nghị mẫu mới". Dưới là hai nhóm: "Đang chờ chụp" (gấp trước, rồi ngày cần sớm trước) và "Đã chụp đủ" (mới nhất trước). Mỗi dòng: mã, khách hàng, hình in, công nghệ, ngày cần, `Đã chụp <x>/<n>` hoặc `Đã chụp đủ`, nhãn "Khẩn" nếu gấp. Dòng `canChangeSample` có nút "Sửa" và "Rút"; rút hỏi lại bằng `ConfirmDialog`. Phiếu từ file Mẫu vẫn hiện, chỉ xem. Chưa có gì thì hiện "Chưa có đề nghị nào. Bấm Đề nghị mẫu mới để gửi Phòng Bảng."

- [ ] **Step 3: Kiểm kiểu và build**

Run: `node node_modules/typescript/bin/tsc --noEmit` và `npx vite build --outDir /tmp/kb-build --emptyOutDir`
Expected: cả hai thoát mã 0.

- [ ] **Step 4: Thử trên trình duyệt** ở 1360 và 375 px, chế độ dữ liệu cục bộ. Đăng nhập vai Phòng Mẫu: chỉ có một mục menu; gửi thiếu ô thì báo tại ô; gửi một mẫu gấp 4 khung; "Gửi và nhập tiếp" giữ đúng ba ô; gửi trùng bị chặn. Đổi sang vai Phòng Bảng: phiếu có trong Kế hoạch chụp với nhãn "Mẫu" và "Khẩn"; tích 2 khung. Quay lại Phòng Mẫu: thấy "Đã chụp 2/4", không còn nút Sửa và Rút.
Expected: đúng cả các điểm trên, `document.documentElement.scrollWidth` là 375, console không có lỗi.

- [ ] **Step 5: Commit** `Trang Đề nghị mẫu cho Phòng Mẫu nhập tay`

### Task 5: Kiểm toàn bộ và cho xem thử

- [ ] **Step 1:** Run: `npm run check`. Expected: `check-kehoach: OK`, `pass 11`, `fail 0`.
- [ ] **Step 2:** Mở bản xem thử trên localhost bằng vai Phòng Mẫu cho người dùng xem. Không tạo file ảnh. Chờ người dùng xem xong rồi mới hỏi gộp.
