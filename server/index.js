import './env.js';
import { adeste } from './adeste.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LiteWebSocketServer, WS_OPEN } from './ws-lite.js';
import { InviteGraphStore, sanitizeLabel } from './invite-graph.js';
import * as adminAuth from './admin-auth.js';
import { createSession, SESSION_CODE } from './session.js';
import { createTickets, newSecret } from './handoff.js';
import { createLabels } from './labels.js';
import { createPackStore } from './pack.js';
import { normalizePlaylist, editPlaylist, appendToPlaylist } from './playlist.js';
import { serveStatic } from './static.js';
import { encodeCue } from './cue.js';
import * as shed from './shed.js';
import * as presence from './presence.js';
import { createHomeStore, newHomeId, HOME_LEADER_AWAY_MS, HOME_IDLE_MS, HOME_ASK_GAP_MS } from './home.js';
import { createMoveTickets, createInstallClaims, MOVE_TOKEN_RE } from './move.js';
import {
  createBuildStampTracker,
  stampIndexHtml,
  stampSwJs,
  stampAdminHtml,
  stampJsImports,
} from './build-stamp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = process.env.PUBLIC_DIR ? path.resolve(process.env.PUBLIC_DIR) : path.resolve(__dirname, '../public');
const PKG_PATH = process.env.PACKAGE_JSON ? path.resolve(process.env.PACKAGE_JSON) : path.resolve(__dirname, '../package.json');
const buildTracker = createBuildStampTracker(PUBLIC_DIR, { pkgPath: PKG_PATH });

const PORT = Number(process.env.PORT) || 3100;
const HOST = process.env.HOST || '0.0.0.0';

const graph = new InviteGraphStore();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Easy-to-read room code alphabet (no 0/O, 1/I/L)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

/** @type {Map<string, any>} */
const rooms = new Map();

/** @type {Map<string, Set<any>>} memberId -> Set<ws> */
const memberSockets = new Map();
const moveTickets = createMoveTickets({ ttlMs: Number(process.env.MOVE_TTL_MS) || 10 * 60 * 1000 });
// iPhone install (hotfix 0.17.8): a home-screen app has storage separate from Safari, so it starts with no account.
// Safari keeps a one-time claim in its address (/q/<own invite>?a=<claim>); the installed app opens that address and
// becomes the SAME member. Unlike a device move, the Safari copy is not signed out. Single use; 7 days, because the
// app is often installed at home and first opened at the event.
// Kept in session.json (hashes only), so a deploy does not drop them.
const installTickets = createInstallClaims({
  ttlMs: Number(process.env.INSTALL_TTL_MS) || 7 * 24 * 60 * 60 * 1000,
  load: () => session.data.installClaims,
  save: (claims) => {
    session.data.installClaims = claims;
    session.changed();
  },
});
const INSTALL_START_RE = /^\/q\/[A-Za-z0-9_-]{1,64}\?a=[A-Za-z0-9_-]{16,64}$/;

/** @type {Set<any>} */
const adminSockets = new Set();

function getOnlineMemberIds() {
  const online = new Set();
  presence.addTo(online, null);
  for (const [id, set] of memberSockets.entries()) {
    for (const sock of set) {
      if (sock.readyState === WS_OPEN) {
        online.add(id);
        break;
      }
    }
  }
  return online;
}

/** Members with at least one open socket whose page is visible (last heartbeat byte "1", default visible). */
function getVisibleMemberIds() {
  const visible = new Set();
  presence.addTo(new Set(), visible);
  for (const [id, set] of memberSockets.entries()) {
    for (const sock of set) {
      if (sock.readyState === WS_OPEN && sock._visible !== false) {
        visible.add(id);
        break;
      }
    }
  }
  return visible;
}

function getWsOnlineCount() {
  return memberSockets.size;
}

let adminGraphTimer = null;
/** Coalesce graph pushes caused by heartbeats to at most 1 Hz. */
function scheduleAdminGraph() {
  if (adminGraphTimer || adminSockets.size === 0) return;
  adminGraphTimer = setTimeout(() => {
    adminGraphTimer = null;
    broadcastAdminGraph();
  }, 1000);
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WS_OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function findActiveRoomForMember(memberId) {
  const set = memberSockets.get(memberId);
  if (!set) return null;
  for (const sock of set) {
    if (sock.readyState === WS_OPEN && sock._roomCode && rooms.has(sock._roomCode)) {
      return sock._roomCode;
    }
  }
  return null;
}

function findActiveRoomForMemberOrAncestor(memberId) {
  let cursor = graph.findById(memberId);
  const visited = new Set();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    const code = findActiveRoomForMember(cursor.id);
    if (code) return code;
    cursor = cursor.parentId ? graph.findById(cursor.parentId) : null;
  }
  return null;
}

function sendToMember(memberId, payload) {
  const set = memberSockets.get(memberId);
  if (!set) return false;
  let sent = false;
  for (const sock of set) {
    if (sock.readyState === WS_OPEN) {
      sendJson(sock, payload);
      sent = true;
    }
  }
  return sent;
}

function broadcastAdminGraph() {
  if (adminSockets.size === 0) return;
  const payload = {
    type: 'admin_graph_update',
    graph: graph.getAdminGraph(getOnlineMemberIds(), getVisibleMemberIds()),
  };
  for (const ws of adminSockets) {
    sendJson(ws, payload);
  }
}

function bindMemberSocket(ws, memberId) {
  if (ws._memberId && ws._memberId !== memberId) {
    unbindMemberSocket(ws);
  }
  ws._memberId = memberId;
  if (!memberSockets.has(memberId)) {
    memberSockets.set(memberId, new Set());
  }
  memberSockets.get(memberId).add(ws);
}

function unbindMemberSocket(ws) {
  const memberId = ws._memberId;
  if (!memberId) return;
  ws._memberId = null;
  const set = memberSockets.get(memberId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) memberSockets.delete(memberId);
  }
}

function serveIndex(req, res, urlObj) {
  const info = buildTracker.getInfo();
  const versioned = Boolean(urlObj?.searchParams?.has('v'));
  const ok = serveStatic(req, res, path.join(PUBLIC_DIR, 'index.html'), {
    key: 'index.html',
    stamp: info.build,
    contentType: 'text/html; charset=utf-8',
    cacheControl: versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
    transform: (html) => stampIndexHtml(html, info),
  });
  if (!ok) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('index.html missing');
  }
}

