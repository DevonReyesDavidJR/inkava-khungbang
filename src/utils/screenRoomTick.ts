import { addIsoDays } from '../data/seedData';
import { kehoachFrameColors } from '../services/kehoachApi';
import type { PrepRequest, ScreenRoomPlanRow } from '../types/khungban';
import { colorShotFromPlan, screenRowsForRef } from './screenRoomStatus';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Phiếu có khung ghi màu (mỗi màu một TLKT): màu nào trong file Phòng Bảng đã tô xanh đủ các dòng
 * (đúng mã hoặc mã rút gọn cùng khách, cùng công nghệ, nhóm size nằm trong nhóm size của phiếu) thì tích các khung của màu đó.
 * Chỉ tính dòng chụp trong 30 ngày trước ngày lên máy của màu (và không trước mốc cutoff), vì bản cũ có thể đã hủy.
 * Trả null nếu phiếu không có khung ghi màu (dùng cách đối chiếu theo mã).
 */
export function tickRequestByScreenColors(
  req: PrepRequest,
  rowsByRef: Map<string, ScreenRoomPlanRow[]>,
  cutoffIso: string,
  stamp: string
): { req: PrepRequest; changed: boolean; greenColors: string[] } | null {
  if (req.screenTickManual) return { req, changed: false, greenColors: [] };
  if (req.selectedLayers.length !== req.framesCount) return null;
  const frameColors = req.selectedLayers.map(kehoachFrameColors);
  if (!frameColors.some(Boolean)) return null;
  const refRows = screenRowsForRef(rowsByRef, req.styleCode, req.customer.split(' · ')[0]) ?? [];
  const greenByColor = new Map<string, boolean>();
  const isGreen = (color: string) => {
    if (!greenByColor.has(color)) {
      const day = req.kehoachColorDays?.[color] ?? req.neededDate;
      const windowStart = ISO.test(day) ? addIsoDays(day, -30) : cutoffIso;
      const lower = windowStart > cutoffIso ? windowStart : cutoffIso;
      // Dòng chưa có ngày (chưa chụp) vẫn xét để biết màu còn thiếu; dòng có ngày chỉ lấy trong khoảng gần.
      const recent = refRows.filter((row) => (ISO.test(row.date) ? row.date >= lower : !row.shotCompleted));
      greenByColor.set(color, colorShotFromPlan(recent, req.machine, color, req.nhomSize ?? []).status === 'done');
    }
    return greenByColor.get(color)!;
  };
  const before = new Set(req.completedFrameIndices ?? []);
  const after = new Set(before);
  frameColors.forEach((colors, idx) => {
    if (colors && colors.every(isGreen)) after.add(idx);
  });
  const greenColors = Array.from(greenByColor.entries()).filter(([, v]) => v).map(([c]) => c);
  if (after.size === before.size) return { req, changed: false, greenColors };
  const indices = Array.from(after).sort((x, y) => x - y);
  if (indices.length >= req.framesCount) {
    return {
      changed: true,
      greenColors,
      req: {
        ...req,
        status: 'DA_XONG',
        completedFrameIndices: indices,
        partialNote: undefined,
        completedAt: stamp,
        completedBy: `Phòng Bảng (tô xanh màu ${greenColors.join(', ')} trong file)`,
      },
    };
  }
  return {
    changed: true,
    greenColors,
    req: { ...req, completedFrameIndices: indices, partialNote: `Đã chụp theo file Phòng Bảng: màu ${greenColors.join(', ')}`, partialUpdatedAt: stamp },
  };
}
