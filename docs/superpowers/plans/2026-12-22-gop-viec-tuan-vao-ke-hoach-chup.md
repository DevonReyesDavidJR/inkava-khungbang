# Gộp Việc tuần này vào Kế hoạch chụp: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Mục tiêu:** Bỏ trang Việc tuần này. Kế hoạch chụp trở thành trang mở đầu của Trưởng căng khung, mở sẵn ngày hôm nay, có thêm dải Việc phát sinh và số đã chụp của cả tuần.

**Cách làm:**
- Tách cách đếm Việc phát sinh ra một hàm thuần (`workIncidents`) để test được, rồi vẽ nó bằng một component nhỏ đặt trên đầu Kế hoạch chụp.
- Sau khi phần đó đã nằm ở Kế hoạch chụp mới xóa tab `week`: phân quyền (thêm một lần chuyển quyền cũ), menu, routing, rồi xóa `WeekWorkView.tsx`.

**Công nghệ:** React 19, TypeScript, Tailwind v4, Vite. Test bằng `vite-node scripts/check-kehoach.mts` (assert của Node).

**Spec:** `docs/superpowers/specs/2026-12-22-gop-viec-tuan-vao-ke-hoach-chup-design.md`

## Ràng buộc chung

- Chữ trên giao diện viết bằng tiếng Việt, dùng đúng các nhãn đang có: "Báo gấp / sự cố", "Mẫu chờ chụp", "Đề nghị hủy khung", "Cả tuần".
- Không đổi cách tính đã chụp, cách tính số khung, hay dữ liệu API.
- Khoảng trống theo DESIGN.md:
  - giữa các phần trên trang: `space-y-5`;
  - đệm thẻ: `p-4`;
  - thanh tiêu đề nhóm: `px-4 py-2`.
- Cỡ chữ theo DESIGN.md: chữ phụ `text-xs`, chữ thân `text-sm`.
- Mọi lệnh chạy từ gốc repo. Đủ điều kiện khi cả ba qua:
  - `node node_modules/typescript/bin/tsc --noEmit`
  - `npm run check`
  - `npx vite build`

## Những chỗ test không chạm tới (người duyệt cần xem kỹ)

1. **Người có quyền tùy chỉnh chỉ gồm `['week']`:** sau khi chuyển phải vào được Kế hoạch chụp. Không được rơi về `['dashboard']` vì danh sách bị lọc rỗng. Test ở Task 3 có trường hợp này.
2. **Link cũ `#week` hoặc bookmark:** phải mở Kế hoạch chụp, không mở Tổng quan. Kiểm bằng tay ở Task 4.
3. **Hôm nay là Chủ nhật, hoặc tuần đang xem không chứa hôm nay:** Kế hoạch chụp mở Cả tuần, không chọn một ngày không có trên dải. Test ở Task 2.
4. **Đội mẫu (`isSampleTeam`):** thẻ Cả tuần vẫn giữ số đếm như cũ. Dải Việc phát sinh vẫn hiện nếu có việc. Kiểm bằng tay ở Task 4.
5. **Vai trò không được vào Duyệt hủy khung:** ô Đề nghị hủy khung không hiện nút chuyển trang. Test ở Task 1 qua `tab` của từng ô, và kiểm bằng tay ở Task 4.

---

### Task 1: Dải Việc phát sinh và số đã chụp của cả tuần trên Kế hoạch chụp

**Files:**
- Create: `src/utils/workIncidents.ts`
- Create: `src/components/WorkIncidentStrip.tsx`
- Modify: `src/components/ScheduleView.tsx` (đặt dải ngay dưới `PageHeader`, khoảng dòng 932; sửa `count` của thẻ `WEEK`, khoảng dòng 1313)
- Test: `scripts/check-kehoach.mts` (thêm case 16 ở cuối file)

**Interfaces:**
- Produces:
  ```ts
  export type WorkIncidentId = 'urgent' | 'sample' | 'dispose';
  export interface WorkIncident { id: WorkIncidentId; title: string; tab: 'schedule' | 'disposal'; list: string[] }
  export function workIncidents(requests: PrepRequest[], disposals: DisposalRequest[]): WorkIncident[];
  export const WorkIncidentStrip: React.FC<{ incidents: WorkIncident[]; canOpenDisposal: boolean; onNavigate: (tab: 'schedule' | 'disposal') => void }>;
  ```
  Lấy `DisposalRequest` từ chỗ `WeekWorkView.tsx` đang import kiểu của `disposals`.

