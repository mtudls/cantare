// Conductor hand-off tickets (D8). Memory only: a restart just invalidates open QR codes.
import crypto from 'node:crypto';

export const BORROW_TTL_MS = 120 * 1000;
export const OWNER_TTL_MS = 10 * 60 * 1000;

export function createTickets() {
  /** @type {Map<string,{kind:'owner'|'borrow', issuerId:string, expiresAt:number, epoch:number}>} */
  const tickets = new Map();

  function sweep(now) {
    for (const [t, e] of tickets) if (e.expiresAt <= now) tickets.delete(t);
  }

  return {
    /** @param {'owner'|'borrow'} kind */
    mint(kind, issuerId, epoch, now = Date.now()) {
      sweep(now);
      // One open borrow ticket at a time: a new one replaces the old.
      if (kind === 'borrow') for (const [t, e] of tickets) if (e.kind === 'borrow') tickets.delete(t);
      const ticket = crypto.randomBytes(12).toString('base64url');
      const expiresAt = now + (kind === 'owner' ? OWNER_TTL_MS : BORROW_TTL_MS);
      tickets.set(ticket, { kind, issuerId, expiresAt, epoch });
      return { ticket, expiresAt };
    },
    peek(ticket, now = Date.now()) {
      if (typeof ticket !== 'string') return null;
      const e = tickets.get(ticket);
      if (!e) return null;
      if (e.expiresAt <= now) {
        tickets.delete(ticket);
        return null;
      }
      return e;
    },
    /** Single use. */
    consume(ticket, now = Date.now()) {
      const e = this.peek(ticket, now);
      if (e) tickets.delete(ticket);
      return e;
    },
    /** Drop open borrow tickets (on reclaim). */
    revokeBorrow() {
      for (const [t, e] of tickets) if (e.kind === 'borrow') tickets.delete(t);
    },
    /** Drop every open ticket, owner codes included (admin reclaim). */
    revokeAll() {
      tickets.clear();
    },
  };
}

export const newSecret = () => crypto.randomBytes(18).toString('base64url');
