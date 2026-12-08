// Lane S tests: admin auth, session, hand-off, admin endpoints, labels, routes, visibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, json } from './helpers.js';
import { parseDotEnv } from '../server/env.js';

const PIN = '4821-test-pin';
const KEY = 'fallback-key-xyz';

const post = (base, path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('.env parser', () => {
  const e = parseDotEnv('# c\nADMIN_PIN=1234\nexport A="x y"\nB=\'q\'\nC=v # note\nbad line\n');
  assert.deepEqual(e, { ADMIN_PIN: '1234', A: 'x y', B: 'q', C: 'v' });
});

test('admin PIN login, token, ADMIN_KEY fallback, lockout, no secret in logs', async () => {
  const srv = await startServer({ ADMIN_PIN: PIN, ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  try {
    assert.equal((await fetch(`${srv.base}/api/admin/graph`)).status, 401);

    const ok = await post(srv.base, '/api/admin/login', { pin: PIN });
    assert.equal(ok.status, 200);
    const { token } = await json(ok);
    assert.match(token, /^\d+\.[\w-]+$/);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token } })).status, 200);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token + 'x' } })).status, 401);
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-key': KEY } })).status, 200);

    // WS admin_subscribe with token
    const ws = await srv.openWs();
    ws.sendJson({ type: 'admin_subscribe', adminToken: token });
    await ws.nextMsg((m) => m.type === 'admin_graph_update');
    ws.close();

    for (let i = 0; i < 5; i++) assert.equal((await post(srv.base, '/api/admin/login', { pin: 'wrong' })).status, 401);
    const locked = await post(srv.base, '/api/admin/login', { pin: PIN });
    assert.equal(locked.status, 429);
    assert(Number(locked.headers.get('retry-after')) > 0);

    // tokens survive a restart (derived from secrets)
    await srv.restart();
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-token': token } })).status, 200);

    const logs = srv.logs();
    assert(!logs.includes(PIN), 'PIN leaked to logs');
    assert(!logs.includes(KEY), 'ADMIN_KEY leaked to logs');
  } finally {
    await srv.stop();
  }
});

test('admin disabled when neither ADMIN_PIN nor ADMIN_KEY is set', async () => {
  const srv = await startServer({ ENV_FILE: '/nonexistent' });
  try {
    assert.equal((await post(srv.base, '/api/admin/login', { pin: '' })).status, 503);
    assert.equal((await fetch(`${srv.base}/api/admin/graph?key=carmen-admin`)).status, 401);
  } finally {
    await srv.stop();
  }
});

test('session singleton persists across reloads (unit)', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createSession, clampLead } = await import('../server/session.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-sess-'));
  try {
    const init = () => ({ songId: 'cicha-noc', isPlaying: false, bpm: 112 });
    const a = createSession({ dataDir: dir, initialState: init });
    a.state.songId = 'bog-sie-rodzi';
    a.state.isPlaying = true;
    assert.equal(a.setSchedule({ startAt: '2026-12-09T05:00:00Z', endAt: '2026-12-09T07:00:00Z', leadMs: 15000 }), null);
    assert.equal(a.setSchedule({ startAt: 2000, endAt: 1000 }) !== null, true);
    await a.settle();
    const b = createSession({ dataDir: dir, initialState: init });
    assert.equal(b.state.songId, 'bog-sie-rodzi');
    assert.equal(b.state.isPlaying, true);
    assert.equal(b.data.leadMs, 15000);
    assert.equal(b.data.seq, a.data.seq);
    assert.equal(b.isLive(Date.parse('2026-12-09T06:00:00Z')), true);
    assert.equal(b.isLive(Date.parse('2026-12-09T04:59:00Z')), false);
    assert.equal(clampLead(10), 1000);
    assert.equal(clampLead(1e9), 60000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('admitted members auto-join the single kolędowanie (no codes)', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const root = await srv.openWs();
    root.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    const authed = await root.nextMsg((m) => m.type === 'member_authed');
    assert.equal(authed.activeRoomCode, 'LIVE');
    const sj = await root.nextMsg((m) => m.type === 'session_joined');
    assert.equal(sj.role, 'singer');
    assert.equal(sj.schedule.leadMs, 2500);
    assert.equal(sj.schedule.live, true);

    const guest = await srv.openWs();
    guest.sendJson({ type: 'claim_invite', token: authed.profile.qrToken, method: 'qr', anonymous: true });
    await guest.nextMsg((m) => m.type === 'invite_admitted');
    const gj = await guest.nextMsg((m) => m.type === 'session_joined');
    assert.equal(gj.code, 'LIVE');

    const anon = await srv.openWs();
    anon.sendJson({ type: 'join_session' });
    assert.equal((await anon.nextMsg((m) => m.type === 'error')).code, 'NOT_ADMITTED');
    for (const w of [admin, root, guest, anon]) w.close();
  } finally {
    await srv.stop();
  }
});
