# Đối chiếu chụp theo kế hoạch và phát sinh (Tổng quan, admin)

Ngày: 22/12/2026 · Trạng thái: đã duyệt

## Mục đích

Admin cần biết Phòng Bảng chụp có bám kế hoạch không. Bảng cho biết bao nhiêu % khung đã chụp là đúng kế hoạch và bao nhiêu % là phát sinh. Bảng cũng chỉ rõ mã nào đúng, mã nào chụp thiếu hoặc dư, mã nào chưa chụp, mã nào phát sinh. Bảng xem trực tiếp trên app, còn Excel chỉ dùng để xuất khi cần.

## Mục tiêu

- Đặt ở trang **Tổng quan**, dưới "Chụp hôm nay", **chỉ admin thấy**.
- Phần trên cùng: tổng khung đã chụp, khung **theo kế hoạch** kèm %, khung **phát sinh** kèm %. Phát sinh chia tiếp thành ngoài kế hoạch (nhãn vàng) và chụp thêm (nhãn xám).
  - **% tính trên tổng khung đã tô xanh trong file Phòng Bảng.** Theo kế hoạch cộng phát sinh bằng 100%.
- **Bảng đối chiếu**: mỗi hàng gồm cột Kế hoạch, cột Đã chụp và cột Kết quả. Mã trùng kế hoạch thì hai bên nằm cùng hàng.
- **Kết quả** của mỗi hàng là một trong các loại sau:
  - `Đúng`: khung chụp bằng khung kế hoạch.
  - `Đúng · thiếu N` hoặc `Đúng · dư N`.
  - `Chưa chụp`: có trong kế hoạch, chưa có dòng xanh.
  - `Phát sinh · ngoài KH` (vàng) hoặc `Phát sinh · chụp thêm` (xám).
- **Thời gian**: Tuần (mặc định là tuần này), Tháng, Tùy chọn. Chỉ xem lùi được 6 tháng và không trước 01/04/2026.
- **Bộ lọc nhanh**: Tất cả, Đúng, Chưa chụp, Phát sinh. Có ô tìm mã.
- Bấm vào một mã sẽ mở `KehoachFrameListDialog`, giống ở Kế hoạch chụp.
- Nút **Xuất Excel** xuất đúng bảng đang xem, mỗi hàng một dòng, có cột Kết quả.
- Tự cập nhật mỗi 60 giây, theo nhịp đọc lại file Phòng Bảng.
- Trên điện thoại, mỗi hàng là một thẻ: dòng kế hoạch ở trên, dòng đã chụp ở dưới.

## Không làm

- Biểu đồ theo tháng.
- So sánh giữa các tổ.
- Đo % hoàn thành kế hoạch (cách B: chia trên tổng khung kế hoạch).
- Lưu sổ chốt số mỗi ngày.

## Cách làm đã chọn: tính mỗi lần mở

Các cách đã cân nhắc:

1. **Tính mỗi lần mở** (đã chọn). Server trả các dòng xanh trong khoảng ngày, app phân loại bằng chính các hàm Kế hoạch chụp đang dùng. Nhờ vậy số khớp với mục "Đã chụp ngoài kế hoạch". Giới hạn là chỉ xem lùi được 6 tháng, vì app chỉ giữ phiếu đã xong trong 6 tháng (`STATE_RETENTION_MONTHS`).
2. **Chốt số mỗi ngày rồi lưu lại.** Số không đổi về sau, nhưng chỉ có số từ ngày bắt đầu bật. Ngày không ai mở app thì phải tính bù.
3. **Gọi endpoint theo ngày lặp nhiều lần.** Không phải sửa server, nhưng một tháng cần 31 lần gọi, chậm mà kết quả không khác cách 1.

## Dữ liệu và quy tắc

**Server**
- `GET /sharepoint/screen-room-plan` nhận thêm `?from=YYYY-MM-DD&to=YYYY-MM-DD`.
- Trả mọi dòng `shotCompleted` có `from <= date <= to`.
- Khoảng ngày tối đa 186 ngày, tối đa 10000 dòng.
- Trả 400 nếu ngày sai định dạng, `from > to` hoặc khoảng quá dài.
- Ở chế độ local, app lọc từ `readLocalPlan()`.

**Phía đã chụp**
- Lấy từ `getShotEntries` trong khoảng ngày, gộp theo mã cộng công nghệ.
- Mỗi hàng cộng dồn khung và liệt kê các ngày chụp.

**Phân loại phát sinh**
- Gọi `shotsNotInPlan(rows, requests, day, schedule)` cho từng ngày trong khoảng, nên khớp tuyệt đối với Kế hoạch chụp.
- Dòng xanh nằm trong kết quả là phát sinh, các dòng còn lại là theo kế hoạch.

**Phía kế hoạch**
- Gồm các phiếu `PrepRequest` không bị hủy, có `plannedDate` (nếu thiếu thì dùng `neededDate`) nằm trong khoảng ngày.
- Thêm cả phiếu ngoài khoảng ngày nhưng khớp với một dòng xanh "theo kế hoạch" trong khoảng, ví dụ kế hoạch tuần trước mà chụp tuần này.
- Khung kế hoạch là `framesCount`, gộp theo mã cộng công nghệ.

**Ghép hàng**
- Dùng cùng quy tắc với `completeRequestByShot`: `tokensMatchStyle`, và công nghệ phải trùng (trừ khi một bên chưa gán máy).
- Cần export `tokensMatchStyle` hoặc thêm một hàm ghép dùng chung trong `screenRoomTick.ts`.

**Tính %**
- Theo kế hoạch = tổng khung của các dòng xanh không phát sinh.
- Phát sinh = tổng khung `shotsNotInPlan`.
- Hàng `Chưa chụp` không tính vào %.

**Phiếu kế hoạch đã xong theo API**
- Đây là phiếu `DA_XONG` nhưng không có dòng xanh trong khoảng ngày (khung đã chụp từ trước).
- Hiện kết quả `Đã xong trước kỳ` và không tính vào %. Quyết định này do builder đặt.

**Vàng/xám cho kỳ cũ**
- Lịch in API (`kehoachAssignments`) chỉ có cho đợt hiện tại.
- Vì vậy tuần cũ hầu hết sẽ ra vàng. Điều này chấp nhận được và ghi chú nhỏ dưới bảng.

## Phần để builder tự quyết

- Tách thành component riêng `PlanVsShotPanel.tsx`, phần tính toán là hàm thuần trong `src/utils/`, kèm test trong `scripts/check-kehoach.mts`.
- Thiết kế giao diện theo token và kiểu thẻ hiện có (`rounded-xl border border-ink-border bg-white shadow-2xs`). Danh sách dài thì cuộn bên trong khung.
- Excel dùng `xlsx` như các hàm trong `excelUtils.ts`.
