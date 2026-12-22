/** Ô vuông trạng thái dùng chung toàn app: xanh lá = đã chụp/đã xong, cam = chưa, xám = chưa rõ. */
export type TileStatus = 'done' | 'todo' | 'unknown';

export const STATUS_TILE_TONE: Record<TileStatus, string> = {
  done: 'bg-emerald-500',
  todo: 'bg-amber-400 ring-1 ring-inset ring-amber-600/40',
  unknown: 'bg-slate-200',
};

export function StatusTile({ status, className = '' }: { status: TileStatus; className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-[2px] align-middle ${STATUS_TILE_TONE[status]} ${className}`} />;
}
