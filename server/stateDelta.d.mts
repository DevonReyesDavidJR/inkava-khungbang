export interface StateDelta {
  set: Record<string, unknown>;
  lists: Record<string, { order: string[]; changed: unknown[] }>;
  removed: string[];
}
export function diffState(base: object, next: object): StateDelta;
export function applyStateDelta<T extends object>(base: T | null, delta: StateDelta): T | null;
