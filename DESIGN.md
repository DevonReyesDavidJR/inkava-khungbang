---
name: Inkava Screen Ops
colors:
  ink-paper: "#edf0f4"
  ink-surface: "#ffffff"
  ink-well: "#e3e8ee"
  ink-border: "#cdd5df"
  ink-charcoal: "#0f172a"
  ink-muted: "#46526a"
  ink-cobalt: "#1d44b8"
  ink-cobalt-hover: "#17369a"
  ink-cobalt-soft: "#e6edfc"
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
    fontSize: 1.25rem
    fontWeight: 600
rounded:
  control: 8px
  card: 12px
components:
  button-primary:
    backgroundColor: "{colors.ink-cobalt}"
    textColor: "{colors.ink-surface}"
    rounded: "{rounded.control}"
    height: 36px
  card:
    backgroundColor: "{colors.ink-surface}"
    rounded: "{rounded.card}"
---

# Design System: Inkava Screen Ops

## Overview

Công cụ nội bộ cho xưởng in lụa: kiểm khung, xếp lịch chụp bản, hủy khung. Người dùng đứng ở xưởng, thường cầm điện thoại hoặc máy tính bảng, cần đọc nhanh một con số và bấm đúng một nút. Giao diện vì vậy là chế độ **Operate**: nền xám thép, thẻ trắng, chữ đậm vừa phải, một màu chính cobalt, màu trạng thái chỉ dùng để báo tình trạng.

Nguồn token duy nhất là khối `@theme` trong `src/index.css`. File này mô tả cách dùng; khi hai bên lệch nhau thì `src/index.css` đúng.

## Colors

### Primary
- **Cobalt** (`ink-cobalt`): nút chính, link, focus ring, chọn chữ. Hover dùng `ink-cobalt-hover`, nền nhạt dùng `ink-cobalt-soft`.

### Neutral
- **Paper** (`ink-paper`) cho nền trang, **Surface** (`ink-surface`) cho thẻ, **Well** (`ink-well`) cho vùng lõm và ô nhập.
- **Charcoal** (`ink-charcoal`) cho chữ chính, **Muted** (`ink-muted`) cho chữ phụ (≥ 7:1 trên nền trắng).
- `slate-*` của Tailwind chỉ dùng cho trạng thái trung tính (chưa rõ, vô hiệu hóa).

### Màu trạng thái (Named Rules)
Chỉ bốn họ màu Tailwind, mỗi họ một nghĩa. Không thêm họ màu khác.

| Họ màu | Nghĩa | Ví dụ |
|---|---|---|
| `emerald` | Xong, đã chụp, đủ khung | ô trạng thái xanh, viền KPI khi đạt |
| `amber` | Chờ, chưa chụp, cần xem; cũng là màu nhóm **Mẫu** | khung cảnh báo, ô trạng thái cam |
| `red` | Khẩn, quá hạn, vượt tải, lỗi, **Đột xuất** | badge "Tồn ngày trước", nút hủy |
| `slate` | Chưa rõ, tắt, trung tính | ô xám, nút vô hiệu hóa |

- Ô trạng thái nhỏ luôn lấy màu từ `STATUS_TILE_TONE` trong `src/components/StatusTile.tsx`, không viết lại.
- Chữ trên nền màu dùng sắc đậm cùng họ (`text-amber-950` trên `bg-amber-50`), không dùng xám.
- Nền đặc (`bg-red-600`, `bg-emerald-700`) chỉ đi với chữ trắng.

## Typography

Be Vietnam Pro tự host, một họ chữ cho cả chữ và số (`tabular-nums` cho số liệu).

### Hierarchy
- Tiêu đề trang: `PageHeader`, một `h1` mỗi trang.
- Chữ thân: `text-sm` (14px). Chữ phụ và nhãn: `text-xs` (13px, nhỏ nhất cho phép).
- Đậm: `font-medium` cho nhãn và nút, `font-semibold` cho tiêu đề và mã hàng. Không dùng `font-bold`.
- Ô nhập trên điện thoại luôn 16px để iOS không tự phóng to.

## Layout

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
- Chính: nền `ink-cobalt`, chữ trắng, `min-h-9`, icon Phosphor 15px bên trái.
- Phụ: viền `ink-border`, nền trắng, hover `ink-well`.
- Đang tải: đổi chữ ("Đang đồng bộ...") và xoay icon; không chỉ làm mờ.
- Nút chữ nhỏ trong bảng (mã hàng): thêm class `.tap-target` để vùng chạm cao thêm 12px; dòng chứa nó phải cách nhau ít nhất 12px.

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
