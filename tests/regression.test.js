import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';
import { renderQrSvg } from '../public/js/qr.js';

const PORT = 3477;
const ADMIN_KEY = 'regression-admin-key';
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;

let proc;

function openWs() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      if (ev.data === '1') {
        const m = { _raw: '1' };
        if (waiters.length) {
          const idx = waiters.findIndex((w) => !w.pred || w.pred(m));
          if (idx >= 0) {
            const w = waiters.splice(idx, 1)[0];
            clearTimeout(w.t);
            w.res(m);
            return;
          }
        }
        queue.push(m);
        return;
      }
      const m = JSON.parse(ev.data);
      if (waiters.length) {
        const idx = waiters.findIndex((w) => !w.pred || w.pred(m));
        if (idx >= 0) {
          const w = waiters.splice(idx, 1)[0];
          clearTimeout(w.t);
          w.res(m);
          return;
        }
      }
      queue.push(m);
    });
    ws.nextMsg = (pred) =>
      new Promise((res, rej) => {
        const qIdx = queue.findIndex((m) => !pred || pred(m));
        if (qIdx >= 0) return res(queue.splice(qIdx, 1)[0]);
        const t = setTimeout(() => rej(new Error('WS message timeout')), 4000);
        waiters.push({ pred, res, t });
      });
    ws.addEventListener('open', () => resolve(ws));
    ws.addEventListener('error', reject);
  });
}

test.before(async () => {
  fs.rmSync('data', { recursive: true, force: true });
  proc = spawn('node', ['server/index.js'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', ADMIN_KEY },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server boot timeout')), 5000);
    proc.stdout.on('data', (d) => {
      if (d.toString().includes('listening')) {
        clearTimeout(t);
        resolve();
      }
    });
    proc.on('exit', (c) => reject(new Error(`Server exited ${c}`)));
  });
});

test.after(() => {
  proc?.kill();
  fs.rmSync('data', { recursive: true, force: true });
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
  const savedDb = JSON.parse(fs.readFileSync('data/invite-graph.json', 'utf8'));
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
  assert.equal(reAuthed.activeRoomCode, roomCreated.code);

  guestAReopen.send(JSON.stringify({ type: 'join_room', code: roomCreated.code }));
  await guestAReopen.nextMsg((m) => m.type === 'room_joined');

  rootWs.send(JSON.stringify({ type: 'leader_action', action: 'color_check' }));
  const cc = await guestAReopen.nextMsg((m) => m.type === 'state_sync' && m.state.colorCheckUntilMs > 0);
  assert.equal(cc.state.colorCheckStepMs, 3000);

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
