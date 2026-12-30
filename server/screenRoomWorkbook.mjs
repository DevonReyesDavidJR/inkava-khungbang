// Bộ đọc workbook Phòng Bảng dùng chung cho server và trình duyệt.
// Quy ước: ô Mã hàng hoặc Ngày chụp tô xanh lá = đã chụp; mọi màu khác = chưa chụp.
export const SCREEN_ROOM_SHEET = 'NANG-LUC-CHUP-BANG';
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


/** Ô ghi hai ngày không có năm ("28/12 + 29/12"): lấy ngày sau, năm nào gần ngày của dòng trên nhất. */
function parseDayPair(val, near) {
  const m = String(val ?? '').trim().match(/^\d{1,2}\/\d{1,2}\s*[+,&]\s*(\d{1,2})\/(\d{1,2})$/);
  if (!m || !near) return '';
  const year = Number(near.slice(0, 4));
  const gap = (date) => Math.abs(Date.parse(date) - Date.parse(near));
  return [year - 1, year, year + 1].map((y) => parseFlexibleDate(`${m[1]}/${m[2]}/${y}`)).filter(Boolean).sort((a, b) => gap(a) - gap(b))[0] ?? '';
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
    sheets: [SCREEN_ROOM_SHEET],
    cellStyles: true,
    cellFormula: false,
    cellHTML: false,
    sheetRows: MAX_SCREEN_ROOM_ROWS + 1,
  });
  const rows = [];
  const sheet = workbook.Sheets[SCREEN_ROOM_SHEET];
  if (!sheet?.['!ref']) throw new Error(`Thiếu sheet ${SCREEN_ROOM_SHEET} trong workbook Phòng Bảng.`);
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const header = new Map();
  const cell = (r, c) => sheet[XLSX.utils.encode_cell({ r, c })];
  for (let c = 0; c <= Math.min(range.e.c, 63); c += 1) {
    const raw = normalizeHeaderKey(String(cell(0, c)?.v ?? '')).replace(/\s*([_/])\s*/g, '$1');
    // Phòng Bảng hay đổi phần sau: "GROUP SIZE/SIZE", "GROUP SIZE / CHI TIẾT".
    const label = raw.startsWith('GROUP SIZE') ? 'GROUP SIZE' : raw;
    if (label && !header.has(label)) header.set(label, c);
  }
  for (const label of ['MA HANG', 'KHACH HANG', 'CONG NGHE', 'SO KHUNG', 'NGAY CHUP', 'NGAY CAN']) {
    if (!header.has(label)) throw new Error(`Sheet ${SCREEN_ROOM_SHEET} thiếu cột ${label}.`);
  }
  const fullRange = sheet['!fullref'];
  if (range.e.r > MAX_SCREEN_ROOM_ROWS || (fullRange && XLSX.utils.decode_range(fullRange).e.r > MAX_SCREEN_ROOM_ROWS && range.e.r === MAX_SCREEN_ROOM_ROWS)) {
    throw new Error(`Sheet ${SCREEN_ROOM_SHEET} vượt giới hạn ${MAX_SCREEN_ROOM_ROWS.toLocaleString('vi-VN')} dòng.`);
  }
  let lastDate = '';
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
    const isGreenShot = isGreenFillCell(getCell('MA HANG')) || isGreenFillCell(getCell('NGAY CHUP'));
    const rowDate = parseDayPair(getCell('NGAY CHUP')?.v, lastDate) || date('NGAY CHUP');
    if (isCalendarDate(rowDate)) lastDate = rowDate;
    // Bỏ các dòng trước 01/04/2026: khung cũ đa số đã hủy, tránh nhận nhầm.
    if (/^\d{4}-\d{2}-\d{2}$/.test(rowDate) && rowDate < SCREEN_ROOM_SHOT_MIN_DATE) continue;
    rows.push({
      sheet: SCREEN_ROOM_SHEET,
      row: r + 1,
      ref,
      customer: text('KHACH HANG'),
      technology: text('CONG NGHE'),
      season: text('MUA_MA CODE'),
      color: text('MAU VAI'),
      po: text('PO'),
      groupSize: text('GROUP SIZE'),
      frames: text('SO KHUNG'),
      detail: text('CHI TIET'),
      date: rowDate,
      neededDate: date('NGAY CAN'),
      shotDate: isGreenShot ? rowDate : '',
      status: text('FILE MEM') || (isGreenShot ? 'Đã chụp (tích xanh)' : ''),
      shotCompleted: isGreenShot || undefined,
      note: text('NOTE') || undefined,
      team: text('TO SX') || undefined,
      priority: text('TT UU TIEN') || undefined,
    });
  }
  if (rows.length === 0) throw new Error('Workbook Phòng Bảng không có dòng mã hàng để đối chiếu.');
  return rows;
}
