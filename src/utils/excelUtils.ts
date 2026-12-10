import type { AuditLogEntry, DemandOrder, DisposalRequest, PrepRequest, ScreenRoomPlanRow, ScreenRoomSheet } from '../types/khungban';
import { getKehoachAssignedTechnologies, getPlannedKehoachFrameLists, KEHOACH_FRAME_COLUMNS, type KehoachScheduledAssignment, type PlannedKehoachFrameList } from '../services/kehoachApi';

export interface SampleExcelRow {
  maMau: string;
  khachHang: string;
  hinhIn: string;
  groupSize: string;
  soMau: number;
  ngayCanMau: string; // YYYY-MM-DD
  khungGio?: string;
  congNghe?: string;
  frameDetails?: string[];
  nguoiPhuTrach: string;
  mucUuTien: 'THAP' | 'TRUNG_BINH' | 'CAO';
  note?: string;
}

export interface SampleValidationError {
  row: number;
  column: string;
  message: string;
}

export interface SampleParseMeta {
  format: 'INKAVA_MAU' | 'STANDARD';
  sheetName: string;
  totalRows: number;
  skippedCompleted: number;
}

export interface SampleParseResult {
  valid: boolean;
  rows: SampleExcelRow[];
  errors: SampleValidationError[];
  meta?: SampleParseMeta;
}

export const REQUIRED_SAMPLE_COLUMNS = [
  'Mã mẫu',
  'Khách hàng',
  'Hình in',
  'Group size',
  'Số màu',
  'Ngày cần mẫu',
  'Người phụ trách',
  'Mức ưu tiên',
] as const;

