# Hướng dẫn Deploy & Liên kết CSDL / SharePoint - Inkava Screen Ops

## 1. Cấu trúc
- **Giao diện** (Nginx, `Dockerfile`): React build tĩnh. `VITE_DATA_MODE=api` để dùng server.
- **Server** (`server/index.mjs`, `server/Dockerfile`): lưu tài khoản và dữ liệu chung trong SQLite `DATA_DIR/khungbang.db`, gọi API Kế hoạch bằng khóa giữ trên server, tự tải file Phòng Bảng/Phòng Mẫu từ SharePoint.
- Không đặt link SharePoint hay khóa API vào biến `VITE_*`: các biến này bị chép vào file JS ai cũng tải được.
- Lần đầu chạy, nếu chưa đặt `INITIAL_ADMIN_PASS`, server tạo mật khẩu admin ngẫu nhiên và in ra log. Đổi mật khẩu ngay sau khi đăng nhập.

## 2. Triển khai chạy Online trên Server nội bộ (Docker)
Trên máy chủ nội bộ (hoặc VPS có cài Docker):

```bash
# 1. Sao chép cấu hình môi trường
cp .env.example .env

# 2. Chỉnh .env theo môi trường thực tế:
#    VITE_DATA_MODE=api
#    VITE_API_BASE_URL=https://ink-p2.internal.inkava.vn/api/v1/screen-ops

# 3. Build và chạy container Nginx phục vụ SPA (mặc định cổng 8080)
docker compose up -d --build
```

Nếu không dùng Docker, chỉ cần chạy `npm ci && npm run build` rồi trỏ thư mục `dist/` vào Nginx/Apache/IIS (dùng luật `try_files $uri $uri/ /index.html;` như trong `nginx.conf`).

## 3. Liên kết SharePoint
**Đọc workbook SharePoint:** Đăng nhập Admin và mở **API & nhập dữ liệu**. Dán link HTTPS tới file hoặc thư mục có quyền chia sẻ **Anyone with the link** rồi chọn **Đồng bộ ngay**. Với link thư mục, hệ thống tìm `KE_HOACH_CHUP_BANG_CHINH_SUA.xlsx` cho Phòng Bảng và `ĐỀ NGHỊ KHUNG BẢNG MẪU.xlsx` cho Phát Triển Mẫu. Phòng Bảng chỉ đọc sheet `NANG-LUC-CHUP-BANG`. Bấm mã hàng trong lịch hoặc bản xem trước yêu cầu mẫu để đối chiếu các dòng cùng mã. Phát Triển Mẫu hiển thị các nhóm còn mở trong sheet `MẪU` trước khi Admin xác nhận nhập vào kế hoạch. Có thể đặt link mặc định cho Phòng Bảng bằng biến môi trường phía server `SHAREPOINT_PHONG_BANG_URL` và cho Phát Triển Mẫu bằng `SHAREPOINT_MAU_URL`.

## 4. Sao lưu và khôi phục
Mỗi ngày server tự ghi một file `server-data/backups/khungbang-YYYY-MM-DD.db` và giữ 14 file gần nhất. File có dữ liệu chung, tài khoản, nhật ký và khóa API, nên chỉ chép tới nơi có giới hạn quyền xem.

Các file này nằm cùng ổ đĩa với dữ liệu gốc: **cần đặt lịch chép thư mục `server-data/backups` sang máy khác**.

Khôi phục (thay ngày cho đúng file cần dùng):

```bash
docker compose stop inkava-screen-ops-api
mkdir -p server-data/truoc-khi-khoi-phuc
mv server-data/khungbang.db* server-data/truoc-khi-khoi-phuc/
cp server-data/backups/khungbang-2026-12-26.db server-data/khungbang.db
docker compose start inkava-screen-ops-api
```

## 5. Máy chuyển tiếp HTTPS
Nếu có máy chuyển tiếp đứng trước cổng 8080, điền địa chỉ của máy đó vào `set_real_ip_from` trong `nginx.conf` và bỏ dấu `#` ở hai dòng. Cách kiểm: `docker compose logs --tail 50 inkava-screen-ops`; mọi dòng cùng một địa chỉ đầu dòng nghĩa là đang có máy chuyển tiếp.
