import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';
import { renderQrSvg } from '../public/js/qr.js';

import { startServer, graphFiles } from './helpers.js';

const ADMIN_KEY = 'regression-admin-key';
let srv;
let BASE;
const openWs = () => srv.openWs();

test.before(async () => {
  srv = await startServer({ ADMIN_KEY });
  BASE = srv.base;
});

test.after(async () => {
  await srv?.stop();
});

test('carols dataset, timelines, and offline QR SVG integrity', () => {
  assert.equal(CAROLS.length, 5);
  for (const c of CAROLS) {
    const tl = buildSongTimeline(c);
    assert(tl.flatLines.length > 0);
    assert.equal(tl.totalBeats, c.verses.length * c.verseLengthBeats);
  }
  const svg = renderQrSvg('https://cantare.mtudls.pl/q/test');
  assert(svg.startsWith('<svg') && svg.includes('<path'));
});

test('HTTP endpoints, PWA manifest icons, and admin auth', async () => {
  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(health.ok, true);

  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  assert.equal(manifest.short_name, 'Cantare');
  assert(manifest.icons.length >= 13);
  assert(manifest.icons.some((i) => i.purpose === 'monochrome'));

  const logoRes = await fetch(`${BASE}/api/logo/192.png`);
  assert.equal(logoRes.status, 200);
  const logoBuf = Buffer.from(await logoRes.arrayBuffer());
  assert.equal(logoBuf[0], 0x89);

  const unauth = await fetch(`${BASE}/api/admin/graph`);
  assert.equal(unauth.status, 401);

  const auth = await (await fetch(`${BASE}/api/admin/graph?key=${ADMIN_KEY}`)).json();
  assert.equal(auth.ok, true);
  assert.equal(auth.graph.summary.totalNodes, 1);
});

test('1-byte heartbeat, unlimited links, name/anon login, 12-letter transfer, and zero tracking', async () => {
  const adminWs = await openWs();
  adminWs.send(JSON.stringify({ type: 'admin_subscribe', adminKey: ADMIN_KEY }));
  const initAdmin = await adminWs.nextMsg((m) => m.type === 'admin_graph_update');
  const rootToken = initAdmin.rootMemberToken;

  // 1-byte heartbeat
  adminWs.send('1');
  const hb = await adminWs.nextMsg((m) => m._raw === '1');
  assert.equal(hb._raw, '1');

  const rootWs = await openWs();
  rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: rootToken }));
  const rootAuthed = await rootWs.nextMsg((m) => m.type === 'member_authed');
  assert(/^[A-Z]{4}-[A-Z]{4}-[A-Z]{4}$/.test(rootAuthed.profile.transferCode));

  // Unlimited labeled links
  rootWs.send(JSON.stringify({ type: 'create_invite_link', label: 'Orszak Warszawa' }));
  const l1 = await rootWs.nextMsg((m) => m.type === 'member_profile');
  const token = l1.createdLink.token;

  // Name login
  const guestA = await openWs();
  guestA.send(JSON.stringify({ type: 'claim_invite', token, method: 'link', name: 'Kasia', anonymous: false }));
  const admA = await guestA.nextMsg((m) => m.type === 'invite_admitted');
  assert.equal(admA.profile.name, 'Kasia');
  assert.equal(admA.profile.linkLabel, 'Orszak Warszawa');

  // Anonymous login on same link
  const guestB = await openWs();
  guestB.send(JSON.stringify({ type: 'claim_invite', token, method: 'link', name: '', anonymous: true }));
  const admB = await guestB.nextMsg((m) => m.type === 'invite_admitted');
  assert.equal(admB.profile.name, 'Anonim');
  assert.equal(admB.profile.anonymous, true);

  // 12-letter account transfer
  const guestA2 = await openWs();
  guestA2.send(JSON.stringify({ type: 'recover_account', transferCode: admA.profile.transferCode }));
  const recA = await guestA2.nextMsg((m) => m.type === 'invite_admitted');
  assert.equal(recA.profile.id, admA.profile.id);

  // Zero device/PII fields in DB
  const savedDb = await graphFiles(srv.dataDir);
  assert(savedDb.nodes.some((n) => n.name === 'Kasia'), 'joins persisted (snapshot + journal)');
  for (const n of savedDb.nodes) {
    assert.equal('device' in n, false);
    assert.equal('lastSeenAt' in n, false);
  }

  // Carol sync + ancestor auto-join + Orszak color check + announcement broadcast
  rootWs.send(JSON.stringify({ type: 'create_room' }));
  const roomCreated = await rootWs.nextMsg((m) => m.type === 'room_joined');

  // Re-auth guestA -> should get root's activeRoomCode automatically!
  const guestAReopen = await openWs();
  guestAReopen.send(JSON.stringify({ type: 'auth_member', memberToken: admA.memberToken }));
  const reAuthed = await guestAReopen.nextMsg((m) => m.type === 'member_authed');
  // Always the single kolędowanie now (D11), even if a legacy room exists.
  assert.equal(reAuthed.activeRoomCode, 'LIVE');

  guestAReopen.send(JSON.stringify({ type: 'join_room', code: roomCreated.code }));
  await guestAReopen.nextMsg((m) => m.type === 'room_joined');

  // Colour check is admin-only now (D9): the leader is refused, the admin endpoint broadcasts.
  rootWs.send(JSON.stringify({ type: 'leader_action', action: 'color_check' }));
  assert.equal((await rootWs.nextMsg((m) => m.type === 'error')).code, 'ADMIN_ONLY');

  // Admin announcement broadcast
  const annRes = await fetch(`${BASE}/api/admin/announcement`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY },
    body: JSON.stringify({ text: 'Za 5 minut Cicha noc!' }),
  });
  assert.equal(annRes.status, 200);
  const annMsg = await guestAReopen.nextMsg((m) => m.type === 'announcement');
  assert.equal(annMsg.text, 'Za 5 minut Cicha noc!');

  adminWs.close();
  rootWs.close();
  guestA.close();
  guestB.close();
  guestA2.close();
  guestAReopen.close();
});
