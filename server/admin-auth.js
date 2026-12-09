// Admin auth (D18): ADMIN_PIN login -> HMAC token; ADMIN_KEY kept as a fallback. Secrets are never logged.
import crypto from 'node:crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const HANDOFF_TTL_DEFAULT_MS = 10 * 60 * 1000;
const LOCK_FAILS = 5;
const LOCK_WINDOW_MS = 10 * 60 * 1000;

const pin = () => process.env.ADMIN_PIN || '';
const key = () => process.env.ADMIN_KEY || '';
const handoffTtlMs = () => {
  const n = Number(process.env.ADMIN_HANDOFF_TTL_MS);
  return Number.isFinite(n) && n > 0 ? n : HANDOFF_TTL_DEFAULT_MS;
};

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
  handoff = null;
}

// Single-use 10-minute QR handoff code ("Przejdź na telefon"). At most one live code at a time:
// each mint replaces and invalidates the previous one. Laptop's HMAC token is unaffected.
// Only the sha256 of the code is kept, in memory. The link carries the code in the FRAGMENT (/admin#k=…), which
// browsers never send to a server, so it cannot land in an access log; the phone POSTs it in a body.
let handoff = null;
let onClaimed = null;
const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');
const matches = (code) => Boolean(handoff && typeof code === 'string' && code && safeEqual(hashCode(code), handoff.hash));

/** Called once each time a phone logs in with a code (the laptop's sheet closes itself). */
export function setHandoffListener(fn) {
  onClaimed = typeof fn === 'function' ? fn : null;
}

/** Closing the sheet kills its code. A stale sheet (code already replaced) kills nothing. */
export function cancelHandoff(code) {
  if (!matches(code)) return false;
  handoff = null;
  return true;
}

export function mintHandoff(now = Date.now()) {
  if (!adminEnabled()) return { status: 503, body: { ok: false, error: 'ADMIN_DISABLED' } };
  const code = crypto.randomBytes(18).toString('base64url');
  const expiresAt = now + handoffTtlMs();
  handoff = { hash: hashCode(code), expiresAt };
  return { status: 200, body: { ok: true, code, path: `/admin#k=${code}`, expiresAt, serverTime: now } };
}

export function consumeHandoff(code, now = Date.now()) {
  if (!adminEnabled()) return { status: 503, body: { ok: false, error: 'ADMIN_DISABLED' } };
  if (!matches(code)) {
    return { status: 401, body: { ok: false, error: 'HANDOFF_INVALID' } };
  }
  const cur = handoff;
  handoff = null; // single use: gone regardless of expiry
  if (cur.expiresAt <= now) {
    return { status: 401, body: { ok: false, error: 'HANDOFF_EXPIRED' } };
  }
  return { status: 200, body: { ok: true, ...issueToken(now) } };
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

function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(body));
}

/** Route handler. Returns true when handled. */
export function handle(req, res, urlObj) {
  const { pathname } = urlObj;
  if (pathname === '/api/admin/login') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return true;
    }
    readBody(req).then((body) => {
      if (body === null) return sendJson(res, 413, { ok: false, error: 'TOO_LARGE' });
      const r = login(String(body.pin ?? ''));
      const extra = r.body.retryAfterSec ? { 'Retry-After': String(r.body.retryAfterSec) } : {};
      sendJson(res, r.status, r.body, extra);
    });
    return true;
  }

  if (pathname === '/api/admin/handoff') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return true;
    }
    if (!isAdminRequest(req, urlObj)) {
      sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
      return true;
    }
    const r = mintHandoff();
    sendJson(res, r.status, r.body);
    return true;
  }

  if (pathname === '/api/admin/handoff/claim') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return true;
    }
    readBody(req).then((body) => {
      if (body === null) return sendJson(res, 413, { ok: false, error: 'TOO_LARGE' });
      const r = consumeHandoff(String(body.code ?? ''));
      sendJson(res, r.status, r.body);
      if (r.status === 200 && onClaimed) onClaimed();
    });
    return true;
  }

  if (pathname === '/api/admin/handoff/cancel') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return true;
    }
    if (!isAdminRequest(req, urlObj)) {
      sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
      return true;
    }
    readBody(req).then((body) => {
      if (body === null) return sendJson(res, 413, { ok: false, error: 'TOO_LARGE' });
      sendJson(res, 200, { ok: true, cancelled: cancelHandoff(String(body.code ?? '')) });
    });
    return true;
  }

  return false;
}
