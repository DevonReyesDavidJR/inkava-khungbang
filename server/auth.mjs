import crypto from 'node:crypto';

const HASH_SALT = 'inkava-screenops-v1::';
export const MAX_FAILED_LOGINS = 5;
const LOCKOUT_STEPS_MS = [30_000, 120_000, 600_000, 1_800_000];
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const VALID_ROLES = new Set([
  'ADMIN',
  'PLANNER',
  'SX_LEAD',
  'CANH_KHUNG_LEAD',
  'SAMPLE_TEAM',
  'MANAGER',
]);

export function recordAuthFailure(store, key) {
  const prev = store.get(key) || { count: 0, strikes: 0, lockedUntil: 0 };
  const nextCount = prev.count + 1;
  if (nextCount >= MAX_FAILED_LOGINS) {
    const strikes = Math.min(prev.strikes + 1, LOCKOUT_STEPS_MS.length);
    const lockMs = LOCKOUT_STEPS_MS[strikes - 1];
    store.set(key, { count: 0, strikes, lockedUntil: Date.now() + lockMs });
    return { locked: true, waitSec: Math.ceil(lockMs / 1000) };
  }
  store.set(key, { count: nextCount, strikes: prev.strikes, lockedUntil: 0 });
  return { locked: false, waitSec: 0 };
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function legacyPasswordHash(username, rawPassword) {
  return sha256Hex(`${HASH_SALT}${String(username).trim().toLowerCase()}::${rawPassword}`);
}

// scrypt với muối riêng từng tài khoản; hash SHA-256 cũ vẫn đăng nhập được và được băm lại khi đăng nhập đúng.
export function hashPassword(_username, rawPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(String(rawPassword), salt, 32).toString('hex')}`;
}

export function verifyPassword(account, rawPassword) {
  const stored = String(account.passwordHash || '');
  if (!stored.startsWith('scrypt$')) return legacyPasswordHash(account.username, rawPassword) === stored;
  const [, salt, hex] = stored.split('$');
  const expected = Buffer.from(hex || '', 'hex');
  const actual = crypto.scryptSync(String(rawPassword), salt || '', 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function signToken(account, sessionSecret) {
  const payload = {
    sub: account.id,
    username: account.username,
    role: account.role,
    tv: Number(account.tokenVersion || 1),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token, sessionSecret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getBearerToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}