function serveSw(req, res) {
  const info = buildTracker.getInfo();
  const ok = serveStatic(req, res, path.join(PUBLIC_DIR, 'sw.js'), {
    key: 'sw.js',
    stamp: info.build,
    contentType: 'text/javascript; charset=utf-8',
    cacheControl: 'no-cache',
    transform: (src) => stampSwJs(src, info),
  });
  if (!ok) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

function serveAdminHtml(req, res) {
  const info = buildTracker.getInfo();
  const ok = serveStatic(req, res, path.join(PUBLIC_DIR, 'admin.html'), {
    key: 'admin.html',
    stamp: info.build,
    contentType: 'text/html; charset=utf-8',
    cacheControl: 'no-cache',
    transform: (html) => stampAdminHtml(html, info),
  });
  if (!ok) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

/**
 * Cache policy (D22). Unversioned files revalidate (ETag -> 304) so an SW install never picks up a
 * stale copy from the HTTP cache; `?v=` URLs are immutable; the edge may hold anything for 60 s.
 */
function cacheControlFor(filePath, versioned) {
  if (versioned) return 'public, max-age=31536000, immutable';
  if (/[\\/]icons[\\/]/.test(filePath)) return 'public, max-age=86400, s-maxage=86400';
  return 'public, max-age=0, must-revalidate, s-maxage=60';
}

const PUBLIC_JS_DIR = path.join(PUBLIC_DIR, 'js') + path.sep;

function serveFile(req, res, filePath, urlObj) {
  const ext = path.extname(filePath).toLowerCase();
  const isClientJs = ext === '.js' && filePath.startsWith(PUBLIC_JS_DIR);
  const info = isClientJs ? buildTracker.getInfo() : null;
  const ok = serveStatic(req, res, filePath, {
    contentType: MIME_TYPES[ext] || 'application/octet-stream',
    cacheControl: cacheControlFor(filePath, Boolean(urlObj?.searchParams?.has('v'))),
    stamp: info ? info.build : null,
    transform: info ? (src) => stampJsImports(src, info.stamp) : undefined,
  });
  if (!ok) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const MEMBER_TOKEN_RE = /^[A-Za-z0-9_-]{32,96}$/;

function handleJoin(res, body) {
  if (!body || typeof body !== 'object') return sendHttpJson(res, 400, { ok: false, error: 'INVALID_JSON' });
  const memberToken = typeof body.memberToken === 'string' ? body.memberToken : '';
  if (!MEMBER_TOKEN_RE.test(memberToken)) return sendHttpJson(res, 400, { ok: false, error: 'BAD_TOKEN' });

  // This credential moved to another device (REQ-transfer): never re-admit it as a new node.
  if (graph.isMovedToken(memberToken)) return sendHttpJson(res, 410, { ok: false, error: 'MOVED' });

  // Retry of a join that already landed: same node, same answer.
  const existing = graph.findByMemberToken(memberToken);
  if (existing) {
    return sendHttpJson(res, 200, {
      ok: true,
      existing: true,
      memberToken,
      profile: graph.getMemberProfile(existing),
      activeRoomCode: SESSION_CODE,
    });
  }

  const resolved = resolveInviteOrTicket(body.invite);
  if (!resolved) {
    return sendHttpJson(res, 404, { ok: false, error: 'INVITE_INVALID', message: 'To zaproszenie jest nieprawidłowe.' });
  }
  const isAnon = Boolean(body.anonymous);
  const cleanName = sanitizeLabel(body.name, 40);
  if (!isAnon && !cleanName) {
    return sendHttpJson(res, 400, { ok: false, error: 'NAME_REQUIRED', message: 'Podaj swoje imię albo wejdź anonimowo.' });
  }
  const method = body.method === 'qr' ? 'qr' : 'link';
  const child = graph.admitChild(resolved.inviter.id, method, cleanName, isAnon, resolved.link, memberToken);
  if (!child) return sendHttpJson(res, 404, { ok: false, error: 'INVITE_INVALID' });
  admitToInvitersHome(child.id, resolved.inviter.id);

  const inviter = graph.findById(resolved.inviter.id);
  sendToMember(resolved.inviter.id, {
    type: 'member_joined_notice',
    childId: child.id,
    childName: child.name,
    linkLabel: resolved.link?.label || null,
    method,
    profile: graph.getMemberProfile(inviter),
  });
  scheduleAdminGraph();
  return sendHttpJson(res, 201, {
    ok: true,
    memberToken,
    profile: graph.getMemberProfile(child),
    via: method,
    activeRoomCode: SESSION_CODE,
  });
}

function sendHttpJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isAdminAuthorized(req, urlObj) {
  return adminAuth.isAdminRequest(req, urlObj);
}

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
const LOGO_META_FILE = path.join(DATA_DIR, 'logo-meta.json');
const LOGO_512_FILE = path.join(DATA_DIR, 'logo-512.png');
const LOGO_192_FILE = path.join(DATA_DIR, 'logo-192.png');
const ANNOUNCEMENT_FILE = path.join(DATA_DIR, 'announcement.json');
// ==================== THE SINGLE KOLĘDOWANIE (session singleton, §1) ====================
const session = createSession({ dataDir: DATA_DIR, initialState: createInitialState });
const liveRoom = {
  code: SESSION_CODE,
  leaderToken: null,
  createdAt: Date.now(),
  lastActivity: Date.now(),
  state: session.state,
  leaderWs: null,
  followers: new Set(),
  isSession: true,
};
rooms.set(SESSION_CODE, liveRoom);

const tickets = createTickets();
const labels = createLabels(DATA_DIR);
// Carol pack (D13): immutable /data/pack.<ver>.json; a change bumps packVer and pushes config_changed.
const packStore = createPackStore({
  dataDir: DATA_DIR,
  isAdmin: (req, urlObj) => isAdminAuthorized(req, urlObj),
  onChanged: (meta) => {
    session.data.packVer = meta.verNum;
    rebuildCarolNumbers();
    configChanged();
    pushPlaylist(); // a carol hidden, restored or renamed: the playlist rows follow
    leaveRemovedCarol();
  },
});

/** „Zakończ kolędowanie”: a song that is still playing stops for everyone at the moment the screens switch. */
let stopSongTimer = null;
function stopSongAt(at) {
  clearTimeout(stopSongTimer);
  stopSongTimer = setTimeout(() => {
    const s = liveRoom.state;
    if (session.isLive() || !s.isPlaying) return; // re-activated meanwhile, or nothing to stop
    const now = Date.now();
    s.startBeat = Math.max(0, computeCurrentBeat(s, now)); // as a pause does
    s.isPlaying = false;
    s.startedAtServerMs = now;
    broadcastSessionState(now);
  }, Math.max(0, at - Date.now()));
}

/**
 * No voids: when the carol that is selected right now is hidden or deleted, phones would show an empty stage for
 * ever. The session goes back to the first carol, stopped, and everyone is told.
 */
function leaveRemovedCarol() {
  const s = liveRoom.state;
  const row = packStore.listForAdmin().find((c) => c.id === s.songId);
  if (row && !row.hidden) return;
  const now = Date.now();
  const first = createInitialState();
  s.songId = first.songId;
  s.bpm = first.bpm;
  s.mode = 'auto';
  s.isPlaying = false;
  s.startBeat = 0;
  s.startedAtServerMs = now;
  s.manualLineIndex = 0;
  s.manualWordIndex = -1;
  broadcastSessionState(now);
}

/** songId -> stable carol number for the cue (timed 1-5, koledy 100+, custom 1000+). */
let carolNoById = new Map();
let carolInfoById = new Map(); // id -> { title, available } for the playlist
function rebuildCarolNumbers() {
  const rows = packStore.listForAdmin();
  carolNoById = new Map(rows.map((c) => [c.id, c.n]));
  carolInfoById = new Map(rows.map((c) => [c.id, { title: c.title, available: !c.hidden }]));
}
rebuildCarolNumbers();
// REQ-photo, Q-P1 default: a carol's published verses do not change once it has begun (playing past its start, paused
// past its start, or Dyrygent begun): a pause is still mid-song. The change goes out at the next start from the top
// (the beat back at or before 0, countdown included) or when another carol is chosen (packStore.release() after each
// state change).
/** A carol is begun: playing (count-in included), paused past its start, or Dyrygent past the first tap. */
function carolBegun(s) {
  if (!s) return false;
  if (s.mode === 'conductor') return s.manualLineIndex > 0 || s.manualWordIndex >= 0;
  return s.isPlaying || s.startBeat > 0;
}
packStore.setHold((id) => {
  const s = liveRoom.state;
  if (!s || s.songId !== id) return false;
  if (s.mode === 'conductor') return s.manualLineIndex > 0 || s.manualWordIndex >= 0;
  return s.isPlaying ? computeCurrentBeat(s, Date.now()) > 0 : s.startBeat > 0;
});

// ==================== Playlist (team/PLAYLIST.md) ====================
// Kept in session.json. It goes to admin sockets and to the devices that can conduct (holder and owners) only:
// never into /api/config or the cue, so an edit costs the singers nothing.
session.data.playlist = normalizePlaylist(session.data.playlist);
const isKnownCarol = (id) => carolInfoById.has(id);
/** What the conductor gets: ids of carols that can be sung now, in order. A hidden or deleted one is left out. */
function playlistForConductor() {
  return session.data.playlist.items.filter((id) => carolInfoById.get(id)?.available);
}
/** What /admin gets: every stored item in place; an unavailable one is shown greyed. */
function playlistForAdmin() {
  const { rev, items } = session.data.playlist;
  return {
    rev,
    items: items.map((id) => {
      const info = carolInfoById.get(id);
      return { id, title: info?.title || id, available: Boolean(info?.available) };
    }),
  };
}
const canConduct = (ws) => ws._isOwner || liveRoom.leaderWs === ws;
function pushPlaylist() {
  const admin = { type: 'admin_playlist', ...playlistForAdmin() };
  for (const w of adminSockets) sendJson(w, admin);
  const items = playlistForConductor();
  for (const w of sessionSockets()) if (canConduct(w)) sendJson(w, { type: 'playlist', items });
}
function savePlaylist(next) {
  session.data.playlist = next;
  session.changed();
  pushPlaylist();
}

// ==================== Scale-mode timing (S14, BRIEF revision 23:37) ====================
// Scale mode = syncMode 'hybrid' or 'cue' (phones poll). LTE radios idle only after ~10 s of silence,
// so pollers wait 10-15 s (hint 12.5 s, client adds jitter), 30 s when nothing is about to start.
// Every scheduled start must be >= 2 x interval + margin ahead: at least 30 s.
const isScaleMode = () => session.isScaleMode();
const effectiveLeadMs = () => session.effectiveLeadMs();

/** pollHint byte (x0.5 s). WS mode: 1 s (only fallback pollers). Scale: 12.5 s near/in a song, else 30 s. */
function pollHintFor(now = Date.now()) {
  if (!isScaleMode()) return 2;
  const s = liveRoom.state;
  const soon = (t) => t && t > now - 1000 && t - now < 60000;
  const busy = s.isPlaying || soon(s.startedAtServerMs) || soon(s.colorCheckStartMs) || soon(s.kamertonAtServerMs);
  return busy ? 25 : 60;
}

/** The 48-byte cue (S9, D1) for the current session state. */
function currentCue(now = Date.now()) {
  const d = session.data;
  return encodeCue({
    state: liveRoom.state,
    seq: d.seq,
    carolNo: carolNoById.get(liveRoom.state.songId) || 0,
    live: session.isLive(now),
    now,
    vers: { appVer: d.appVer, packVer: d.packVer, configVer: d.configVer },
    pollHint: pollHintFor(now),
    hbHint: Math.round(presence.intervalSec(presence.onlineCount(now) + getWsOnlineCount()) / 10),
  });
}

/** Everything a client needs that is not in the cue (D12): labels, announcement, schedule. */
function buildConfig() {
  const sch = session.schedule();
  return {
    labels: labels.get(),
    announcement: getAnnouncement(),
    startAt: sch.startAt,
    endAt: sch.endAt,
    leadMs: sch.leadMs,
    effectiveLeadMs: sch.effectiveLeadMs,
    live: sch.live,
    configVer: session.data.configVer,
    pack: packStore.getMeta(),
    serverTime: Date.now(),
  };
}

/** Bump configVer and push the full config to every socket (P0 transport; P1 adds it to the cue). */
function configChanged() {
  session.data.configVer = (session.data.configVer + 1) & 0xff;
  session.changed();
  const payload = JSON.stringify({ type: 'config_changed', ...buildConfig() });
  for (const w of wss.clients) if (w.readyState === WS_OPEN) w.send(payload);
}

function holderOpen() {
  return Boolean(liveRoom.leaderWs && liveRoom.leaderWs.readyState === WS_OPEN);
}

function sessionRole(ws) {
  if (ws._isOwner) return 'owner';
  return liveRoom.leaderWs === ws ? 'conductor' : 'singer';
}

function batonView(ws) {
  return {
    holder: liveRoom.leaderWs === ws ? 'you' : holderOpen() ? 'other' : 'none',
    ownerCanReclaim: Boolean(ws._isOwner),
    epoch: session.data.conductorEpoch,
  };
}

/** A /c/<ticket> scanner who is not yet a member is admitted under the ticket's issuer. */
function resolveInviteOrTicket(token) {
  const r = graph.resolveInviteToken(token);
  if (r) return r;
  const t = tickets.peek(token);
  if (!t) return null;
  const inviter = graph.findById(t.issuerId) || graph.getRoot();
  return { inviter, link: null };
}

function broadcastSessionState(now = Date.now()) {
  const seq = session.changed();
  broadcastToRoom(liveRoom, { type: 'state_sync', state: liveRoom.state, seq, serverTime: now });
  broadcastAdminSession();
}

function sessionSockets() {
  return [liveRoom.leaderWs, ...liveRoom.followers].filter((w) => w && w.readyState === WS_OPEN);
}

/** Move the baton to ws (or null). Bumps the epoch; song, beat and seq stay (D8). */
function setBaton(ws, holderKind) {
  const prev = liveRoom.leaderWs;
  if (prev && prev !== ws) {
    liveRoom.followers.add(prev);
    prev._role = 'follower';
  }
  if (ws) {
    if (ws._roomCode !== SESSION_CODE) {
      detachClientFromRoom(ws);
      ws._roomCode = SESSION_CODE;
    }
    liveRoom.followers.delete(ws);
    ws._role = 'leader';
  }
  liveRoom.leaderWs = ws || null;
  session.data.conductorEpoch += 1;
  session.data.holder = holderKind;
  session.data.holderMemberId = ws ? ws._memberId || null : null;
  session.data.batonToken = holderKind === 'borrower' ? newSecret() : null;
  session.changed();
  for (const w of sessionSockets()) {
    if (w === prev || w === ws || w._isOwner) {
      sendSessionJoined(w);
      sendJson(w, { type: 'baton', ...batonView(w) });
    }
  }
  broadcastPresence(liveRoom);
  broadcastAdminSession();
}

/**
 * Nobody conducts until a new „Ustaw prowadzącego” code is used: borrower and owner alike lose it, ownership
 * is revoked (token cleared, so a reconnect cannot regain it) and open codes die. Admin reclaim, and the
 * admin's pick in the tree (before the new owner gets it).
 */
function revokeAllConducting() {
  tickets.revokeAll();
  const exOwners = [...wss.clients].filter((w) => w._isOwner);
  for (const w of exOwners) w._isOwner = false;
  session.data.ownerToken = null;
  session.data.ownerMemberId = null;
  const prev = liveRoom.leaderWs;
  setBaton(null, 'owner');
  for (const w of exOwners) {
    if (w === prev || w.readyState !== WS_OPEN) continue;
    sendSessionJoined(w);
    if (!homeRoomOf(w)) sendJson(w, { type: 'baton', ...batonView(w) });
  }
}

/** This socket becomes the owner and conducts (owner code from /admin, or the admin's pick in the tree). */
function giveOwnership(ws) {
  // New owner device: previous owner sockets lose owner rights.
  for (const w of sessionSockets()) if (w !== ws) w._isOwner = false;
  session.data.ownerToken = newSecret();
  session.data.ownerMemberId = ws._memberId;
  ws._isOwner = true;
  tickets.revokeBorrow();
  setBaton(ws, 'owner');
  sendSessionJoined(ws, { ownerToken: session.data.ownerToken });
}

/** The member's live device: its most recently opened socket that is still open (null when offline). */
function liveSocketOf(memberId) {
  let found = null;
  for (const w of memberSockets.get(memberId) || []) if (w.readyState === WS_OPEN) found = w;
  return found;
}

/**
 * REQ-transfer: same node, new device credential. The old device's sockets are told „member_moved” and
 * closed; its token now answers "moved" on WS, /api/hb and /api/join.
 * Conducting moves with the account (owner decision, item 8): an owner's owner token is replaced, a
 * borrower's baton is replaced, the old device loses the seat now (epoch bump), and the new device takes the
 * seat with the credentials from moveCredentials() when it signs in (the normal reconnect path).
 */
function moveMemberToNewDevice(node, newToken = null) {
  const d = session.data;
  const owns = d.ownerMemberId === node.id;
  const borrows = d.holder === 'borrower' && d.holderMemberId === node.id;
  moveTickets.revokeMember(node.id);
  installTickets.revokeMember(node.id); // the account moved: an unused install claim dies with the old credential
  graph.moveMember(node, newToken);
  const old = [...(memberSockets.get(node.id) || [])];
  for (const w of old) {
    w._isOwner = false;
    unbindMemberSocket(w);
  }
  if (owns) d.ownerToken = newSecret();
  if (borrows) {
    setBaton(null, 'borrower'); // new baton secret, empty seat, epoch bump
    d.holderMemberId = node.id; // still this member's: the new device proves it with the new baton
  } else if (owns && d.holder === 'owner') {
    setBaton(null, 'owner'); // empty seat until the new device signs in with the new owner token
  } else if (owns) {
    d.conductorEpoch += 1; // a borrower conducts: only ownership moves
    session.changed();
    broadcastAdminSession();
  }
  for (const w of old) {
    sendJson(w, { type: 'member_moved' });
    setTimeout(() => w.close(4001), 50);
  }
  scheduleAdminGraph();
}

/** The conducting credentials that belong to this member now (given to its new device). */
function moveCredentials(node) {
  const d = session.data;
  return {
    ownerToken: d.ownerMemberId === node.id ? d.ownerToken || undefined : undefined,
    batonToken: d.holder === 'borrower' && d.holderMemberId === node.id ? d.batonToken || undefined : undefined,
  };
}

/**
 * A reconnecting holder sits in the session as its leader. It must also be IN the session room
 * (ws._roomCode): leader_action resolves the room from it (gate: GO retracted for f7f9077).
 */
function takeBatonSeat(ws) {
  if (ws._roomCode && ws._roomCode !== SESSION_CODE) detachClientFromRoom(ws);
  liveRoom.followers.delete(ws);
  liveRoom.leaderWs = ws;
  ws._roomCode = SESSION_CODE;
  ws._role = 'leader';
  liveRoom.lastActivity = Date.now();
  broadcastAdminSession(); // G8: a conductor's phone that reconnects is marked in the tree again
}

/** Owner/borrower re-proves itself after a reconnect (auth_member carries ownerToken / batonToken). */
function applyBatonCredentials(ws, msg) {
  const d = session.data;
  if (d.ownerToken && typeof msg.ownerToken === 'string' && msg.ownerToken === d.ownerToken) {
    ws._isOwner = true;
  }
  if (ws._memberId && homeOf(ws._memberId)) return; // in a kolędowanie domowe: the shared seat waits (returnToShared)
  if (d.holder === 'borrower' && d.batonToken && msg.batonToken === d.batonToken) {
    if (!holderOpen()) takeBatonSeat(ws);
    return;
  }
  if (ws._isOwner && d.holder === 'owner' && !holderOpen()) takeBatonSeat(ws);
}

// „Przejdź na telefon”: a phone logged in with the one-time code; the sheet on the laptop closes itself.
adminAuth.setHandoffListener(() => {
  for (const w of adminSockets) sendJson(w, { type: 'admin_phone_logged_in' });
});

function broadcastAdminSession() {
  const payload = { type: 'admin_session', ...adminSessionView() };
  for (const w of adminSockets) sendJson(w, payload);
}

function adminSessionView() {
  const d = session.data;
  const holderWs = holderOpen() ? liveRoom.leaderWs : null;
  return {
    schedule: session.schedule(),
    holder: d.holder,
    holderConnected: Boolean(holderWs),
    holderMemberId: holderWs?._memberId || null,
    holderName: holderWs?._memberId ? graph.findById(holderWs._memberId)?.name || null : null, // „Teraz prowadzi: …”
    ownerMemberId: d.ownerMemberId,
    epoch: d.conductorEpoch,
    participantCount: getParticipantCount(liveRoom),
    state: liveRoom.state,
    serverTime: Date.now(),
  };
}

function sendSessionJoined(ws, extra = {}) {
  const home = homeRoomOf(ws);
  if (home) return sendHomeJoined(ws, home); // in a kolędowanie domowe: never the shared one's state
  sendJson(ws, {
    type: 'session_joined',
    ...extra,
    role: sessionRole(ws),
    ...batonView(ws),
    batonToken: liveRoom.leaderWs === ws && !ws._isOwner ? session.data.batonToken : undefined,
    code: SESSION_CODE,
    state: liveRoom.state,
    seq: session.data.seq,
    epoch: session.data.conductorEpoch,
    playlist: canConduct(ws) ? playlistForConductor() : undefined, // singers never get it
    schedule: session.schedule(),
    participantCount: getParticipantCount(liveRoom),
    leaderConnected: Boolean(liveRoom.leaderWs && liveRoom.leaderWs.readyState === WS_OPEN),
    serverTime: Date.now(),
  });
}

const WS_MAX = Number(process.env.WS_MAX) || 300;

function singerSocketCount() {
  let n = 0;
  for (const w of liveRoom.followers) if (w.readyState === WS_OPEN && !w._isOwner) n += 1;
  return n;
}

/**
 * S10: in 'hybrid' (cap WS_MAX) or 'cue' mode a plain singer is told to poll /cue.bin and the socket
 * is closed. Owner, baton holder and sockets already in the session are never pushed off.
 */
function shouldMoveToCue(ws) {
  if (ws._isOwner || liveRoom.leaderWs === ws || ws._roomCode === SESSION_CODE) return false;
  const mode = session.data.syncMode;
  if (mode === 'cue') return true;
  return mode === 'hybrid' && singerSocketCount() >= WS_MAX;
}

/** Admitted members land in the single kolędowanie automatically (no codes, D11). */
function attachToSession(ws) {
  const home = ws._memberId ? homeOf(ws._memberId) : null;
  if (home) return attachToHome(ws, home); // reconnect, resync, another device of the same member
  if (shouldMoveToCue(ws)) {
    sendJson(ws, { type: 'use_cue', syncMode: session.data.syncMode, cue: '/cue.bin', hb: '/api/hb', serverTime: Date.now() });
    setTimeout(() => ws.close(1013), 50); // 1013 = try again later (on the poll path)
    return;
  }
  let joined = false;
  if (ws._roomCode !== SESSION_CODE && liveRoom.leaderWs !== ws) {
    detachClientFromRoom(ws);
    liveRoom.followers.add(ws);
    ws._roomCode = SESSION_CODE;
    ws._role = 'follower';
    liveRoom.lastActivity = Date.now();
    joined = true;
  }
  sendSessionJoined(ws);
  // Presence goes to everyone only when the count changed: a resync (join_session on every
  // visibility return) must not fan out O(N) messages per phone.
  if (joined) broadcastPresence(liveRoom);
}

// ==================== KOLĘDOWANIE DOMOWE (0.18.0, team/LEAD.md; owner 12 Dec) ====================
// Any member can lead their own kolędowanie beside the shared one. It is a room of its own in `rooms` (the per-room
// plumbing: leader_action, broadcastToRoom, presence), so nothing in it reaches the shared kolędowanie or another
// domowe. A member is in at most one (`memberHome`); every device of that member follows. People get in only
// through „Zaproś”: an invite leads to the kolędowanie domowe its owner is in at that moment. No codes.
/** @type {Map<string, string>} memberId -> room code */
const memberHome = new Map();
const homeRooms = () => [...rooms.values()].filter((r) => r.home);
const homeStore = createHomeStore({ dataDir: DATA_DIR, list: homeRooms });
const HOME_AWAY_MS = Number(process.env.HOME_LEADER_AWAY_MS) || HOME_LEADER_AWAY_MS;
const HOME_ASK_GAP = Number(process.env.HOME_ASK_GAP_MS) || HOME_ASK_GAP_MS;
for (const h of homeStore.load()) {
  if (!graph.findById(h.leaderMemberId) || rooms.has(h.code)) continue;
  const room = {
    code: h.code,
    home: true,
    leaderMemberId: h.leaderMemberId,
    members: new Set(h.members.filter((id) => typeof id === 'string' && graph.findById(id))),
    state: { ...createInitialState(), ...h.state },
    seq: Number(h.seq) || 0,
    createdAt: Number(h.createdAt) || Date.now(),
    lastActivity: Date.now(), // a deploy must not end it: both clocks start again
    leaderGoneAt: Date.now(),
    leaderWs: null,
    followers: new Set(),
    askedAt: new Map(),
  };
  room.members.add(room.leaderMemberId);
  rooms.set(room.code, room);
  for (const id of room.members) memberHome.set(id, room.code);
}

function homeOf(memberId) {
  const code = memberHome.get(memberId);
  if (!code) return null;
  const room = rooms.get(code);
  if (room && room.home) return room;
  memberHome.delete(memberId);
  return null;
}
function homeRoomOf(ws) {
  const room = ws._roomCode ? rooms.get(ws._roomCode) : null;
  return room && room.home ? room : null;
}
const memberName = (id) => graph.findById(id)?.name || 'Anonim';
const homeSockets = (room) => [room.leaderWs, ...room.followers].filter((w) => w && w.readyState === WS_OPEN);

function sendHomeJoined(ws, room) {
  const leads = room.leaderWs === ws; // the controls: one device
  const leaderOpen = Boolean(room.leaderWs && room.leaderWs.readyState === WS_OPEN);
  sendJson(ws, {
    type: 'session_joined',
    role: leads ? 'conductor' : 'singer',
    holder: leads ? 'you' : leaderOpen ? 'other' : 'none',
    ownerCanReclaim: false,
    // `leads` is the person's, not the device's: the leader's other device (an iPhone's Safari beside the installed
    // app) gets the leader's sheet, never „Poproś o prowadzenie” or a one-tap „Wróć” that would end it for everyone
    home: { leaderName: memberName(room.leaderMemberId), leads: room.leaderMemberId === ws._memberId },
    state: room.state,
    seq: room.seq,
    playlist: leads ? playlistForConductor() : undefined, // Q3: the shared playlist; any carol from the songbook as well
    // A kolędowanie domowe does not follow the shared schedule: it is active for as long as it exists.
    schedule: { ...session.schedule(), startAt: null, endAt: null, live: true, syncMode: 'ws', effectiveLeadMs: session.data.leadMs },
    participantCount: getParticipantCount(room),
    leaderConnected: leaderOpen,
    serverTime: Date.now(),
  });
}

/** Put this socket in the member's kolędowanie domowe (idempotent: a resync sends the state and nothing else). */
function attachToHome(ws, room) {
  let changed = false;
  if (ws._roomCode !== room.code) {
    const heldShared = liveRoom.leaderWs === ws;
    detachClientFromRoom(ws);
    if (heldShared) broadcastAdminSession(); // the shared seat is empty until this person returns
    ws._roomCode = room.code;
    ws._role = 'follower';
    room.followers.add(ws);
    changed = true;
  }
  // The leader's device takes the seat when it is free (as in the shared kolędowanie: a second device sings along).
  if (room.leaderMemberId === ws._memberId && room.leaderWs !== ws && !(room.leaderWs && room.leaderWs.readyState === WS_OPEN)) {
    room.followers.delete(ws);
    room.leaderWs = ws;
    ws._role = 'leader';
    room.leaderGoneAt = null;
    changed = true;
  }
  sendHomeJoined(ws, room);
  if (changed) {
    broadcastPresence(room);
    pushAdminHomes();
  }
}

/** Back in the shared kolędowanie. An owner (or borrower) whose seat stayed empty meanwhile sits in it again. */
function returnToShared(ws) {
  // Said first, with the shared schedule: in Orszak mode no session follows on the socket (the phone is told to poll),
  // so without this it would keep the home and the home's „always active, live connection” schedule.
  sendJson(ws, { type: 'home_out', schedule: session.schedule() });
  const d = session.data;
  const mine = (ws._isOwner && d.holder === 'owner') || (d.holder === 'borrower' && d.holderMemberId === ws._memberId && !ws._isOwner);
  if (mine && !holderOpen() && !shouldMoveToCue(ws)) {
    takeBatonSeat(ws);
    sendSessionJoined(ws);
    sendJson(ws, { type: 'baton', ...batonView(ws) });
    broadcastPresence(liveRoom);
    return;
  }
  attachToSession(ws);
}

function joinHome(memberId, room, already = null) {
  memberHome.set(memberId, room.code);
  room.members.add(memberId);
  for (const w of [...(memberSockets.get(memberId) || [])]) if (w !== already && w.readyState === WS_OPEN) attachToHome(w, room);
  homeStore.changed();
  pushAdminHomes();
}

function leaveHome(memberId, room) {
  room.members.delete(memberId);
  room.askedAt.delete(memberId);
  memberHome.delete(memberId);
  for (const w of [...(memberSockets.get(memberId) || [])]) if (w.readyState === WS_OPEN) returnToShared(w);
  homeStore.changed();
  pushAdminHomes();
}

/** The leader ended it, the admin stopped it, or it was abandoned: everyone returns to the shared kolędowanie. */
function endHome(room, why) {
  const sockets = homeSockets(room);
  const leaderName = memberName(room.leaderMemberId);
  for (const id of room.members) memberHome.delete(id);
  rooms.delete(room.code);
  for (const w of sockets) {
    sendJson(w, { type: 'home_ended', leaderName, why, you: w._memberId === room.leaderMemberId });
    returnToShared(w);
  }
  homeStore.changed();
  pushAdminHomes();
}

/** Leading moves to another person in the same kolędowanie domowe. The song, beat and seq stay. */
function transferHomeLead(room, targetId) {
  const next = [...room.followers].find((w) => w._memberId === targetId && w.readyState === WS_OPEN);
  if (!next) return false;
  const prev = room.leaderWs;
  if (prev && prev !== next) {
    room.followers.add(prev);
    prev._role = 'follower';
  }
  room.followers.delete(next);
  room.leaderWs = next;
  next._role = 'leader';
  room.leaderMemberId = targetId;
  room.leaderGoneAt = null;
  room.askedAt.clear();
  room.lastActivity = Date.now();
  for (const w of homeSockets(room)) sendHomeJoined(w, room); // everyone learns who leads now
  broadcastPresence(room);
  homeStore.changed();
  pushAdminHomes();
  return true;
}

/** Why this member cannot start or join a kolędowanie domowe right now (null = can). */
function homeRefusal(ws) {
  if (!ws._memberId) return { code: 'NOT_ADMITTED', message: 'Najpierw wejdź do kolędowania.' };
  if (session.isScaleMode()) return { code: 'HOME_OFF', message: 'Podczas Orszaku kolędowanie domowe jest wyłączone.' };
  const sockets = memberSockets.get(ws._memberId) || new Set();
  // The shared conductor leaves only between carols: a pause mid-song and Dyrygent mode (never „playing”) are mid-carol.
  if (liveRoom.leaderWs && sockets.has(liveRoom.leaderWs) && carolBegun(liveRoom.state)) {
    return { code: 'HOME_BUSY', message: 'Prowadzisz teraz kolędę we wspólnym kolędowaniu. Najpierw ją dokończ albo wybierz następną.' };
  }
  const mine = homeOf(ws._memberId);
  if (mine && mine.leaderMemberId === ws._memberId && homeSockets(mine).some((w) => w._memberId !== ws._memberId)) {
    return { code: 'HOME_LEADING', message: 'Prowadzisz kolędowanie domowe. Najpierw je zakończ albo przekaż prowadzenie.' };
  }
  return null;
}

/** Leave whatever kolędowanie domowe the member is in (ending one they lead alone), before entering another. */
function leaveCurrentHome(memberId) {
  const cur = homeOf(memberId);
  if (!cur) return;
  if (cur.leaderMemberId === memberId) endHome(cur, 'left');
  else leaveHome(memberId, cur);
}

/** A newcomer invited by someone who is in a kolędowanie domowe starts in it (the socket attaches right after). */
function admitToInvitersHome(childId, inviterId) {
  const room = homeOf(inviterId);
  if (!room || session.isScaleMode()) return;
  memberHome.set(childId, room.code);
  room.members.add(childId);
  homeStore.changed();
}

function adminHomesView() {
  return homeRooms().map((r) => ({
    code: r.code,
    leaderName: memberName(r.leaderMemberId),
    people: getParticipantCount(r),
    songTitle: carolInfoById.get(r.state.songId)?.title || '',
    playing: Boolean(r.state.isPlaying),
  }));
}
function pushAdminHomes() {
  if (!adminSockets.size) return;
  const payload = { type: 'admin_homes', homes: adminHomesView() };
  for (const w of adminSockets) sendJson(w, payload);
}

/** WS messages of kolędowanie domowe. @returns {boolean} handled */
function handleHomeMessage(ws, msg, now) {
  if (typeof msg.type !== 'string' || !msg.type.startsWith('home_')) return false;
  const fail = (e) => sendJson(ws, { type: 'error', ...e });
  if (!ws._memberId) {
    fail({ code: 'NOT_ADMITTED', message: 'Najpierw wejdź do kolędowania.' });
    return true;
  }
  const me = ws._memberId;
  const room = homeOf(me);

  if (msg.type === 'home_start') {
    if (room && room.leaderMemberId === me) {
      attachToHome(ws, room); // a second tap, a reload
      return true;
    }
    const no = homeRefusal(ws);
    if (no) return fail(no), true;
    leaveCurrentHome(me);
    const created = {
      code: newHomeId((id) => rooms.has(id)),
      home: true,
      leaderMemberId: me,
      members: new Set(),
      state: createInitialState(),
      seq: 0,
      createdAt: now,
      lastActivity: now,
      leaderGoneAt: null,
      leaderWs: null,
      followers: new Set(),
      askedAt: new Map(),
    };
    rooms.set(created.code, created);
    memberHome.set(me, created.code);
    created.members.add(me);
    attachToHome(ws, created); // this device leads; the member's other devices follow
    joinHome(me, created, ws);
    return true;
  }

  // An existing member opened someone's invite: land in the kolędowanie domowe that person is in. Their own invite,
  // an inviter who is in none, or the one they are already in: nothing happens (an iPhone reloads its own address).
  if (msg.type === 'home_join_invite') {
    const inviter = typeof msg.token === 'string' ? graph.resolveInviteToken(msg.token)?.inviter : null;
    const target = inviter && inviter.id !== me ? homeOf(inviter.id) : null;
    if (!target || target === room) return true;
    const no = homeRefusal(ws);
    if (no) return fail(no), true;
    leaveCurrentHome(me);
    joinHome(me, target);
    sendJson(ws, { type: 'home_joined', leaderName: memberName(target.leaderMemberId) });
    return true;
  }

  if (!room) {
    attachToSession(ws); // it ended meanwhile: show where the person is now
    return true;
  }
  const leads = room.leaderMemberId === me;

  if (msg.type === 'home_leave') {
    // Only a singer leaves this way. The leader ends it with „Zakończ” (home_end, behind the second-tap confirm);
    // a stray home_leave from any device of theirs changes nothing and shows that device where it is.
    if (leads) sendHomeJoined(ws, room);
    else leaveHome(me, room);
    return true;
  }
  if (msg.type === 'home_end') {
    if (leads) endHome(room, 'leader');
    else sendHomeJoined(ws, room);
    return true;
  }
  if (msg.type === 'home_people') {
    // For „Przekaż prowadzenie”: the people here now, by the name they entered. Only the leader gets it.
    if (!leads) return true;
    const seen = new Set([me]);
    const people = [];
    for (const w of homeSockets(room)) {
      if (!w._memberId || seen.has(w._memberId)) continue;
      seen.add(w._memberId);
      people.push({ id: w._memberId, name: memberName(w._memberId) });
    }
    sendJson(ws, { type: 'home_people', people });
    return true;
  }
  if (msg.type === 'home_give') {
    // any device of the leader may hand over: it is the same person's consent
    if (!leads) return fail({ code: 'NOT_LEADER', message: 'Tylko prowadzący może przekazać prowadzenie.' }), true;
    if (typeof msg.memberId !== 'string' || msg.memberId === me || !transferHomeLead(room, msg.memberId)) {
      fail({ code: 'HOME_GONE', message: 'Tej osoby nie ma już w kolędowaniu domowym.' });
    }
    return true;
  }
  if (msg.type === 'home_ask') {
    if (leads) return true;
    const leaderWs = room.leaderWs && room.leaderWs.readyState === WS_OPEN ? room.leaderWs : null;
    if (!leaderWs) return fail({ code: 'HOME_NO_LEADER', message: 'Prowadzący jest teraz niedostępny. Spróbuj za chwilę.' }), true;
    const gaps = (room.askGapAt ||= new Map());
    if (now - (gaps.get(me) || 0) < HOME_ASK_GAP) {
      // asked a moment ago: still on the leader's screen, or just declined
      sendJson(ws, { type: room.askedAt.has(me) ? 'home_ask_sent' : 'home_ask_declined' });
      return true;
    }
    gaps.set(me, now);
    room.askedAt.set(me, now); // open requests only: home_answer accepts nothing else
    sendJson(leaderWs, { type: 'home_asked', memberId: me, name: memberName(me) });
    sendJson(ws, { type: 'home_ask_sent' });
    return true;
  }
  if (msg.type === 'home_answer') {
    if (!leads || room.leaderWs !== ws || typeof msg.memberId !== 'string' || !room.askedAt.has(msg.memberId)) return true;
    room.askedAt.delete(msg.memberId); // answered once: a declined request cannot be accepted later
    if (msg.yes === true) {
      if (!transferHomeLead(room, msg.memberId)) fail({ code: 'HOME_GONE', message: 'Tej osoby nie ma już w kolędowaniu domowym.' });
    } else {
      (room.askGapAt ||= new Map()).set(msg.memberId, now); // the gap starts again from the answer
      sendToMember(msg.memberId, { type: 'home_ask_declined' });
    }
    return true;
  }
  return true;
}

const ICON_SIZES = [48, 72, 96, 128, 144, 180, 192, 256, 384, 512];

function getAnnouncement() {
  try {
    if (fs.existsSync(ANNOUNCEMENT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ANNOUNCEMENT_FILE, 'utf8'));
      return { text: String(parsed.text || ''), updatedAt: parsed.updatedAt || null };
    }
  } catch {
    // ignore
  }
  return { text: '', updatedAt: null };
}

function saveAnnouncement(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 220);
  const data = { text: clean, updatedAt: clean ? new Date().toISOString() : null };
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ANNOUNCEMENT_FILE, JSON.stringify(data), 'utf8');
  return data;
}

