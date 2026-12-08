import { PrepRequest } from '../types/khungban';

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
  usedHistoricalPreview?: boolean;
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

export async function exportScheduleToExcel(requests: PrepRequest[], filename = 'Inkava_ScreenOps_KeHoachCanhKhung.xlsx') {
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
    'Máy in': sanitizeExcelCell(r.machine),
    'Group size': sanitizeExcelCell(r.groupSize),
    'Màu / Lớp in cần canh': sanitizeExcelCell(r.selectedLayers.join(', ')),
    'Số khung': r.framesCount,
    'Ngày lên máy': r.productionDate,
    'Ngày cần khung': r.neededDate,
    'Ngày canh dự kiến': r.plannedDate ?? 'Chưa xếp',
    'Ca dự kiến': r.plannedShift ? shiftMap[r.plannedShift] : '-',
    'Trạng thái': statusMap[r.status],
    'Ghi chú': sanitizeExcelCell(r.note ?? ''),
    'Người gửi': sanitizeExcelCell(r.createdBy),
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'KeHoachCanhKhung');
  XLSX.writeFile(workbook, filename);
}

export async function downloadSampleTemplateExcel() {
  const XLSX = await import('xlsx');
  const templateRows = [
    {
      'Mã mẫu': 'SM-2612-10',
      'Khách hàng': 'Decathlon',
      'Hình in': 'FR01 (Mặt trước)',
      'Group size': 'GS2 (L)',
      'Số màu': 4,
      'Ngày cần mẫu': '2026-12-10',
      'Người phụ trách': 'Phòng mẫu',
      'Mức ưu tiên': 'CAO',
    },
    {
      'Mã mẫu': 'SM-2612-11',
      'Khách hàng': 'Arena',
      'Hình in': 'BK02 (Lưng)',
      'Group size': 'GS1 (M)',
      'Số màu': 3,
      'Ngày cần mẫu': '2026-12-11',
      'Người phụ trách': 'Phòng mẫu',
      'Mức ưu tiên': 'TRUNG_BINH',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(templateRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'KeHoachMau');
  XLSX.writeFile(wb, 'Mau_Upload_KeHoachMau_INK-P2.xlsx');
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

function parseFlexibleDate(val: unknown, fallbackDate = '2026-12-09'): { date: string; isUrgentSupport: boolean } {
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return { date: `${yyyy}-${mm}-${dd}`, isUrgentSupport: false };
    }
  }
  const s = String(val ?? '').trim();
  if (!s) return { date: fallbackDate, isUrgentSupport: false };
  const norm = normalizeHeaderKey(s);
  if (norm.includes('HO TRO') || norm.includes('GAP') || norm.includes('KHAN')) {
    return { date: fallbackDate, isUrgentSupport: true };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { date: s, isUrgentSupport: false };
  }
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const first = parseInt(dmy[1], 10);
    const second = parseInt(dmy[2], 10);
    let year = parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    if (year < 2020 || year > 2035) year = 2026;
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        isUrgentSupport: false,
      };
    }
  }
  return { date: fallbackDate, isUrgentSupport: false };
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

  type ParsedLine = ReturnType<typeof buildRowEntry>;
  const allValidLines: ParsedLine[] = [];
  const pendingLines: ParsedLine[] = [];
  let skippedCompleted = 0;

  let lastRef = '';
  let lastCustomer = '';
  let lastDateRaw: unknown = '';
  let lastTech = '';

  for (const raw of safeRows) {
    const line = buildRowEntry(raw);
    if (!line.ref && !line.khachHang && !line.film && !line.soKhungRaw) continue;

    // Fill down merged cells if needed
    const ref = line.ref || lastRef;
    const khachHang = line.khachHang || lastCustomer;
    const ngayCanRaw = line.ngayCanRaw || lastDateRaw;
    const congNghe = line.congNghe || lastTech || 'BÀN';

    if (line.ref) lastRef = line.ref;
    if (line.khachHang) lastCustomer = line.khachHang;
    if (line.ngayCanRaw) lastDateRaw = line.ngayCanRaw;
    if (line.congNghe) lastTech = line.congNghe;

    const numFrames = Number(String(line.soKhungRaw ?? '').trim());
    const validFrames = Number.isFinite(numFrames) && numFrames > 0 ? Math.max(1, Math.round(numFrames)) : 1;

    const normalizedLine: ParsedLine = {
      ...line,
      ref,
      khachHang: khachHang || 'Khách mẫu',
      ngayCanRaw,
      congNghe,
      soKhungRaw: validFrames,
    };

    if (!normalizedLine.ref) continue;
    allValidLines.push(normalizedLine);

    if (normalizedLine.daHoanThanh === 'X') {
      skippedCompleted += 1;
    } else {
      pendingLines.push(normalizedLine);
    }
  }

  let usedHistoricalPreview = false;
  let linesToGroup = pendingLines;
  if (linesToGroup.length === 0 && allValidLines.length > 0) {
    // All rows in file are historical completed (X) -> preview the most recent 25 lines
    linesToGroup = allValidLines.slice(-25);
    usedHistoricalPreview = true;
  }

  // Group lines into Sample Orders by (REF + KHÁCH HÀNG + NGÀY CẦN + CÔNG NGHỆ)
  const grouped = new Map<string, SampleExcelRow>();
  for (const line of linesToGroup) {
    const { date, isUrgentSupport } = parseFlexibleDate(line.ngayCanRaw);
    const urgentByHour =
      isUrgentSupport ||
      normalizeHeaderKey(line.khungGio).includes('HO TRO') ||
      normalizeHeaderKey(line.khungGio).includes('KHAN') ||
      normalizeHeaderKey(line.note).includes('GAP') ||
      normalizeHeaderKey(line.note).includes('KHAN');

    const groupKey = `${line.ref}__${line.khachHang}__${date}__${line.congNghe}`;
    const count = Number(line.soKhungRaw) || 1;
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
        maMau: line.ref,
        khachHang: line.khachHang,
        hinhIn: line.chiTiet || line.film || 'Hình in mẫu',
        groupSize: line.chiTiet ? line.chiTiet.slice(0, 36) : 'Mẫu chuẩn',
        soMau: count,
        ngayCanMau: date,
        khungGio: line.khungGio || undefined,
        congNghe: line.congNghe || 'BÀN',
        frameDetails: expandedFrames,
        nguoiPhuTrach: line.nguoiDeNghi || 'Phòng Mẫu',
        mucUuTien: urgentByHour ? 'CAO' : 'TRUNG_BINH',
        note: notes || undefined,
      });
    }
  }

  const rows = Array.from(grouped.values());
  if (rows.length === 0) {
    return {
      valid: false,
      rows: [],
      errors: [{ row: 1, column: 'Sheet MẪU', message: 'Không tìm thấy dòng kế hoạch mẫu hợp lệ nào trong file.' }],
    };
  }

  return {
    valid: true,
    rows,
    errors: [],
    meta: {
      format: 'INKAVA_MAU',
      sheetName,
      totalRows: allValidLines.length,
      skippedCompleted,
      usedHistoricalPreview,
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
