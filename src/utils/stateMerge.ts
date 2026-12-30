// Three-way merge for the shared operational state.
// base   = last snapshot known to match the server
// local  = what this browser holds now (may contain unsaved edits)
// remote = latest snapshot on the server (may contain edits by other users)
// A record changed locally wins over the remote copy; everything else follows the server.

const KEYED = ['demands', 'requests', 'disposals', 'shortageAlerts', 'notifications', 'auditLogs', 'registerFrames', 'verifiedFrames', 'extraShotConfirms', 'offPlanNotes', 'errorReports', 'supportRequests'] as const;

export const MAX_AUDIT_LOGS = 1000;
export const MAX_NOTIFICATIONS = 300;

type Rec = { id: string };
type Loose = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Dữ liệu cũ có thể có hai bản ghi cùng id (id ngẫu nhiên kiểu cũ). Bản gặp sau được đổi id theo thứ tự xuất hiện,
 * nên mọi trình duyệt đổi giống nhau và gộp theo id không làm mất hay nhân đôi bản ghi.
 */
function dedupeRecordIds<S extends object>(state: S): S {
  let out: Loose | null = null;
  for (const key of KEYED) {
    const list = (state as unknown as Loose)[key];
    if (!Array.isArray(list)) continue;
    const seen = new Map<string, number>();
    let changed = false;
    const fixed = (list as Rec[]).map((rec) => {
      const n = (seen.get(rec.id) ?? 0) + 1;
      seen.set(rec.id, n);
      if (n === 1) return rec;
      changed = true;
      return { ...rec, id: `${rec.id}~${n}` };
    });
    if (changed) (out ??= { ...(state as unknown as Loose) })[key] = fixed;
  }
  return (out ?? state) as S;
}

const ticksOf = (rec: Loose) => (Array.isArray(rec.completedFrameIndices) ? (rec.completedFrameIndices as number[]) : []);
const hasShots = (rec: object) => ticksOf(rec as Loose).length > 0 || (rec as Loose).status === 'DA_XONG';

/**
 * Hai người cùng tích một phiếu: giữ khung cả hai tích, bỏ khung một trong hai bỏ tích. Phiếu một bên đã đóng thì lấy đủ khung của bên đó.
 * shortcut: danh sách khung của hai bên khác nhau (API vừa đổi bộ khung) thì vẫn lấy bản máy này, làm theo khóa khung nếu gặp thật.
 */
function mergeTicks(b: Loose, l: Loose, r: Loose, status: unknown): unknown {
  if (status === 'DA_XONG') return (l.status === 'DA_XONG' ? l : r).completedFrameIndices;
  if (![l, r].every((side) => same(side.frameApprovalKeys, b.frameApprovalKeys) && side.framesCount === b.framesCount)) return l.completedFrameIndices;
  const [was, mine, theirs] = [b, l, r].map((side) => new Set(ticksOf(side)));
  return [...new Set([...mine, ...theirs])].filter((i) => (mine.has(i) && theirs.has(i)) || !was.has(i)).sort((x, y) => x - y);
}

function mergeFields<T extends object>(base: T, local: T, remote: T): T {
  const b = base as unknown as Loose;
  const l = local as unknown as Loose;
  const out: Loose = { ...(remote as unknown as Loose) };
  for (const key of new Set([...Object.keys(l), ...Object.keys(b)])) {
    if (same(l[key], b[key])) continue;
    if (key in l) out[key] = l[key];
    else delete out[key];
  }
  const r = remote as unknown as Loose;
  if (!same(l.completedFrameIndices, b.completedFrameIndices) && !same(r.completedFrameIndices, b.completedFrameIndices)) {
    out.completedFrameIndices = mergeTicks(b, l, r, out.status);
  }
  return out as unknown as T;
}

function mergeByKey<T extends object>(
  base: T[] = [],
  local: T[] = [],
  remote: T[] = [],
  keyOf: (item: T) => string
): T[] {
  const baseMap = new Map(base.map((x) => [keyOf(x), x]));
  const localMap = new Map(local.map((x) => [keyOf(x), x]));
  const remoteKeys = new Set(remote.map(keyOf));

  const merged: T[] = [];
  for (const r of remote) {
    const k = keyOf(r);
    const b = baseMap.get(k);
    const l = localMap.get(k);
    if (!l) {
      // Deleted locally: honour it unless someone else changed the record meanwhile.
      if (b && same(b, r)) continue;
      merged.push(r);
    } else if (!b && hasShots(r) && !hasShots(l)) {
      // Hai máy cùng tạo phiếu này từ API, máy kia đã tích: bản mới tạo ở đây không được xóa tích.
      merged.push(r);
    } else if (!b || same(r, b)) {
      merged.push(l);
    } else if (!same(l, b)) {
      // Cả hai bên cùng sửa bản ghi: gộp theo từng trường, trường nào máy này đã sửa thì giữ, còn lại theo server.
      merged.push(mergeFields(b, l, r));
    } else {
      merged.push(r);
    }
  }
  const added = local.filter((l) => {
    const k = keyOf(l);
    return !remoteKeys.has(k) && (!baseMap.has(k) || !same(l, baseMap.get(k)));
  });
  return [...added, ...merged];
}

export function mergeStates<S extends object>(base: S | null, local: S, remote: S): S {
  if (!base) return dedupeRecordIds(remote);
  const b = dedupeRecordIds(base) as unknown as Loose;
  const l = dedupeRecordIds(local) as unknown as Loose;
  const r = dedupeRecordIds(remote) as unknown as Loose;
  const out: Loose = { ...r };

  for (const key of Object.keys({ ...r, ...l })) {
    if ((KEYED as readonly string[]).includes(key)) {
      out[key] = mergeByKey(
        (b[key] as Rec[]) ?? [],
        (l[key] as Rec[]) ?? [],
        (r[key] as Rec[]) ?? [],
        (item) => item.id
      );
    } else if (key === 'days' && Array.isArray(l[key]) && Array.isArray(r[key])) {
      out[key] = mergeByKey(
        (b[key] as Array<{ date: string }>) ?? [],
        (l[key] as Array<{ date: string }>) ?? [],
        (r[key] as Array<{ date: string }>) ?? [],
        (item) => item.date
      );
    } else if (!same(l[key], b[key])) {
      out[key] = l[key];
    }
  }

  if (Array.isArray(out.auditLogs)) out.auditLogs = (out.auditLogs as Rec[]).slice(0, MAX_AUDIT_LOGS);
  if (Array.isArray(out.notifications)) out.notifications = (out.notifications as Rec[]).slice(0, MAX_NOTIFICATIONS);
  return out as unknown as S;
}

// Unique record id that keeps the readable "PREFIX-" form used across the UI.
// time (ms) + per-session counter + 2 random chars: unique within a tab, and across users in practice.
let idSeq = 0;
export function newRecordId(prefix: string): string {
  idSeq = (idSeq + 1) % 1296;
  const time = Date.now().toString(36).toUpperCase();
  const seq = idSeq.toString(36).toUpperCase().padStart(2, '0');
  const rand = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0');
  return `${prefix}-${time}${seq}${rand}`;
}
