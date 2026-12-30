# Bỏ file Phòng Bảng và file Mẫu, chạy hoàn toàn trên hệ thống

Ngày: 2026-12-30 · Trạng thái: chờ duyệt

Ký hiệu: **[Chốt]** là người dùng đã nói; **[Đề xuất]** là phần người viết tự chọn, có thể đổi.

## Vì sao

Hai file Excel chỉ là cách tạm để đối chiếu trong thời gian phát triển phần mềm. Khi chạy chính thức sẽ bỏ cả hai: kế hoạch chỉ lấy từ API, mọi thao tác làm trên hệ thống. **[Chốt]**

Hiện app chưa bỏ file được, vì:

1. Bảng "Chụp theo kế hoạch và phát sinh" và mục "Đã chụp ngoài kế hoạch" lấy số đã chụp từ dòng tô xanh.
2. Mã chụp trước cho tuần sau và mã ngoài kế hoạch không có phiếu nên không có chỗ tích.
3. Phiếu chỉ lưu lần tích cuối, không lưu ngày chụp từng khung.
4. Một số phiếu và lệnh kiểm kho tự xong nhờ ô xanh.
5. Phiếu mẫu chỉ đến từ file Mẫu. Kế hoạch 28/12/2026 đến 05/01/2027 trong API không có dấu hiệu nào để nhận ra hàng mẫu.

## Mục tiêu

- Khung tích trong app là nguồn "đã chụp" duy nhất. **[Chốt]**
- Trong thời gian phát triển, file chỉ để báo chỗ lệch, không tự đổi dữ liệu trong app. **[Chốt]**
- Phòng Mẫu đăng nhập và nhập tay mẫu cần chụp bằng một hộp thoại đầy đủ. **[Chốt]**
- Tắt cả hai file mà mọi trang vẫn đúng.

## Không làm

- Không cải thiện thêm việc đọc chữ trong Excel (size, màu, PO).
- Không tự đọc tin Zalo để tạo phiếu.
- Không đổi quy tắc group size (đang chờ API) và quy tắc dùng chung khung giữa các màu.
- Không thêm bước duyệt đề nghị mẫu.

## Phản mục tiêu

- Phòng Bảng phải làm hai nơi sau ngày chính thức.
- Khung chưa ai tích mà hiện là đã chụp.
- Phiếu đã xong từ trước bị mở lại khi ngừng dùng ô xanh.
- Phòng Mẫu thấy hoặc sửa được phần không thuộc việc của họ.

## Bước 1. Đã chụp tính theo app

- Mỗi khung khi tích được lưu ngày chụp. Mặc định là hôm nay; người tích chọn được ngày trước đó nếu chụp hôm qua mà hôm nay mới tích. Không chọn được ngày sau hôm nay. **[Đề xuất]**
- Bỏ tích thì xóa ngày chụp của khung đó. API đổi thứ tự hoặc thêm bớt khung thì ngày chụp đi theo đúng khung.
- Phiếu cũ không có ngày từng khung: dùng ngày xong của phiếu, hoặc ngày lưu tạm gần nhất nếu chưa xong.
- Ô xanh không tự hoàn thành phiếu và không tự xác nhận kiểm kho nữa. Những gì đã tự xác nhận trước đó giữ nguyên.
- Bảng "Chụp theo kế hoạch và phát sinh" tính theo khung đã tích và ngày chụp. Khung dùng chung giữa các màu hoặc các size chỉ đếm một lần.
- Nhóm "Chưa rõ" không còn trong bảng này, vì khung tích trong app luôn biết màu và size.
- Có phần riêng "Lệch với file Phòng Bảng", chỉ hiện khi file còn bật: mã file đã xanh mà app chưa tích đủ, và mã app đã tích mà file chưa xanh. Chỉ so theo mã, công nghệ và số khung. Bấm vào mã để mở hộp tích.

## Bước 2. Đủ chỗ để tích

- **Mã tuần sau:** app lấy thêm kế hoạch tuần sau và tạo phiếu. Phiếu nằm ở mục "Tuần sau, chụp trước được", mặc định thu gọn, có nhãn "Tuần sau". Không cộng vào số khung cần chụp, tải trong ngày hay hàng tồn của tuần này. Sang tuần mới thì thành phiếu bình thường, giữ khung đã tích.
- **Ngoài kế hoạch:** Phòng Bảng và Admin có nút "Thêm mã ngoài kế hoạch". Nhập mã, chọn mùa, màu, công nghệ và khung theo TLKT như form Báo in khẩn; mã không có TLKT thì nhập tay. Bắt buộc chọn lý do. Lưu là đã chụp, kèm ngày chụp.
- Bảng phân loại theo lý do: "Hỗ trợ" vào nhóm Hỗ trợ; mã có lịch in mà Kế hoạch đã báo đủ khung vào Chụp thêm; còn lại vào Ngoài kế hoạch.

## Bước 3. Đề nghị mẫu

