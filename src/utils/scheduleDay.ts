/** Ngày Kế hoạch chụp mở ra: ngày trên link nếu có trên dải, không thì hôm nay; hôm nay không có trên dải thì cả tuần. */
export function initialScheduleDay(param: string | null, weekDates: string[], today: string): string {
  if (param === 'WEEK') return 'WEEK';
  if (param && weekDates.includes(param)) return param;
  return weekDates.includes(today) ? today : 'WEEK';
}
