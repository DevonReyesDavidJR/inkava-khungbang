import type { ExtraShotFrame, PrepRequest } from '../types/khungban';
import { refKey, sameTech, type ShotStatus } from './screenRoomStatus';

export interface FrameShotSummary {
  status: ShotStatus;
  planned: number;
  shot: number;
  /** Nhãn khung (selectedLayers) chưa chụp, theo thứ tự phiếu rồi vị trí. */
  missing: string[];
  extra: ExtraShotFrame[];
  dropped: string[];
}

/** Nguồn "đã chụp" duy nhất: ô tích theo mã khung trên các phiếu cùng mã hàng và công nghệ (bỏ phiếu hủy). */
export function frameShotSummary(requests: PrepRequest[], ref: string, tech: string): FrameShotSummary {
  const key = refKey(ref);
  const mine = requests.filter((r) => !r.orderCancelled && refKey(r.styleCode) === key && sameTech(r.machine, tech));
  let planned = 0;
  let shot = 0;
  const missing: string[] = [];
  const extra: ExtraShotFrame[] = [];
  const dropped: string[] = [];
  for (const r of mine) {
    planned += r.framesCount;
    const done = r.status === 'DA_XONG' ? null : new Set(r.completedFrameIndices ?? []);
    for (let i = 0; i < r.framesCount; i += 1) {
      if (!done || done.has(i)) shot += 1;
      else missing.push(r.selectedLayers[i] ?? `Khung ${i + 1}`);
    }
    extra.push(...(r.extraShotFrames ?? []));
    dropped.push(...(r.droppedShotKeys ?? []));
  }
  const status: ShotStatus = mine.length === 0 ? 'unknown' : planned > 0 && shot >= planned ? 'done' : 'missing';
  return { status, planned, shot, missing, extra, dropped };
}

export interface ShotRecord {
  styleCode: string;
  machine: string;
  groupSize: string;
  verifiedAt: string;
  verifiedBy: string;
  source: 'SHOT';
}

/** Bản ghi "đã chụp" cho Kho chứa khung: chỉ từ phiếu đã tích xong (DA_XONG), bỏ phiếu hủy. */
export function shotRecordsFromRequests(requests: PrepRequest[], at: string, by: string): ShotRecord[] {
  return requests
    .filter((r) => r.status === 'DA_XONG' && !r.orderCancelled)
    .map((r) => ({ styleCode: r.styleCode, machine: r.machine, groupSize: r.groupSize, verifiedAt: at, verifiedBy: by, source: 'SHOT' }));
}
