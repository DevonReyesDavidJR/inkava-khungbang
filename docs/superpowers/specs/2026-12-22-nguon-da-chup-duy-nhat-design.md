# Một nguồn "đã chụp" duy nhất theo từng mã khung

Ngày: 2026-12-22 · Trạng thái: đã duyệt

## Vì sao

Mã khung chụp thực tế hiện lệch với kế hoạch trên app. Quy trình thật: Kế hoạch gửi mã khung qua API, Phòng Bảng mở app Inkava xem danh sách mã khung và số lượng cần chụp, chụp đúng các mã đó, rồi tô xanh dòng trong file Excel kèm ghi chú tự do. File không có cột mã khung; đối chiếu thử trên dữ liệu thật: 0/347 mã khung được ghi nguyên văn trong ghi chú, ghép theo từng đoạn mã thì nhiều kết quả nhầm. App vì vậy đang có ba nguồn "đã chụp":

- Ô tích từng khung trên phiếu (`completedFrameIndices`, tự tích theo file Phòng Bảng trừ khi `screenTickManual`): Kế hoạch chụp, Tổng quan, hộp danh sách mã khung, Gợi ý chụp hôm nay.
- Đọc thẳng file Phòng Bảng rồi đoán (`shotStatusFromPlan`, `colorShotFromPlan`): Việc tuần này, Lịch máy theo tuần, bảng Khung kế hoạch.
- Bản ghi riêng của Kho chứa khung (`verifiedFrames`).

Cùng một mã hàng có thể "đã chụp" ở trang này và "chưa" ở trang kia. Mục tiêu: thông tin truyền tải đúng và giống nhau ở mọi trang.

## Mục tiêu

1. Ô tích từng mã khung là nguồn "đã chụp" duy nhất. Mọi trang đọc qua một hàm chung.
2. Phòng Bảng tích ngay trên danh sách mã khung họ đang xem để chụp (tích từng khung hoặc tích đủ).
3. File Phòng Bảng tô xanh chỉ tự điền cho khung chưa ai tích; tích tay luôn thắng.
4. Mỗi mã hàng cho thấy chỗ lệch: đã chụp đúng, còn thiếu, chụp ngoài kế hoạch (thêm mã kèm ghi chú), mã Kế hoạch đổi sau khi đã chụp.
5. Kho chứa khung lấy từ chính các ô tích đó.

## Không làm

- Không bắt Phòng Bảng ghi thêm cột trong Excel, không tách mã khung từ ghi chú.
- Không làm gọn trang Tổng quan trong việc này (bàn riêng ngay sau, dùng hàm chung này).
- Không đổi cách lấy dữ liệu API Kế hoạch hay lịch đồng bộ.

## Phản mục tiêu

- Hai trang hiện trạng thái khác nhau cho cùng một mã khung.
- Ô tích bị lệch sang khung khác khi Kế hoạch đổi thứ tự hoặc thêm bớt mã khung.
- Tích tay bị file Phòng Bảng ghi đè.

## Ràng buộc

- Dữ liệu trạng thái chung đi qua `PUT /state` (giới hạn 5 MB, gộp 3 chiều theo `baseVersion`), giữ phần thêm nhỏ.
- Phiếu cũ đã tích theo vị trí vẫn phải hiện đúng sau khi đổi.
- Giao diện theo DESIGN.md: không thêm họ màu, nút chữ nhỏ trong bảng dùng `.tap-target`.

## Các hướng đã xét

- **A. Thêm cột MÃ KHUNG trong file Phòng Bảng:** so chính xác nhưng bắt Phòng Bảng ghi thêm ở Excel. Không chọn vì họ vốn đã xem mã khung trên app.
- **B. Tích mã khung đã chụp ngay trong app (đã chọn):** đúng chỗ Phòng Bảng đang xem, so chính xác từng mã; Excel còn làm gợi ý tự điền. Rủi ro quên tích được giảm nhờ tự điền từ file.
- **C. Giữ cách đoán, đặt kế hoạch và ghi chú cạnh nhau:** không ai làm thêm nhưng đúng sai vẫn dựa vào mắt người đọc.

## Đã quyết

- Nguồn duy nhất là ô tích theo mã khung; file Phòng Bảng chỉ tự điền khi chưa ai tích.
- Nơi tích là danh sách mã khung trong app mà Phòng Bảng đang dùng (hộp xác nhận ở Kế hoạch chụp / hộp danh sách mã khung).
- Trang Việc tuần này, Lịch máy theo tuần, bảng Khung kế hoạch, Tổng quan và Kho chứa khung đọc trạng thái qua hàm chung.

## Để người làm quyết

- Ô tích nên gắn với khóa mã khung (`frameApprovalKeys`) thay vì vị trí, kèm chuyển đổi dữ liệu cũ; kiểm `mergeKehoachRequestProgress` để biết hiện giữ ô tích thế nào khi API đổi.
- Cách lưu mã chụp ngoài kế hoạch (trường mới trên phiếu: mã, ghi chú, người, thời điểm).
- Cách nhận biết "Kế hoạch đổi mã sau khi đã chụp" và cách hiện nó.
- Trang nào hiện trạng thái khi mã hàng chưa có phiếu (chỉ có dòng Phòng Bảng): giữ hiện "chưa rõ" thay vì đoán.
- Test cho hàm chung và cho chuyển đổi ô tích cũ.
