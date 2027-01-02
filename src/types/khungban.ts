export type UserRole =
  | 'CANH_KHUNG_LEAD'   // Tổ trưởng phòng canh khung bản
  | 'SX_LEAD'           // Tổ trưởng sản xuất (tổ in - kiêm kiểm kho & gỡ bản thu hồi khung)
  | 'PLANNER'           // Kế hoạch (sửa KHSX, duyệt hủy OK)
  | 'SAMPLE_TEAM'       // Phòng mẫu / phát triển mẫu
  | 'MANAGER'          // Quản lý xưởng / BGĐ
  | 'ADMIN';           // Quản trị hệ thống

export interface RoleMeta {
  id: UserRole;
  label: string;
  shortLabel: string;
  userName: string;
  department: string;
  permissionsSummary: string;
}

export type WorkOrderType = 'SAN_XUAT' | 'MAU' | 'AD_HOC';

export type ImportSource = 'ke-hoach' | 'phong-bang' | 'phat-trien-mau';

type ScreenRoomSheet = 'NANG-LUC-CHUP-BANG';

/** Mã khung chụp ngoài danh sách kế hoạch của phiếu. */
export interface ExtraShotFrame { code: string; note: string; by: string; at: string }

export interface ScreenRoomPlanRow {
  sheet: ScreenRoomSheet;
  row: number;
  ref: string;
  customer: string;
  technology: string;
  season: string;
  color: string;
  po: string;
  groupSize: string;
  frames: string;
  detail: string;
  date: string;
  neededDate: string;
  shotDate: string;
  status: string;
  shotCompleted?: boolean;
  note?: string;     // cột NOTE
  team?: string;     // cột TỔ SX
  priority?: string; // cột TT ƯU TIÊN
}

type InspectionStatus = 'CHUA_KIEM' | 'DU_KHUNG' | 'CAN_CANH';

type PrepStatus = 'CHO_XEP' | 'DA_XEP' | 'DA_XONG';

export type ShiftType = 'CA_1' | 'CA_2';

export interface GroupSizeDemand {
  id: string;
  groupSize: string;       // e.g. "GS1 (XS-M)", "GS2 (L-XL)", "GS3 (2XL-3XL)"
  framesRequired: number;  // Lấy từ TLKT (số màu + lót/phủ)
  colorLayers: string[];   // e.g. ["Màu 1 (Đen)", "Màu 2 (Đỏ)", "Màu 3 (Trắng lót)", "Màu 4 (Phủ bóng)"]
  inspectionStatus: InspectionStatus;
  framesToPrep: number;    // Số khung cần canh thực tế (nhu cầu thuần do tổ trưởng SX nhập)
  inspectedAt?: string;
  inspectedBy?: string;
  inspectionNote?: string;
  frameInUseAtMachine?: string; // EC-KB-04: Khung đang ở máy A
  expectedReturnTime?: string;  // EC-KB-04: Giờ dự kiến có khung
  awaitingFinalConfirm?: boolean; // Tổ canh đã báo xong, chờ Tổ trưởng SX kiểm lại & xác nhận Đủ khung
  nhomSize?: string[];
  sizes?: string[];
  theoNhomSize?: boolean;
}

