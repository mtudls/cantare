// REQ-transfer: one-time "move my app to another device" tokens (/m/<token>). Memory only: a restart just
// means "open the sheet again". One live token per member: minting a new one kills the previous one.
import crypto from 'node:crypto';

export const MOVE_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function createMoveTickets({ ttlMs = 10 * 60 * 1000 } = {}) {
  const byToken = new Map(); // token -> { memberId, exp }
  const byMember = new Map(); // memberId -> token

  function sweep(now) {
    for (const [t, e] of byToken) {
      if (e.exp > now) continue;
      byToken.delete(t);
      if (byMember.get(e.memberId) === t) byMember.delete(e.memberId);
    }
  }

  return {
    mint(memberId, now = Date.now()) {
      if (byToken.size > 5000) sweep(now);
      const prev = byMember.get(memberId);
      if (prev) byToken.delete(prev);
      const token = crypto.randomBytes(18).toString('base64url');
      const exp = now + ttlMs;
      byToken.set(token, { memberId, exp });
      byMember.set(memberId, token);
      return { token, expiresAt: exp };
    },
    /** Single use: the token is gone after this call whatever the outcome. */
    consume(token, now = Date.now()) {
      const e = typeof token === 'string' ? byToken.get(token) : undefined;
      if (!e) return null;
      byToken.delete(token);
      if (byMember.get(e.memberId) === token) byMember.delete(e.memberId);
      return e.exp > now ? e.memberId : null;
    },
    revokeMember(memberId) {
      const t = byMember.get(memberId);
      if (t) byToken.delete(t);
      byMember.delete(memberId);
    },
  };
}

/**
 * iPhone install claims (hotfix 0.17.8). Unlike move tokens they must outlive a deploy ("install at home, open at
 * the event"), so they live in a store the caller persists: { sha256(token): { memberId, exp } }. Only the hash is
 * kept. One live claim per member; single use.
 * @param {{ load: () => object, save: (claims: object) => void, ttlMs?: number }} opts
 */
export function createInstallClaims({ load, save, ttlMs = 7 * 24 * 60 * 60 * 1000 }) {
  const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
  const read = () => {
    const c = load();
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  };
  const prune = (claims, now) => {
    for (const [h, e] of Object.entries(claims)) if (!e || !(e.exp > now)) delete claims[h];
    return claims;
  };
  return {
    mint(memberId, now = Date.now()) {
      const claims = prune(read(), now);
      for (const [h, e] of Object.entries(claims)) if (e.memberId === memberId) delete claims[h];
      const token = crypto.randomBytes(18).toString('base64url');
      const exp = now + ttlMs;
      claims[hash(token)] = { memberId, exp };
      save(claims);
      return { token, expiresAt: exp };
    },
    /** Single use: gone after this call whatever the outcome. @returns {string|null} memberId */
    consume(token, now = Date.now()) {
      if (typeof token !== 'string' || !token) return null;
      const claims = read();
      const h = hash(token);
      const e = claims[h];
      if (!e) return null;
      delete claims[h];
      save(prune(claims, now));
      return e.exp > now ? e.memberId : null;
    },
    isLive(token, memberId, now = Date.now()) {
      const e = typeof token === 'string' && token ? read()[hash(token)] : null;
      return Boolean(e && e.memberId === memberId && e.exp > now);
    },
    expiresAt(token) {
      return read()[hash(token)]?.exp || 0;
    },
    revokeMember(memberId) {
      const claims = read();
      let changed = false;
      for (const [h, e] of Object.entries(claims)) {
        if (e.memberId === memberId) {
          delete claims[h];
          changed = true;
        }
      }
      if (changed) save(claims);
    },
  };
}
