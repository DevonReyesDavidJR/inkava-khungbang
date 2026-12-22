---
name: Inkava Screen Ops
colors:
  ink-paper: "#f2f3f5"
  ink-surface: "#ffffff"
  ink-well: "#ebedf0"
  ink-border: "#dcdfe4"
  ink-charcoal: "#17191d"
  ink-muted: "#4f555e"
  ink-accent: "#17191d"
  ink-accent-hover: "#000000"
  ink-accent-soft: "#e8eaee"
typography:
  body:
    fontFamily: Be Vietnam Pro
    fontSize: 0.875rem
    lineHeight: 1.3125rem
    fontWeight: 400
  label:
    fontFamily: Be Vietnam Pro
    fontSize: 0.8125rem
    lineHeight: 1.125rem
    fontWeight: 500
  title:
    fontFamily: Be Vietnam Pro
    fontSize: 1.0625rem
    lineHeight: 1.5rem
    fontWeight: 600
  headline:
    fontFamily: Be Vietnam Pro
    fontSize: 1.5rem
    lineHeight: 2rem
    fontWeight: 600
rounded:
  control: 8px
  card: 12px
components:
  button-primary:
    backgroundColor: "{colors.ink-accent}"
    textColor: "{colors.ink-surface}"
    rounded: "{rounded.control}"
    height: 36px
  card:
    backgroundColor: "{colors.ink-surface}"
    rounded: "{rounded.card}"
---

# Design System: Inkava Screen Ops

## Overview

Công cụ nội bộ cho xưởng in lụa: kiểm khung, xếp lịch chụp bản, hủy khung. Người dùng đứng ở xưởng, thường cầm điện thoại hoặc máy tính bảng, cần đọc nhanh một con số và bấm đúng một nút. Giao diện vì vậy là chế độ **Operate**: hướng **"mực đen trên nhôm"**: nền xám nhôm trung tính, thẻ trắng, màu nhấn là màu mực đen của logo "in", màu trạng thái chỉ dùng để báo việc cần làm ngay.

Nguồn token duy nhất là khối `@theme` trong `src/index.css`. File này mô tả cách dùng; khi hai bên lệch nhau thì `src/index.css` đúng.

## Colors

### Primary
- **Mực** (`ink-accent`, đen như logo): nút chính, mục đang chọn (nút lọc, tab, ô ngày, mục menu), link, focus ring. Chỉ một kiểu "đang chọn" trên toàn app: nền mực, chữ trắng. Hover dùng `ink-accent-hover`, nền nhạt dùng `ink-accent-soft`.

### Neutral
- **Paper** (`ink-paper`) cho nền trang, **Surface** (`ink-surface`) cho thẻ, **Well** (`ink-well`) cho vùng lõm và ô nhập.
- **Charcoal** (`ink-charcoal`) cho chữ chính, **Muted** (`ink-muted`) cho chữ phụ (≥ 7:1 trên nền trắng).
- `slate-*` của Tailwind chỉ dùng cho trạng thái trung tính (chưa rõ, vô hiệu hóa).

### Màu trạng thái (Named Rules)
Bốn họ màu trạng thái và hai họ màu loại lệnh, mỗi họ một nghĩa. Không thêm họ màu khác.

| Họ màu | Nghĩa | Ví dụ |
|---|---|---|
| `emerald` | Xong, đã chụp, đủ khung | ô trạng thái xanh, viền KPI khi đạt |
| `amber` | Chờ, chưa chụp, cần xem | khung cảnh báo, ô trạng thái cam |
| `red` | Khẩn, quá hạn, vượt tải, lỗi, **Đột xuất** | badge "Tồn ngày trước", nút hủy |
| `slate` | Chưa rõ, tắt, trung tính | ô xám, nút vô hiệu hóa |
| `blue` | Loại lệnh **SX** (sản xuất) | nhãn "SX", cột tải Sản xuất |
| `violet` | Loại lệnh **Mẫu** | nhãn "Mẫu", cột tải Mẫu |

- Màu SX/Mẫu luôn lấy từ `WORK_TYPE_TONE` trong `src/components/StatusTile.tsx`; không dùng `blue`/`violet` cho việc khác, để không nhầm với loại lệnh.
- Ô trạng thái nhỏ luôn lấy màu từ `STATUS_TILE_TONE` trong `src/components/StatusTile.tsx`, không viết lại.
- Chữ trên nền màu dùng sắc đậm cùng họ (`text-amber-950` trên `bg-amber-50`), không dùng xám.
- Nền đặc (`bg-red-600`, `bg-emerald-700`) chỉ đi với chữ trắng.

## Typography

Be Vietnam Pro tự host cho chữ và số (`tabular-nums` cho số liệu). Mã khung (`235OV_G4_OR`) dùng `font-mono` (font số đều của hệ thống), như mã in trên phiếu; không dùng `font-mono` cho chữ tiếng Việt.

### Hierarchy
Sáu cỡ, mỗi cỡ một việc (khai báo trong `@theme` ở `src/index.css`). Không dùng cỡ lẻ như `text-[11px]`.

