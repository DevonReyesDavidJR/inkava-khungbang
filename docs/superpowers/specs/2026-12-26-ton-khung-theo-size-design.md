# Tích theo từng size và giữ hàng tồn liên tục

Ngày: 2026-12-26 · Trạng thái: đã làm (người dùng đổi hạn giữ và chỗ hiện tồn chiều 26/12)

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
- Dòng Phòng Bảng ghi "S + L" nghĩa là đã chụp size S và size L. Các size còn lại trong group size vẫn chưa chụp.
- Phiếu chưa chụp mà Kế hoạch không trả về nữa: giữ lại, ghi "Kế hoạch không còn", đến khi có người bấm bỏ hoặc quá 1 tháng kể từ ngày cần gốc trên Kế hoạch.

## Cách hoạt động

**Tích theo size**
- Chỉ tự đóng phiếu khác khi trùng đúng mã khung và cùng công nghệ. Ghi chú "CHUNG KHUNG:" chỉ còn dùng khi ít nhất một phiếu không có mã khung, để size S của mã này không đóng size M của mã kia.
- Hai phiếu không có mã khung của cùng mã hàng vẫn coi là chung bộ như hiện nay. Phiếu không có mã khung và phiếu có mã khung thì không đóng thay nhau.
- File Phòng Bảng sẽ bị bỏ, về sau xác nhận hoàn toàn trên app (người dùng chốt 26/12). Vì vậy không đọc size từ file: mã hàng có nhiều mã khung thì dòng tô xanh không tự tích, người tích trên app. Mã hàng có một mã khung thì giữ như cũ đến ngày bỏ file.
- Hộp xác nhận có ô tích theo size: tích một size là tích hết khung của size đó, tích được nhiều size cùng lúc. Danh sách size theo mã khung Kế hoạch trả về cho group size, không theo file Phòng Bảng.
- File Phòng Bảng hiện chỉ để xác nhận tạm thời trong lúc chuyển sang app.

**Giữ tồn**
- Phiếu chưa chụp xong không bị xóa khi đồng bộ. Số khung đã tích giữ nguyên.
- Ngoại lệ duy nhất: phiếu "Không có mã khung" chưa tích khung nào, mà API nay trả cùng mã hàng, cùng công nghệ, cùng mùa kèm mã khung thật. Phiếu mới thay phiếu cũ, nếu giữ cả hai thì tồn bị đếm đôi.
- API không còn trả về: phiếu giữ lại với nhãn "Kế hoạch không còn". API trả lại thì bỏ nhãn và chạy tiếp như thường, kể cả phiếu đã bị bấm bỏ.
- Đồng bộ lỗi hoặc chỉ tải một khoảng ngày thì không gắn nhãn này.

**Danh sách tồn trên trang Kế hoạch chụp**
- Gồm mọi phiếu chưa xong có ngày cần trước hôm nay, lệnh API đánh dấu trễ, và phiếu "Kế hoạch không còn".
- Nằm trong menu thả xuống riêng, đóng sẵn, cuộn bên trong để không kéo dài trang. Mã tồn không hiện lại trong danh sách ngày.
- Tồn lâu nhất lên đầu. Mỗi dòng: `VTS001 · size M · tồn từ 26/12 · còn 6/6 khung`.
- Khung tồn vẫn tách khỏi tải trong ngày như hiện nay.
- Ngày bắt đầu tồn ghi một lần và không đổi khi API dời ngày.

**Bỏ khỏi tồn**
- Nút chỉ có ở phiếu "Kế hoạch không còn", cho người có quyền xác nhận khung chụp (Tổ trưởng phòng căng khung, Admin).
- Hỏi lại trước khi bỏ, ghi tên người bỏ và giờ vào nhật ký. Phiếu bỏ rồi không tính vào số nào.

## Không làm

- Không tự suy size từ group: chờ API trả đủ.
- Không gỡ phần đồng bộ file Phòng Bảng: làm riêng khi có ngày chuyển.
- Không khớp các dòng ghi PO dính vào mã ("TS201-SCATS019", "VTS001 – PO SCAVT001"): app hiện không nhận ra các dòng này, nên VTS001 và TS201 phần lớn phải tích tay.
- Không mở lại các phiếu đã bị tự đóng trước đây, vì app không biết phiếu nào chụp thật.
- Không đổi cách đếm khung khi hai màu dùng chung mã khung và cách đếm mã chưa có mã khung. Làm riêng khi API group size xong.

## Phản mục tiêu

- Phiếu tồn biến mất trong vòng 1 tháng mà không ai bấm bỏ.
- Phiếu hiện "Đã xong" trong khi size đó chưa chụp.

## Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **Giữ 1 tháng, bỏ sớm bằng tay (đã chọn)** | Không mất phiếu nào | Phải dọn tay khi Kế hoạch đổi máy hoặc hủy lệnh |
| Giữ 7 ngày rồi tự bỏ | Ít phải dọn | Có thể mất khung chưa chụp |

## Kiểm tra

Thêm vào `scripts/check-kehoach.mts`, dùng dữ liệu dạng VTS001 (5 size, 6 khung mỗi size):

1. Tích xong S: M, L, XL, 2XL vẫn mở. Trùng mã khung ở mã hàng khác: đóng theo.
2. Mã có 5 mã khung, dòng tô xanh ghi size nào hay không ghi size: không phiếu nào tự xong. Mã có một mã khung: vẫn tự xong.
3. Phiếu tích 2/6 rồi API không trả nữa: còn phiếu, còn 2 khung đã tích, có nhãn.
4. Phiếu đã bấm bỏ mà API trả lại: mở lại, giữ số khung đã tích.
5. API dời ngày hai lần: ngày bắt đầu tồn không đổi.

## Để người làm quyết

Tên trường mới trên phiếu và cách tách hàm ra khỏi `useKhungBanStore.tsx` để kiểm tra được.
