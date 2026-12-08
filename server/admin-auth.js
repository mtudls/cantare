// Admin auth (D18): ADMIN_PIN login -> HMAC token; ADMIN_KEY kept as a fallback. Secrets are never logged.
import crypto from 'node:crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const LOCK_FAILS = 5;
const LOCK_WINDOW_MS = 10 * 60 * 1000;

const pin = () => process.env.ADMIN_PIN || '';
const key = () => process.env.ADMIN_KEY || '';

export function adminEnabled() {
  return Boolean(pin() || key());
}

// Derived from the secrets: tokens survive restarts and die when the PIN/key changes.
function hmacKey() {
  return crypto.createHash('sha256').update(`cantare-admin\0${pin()}\0${key()}`).digest();
}

function safeEqual(a, b) {
  if (!a || !b) return false;
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** PIN or ADMIN_KEY. Used ONLY by login(), which enforces the lockout. */
function matchesLoginSecret(s) {
  if (typeof s !== 'string' || !s) return false;
  const p = safeEqual(s, pin());
  const k = safeEqual(s, key());
  return Boolean((pin() && p) || (key() && k));
}

/** ADMIN_KEY only (long script key). The PIN is never accepted outside POST /api/admin/login. */
export function matchesKey(s) {
  return Boolean(key() && typeof s === 'string' && s && safeEqual(s, key()));
}

export function issueToken(now = Date.now()) {
  const exp = String(now + TOKEN_TTL_MS);
  const sig = crypto.createHmac('sha256', hmacKey()).update(exp).digest('base64url');
  return { token: `${exp}.${sig}`, expiresAt: Number(exp) };
}

export function verifyToken(token, now = Date.now()) {
  if (!adminEnabled() || typeof token !== 'string') return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  const want = crypto.createHmac('sha256', hmacKey()).update(exp).digest('base64url');
  return safeEqual(sig, want);
}

// Global failure counter (no IP stored).
let failures = [];
export function lockRemainingMs(now = Date.now()) {
  failures = failures.filter((t) => now - t < LOCK_WINDOW_MS);
  if (failures.length < LOCK_FAILS) return 0;
  return LOCK_WINDOW_MS - (now - failures[failures.length - LOCK_FAILS]);
}
export function _resetLockForTests() {
  failures = [];
}

/** @returns {{status:number, body:object}} */
export function login(secret, now = Date.now()) {
  if (!adminEnabled()) return { status: 503, body: { ok: false, error: 'ADMIN_DISABLED' } };
  const locked = lockRemainingMs(now);
  if (locked > 0) return { status: 429, body: { ok: false, error: 'LOCKED', retryAfterSec: Math.ceil(locked / 1000) } };
  if (!matchesLoginSecret(secret)) {
    failures.push(now);
    return { status: 401, body: { ok: false, error: 'BAD_PIN' } };
  }
  failures = [];
  return { status: 200, body: { ok: true, ...issueToken(now) } };
}

/** HTTP: x-admin-token (from login), or x-admin-key / ?key= matching ADMIN_KEY (never the PIN). */
export function isAdminRequest(req, urlObj) {
  if (verifyToken(req.headers['x-admin-token'])) return true;
  return matchesKey(req.headers['x-admin-key']) || matchesKey(urlObj?.searchParams?.get('key') || '');
}

/** WS admin_subscribe payload: {adminToken} or {adminKey}. */
export function isAdminMessage(msg) {
  return verifyToken(msg?.adminToken || msg?.token) || matchesKey(msg?.adminKey);
}

function readBody(req, max = 4096) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size <= max) chunks.push(c); // oversize: keep draining, answer 413 on end
    });
    req.on('end', () => {
      if (size > max) return resolve(null);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

/** Route handler. Returns true when handled. */
export function handle(req, res, urlObj) {
  if (urlObj.pathname !== '/api/admin/login') return false;
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' });
    res.end();
    return true;
  }
  readBody(req).then((body) => {
    if (body === null) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"ok":false,"error":"TOO_LARGE"}');
      return;
    }
    const r = login(String(body.pin ?? ''));
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (r.body.retryAfterSec) headers['Retry-After'] = String(r.body.retryAfterSec);
    res.writeHead(r.status, headers);
    res.end(JSON.stringify(r.body));
  });
  return true;
}
