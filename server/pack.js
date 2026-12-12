// Carols pack manager (D13): merges server/seed/koledy.json + <dataDir>/carols-custom.json - tombstones.
// Stable numeric IDs: 1..5 hand-timed (in public/js/carols.js), 100..999 seed koledy, 1000+ custom admin carols.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { isAdminRequest } from './admin-auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SEED_FILE = path.join(__dirname, 'seed', 'koledy.json');
const DEFAULT_GOSPEL_FILE = path.join(__dirname, 'seed', 'ewangelia-wujek.json');

export const HAND_TIMED_CAROLS = [
  { n: 1, id: 'cicha-noc', title: 'Cicha noc' },
  { n: 2, id: 'wsrod-nocnej-ciszy', title: 'Wśród nocnej ciszy' },
  { n: 3, id: 'bog-sie-rodzi', title: 'Bóg się rodzi' },
  { n: 4, id: 'przybiezeli-do-betlejem', title: 'Przybieżeli do Betlejem' },
  { n: 5, id: 'lulajze-jezuniu', title: 'Lulajże, Jezuniu' },
];
const HAND_TIMED_IDS = new Set(HAND_TIMED_CAROLS.map((c) => c.id));

function slugify(str) {
  const map = {
    ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
    Ą: 'a', Ć: 'c', Ę: 'e', Ł: 'l', Ń: 'n', Ó: 'o', Ś: 's', Ź: 'z', Ż: 'z',
  };
  return String(str || '')
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => map[ch] || ch)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function sanitizeVerses(input) {
  if (typeof input === 'string') {
    return input
      .replace(/\r\n?/g, '\n')
      .split(/\n[ \t]*\n+/)
      .map((blk) =>
        blk
          .split('\n')
          .map((l) => l.replace(/[ \t]+/g, ' ').trim())
          .filter(Boolean)
      )
      .filter((v) => v.length > 0);
  }
  if (!Array.isArray(input)) return [];
  return input
    .map((v) => {
      if (typeof v === 'string') {
        return v
          .split('\n')
          .map((l) => l.replace(/[ \t]+/g, ' ').trim())
          .filter(Boolean);
      }
      if (Array.isArray(v)) {
        return v.map((l) => String(l || '').replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
      }
      return [];
    })
    .filter((v) => v.length > 0);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let over = false;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        over = true;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (over) return reject(new Error('PAYLOAD_TOO_LARGE'));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj));
}

/**
 * Create the carols pack store & HTTP handler.
 * @param {{ dataDir: string, seedFile?: string, isAdmin?: (req, urlObj) => boolean, onChanged?: (meta) => void }} opts
 */