export interface DemandOrder {
  id: string;
  styleCode: string;       // Mã hàng, vd DC8812
  poNumber: string;        // PO, vd PO-2612-018
  customer: string;        // Decathlon, Arena, Adidas...
  artworkCode: string;     // Hình in, vd FR01 (Mặt trước - 4 màu)
  artworkVersion: string;  // Phiên bản rập/artwork, vd v2.1
  artworkLocked: boolean;  // BR-KB-03: Đã chốt rập/bản/artwork chưa?
  artworkLockDate: string; // Ngày chốt rập/artwork (YYYY-MM-DD)
  artworkChangedWarning?: boolean; // EC-KB-02: Rập đổi phiên bản sau khi đã canh
  machine: string;         // Máy in, vd Máy 02
  parallelMachines: boolean; // EC-KB-03: Chạy song song 2 máy (nhân đôi bộ khung)
  productionDate: string;  // Ngày lên máy theo KHSX (YYYY-MM-DD)
  productionTime: string;  // Giờ lên máy, vd 08:00
  neededDate: string;      // Ngày cần khung = productionDate - bufferDays (D-1)
  quantity?: number;       // Số lượng áo, nếu nguồn cung cấp
  type: 'SAN_XUAT' | 'MAU';
  orderCancelled?: boolean; // EC-KB-09: Đơn hàng bị hủy
  owner?: string;          // Người phụ trách (cho hàng Mẫu)
  priority?: 'THAP' | 'TRUNG_BINH' | 'CAO';
  groupSizes: GroupSizeDemand[];
}

/** Một dòng khung trong sheet Mẫu. */
export interface SampleLine {
  detail: string;    // Chi tiết - kích thước hình in
  frames: number;
  frameSize: string;
  film: string;
  mesh: string;
  standard: string;
  thickness: string;
  note: string;
}

/** Các cột của sheet Mẫu mà phiếu chưa có chỗ chứa. */
export interface SampleSheet {
  requestedAt: string; // Ngày giờ đề nghị, "dd/mm/yyyy giờ"
  season: string;
  requester: string;
  reshoot: string;     // Lý do chụp lại
  lines: SampleLine[];
}

export interface PrepRequest {
  id: string;
  demandOrderId?: string;
  groupSizeId?: string;
  styleCode: string;
  poNumber: string;
  customer: string;
  artworkCode: string;
  machine: string;
  kehoachSeason?: string;
  kehoachTechnologyCount?: number;
  /** Phiếu dựng từ lệnh API chưa có mã khung: hiện cảnh báo đỏ, mỗi màu một dòng thay cho khung. */
  kehoachNoFrameCode?: boolean;
  /** Phiếu chưa có mã khung: khung của cùng hình in đã có ở công nghệ khác, vd. ["Bàn: 236B_G2_OL_SIZE XS-M"]. */
  kehoachOtherMachineFrames?: string[];
  /** Size cùng group mà Kế hoạch báo không phải chụp nữa nên không có phiếu; ghi ra để danh sách size không thiếu. */
  kehoachClosedSizes?: { size: string; label: string }[];
  type: WorkOrderType;
  groupSize: string;
  nhomSize?: string[];
  sizes?: string[];
  theoNhomSize?: boolean;
  selectedLayers: string[]; // Màu / lớp in cần canh
  frameApprovalKeys?: string[]; // Định danh từng khung từ TLKT, cùng thứ tự với selectedLayers
  framesCount: number;      // Số khung cần canh
  productionDate: string;
  neededDate: string;       // Ngày cần khung
  neededTime?: string;      // Giờ cần (cho ad-hoc)
  urgent: boolean;          // Đánh dấu Khẩn - Máy đang chờ (F-KB-05)
  adHocReason?: string;
  note?: string;
  status: PrepStatus;
  plannedDate?: string;     // YYYY-MM-DD
  plannedShift?: ShiftType;
  createdBy: string;
  createdAt: string;
  completedFrameIndices?: number[]; // Vị trí các khung đã chụp xong (xác nhận tạm khi bị gián đoạn)
  partialNote?: string;             // Lý do tạm dừng / ghi chú xác nhận tạm
  partialUpdatedAt?: string;        // Thời điểm lưu xác nhận tạm gần nhất
  partialUpdatedBy?: string;        // Tài khoản lưu xác nhận tạm gần nhất
  completedAt?: string;
  completedBy?: string;
  /** Phòng Bảng tích gộp: các mã khung (size) chụp chung 1 bộ, gồm cả mã của phiếu này. Số khung từng size vẫn giữ nguyên. */
  mergedFrameCodes?: string[];
  /** Phòng Bảng chọn: các màu này dùng chung khung trùng film. Số khung từng màu vẫn giữ nguyên. */
  sharedColors?: string[];
  artworkLocked: boolean;
  artworkChangedWarning?: boolean;
  orderCancelled?: boolean; // EC-KB-09: giữ dòng đã canh để xem xét
  /** Ngày lên máy sớm nhất của từng màu (mã model) theo API, để xếp ngày theo màu chưa chụp. */
  kehoachColorDays?: Record<string, string>;
  /** Phòng Bảng đã sửa duyệt tay: không tự tích theo file Phòng Bảng nữa. */
  screenTickManual?: boolean;
  /** File Phòng Bảng có dòng xanh nhưng chưa đủ rõ để tự tích: lý do, để Phòng Bảng tích tay. */
  screenTickNote?: string;
  extraShotFrames?: ExtraShotFrame[]; // Mã khung Phòng Bảng chụp ngoài kế hoạch
  droppedShotKeys?: string[];        // Khóa khung đã chụp mà Kế hoạch đã bỏ khỏi phiếu
  /** Người và lúc bỏ tích khung đã duyệt (khung bỏ tích tính lại là chưa chụp). */
  screenEditedBy?: string;
  screenEditedAt?: string;
  /** Danh sách khung lấy bổ sung từ /khung?ref= (đúng mã khung + màu), dạng "khung-ref:v2:<printId>". */
  kehoachChecklistFrom?: string;
  kehoachLate?: boolean;    // Tồn từ trước (API đánh dấu trễ, quá ngày cần, hoặc Kế hoạch không còn): không tính vào tải trong ngày
  sampleSheet?: SampleSheet;
  /** Phiếu nạp từ file Mẫu mà Phòng Mẫu đã sửa trên app: khóa của dòng file gốc. Có khóa này thì không lấy lại nội dung theo file. */
  sampleFileKey?: string;
  /** Ngày cần gốc theo màu (khóa '' là cả phiếu), chỉ có khi phiếu từng lên máy; đã trễ thì không đổi khi API dời ngày. */
  kehoachDueDays?: Record<string, string>;
  /** Chưa chụp mà Kế hoạch không trả về nữa: giữ trong danh sách tồn. */
  kehoachGone?: boolean;
}

