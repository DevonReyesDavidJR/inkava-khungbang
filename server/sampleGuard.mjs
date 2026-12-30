const MAX_SAMPLE_FRAMES = 50; // như src/utils/sampleRequests.ts
const OPEN_KEYS = ['requests', 'auditLogs', 'notifications'];

const isSample = (r) => r?.type === 'MAU' || String(r?.id ?? '').startsWith('MAU-TAY-');
/** Mẫu chưa khung nào được tích. */
const isManual = (r) => String(r?.id ?? '').startsWith('MAU-TAY-');
const isUntouched = (r) =>
  r?.type === 'MAU' && r.status === 'DA_XEP' && !r.completedFrameIndices?.length;
const isValid = (r) => isUntouched(r) && Number.isInteger(r.framesCount) && r.framesCount >= 1 && r.framesCount <= MAX_SAMPLE_FRAMES;

/**
 * Tài khoản Phòng Mẫu chỉ thêm, sửa, rút được đề nghị mẫu nhập tay chưa chụp, và sửa được mẫu từ file chưa chụp; mọi dữ liệu khác giữ bản trên server.
 * Sửa thẳng next; trả về số phiếu mẫu bị trả lại.
 */
export function limitSampleTeamChanges(prevState, next, account) {
  // Admin đã cấp thêm quyền riêng, hoặc server đang trống: theo luật chung.
  if (account.role !== 'SAMPLE_TEAM' || !prevState || Object.values(account.customPermissions ?? {}).includes(true)) return 0;
  for (const key of Object.keys(next)) if (!OPEN_KEYS.includes(key)) delete next[key];
  for (const [key, value] of Object.entries(prevState)) if (!OPEN_KEYS.includes(key)) next[key] = value;
  for (const key of OPEN_KEYS) if (!Array.isArray(next[key])) next[key] = prevState[key] ?? [];

  let reverted = 0;
  const sent = new Map(next.requests.map((r) => [r?.id, r]));
  const kept = [];
  for (const old of prevState.requests ?? []) {
    const now = sent.get(old.id);
    sent.delete(old.id);
    if (JSON.stringify(now) === JSON.stringify(old)) kept.push(old);
    else if (isUntouched(old) && (now ? isValid(now) && (isManual(old) || typeof now.sampleFileKey === 'string') : isManual(old))) { if (now) kept.push(now); }
    else {
      kept.push(old);
      if (isSample(old)) reverted += 1;
    }
  }
  const added = [];
  for (const r of sent.values()) {
    if (isManual(r) && isValid(r)) added.push(r);
    else if (isSample(r)) reverted += 1;
  }
  next.requests = [...added, ...kept];
  return reverted;
}
