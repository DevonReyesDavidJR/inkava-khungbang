# Hướng dẫn Deploy & Liên kết CSDL / SharePoint - Inkava Screen Ops

## 1. Cấu trúc tích hợp sẵn có
- **Lược đồ CSDL chuẩn SQL:** `database/schema.sql` (tương thích MySQL 8+ / PostgreSQL cho hạ tầng Laravel INK-P2). Mọi bảng chính (`khsx_demands`, `prep_requests`, `external_sync_jobs`) đều đã có sẵn cột `external_ref_id` và `source_system` (`INK_P2` | `SHAREPOINT` | `EXCEL`) để liên kết 2 chiều với phần mềm khác và SharePoint.
- **Lớp chuyển đổi nguồn dữ liệu:** `src/services/dataAdapter.ts` đọc biến môi trường `VITE_DATA_MODE`:
  - `local`: chạy độc lập bằng `localStorage` (bản nháp / demo nội bộ).
  - `api`: gọi REST API tới server nội bộ (`VITE_API_BASE_URL`) theo bộ endpoint chuẩn đã khai báo trong `API_ENDPOINTS`.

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

## 3. Nạp CSDL & Liên kết SharePoint / KHSX nội bộ
1. **Khởi tạo CSDL:** Chạy file `database/schema.sql` trên database của INK-P2.
2. **Liên kết KHSX từ INK-P2 hoặc SharePoint:**
   - **Qua SharePoint / Power Automate:** Tạo flow Power Automate khi file KHSX hoặc SharePoint List cập nhật -> gọi webhook `POST /api/v1/screen-ops/khsx/sync` gửi danh sách dòng KHSX (cấu trúc cột: `NGÀY`, `TỔ SX`, `CA SX`, `MÁY SX`, `KHÁCH HÀNG`, `BRAND`, `HÌNH IN`, `MÃ HÀNG`, `MÀU`, `PO`, `MÙA`, `SLHĐ`, `GROUP SIZE`, `Note`, `Ngày giao PXC`).
   - **Qua Microsoft Graph API (cron mỗi 10s - 60s trên backend Laravel):** Backend đọc workbook Excel trên SharePoint, đối chiếu `external_ref_id`, upsert vào `khsx_demands` + `demand_group_sizes` và ghi log vào `external_sync_jobs`.
3. **Nối API trong Nginx:** Mở comment khối `location /api/` trong `nginx.conf` trỏ về container hoặc địa chỉ backend Laravel nội bộ để tránh lỗi CORS khi chạy online.
4. **Đọc workbook SharePoint:** Đăng nhập Admin và mở **API & nhập dữ liệu**. Dán link HTTPS tới file hoặc thư mục có quyền chia sẻ **Anyone with the link** rồi chọn **Đồng bộ ngay**. Với link thư mục, hệ thống tìm `KE_HOACH_CHUP_BANG_CHINH_SUA.xlsx` cho Phòng Bảng và `ĐỀ NGHỊ KHUNG BẢNG MẪU.xlsx` cho Phát Triển Mẫu. Phòng Bảng đọc hai sheet `NANG-LUC-CHUP-BANG` và `CANG_THEO_MA_HANG`. Bấm mã hàng trong lịch hoặc bản xem trước yêu cầu mẫu để đối chiếu các dòng cùng mã. Phát Triển Mẫu hiển thị các nhóm còn mở trong sheet `MẪU` trước khi Admin xác nhận nhập vào kế hoạch. Có thể đặt link mặc định cho Phòng Bảng bằng biến môi trường phía server `SHAREPOINT_PHONG_BANG_URL` và cho Phát Triển Mẫu bằng `VITE_SHAREPOINT_SAMPLE_URL`.