export const INKAVA_MAU_COLUMNS = [
  'NGÀY CẦN KHUNG',
  'KHÁCH HÀNG',
  'REF',
  'SỐ KHUNG',
  'CÔNG NGHỆ',
  'KÍCH THƯỚC KHUNG',
  'FILM',
  'LỤA',
  'TIÊU CHUẨN CHỤP',
  'ĐỘ DÀY (um)',
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_SAMPLE_ROWS = 15000;

/**
 * Neutralize Excel/CSV formula injection (=, +, -, @, tab, CR) on exported text cells.
 */
function sanitizeExcelCell(value: string): string {
  const trimmed = value ?? '';
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export async function exportScheduleToExcel(
  requests: PrepRequest[],
  filename = 'Inkava_ScreenOps_KeHoachCangKhung.xlsx',
  assignments: KehoachScheduledAssignment[] = [],
) {
  const XLSX = await import('xlsx');
  const statusMap: Record<PrepRequest['status'], string> = {
    CHO_XEP: 'Chờ xếp',
    DA_XEP: 'Đã xếp',
    DA_XONG: 'Đã xong',
  };

  const typeMap: Record<PrepRequest['type'], string> = {
    SAN_XUAT: 'Sản xuất',
    MAU: 'Mẫu',
    AD_HOC: 'Ad hoc',
  };

  const shiftMap: Record<string, string> = {
    CA_1: 'Ca 1',
    CA_2: 'Ca 2',
  };

  const data = requests.map((r, idx) => ({
    STT: idx + 1,
    'Mã phiếu': sanitizeExcelCell(r.id),
    'Loại': typeMap[r.type],
    'Khẩn': r.urgent ? 'KHẨN (Máy chờ)' : '',
    'Mã hàng / Mẫu': sanitizeExcelCell(r.styleCode),
    'PO': sanitizeExcelCell(r.poNumber),
    'Khách hàng': sanitizeExcelCell(r.customer),
    'Hình in': sanitizeExcelCell(r.artworkCode),
    'Máy trên phiếu nội bộ': sanitizeExcelCell(r.machine),
    'Group size': sanitizeExcelCell(r.groupSize),
    'Màu / Lớp in cần căng': sanitizeExcelCell(r.selectedLayers.join(', ')),
    'Số khung': r.framesCount,
    'Ngày lên máy': r.productionDate,
    'Ngày cần khung': r.neededDate,
    'Ngày căng dự kiến': r.plannedDate ?? 'Chưa xếp',
    'Ca dự kiến': r.plannedShift ? shiftMap[r.plannedShift] : '-',
    'Trạng thái': statusMap[r.status],
    'Ghi chú': sanitizeExcelCell(r.note ?? ''),
    'Người gửi': sanitizeExcelCell(r.createdBy),
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'KeHoachCangKhung');
  if (assignments.length) {
    const apiSchedule = XLSX.utils.json_to_sheet(assignments.map((entry) => ({
      'Mã hàng': sanitizeExcelCell(entry.ref),
      'Khách hàng': sanitizeExcelCell(entry.customer),
      'Mùa': sanitizeExcelCell(entry.season),
      'Ngày lên máy': entry.day,
      'Máy đã xếp': sanitizeExcelCell(entry.machine ?? ''),
      'Công nghệ': sanitizeExcelCell(entry.technologyLabel),
      'Mã khung': sanitizeExcelCell(entry.frameCode ?? ''),
    })));
    apiSchedule['!cols'] = [20, 22, 12, 16, 15, 18, 25].map((wch) => ({ wch }));
    if (apiSchedule['!ref']) apiSchedule['!autofilter'] = { ref: apiSchedule['!ref'] };
    XLSX.utils.book_append_sheet(workbook, apiSchedule, 'Lịch máy API');
    appendKehoachApprovalSummary(XLSX, workbook, getPlannedKehoachFrameLists(null, getKehoachAssignedTechnologies(assignments)), 'Nhu cầu chụp API');
  }
  XLSX.writeFile(workbook, filename);
}

function appendKehoachApprovalSummary(XLSX: typeof import('xlsx'), workbook: import('xlsx').WorkBook, lists: PlannedKehoachFrameList[], sheetName: string) {
  const summary = XLSX.utils.json_to_sheet(lists.map((list) => ({
    'Mã hàng': sanitizeExcelCell(list.ref),
    'Công nghệ': sanitizeExcelCell(list.label),
    'Máy theo kế hoạch': sanitizeExcelCell(list.machines.join(', ')),
    'Mùa': sanitizeExcelCell(list.seasons.join(', ')),
    'Tổng khung theo công nghệ': list.total || '',
    'Số khung cần chụp': list.framesToShoot ?? '',
    'Số khung có chi tiết': list.detailCount || '',
    'Đối chiếu': list.conflictingTotals.length ? `Tổng khung khác nhau (${list.conflictingTotals.join(', ')})` :
      list.framesToShoot === null ? 'Chưa xác định nhu cầu chụp' : list.framesToShoot === 0 ? 'Đã chụp hoặc không áp dụng' :
        !list.detailCount ? 'Thiếu chi tiết' : list.detailCount !== list.total ? 'Cần đối chiếu số khung' : 'Đủ chi tiết',
  })));
  summary['!cols'] = [20, 16, 24, 15, 25, 21, 23, 32].map((wch) => ({ wch }));
  if (summary['!ref']) summary['!autofilter'] = { ref: summary['!ref'] };
  XLSX.utils.book_append_sheet(workbook, summary, sheetName);
}

export async function exportKehoachFrameApproval(styleCode: string, lists: PlannedKehoachFrameList[], filename?: string) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  appendKehoachApprovalSummary(XLSX, workbook, lists, 'Tổng hợp');

  const detail = XLSX.utils.aoa_to_sheet([
    ['Mã hàng', 'Công nghệ', 'Máy theo kế hoạch', 'Hình in tham chiếu', ...KEHOACH_FRAME_COLUMNS.map(([heading]) => heading), 'Số khung duyệt', 'Ghi chú duyệt'],
    ...lists.flatMap((list) => list.rows.map((row) => [
      ...[list.ref, list.label, list.machines.join(', '), list.print].map(sanitizeExcelCell),
      ...KEHOACH_FRAME_COLUMNS.map(([, value]) => {
        const cell = value(row);
        return typeof cell === 'string' ? sanitizeExcelCell(cell) : cell;
      }),
      '',
      '',
    ])),
  ]);
  detail['!cols'] = [20, 16, 24, 25, 13, 16, 13, 19, 17, 14, 13, 19, 28, 18, 30].map((wch) => ({ wch }));
  if (detail['!ref']) detail['!autofilter'] = { ref: detail['!ref'] };
  XLSX.utils.book_append_sheet(workbook, detail, 'Chi tiết duyệt');
  const safeCode = styleCode.replace(/[^\p{L}\p{N}._-]+/gu, '_');
  XLSX.writeFile(workbook, filename ?? `Duyet_khung_${safeCode}.xlsx`);
}

export interface ApiSyncLogRow {
  id: string;
  source: string;
  ref_code: string | null;
  season: string | null;
  sync_run: number | null;
  item_count: number;
  imported_by: string;
  synced_at: string;
}

export interface DatabaseExportPayload {
  demands: DemandOrder[];
  requests: PrepRequest[];
  disposals: DisposalRequest[];
  auditLogs: AuditLogEntry[];
  apiSyncs: ApiSyncLogRow[];
}

export async function exportDatabaseReportToExcel(
  payload: DatabaseExportPayload,
  meta: { periodLabel: string; fromIso: string; toIso: string }
): Promise<string> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();

  const statusMap: Record<string, string> = {
    CHO_XEP: 'Chờ xếp',
    DA_XEP: 'Đã xếp',
    DA_XONG: 'Đã xong',
  };
  const typeMap: Record<string, string> = {
    SAN_XUAT: 'Sản xuất',
    MAU: 'Mẫu',
    AD_HOC: 'Đột xuất',
  };
  const shiftMap: Record<string, string> = {
    CA_1: 'Ca 1',
    CA_2: 'Ca 2',
  };
  const disposalStatusMap: Record<string, string> = {
    CHO_DUYET_NG: 'Chờ TT căng khung duyệt (NG)',
    CHO_DUYET_OK: 'Chờ Kế hoạch duyệt (OK 3T)',
    DA_DUYET_CHO_HUY: 'Đã duyệt - chờ gỡ bản',
    DA_HUY: 'Đã gỡ bản thu hồi khung',
    TU_CHOI_GIU_KHUNG: 'Từ chối hủy - giữ khung',
  };

  const totalFrames = payload.requests.reduce((s, r) => s + (r.framesCount || 0), 0);
  const doneReqs = payload.requests.filter((r) => r.status === 'DA_XONG').length;
  const urgentReqs = payload.requests.filter((r) => r.urgent || r.type === 'AD_HOC').length;

  // Sheet 1: TongHop
  const summaryRows = [
    { 'Chỉ tiêu': 'Kỳ báo cáo', 'Giá trị': sanitizeExcelCell(meta.periodLabel) },
    { 'Chỉ tiêu': 'Từ ngày', 'Giá trị': meta.fromIso },
    { 'Chỉ tiêu': 'Đến ngày', 'Giá trị': meta.toIso },
    { 'Chỉ tiêu': 'Tổng mã hàng (KHSX / Kiểm kho)', 'Giá trị': payload.demands.length },
    { 'Chỉ tiêu': 'Tổng phiếu căng khung', 'Giá trị': payload.requests.length },
    { 'Chỉ tiêu': 'Tổng số khung trong kỳ', 'Giá trị': totalFrames },
    { 'Chỉ tiêu': 'Phiếu đã hoàn tất', 'Giá trị': doneReqs },
    { 'Chỉ tiêu': 'Phiếu đột xuất / khẩn', 'Giá trị': urgentReqs },
    { 'Chỉ tiêu': 'Tổng phiếu hủy khung (NG + OK)', 'Giá trị': payload.disposals.length },
    { 'Chỉ tiêu': 'Lượt đồng bộ dữ liệu từ API', 'Giá trị': payload.apiSyncs.length },
    { 'Chỉ tiêu': 'Tổng dòng nhật ký thay đổi', 'Giá trị': payload.auditLogs.length },
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'TongHop');

  // Sheet 2: KeHoachCangKhung
  const reqRows = payload.requests.map((r, idx) => ({
    STT: idx + 1,
    'Mã phiếu': sanitizeExcelCell(r.id),
    'Loại': typeMap[r.type] ?? r.type,
    'Khẩn': r.urgent ? 'KHẨN' : '',
    'Mã hàng / Mẫu': sanitizeExcelCell(r.styleCode),
    'PO / Model': sanitizeExcelCell(r.poNumber),
    'Khách hàng': sanitizeExcelCell(r.customer),
    'Hình in': sanitizeExcelCell(r.artworkCode),
    'Máy in': sanitizeExcelCell(r.machine),
    'Group size': sanitizeExcelCell(r.groupSize),
    'Số khung': r.framesCount,
    'Đã chụp tạm': r.completedFrameIndices?.length ?? 0,
    'Ngày lên máy': r.productionDate,
    'Ngày cần khung': r.neededDate,
    'Ngày căng dự kiến': r.plannedDate ?? 'Chưa xếp',
    'Ca': r.plannedShift ? shiftMap[r.plannedShift] : '-',
    'Trạng thái': statusMap[r.status] ?? r.status,
    'Hoàn tất lúc': r.completedAt ?? '',
    'Ghi chú': sanitizeExcelCell(r.partialNote || r.note || ''),
    'Người gửi': sanitizeExcelCell(r.createdBy),
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(reqRows.length > 0 ? reqRows : [{ 'Ghi chú': 'Không có phiếu căng khung trong kỳ.' }]),
    'KeHoachCangKhung'
  );

  // Sheet 3: KiemKho_KHSX
  const demandRows: Record<string, string | number>[] = [];
  let demandIdx = 1;
  for (const d of payload.demands) {
    for (const gs of d.groupSizes || []) {
      demandRows.push({
        STT: demandIdx++,
        'Mã hàng': sanitizeExcelCell(d.styleCode),
        'PO / Model': sanitizeExcelCell(d.poNumber),
        'Khách hàng': sanitizeExcelCell(d.customer),
        'Hình in': sanitizeExcelCell(d.artworkCode),
        'Phiên bản': sanitizeExcelCell(d.artworkVersion),
        'Máy in': sanitizeExcelCell(d.machine),
        'Ngày lên máy': d.productionDate,
        'Ngày cần khung': d.neededDate,
        'Group size': sanitizeExcelCell(gs.groupSize),
        'Số khung yêu cầu': gs.framesRequired,
        'Trạng thái kiểm kho': gs.inspectionStatus,
        'Số khung cần căng': gs.framesToPrep,
        'Người kiểm': sanitizeExcelCell(gs.inspectedBy ?? ''),
        'Ghi chú kiểm kho': sanitizeExcelCell(gs.inspectionNote ?? ''),
      });
    }
  }
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(demandRows.length > 0 ? demandRows : [{ 'Ghi chú': 'Không có dữ liệu kiểm kho trong kỳ.' }]),
    'KiemKho_KHSX'
  );

  // Sheet 4: HuyKhung
  const disposalRows = payload.disposals.map((d, idx) => ({
    STT: idx + 1,
    'Mã phiếu': sanitizeExcelCell(d.id),
    'Tình trạng': `Khung ${d.condition}`,
    'Mã hàng': sanitizeExcelCell(d.styleCode),
    'Khách hàng': sanitizeExcelCell(d.customer),
    'Group size': sanitizeExcelCell(d.groupSize),
    'Màu / Lớp in': sanitizeExcelCell(d.colorLayer),
    'Lý do': sanitizeExcelCell(d.reason),
    'Trạng thái': disposalStatusMap[d.status] ?? d.status,
    'Người đề nghị': sanitizeExcelCell(d.requestedBy),
    'Ngày đề nghị': d.requestedAt,
    'Người duyệt': sanitizeExcelCell(d.approvedBy ?? ''),
    'Người gỡ bản': sanitizeExcelCell(d.executedBy ?? ''),
    'Ghi chú duyệt': sanitizeExcelCell(d.approvalNote ?? ''),
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(disposalRows.length > 0 ? disposalRows : [{ 'Ghi chú': 'Không có phiếu hủy khung trong kỳ.' }]),
    'HuyKhung'
  );

  // Sheet 5: DongBoAPI
  const syncRows = payload.apiSyncs.map((s, idx) => ({
    STT: idx + 1,
    'Mã đồng bộ': sanitizeExcelCell(s.id),
    'Nguồn': sanitizeExcelCell(s.source),
    'Mã hàng / File': sanitizeExcelCell(s.ref_code ?? ''),
    'Mùa / Định dạng': sanitizeExcelCell(s.season ?? ''),
    'SyncRun': s.sync_run ?? '',
    'Số mục nạp': s.item_count,
    'Người thao tác': sanitizeExcelCell(s.imported_by),
    'Thời điểm': s.synced_at,
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(syncRows.length > 0 ? syncRows : [{ 'Ghi chú': 'Không có lượt đồng bộ API trong kỳ.' }]),
    'DongBoAPI'
  );

  // Sheet 6: NhatKyThayDoi
  const logRows = payload.auditLogs.map((l, idx) => ({
    STT: idx + 1,
    'Thời điểm': l.timestamp,
    'Người thực hiện': sanitizeExcelCell(l.actor),
    'Vai trò': sanitizeExcelCell(l.role),
    'Hành động': sanitizeExcelCell(l.action),
    'Đối tượng': sanitizeExcelCell(l.entity),
    'Chi tiết': sanitizeExcelCell(l.detail),
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(logRows.length > 0 ? logRows : [{ 'Ghi chú': 'Không có nhật ký thay đổi trong kỳ.' }]),
    'NhatKyThayDoi'
  );

  const rangeSuffix = meta.fromIso === meta.toIso ? meta.fromIso : `${meta.fromIso}_den_${meta.toIso}`;
  const filename = `Inkava_ScreenOps_BaoCao_${rangeSuffix}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return filename;
}

function normalizeHeaderKey(key: string): string {
  return key
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase();
}

function isCalendarDate(date: string): boolean {
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

function parseFlexibleDate(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  const s = String(val ?? '').trim()
    .replace(/^(\d{1,2}\/)(1)\/([012])(\/\d{4})$/, '$1$2$3$4')
    .replace(/^(\d{1,2}\/)(\d{2})(\d{4})$/, '$1$2/$3');
  if (isCalendarDate(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const first = parseInt(dmy[1], 10);
    const second = parseInt(dmy[2], 10);
    let year = parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (isCalendarDate(date)) return date;
    }
  }
  return '';
}

const SCREEN_ROOM_SHEETS: ScreenRoomSheet[] = ['NANG-LUC-CHUP-BANG', 'CANG_THEO_MA_HANG'];
export const SCREEN_ROOM_SHOT_MIN_DATE = '2026-04-01';

function isGreenFillCell(cell?: import('xlsx').CellObject): boolean {
  const style = cell?.s as { patternType?: string; fgColor?: { rgb?: string }; bgColor?: { rgb?: string } } | undefined;
  if (!style || style.patternType === 'none') return false;
  const raw = String(style.fgColor?.rgb ?? style.bgColor?.rgb ?? '').replace(/^#/, '').trim();
  const hex = raw.length === 8 ? raw.slice(2) : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Excel green highlights (e.g. #00B050, #92D050, #C6EFCE, #00FF00)
  return g >= 120 && g > r + 30 && g > b + 20;
}

export async function parseScreenRoomWorkbook(file: File): Promise<ScreenRoomPlanRow[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), {
    type: 'array',
    sheets: SCREEN_ROOM_SHEETS,
    cellStyles: true,
    cellFormula: false,
    cellHTML: false,
    sheetRows: MAX_SAMPLE_ROWS + 1,
  });
  const rows: ScreenRoomPlanRow[] = [];
  for (const name of SCREEN_ROOM_SHEETS) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) throw new Error(`Thiếu sheet ${name} trong workbook Phòng Bảng.`);
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const header = new Map<string, number>();
    const cell = (r: number, c: number) => sheet[XLSX.utils.encode_cell({ r, c })] as import('xlsx').CellObject | undefined;
    for (let c = 0; c <= Math.min(range.e.c, 63); c += 1) {
      const label = normalizeHeaderKey(String(cell(0, c)?.v ?? '')).replace(/\s*_\s*/g, '_');
      if (label && !header.has(label)) header.set(label, c);
    }
    const isPlan = name === 'NANG-LUC-CHUP-BANG';
    const dateColumn = isPlan ? 'NGAY CHUP' : 'NGAY';
    const statusColumn = isPlan ? 'FILE MEM' : 'TINH TRANG';
    for (const label of ['MA HANG', 'KHACH HANG', 'CONG NGHE', 'SO KHUNG', dateColumn, isPlan ? 'NGAY CAN' : 'NGAY DA CHUP']) {
      if (!header.has(label)) throw new Error(`Sheet ${name} thiếu cột ${label}.`);
    }
    const fullRange = sheet['!fullref'];
    if (range.e.r > MAX_SAMPLE_ROWS || (fullRange && XLSX.utils.decode_range(fullRange).e.r > MAX_SAMPLE_ROWS && range.e.r === MAX_SAMPLE_ROWS)) {
      throw new Error(`Sheet ${name} vượt giới hạn ${MAX_SAMPLE_ROWS.toLocaleString('vi-VN')} dòng.`);
    }
    for (let r = 1; r <= range.e.r; r += 1) {
      const getCell = (label: string) => {
        const col = header.get(label);
        return col === undefined ? undefined : cell(r, col);
      };
      const text = (label: string) => {
        const value = getCell(label);
        return value?.t === 'e' ? '' : String(value?.w ?? value?.v ?? '').trim();
      };
      const date = (label: string) => {
        const raw = getCell(label)?.v;
        if (raw === 0 || raw === '0') return '';
        return parseFlexibleDate(raw) || text(label);
      };
      const ref = text('MA HANG');
      if (!ref || ref === '0' || /^(MA HANG|TONG|TONG CONG|TOTAL)$/.test(normalizeHeaderKey(ref))) continue;
      const isGreenShot = isPlan && (isGreenFillCell(getCell('MA HANG')) || isGreenFillCell(getCell(dateColumn)));
      const rowDate = date(dateColumn);
      const rowShotDate = isPlan ? (isGreenShot ? rowDate : '') : date('NGAY DA CHUP');
      const effectiveShotDate = rowShotDate || (isGreenShot ? rowDate : '');
      // Chỉ lấy các khung đã chụp từ T4/2026 (2026-04-01) trở về sau vì các khung trước đó đa số đã hủy
      const isOldShotRow =
        (isGreenShot || (!isPlan && Boolean(rowShotDate))) &&
        /^\d{4}-\d{2}-\d{2}$/.test(effectiveShotDate) &&
        effectiveShotDate < SCREEN_ROOM_SHOT_MIN_DATE;
      if (isOldShotRow) continue;
      // Bỏ qua các dòng cũ trước 01/04/2026 trên cả 2 sheet để tránh nhầm khung đã hủy
      if (/^\d{4}-\d{2}-\d{2}$/.test(rowDate) && rowDate < SCREEN_ROOM_SHOT_MIN_DATE) continue;
      const rawStatus = text(statusColumn);
      rows.push({
        sheet: name,
        row: r + 1,
        ref,
        customer: text('KHACH HANG'),
        technology: text('CONG NGHE'),
        season: text('MUA_MA CODE'),
        color: text('MAU VAI'),
        po: text('PO'),
        groupSize: text('GROUP SIZE/SIZE'),
        frames: text('SO KHUNG'),
        detail: text('CHI TIET'),
        date: rowDate,
        neededDate: isPlan ? date('NGAY CAN') : '',
        shotDate: rowShotDate,
        status: rawStatus || (isGreenShot ? 'Đã chụp (tích xanh)' : ''),
        shotCompleted: isGreenShot || undefined,
      });
    }
  }
  if (rows.length === 0) throw new Error('Workbook Phòng Bảng không có dòng mã hàng để đối chiếu.');
  return rows;
}

function parseInkavaMauRows(
  safeRows: Record<string, unknown>[],
  sheetName: string
): SampleParseResult {
  const buildRowEntry = (raw: Record<string, unknown>) => {
    const normMap: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(raw)) {
      const nk = normalizeHeaderKey(k);
      if (nk && !(nk in normMap)) {
        normMap[nk] = v;
      }
    }
    const getStr = (...keys: string[]) => {
      for (const k of keys) {
        const val = normMap[k];
        if (val !== undefined && String(val).trim() !== '') {
          return String(val).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
        }
      }
      return '';
    };
    return {
      ngayCanRaw: normMap['NGAY CAN KHUNG'],
      khungGio: getStr('KHUNG GIO'),
      nguoiDeNghi: getStr('NGUOI DE NGHI'),
      khachHang: getStr('KHACH HANG'),
      mua: getStr('MUA'),
      ref: getStr('REF'),
      chiTiet: getStr('CHI TIET - KICH THUOC HINH IN', 'CHI TIET'),
      soKhungRaw: normMap['SO KHUNG'],
      congNghe: getStr('CONG NGHE'),
      kichThuocKhung: getStr('KICH THUOC KHUNG'),
      film: getStr('FILM'),
      lua: getStr('LUA'),
      tieuChuan: getStr('TIEU CHUAN CHUP'),
      doDay: getStr('DO DAY (UM)', 'DO DAY'),
      note: getStr('NOTE'),
      chupLai: getStr('CHUP LAI GHI RO LY DO', 'CHUP LAI'),
      daHoanThanh: getStr('DA HOAN THANH').toUpperCase(),
    };
  };

  const errors: SampleValidationError[] = [];
  let totalRows = 0;
  let skippedCompleted = 0;

  let lastRef = '';
  let lastCustomer = '';
  let lastDateRaw: unknown = '';
  let lastTech = '';

  // Group lines into Sample Orders by (REF + KHÁCH HÀNG + NGÀY CẦN + CÔNG NGHỆ)
  const grouped = new Map<string, SampleExcelRow>();
  for (const [index, raw] of safeRows.entries()) {
    const line = buildRowEntry(raw);
    if (!line.ref && !line.khachHang && !line.film && !line.soKhungRaw) continue;

    // Fill down merged cells if needed
    if (line.ref) lastRef = line.ref;
    if (line.khachHang) lastCustomer = line.khachHang;
    if (line.ngayCanRaw) lastDateRaw = line.ngayCanRaw;
    if (line.congNghe) lastTech = line.congNghe;

    if (!lastRef) continue;
    totalRows += 1;
    if (line.daHoanThanh === 'X') {
      skippedCompleted += 1;
      continue;
    }
    const date = parseFlexibleDate(lastDateRaw);
    const count = Number(line.soKhungRaw);
    const validCount = Number.isSafeInteger(count) && count > 0;
    // SheetJS giữ số dòng gốc ở __rowNum__ kể cả khi bỏ qua dòng trắng.
    const sheetRow = Number(raw.__rowNum__ ?? index + 1) + 1;
    if (!date) errors.push({ row: sheetRow, column: 'NGÀY CẦN KHUNG', message: 'Cần có ngày hợp lệ trong file.' });
    if (!validCount) errors.push({ row: sheetRow, column: 'SỐ KHUNG', message: 'Số khung phải là số nguyên dương.' });
    if (!date || !validCount) continue;

    const urgentByHour =
      normalizeHeaderKey(line.khungGio).includes('HO TRO') ||
      normalizeHeaderKey(line.khungGio).includes('KHAN') ||
      normalizeHeaderKey(line.note).includes('GAP') ||
      normalizeHeaderKey(line.note).includes('KHAN');

    const customer = lastCustomer || 'Khách mẫu';
    const technology = lastTech || 'BÀN';
    const groupKey = JSON.stringify([lastRef, customer, date, technology]);
    const specParts = [
      line.film ? `Film ${line.film}` : '',
      line.kichThuocKhung ? `Khung ${line.kichThuocKhung}` : '',
      line.lua ? `Lụa ${line.lua}` : '',
      line.tieuChuan ? `TC ${line.tieuChuan}` : '',
      line.doDay ? `${line.doDay}` : '',
    ].filter(Boolean);
    const frameDesc = specParts.join(' · ') || 'Khung mẫu';
    const expandedFrames =
      count === 1
        ? [frameDesc]
        : Array.from({ length: count }, (_, idx) => `${frameDesc} (#${idx + 1}/${count})`);

    const existing = grouped.get(groupKey);
    if (existing) {
      existing.soMau += count;
      existing.frameDetails = [...(existing.frameDetails ?? []), ...expandedFrames];
      if (urgentByHour) existing.mucUuTien = 'CAO';
      if (line.chupLai && !existing.note?.includes(line.chupLai)) {
        existing.note = [existing.note, `Chụp lại: ${line.chupLai}`].filter(Boolean).join(' | ');
      }
    } else {
      const notes = [
        line.note,
        line.chupLai ? `Chụp lại: ${line.chupLai}` : '',
        line.mua ? `Mùa: ${line.mua}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      grouped.set(groupKey, {
        maMau: lastRef,
        khachHang: customer,
        hinhIn: line.chiTiet || line.film || 'Hình in mẫu',
        groupSize: line.chiTiet ? line.chiTiet.slice(0, 36) : 'Mẫu PTM',
        soMau: count,
        ngayCanMau: date,
        khungGio: line.khungGio || undefined,
        congNghe: technology,
        frameDetails: expandedFrames,
        nguoiPhuTrach: line.nguoiDeNghi || 'Phòng Mẫu',
        mucUuTien: urgentByHour ? 'CAO' : 'TRUNG_BINH',
        note: notes || undefined,
      });
    }
  }

  if (errors.length > 0) return { valid: false, rows: [], errors };
  if (totalRows === 0) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'Sheet MẪU', message: 'Không tìm thấy dòng kế hoạch mẫu hợp lệ nào trong file.' }],
    };
  }

  return {
    valid: true,
    rows: Array.from(grouped.values()),
    errors: [],
    meta: {
      format: 'INKAVA_MAU',
      sheetName,
      totalRows,
      skippedCompleted,
    },
  };
}

export async function parseSampleExcelFile(file: File): Promise<SampleParseResult> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'File', message: 'File vượt quá giới hạn 10 MB cho phép.' }],
    };
  }
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();

  // Step 1: Read only sheet names (~10-400ms) so we never parse unrelated Chart/scratch sheets
  const metaWb = XLSX.read(buffer, { type: 'array', bookSheets: true });
  const preferredSheetName =
    metaWb.SheetNames.find((name) => {
      const n = normalizeHeaderKey(name);
      return n === 'MAU' || n === 'KE HOACH MAU' || n === 'KEHOACHMAU';
    }) ??
    metaWb.SheetNames.find((name) => !normalizeHeaderKey(name).startsWith('CHART')) ??
    metaWb.SheetNames[0];

  if (!preferredSheetName) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'Sheet', message: 'File Excel không có sheet dữ liệu nào.' }],
    };
  }

  // Step 2: Parse ONLY the target sheet with lightweight flags
  const workbook = XLSX.read(buffer, {
    type: 'array',
    sheets: [preferredSheetName],
    cellStyles: false,
    cellFormula: false,
    cellHTML: false,
    cellNF: false,
    sheetRows: MAX_SAMPLE_ROWS + 1,
  });

  const targetSheet = workbook.Sheets[preferredSheetName];
  if (!targetSheet || !targetSheet['!ref']) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'Sheet', message: `Sheet "${preferredSheetName}" không có dữ liệu nào.` }],
    };
  }

  // Step 3: Clamp !ref to max 31 columns (A..AE) to prevent 45s+ browser freeze when Excel files carry empty formatting out to column XFC (16,383 cols)
  const decodedRange = XLSX.utils.decode_range(targetSheet['!ref']);
  decodedRange.e.c = Math.min(decodedRange.e.c, 30);
  decodedRange.e.r = Math.min(decodedRange.e.r, MAX_SAMPLE_ROWS);
  const clampedRange = XLSX.utils.encode_range(decodedRange);

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(targetSheet, {
    defval: '',
    range: clampedRange,
    raw: true,
  });
  if (rawRows.length === 0) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'Toàn bộ file', message: `Sheet "${preferredSheetName}" không có dòng dữ liệu nào.` }],
    };
  }

  // Strip dangerous prototype keys before validation
  const safeRows = rawRows.map((row) => {
    const clean: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(row)) {
      if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
        clean[k] = v;
      }
    }
    clean.__rowNum__ = row.__rowNum__;
    return clean;
  });

  // Auto-detect Inkava SharePoint "MẪU" format
  const normHeaders = new Set(Object.keys(safeRows[0] ?? {}).map(normalizeHeaderKey));
  if (normHeaders.has('REF') && normHeaders.has('SO KHUNG') && normHeaders.has('KHACH HANG')) {
    return parseInkavaMauRows(safeRows, preferredSheetName);
  }

  const res = validateSampleRows(safeRows);
  return {
    ...res,
    meta: {
      format: 'STANDARD',
      sheetName: preferredSheetName,
      totalRows: safeRows.length,
      skippedCompleted: 0,
    },
  };
}

export function validateSampleRows(rawRows: Record<string, unknown>[]): SampleParseResult {
  const errors: SampleValidationError[] = [];
  const parsed: SampleExcelRow[] = [];

  // Check required headers on first row
  const headers = Object.keys(rawRows[0] ?? {});
  for (const col of REQUIRED_SAMPLE_COLUMNS) {
    if (!headers.includes(col)) {
      errors.push({
        row: 1,
        column: col,
        message: `Thiếu cột bắt buộc "${col}" trong dòng tiêu đề.`,
      });
    }
  }
  if (errors.length > 0) {
    return { valid: false, rows: [], errors };
  }

  rawRows.forEach((raw, idx) => {
    const excelRowNum = idx + 2; // Header is row 1
    const maMau = String(raw['Mã mẫu'] ?? '').trim();
    const khachHang = String(raw['Khách hàng'] ?? '').trim();
    const hinhIn = String(raw['Hình in'] ?? '').trim();
    const groupSize = String(raw['Group size'] ?? '').trim();
    const soMauRaw = Number(raw['Số màu']);
    const ngayCanMau = String(raw['Ngày cần mẫu'] ?? '').trim();
    const nguoiPhuTrach = String(raw['Người phụ trách'] ?? '').trim();
    const mucUuTienRaw = String(raw['Mức ưu tiên'] ?? 'TRUNG_BINH').trim().toUpperCase();

    if (!maMau) {
      errors.push({ row: excelRowNum, column: 'Mã mẫu', message: 'Không được để trống Mã mẫu.' });
    }
    if (!khachHang) {
      errors.push({ row: excelRowNum, column: 'Khách hàng', message: 'Thiếu tên Khách hàng.' });
    }
    if (!hinhIn) {
      errors.push({ row: excelRowNum, column: 'Hình in', message: 'Thiếu mô tả Hình in.' });
    }
    if (!groupSize) {
      errors.push({ row: excelRowNum, column: 'Group size', message: 'Thiếu Group size.' });
    }
    if (!Number.isInteger(soMauRaw) || soMauRaw <= 0 || soMauRaw > 20) {
      errors.push({
        row: excelRowNum,
        column: 'Số màu',
        message: `Giá trị "${raw['Số màu']}" không hợp lệ (phải là số nguyên từ 1 đến 20).`,
      });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ngayCanMau)) {
      errors.push({
        row: excelRowNum,
        column: 'Ngày cần mẫu',
        message: `Sai định dạng ngày "${ngayCanMau}" (yêu cầu YYYY-MM-DD, ví dụ 2026-12-10).`,
      });
    }

    const validPriority: 'THAP' | 'TRUNG_BINH' | 'CAO' =
      mucUuTienRaw === 'CAO' ? 'CAO' : mucUuTienRaw === 'THAP' ? 'THAP' : 'TRUNG_BINH';

    parsed.push({
      maMau,
      khachHang,
      hinhIn,
      groupSize,
      soMau: Number.isFinite(soMauRaw) ? soMauRaw : 1,
      ngayCanMau,
      nguoiPhuTrach: nguoiPhuTrach || 'Phòng Mẫu',
      mucUuTien: validPriority,
    });
  });

  if (errors.length > 0) {
    return { valid: false, rows: [], errors };
  }

  return { valid: true, rows: parsed, errors: [] };
}