| Lớp | Cỡ / dòng | Dùng cho |
|---|---|---|
| `text-2xl` (`text-xl` trên điện thoại) | 24/32 (20/28) | Tiêu đề trang, `PageHeader`, một `h1` mỗi trang |
| `text-3xl` | 28/32 | Số KPI |
| `text-lg` | 17/24 | Tiêu đề khối và tiêu đề hộp thoại (`h2`) |
| `text-base` | 15/22 | Mã hàng ở đầu dòng |
| `text-sm` | 14/21 | Chữ thân, thông tin chính của dòng (khách, máy, số khung), tiêu đề nhóm trong danh sách |
| `text-xs` | 13/18 | Chữ phụ, nhãn, mã khung; nhỏ nhất cho phép |
- Đậm: `font-medium` cho nhãn và nút, `font-semibold` cho tiêu đề và mã hàng. Không dùng `font-bold`.
- Ô nhập trên điện thoại luôn 16px để iOS không tự phóng to.

## Layout

### Khoảng trống
- Giữa các khối trong một trang: `space-y-5` / `gap-5` (20px), mọi trang như nhau.
- Thẻ bộ lọc và thẻ nội dung: `p-4` (16px).
- Thanh tiêu đề của thẻ (có `h2`): `px-4 py-3`. Thanh tiêu đề nhóm trong danh sách (theo máy, theo công nghệ): `px-4 py-2`.

- Trang: `PageHeader`, rồi thẻ công cụ (tìm kiếm, `MachineFilterBar`), rồi các thẻ nội dung xếp dọc.
- Hàng nút lọc dùng `.chip-row`: cuộn ngang một dòng trên điện thoại, xuống dòng từ `sm`.
- Không trang nào được tràn ngang ở 375px.

## Elevation & Depth

Phẳng. Thẻ tách nền bằng viền `ink-border`, không bóng. `shadow-2xl` chỉ dành cho hộp thoại và tooltip nổi.

## Shapes

- Nút, ô nhập, badge: `rounded-lg` (8px); badge nhỏ `rounded-md`.
- Thẻ và hộp thoại: `rounded-xl` (12px).
- `rounded-full` chỉ cho chấm tròn, không cho nút.

## Components

### Buttons
- Nút báo khẩn ("Báo in khẩn"): viền đỏ, nền trắng, chữ `text-red-800`; không tô đỏ đặc trên thanh đầu trang.
- Chính: nền `ink-accent`, chữ trắng, `min-h-9`, icon Phosphor 15px bên trái.
- Phụ: viền `ink-border`, nền trắng, hover `ink-well`.
- Đang tải: đổi chữ ("Đang đồng bộ...") và xoay icon; không chỉ làm mờ.
- Nút chữ nhỏ trong bảng (mã hàng): thêm class `.tap-target` để vùng chạm cao thêm 12px; dòng chứa nó phải cách nhau ít nhất 12px.

### Nhãn trên dòng
- Mỗi dòng/thẻ tối đa một nhãn màu, và chỉ cho việc cần làm ngay: "Tồn ngày trước", "Khẩn" (`bg-red-50 text-red-800 ring-1 ring-inset ring-red-200`).
- Thông tin mô tả (SX/Mẫu, công nghệ, mùa, đa công nghệ, chung khung, size) là chữ `text-xs text-ink-muted`, không nền, không viền.
- Dòng tồn chỉ đánh dấu bằng viền trái `border-l-2 border-l-red-600` và nhãn; không tô nền đỏ, không đổi màu ngày hay số khung.
- Số đếm trên menu là chữ `text-ink-muted`; chỉ thành nhãn đỏ nhạt khi có việc khẩn/tồn.

### Cards / Containers
- `rounded-xl border border-ink-border bg-white`. Không lồng thẻ trong thẻ.

### Khung cảnh báo (Signature)
- Viền đủ 4 cạnh màu nhạt của họ màu trạng thái, cạnh trái `border-l-2` đậm hơn, nền `-50`. Dùng cho thông báo, không dùng cho thẻ thường.

### Inputs / Fields
- Luôn có `<label>`. Focus: viền đậm và quầng 3px, không xóa outline mà không thay.

### Navigation
- Thanh bên trên máy tính, thanh dưới 5 mục trên điện thoại.

## Do's and Don'ts

### Do:
- Lấy màu từ token `ink-*` hoặc bốn họ màu trạng thái theo đúng nghĩa ở trên.
- Đo tương phản ≥ 4.5:1 cho mọi chữ, kể cả chữ trên badge.
- Giữ phản hồi đang tải hiện rõ cả khi người dùng bật giảm chuyển động.

### Don't:
- Thêm họ màu mới (`sky`, `zinc`, `violet`...) hay mã hex mới trong component (tooltip tối của `TechLoadBar` là ngoại lệ đã có).
- Dùng chữ xám trên nền màu.
- Dùng gradient, kính mờ hay bóng màu để trang trí.
