# Tích theo từng size và giữ hàng tồn liên tục

Ngày: 2026-12-26 · Trạng thái: chờ duyệt

## Vì sao

Khi hàng về, Phòng Bảng phải chụp đủ khung của mọi size trong group size (S-XL là S, M, L, XL). Size khác nhau thì mã khung khác nhau. Khung xếp lên hết một lần, chụp size nào tích size đó, size chưa chụp để tồn sang ngày khác. Danh sách tồn không được mất.

App đang trái quy tắc này ở bốn chỗ:

1. Tích xong một phiếu thì mọi phiếu cùng mã hàng, cùng công nghệ tự đóng theo, dù khác mã khung (`sharesFrameSet`, dùng khi bấm xác nhận và khi đồng bộ).
2. Một dòng tô xanh trong file Phòng Bảng đóng mọi size của mã hàng (`completeRequestByShot`, `tickRequestByScreenColors`).
3. Phiếu chưa xong mà API không còn trả về thì bị xóa ở lần đồng bộ sau, kèm số khung đã tích dở.
4. Phiếu tồn nằm sau nút "Tồn từ trước" và chỉ gồm lệnh API đánh dấu trễ.

## Người dùng đã chốt

- Chụp đủ các size nằm trong group size, không phải mọi size của mã.
- Xếp hết lên cùng lúc, tích theo từng size, chưa chụp thì tồn.
- Phiếu chưa chụp mà Kế hoạch không trả về nữa: giữ lại, ghi "Kế hoạch không còn", đến khi có người bấm bỏ.

## Cách hoạt động

**Tích theo size**
- Chỉ tự đóng phiếu khác khi trùng đúng mã khung và cùng công nghệ. Ghi chú "CHUNG KHUNG:" vẫn có hiệu lực như cũ.
- Hai phiếu không có mã khung của cùng mã hàng vẫn coi là chung bộ như hiện nay. Phiếu không có mã khung và phiếu có mã khung thì không đóng thay nhau.
- File Phòng Bảng tô xanh: dòng ghi size nào thì chỉ tích phiếu của size đó; dòng ghi khoảng size (S-2XL) tích mọi size trong khoảng. Dòng không đọc được size thì chỉ tự tích khi mã hàng có một mã khung ở công nghệ đó; có nhiều mã khung thì để người tích tay.

**Giữ tồn**
- Phiếu chưa chụp xong không bao giờ bị xóa khi đồng bộ. Số khung đã tích giữ nguyên.
- API không còn trả về: phiếu giữ lại với nhãn "Kế hoạch không còn". API trả lại thì bỏ nhãn và chạy tiếp như thường, kể cả phiếu đã bị bấm bỏ.
- Đồng bộ lỗi hoặc chỉ tải một khoảng ngày thì không gắn nhãn này.

**Danh sách tồn trên trang Kế hoạch chụp**
- Gồm mọi phiếu chưa xong có ngày cần trước hôm nay, lệnh API đánh dấu trễ, và phiếu "Kế hoạch không còn".
- Hiện sẵn dưới danh sách trong ngày, không phải bấm nút.
- Tồn lâu nhất lên đầu. Mỗi dòng: `VTS001 · size M · tồn từ 26/12 · còn 6/6 khung`.
- Khung tồn vẫn tách khỏi tải trong ngày như hiện nay.
- Ngày bắt đầu tồn ghi một lần và không đổi khi API dời ngày.

**Bỏ khỏi tồn**
- Nút chỉ có ở phiếu "Kế hoạch không còn", cho người có quyền xác nhận khung chụp (Tổ trưởng phòng căng khung, Admin).
- Hỏi lại trước khi bỏ, ghi tên người bỏ và giờ vào nhật ký. Phiếu bỏ rồi không tính vào số nào.

## Không làm

- Không tự suy size từ group: chờ API trả đủ.
- Không mở lại các phiếu đã bị tự đóng trước đây, vì app không biết phiếu nào chụp thật.
- Không đổi cách đếm khung khi hai màu dùng chung mã khung và cách đếm mã chưa có mã khung. Làm riêng khi API group size xong.

## Phản mục tiêu

- Phiếu tồn biến mất mà không ai bấm bỏ.
- Phiếu hiện "Đã xong" trong khi size đó chưa chụp.

## Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **Giữ đến khi có người bỏ (đã chọn)** | Không mất phiếu nào | Phải dọn tay khi Kế hoạch đổi máy hoặc hủy lệnh |
| Giữ 7 ngày rồi tự bỏ | Ít phải dọn | Có thể mất khung chưa chụp |

## Kiểm tra

Thêm vào `scripts/check-kehoach.mts`, dùng dữ liệu dạng VTS001 (5 size, 6 khung mỗi size):

1. Tích xong S: M, L, XL, 2XL vẫn mở. Trùng mã khung ở mã hàng khác: đóng theo.
2. Dòng tô xanh ghi "S": chỉ S xong. Ghi "S-2XL": cả 5 xong. Không ghi size: không phiếu nào tự xong.
3. Phiếu tích 2/6 rồi API không trả nữa: còn phiếu, còn 2 khung đã tích, có nhãn.
4. Phiếu đã bấm bỏ mà API trả lại: mở lại, giữ số khung đã tích.
5. API dời ngày hai lần: ngày bắt đầu tồn không đổi.

## Để người làm quyết

Tên trường mới trên phiếu, cách tách hàm ra khỏi `useKhungBanStore.tsx` để kiểm tra được, và cách đọc chữ size trong file Phòng Bảng.
