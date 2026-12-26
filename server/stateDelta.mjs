// Chỉ gửi phần thay đổi của dữ liệu chung thay vì cả khối. Trình duyệt dùng diffState, server dùng applyStateDelta.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (item) => item?.id ?? item?.date;

/** Danh sách mà mọi dòng có khóa riêng (id, hoặc date với `days`); không thì trả null để gửi nguyên danh sách. */
function indexByKey(list) {
  if (!Array.isArray(list)) return null;
  const map = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (typeof key !== 'string' || map.has(key)) return null;
    map.set(key, item);
  }
  return map;
}

export function diffState(base, next) {
  const delta = { set: {}, lists: {}, removed: Object.keys(base).filter((key) => next[key] === undefined) };
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined || same(base[key], value)) continue;
    const before = indexByKey(base[key]);
    const after = before && indexByKey(value);
    if (after) {
      delta.lists[key] = { order: [...after.keys()], changed: value.filter((item) => !same(before.get(keyOf(item)), item)) };
    } else {
      delta.set[key] = value;
    }
  }
  return delta;
}

/** Trả null nếu phần thay đổi không khớp dữ liệu đang có: bên gửi phải gửi lại cả khối. */
export function applyStateDelta(base, delta) {
  if (!base || !delta || typeof delta !== 'object') return null;
  const out = { ...base, ...delta.set };
  for (const key of delta.removed ?? []) delete out[key];
  for (const [key, list] of Object.entries(delta.lists ?? {})) {
    const items = indexByKey(base[key]);
    if (!items || !Array.isArray(list?.order) || !Array.isArray(list.changed)) return null;
    for (const item of list.changed) items.set(keyOf(item), item);
    if (!list.order.every((id) => items.has(id))) return null;
    out[key] = list.order.map((id) => items.get(id));
  }
  return out;
}