export function createPackStore({ dataDir, seedFile = DEFAULT_SEED_FILE, gospelFile = DEFAULT_GOSPEL_FILE, isAdmin = isAdminRequest, onChanged } = {}) {
  const customFile = path.join(dataDir, 'carols-custom.json');

  let seedCarols = [];
  try {
    if (fs.existsSync(seedFile)) {
      const parsed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
      if (Array.isArray(parsed)) seedCarols = parsed;
    }
  } catch {
    seedCarols = [];
  }

  // Gospel passages for the screen shown while the kolędowanie is not active (team/GOSPEL.md). Read-only seed.
  // They ride at the end of the pack as { id, kind: 'gospel', title, ref, paragraphs } with no `verses`, so a shell
  // from before this release skips them, and they are never carols: not in the songbook, search, playlist or counts.
  let gospelEntries = [];
  try {
    const g = JSON.parse(fs.readFileSync(gospelFile, 'utf8'));
    gospelEntries = (Array.isArray(g?.passages) ? g.passages : [])
      .filter((p) => p && p.id && p.ref && Array.isArray(p.verses))
      .map((p) => ({ id: p.id, kind: 'gospel', title: p.ref, ref: p.ref, paragraphs: p.verses.map((v) => String(v.text)) }));
  } catch {
    gospelEntries = [];
  }

  // Persisted state: { nextCustomN: 1000, verNum: 1, custom: [], overrides: {}, tombstones: [], inactive: {} }
  // inactive (REQ-photo „aktywne zwrotki”): { carolId: [verse indices switched off] }. Stored, never sent to phones.
  let customState = { nextCustomN: 1000, verNum: 1, custom: [], overrides: {}, tombstones: [], inactive: {} };
  try {
    if (fs.existsSync(customFile)) {
      const saved = JSON.parse(fs.readFileSync(customFile, 'utf8'));
      if (saved && typeof saved === 'object') {
        customState = {
          nextCustomN: Math.max(1000, Number(saved.nextCustomN) || 1000),
          verNum: Math.max(1, Number(saved.verNum) || 1),
          custom: Array.isArray(saved.custom) ? saved.custom : [],
          overrides: saved.overrides && typeof saved.overrides === 'object' ? saved.overrides : {},
          tombstones: Array.isArray(saved.tombstones) ? saved.tombstones : [],
          inactive: saved.inactive && typeof saved.inactive === 'object' ? saved.inactive : {},
        };
      }
    }
  } catch {
    /* start fresh */
  }

  function saveCustom() {
    fs.mkdirSync(dataDir, { recursive: true });
    const json = JSON.stringify(customState, null, 2);
    const tmp = `${customFile}.tmp`;
    try {
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, customFile);
    } catch {
      fs.writeFileSync(customFile, json, 'utf8');
    }
  }

  // Cached compiled pack buffers
  let packList = [];
  let packBuf = Buffer.from('[]');
  let packGz = zlib.gzipSync(packBuf);
  let packBr = zlib.brotliCompressSync(packBuf);
  let packVer = '0';
  let packUrl = '/data/pack.0.json';

  /**
   * The ONE place where switched-off verses leave the carol: the published pack carries only the active verses, in
   * order, so the conductor, the singers, the timing („Zwrotka 1 / N”), search and the admin Podgląd all see the
   * same N. A carol with nothing switched off keeps its exact previous shape.
   */
  function activeVerses(id, verses) {
    const off = customState.inactive[id];
    if (!Array.isArray(off) || off.length === 0) return verses;
    const set = new Set(off);
    const kept = verses.filter((_, i) => !set.has(i));
    return kept.length ? kept : verses; // never an empty carol (the server refuses that anyway)
  }

  // Q-P1 default (fable, QUESTIONS.md): a change to the carol being sung right now reaches phones at its next start,
  // never mid-song. While isHeld(id) is true, the published entry of that carol stays as it was; release() publishes.
  let isHeld = () => false;
  let lastById = new Map();
  let heldPending = false;

  function rebuild() {
    const tombSet = new Set(customState.tombstones);
    const merged = [];
    heldPending = false;

    for (const s of seedCarols) {
      if (!s || HAND_TIMED_IDS.has(s.id) || tombSet.has(s.id)) continue;
      const ov = customState.overrides[s.id];
      const item = {
        n: s.n,
        id: s.id,
        title: ov?.title || s.title,
        verses: activeVerses(s.id, ov?.verses || s.verses),
      };
      if (ov?.refrain || s.refrain) item.refrain = ov?.refrain || s.refrain;
      merged.push(item);
    }

    for (const c of customState.custom) {
      if (!c || HAND_TIMED_IDS.has(c.id) || tombSet.has(c.id)) continue;
      const item = {
        n: c.n,
        id: c.id,
        title: c.title,
        verses: activeVerses(c.id, c.verses),
      };
      if (c.refrain) item.refrain = c.refrain;
      merged.push(item);
    }

    for (let i = 0; i < merged.length; i += 1) {
      const prev = lastById.get(merged[i].id);
      if (prev && isHeld(merged[i].id) && JSON.stringify(prev) !== JSON.stringify(merged[i])) {
        merged[i] = prev;
        heldPending = true;
      }
    }
    merged.sort((a, b) => a.title.localeCompare(b.title, 'pl'));
    lastById = new Map(merged.map((c) => [c.id, c]));
    packList = merged;
    packBuf = Buffer.from(JSON.stringify(packList.concat(gospelEntries)), 'utf8');
    packGz = zlib.gzipSync(packBuf, { level: 6 });
    packBr = zlib.brotliCompressSync(packBuf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
    });
    const hash = crypto.createHash('sha256').update(packBuf).digest('hex').slice(0, 8);
    packVer = `${customState.verNum}-${hash}`;
    packUrl = `/data/pack.${packVer}.json`;
  }

  rebuild();

  function getMeta() {
    return {
      ver: packVer,
      verNum: customState.verNum & 0xff,
      url: packUrl,
      count: packList.length,
    };
  }

  function listForAdmin() {
    const tombSet = new Set(customState.tombstones);
    const rows = [];

    for (const t of HAND_TIMED_CAROLS) {
      rows.push({
        n: t.n,
        id: t.id,
        title: t.title,
        source: 'timed',
        hidden: false,
        protected: true,
        versesCount: null,
      });
    }

    for (const s of seedCarols) {
      if (!s || HAND_TIMED_IDS.has(s.id)) continue;
      const ov = customState.overrides[s.id];
      const verses = ov?.verses || s.verses;
      rows.push({
        n: s.n,
        id: s.id,
        title: ov?.title || s.title,
        verses,
        refrain: ov?.refrain || s.refrain || null,
        inactive: customState.inactive[s.id] || [],
        source: 'seed',
        hidden: tombSet.has(s.id),
        protected: false,
        versesCount: verses.length,
      });
    }

    for (const c of customState.custom) {
      if (!c || HAND_TIMED_IDS.has(c.id)) continue;
      rows.push({
        n: c.n,
        id: c.id,
        title: c.title,
        verses: c.verses,
        refrain: c.refrain || null,
        inactive: customState.inactive[c.id] || [],
        source: 'custom',
        hidden: tombSet.has(c.id),
        protected: false,
        versesCount: c.verses.length,
      });
    }

    return rows;
  }

  function upsertCarol(body) {
    const title = String(body?.title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    // REQ-photo: verses may come as an array with a parallel `active` array (one flag per verse). Empty verses are
    // dropped together with their flag, so the indices stored below always match the stored verses.
    let verses;
    let inactive = [];
    if (Array.isArray(body?.verses) && Array.isArray(body?.active)) {
      verses = [];
      body.verses.forEach((v, i) => {
        const clean = sanitizeVerses([v]);
        if (!clean.length) return;
        if (body.active[i] === false) inactive.push(verses.length);
        verses.push(clean[0]);
      });
    } else {
      verses = sanitizeVerses(body?.verses);
    }
    const refrain = body?.refrain ? sanitizeVerses([body.refrain])[0] || null : null;

    if (!title) return { status: 400, body: { ok: false, error: 'TITLE_REQUIRED' } };
    if (verses.length === 0) return { status: 400, body: { ok: false, error: 'VERSES_REQUIRED' } };
    // Q-P2 default: at least one verse stays active.
    if (inactive.length >= verses.length) return { status: 400, body: { ok: false, error: 'NO_ACTIVE_VERSE' } };
    const setInactive = (id) => {
      if (inactive.length) customState.inactive[id] = inactive;
      else delete customState.inactive[id];
    };

    const requestedId = body?.id ? slugify(body.id) : null;
    if (requestedId && HAND_TIMED_IDS.has(requestedId)) {
      return { status: 400, body: { ok: false, error: 'TIMED_PROTECTED' } };
    }

    // Editing an existing seed carol
    const existingSeed = requestedId ? seedCarols.find((s) => s.id === requestedId) : null;
    if (existingSeed) {
      customState.overrides[existingSeed.id] = { title, verses, ...(refrain ? { refrain } : {}) };
      setInactive(existingSeed.id);
      customState.tombstones = customState.tombstones.filter((x) => x !== existingSeed.id);
      customState.verNum += 1;
      saveCustom();
      rebuild();
      const meta = getMeta();
      onChanged?.(meta);
      return { status: 200, body: { ok: true, carol: { n: existingSeed.n, id: existingSeed.id, title, verses, refrain, inactive }, pack: meta } };
    }

    // Editing an existing custom carol
    const existingCustom = requestedId ? customState.custom.find((c) => c.id === requestedId) : null;
    if (existingCustom) {
      existingCustom.title = title;
      existingCustom.verses = verses;
      setInactive(existingCustom.id);
      if (refrain) existingCustom.refrain = refrain;
      else delete existingCustom.refrain;
      customState.tombstones = customState.tombstones.filter((x) => x !== existingCustom.id);
      customState.verNum += 1;
      saveCustom();
      rebuild();
      const meta = getMeta();
      onChanged?.(meta);
      return { status: 200, body: { ok: true, carol: { ...existingCustom, inactive }, pack: meta } };
    }

    // Adding a new custom carol
    const allIds = new Set([
      ...HAND_TIMED_IDS,
      ...seedCarols.map((s) => s.id),
      ...customState.custom.map((c) => c.id),
      ...customState.tombstones,
    ]);
    let id = requestedId || slugify(title) || `koleda-${customState.nextCustomN}`;
    if (allIds.has(id)) id = `${id}-${customState.nextCustomN}`;

    const carol = {
      n: customState.nextCustomN,
      id,
      title,
      verses,
      ...(refrain ? { refrain } : {}),
    };
    customState.nextCustomN += 1;
    customState.custom.push(carol);
    setInactive(id);
    customState.verNum += 1;
    saveCustom();
    rebuild();
    const meta = getMeta();
    onChanged?.(meta);
    return { status: 201, body: { ok: true, carol: { ...carol, inactive }, pack: meta } };
  }

  function deleteOrHideCarol(id, permanent = false) {
    const cleanId = slugify(id);
    if (!cleanId) return { status: 400, body: { ok: false, error: 'INVALID_ID' } };
    if (HAND_TIMED_IDS.has(cleanId)) {
      return { status: 400, body: { ok: false, error: 'TIMED_PROTECTED' } };
    }

    const isSeed = seedCarols.some((s) => s.id === cleanId);
    const customIdx = customState.custom.findIndex((c) => c.id === cleanId);
    if (!isSeed && customIdx < 0) {
      return { status: 404, body: { ok: false, error: 'NOT_FOUND' } };
    }

    if (customIdx >= 0 && permanent) {
      customState.custom.splice(customIdx, 1);
    }
    if (!customState.tombstones.includes(cleanId)) {
      customState.tombstones.push(cleanId);
    }

    customState.verNum += 1;
    saveCustom();
    rebuild();
    const meta = getMeta();
    onChanged?.(meta);
    return { status: 200, body: { ok: true, id: cleanId, pack: meta } };
  }

  function restoreCarol(id) {
    const cleanId = slugify(id);
    if (!cleanId) return { status: 400, body: { ok: false, error: 'INVALID_ID' } };
    const before = customState.tombstones.length;
    customState.tombstones = customState.tombstones.filter((x) => x !== cleanId);
    if (customState.tombstones.length === before) {
      return { status: 404, body: { ok: false, error: 'NOT_HIDDEN' } };
    }
    customState.verNum += 1;
    saveCustom();
    rebuild();
    const meta = getMeta();
    onChanged?.(meta);
    return { status: 200, body: { ok: true, id: cleanId, pack: meta } };
  }

  function handle(req, res, urlObj) {
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname === '/data/pack-meta.json' && req.method === 'GET') {
      sendJson(res, 200, getMeta(), {
        'Cache-Control': 'public, max-age=0, s-maxage=5',
        ETag: `W/"${packVer}"`,
      });
      return true;
    }

    const packMatch = /^\/data\/pack\.([A-Za-z0-9_-]+)\.json$/.exec(pathname);
    if (packMatch && req.method === 'GET') {
      if (packMatch[1] !== packVer) {
        sendJson(res, 404, { ok: false, error: 'PACK_VERSION_NOT_FOUND', currentUrl: packUrl }, {
          'Cache-Control': 'no-store',
        });
        return true;
      }
      const etag = `W/"${packVer}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          ETag: etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        res.end();
        return true;
      }

      const ae = String(req.headers['accept-encoding'] || '');
      let body = packBuf;
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        Vary: 'Accept-Encoding',
        ETag: etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
      };
      if (ae.includes('br')) {
        body = packBr;
        headers['Content-Encoding'] = 'br';
      } else if (ae.includes('gzip')) {
        body = packGz;
        headers['Content-Encoding'] = 'gzip';
      }
      res.writeHead(200, headers);
      res.end(body);
      return true;
    }

    if (pathname === '/api/admin/carols' && req.method === 'GET') {
      if (!isAdmin(req, urlObj)) {
        sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
        return true;
      }
      sendJson(res, 200, { ok: true, pack: getMeta(), carols: listForAdmin() }, { 'Cache-Control': 'no-store' });
      return true;
    }

    if (pathname === '/api/admin/carols' && req.method === 'POST') {
      if (!isAdmin(req, urlObj)) {
        sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
        return true;
      }
      readJsonBody(req)
        .then((body) => {
          const result = upsertCarol(body);
          sendJson(res, result.status, result.body, { 'Cache-Control': 'no-store' });
        })
        .catch((err) => {
          const status = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
          sendJson(res, status, { ok: false, error: err.message });
        });
      return true;
    }

    const restoreMatch = /^\/api\/admin\/carols\/([^/]+)\/restore$/.exec(pathname);
    if (restoreMatch && req.method === 'POST') {
      if (!isAdmin(req, urlObj)) {
        sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
        return true;
      }
      const result = restoreCarol(restoreMatch[1]);
      sendJson(res, result.status, result.body, { 'Cache-Control': 'no-store' });
      return true;
    }

    const delMatch = /^\/api\/admin\/carols\/([^/]+)$/.exec(pathname);
    if (delMatch && req.method === 'DELETE') {
      if (!isAdmin(req, urlObj)) {
        sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
        return true;
      }
      const permanent = urlObj.searchParams.get('permanent') === '1';
      const result = deleteOrHideCarol(delMatch[1], permanent);
      sendJson(res, result.status, result.body, { 'Cache-Control': 'no-store' });
      return true;
    }

    return false;
  }

  return {
    handle,
    getMeta,
    /** @param {(id:string)=>boolean} fn true while that carol is being sung */
    setHold(fn) {
      isHeld = typeof fn === 'function' ? fn : () => false;
    },
    /** Publish a change that waited for the end of the song. No-op when nothing waits. */
    release() {
      if (!heldPending) return null;
      const before = packVer;
      rebuild();
      if (packVer === before) return null; // still being sung: nothing new to publish
      const meta = getMeta();
      onChanged?.(meta);
      return meta;
    },
    publicSong(id) { return lastById.get(id); },
    listForAdmin,
    upsertCarol,
    deleteOrHideCarol,
    restoreCarol,
  };
}
