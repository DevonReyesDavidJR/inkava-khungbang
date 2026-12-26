# Báo lỗi từng mã và báo lỗi kế hoạch trong ngày

Ngày: 2026-12-26 · Trạng thái: đã duyệt, đã làm

## Vì sao

Phòng Bảng kiểm tra và thấy sai (sai mã, sai số khung, lệch kế hoạch) thì hiện phải đi xuống hoặc gọi điện. Cần báo ngay cạnh mã, có ghi lại, và biết lỗi nào chưa sửa.

## Người dùng đã chốt

- Có nút báo lỗi cạnh từng mã và nút báo lỗi kế hoạch của cả ngày.
- Hiện chỉ phía Phòng Bảng kiểm tra. Lỗi có thể thuộc phía Phòng Bảng.
- Chọn cách 1: danh sách lỗi có theo dõi.

## Các cách đã xét

1. **Danh sách có theo dõi (đã chọn):** không sót lỗi, xem lại được, làm nhiều hơn hai cách kia.
2. Chỉ gửi chuông: đọc xong là trôi, không biết lỗi nào chưa sửa.
3. Chỉ ghi chú cạnh mã: không báo được mã bị thiếu, vì không có dòng để ghi.

## Cách hoạt động

**Báo lỗi một mã**
- Nút "Báo lỗi" nằm cạnh "Kiểm & duyệt", ở danh sách ngày, danh sách chờ xếp và danh sách tồn. Mã đã chụp xong vẫn báo được.
- Loại lỗi: Sai mã, Sai số khung, Sai size, Sai ngày, Khác.
- Chọn "Sai số khung" thì app ghi sẵn số đang hiện, người báo nhập số đúng.
- Chọn sai bên nào: Kế hoạch hoặc Phòng Bảng. Ghi chú không bắt buộc, trừ loại "Khác".

**Báo lỗi kế hoạch trong ngày**
- Nút "Báo lỗi ngày này" ở đầu danh sách ngày. Đang xem cả tuần thì chọn ngày trong hộp.
- Loại lỗi: Thiếu mã, Thừa mã, Lệch ngày, Khác. Ba loại đầu bắt buộc nhập mã hàng, nhập được nhiều mã.

**Theo dõi**
- Mã đang có lỗi hiện nhãn "Đang báo lỗi: <loại>, bên <Kế hoạch/Phòng Bảng>".
- Thẻ "Lỗi chưa sửa" nằm chung hàng với "Báo gấp / sự cố", chưa có lỗi nào thì ẩn; còn lỗi đã sửa trong 1 tháng thì vẫn hiện để mở lại được. Bấm vào thấy từng lỗi: mã hoặc ngày, loại, bên sai, ghi chú, người báo, giờ báo. Bấm mã thì cuộn tới mã đó.
- "Đã sửa" chuyển lỗi sang phần "Đã sửa", ghi tên và giờ. Bấm nhầm thì "Mở lại".
- Báo mới và sửa xong đều lên chuông cho Phòng Bảng và Admin, và ghi vào nhật ký.
- Một mã có thể có nhiều lỗi. Khi báo, hộp hiện các lỗi đang mở của mã đó để tránh báo trùng.

## Quy tắc

- Báo lỗi chỉ ghi nhận: không đổi số khung, không đổi lịch, không chặn xác nhận chụp.
- Đồng bộ API không tự đóng lỗi. Người kiểm lại rồi bấm "Đã sửa".
- Lỗi gắn với mã hàng và ngày, nên phiếu bị API thay hoặc dời ngày thì lỗi vẫn còn.

## Phần em tự quyết, anh/chị sửa được

- Người báo và người bấm "Đã sửa": tài khoản có quyền xác nhận khung chụp (Phòng Bảng, Admin). Tài khoản khác mở được trang thì chỉ xem.
- Lỗi đã sửa giữ 1 tháng rồi tự dọn. Lỗi chưa sửa giữ mãi.

## Kỹ thuật

- Danh sách mới `errorReports` trong dữ liệu chung, mỗi lỗi một `id`. Thêm vào `KEYED` ở `src/utils/stateMerge.ts` để hai máy báo cùng lúc không mất lỗi của nhau. Server lưu dữ liệu chung nguyên khối nên không cần bảng mới.
- Hộp báo lỗi dùng khuôn `src/components/Dialog.tsx`.
- Test: hai máy báo cùng lúc giữ đủ cả hai lỗi; sửa rồi mở lại; lỗi đã sửa quá 1 tháng bị dọn, lỗi chưa sửa thì không; đồng bộ API không làm mất lỗi.

## Không làm

- Không gửi Teams hoặc email, không gửi ngược sang hệ thống Kế hoạch (API chỉ đọc).
- Không đính kèm ảnh, không xuất Excel danh sách lỗi.
