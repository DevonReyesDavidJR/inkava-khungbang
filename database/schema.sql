-- Inkava Screen Ops (INK-P2 · Phân hệ F5 Phòng canh khung bản)
-- Tương thích MySQL 8+ / PostgreSQL (chỉ cần chỉnh nhẹ kiểu JSONB/ENUM nếu dùng Postgres)
-- Hỗ trợ liên kết dữ liệu từ KHSX nội bộ, SharePoint, và các phần mềm khác qua external_ref_id + source_system

CREATE TABLE IF NOT EXISTS khsx_demands (
  id                     VARCHAR(36) PRIMARY KEY,
  external_ref_id        VARCHAR(128) NULL COMMENT 'ID bản ghi từ INK-P2 / SharePoint List / ERP',
  source_system          VARCHAR(32) NOT NULL DEFAULT 'INK_P2' COMMENT 'INK_P2 | SHAREPOINT | EXCEL | MANUAL',
  style_code             VARCHAR(64) NOT NULL,
  po_number              VARCHAR(64) NOT NULL,
  customer               VARCHAR(128) NOT NULL,
  artwork_code           VARCHAR(255) NOT NULL,
  artwork_version        VARCHAR(64) NOT NULL DEFAULT 'v1.0',
  artwork_locked         BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'BR-KB-03: Chặn xếp canh trước ngày chốt rập',
  artwork_lock_date      DATE NULL,
  artwork_changed_warn   BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'EC-KB-02: Cảnh báo đổi phiên bản artwork',
  machine                VARCHAR(128) NOT NULL,
  parallel_machines      BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'EC-KB-03: Chạy song song 2 máy',
  production_date        DATE NOT NULL,
  production_time        VARCHAR(16) NULL,
  needed_date            DATE NOT NULL COMMENT 'Mặc định production_date - 1 ngày (D-1)',
  quantity               INT NOT NULL DEFAULT 0,
  order_type             VARCHAR(16) NOT NULL DEFAULT 'SAN_XUAT' COMMENT 'SAN_XUAT | MAU',
  order_cancelled        BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'EC-KB-09: Không xóa cứng, giữ lịch sử',
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_demands_prod_date (production_date),
  INDEX idx_demands_style (style_code),
  INDEX idx_demands_ext (source_system, external_ref_id)
);

CREATE TABLE IF NOT EXISTS demand_group_sizes (
  id                     VARCHAR(36) PRIMARY KEY,
  demand_id              VARCHAR(36) NOT NULL,
  group_size             VARCHAR(64) NOT NULL,
  frames_required        INT NOT NULL COMMENT 'BR-KB-11: Lấy từ TLKT, đếm theo số khung',
  color_layers_json      JSON NOT NULL,
  inspection_status      VARCHAR(24) NOT NULL DEFAULT 'CHUA_KIEM' COMMENT 'CHUA_KIEM | DU_KHUNG | CAN_CANH',
  frames_to_prep         INT NOT NULL DEFAULT 0,
  inspected_at           TIMESTAMP NULL,
  inspected_by_role      VARCHAR(64) NULL,
  inspection_note        TEXT NULL,
  frame_in_use_machine   VARCHAR(128) NULL COMMENT 'EC-KB-04',
  expected_return_time   VARCHAR(64) NULL COMMENT 'EC-KB-04',
  awaiting_final_confirm BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_gs_demand FOREIGN KEY (demand_id) REFERENCES khsx_demands(id) ON DELETE CASCADE,
  INDEX idx_gs_status (inspection_status)
);