export interface DayCapacityConfig {
  date: string;             // YYYY-MM-DD
  label: string;            // "Hôm nay (08/12)", "Ngày mai (09/12)"...
  baseCapacity: number;     // Mặc định 50 khung/ngày (BR-KB-04)
  overtimeApproved: boolean;
  overtimeCapacity: number; // +10 -> 60 nếu được duyệt tăng ca
  note?: string;
}

type FrameCondition = 'NG' | 'OK';

type DisposalStatus =
  | 'CHO_DUYET_NG'        // Chờ Tổ trưởng canh khung duyệt
  | 'CHO_DUYET_OK'        // Chờ Kế hoạch xác nhận reorder 3 tháng
  | 'DA_DUYET_CHO_HUY'    // Đã duyệt, chờ gỡ bản thu hồi khung nhôm
  | 'DA_HUY'              // Đã gỡ bản, thu hồi khung nhôm
  | 'TU_CHOI_GIU_KHUNG';  // Kế hoạch báo có reorder / quá hạn 24h mặc định giữ

export type OkReorderDecision =
  | 'KHONG_REORDER_HUY'
  | 'CO_REORDER_GIU'
  | 'CHUA_CHAC_GIU_DEN_NGAY';

export interface DisposalRequest {
  id: string;
  styleCode: string;
  customer: string;
  artworkCode: string;
  groupSize: string;
  colorLayer: string;
  machineTech?: string;
  frameSize?: string;
  framesCount?: number;
  condition: FrameCondition;
  reason: string;
  requestedBy: string;
  requestedRole: UserRole;
  requestedAt: string;
  status: DisposalStatus;
  // Thông tin hệ thống tự hiển thị cho Kế hoạch khi duyệt khung OK (F-KB-06)
  lastRunDate: string;
  openPOs: string[];
  reorderForecast3M: string;
  hoursWaiting?: number; // Để kiểm tra quá hạn 24h (BR-KB-07)
  autoSuggested?: boolean; // Hệ thống tự quét 3 tháng không có lịch chạy -> gợi ý hủy OK
  monthsInactive?: number; // Số tháng chưa phát sinh đơn/lịch chạy
  // Quyết định duyệt
  approvedBy?: string;
  approvedAt?: string;
  okDecision?: OkReorderDecision;
  keepUntilDate?: string;
  approvalNote?: string;
  // Thực hiện hủy (Tổ trưởng SX / Tổ canh khung)
  executedBy?: string;
  executedAt?: string;
  executionNote?: string;
}

