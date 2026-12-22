/** Ô vuông trạng thái dùng chung toàn app: xanh lá = đã chụp/đã xong, cam = chưa, xám = chưa rõ. */
type TileStatus = 'done' | 'todo' | 'unknown';

export const STATUS_TILE_TONE: Record<TileStatus, string> = {
  done: 'bg-emerald-500',
  todo: 'bg-amber-400 ring-1 ring-inset ring-amber-600/40',
  unknown: 'bg-slate-200',
};

/** Màu riêng cho loại lệnh: SX xanh dương, Mẫu tím. Không trùng màu trạng thái (đỏ/vàng/xanh lá). */
export const WORK_TYPE_TONE = {
  SAN_XUAT: { tag: 'bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-200', dot: 'bg-blue-700', barTop: 'bg-blue-500', barBottom: 'bg-blue-700' },
  MAU: { tag: 'bg-violet-50 text-violet-800 ring-1 ring-inset ring-violet-200', dot: 'bg-violet-600', barTop: 'bg-violet-400', barBottom: 'bg-violet-600' },
} as const;

export function StatusTile({ status, className = '' }: { status: TileStatus; className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-[2px] align-middle ${STATUS_TILE_TONE[status]} ${className}`} />;
}
