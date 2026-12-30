# Khung chính và khung dự phòng

**Vì sao:** 12349 SS27 có 4 khung theo TLKT, gồm 1 dự phòng. Sản xuất báo khỏi chụp dự phòng nên Phòng Bảng ghi 3, nhìn trên app không biết vì sao lệch. Khoảng 45% bộ khung trong kế hoạch có dự phòng.

**Cách đã chốt (30/12/2026):** tách danh sách khung trong form Báo in khẩn thành khung chính và khung dự phòng.
Không chọn cách nhập hai ô số, vì không biết bỏ khung nào khi bộ có nhiều loại dự phòng.

**Quy tắc**
- Dòng TLKT có "Khung DP n" thì n khung cuối của dòng là dự phòng. Khớp `soKhungDp` của API trên toàn bộ kế hoạch 21/12–05/01.
- Tích cả bộ chỉ chọn khung chính; cần dự phòng thì tích thêm.
- Phòng Bảng thấy "3 khung chính, không chụp dự phòng (TLKT 4 khung)". Phiếu tạo ra chỉ có 3 khung nên chụp đủ 3 là xong.
- TLKT không ghi dự phòng thì form không đổi. Nhập tay có hai ô: khung chính, khung dự phòng.
- Phiếu kế hoạch hiện "3 chính + 1 dự phòng". Bỏ dự phòng thì duyệt theo số thực tế như trước.

**Không làm:** tự bỏ dự phòng khỏi phiếu kế hoạch; tự đóng phiếu 4 khung khi file chỉ có 3 khung xanh.