CREATE TABLE IF NOT EXISTS day_capacities (
  cap_date               DATE PRIMARY KEY,
  base_capacity          INT NOT NULL DEFAULT 50 COMMENT 'BR-KB-04: Mặc định 50 khung/ngày',
  overtime_approved      BOOLEAN NOT NULL DEFAULT FALSE,
  overtime_capacity      INT NOT NULL DEFAULT 60,
  approved_by_role       VARCHAR(64) NULL,
  note                   VARCHAR(255) NULL,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS prep_requests (
  id                     VARCHAR(36) PRIMARY KEY,
  demand_id              VARCHAR(36) NULL,
  group_size_id          VARCHAR(36) NULL,
  external_ref_id        VARCHAR(128) NULL,
  style_code             VARCHAR(64) NOT NULL,
  po_number              VARCHAR(64) NOT NULL,
  customer               VARCHAR(128) NOT NULL,
  artwork_code           VARCHAR(255) NOT NULL,
  machine                VARCHAR(128) NOT NULL,
  request_type           VARCHAR(16) NOT NULL COMMENT 'SAN_XUAT | MAU | AD_HOC',
  group_size             VARCHAR(64) NOT NULL,
  selected_layers_json   JSON NOT NULL,
  frames_count           INT NOT NULL,
  production_date        DATE NOT NULL,
  needed_date            DATE NOT NULL,
  needed_time            VARCHAR(16) NULL,
  urgent                 BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'F-KB-05: Máy đang chờ khung',
  ad_hoc_reason          VARCHAR(128) NULL,
  note                   TEXT NULL,
  status                 VARCHAR(16) NOT NULL DEFAULT 'CHO_XEP' COMMENT 'CHO_XEP | DA_XEP | DA_XONG',
  planned_date           DATE NULL,
  planned_shift          VARCHAR(8) NULL COMMENT 'CA_1 | CA_2',
  completed_frame_indices_json JSON NULL COMMENT 'Danh sách chỉ số khung đã chụp khi xác nhận tạm',
  partial_note           VARCHAR(255) NULL,
  order_cancelled        BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_role        VARCHAR(64) NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_by_role      VARCHAR(64) NULL,
  completed_at           TIMESTAMP NULL,
  INDEX idx_req_status (status),
  INDEX idx_req_planned (planned_date, planned_shift),
  INDEX idx_req_urgent (urgent, needed_date)
);

CREATE TABLE IF NOT EXISTS disposal_requests (
  id                     VARCHAR(36) PRIMARY KEY,
  style_code             VARCHAR(64) NOT NULL,
  customer               VARCHAR(128) NOT NULL,
  artwork_code           VARCHAR(255) NOT NULL,
  group_size             VARCHAR(64) NOT NULL,
  color_layer            VARCHAR(128) NOT NULL,
  frame_condition        VARCHAR(8) NOT NULL COMMENT 'NG | OK',
  reason                 TEXT NOT NULL,
  requested_by_role      VARCHAR(64) NOT NULL,
  requested_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status                 VARCHAR(32) NOT NULL COMMENT 'CHO_DUYET_NG | CHO_DUYET_OK | DA_DUYET_CHO_HUY | DA_HUY | TU_CHOI_GIU_KHUNG',
  last_run_date          VARCHAR(32) NULL,
  open_pos_json          JSON NULL,
  reorder_forecast_3m    VARCHAR(255) NULL COMMENT 'BR-KB-14: Cửa sổ xét reorder 3 tháng',
  approved_by_role       VARCHAR(64) NULL,
  approved_at            TIMESTAMP NULL,
  ok_decision            VARCHAR(32) NULL COMMENT 'KHONG_REORDER_HUY | CO_REORDER_GIU | CHUA_CHAC_GIU_DEN_NGAY',
  keep_until_date        DATE NULL,
  approval_note          TEXT NULL,
  executed_by_role       VARCHAR(64) NULL COMMENT 'Tổ trưởng SX hoặc Tổ trưởng canh khung xác nhận gỡ bản thu hồi khung nhôm',
  executed_at            TIMESTAMP NULL,
  execution_note         TEXT NULL,
  INDEX idx_disp_status (status, frame_condition)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id                     VARCHAR(36) PRIMARY KEY,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_role_label       VARCHAR(128) NOT NULL,
  role_code              VARCHAR(32) NOT NULL,
  action                 VARCHAR(128) NOT NULL,
  entity                 VARCHAR(128) NOT NULL,
  detail                 TEXT NOT NULL,
  -- BR-KB-10: Không xóa cứng, lưu trữ tối thiểu 24 tháng
  INDEX idx_audit_time (created_at),
  INDEX idx_audit_entity (entity)
);

CREATE TABLE IF NOT EXISTS external_sync_jobs (
  id                     VARCHAR(36) PRIMARY KEY,
  source_system          VARCHAR(32) NOT NULL COMMENT 'SHAREPOINT | INK_P2_KHSX | ERP',
  sync_type              VARCHAR(32) NOT NULL COMMENT 'KHSX_PULL | SAMPLE_EXCEL | WEBHOOK',
  status                 VARCHAR(16) NOT NULL COMMENT 'SUCCESS | PARTIAL | FAILED',
  rows_processed         INT NOT NULL DEFAULT 0,
  error_summary          TEXT NULL,
  started_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at            TIMESTAMP NULL
);

CREATE TABLE IF NOT EXISTS user_accounts (
  id                     VARCHAR(36) PRIMARY KEY,
  username               VARCHAR(64) NOT NULL UNIQUE COMMENT 'Mã nhân viên hoặc tài khoản admin',
  password_hash          VARCHAR(128) NOT NULL COMMENT 'SHA-256 salted hash',
  display_name           VARCHAR(128) NOT NULL,
  department             VARCHAR(128) NOT NULL,
  role                   VARCHAR(32) NOT NULL COMMENT 'ADMIN | CANH_KHUNG_LEAD | SX_LEAD | PLANNER | SAMPLE_TEAM | MANAGER',
  active                 BOOLEAN NOT NULL DEFAULT TRUE,
  is_root_admin          BOOLEAN NOT NULL DEFAULT FALSE,
  custom_permissions_json JSON NULL,
  created_at             VARCHAR(32) NOT NULL,
  last_login_at          VARCHAR(32) NULL,
  INDEX idx_acc_role (role, active)
);

CREATE TABLE IF NOT EXISTS api_sync_records (
  id                     VARCHAR(48) PRIMARY KEY,
  source                 VARCHAR(32) NOT NULL COMMENT 'khung-can-chup | ke-hoach | phong-bang | phat-trien-mau',
  ref_code               VARCHAR(128) NULL,
  season                 VARCHAR(32) NULL,
  sync_run               INT NULL,
  item_count             INT NOT NULL DEFAULT 0,
  imported_by            VARCHAR(64) NOT NULL,
  synced_at              VARCHAR(32) NOT NULL,
  raw_payload_json       JSON NOT NULL,
  INDEX idx_sync_ref (ref_code),
  INDEX idx_sync_time (synced_at)
);