export interface FrameShortageAlert {
  id: string;
  machineTech: string;
  frameSize: string;
  quantityNeeded: number;
  approvedFrames: number;
  note?: string;
  reportedBy: string;
  reportedAt: string;
  status: 'OPEN' | 'RESOLVED';
  resolvedAt?: string;
  resolvedBy?: string;
}

export type ErrorReportKind = 'SAI_MA' | 'SAI_SO_KHUNG' | 'SAI_SIZE' | 'SAI_NGAY' | 'THIEU_MA' | 'THUA_MA' | 'LECH_NGAY' | 'KHAC';

/** Lỗi Phòng Bảng báo cho một mã hoặc cho kế hoạch cả ngày. Chỉ ghi nhận, không đổi số khung hay lịch. */
export interface ErrorReport {
  id: string;
  scope: 'CODE' | 'DAY';
  day: string;            // YYYY-MM-DD
  refs: string[];         // mã hàng liên quan
  kind: ErrorReportKind;
  side: 'KE_HOACH' | 'PHONG_BAN';
  frameCode?: string;     // sai số khung ở riêng một mã khung
  shownFrames?: number;   // số khung app hiện lúc báo
  correctFrames?: number;
  note?: string;
  reportedBy: string;
  reportedAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
  resolvedDay?: string;   // YYYY-MM-DD; có giá trị là đã sửa
}

/** Một bộ khung trong đề nghị chụp hỗ trợ: cả danh sách khung TLKT và vị trí các khung được chọn. */
export interface SupportItem {
  technology: string;     // Oval, Bàn in tay...
  frameCode: string;      // rỗng khi TLKT chưa có mã khung
  sizes: string[];
  color: string;
  print: string;
  keys: string[];
  labels: string[];
  picked: number[];
}

/** CHO: Phòng Bảng chưa trả lời. */
export type SupportStatus = 'CHO' | 'NHAN' | 'RUT' | 'XONG';

export interface SupportRequest {
  id: string;
  styleCode: string;
  customer: string;
  season: string;
  items: SupportItem[];
  neededDate: string;     // YYYY-MM-DD
  neededTime: string;     // HH:mm
  reason: string;
  note?: string;
  status: SupportStatus;
  requestedBy: string;
  requestedRole: UserRole;
  requestedAt: string;
  answeredBy?: string;
  answeredAt?: string;
  readyDate?: string;     // dự kiến xong
  readyTime?: string;
  /** Phiếu chụp của đề nghị đã nhận. Không có keys: tính theo cả phiếu. */
  links?: { requestId: string; keys?: string[] }[];
}

type NotificationSeverity = 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  targetRoles: UserRole[];
  createdAt: string;
  read: boolean;
  category: 'D3_REMINDER' | 'D1_ALERT' | 'OVERLOAD' | 'AD_HOC' | 'DISPOSAL' | 'KHSX_CHANGE' | 'PROGRESS' | 'DATA_ERROR';
}