- [ ] **Bước 1: Viết test hỏng trước.** Thêm vào `scripts/check-kehoach.mts`:
  ```ts
  // 16. Việc phát sinh (chuyển từ Việc tuần này): đếm như cũ, đúng thứ tự, ô hủy khung trỏ sang Duyệt hủy khung.
  {
    const { workIncidents } = await import('../src/utils/workIncidents.ts');
    const req = (o: Partial<PrepRequest>) => ({ id: o.id!, styleCode: o.styleCode ?? 'X', framesCount: 2, status: 'CHO_XEP', type: 'SAN_XUAT', neededDate: '2026-12-22', ...o }) as PrepRequest;
    const out = workIncidents(
      [
        req({ id: 'a', type: 'AD_HOC' }),
        req({ id: 'b', type: 'AD_HOC', status: 'DA_XONG' }),
        req({ id: 'c', type: 'AD_HOC', orderCancelled: true }),
        req({ id: 'd', type: 'MAU' }),
        req({ id: 'e', type: 'MAU', status: 'DA_XONG' }),
      ],
      [{ id: 'x', styleCode: 'Z', status: 'CHO_DUYET_NG' }, { id: 'y', styleCode: 'Z', status: 'DA_HUY' }] as DisposalRequest[],
    );
    assert.deepEqual(out.map((b) => b.id), ['urgent', 'sample', 'dispose']);
    assert.deepEqual(out.map((b) => b.list.length), [1, 1, 1]);
    assert.equal(out[2].tab, 'disposal');
  }
  ```
  Nếu phiếu thiếu trường nào mà `isOpenUrgentRequest` cần, bổ sung vào `req`. `DA_HUY` là một trạng thái không nằm trong ba trạng thái đang chờ; nếu enum dùng tên khác thì lấy tên đúng.

- [ ] **Bước 2: Chạy và xác nhận test hỏng.** Chạy `npm run check`. Kết quả mong đợi: lỗi không tìm thấy module `workIncidents.ts`.

- [ ] **Bước 3: Viết `workIncidents`.** Chuyển nguyên ba bộ lọc `urgent`, `samples`, `pendingDisposals` và ba chuỗi `list` từ `WeekWorkView.tsx` (khoảng dòng 302–304 và 330–345) sang `src/utils/workIncidents.ts`. Nhãn và chuỗi giữ y nguyên.

- [ ] **Bước 4: Chạy lại test.** Chạy `npm run check`. Kết quả mong đợi: `check-kehoach: OK`, `fail 0`.

- [ ] **Bước 5: Viết `WorkIncidentStrip` và đặt lên trang.**
  - Lấy khối JSX `<section aria-label="Việc phát sinh">` ở `WeekWorkView.tsx` (khoảng dòng 412–447), cùng state `openBlock`.
  - Chỉ vẽ những ô có `list.length > 0`. Không có ô nào thì trả về `null`.
  - Lưới dùng `sm:grid-cols-{số ô}`, để khi chỉ còn hai ô thì không chừa trống một cột.
  - Chỉ hiện nút "Mở màn chi tiết" / "Xem đủ … mục" khi `tab === 'schedule'` hoặc `canOpenDisposal` là true.
  - Trong `ScheduleView`, truyền `canOpenDisposal = perms.allowedTabs.includes('disposal')`. Lấy `perms` theo cách các view khác đang làm.
  - Với tab `schedule`, `onNavigate` chỉ cuộn lên đầu danh sách, vì người dùng đã ở trang này rồi.
  - Với tab `disposal`, đặt `window.location.hash = '#disposal'`. `App` đã nghe sự kiện `hashchange`.

- [ ] **Bước 6: Sửa thẻ Cả tuần.** Khi `!isSampleTeam`, `count` là `` `${weekShot}/${weekPlanned} đã chụp` ``, trong đó:
  - `weekPlanned = dayLoadSummaries.reduce((s, d) => s + d.total, 0)`;
  - `weekShot = weekPlanned - weekTotalFrames`.

  Đội mẫu giữ nguyên `` `${weekTotalFrames} khung` ``. Số "tồn" đã có ở dòng `backlogTotal` ngay dưới dải ngày, nên không ghi thêm vào thẻ.

- [ ] **Bước 7: Kiểm tra.** Chạy tsc và `npm run check`. Kết quả mong đợi: cả hai qua.

