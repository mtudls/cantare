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
    /** Is this token still unused, unexpired and this member's? (Does not consume it.) */
    isLive(token, memberId, now = Date.now()) {
      const e = typeof token === 'string' ? byToken.get(token) : undefined;
      return Boolean(e && e.memberId === memberId && e.exp > now);
    },
    expiresAt(token) {
      return byToken.get(token)?.exp || 0;
    },
    revokeMember(memberId) {
      const t = byMember.get(memberId);
      if (t) byToken.delete(t);
      byMember.delete(memberId);
    },
  };
}
