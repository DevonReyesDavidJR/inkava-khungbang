import { getMachineTechnology } from '../data/seedData';
import type { DemandOrder, DisposalRequest, PrepRequest, VerifiedFrameRecord } from '../types/khungban';
import { stampIsoDate, styleKey, verifiedFrameKey } from './demandScope';
import { inStock, ticketMachine } from './stockTlkt';

export interface StockFrameRow extends VerifiedFrameRecord {
  customer: string;
  artworkCode: string;
  /** Không có khi app không còn phiếu hay lệnh nào của bộ khung này. */
  framesCount?: number;
  /** Ngày in gần nhất từ hôm nay; '' là không còn lịch in. */
  printDay: string;
  /** Mã hàng khác trong kho ghi cùng mã khung. */
  sharedWith: string[];
  /** Kế hoạch đã từ chối hủy bộ này và còn hạn giữ. */
  keptUntil?: string;
}

const ACTIVE = ['CHO_DUYET_NG', 'CHO_DUYET_OK', 'DA_DUYET_CHO_HUY'];

/** Phiếu hủy này nói về đúng bộ khung đó; phiếu cũ không ghi công nghệ thì tính mọi công nghệ. */
export const disposalCovers = (d: Pick<DisposalRequest, 'styleCode' | 'groupSize' | 'machineTech'>, v: Pick<VerifiedFrameRecord, 'styleCode' | 'groupSize' | 'machineTech'>) =>
  styleKey(d.styleCode) === styleKey(v.styleCode) && styleKey(d.groupSize) === styleKey(v.groupSize)
  && (!d.machineTech || getMachineTechnology(d.machineTech) === getMachineTechnology(v.machineTech));

/** Khung còn trong kho, chưa có phiếu hủy đang mở: hết lịch in lên trước (chụp lâu nhất trước), rồi tới mã còn lịch in (ngày xa nhất trước). */
export function stockFrameRows(
  state: { verifiedFrames?: VerifiedFrameRecord[]; disposals: DisposalRequest[]; requests: PrepRequest[]; demands: DemandOrder[] },
  printDayOf: (styleCode: string, frameCode: string) => string,
  today: string
): StockFrameRow[] {
  const info = new Map<string, { customer: string; artworkCode: string; framesCount?: number }>();
  for (const d of state.demands) for (const g of d.groupSizes) {
    const key = verifiedFrameKey(d.styleCode, d.machine, g.groupSize);
    if (key) info.set(key, { customer: d.customer, artworkCode: d.artworkCode, framesCount: g.framesRequired || undefined });
  }
  // Phiếu đã chụp có số khung thật nên ghi đè số của lệnh.
  for (const r of state.requests) {
    const key = r.status === 'DA_XONG' && !r.orderCancelled ? verifiedFrameKey(r.styleCode, ticketMachine(r), r.groupSize) : null;
    if (key) info.set(key, { customer: r.customer, artworkCode: r.artworkCode, framesCount: r.framesCount || undefined });
  }
  const stock = (state.verifiedFrames ?? []).filter(inStock);
  const stylesByCode = new Map<string, Set<string>>();
  const codeKey = (v: VerifiedFrameRecord) => `${v.machineTech}|${styleKey(v.groupSize)}`;
  // "GS<số>" chỉ là tên nhóm size, trùng nhau không có nghĩa là chung khung.
  for (const v of stock) if (!/^GS\d/.test(styleKey(v.groupSize))) stylesByCode.set(codeKey(v), (stylesByCode.get(codeKey(v)) ?? new Set()).add(v.styleCode));

  return stock
    .filter((v) => !state.disposals.some((d) => ACTIVE.includes(d.status) && disposalCovers(d, v)))
    .map((v) => {
      const kept = state.disposals.find((d) => d.status === 'TU_CHOI_GIU_KHUNG' && (d.keepUntilDate ?? '') >= today && disposalCovers(d, v));
      return {
        ...v,
        ...(info.get(v.id) ?? { customer: '', artworkCode: '' }),
        printDay: printDayOf(v.styleCode, v.groupSize),
        sharedWith: [...(stylesByCode.get(codeKey(v)) ?? [])].filter((s) => styleKey(s) !== styleKey(v.styleCode)),
        keptUntil: kept?.keepUntilDate,
      };
    })
    .sort((a, b) => Number(Boolean(a.printDay)) - Number(Boolean(b.printDay))
      || b.printDay.localeCompare(a.printDay)
      || stampIsoDate(a.verifiedAt).localeCompare(stampIsoDate(b.verifiedAt))
      || a.id.localeCompare(b.id));
}
