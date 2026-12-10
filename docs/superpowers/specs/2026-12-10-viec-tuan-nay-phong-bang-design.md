# Màn "Việc tuần này" cho Phòng Bảng — thiết kế

Ngày: 2026-12-10. Trạng thái: chờ duyệt.

## 1. Mục đích

Phòng Bảng hiện bị động: Kế hoạch và Sản xuất chỉ báo mã cần chụp trước 1 ngày, nên phòng luôn full năng lực và phải trao đổi qua Zalo. Hệ thống đã có lịch chạy máy cả tuần từ API Kế hoạch, và file Excel của Phòng Bảng đã được đồng bộ lên SharePoint. Màn này cho Phòng Bảng thấy cả tuần cần chụp gì, cái nào đã chụp, cái nào chưa, để sắp xếp trước thay vì chữa cháy trong ngày.

Nguyên tắc nền (user chốt): hệ thống chỉ đọc kế hoạch từ API và hiển thị. Không tự xếp hay đổi lịch của ai. Phòng Bảng vẫn ghi vào Excel như thói quen, nhưng ghi trước 1 tuần thay vì trong ngày.

## 2. Mục tiêu / không phải mục tiêu

Mục tiêu
- Phòng Bảng mở là biết tuần này phải làm gì, mã nào cần chụp trước.
- Mỗi mã hiện: công nghệ, số khung (1 bộ cho mỗi mã và công nghệ), mã khung, nhóm size nếu API có, ngày cần.
- Trạng thái chỉ có hai loại, theo quy ước màu: **tô xanh lá = đã chụp; mọi màu khác hoặc không tô = chưa chụp**.
- Mã gấp, mã mẫu, đề nghị hủy khung hiện cùng màn hình.

Không làm trong đợt này
- Ghi ngược vào Excel.
- Tự gợi ý thứ tự chụp.
- Khung rập dùng chung giữa hai mã.
- Diễn giải ý nghĩa các màu khác xanh (user sẽ gửi sau; hiện bỏ qua).

Phản mục tiêu: màn này không được trở thành nơi tự xếp lịch thay Kế hoạch hay Phòng Bảng.

## 3. Ràng buộc

- Nhu cầu nhà máy: 1 mã chạy nhiều máy cùng công nghệ dùng chung 1 bộ khung; phòng bảng chỉ chụp 1 bộ cho 1 mã mỗi công nghệ.
- Nhóm phân quyền/đăng nhập giữ nguyên (user đang test giao diện các phòng).
- Khóa API và link SharePoint nằm trong `.env.local`, không đưa vào repo hay giao diện.
- Phạm vi dữ liệu: từ đầu tuần này (mốc đã áp ở Kiểm kho khung).
- Phần đọc xanh lá dùng `isGreenFillCell` ([src/utils/excelUtils.ts](../../../src/utils/excelUtils.ts)); quy ước mới không đổi code này. Khi có ý nghĩa màu, chỉ sửa hàm này.

## 4. Các hướng đã cân nhắc

A. Server tự đọc file Phòng Bảng định kỳ, lưu vào SQLite; màn hình đọc bản lưu. (Chọn.)
B. Giữ như hiện nay: chỉ Admin bấm đồng bộ. Đơn giản nhưng dữ liệu cũ, phòng bảng không tự thấy việc mới.
C. Trình duyệt mỗi người tự tải file. Chậm, lặp việc, lộ link SharePoint cho trình duyệt.

Chọn A vì Phòng Bảng cần số liệu mới mà không phải nhờ Admin. Đổi giá phải trả: server cần đọc xlsx, Dockerfile hiện chỉ copy `index.mjs` và `sharepoint.mjs`, phải bổ sung thư viện `xlsx` và mã đọc màu.

## 5. Thiết kế

### 5.1 Server
- Một tác vụ chạy mỗi 10 phút (cấu hình được): tải file qua `getSharePointSourceFile`, đọc hai sheet, lưu vào bảng `screen_room_plan` sẵn có. Lỗi tải thì giữ bản cũ và ghi thời điểm cập nhật thành công gần nhất.
- Dùng chung một hàm đọc với trình duyệt (tách phần phân tích khỏi `File` của trình duyệt) để quy tắc xanh/không xanh chỉ có một nơi.
- Nút "Đồng bộ ngay" của Admin giữ lại.

### 5.2 Màn hình (vai trò Phòng Bảng, tab mặc định)
- Tiêu đề: "Việc tuần này", kèm "Cập nhật file lúc hh:mm" để người xem biết dữ liệu mới đến đâu.
- Tóm tắt một dòng: số mã cần chụp trong tuần, đã chụp, chưa chụp, quá hạn.
- Bảng theo ngày cần (7 ngày từ hôm nay): mỗi dòng là một mã + công nghệ, gồm số khung, mã khung, nhóm size (nếu API có), ngày cần, trạng thái.
- Trạng thái: xanh = đã chụp; vàng = chưa chụp. Mã quá hạn chưa chụp hiện nhãn "quá hạn" bằng chữ, không chỉ bằng màu.
- Khối riêng ở đầu bảng: mã gấp/sự cố (từ tổ trưởng báo), mã mẫu, đề nghị hủy khung.
- Chỉ đọc: không có nút sửa lịch.

### 5.3 Ghép dữ liệu
- Nguồn nhu cầu: API Kế hoạch (mã, công nghệ, số khung, ngày cần).
- Nguồn trạng thái: file Phòng Bảng, ghép theo mã hàng + công nghệ + ngày cần (đã có `lookupScreenRoomPlan`).
- Mã có trong API nhưng không có dòng trong file: tính là chưa chụp.
- Hạn lấy từ API, vì cột NGAY CAN của file phần lớn trống.
- Không có mã khung trong file, nên ghép chỉ gần đúng theo mã + công nghệ. Màn hiển thị điều này ở chú thích, không giấu.

## 6. Việc để người xây quyết

- Giao diện chi tiết, cách nhóm theo ngày hay theo công nghệ.
- Chu kỳ đọc nếu 10 phút không phù hợp.
- Chi tiết triển khai tách hàm đọc xlsx dùng chung giữa server và trình duyệt.

## 7. Rủi ro và điểm chưa biết

- Dữ liệu file có lỗi sẵn: 83 dòng xanh nhưng số khung 0/trống, một số dòng trùng, 527/593 dòng thiếu ngày cần. Màn hình chịu được các dòng này nhưng sẽ hiện thiếu hoặc lệch cho tới khi Phòng Bảng nhập đủ.
- Ý nghĩa các màu khác xanh chưa rõ; mọi màu đó hiện tính "chưa chụp", có thể làm thừa việc nếu thực ra có nghĩa khác.
- Nhóm size thường rỗng vì API trả `nhomSize` null, nên phần này chỉ hiện khi có.
- Chưa thử trên hai trình duyệt và chưa triển khai server mới.