- [ ] **Bước 8: Commit**
  ```bash
  git add src/utils/workIncidents.ts src/components/WorkIncidentStrip.tsx src/components/ScheduleView.tsx scripts/check-kehoach.mts
  git commit -m "Kế hoạch chụp: dải Việc phát sinh và số đã chụp cả tuần"
  ```

### Task 2: Kế hoạch chụp mở sẵn ngày hôm nay

**Files:**
- Modify: `src/components/ScheduleView.tsx` (state `selectedDay`, khoảng dòng 102–107)
- Test: `scripts/check-kehoach.mts` (case 17)

**Interfaces:**
- Produces: `export function initialScheduleDay(param: string | null, weekDates: string[], today: string): string`, trong file mới `src/utils/scheduleDay.ts`.

- [ ] **Bước 1: Viết test hỏng trước.**
  ```ts
  // 17. Ngày mở mặc định của Kế hoạch chụp.
  {
    const { initialScheduleDay } = await import('../src/utils/scheduleDay.ts');
    const week = ['2026-12-21', '2026-12-22', '2026-12-23'];
    assert.equal(initialScheduleDay(null, week, '2026-12-22'), '2026-12-22');
    assert.equal(initialScheduleDay(null, week, '2026-12-27'), 'WEEK'); // hôm nay không có trên dải
    assert.equal(initialScheduleDay('WEEK', week, '2026-12-22'), 'WEEK');
    assert.equal(initialScheduleDay('2026-12-23', week, '2026-12-22'), '2026-12-23');
    assert.equal(initialScheduleDay('2026-11-01', week, '2026-12-22'), '2026-12-22'); // ngày lạ thì về hôm nay
  }
  ```

- [ ] **Bước 2: Chạy và xác nhận test hỏng.** Chạy `npm run check`. Kết quả mong đợi: lỗi không tìm thấy module.

- [ ] **Bước 3: Viết hàm và dùng nó.** Viết `initialScheduleDay` trong `src/utils/scheduleDay.ts`. Trong state của `ScheduleView`, gọi `initialScheduleDay(paramDay, days.map((d) => d.date), TODAY)`.

- [ ] **Bước 4: Kiểm tra.** Chạy `npm run check` và tsc. Kết quả mong đợi: cả hai qua.

- [ ] **Bước 5: Commit**
  ```bash
  git add src/utils/scheduleDay.ts src/components/ScheduleView.tsx scripts/check-kehoach.mts
  git commit -m "Kế hoạch chụp mở sẵn ngày hôm nay"
  ```

### Task 3: Bỏ trang Việc tuần này

**Files:**
- Modify: `src/auth/permissions.ts`
  - xóa `'week'` khỏi `NAV_TABS` và khỏi mọi `allowedTabs`;
  - `CANH_KHUNG_LEAD.defaultTab: 'schedule'`;
  - `PERMISSIONS_REV = 4`;
  - thêm một bước chuyển rev 4 trong `migrateOverrides`.
- Modify: `src/components/Layout.tsx`
  - xóa `'week'` khỏi kiểu `NavTab`;
  - xóa mục nav `id: 'week'`.
- Modify: `src/App.tsx`
  - `getTabFromHash`: chuỗi `'week'` trả về `'schedule'`;
  - xóa lazy import và dòng render `WeekWorkView`.
- Modify: `src/components/FeatureIcon.tsx`: xóa key `week` và `'week'` khỏi kiểu `name`.
- Delete: `src/components/WeekWorkView.tsx`
- Test: `scripts/check-kehoach.mts` (case 18)

**Interfaces:**
- Consumes: Task 1 đã chuyển Việc phát sinh sang Kế hoạch chụp, nên xóa `WeekWorkView` không làm mất chức năng.

