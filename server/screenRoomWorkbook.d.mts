import type { ScreenRoomPlanRow } from '../src/types/khungban';

export const SCREEN_ROOM_SHEETS: readonly ['NANG-LUC-CHUP-BANG', 'CANG_THEO_MA_HANG'];
export const SCREEN_ROOM_SHOT_MIN_DATE: string;
export const MAX_SCREEN_ROOM_ROWS: number;
export function normalizeHeaderKey(key: string): string;
export function parseFlexibleDate(val: unknown): string;
export function parseScreenRoomWorkbookData(
  XLSX: typeof import('xlsx'),
  data: ArrayBuffer | Uint8Array,
  type?: 'array' | 'buffer'
): ScreenRoomPlanRow[];