**Cập nhật 30/12/2026, thay cho các ý trái bên dưới [Chốt]:**
- Phòng Mẫu có 2 mục: "Đề nghị mẫu" (gửi, sửa, rút) và "Tổng quan" (mẫu nào đã chụp, mẫu nào chưa).
- Cả hai theo các cột của sheet Mẫu. Một đề nghị có phần chung và nhiều dòng khung (chi tiết, số khung, kích thước khung, film, lụa, tiêu chuẩn chụp, độ dày, note).
- Bỏ các cột sheet để trống: người chụp, người nhận, note cuối; bỏ thêm cột Kế hoạch Phòng Bảng.
- Lấy các cột tới "đã hoàn thành". Ngày giờ đề nghị theo hệ thống, người đề nghị theo tài khoản, ngày cần và khung giờ chọn bằng lịch và giờ. Độ dày ghi đơn vị µm.
- Làm dự phòng, chưa gộp khi chưa chạy chính thức.

Tài khoản Phòng Mẫu đăng nhập là vào thẳng trang "Đề nghị mẫu", chỉ có trang này. Nút "Đề nghị mẫu mới" mở hộp thoại:

```
Đề nghị mẫu mới                                          [x]
------------------------------------------------------------
Mã mẫu *      [            ]   Khách hàng *  [            ]
Hình in *     [            ]   Công nghệ *   [ K3       v ]
Size          [            ]   Số khung *    [    4       ]
Ngày cần *    [ 02/01/2027 ]   Giờ cần       [            ]
[ ] Mẫu gấp
Ghi chú       [                                           ]
------------------------------------------------------------
        [Hủy]   [Gửi và nhập tiếp]   [Gửi Phòng Bảng]
```

- Bắt buộc: các ô có dấu *. Số khung từ 1 đến 50. Ngày cần từ hôm nay trở đi. Thiếu ô nào báo ngay tại ô đó.
- "Gửi và nhập tiếp" giữ mã mẫu, khách hàng và ngày cần, để nhập nhanh một mẫu có nhiều công nghệ. **[Đề xuất]**
- "Mẫu gấp" thay cho cột ưu tiên trong file, hiện nhãn Khẩn ở Kế hoạch chụp. **[Đề xuất]**
- Trùng mã, khách hàng, công nghệ và ngày cần với đề nghị đang mở: báo trùng và không gửi.
- Người gửi và giờ gửi app tự ghi.
- Gửi xong, phiếu vào Kế hoạch chụp đúng ngày cần với nhãn "Mẫu", tính vào tải trong ngày như phiếu mẫu hiện nay. Phòng Bảng nhận thông báo.
- Bên dưới nút là danh sách đã gửi: mã, công nghệ, số khung, ngày cần, đã chụp mấy khung.
- Sửa hoặc rút được khi chưa khung nào được tích. Đã tích thì Phòng Mẫu chỉ xem.
- Máy chủ phải chặn Phòng Mẫu tạo hoặc sửa loại phiếu khác, và chặn sửa phiếu đã có khung tích.
- Hàng mẫu vẫn không tính vào bảng so sánh kế hoạch. **[Chốt]**

## Bước 4. Tắt file

- Admin có công tắc riêng cho từng file, có tác dụng với mọi máy: "Đối chiếu" hoặc "Tắt".
- Tắt file Phòng Bảng: server ngừng đọc, phần "Lệch với file" và số liệu từ file biến mất ở mọi trang.
- Tắt file Mẫu: ngừng nạp mẫu mới. Phiếu mẫu đã nạp vẫn còn để chụp tiếp.
- Bật lại được bất cứ lúc nào trong thời gian phát triển.
- Sau khi chạy chính thức ổn và người dùng xác nhận, gỡ hẳn phần đọc hai file trong một lần sửa riêng.

## Các hướng đã xét

- **Từng bước, tắt file ở cuối (đã chọn):** còn file để so trong lúc làm, sai ở đâu biết ở đó. Có một thời gian hai cách cùng tồn tại.
- **Đổi một lần:** ít code chuyển tiếp hơn, nhưng sai thì khó tìm và không còn gì để so.
- **Hàng mẫu chờ API bổ sung:** không ai nhập tay, nhưng phụ thuộc bên cấp API. Không chọn.

## Ràng buộc

- API Kế hoạch chỉ đọc. Lấy thêm tuần sau không được làm hỏng hoặc chậm phần tuần này; lỗi thì giữ bản trước.
- Trạng thái chung đi qua `PUT /state`, giới hạn 5 MB, gộp ba chiều. Ngày chụp từng khung phải lưu gọn.
- Dữ liệu trả ra ở `/public/shot-frames` và `/public/confirmations` giữ nguyên các trường đang có.
- Giao diện theo DESIGN.md, dùng hộp thoại chung, không tràn ngang ở 375 px, vùng chạm 44 px.
- Mỗi bước mở app cho người dùng xem thử trước khi hỏi gộp.

## Coi là xong khi

1. Tắt cả hai file: Tổng quan, Kế hoạch chụp, Kiểm kho và hộp chi tiết mã đều mở được và số khớp với khung đã tích.
2. Một mã tích trong hai ngày hiện đúng số khung ở từng ngày.
3. Mã tuần sau tích hôm nay không vào "Ngoài kế hoạch", và sang tuần vẫn còn khung đã tích.
4. Phòng Mẫu gửi một mẫu, Phòng Bảng thấy, tích đủ, Phòng Mẫu thấy "Đã chụp đủ".
5. Phiếu đã xong trước khi đổi vẫn là đã xong.

## Để người làm quyết

- Cách lưu ngày chụp theo khóa khung và cách chuyển dữ liệu cũ.
- Dùng lại phần nào của form Báo in khẩn cho "Thêm mã ngoài kế hoạch".
- Chia mỗi bước thành một nhánh và một yêu cầu gộp.
