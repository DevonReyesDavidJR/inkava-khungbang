// Bộ đọc workbook Phòng Bảng dùng chung cho server và trình duyệt.
// Quy ước: ô Mã hàng hoặc Ngày chụp tô xanh lá = đã chụp; mọi màu khác = chưa chụp.
export const SCREEN_ROOM_SHEETS = ['NANG-LUC-CHUP-BANG', 'CANG_THEO_MA_HANG'];
export const SCREEN_ROOM_SHOT_MIN_DATE = '2026-04-01';
export const MAX_SCREEN_ROOM_ROWS = 15000;

export function normalizeHeaderKey(key) {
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

function isCalendarDate(date) {
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

export function parseFlexibleDate(val) {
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


function isGreenFillCell(cell) {
  const style = cell?.s;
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

export function parseScreenRoomWorkbookData(XLSX, data, type = 'array') {
  const workbook = XLSX.read(data, {
    type,
    sheets: SCREEN_ROOM_SHEETS,
    cellStyles: true,
    cellFormula: false,
    cellHTML: false,
    sheetRows: MAX_SCREEN_ROOM_ROWS + 1,
  });
  const rows = [];
  for (const name of SCREEN_ROOM_SHEETS) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) throw new Error(`Thiếu sheet ${name} trong workbook Phòng Bảng.`);
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const header = new Map();
    const cell = (r, c) => sheet[XLSX.utils.encode_cell({ r, c })];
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
    if (range.e.r > MAX_SCREEN_ROOM_ROWS || (fullRange && XLSX.utils.decode_range(fullRange).e.r > MAX_SCREEN_ROOM_ROWS && range.e.r === MAX_SCREEN_ROOM_ROWS)) {
      throw new Error(`Sheet ${name} vượt giới hạn ${MAX_SCREEN_ROOM_ROWS.toLocaleString('vi-VN')} dòng.`);
    }
    for (let r = 1; r <= range.e.r; r += 1) {
      const getCell = (label) => {
        const col = header.get(label);
        return col === undefined ? undefined : cell(r, col);
      };
      const text = (label) => {
        const value = getCell(label);
        return value?.t === 'e' ? '' : String(value?.w ?? value?.v ?? '').trim();
      };
      const date = (label) => {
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
