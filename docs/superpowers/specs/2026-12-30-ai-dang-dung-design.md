# Ai đang dùng hệ thống

Mục đích: admin biết bộ phận nào đang mở app, ở trang nào, việc gần nhất đã lưu.

- Khối "Đang dùng hệ thống" ở đầu trang Tài khoản, chỉ admin, tự cập nhật mỗi 10 giây.
- Đang dùng: app đang hiện trên màn hình và có tín hiệu trong 1 phút. Mỗi máy một dòng. Đăng xuất thì rời đi ngay.
- Việc gần nhất lấy từ nhật ký thay đổi, bấm tên xem cả ngày. Việc app tự làm không tính.
- Không làm: theo dõi đang gõ gì, đang mở mã nào; đăng xuất từ xa; lưu lịch sử ra vào.

## Cách làm
- Chọn: gửi kèm trang và mã máy trong lần hỏi `/state` định kỳ, server nhớ trong RAM. Không thêm lượt gọi.
- Không chọn: lượt gọi riêng (thêm tải), ghi từng cú bấm (nhiều dữ liệu, khó đọc).
- Giới hạn: khởi động lại server thì mất danh sách đã rời đi; dùng chung tài khoản thì không phân biệt được người.
