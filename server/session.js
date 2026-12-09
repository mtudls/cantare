// The single kolędowanie (§1, D2): one persisted session singleton.
// Persisted to <DATA_DIR>/session.json on every change (tmp + rename, writeFile fallback for GCS FUSE).
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_CODE = 'LIVE';
export const DEFAULT_LEAD_MS = 3500; // a full 3-2-1 (one per second) plus 0.5 s to reach the phones
export const LEAD_MIN_MS = 1000;
export const LEAD_MAX_MS = 60000;
export const APP_VER = 17;
/** Scale mode (phones poll every 10-15 s): any scheduled start is at least this far ahead (S14). */
export const SCALE_MIN_LEAD_MS = 30000;
/** hybrid/cue need a polling client (U7). Off unless the deploy sets CANTARE_ENABLE_CUE=1 (gate pass 3). */
export const cueEnabled = () => process.env.CANTARE_ENABLE_CUE === '1';

export function clampLead(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return DEFAULT_LEAD_MS;
  return Math.round(Math.max(LEAD_MIN_MS, Math.min(LEAD_MAX_MS, n)));
}

function parseTime(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {{dataDir:string, initialState:()=>object}} opts
 */
export function createSession({ dataDir, initialState }) {
  const file = path.join(dataDir, 'session.json');
  const defaults = () => ({
    version: 1,
    seq: 0,
    state: initialState(),
    startAt: null,
    endAt: null,
    leadMs: DEFAULT_LEAD_MS,
    // 'ws': every singer on WebSocket (P0 default) · 'hybrid': at most WS_MAX singer sockets, the rest poll
    // /cue.bin · 'cue': all singers poll. Admin and the baton holder always keep WS. (S10, §1)
    syncMode: 'ws',
    ownerToken: null,
    ownerMemberId: null,
    batonToken: null, // proves the current borrower after a reconnect
    holder: 'owner', // 'owner' | 'borrower'
    holderMemberId: null, // member whose device holds the baton (survives its disconnect; REQ-transfer carries it)
    conductorEpoch: 0,
    appVer: APP_VER,
    packVer: 0,
    configVer: 0,
  });

  let data = defaults();
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...data, ...saved, state: { ...initialState(), ...(saved.state || {}) }, appVer: APP_VER };
    data.leadMs = clampLead(data.leadMs);
    if (!cueEnabled()) data.syncMode = 'ws'; // a saved scale mode never strands singers on a build without polling
  } catch {
    /* first boot or unreadable: defaults */
  }

  let writing = false;
  let dirty = false;
  async function flush() {
    if (writing) {
      dirty = true;
      return;
    }
    writing = true;
    try {
      do {
        dirty = false;
        const text = JSON.stringify(data);
        await fs.promises.mkdir(dataDir, { recursive: true });
        const tmp = `${file}.tmp`;
        try {
          await fs.promises.writeFile(tmp, text, 'utf8');
          await fs.promises.rename(tmp, file);
        } catch {
          await fs.promises.writeFile(file, text, 'utf8');
        }
      } while (dirty);
    } catch (err) {
      console.error('session save failed:', err.message);
    } finally {
      writing = false;
    }
  }

  const api = {
    get data() {
      return data;
    },
    get state() {
      return data.state;
    },
    /** Call after any mutation: bumps seq and persists. */
    changed() {
      data.seq = (data.seq + 1) >>> 0;
      flush();
      return data.seq;
    },
    /** Synchronous save for SIGTERM (Cloud Run sends it on deploy/scale-down). */
    saveSync() {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(data), 'utf8');
      } catch (err) {
        console.error('session saveSync failed:', err.message);
      }
    },
    /** Wait for pending writes (tests, shutdown). */
    async settle() {
      while (writing) await new Promise((r) => setTimeout(r, 5));
    },
    isLive(now = Date.now()) {
      return (data.startAt === null || now >= data.startAt) && (data.endAt === null || now < data.endAt);
    },
    isScaleMode() {
      return data.syncMode !== 'ws';
    },
    effectiveLeadMs() {
      return api.isScaleMode() ? Math.max(data.leadMs, SCALE_MIN_LEAD_MS) : data.leadMs;
    },
    schedule() {
      return {
        startAt: data.startAt,
        endAt: data.endAt,
        leadMs: data.leadMs,
        effectiveLeadMs: api.effectiveLeadMs(),
        live: api.isLive(),
        syncMode: data.syncMode,
        cueEnabled: cueEnabled(),
      };
    },
    /** @returns {string|null} error message */
    setSchedule({ startAt, endAt, leadMs, syncMode } = {}) {
      if (syncMode !== undefined && !['ws', 'hybrid', 'cue'].includes(syncMode)) return 'Nieznany tryb synchronizacji.';
      if (syncMode !== undefined && syncMode !== 'ws' && !cueEnabled()) {
        return 'Ta wersja synchronizuje tylko na żywo (WebSocket). Tryby „Mieszany” i „Orszak” są wyłączone.';
      }
      const s = startAt === undefined ? data.startAt : parseTime(startAt);
      const e = endAt === undefined ? data.endAt : parseTime(endAt);
      if (s !== null && e !== null && e <= s) return 'Koniec musi być po początku.';
      data.startAt = s;
      data.endAt = e;
      if (leadMs !== undefined) data.leadMs = clampLead(leadMs);
      if (syncMode !== undefined) data.syncMode = syncMode;
      api.changed();
      return null;
    },
  };
  return api;
}
