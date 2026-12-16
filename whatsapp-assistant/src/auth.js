import crypto from 'node:crypto';

const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const loginAttempts = new Map();

const encode = (value) => Buffer.from(value).toString('base64url');
const decode = (value) => Buffer.from(value, 'base64url').toString('utf8');

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createPasswordHash(password) {
  if (!password) throw new Error('password_required');
  const salt = crypto.randomBytes(16);
  const N = 16_384;
  const r = 8;
  const p = 1;
  const derived = crypto.scryptSync(password, salt, 64, { N, r, p, maxmem: 32 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${encode(salt)}$${encode(derived)}`;
}

function verifyPassword(password, storedHash, plainPassword = '') {
  if (!password) return false;
  if (storedHash?.startsWith('scrypt$')) {
    const [, nValue, rValue, pValue, saltValue, digestValue] = storedHash.split('$');
    const N = Number(nValue);
    const r = Number(rValue);
    const p = Number(pValue);
    if (!N || !r || !p || !saltValue || !digestValue) return false;
    try {
      const expected = Buffer.from(digestValue, 'base64url');
      const actual = crypto.scryptSync(password, Buffer.from(saltValue, 'base64url'), expected.length, { N, r, p, maxmem: 32 * 1024 * 1024 });
      return safeEqual(actual, expected);
    } catch {
      return false;
    }
  }
  return Boolean(plainPassword) && safeEqual(password, plainPassword);
}

export function getAuthMode(config) {
  return config.adminUsername && (config.adminPasswordHash || config.adminPassword) && config.authSessionSecret ? 'credentials' : 'legacy_token';
}

function sessionSignature(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSessionValue(config, username) {
  const payload = encode(JSON.stringify({ sub: username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }));
  return `${payload}.${sessionSignature(payload, config.authSessionSecret)}`;
}

export function verifySessionValue(config, value) {
  if (getAuthMode(config) !== 'credentials' || !value) return null;
  const [payload, signature] = String(value).split('.');
  if (!payload || !signature || !safeEqual(signature, sessionSignature(payload, config.authSessionSecret))) return null;
  try {
    const session = JSON.parse(decode(payload));
    if (!session.sub || !Number.isFinite(session.exp) || session.exp < Math.floor(Date.now() / 1000)) return null;
    return { username: session.sub };
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  return Object.fromEntries(String(header).split(';').map((part) => part.trim().split('='))
    .filter(([name, value]) => name && value)
    .map(([name, ...value]) => [name, value.join('=')]));
}

export function authenticateRequest(req, config) {
  if (getAuthMode(config) === 'credentials') {
    const session = verifySessionValue(config, parseCookies(req.headers.cookie || '')[config.authCookieName]);
    return session ? { mode: 'credentials', username: session.username } : null;
  }
  if (config.allowLegacyAdminToken && config.adminToken && (req.headers.authorization === `Bearer ${config.adminToken}` || req.headers['x-admin-token'] === config.adminToken)) {
    return { mode: 'legacy_token', username: 'legacy-admin' };
  }
  return null;
}

export function checkLoginAttempt(ip) {
  const now = Date.now();
  const current = loginAttempts.get(ip);
  if (!current || now - current.startedAt > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { startedAt: now, failures: 0 });
    return true;
  }
  return current.failures < MAX_LOGIN_ATTEMPTS;
}

export function recordLoginFailure(ip) {
  const current = loginAttempts.get(ip) || { startedAt: Date.now(), failures: 0 };
  current.failures += 1;
  loginAttempts.set(ip, current);
}

export function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

export function verifyLogin(config, username, password) {
  return getAuthMode(config) === 'credentials'
    && safeEqual(username, config.adminUsername)
    && verifyPassword(password, config.adminPasswordHash, config.adminPassword);
}

export function sessionCookie(config, value = '', clear = false, secure = false) {
  const parts = [`${config.authCookieName}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  parts.push(clear ? 'Max-Age=0' : `Max-Age=${SESSION_TTL_SECONDS}`);
  return parts.join('; ');
}
