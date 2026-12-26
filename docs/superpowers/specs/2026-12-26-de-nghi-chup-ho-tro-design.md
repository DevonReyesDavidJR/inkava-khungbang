# Đề nghị chụp hỗ trợ và báo in khẩn theo TLKT

Ngày: 2026-12-26 · Trạng thái: đã duyệt, đã làm

## Vì sao

Có mã cần chụp gấp để sản xuất. Hiện "Báo in khẩn" luôn tạo phiếu mới (mã đã có trong kế hoạch bị đếm khung hai lần), tự đặt giờ cần là 2 tiếng sau, không cho chọn mùa, và Phòng Bảng không trả lời được.

## Người dùng đã chốt

- Phòng Bảng trả lời đề nghị: nhận hoặc không kịp.
- Báo in khẩn: nhấn ô mã hàng thì hiện mã đề xuất; chọn mã thì hiện các mùa của mã đó; chọn mùa thì hiện các khung trong TLKT để chọn; có lý do và ghi chú.
- Chọn thêm màu và công nghệ, cùng với mùa.
- Đề nghị xong thì có nhãn nháy đỏ trên kế hoạch.

## Các cách đã xét

1. **Có bước trả lời (đã chọn):** người gửi biết có kịp không. Phòng Bảng thêm một lần bấm.
2. Vào thẳng danh sách: nhanh hơn, nhưng dễ vượt 50 khung/ngày và người gửi không biết có kịp không.

## Cách hoạt động

**Gửi (nâng cấp hộp "Báo in khẩn", không thêm nút thứ hai)**
1. Mã hàng: nhấn vào ô là hiện mã đề xuất, gõ để lọc. Mỗi dòng có mã, khách, công nghệ, ngày cần. Mã có trong kế hoạch xếp theo ngày cần gần nhất. Gõ đủ mã không có trong danh sách thì vẫn tra được TLKT.
2. Mùa: lấy các mùa của mã từ API. Mùa đang có lệnh in được ghi rõ nhưng không tự chọn, trừ khi mã chỉ có một mùa.
3. Màu: các màu của mã trong mùa đã chọn. Chọn được nhiều màu. Có tên màu thì hiện cả tên, không thì hiện mã màu.
4. Công nghệ: chỉ các công nghệ có TLKT cho mùa và màu đã chọn (K3, Bàn, BTĐ, MTĐ, Oval, Digital). Chọn được nhiều công nghệ, công nghệ đang có lệnh in được ghi rõ.
5. Khung: các khung TLKT đúng mùa, màu và công nghệ đã chọn, nhóm theo mã khung (size) và hình in, đủ chi tiết như hộp xác nhận chụp. Có ô tích cả nhóm. Không tích sẵn.
6. Ngày và giờ cần: người gửi chọn, bắt buộc.
7. Lý do: "Hỗ trợ sản xuất" cùng các lý do đang có. Ghi chú không bắt buộc.

Bước nào chỉ có một lựa chọn thì app chọn sẵn. Đổi bước trên thì bỏ các lựa chọn bên dưới, để không gửi nhầm khung của mùa hoặc màu cũ.

**Trên Kế hoạch chụp**
- Gửi xong, đề nghị hiện ngay ở đầu danh sách, nhãn "Cần hỗ trợ" nháy đỏ tới khi Phòng Bảng trả lời. Mã đã có trong danh sách cũng có nhãn này. Dòng đề nghị ghi mùa, màu, công nghệ, mã khung, số khung, giờ cần, lý do và người gửi.
- Phòng Bảng bấm "Nhận" (nhập giờ dự kiến xong) hoặc "Không kịp" (bắt buộc lý do).
- Đã nhận: nhãn đỏ đứng yên "Hỗ trợ, xong lúc 15:30", đề nghị nằm trong khung "Đề nghị chụp hỗ trợ" ở đầu trang, xem ngày nào cũng thấy. Phiếu của nó lên đầu ngày đã xếp, không bị dời ngày.
- Trong hộp xác nhận chụp, khung được đề nghị có nhãn "Hỗ trợ". Đã nhận mà không làm được thì vẫn bấm "Không kịp" được.
- Không kịp: đề nghị rời danh sách, người gửi thấy lý do và gửi lại được.
- Chụp đủ các khung đã chọn thì đề nghị tự xong, báo cho người gửi.

## Quy tắc

- Khung đang có phiếu chưa chụp: đẩy phiếu đó lên, không tạo phiếu và không cộng khung.
- Khung chưa có phiếu, hoặc đã chụp mà cần chụp lại: khi Phòng Bảng nhận mới tạo phiếu, mới tính vào tải trong ngày, và ghi sẵn lý do ngoài kế hoạch.
- Đề nghị chưa trả lời không tính vào tải trong ngày.
- Lý do khung rách, hỏng vẫn tạo phiếu hủy khung như hiện nay, ngay khi gửi.
- Trùng khung với đề nghị đang mở thì báo cho người gửi, không gửi lần hai.
- Đồng bộ API không làm mất đề nghị.
- API lỗi hoặc mùa đó chưa có TLKT: nói rõ, cho nhập tay tên khung và số khung.

## Phần em tự quyết, anh/chị sửa được

- Người gửi: tài khoản đang có quyền báo khẩn (Sản xuất, Kế hoạch, Admin). Người trả lời: Phòng Bảng, Admin.
- Người gửi rút lại được khi Phòng Bảng chưa trả lời.
- Nháy chậm, khoảng 1 nhịp mỗi giây. Máy bật "giảm chuyển động" thì nhãn đỏ đứng yên.
- Đề nghị đã xong, không kịp hoặc đã rút giữ 1 tháng.

## Kỹ thuật

- Danh sách `supportRequests` trong dữ liệu chung, thêm vào `KEYED` ở `src/utils/stateMerge.ts`. Không cần bảng mới.
- Tra TLKT bằng `fetchKhungByRef` có sẵn. Lần đầu mỗi mã mất khoảng 15 giây, sau đó server nhớ 10 phút.
- Khớp khung với phiếu theo mã hàng, mùa, màu, công nghệ và mã khung.
- Test: khung có phiếu thì không tăng số khung; khung chưa có phiếu chỉ tạo khi nhận; lọc đúng khung theo mùa, màu, công nghệ; đổi mùa thì bỏ khung đã tích; hai máy gửi cùng lúc giữ cả hai; chụp đủ thì tự xong; chặn đề nghị trùng.

## Không làm

- Không gửi Teams, email, tin nhắn; không ghi ngược sang Kế hoạch.
- Không tự dời mã khác để nhường chỗ, không đọc thêm từ file Excel.
