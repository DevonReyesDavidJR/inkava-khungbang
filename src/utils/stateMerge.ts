// Three-way merge for the shared operational state.
// base   = last snapshot known to match the server
// local  = what this browser holds now (may contain unsaved edits)
// remote = latest snapshot on the server (may contain edits by other users)
// A record changed locally wins over the remote copy; everything else follows the server.

const KEYED = ['demands', 'requests', 'disposals', 'shortageAlerts', 'notifications', 'auditLogs'] as const;

export const MAX_AUDIT_LOGS = 1000;
export const MAX_NOTIFICATIONS = 300;

type Rec = { id: string };
type Loose = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function mergeById<T extends Rec>(base: T[] = [], local: T[] = [], remote: T[] = []): T[] {
  const baseMap = new Map(base.map((x) => [x.id, x]));
  const localMap = new Map(local.map((x) => [x.id, x]));
  const remoteIds = new Set(remote.map((x) => x.id));

  const merged: T[] = [];
  for (const r of remote) {
    const b = baseMap.get(r.id);
    const l = localMap.get(r.id);
    if (!l) {
      // Deleted locally: honour it unless someone else changed the record meanwhile.
      if (b && same(b, r)) continue;
      merged.push(r);
    } else if (!b || !same(l, b)) {
      merged.push(l);
    } else {
      merged.push(r);
    }
  }
  const added = local.filter((l) => !remoteIds.has(l.id) && (!baseMap.has(l.id) || !same(l, baseMap.get(l.id))));
  return [...added, ...merged];
}

export function mergeStates<S extends object>(base: S | null, local: S, remote: S): S {
  if (!base) return remote;
  const b = base as unknown as Loose;
  const l = local as unknown as Loose;
  const r = remote as unknown as Loose;
  const out: Loose = { ...r };

  for (const key of Object.keys({ ...r, ...l })) {
    if ((KEYED as readonly string[]).includes(key)) {
      out[key] = mergeById(
        (b[key] as Rec[]) ?? [],
        (l[key] as Rec[]) ?? [],
        (r[key] as Rec[]) ?? []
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
