# Gộp Việc tuần này vào Kế hoạch chụp

## Vì sao
Việc tuần này và Kế hoạch chụp cùng liệt kê mã cần chụp theo ngày trong tuần. Việc tuần này ít được mở. Đầu ca, Trưởng căng khung (trang mở đầu hiện là Việc tuần này) cần thấy trước nhất **mã cần chụp hôm nay**.

## Mục tiêu
- Một trang duy nhất cho lịch chụp: Kế hoạch chụp.
- Trưởng căng khung đăng nhập là vào Kế hoạch chụp, mở sẵn ngày hôm nay.
- Không mất hai phần chỉ Việc tuần này có:
  - các ô Việc phát sinh;
  - dòng tóm tắt tuần.

## Không làm
- Không đổi cách tính trạng thái đã chụp, số khung hay dữ liệu API.
- Không giữ lại phần lưới chấm từng khung theo ngày.

## Cách đã chọn (A)
Bỏ hẳn trang Việc tuần này. Phần riêng của nó chuyển sang Kế hoạch chụp.

Hai cách đã cân nhắc nhưng không chọn:
- **B. Chỉ ẩn trang:** các ô Việc phát sinh sẽ không còn ai thấy, và vẫn sót lại một trang không ai vào.
- **C. Chuyển các ô Việc phát sinh sang Tổng quan:** Trưởng căng khung không mở Tổng quan đầu ca, nên dễ bỏ lỡ báo gấp.

## Thiết kế
1. **Phân quyền** (`src/auth/permissions.ts`):
   - Bỏ tab `week` khỏi `NAV_TABS` và khỏi `allowedTabs` của mọi vai trò.
   - `CANH_KHUNG_LEAD.defaultTab` đổi thành `schedule`.
   - Tăng `PERMISSIONS_REV`. Khi chuyển bản phân quyền cũ, tài khoản nào có `week` trong quyền tùy chỉnh thì bỏ `week` và thêm `schedule` nếu chưa có.
   - Bỏ quy tắc rev 2 tự thêm lại `week`.
2. **Menu** (`Layout.tsx`, `App.tsx`, `FeatureIcon.tsx`):
   - Bỏ mục Việc tuần này ở menu bên và thanh dưới trên điện thoại.
   - Ai mở link cũ `#week` thì được chuyển sang `#schedule`.
3. **Ngày mặc định của Kế hoạch chụp:**
   - Không có `?day=` trên link thì mở vào hôm nay, nếu hôm nay nằm trong tuần đang xem.
   - Hôm nay không nằm trong tuần đó thì mở Cả tuần như hiện nay.
   - `?day=WEEK` vẫn mở Cả tuần.
4. **Dải Việc phát sinh** trên đầu Kế hoạch chụp, dưới tiêu đề trang:
   - Có ba ô giống Việc tuần này: Báo gấp / sự cố, Mẫu chờ chụp, Đề nghị hủy khung, cùng cách đếm.
   - Chỉ hiện những ô có số lớn hơn 0. Cả ba ô đều 0 thì không hiện dải.
   - Bấm ô thì mở danh sách mã ngay tại chỗ, như Việc tuần này đang làm.
   - Ô Đề nghị hủy khung có nút chuyển sang trang Duyệt hủy khung, chỉ hiện với vai trò được vào trang đó.
5. **Tóm tắt tuần:** thẻ "Cả tuần" trên dải ngày ghi thêm "x/y đã chụp", và "n tồn" khi có mã tồn ngày trước.
6. **Xóa:** `WeekWorkView.tsx` và các hàm chỉ trang này dùng (kiểm bằng grep). Tổng quan có KPI `detailKey: 'week'`; đây là tên nội bộ, không phải tab, nên giữ nguyên.

## Phần để người làm tự quyết
- Cách tách dải Việc phát sinh thành component.
- Chữ chính xác trên thẻ Cả tuần, miễn vừa với thẻ trên điện thoại.

## Kiểm tra
- Thêm vào `scripts/check-kehoach.mts` (hoặc file test phân quyền nếu có) phép thử chuyển quyền cũ: quyền tùy chỉnh có `week` sẽ thành `schedule`, không còn `week`.
- Xem trên trình duyệt ở khổ điện thoại và 1440px:
  - đăng nhập Trưởng căng khung vào thẳng Kế hoạch chụp, mở ngày hôm nay;
  - dải Việc phát sinh hiện 14 báo gấp;
  - link `#week` chuyển sang `#schedule`.