/** Khung rập: mỗi bộ size của mã cần 1 khung rập, trừ khi đã có sẵn hoặc dùng chung rập. */
export type RegisterFrameStatus = 'CHUA_CO' | 'DA_CO' | 'DUNG_CHUNG';

export interface RegisterFrameRecord {
  /** Khóa "MÃ|BỘSIZE" (chữ hoa, bỏ khoảng trắng); bản ghi cũ chỉ có "MÃ" là áp cho cả mã. */
  id: string;
  ref: string;
  /** Mã khung của bộ size. */
  size?: string;
  status: RegisterFrameStatus;
  /** Mã dùng chung rập (khi status = DUNG_CHUNG). */
  sharedWith?: string | null;
  updatedAt: string;
  updatedBy: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action: string;
  entity: string;
  detail: string;
}

/** Xác nhận đã chụp cho khung tô xanh ngoài kế hoạch / chụp thêm: ô tô xanh trong file Phòng Bảng là xác nhận. */
export interface ExtraShotConfirm {
  id: string;          // ngày|mã|công nghệ
  day: string;         // ngày chụp YYYY-MM-DD
  ref: string;
  technology: string;
  frames: number;
  kind: 'NOT_IN_PLAN' | 'EXTRA' | 'SUPPORT';
  confirmedAt: string;
  confirmedBy: string;
}

/** Lý do Phòng Bảng ghi cho mã đã chụp ngoài kế hoạch. */
export interface OffPlanNote {
  id: string;          // id phiếu chụp, hoặc ngày|mã|công nghệ của dòng tô xanh
  day: string;         // ngày ghi YYYY-MM-DD
  reason: string;
  note?: string;
  by: string;
  at: string;
}

export interface VerifiedFrameRecord {
  /** Khóa duy nhất theo Mã hàng + Công nghệ + Mã khung để tự báo đủ khung khi reorder. */
  id: string;
  styleCode: string;
  machineTech: string;
  groupSize: string;
  verifiedAt: string;
  verifiedBy: string;
  source: 'INSPECTION' | 'SHOT';
  note?: string;
  /** Vì sao bộ đã chụp được tính là có trong kho: khớp TLKT, hoặc người kiểm kho xác nhận. Không có là đang chờ đối chiếu. */
  okBy?: 'TLKT' | 'NGUOI';
  /** Kết quả so TLKT gần nhất và ngày so. */
  tlktNote?: string;
  tlktAt?: string;
}

export interface SystemSettings {
  defaultDailyCapacity: number; // 50 khung/ngày (BR-KB-04)
  sampleMaxPercent: number;     // Giới hạn năng lực cho mẫu (BR-KB-12), vd 20% = 10 khung
  bufferDays: number;           // D-1 (cấu hình được)
  reorderWindowMonths: number;  // 3 tháng (BR-KB-14)
}

export interface AccountPermissionOverrides {
  /** Phiên bản mặc định quyền lúc lưu; thiếu = bản cũ lưu nguyên snapshot, cần chuyển theo mặc định mới. */
  baseRev?: number;
  allowedTabs?: string[];
  canCreateAdHoc?: boolean;
  canInspectWarehouse?: boolean;
  canEditKhsx?: boolean;
  canSchedulePrep?: boolean;
  canApproveOvertime?: boolean;
  canCreateDisposal?: boolean;
  canApproveNgDisposal?: boolean;
  canApproveOkDisposal?: boolean;
  canExecuteDisposal?: boolean;
  canUploadSample?: boolean;
  canConfigSampleCap?: boolean;
  canExportSchedule?: boolean;
  canViewAllNotifications?: boolean;
  canManageAccounts?: boolean;
}

export interface UserAccount {
  id: string;
  username: string;
  passwordHash: string;
  displayName: string;
  department: string;
  role: UserRole;
  active: boolean;
  isRootAdmin?: boolean;
  customPermissions?: AccountPermissionOverrides;
  createdAt: string;
  lastLoginAt?: string;
}
