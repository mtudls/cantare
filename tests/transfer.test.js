// REQ-transfer: „Przenieś moją aplikację na inne urządzenie”. One-time /m/<token> (10 min, newest only) moves the
// member's identity (same node) to another device; the old device is signed out and cannot come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, graphFiles } from './helpers.js';

const KEY = 'transfer-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));
const post = async (srv, p, body) => {
  const r = await fetch(`${srv.base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const mint = (srv, memberToken) => post(srv, '/api/transfer', { memberToken });
const claim = (srv, token) => post(srv, '/api/transfer/claim', { token });

/** A singer admitted over HTTP (/api/join) with its own token, then signed in on a socket. */
async function singer(srv, name) {
  const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
  const r = await srv.openWs();
  send(r, { type: 'auth_member', memberToken: g.rootMemberToken });
  const qr = (await r.nextMsg((m) => m.type === 'member_authed')).profile.qrToken;
  r.close();
  const memberToken = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('hex');
  const j = await post(srv, '/api/join', { memberToken, invite: qr, method: 'qr', name, anonymous: !name });
  assert.ok(j.status === 200 || j.status === 201, `join ${j.status}`);
  const ws = await srv.openWs();
  send(ws, { type: 'auth_member', memberToken });
  const authed = await ws.nextMsg((m) => m.type === 'member_authed');
  return { ws, memberToken, id: authed.profile.id, parentId: authed.profile.parentId, qr };
}

const closed = (ws) => new Promise((r) => (ws.readyState === 3 ? r() : ws.addEventListener('close', () => r())));

test('T2 happy path: same node on the new device; old device signed out and cannot reconnect', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const old = await singer(srv, 'Kasia');
    const before = (await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json()).graph.nodes.length;

    const m = await mint(srv, old.memberToken);
    assert.equal(m.status, 200);
    assert.match(m.body.path, /^\/m\/[A-Za-z0-9_-]{16,64}$/);
    assert.ok(m.body.expiresAt - Date.now() > 9 * 60 * 1000 && m.body.expiresAt - Date.now() <= 10 * 60 * 1000);

    const c = await claim(srv, m.body.token);
    assert.equal(c.status, 200);
    assert.equal(c.body.profile.id, old.id, 'same node id');
    assert.equal(c.body.profile.name, 'Kasia');
    assert.equal(c.body.profile.parentId, old.parentId, 'invite edge kept');
    assert.notEqual(c.body.memberToken, old.memberToken);

    // new device is admitted as that member and lands in the session
    const nd = await srv.openWs();
    send(nd, { type: 'auth_member', memberToken: c.body.memberToken });
    assert.equal((await nd.nextMsg((x) => x.type === 'member_authed')).profile.id, old.id);
    await nd.nextMsg((x) => x.type === 'session_joined');

    // old device: told calmly, then closed
    await old.ws.nextMsg((x) => x.type === 'member_moved');
    await closed(old.ws);

    // old credentials: WS, heartbeat, join and a new sheet all answer "moved"
    const again = await srv.openWs();
    send(again, { type: 'auth_member', memberToken: old.memberToken });
    assert.equal((await again.nextMsg((x) => x.type === 'member_moved' || x.type === 'member_authed')).type, 'member_moved');
    again.close();
    const hb = await fetch(`${srv.base}/api/hb`, { method: 'POST', body: `${old.memberToken}:1` });
    assert.equal(hb.status, 410);
    const rejoin = await post(srv, '/api/join', { memberToken: old.memberToken, invite: old.qr, method: 'qr', anonymous: true });
    assert.equal(rejoin.status, 410, 'an old token never becomes a new node');
    assert.equal((await mint(srv, old.memberToken)).status, 410);

    const after = (await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json()).graph.nodes.length;
    assert.equal(after, before, 'no new node');

    // persisted: survives a restart (new token works, old one still "moved"); no device data stored
    const files = await graphFiles(srv.dataDir);
    assert(!files.text.includes('"device"') && !/userAgent|"ip"/i.test(files.text));
    await srv.restart();
    const r1 = await srv.openWs();
    send(r1, { type: 'auth_member', memberToken: c.body.memberToken });
    assert.equal((await r1.nextMsg((x) => x.type === 'member_authed')).profile.id, old.id);
    send(r1, { type: 'auth_member', memberToken: old.memberToken });
    await r1.nextMsg((x) => x.type === 'member_moved');
    r1.close();
    nd.close();
  } finally {
    await srv.stop();
  }
});

test('T2 tokens: single use, newest only, expire, unknown member refused', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, MOVE_TTL_MS: '400' });
  try {
    const s = await singer(srv, '');
    // opening the sheet again invalidates the first token
    const t1 = (await mint(srv, s.memberToken)).body.token;
    const t2 = (await mint(srv, s.memberToken)).body.token;
    assert.equal((await claim(srv, t1)).status, 404);
    const ok = await claim(srv, t2);
    assert.equal(ok.status, 200);
    // reuse rejected
    const reuse = await claim(srv, t2);
    assert.equal(reuse.status, 404);
    assert.equal(reuse.body.error, 'MOVE_INVALID');
    // expired (MOVE_TTL_MS=400 in this server)
    const t3 = (await mint(srv, ok.body.memberToken)).body.token;
    await new Promise((r) => setTimeout(r, 600));
    assert.equal((await claim(srv, t3)).status, 404);
    // garbage and strangers
    assert.equal((await claim(srv, 'x')).status, 404);
    assert.equal((await mint(srv, 'f'.repeat(48))).status, 404);
    s.ws.close();
  } finally {
    await srv.stop();
  }
});

test('T2 claim is retry-safe: the new device keeps its own credential, a retry after a reload gets the same member', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const s = await singer(srv, 'Ola');
    const token = (await mint(srv, s.memberToken)).body.token;
    const mine = 'a'.repeat(48);
    const first = await post(srv, '/api/transfer/claim', { token, memberToken: mine });
    assert.equal(first.status, 200);
    assert.equal(first.body.memberToken, mine);
    assert.equal(first.body.profile.id, s.id);
    const retry = await post(srv, '/api/transfer/claim', { token, memberToken: mine });
    assert.equal(retry.status, 200, 'reload mid-request: same answer');
    assert.equal(retry.body.profile.id, s.id);
    const thief = await post(srv, '/api/transfer/claim', { token, memberToken: 'b'.repeat(48) });
    assert.equal(thief.status, 404, 'a used token still opens nothing for anyone else');
    // a moved (old) credential is never accepted as the new one
    const t2 = (await mint(srv, mine)).body.token;
    const back = await post(srv, '/api/transfer/claim', { token: t2, memberToken: s.memberToken });
    assert.equal(back.status, 200);
    assert.notEqual(back.body.memberToken, s.memberToken);
    s.ws.close();
  } finally {
    await srv.stop();
  }
});

async function refused(ws) {
  send(ws, { type: 'leader_action', action: 'play', beat: -3 });
  const m = await ws.nextMsg((x) => x.type === 'error' || (x.type === 'state_sync' && x.state.isPlaying));
  if (m.type !== 'error') send(ws, { type: 'leader_action', action: 'pause' });
  return m.type === 'error';
}
const sessionView = async (srv) => (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json();

test('T6 the owner moves: conducting (owner token) moves with the account; old device loses it at once', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const s = await singer(srv, 'Prowadzący');
    await s.ws.nextMsg((x) => x.type === 'session_joined');
    const t = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H })).json();
    send(s.ws, { type: 'handoff_claim', ticket: t.ticket });
    const owned = await s.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    const epoch0 = (await sessionView(srv)).epoch;

    const c = await claim(srv, (await mint(srv, s.memberToken)).body.token);
    assert.equal(c.status, 200);
    assert.ok(c.body.ownerToken, 'owner token travels to the new device');
    assert.notEqual(c.body.ownerToken, owned.ownerToken, 'and is a new one');
    assert.equal(c.body.batonToken, undefined);
    await s.ws.nextMsg((x) => x.type === 'member_moved');
    const mid = await sessionView(srv);
    assert.ok(mid.epoch > epoch0, 'epoch bumped');
    assert.equal(mid.holderConnected, false, 'old device lost the seat');
    assert.equal(mid.ownerMemberId, s.id, 'still this member');

    const nd = await srv.openWs();
    send(nd, { type: 'auth_member', memberToken: c.body.memberToken, ownerToken: c.body.ownerToken });
    const joined = await nd.nextMsg((x) => x.type === 'session_joined');
    assert.equal(joined.holder, 'you');
    assert.equal(joined.ownerCanReclaim, true);
    assert.equal(await refused(nd), false, 'the new device conducts');
    assert.equal((await sessionView(srv)).holderMemberId, s.id);

    // the old owner token is dead, even with the new member token
    nd.close();
    await new Promise((r) => setTimeout(r, 100));
    const x = await srv.openWs();
    send(x, { type: 'auth_member', memberToken: c.body.memberToken, ownerToken: owned.ownerToken });
    const xj = await x.nextMsg((m) => m.type === 'session_joined');
    assert.notEqual(xj.holder, 'you');
    assert.equal(xj.ownerCanReclaim, false);
    x.close();
  } finally {
    await srv.stop();
  }
});

test('T6 the borrower moves: the baton moves with the account; owner keeps ownership and can reclaim', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const o = await singer(srv, 'Właściciel');
    await o.ws.nextMsg((x) => x.type === 'session_joined');
    const t = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H })).json();
    send(o.ws, { type: 'handoff_claim', ticket: t.ticket });
    await o.ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    send(o.ws, { type: 'handoff_create' });
    const bt = await o.ws.nextMsg((m) => m.type === 'handoff_ticket');
    const b = await singer(srv, 'Pożyczający');
    send(b.ws, { type: 'handoff_claim', ticket: bt.ticket });
    const lent = await b.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    const epoch0 = (await sessionView(srv)).epoch;

    const c = await claim(srv, (await mint(srv, b.memberToken)).body.token);
    assert.equal(c.status, 200);
    assert.ok(c.body.batonToken, 'baton travels to the new device');
    assert.notEqual(c.body.batonToken, lent.batonToken);
    assert.equal(c.body.ownerToken, undefined, 'a borrower gets no owner rights');
    await b.ws.nextMsg((x) => x.type === 'member_moved');
    const mid = await sessionView(srv);
    assert.ok(mid.epoch > epoch0, 'epoch bumped');
    assert.equal(mid.holder, 'borrower');
    assert.equal(mid.holderConnected, false);
    assert.ok(await refused(o.ws), 'the owner does not get it back by the move');

    const nd = await srv.openWs();
    send(nd, { type: 'auth_member', memberToken: c.body.memberToken, batonToken: c.body.batonToken });
    assert.equal((await nd.nextMsg((x) => x.type === 'session_joined')).holder, 'you');
    assert.equal(await refused(nd), false, 'the new device conducts');
    assert.equal((await sessionView(srv)).holderMemberId, b.id);

    // the old baton is dead; the owner can still take it back
    const x = await srv.openWs();
    send(x, { type: 'auth_member', memberToken: c.body.memberToken, batonToken: lent.batonToken });
    assert.notEqual((await x.nextMsg((m) => m.type === 'session_joined')).holder, 'you');
    x.close();
    send(o.ws, { type: 'reclaim' });
    await o.ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    assert.ok(await refused(nd), 'reclaimed from the new device');
    nd.close();
    o.ws.close();
  } finally {
    await srv.stop();
  }
});

test('T4 the move sheet loads on demand; the key is gone from the singer path', async () => {
  const fs = await import('node:fs');
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const shell = read('public/js/shell.js');
  assert(shell.includes("import('./move-sheet.js')"));
  assert(!/function openMoveSheet/.test(shell), 'sheet code is not in the bundle');
  assert(!/transferCode|recover_account|wait-key|btn-toggle-transfer/.test(shell + read('public/index.html')));
  assert(read('public/sw.js').includes("'/js/move-sheet.js'"));
  // owner, item 6: the link is on the waiting screen only, never on the singing screen
  const html = read('public/index.html');
  assert.equal((html.match(/data-move-app/g) || []).length, 1);
  assert(/<main id="wait-view"[\s\S]*data-move-app[\s\S]*<\/main>\s*<!-- =+ STAGE VIEW/.test(html), 'link sits in the waiting view');
  const { DEFAULT_LABELS } = await import('../public/js/labels.js');
  assert.equal(DEFAULT_LABELS['move.open'], 'Przenieś moją aplikację na inne urządzenie');
  // Owner 16:18: the link is hidden everywhere for now; the code and /m/ links stay.
  const app = read('public/js/app.js');
  assert.match(app, /const MOVE_UI_SHOWN = false;/);
  assert.match(app, /const off = !MOVE_UI_SHOWN \|\| !memberProfile \|\| memberProfile\.provisional;/);
  assert.match(app, /if \(!MOVE_UI_SHOWN \|\| !sync\.memberToken/);
  assert.match(html, /data-move-app hidden/, 'starts hidden in the markup');
  assert.equal(DEFAULT_LABELS['moved.invalid'], 'Ten kod przeniesienia wygasł albo został już użyty.', 'no advice to reopen a sheet that is not shown');
  assert.equal(DEFAULT_LABELS['moved.title'], 'Aplikacja przeniesiona na inne urządzenie');
  const all = Object.entries(DEFAULT_LABELS).filter(([k]) => /^moved?\./.test(k)).map(([, v]) => v).join(' ');
  assert(!/pok[oó]j/i.test(all));
  assert(!/innerHTML/.test(read('public/js/move-sheet.js').replace(/s\.qr\.innerHTML = renderQrSvg/, '')), 'only the QR SVG uses innerHTML');
});
