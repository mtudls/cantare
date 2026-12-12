// Kolędowanie domowe (0.18.0, team/LEAD.md; owner 12 Dec): any member can lead their own, beside the shared one.
// This file keeps what must survive a deploy: which kolędowania domowe run, who leads each, who is in each and the
// song state. Only member ids and song state are stored: zero PII. People get in only through „Zaproś” (no codes).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const HOME_CAP = 900; // open live connections in total: Cloud Run --concurrency=1000 minus 100 in reserve
export const HOME_LEADER_AWAY_MS = 15 * 60 * 1000; // the leader's phone gone this long: everyone returns to the shared one
export const HOME_IDLE_MS = 4 * 60 * 60 * 1000; // no conductor action this long: the same
export const HOME_ASK_GAP_MS = 30 * 1000; // „Poproś o prowadzenie”: one request per person in this time

/** An internal id (never shown, never typed): `H` + 10 url-safe characters. */
export function newHomeId(taken = () => false) {
  for (;;) {
    const id = `H${crypto.randomBytes(8).toString('base64url').slice(0, 10)}`;
    if (!taken(id)) return id;
  }
}

/** The stored form of one kolędowanie domowe. */
export function serializeHome(room) {
  return {
    code: room.code,
    leaderMemberId: room.leaderMemberId,
    members: [...room.members],
    state: room.state,
    seq: room.seq,
    createdAt: room.createdAt,
    lastActivity: room.lastActivity,
  };
}

/**
 * @param {{dataDir:string, list:()=>object[]}} opts list() returns the running rooms
 */
export function createHomeStore({ dataDir, list }) {
  const file = path.join(dataDir, 'home.json');
  let timer = null;
  const text = () => JSON.stringify({ version: 1, homes: list().map(serializeHome) });
  const api = {
    /** Rooms saved by the previous process: [{ code, leaderMemberId, members, state, seq, createdAt, lastActivity }]. */
    load() {
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        return (Array.isArray(saved.homes) ? saved.homes : []).filter(
          (h) => h && typeof h.code === 'string' && /^H[A-Za-z0-9_-]{10}$/.test(h.code) && typeof h.leaderMemberId === 'string' && Array.isArray(h.members) && h.state && typeof h.state === 'object'
        );
      } catch {
        return [];
      }
    },
    /** Debounced: a Dyrygent tap every 300 ms must not write the file every time. */
    changed() {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        api.saveSync();
      }, 1000);
      timer.unref?.();
    },
    saveSync() {
      clearTimeout(timer);
      timer = null;
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, text(), 'utf8');
        fs.renameSync(tmp, file);
      } catch (err) {
        console.error('home save failed:', err.message);
      }
    },
  };
  return api;
}