- [ ] **Bước 1: Viết test hỏng trước.**
  ```ts
  // 18. Bỏ tab Việc tuần này: quyền cũ có 'week' chuyển thành 'schedule'.
  {
    const { resolvePermissions, NAV_TABS } = await import('../src/auth/permissions.ts');
    assert.ok(!(NAV_TABS as string[]).includes('week'));
    const onlyWeek = resolvePermissions('CANH_KHUNG_LEAD', { baseRev: 3, allowedTabs: ['week'] } as never);
    assert.deepEqual(onlyWeek.allowedTabs, ['schedule']);
    assert.equal(onlyWeek.defaultTab, 'schedule');
    const both = resolvePermissions('PLANNER', { baseRev: 3, allowedTabs: ['dashboard', 'week', 'schedule'] } as never);
    assert.deepEqual(both.allowedTabs, ['dashboard', 'schedule']); // không trùng 'schedule'
    assert.equal(resolvePermissions('CANH_KHUNG_LEAD').defaultTab, 'schedule');
  }
  ```
  Nếu `resolvePermissions` bắt buộc `overrides`, dùng `getPermissions('CANH_KHUNG_LEAD')` cho dòng cuối. Nếu `PLANNER` không phải tên vai trò, lấy vai trò có `'week'` ở khoảng dòng 70 của `permissions.ts`.

- [ ] **Bước 2: Chạy và xác nhận test hỏng.** Chạy `npm run check`. Kết quả mong đợi: assert `NAV_TABS` hỏng.

- [ ] **Bước 3: Sửa phân quyền.**
  - Bước chuyển rev 4 đặt sau rev 3. Khi `rev < 4` và `next.allowedTabs` có `'week'`: bỏ `'week'`, rồi thêm `'schedule'` nếu chưa có.
  - Giữ nguyên quy tắc rev 2 (thêm `'week'`). Bước rev 4 chạy ngay sau sẽ đổi nó thành `'schedule'`, nên tài khoản rất cũ vẫn có Kế hoạch chụp.
  - Vì giữ rev 2, kiểu `allowedTabs` trong overrides phải nhận được chuỗi `'week'`. Nếu kiểu đang là `NavTab[]` thì dùng `string[]` trong hàm migrate.

- [ ] **Bước 4: Gỡ menu, routing và xóa trang.** Xóa `src/components/WeekWorkView.tsx`. Sau đó dùng tsc để tìm các chỗ còn dùng `'week'` và sửa hết, theo danh sách file ở trên.

- [ ] **Bước 5: Dọn phần chỉ trang này dùng.** Grep các export mà `WeekWorkView` từng import riêng (trong `src/utils`, `src/components`). Export nào không còn ai dùng thì xóa.
  - `DashboardView` có `detailKey: 'week'`. Đây là tên nội bộ của một KPI, không phải tab, nên giữ.
  - Comment "Một thanh ngày chung với Việc tuần này" trong `ScheduleView` sửa thành "Một thanh ngày chung với Kiểm kho khung".
  - Grep "Việc tuần này" trong `src/`, `DESIGN.md` và `README*`. Sửa chỗ nào đang mô tả trang đó như một trang còn tồn tại.

- [ ] **Bước 6: Kiểm tra.** Chạy tsc, `npm run check` và `npx vite build`. Kết quả mong đợi: cả ba qua; `grep -rn "WeekWorkView\|'week'" src` chỉ còn `detailKey` của Dashboard.

- [ ] **Bước 7: Commit**
  ```bash
  git add -A src scripts DESIGN.md
  git commit -m "Bỏ trang Việc tuần này; quyền cũ chuyển sang Kế hoạch chụp"
  ```

### Task 4: Kiểm tra trên trình duyệt

**Files:** không có. Chỉ dùng `.claude/launch.json` tạm như các lần trước, xem xong thì xóa.

- [ ] **Bước 1: Khởi động bản xem thử.** Chạy `npx vite --port 5179` với `VITE_DATA_MODE=local`.
- [ ] **Bước 2: Xem với quyền Admin, ở khổ 1440px và khổ điện thoại 375px.**
  - Kế hoạch chụp mở sẵn ngày 22/12.
  - Dải Việc phát sinh hiện "Báo gấp / sự cố 14".
  - Thẻ Cả tuần ghi "x/y đã chụp".
  - Menu bên và thanh dưới không còn "Việc tuần này". Thanh dưới trên điện thoại còn 4 mục, chia đều.
- [ ] **Bước 3: Mở `http://localhost:5179/#week`.** Kết quả mong đợi: hash chuyển thành `#schedule`.
- [ ] **Bước 4: Xem vai trò Trưởng căng khung.** Dùng bộ chọn vai trò của Admin. Kết quả mong đợi: vào thẳng Kế hoạch chụp, và ô Đề nghị hủy khung có nút chuyển trang, vì vai trò này được vào Duyệt hủy khung.
- [ ] **Bước 5: Dọn.** Tắt bản xem thử, rồi `rm -f .claude/launch.json && rmdir .claude`.