function broadcastAnnouncement(ann) {
  const payload = JSON.stringify({ type: 'announcement', ...ann });
  for (const ws of wss.clients) {
    if (ws.readyState === WS_OPEN) ws.send(payload);
  }
}

function getLogoMeta() {
  try {
    if (fs.existsSync(LOGO_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOGO_META_FILE, 'utf8'));
      return { custom: Boolean(parsed.custom), version: Number(parsed.version) || 1 };
    }
  } catch {
    // ignore
  }
  return { custom: fs.existsSync(LOGO_512_FILE), version: 1 };
}

function saveLogoMeta(meta) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOGO_META_FILE, JSON.stringify(meta), 'utf8');
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function buildManifestJson(startUrl = '/') {
  const meta = getLogoMeta();
  const v = meta.version;
  const icons = [];
  for (const sz of ICON_SIZES) {
    icons.push({
      src: `/api/logo/${sz}.png?v=${v}`,
      sizes: `${sz}x${sz}`,
      type: 'image/png',
      purpose: 'any',
    });
  }
  icons.push(
    {
      src: `/api/logo/192.png?v=${v}`,
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: `/api/logo/512.png?v=${v}`,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/badge-monochrome.png',
      sizes: '96x96',
      type: 'image/png',
      purpose: 'monochrome',
    }
  );
  if (!meta.custom) {
    icons.push({
      src: `/icons/icon.svg?v=${v}`,
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any',
    });
  }

  return {
    id: '/',
    name: 'Cantare — śpiewniki na żywo',
    short_name: 'Cantare',
    description: 'Zsynchronizowane wspólne kolędowanie na żywo z ekspresyjnym tekstem i podkładem.',
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#0b0e14',
    theme_color: '#0b0e14',
    lang: 'pl',
    icons,
  };
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === '/api/adeste') return adeste(req, res, readJsonBody, packStore.publicSong);
  if (adminAuth.handle(req, res, urlObj)) return;
  if (packStore.handle(req, res, urlObj)) return;

  // Cue plane (D1): tiny, edge-cacheable for 1 s, ETag covers seq + the time-dependent flag bits.
  if (pathname === '/cue.bin' && (req.method === 'GET' || req.method === 'HEAD')) {
    const buf = currentCue();
    const etag = `W/"${buf.readUInt32LE(4)}.${buf[1]}"`;
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'public, max-age=0, s-maxage=1',
      ETag: etag,
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    headers['Content-Length'] = String(buf.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : buf);
    return;
  }

  // Idempotent HTTP join (S12, D6): the client makes its own memberToken and may retry forever.
  if (pathname === '/api/join' && req.method === 'POST') {
    if (shed.overloaded()) {
      const ra = shed.retryAfterSec();
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(ra) });
      res.end(JSON.stringify({ ok: false, error: 'BUSY', retryAfterSec: ra }));
      return;
    }
    const release = shed.enter();
    readJsonBody(req, 4096)
      .catch(() => null)
      .then((body) => {
        try {
          handleJoin(res, body);
        } finally {
          release();
        }
      });
    return;
  }

  // HTTP heartbeat for polling phones (S11, D5): body "<memberToken>:<0|1>" (sendBeacon-friendly) or JSON.
  // Answer: the next interval in seconds as plain text. Nothing is stored beyond memory.
  if (pathname === '/api/hb' && req.method === 'POST') {
    let raw = '';
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= 512) raw += c;
    });
    req.on('end', () => {
      let token = '';
      let visible = true;
      const t = raw.trim();
      if (t.startsWith('{')) {
        try {
          const b = JSON.parse(t);
          token = String(b.memberToken || '');
          visible = b.v !== 0 && b.v !== '0' && b.v !== false;
        } catch {
          /* fall through */
        }
      } else {
        const i = t.lastIndexOf(':');
        token = i > 0 ? t.slice(0, i) : t;
        visible = i > 0 ? t.slice(i + 1) !== '0' : true;
      }
      const node = size <= 512 ? graph.findByMemberToken(token) : null;
      if (!node) {
        const moved = size <= 512 && graph.isMovedToken(token);
        res.writeHead(moved ? 410 : 404, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
        res.end('0');
        return;
      }
      const before = presence.onlineCount();
      presence.beat(node.id, visible);
      if (presence.onlineCount() !== before) scheduleAdminGraph();
      const body = String(presence.intervalSec(presence.onlineCount() + getWsOnlineCount()));
      res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain', 'Content-Length': String(body.length) });
      res.end(body);
    });
    return;
  }

  // Origin clock fallback when /cdn-cgi/trace is absent (D4): ms epoch as plain text, never cached.
  if (pathname === '/api/time') {
    const body = String(Date.now());
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'Content-Length': String(body.length) });
    res.end(body);
    return;
  }

  // Build version endpoint (REQ-autoupdate): cheap ETag/304 check for /admin and diagnostics.
  if (pathname === '/api/version' && (req.method === 'GET' || req.method === 'HEAD')) {
    const info = buildTracker.getInfo();
    const etag = `"${info.build}"`;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      ETag: etag,
    };
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(/\s*,\s*/).some((t) => t.replace(/^W\//, '') === etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const body = JSON.stringify({ ok: true, ...info });
    headers['Content-Length'] = String(Buffer.byteLength(body));
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname === '/api/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        members: graph.data.nodes.length, // O(1): no admin graph build per healthcheck
        uptimeSec: Math.round(process.uptime()),
        serverTime: Date.now(),
      })
    );
    return;
  }

  if (pathname === '/manifest.webmanifest') {
    res.writeHead(200, {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    // ?s=<claim address>: the manifest an iPhone reads at „Do ekranu początkowego” starts the app at that address.
    const s = urlObj.searchParams.get('s') || '';
    res.end(JSON.stringify(buildManifestJson(INSTALL_START_RE.test(s) ? s : '/'), null, 2));
    return;
  }

  if (pathname === '/api/logo/meta') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true, ...getLogoMeta() }));
    return;
  }

  const logoMatch = /^\/api\/logo\/(\d+)\.png$/.exec(pathname);
  if (logoMatch || pathname === '/api/logo') {
    const requestedSize = logoMatch ? Number(logoMatch[1]) : 192;
    const meta = getLogoMeta();
    if (meta.custom && fs.existsSync(LOGO_512_FILE)) {
      const target = requestedSize <= 192 && fs.existsSync(LOGO_192_FILE) ? LOGO_192_FILE : LOGO_512_FILE;
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-cache',
      });
      res.end(fs.readFileSync(target));
      return;
    }
    const nearest = ICON_SIZES.includes(requestedSize) ? requestedSize : 192;
    serveFile(req, res, path.join(PUBLIC_DIR, 'icons', `icon-${nearest}.png`));
    return;
  }

  if (pathname === '/api/admin/logo' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
      return;
    }
    readJsonBody(req)
      .then((body) => {
        const b512 = String(body.png512 || '').replace(/^data:image\/png;base64,/, '');
        const b192 = String(body.png192 || b512).replace(/^data:image\/png;base64,/, '');
        if (!b512) throw new Error('EMPTY_LOGO');
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(LOGO_512_FILE, Buffer.from(b512, 'base64'));
        fs.writeFileSync(LOGO_192_FILE, Buffer.from(b192, 'base64'));
        const prev = getLogoMeta();
        const next = { custom: true, version: prev.version + 1 };
        saveLogoMeta(next);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, ...next }));
      })
      .catch((err) => {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      });
    return;
  }

  if (pathname === '/api/admin/logo' && req.method === 'DELETE') {
    if (!isAdminAuthorized(req, urlObj)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
      return;
    }
    try {
      if (fs.existsSync(LOGO_512_FILE)) fs.unlinkSync(LOGO_512_FILE);
      if (fs.existsSync(LOGO_192_FILE)) fs.unlinkSync(LOGO_192_FILE);
    } catch {
      // ignore
    }
    const prev = getLogoMeta();
    const next = { custom: false, version: prev.version + 1 };
    saveLogoMeta(next);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, ...next }));
    return;
  }

  if (pathname === '/api/admin/announcement' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
      return;
    }
    readJsonBody(req, 64 * 1024)
      .then((body) => {
        const ann = saveAnnouncement(body.text || '');
        broadcastAnnouncement(ann);
        configChanged();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, ...ann }));
      })
      .catch((err) => {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      });
    return;
  }

  if (pathname === '/api/admin/homes' && req.method === 'GET') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    return sendHttpJson(res, 200, { ok: true, homes: adminHomesView() });
  }
  if (pathname === '/api/admin/home/end' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const room = typeof body?.code === 'string' ? rooms.get(body.code) : null;
        if (room && room.home) endHome(room, 'admin');
        sendHttpJson(res, 200, { ok: true, homes: adminHomesView() }); // already gone = done
      });
    return;
  }

  if (pathname === '/api/admin/owner-ticket' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    const root = graph.getRoot();
    const t = tickets.mint('owner', root.id, session.data.conductorEpoch);
    return sendHttpJson(res, 200, { ok: true, ...t, path: `/c/${t.ticket}` });
  }

  if (pathname === '/api/admin/playlist' && req.method === 'GET') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    return sendHttpJson(res, 200, { ok: true, ...playlistForAdmin() });
  }
  // Whole-list edit (reorder, remove, add) with the revision the device last saw; „add” appends one carol.
  if ((pathname === '/api/admin/playlist' || pathname === '/api/admin/playlist/add') && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    return readJsonBody(req, 16 * 1024)
      .then((body) => {
        const cur = session.data.playlist;
        const r = pathname.endsWith('/add') ? appendToPlaylist(cur, body?.id, isKnownCarol) : editPlaylist(cur, body, isKnownCarol);
        if (r.status === 200 && r.playlist !== cur) savePlaylist(r.playlist);
        const view = playlistForAdmin();
        if (r.status === 200) return sendHttpJson(res, 200, { ok: true, already: Boolean(r.already), ...view });
        return sendHttpJson(res, r.status, { ok: false, error: r.error, ...view });
      })
      .catch(() => sendHttpJson(res, 400, { ok: false, error: 'BAD_REQUEST' }));
  }

  if (pathname === '/api/admin/reclaim' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    // Admin reclaim takes conducting away from EVERYONE: borrower and owner alike. Ownership itself is
    // revoked (token cleared, so a reconnect cannot regain it) and open codes die. Nobody conducts
    // until a new „Ustaw prowadzącego” code is used.
    revokeAllConducting();
    return sendHttpJson(res, 200, { ok: true, ...adminSessionView() });
  }

  // ADMIN 0.17.5 „Przejmij prowadzenie”: a one-time ticket bound to the current epoch. /admin goes to /c/<ticket> in
  // the same tab; the revoke happens when that device's socket claims (handoff_claim), not here, so a tap that never
  // loads leaves the current conductor conducting.
  if (pathname === '/api/admin/takeover' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    const root = graph.getRoot();
    const t = tickets.mint('takeover', root.id, session.data.conductorEpoch);
    // rootMemberToken (to the authed admin only, never in a URL): a device with no member token of its own signs in
    // as root through same-origin localStorage, like „Wejdź jako root”. A device that already has one keeps it.
    return sendHttpJson(res, 200, { ok: true, ...t, path: `/c/${t.ticket}`, rootMemberToken: root.memberToken });
  }

  // Owner request 09:23: the admin picks the conductor in the tree, no QR. Same revoke path as admin reclaim
  // (previous owner and borrower lose it), then the member's online device becomes the owner at once.
  if (pathname === '/api/admin/assign-conductor' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const memberId = typeof body?.memberId === 'string' ? body.memberId : '';
        if (!memberId || !graph.findById(memberId)) return sendHttpJson(res, 404, { ok: false, error: 'UNKNOWN_MEMBER' });
        const target = liveSocketOf(memberId);
        if (!target) return sendHttpJson(res, 409, { ok: false, error: 'OFFLINE' });
        if (homeOf(memberId)) {
          return sendHttpJson(res, 409, { ok: false, error: 'IN_HOME', message: `${memberName(memberId)} jest teraz w kolędowaniu domowym.` });
        }
        revokeAllConducting();
        giveOwnership(target);
        sendHttpJson(res, 200, { ok: true, ...adminSessionView() });
      });
    return;
  }

  // REQ-transfer: "Przenieś moją aplikację na inne urządzenie". Body {memberToken}. A new token each time the
  // sheet opens; the previous one dies. Valid 10 min, single use.
  if (pathname === '/api/transfer' && req.method === 'POST') {
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const token = typeof body?.memberToken === 'string' ? body.memberToken : '';
        const node = graph.findByMemberToken(token);
        if (!node) {
          const moved = graph.isMovedToken(token);
          return sendHttpJson(res, moved ? 410 : 404, { ok: false, error: moved ? 'MOVED' : 'UNKNOWN_MEMBER' });
        }
        const t = moveTickets.mint(node.id);
        sendHttpJson(res, 200, { ok: true, token: t.token, path: `/m/${t.token}`, expiresAt: t.expiresAt });
      });
    return;
  }

  // iPhone install claim. Body {memberToken, have?}: `have` is the claim this Safari already keeps; if it is still
  // unused it is returned again (a reload must not kill the address already saved on the home screen).
  if (pathname === '/api/install-link' && req.method === 'POST') {
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const token = typeof body?.memberToken === 'string' ? body.memberToken : '';
        const node = graph.findByMemberToken(token);
        if (!node) {
          const moved = graph.isMovedToken(token);
          return sendHttpJson(res, moved ? 410 : 404, { ok: false, error: moved ? 'MOVED' : 'UNKNOWN_MEMBER' });
        }
        const have = typeof body?.have === 'string' && MOVE_TOKEN_RE.test(body.have) ? body.have : '';
        if (have && installTickets.isLive(have, node.id)) {
          return sendHttpJson(res, 200, { ok: true, token: have, expiresAt: installTickets.expiresAt(have) });
        }
        const t = installTickets.mint(node.id);
        sendHttpJson(res, 200, { ok: true, token: t.token, expiresAt: t.expiresAt });
      });
    return;
  }
  // The installed app opened the claim address: it gets the same member credential. Nobody is signed out.
  if (pathname === '/api/install-link/claim' && req.method === 'POST') {
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const t = typeof body?.token === 'string' && MOVE_TOKEN_RE.test(body.token) ? body.token : '';
        const memberId = t ? installTickets.consume(t) : null;
        const node = memberId ? graph.findById(memberId) : null;
        if (!node) return sendHttpJson(res, 404, { ok: false, error: 'INSTALL_INVALID' });
        sendHttpJson(res, 200, { ok: true, memberToken: node.memberToken, profile: graph.getMemberProfile(node), activeRoomCode: SESSION_CODE });
      });
    return;
  }

  // The other device opened /m/<token>: it becomes this member (same node), the old device is signed out.
  if (pathname === '/api/transfer/claim' && req.method === 'POST') {
    readJsonBody(req, 1024)
      .catch(() => null)
      .then((body) => {
        const t = typeof body?.token === 'string' && MOVE_TOKEN_RE.test(body.token) ? body.token : '';
        // The new device makes its own credential and keeps it before asking (like /api/join), so a reload
        // mid-request cannot lose the member: a retry with a credential that already landed gets the same answer.
        const wanted = typeof body?.memberToken === 'string' && MEMBER_TOKEN_RE.test(body.memberToken) ? body.memberToken : null;
        const landed = wanted ? graph.findByMemberToken(wanted) : null;
        if (landed) {
          return sendHttpJson(res, 200, { ok: true, memberToken: wanted, ...moveCredentials(landed), profile: graph.getMemberProfile(landed), activeRoomCode: SESSION_CODE });
        }
        const memberId = t ? moveTickets.consume(t) : null;
        const node = memberId ? graph.findById(memberId) : null;
        if (!node) {
          return sendHttpJson(res, 404, {
            ok: false,
            error: 'MOVE_INVALID',
            message: 'Ten kod przeniesienia wygasł albo został już użyty. Otwórz go ponownie na starym urządzeniu.',
          });
        }
        moveMemberToNewDevice(node, wanted && !graph.isMovedToken(wanted) ? wanted : null);
        sendHttpJson(res, 200, {
          ok: true,
          memberToken: node.memberToken,
          ...moveCredentials(node),
          profile: graph.getMemberProfile(node),
          activeRoomCode: SESSION_CODE,
        });
      });
    return;
  }

  if (pathname === '/api/config' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=5',
    });
    res.end(JSON.stringify(buildConfig()));
    return;
  }

  if (pathname === '/api/admin/labels' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    readJsonBody(req, 64 * 1024)
      .catch(() => null)
      .then((body) => {
        const r = labels.update(body?.labels);
        if (!r.ok) {
          const message = r.error === 'FORBIDDEN_WORD' ? 'W interfejsie piszemy „kolędowanie”.' : 'Nieprawidłowa etykieta.';
          return sendHttpJson(res, 400, { ...r, message });
        }
        configChanged();
        sendHttpJson(res, 200, { ok: true, labels: labels.get(), configVer: session.data.configVer });
      });
    return;
  }

  if (pathname === '/api/admin/color-check' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    readJsonBody(req, 4096)
      .catch(() => ({}))
      .then((body) => {
        const now = Date.now();
        const s = liveRoom.state;
        if (body && body.stop) {
          s.colorCheckUntilMs = 0;
        } else {
          const stepMs = 3000;
          s.colorCheckStartMs = now + Math.max(300, effectiveLeadMs());
          s.colorCheckStepMs = stepMs;
          s.colorCheckUntilMs = s.colorCheckStartMs + stepMs * 3;
        }
        broadcastSessionState(now);
        sendHttpJson(res, 200, { ok: true, colorCheckStartMs: s.colorCheckStartMs, colorCheckUntilMs: s.colorCheckUntilMs, serverTime: now });
      });
    return;
  }

  if (pathname === '/api/admin/session' && req.method === 'POST') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    readJsonBody(req, 4096)
      .catch(() => null)
      .then((body) => {
        if (!body || typeof body !== 'object') return sendHttpJson(res, 400, { ok: false, error: 'INVALID_JSON' });
        // „Aktywuj kolędowanie” / „Zakończ kolędowanie” (team/GOSPEL.md §1): no new state, the buttons write the
        // schedule. Both take effect one lead from now, so every phone switches screens at the same moment.
        let change = { startAt: body.startAt, endAt: body.endAt, leadMs: body.leadMs, syncMode: body.syncMode };
        if (body.action === 'activate' || body.action === 'end') {
          const at = Date.now() + session.effectiveLeadMs();
          const startsLater = session.data.startAt !== null && session.data.startAt >= at;
          change = body.action === 'activate' ? { startAt: at, endAt: null } : { startAt: startsLater ? null : undefined, endAt: at };
          if (body.action === 'end') stopSongAt(at);
          else clearTimeout(stopSongTimer); // activated again before the end arrived: nothing is stopped
        } else if (body.action !== undefined) {
          return sendHttpJson(res, 400, { ok: false, error: 'BAD_ACTION' });
        }
        const err = session.setSchedule(change);
        if (err) return sendHttpJson(res, 400, { ok: false, error: 'BAD_SCHEDULE', message: err });
        const payload = { type: 'schedule', schedule: session.schedule(), serverTime: Date.now() };
        for (const w of sessionSockets()) sendJson(w, payload);
        configChanged();
        broadcastAdminSession();
        sendHttpJson(res, 200, { ok: true, ...adminSessionView() });
      });
    return;
  }

  if (pathname === '/api/admin/session' && req.method === 'GET') {
    if (!isAdminAuthorized(req, urlObj)) return sendHttpJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    return sendHttpJson(res, 200, { ok: true, ...adminSessionView() });
  }

  if (pathname === '/api/admin/graph') {
    if (!isAdminAuthorized(req, urlObj)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
      return;
    }
    const root = graph.getRoot();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        graph: graph.getAdminGraph(getOnlineMemberIds(), getVisibleMemberIds()),
        rootMemberToken: root.memberToken,
      })
    );
    return;
  }

  if (pathname === '/sw.js' && (req.method === 'GET' || req.method === 'HEAD')) {
    serveSw(req, res);
    return;
  }

  if (pathname === '/admin' || pathname === '/admin/') {
    serveAdminHtml(req, res);
    return;
  }

  if (pathname === '/adeste/sw.js' || pathname === '/adeste/orszak/sw.js') {
    const info = buildTracker.getInfo();
    return serveStatic(req, res, path.join(PUBLIC_DIR, pathname), {
      contentType: MIME_TYPES['.js'], cacheControl: 'no-cache', stamp: info.build,
      transform: src => src.replace('__BUILD_STAMP__', info.stamp),
    });
  }
  if (pathname === '/adeste/orszak' || pathname === '/adeste/orszak/') {
    res.writeHead(302, { Location: '/adeste/orszak/index.html', 'Cache-Control': 'no-store' });
    return res.end();
  }
  const adesteHome = pathname === '/' && ['adeste.art', 'www.adeste.art'].includes(urlObj.hostname);
  if (adesteHome || pathname === '/adeste/' || pathname === '/adeste') {
    res.writeHead(302, { Location: '/adeste/index.html', 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (pathname === '/' || pathname === '/index.html') return serveIndex(req, res, urlObj);

  // Static file resolution with traversal protection
  const normalized = path.normalize(pathname);
  const candidate = path.resolve(PUBLIC_DIR, `.${normalized}`);

  if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveFile(req, res, candidate, urlObj);
    return;
  }

  // SPA fallback for /i/LINK_TOKEN, /q/QR_TOKEN, /c/HANDOFF_TICKET (and legacy /r/CODE)
  if (!path.extname(pathname)) return serveIndex(req, res, urlObj);

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

const wss = new LiteWebSocketServer({ server, path: '/ws' });

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function createInitialState() {
  return {
    songId: 'cicha-noc',
    mode: 'auto', // 'auto' | 'conductor'
    isPlaying: false,
    startBeat: 0,
    startedAtServerMs: 0,
    bpm: 112,
    tempoScale: 1.0,
    manualLineIndex: 0,
    manualWordIndex: -1,
    showChords: false,
    audioPolicy: 'leader-only', // 'all' | 'leader-only' (singers have no mute button)
    kamertonNonce: 0,
    kamertonAtServerMs: 0,
    colorCheckStartMs: 0,
    colorCheckStepMs: 3000,
    colorCheckUntilMs: 0,
  };
}

function getParticipantCount(room) {
  let count = room.followers.size;
  if (room.leaderWs && room.leaderWs.readyState === WS_OPEN) {
    count += 1;
  }
  return count;
}

function broadcastToRoom(room, payload) {
  const msg = JSON.stringify(payload);
  if (room.leaderWs && room.leaderWs.readyState === WS_OPEN) {
    room.leaderWs.send(msg);
  }
  for (const follower of room.followers) {
    if (follower.readyState === WS_OPEN) {
      follower.send(msg);
    }
  }
}

function broadcastPresence(room) {
  broadcastToRoom(room, {
    type: 'presence',
    participantCount: getParticipantCount(room),
    leaderConnected: Boolean(room.leaderWs && room.leaderWs.readyState === WS_OPEN),
  });
}

function computeCurrentBeat(state, nowMs) {
  if (!state.isPlaying) return state.startBeat;
  const elapsedSec = Math.max(0, (nowMs - state.startedAtServerMs) / 1000);
  const beatsPerSec = (state.bpm * state.tempoScale) / 60;
  return state.startBeat + elapsedSec * beatsPerSec;
}

function detachClientFromRoom(ws) {
  const code = ws._roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws._roomCode = null;
  ws._role = null;
  if (!room) return;

  if (room.leaderWs === ws) {
    room.leaderWs = null;
  } else {
    room.followers.delete(ws);
  }
  room.lastActivity = Date.now();
  broadcastPresence(room);
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws._roomCode = null;
  ws._role = null;
  ws._memberId = null;

  const currentAnn = getAnnouncement();
  if (currentAnn.text) {
    sendJson(ws, { type: 'announcement', ...currentAnn });
  }

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    // 1-byte heartbeat (D5): "1" = page visible, "0" = hidden. Echoed. The bit lives on the socket only.
    if (raw.length === 1 && (raw[0] === 0x31 || raw[0] === 0x30)) {
      ws.isAlive = true;
      const visible = raw[0] === 0x31;
      const changed = (ws._visible !== false) !== visible;
      ws._visible = visible;
      ws.send(visible ? '1' : '0');
      if (changed && ws._memberId) scheduleAdminGraph();
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }

    const now = Date.now();

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', t0: msg.t0, serverTime: now });
      return;
    }

    // ==================== ADMIN GRAPH LIVE SUBSCRIPTION ====================
    if (msg.type === 'admin_subscribe') {
      if (!adminAuth.isAdminMessage(msg)) {
        sendJson(ws, { type: 'admin_error', message: 'Nieprawidłowy PIN albo sesja wygasła. Zaloguj się ponownie.' });
        return;
      }
      adminSockets.add(ws);
      const root = graph.getRoot();
      sendJson(ws, {
        type: 'admin_graph_update',
        graph: graph.getAdminGraph(getOnlineMemberIds(), getVisibleMemberIds()),
        rootMemberToken: root.memberToken,
        announcement: getAnnouncement(),
      });
      sendJson(ws, { type: 'admin_session', ...adminSessionView() }); // G8: the tree marks who conducts from the first frame
      sendJson(ws, { type: 'admin_playlist', ...playlistForAdmin() });
      sendJson(ws, { type: 'admin_homes', homes: adminHomesView() });
      return;
    }

    // ==================== INVITE CHAIN AUTH & NAME/ANON LOGIN ====================
    if (msg.type === 'auth_member') {
      const node = graph.findByMemberToken(msg.memberToken);
      if (!node) {
        sendJson(ws, { type: graph.isMovedToken(msg.memberToken) ? 'member_moved' : 'member_unauthed' });
        return;
      }
      bindMemberSocket(ws, node.id);
      applyBatonCredentials(ws, msg);
      // Always the single kolędowanie: a legacy room must never pull a subtree out of it (gate note on S3).
      const activeRoomCode = SESSION_CODE;
      sendJson(ws, {
        type: 'member_authed',
        profile: graph.getMemberProfile(node),
        activeRoomCode,
      });
      attachToSession(ws);
      scheduleAdminGraph();
      return;
    }

    if (msg.type === 'create_invite_link') {
      if (!ws._memberId) {
        sendJson(ws, { type: 'error', code: 'NOT_ADMITTED', message: 'Brak dostępu.' });
        return;
      }
      const created = graph.createCustomLink(ws._memberId, msg.label);
      const node = graph.findById(ws._memberId);
      sendToMember(ws._memberId, {
        type: 'member_profile',
        profile: graph.getMemberProfile(node),
        createdLink: created,
        notice: `Utworzono zaproszenie „${created.label}”.`,
      });
      scheduleAdminGraph();
      return;
    }

    if (msg.type === 'delete_invite_link') {
      if (!ws._memberId || !msg.token) return;
      graph.deleteCustomLink(ws._memberId, msg.token);
      const node = graph.findById(ws._memberId);
      sendToMember(ws._memberId, {
        type: 'member_profile',
        profile: graph.getMemberProfile(node),
        notice: 'Usunięto zaproszenie.',
      });
      scheduleAdminGraph();
      return;
    }

    if (msg.type === 'check_invite_token') {
      const resolved = resolveInviteOrTicket(msg.token);
      if (!resolved) {
        sendJson(ws, {
          type: 'invite_invalid',
          message: 'To zaproszenie jest nieprawidłowe.',
        });
        return;
      }
      sendJson(ws, {
        type: 'invite_ready',
        token: msg.token,
        inviterName: resolved.inviter.name || 'Anonim',
        label: resolved.link?.label || null,
      });
      return;
    }

    if (msg.type === 'claim_invite') {
      const resolved = resolveInviteOrTicket(msg.token);
      if (!resolved) {
        sendJson(ws, {
          type: 'invite_invalid',
          message: 'To zaproszenie jest nieprawidłowe.',
        });
        return;
      }

      const isAnon = Boolean(msg.anonymous);
      const cleanName = sanitizeLabel(msg.name, 40);
      if (!isAnon && !cleanName) {
        sendJson(ws, {
          type: 'error',
          code: 'NAME_REQUIRED',
          message: 'Podaj swoje imię albo wejdź anonimowo.',
        });
        return;
      }

      const method = msg.method === 'qr' ? 'qr' : 'link';
      const child = graph.admitChild(resolved.inviter.id, method, cleanName, isAnon, resolved.link);
      bindMemberSocket(ws, child.id);
      admitToInvitersHome(child.id, resolved.inviter.id);

      const activeRoomCode = SESSION_CODE;
      sendJson(ws, {
        type: 'invite_admitted',
        memberToken: child.memberToken,
        profile: graph.getMemberProfile(child),
        via: method,
        activeRoomCode,
      });
      attachToSession(ws);

      const refreshedInviter = graph.findById(resolved.inviter.id);
      sendToMember(resolved.inviter.id, {
        type: 'member_joined_notice',
        childId: child.id,
        childName: child.name,
        linkLabel: resolved.link?.label || null,
        method,
        profile: graph.getMemberProfile(refreshedInviter),
      });
      scheduleAdminGraph();
      return;
    }

    // ==================== CAROL ROOM SYNC ====================
    if (handleHomeMessage(ws, msg, now)) return;

    if (msg.type === 'handoff_create') {
      if (!ws._isOwner || !ws._memberId) {
        sendJson(ws, { type: 'error', code: 'NOT_OWNER', message: 'Tylko prowadzący może przekazać prowadzenie.' });
        return;
      }
      const t = tickets.mint('borrow', ws._memberId, session.data.conductorEpoch);
      sendJson(ws, { type: 'handoff_ticket', ...t, path: `/c/${t.ticket}` });
      return;
    }

    if (msg.type === 'handoff_claim') {
      if (!ws._memberId) {
        sendJson(ws, { type: 'error', code: 'NOT_ADMITTED', message: 'Najpierw wejdź do kolędowania.' });
        return;
      }
      if (homeOf(ws._memberId)) {
        // LEAD §3: never told „you conduct” without the controls. The code stays valid; the person stays where they are.
        sendJson(ws, { type: 'error', code: 'IN_HOME', message: 'Jesteś w kolędowaniu domowym. Najpierw wróć do wspólnego kolędowania.' });
        return;
      }
      const t = tickets.consume(msg.ticket);
      if (t && t.kind === 'takeover') {
        // Already this device's (a second tap, a reload): nothing to revoke, the conductor screen just opens.
        if (liveRoom.leaderWs === ws && ws._isOwner) {
          sendSessionJoined(ws, { ownerToken: session.data.ownerToken });
          return;
        }
        // First claim wins: any baton change since the tap (another admin device, a hand-off) makes it stale.
        if (t.epoch !== session.data.conductorEpoch) {
          sendJson(ws, { type: 'error', code: 'TAKEOVER_STALE', message: 'Prowadzi teraz inne urządzenie.' });
          return;
        }
        revokeAllConducting();
        giveOwnership(ws);
        return;
      }
      if (!t) {
        sendJson(ws, { type: 'error', code: 'HANDOFF_INVALID', message: 'Ten kod przekazania wygasł. Poproś o nowy.' });
        return;
      }
      if (t.kind === 'owner') {
        giveOwnership(ws);
      } else {
        if (ws._isOwner) {
          setBaton(ws, 'owner');
        } else {
          setBaton(ws, 'borrower');
        }
      }
      return;
    }

    if (msg.type === 'reclaim') {
      if (!ws._isOwner) {
        sendJson(ws, { type: 'error', code: 'NOT_OWNER', message: 'Tylko prowadzący może odebrać prowadzenie.' });
        return;
      }
      tickets.revokeBorrow();
      setBaton(ws, 'owner');
      return;
    }

    if (msg.type === 'join_session') {
      if (!ws._memberId) {
        sendJson(ws, { type: 'error', code: 'NOT_ADMITTED', message: 'Wejście tylko z zaproszenia.' });
        return;
      }
      attachToSession(ws);
      return;
    }

    if (msg.type === 'create_room') {
      detachClientFromRoom(ws);
      const code = generateRoomCode();
      const leaderToken = crypto.randomBytes(16).toString('hex');
      const room = {
        code,
        leaderToken,
        createdAt: now,
        lastActivity: now,
        state: createInitialState(),
        leaderWs: ws,
        followers: new Set(),
      };
      rooms.set(code, room);
      ws._roomCode = code;
      ws._role = 'leader';

      sendJson(ws, {
        type: 'room_joined',
        role: 'leader',
        code,
        leaderToken,
        state: room.state,
        participantCount: getParticipantCount(room),
        leaderConnected: true,
        serverTime: now,
      });
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');

      if (!code || !rooms.has(code)) {
        sendJson(ws, {
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: 'Nie znaleziono kolędowania o takim kodzie. Sprawdź kod u prowadzącego.',
        });
        return;
      }

      detachClientFromRoom(ws);
      const room = rooms.get(code);
      room.lastActivity = now;

      const isReclaimingLeader =
        typeof msg.leaderToken === 'string' &&
        msg.leaderToken.length > 0 &&
        msg.leaderToken === room.leaderToken;

      if (isReclaimingLeader) {
        if (room.leaderWs && room.leaderWs !== ws) {
          sendJson(room.leaderWs, {
            type: 'error',
            code: 'LEADER_TAKEN_OVER',
            message: 'Prowadzenie przejęto na innym urządzeniu.',
          });
          room.leaderWs._role = 'follower';
          room.followers.add(room.leaderWs);
        }
        room.leaderWs = ws;
        ws._role = 'leader';
      } else {
        room.followers.add(ws);
        ws._role = 'follower';
      }

      ws._roomCode = code;

      sendJson(ws, {
        type: 'room_joined',
        role: ws._role,
        code,
        leaderToken: isReclaimingLeader ? room.leaderToken : undefined,
        state: room.state,
        participantCount: getParticipantCount(room),
        leaderConnected: Boolean(room.leaderWs && room.leaderWs.readyState === WS_OPEN),
        serverTime: now,
      });
      broadcastPresence(room);
      return;
    }

    if (msg.type === 'leave_room') {
      detachClientFromRoom(ws);
      return;
    }

    if (msg.type === 'leader_action') {
      const code = ws._roomCode;
      if (!code) {
        // Never drop a conductor's press silently: the client can show it and re-sync.
        sendJson(ws, { type: 'error', code: 'NOT_LEADER', message: 'Tylko prowadzący może sterować śpiewnikiem.' });
        return;
      }
      const room = rooms.get(code);
      const staleEpoch = room?.isSession && typeof msg.epoch === 'number' && msg.epoch !== session.data.conductorEpoch;
      if (!room || room.leaderWs !== ws || staleEpoch) {
        sendJson(ws, {
          type: 'error',
          code: 'NOT_LEADER',
          message: 'Tylko prowadzący może sterować śpiewnikiem.',
        });
        return;
      }

      room.lastActivity = now;
      const s = room.state;
      const action = msg.action;
      // Schedule-ahead (D2): the session uses the admin lead time for play, kamerton and colour check.
      const sessionLeadMs = room.isSession ? effectiveLeadMs() : room.home ? session.data.leadMs : 0;
      // Live Dyrygent taps are push-only, for small groups: in full cue mode the conductor schedules.
      if (room.isSession && session.data.syncMode === 'cue' && (action === 'conductor_step' || (action === 'set_mode' && msg.mode === 'conductor'))) {
        sendJson(ws, {
          type: 'error',
          code: 'DYRYGENT_SMALL_ONLY',
          message: 'Tryb Dyrygent działa tylko na żywo w małej grupie. Przy Orszaku użyj „Z rytmem”.',
        });
        return;
      }

      switch (action) {
        case 'select_song': {
          if (typeof msg.songId === 'string') {
            s.songId = msg.songId;
            if (typeof msg.bpm === 'number' && msg.bpm >= 40 && msg.bpm <= 200) {
              s.bpm = msg.bpm;
            }
            s.isPlaying = false;
            s.startBeat = 0;
            s.startedAtServerMs = now;
            s.manualLineIndex = 0;
            s.manualWordIndex = -1;
          }
          break;
        }
        case 'play': {
          const leadInMs = typeof msg.leadInMs === 'number' ? Math.max(0, Math.min(4000, msg.leadInMs)) : 350;
          const fromBeat = typeof msg.beat === 'number' ? Math.max(-8, msg.beat) : s.startBeat;
          s.mode = 'auto';
          s.isPlaying = true;
          s.startBeat = fromBeat;
          // Countdown (owner 09 Dec 12:41): a start from the top puts the first word exactly one lead after the
          // press, so the count-in beats sit inside the lead and the 3-2-1 (whole seconds) fits a lead >= 3 s.
          const countInMs = (room.isSession || room.home) && fromBeat < 0 ? (-fromBeat * 60000) / (s.bpm * s.tempoScale) : 0;
          s.startedAtServerMs = Math.round(now + Math.max(leadInMs, sessionLeadMs) - countInMs);
          break;
        }
        case 'pause': {
          s.startBeat = Math.max(0, computeCurrentBeat(s, now));
          s.isPlaying = false;
          s.startedAtServerMs = now;
          break;
        }
        case 'seek': {
          const targetBeat = typeof msg.beat === 'number' ? Math.max(-4, msg.beat) : 0;
          s.startBeat = targetBeat;
          s.startedAtServerMs = s.isPlaying ? now + 180 : now;
          if (typeof msg.manualLineIndex === 'number') {
            s.manualLineIndex = Math.max(0, Math.floor(msg.manualLineIndex));
            s.manualWordIndex = -1;
          }
          break;
        }
        case 'set_tempo': {
          const nextScale = Number(msg.tempoScale);
          if (Number.isFinite(nextScale)) {
            const clamped = Math.max(0.75, Math.min(1.25, Math.round(nextScale * 100) / 100));
            if (s.isPlaying) {
              s.startBeat = computeCurrentBeat(s, now);
              s.startedAtServerMs = now;
            }
            s.tempoScale = clamped;
          }
          break;
        }
        case 'set_mode': {
          const nextMode = msg.mode === 'conductor' ? 'conductor' : 'auto';
          if (s.isPlaying && nextMode === 'conductor') {
            s.startBeat = Math.max(0, computeCurrentBeat(s, now));
            s.isPlaying = false;
          }
          s.mode = nextMode;
          if (typeof msg.manualLineIndex === 'number') {
            s.manualLineIndex = Math.max(0, Math.floor(msg.manualLineIndex));
            s.manualWordIndex = -1;
          }
          break;
        }
        case 'conductor_step': {
          s.mode = 'conductor';
          s.isPlaying = false;
          if (typeof msg.lineIndex === 'number') {
            s.manualLineIndex = Math.max(0, Math.floor(msg.lineIndex));
          }
          if (typeof msg.wordIndex === 'number') {
            s.manualWordIndex = Math.floor(msg.wordIndex);
          } else {
            s.manualWordIndex = -1;
          }
          break;
        }
        case 'set_options': {
          if (typeof msg.showChords === 'boolean') s.showChords = msg.showChords;
          if (msg.audioPolicy === 'all' || msg.audioPolicy === 'leader-only') {
            s.audioPolicy = msg.audioPolicy;
          }
          break;
        }
        case 'kamerton': {
          s.kamertonNonce += 1;
          s.kamertonAtServerMs = now + Math.max(120, sessionLeadMs);
          break;
        }
        case 'color_check':
        case 'stop_color_check': {
          // Admin only (D9): POST /api/admin/color-check.
          sendJson(ws, { type: 'error', code: 'ADMIN_ONLY', message: 'Test kolorów uruchamia tylko administrator.' });
          return;
        }
        default:
          return;
      }

      const seq = room.isSession ? session.changed() : room.home ? (room.seq = (room.seq + 1) >>> 0) : undefined;
      if (room.home) {
        homeStore.changed();
        if (action === 'select_song' || action === 'play' || action === 'pause') pushAdminHomes();
      }
      broadcastToRoom(room, {
        type: 'state_sync',
        state: s,
        seq,
        serverTime: now,
      });
      if (room.isSession) broadcastAdminSession(); // ADMIN 0.17.5 Podgląd: the admin preview follows every state change
      if (room.isSession) packStore.release(); // REQ-photo: a verse change held during the song goes out now
    }
  });

  ws.on('close', () => {
    const wasHolder = liveRoom.leaderWs === ws;
    const home = homeRoomOf(ws);
    const ledHome = Boolean(home && home.leaderWs === ws);
    detachClientFromRoom(ws);
    if (ledHome) {
      // Another device of the leader that is here takes the seat; otherwise the 15-minute clock starts.
      const other = [...home.followers].find((w) => w._memberId === home.leaderMemberId && w.readyState === WS_OPEN);
      if (other) attachToHome(other, home);
      else home.leaderGoneAt = Date.now();
    }
    if (home) pushAdminHomes();
    if (wasHolder) {
      for (const w of sessionSockets()) if (w._isOwner) sendJson(w, { type: 'baton', ...batonView(w) });
      broadcastAdminSession();
    }
    adminSockets.delete(ws);

    const hadMember = Boolean(ws._memberId);
    unbindMemberSocket(ws);

    if (hadMember) {
      scheduleAdminGraph();
    }
  });
});

// Keep-alive & stale room cleanup
const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }

  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.home) {
      // Abandoned (the leader's phone gone 15 min) or idle for hours: everyone returns to the shared kolędowanie.
      if ((room.leaderGoneAt && now - room.leaderGoneAt > HOME_AWAY_MS) || now - room.lastActivity > HOME_IDLE_MS) endHome(room, 'away');
      continue;
    }
    if (!room.isSession && getParticipantCount(room) === 0 && now - room.lastActivity > ROOM_TTL_MS) {
      rooms.delete(code);
    }
  }
}, Number(process.env.HEARTBEAT_MS) || 25000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    session.saveSync();
    homeStore.saveSync();
    graph.shutdown();
    process.exit(0);
  });
}

server.listen(PORT, HOST, () => {
  const root = graph.getRoot();
  console.log(`Cantare live songbook listening on http://${HOST}:${PORT}`);
  console.log(`Admin: http://${HOST}:${PORT}/admin (${adminAuth.adminEnabled() ? 'PIN login enabled' : 'disabled: set ADMIN_PIN'})`);
  console.log(`Root node: ${root.id} (QR: /q/${root.qrToken})`);
});
