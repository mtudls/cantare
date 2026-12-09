// Lane S tests: admin auth, session, hand-off, admin endpoints, labels, routes, visibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, json, graphFiles } from './helpers.js';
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

    // The PIN is valid only at /api/admin/login (lockout). Header, query and WS accept ADMIN_KEY only.
    assert.equal((await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-key': PIN } })).status, 401);
    assert.equal((await fetch(`${srv.base}/api/admin/graph?key=${encodeURIComponent(PIN)}`)).status, 401);
    const ws2 = await srv.openWs();
    ws2.sendJson({ type: 'admin_subscribe', adminKey: PIN });
    await ws2.nextMsg((m) => m.type === 'admin_error');
    ws2.close();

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

test('conductor hand-off: owner ticket, borrow, claim, reclaim, single-use, stale epoch', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');

    // owner phone = root member, claims an owner ticket from /admin
    const ownerWs = await srv.openWs();
    ownerWs.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    const authed = await ownerWs.nextMsg((m) => m.type === 'member_authed');
    await ownerWs.nextMsg((m) => m.type === 'session_joined');
    const ot = await json(await post(srv.base, '/api/admin/owner-ticket', {}, H));
    assert.match(ot.path, /^\/c\//);
    ownerWs.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    const owned = await ownerWs.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    assert.equal(owned.role, 'owner');
    assert.equal(owned.holder, 'you');
    const ownerToken = owned.ownerToken;

    ownerWs.sendJson({ type: 'leader_action', action: 'play', beat: 0 });
    const playing = await ownerWs.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    assert(playing.state.startedAtServerMs - playing.serverTime >= 2500, 'schedule-ahead lead applied');

    // a new phone scans /c/<ticket>: admitted under the issuer, then claims the baton
    ownerWs.sendJson({ type: 'handoff_create' });
    const bt = await ownerWs.nextMsg((m) => m.type === 'handoff_ticket');
    const borrower = await srv.openWs();
    borrower.sendJson({ type: 'claim_invite', token: bt.ticket, method: 'qr', name: 'Ola' });
    const adm = await borrower.nextMsg((m) => m.type === 'invite_admitted');
    assert.equal(adm.profile.name, 'Ola');
    borrower.sendJson({ type: 'handoff_claim', ticket: bt.ticket });
    const bj = await borrower.nextMsg((m) => m.type === 'session_joined' && m.role === 'conductor');
    assert.equal(bj.holder, 'you');
    assert.equal(bj.state.isPlaying, true, 'song continues across the switch');
    assert(bj.batonToken);
    const ob = await ownerWs.nextMsg((m) => m.type === 'baton' && m.holder === 'other');
    assert.equal(ob.ownerCanReclaim, true);

    // single use
    const third = await srv.openWs();
    third.sendJson({ type: 'claim_invite', token: authed.profile.qrToken, method: 'qr', anonymous: true });
    await third.nextMsg((m) => m.type === 'invite_admitted');
    third.sendJson({ type: 'handoff_claim', ticket: bt.ticket });
    assert.equal((await third.nextMsg((m) => m.type === 'error')).code, 'HANDOFF_INVALID');

    // borrower cannot lend onward; owner's actions rejected while lent
    borrower.sendJson({ type: 'handoff_create' });
    assert.equal((await borrower.nextMsg((m) => m.type === 'error')).code, 'NOT_OWNER');
    ownerWs.sendJson({ type: 'leader_action', action: 'pause' });
    assert.equal((await ownerWs.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER');

    // reclaim
    ownerWs.sendJson({ type: 'reclaim' });
    await ownerWs.nextMsg((m) => m.type === 'baton' && m.holder === 'you');
    const demoted = await borrower.nextMsg((m) => m.type === 'session_joined' && m.role === 'singer');
    assert.equal(demoted.holder, 'other');
    borrower.sendJson({ type: 'leader_action', action: 'pause', epoch: bj.epoch });
    assert.equal((await borrower.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER');

    // owner reconnect with ownerToken regains the baton; persisted across restart
    for (const w of [admin, ownerWs, borrower, third]) w.close();
    await srv.restart();
    const again = await srv.openWs();
    again.sendJson({ type: 'auth_member', memberToken: rootMemberToken, ownerToken });
    const rj = await again.nextMsg((m) => m.type === 'session_joined');
    assert.equal(rj.role, 'owner');
    assert.equal(rj.holder, 'you');
    assert.equal(rj.state.isPlaying, true);

    const st = await json(await fetch(`${srv.base}/api/admin/session`, { headers: H }));
    assert.equal(st.holder, 'owner');
    assert.equal(st.holderConnected, true);
    again.close();
  } finally {
    await srv.stop();
  }
});

test('admin-only colour check and schedule endpoint', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const singer = await srv.openWs();
    singer.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    await singer.nextMsg((m) => m.type === 'session_joined');

    assert.equal((await post(srv.base, '/api/admin/color-check', {})).status, 401);
    const cc = await json(await post(srv.base, '/api/admin/color-check', {}, H));
    assert(cc.colorCheckStartMs - cc.serverTime >= 2500, 'colour check uses the lead time');
    const sync = await singer.nextMsg((m) => m.type === 'state_sync' && m.state.colorCheckUntilMs > 0);
    assert.equal(sync.state.colorCheckStepMs, 3000);
    assert.equal(sync.state.colorCheckUntilMs - sync.state.colorCheckStartMs, 9000);
    await post(srv.base, '/api/admin/color-check', { stop: true }, H);
    await singer.nextMsg((m) => m.type === 'state_sync' && m.state.colorCheckUntilMs === 0);

    const bad = await post(srv.base, '/api/admin/session', { startAt: '2026-12-09T07:00:00Z', endAt: '2026-12-09T06:00:00Z' }, H);
    assert.equal(bad.status, 400);
    const ok = await json(await post(srv.base, '/api/admin/session', { startAt: '2026-12-09T05:00:00Z', endAt: null, leadMs: 15000 }, H));
    assert.equal(ok.schedule.leadMs, 15000);
    const sch = await singer.nextMsg((m) => m.type === 'schedule');
    assert.equal(sch.schedule.startAt, Date.parse('2026-12-09T05:00:00Z'));
    admin.close();
    singer.close();
  } finally {
    await srv.stop();
  }
});

test('labels: /api/config, admin edit, pokój guard, config_changed, persisted', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const c0 = await json(await fetch(`${srv.base}/api/config`));
    assert.deepEqual(c0.labels, {});
    assert.equal(c0.leadMs, 2500);
    const ws = await srv.openWs();
    assert.equal((await post(srv.base, '/api/admin/labels', { labels: { 'role.conductor': 'x' } })).status, 401);
    const bad = await post(srv.base, '/api/admin/labels', { labels: { 'role.conductor': 'Wejdź do pokoju' } }, H);
    assert.equal(bad.status, 400);
    assert.equal((await json(bad)).error, 'FORBIDDEN_WORD');
    assert.equal((await post(srv.base, '/api/admin/labels', { labels: { 'bad key!': 'x' } }, H)).status, 400);
    const ok = await json(await post(srv.base, '/api/admin/labels', { labels: { 'role.conductor': 'Prowadzący kolędowanie' } }, H));
    assert.equal(ok.labels['role.conductor'], 'Prowadzący kolędowanie');
    const ch = await ws.nextMsg((m) => m.type === 'config_changed');
    assert.equal(ch.labels['role.conductor'], 'Prowadzący kolędowanie');
    assert.equal(ch.configVer, c0.configVer + 1);
    await post(srv.base, '/api/admin/announcement', { text: 'Za 5 minut' }, H);
    const ch2 = await ws.nextMsg((m) => m.type === 'config_changed' && m.announcement.text === 'Za 5 minut');
    assert(ch2.configVer > ch.configVer);
    ws.close();
    await srv.restart();
    const c1 = await json(await fetch(`${srv.base}/api/config`));
    assert.equal(c1.labels['role.conductor'], 'Prowadzący kolędowanie');
    await post(srv.base, '/api/admin/labels', { labels: { 'role.conductor': null } }, H);
    assert.deepEqual((await json(await fetch(`${srv.base}/api/config`))).labels, {});
  } finally {
    await srv.stop();
  }
});

test('variants /v1 /v2 /v3, / serves UX_DEFAULT, SPA paths incl. /c/<ticket>', async () => {
  const srv = await startServer({ ENV_FILE: '/nonexistent', UX_DEFAULT: 'v2' });
  try {
    const v = async (p) => {
      const r = await fetch(srv.base + p, { redirect: 'manual' });
      assert.equal(r.status, 200, p);
      const m = /<html[^>]*data-v="(\d)"/.exec(await r.text());
      return m && m[1];
    };
    assert.equal(await v('/v1'), '1');
    assert.equal(await v('/v2/'), '2');
    assert.equal(await v('/v3'), '3');
    assert.equal(await v('/'), '2');
    assert.equal(await v('/index.html'), '2');
    assert.equal(await v('/c/abcDEF123'), '2');
    assert.equal(await v('/q/xyz'), '2');
    assert.equal((await fetch(`${srv.base}/v4`)).status, 200); // plain SPA fallback
    assert.equal((await fetch(`${srv.base}/nope.css`)).status, 404);
  } finally {
    await srv.stop();
  }
});

test('visibility byte: ring bit in admin graph, memory only (never in the graph file)', async () => {
  const fs = await import('node:fs');
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const phone = await srv.openWs();
    phone.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    const { profile } = await phone.nextMsg((m) => m.type === 'member_authed');
    const node = async () => (await json(await fetch(`${srv.base}/api/admin/graph`, { headers: H }))).graph.nodes.find((n) => n.id === profile.id);
    assert.equal((await node()).visible, true);
    phone.send('0');
    assert.equal((await phone.nextMsg((m) => m._raw))._raw, '0');
    assert.equal((await node()).visible, false);
    assert.equal((await node()).online, true);
    const pushed = await admin.nextMsg((m) => m.type === 'admin_graph_update' && m.graph.summary.visibleNodes === 0, 3000);
    assert.equal(pushed.graph.summary.onlineNodes, 1);
    phone.send('1');
    await phone.nextMsg((m) => m._raw === '1');
    assert.equal((await node()).visible, true);
    const { text } = await graphFiles(srv.dataDir);
    assert(text.length > 0);
    assert(!/visible/.test(text), 'visibility must not be persisted');
    admin.close();
    phone.close();
  } finally {
    await srv.stop();
  }
});

test('X1 pack wired: meta, brotli pack, admin add bumps pack in config_changed', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const meta = await json(await fetch(`${srv.base}/data/pack-meta.json`));
    assert.match(meta.url, /^\/data\/pack\.[\w-]+\.json$/);
    assert(meta.count > 200, 'koledy seed present');
    const pk = await fetch(srv.base + meta.url, { headers: { 'accept-encoding': 'br' } });
    assert.equal(pk.status, 200);
    assert.match(pk.headers.get('cache-control'), /immutable/);
    const cfg = await json(await fetch(`${srv.base}/api/config`));
    assert.equal(cfg.pack.ver, meta.ver);
    const ws = await srv.openWs();
    const add = await post(srv.base, '/api/admin/carols', { title: 'Nowa', verses: 'Raz dwa\nTrzy cztery' }, H);
    assert.equal(add.status, 201);
    const ch = await ws.nextMsg((m) => m.type === 'config_changed');
    assert.notEqual(ch.pack.ver, meta.ver);
    assert.equal(ch.pack.count, meta.count + 1);
    ws.close();
  } finally {
    await srv.stop();
  }
});

test('S13 static cache: brotli/gzip, ETag 304, revalidating unversioned, immutable ?v=, per-variant HTML', async () => {
  const srv = await startServer({ ENV_FILE: '/nonexistent' });
  const raw = (p, h = {}) => fetch(srv.base + p, { headers: h });
  try {
    const br = await raw('/js/app.js', { 'accept-encoding': 'br' });
    assert.equal(br.headers.get('content-encoding'), 'br');
    assert.equal(br.headers.get('vary'), 'Accept-Encoding');
    assert.match(br.headers.get('cache-control'), /max-age=0, must-revalidate/);
    const etag = br.headers.get('etag');
    assert.match(etag, /^"[\w-]{16}"$/);
    const body = await br.text(); // undici decodes br
    assert(body.length > 1000);
    const gz = await raw('/styles.css', { 'accept-encoding': 'gzip' });
    assert.equal(gz.headers.get('content-encoding'), 'gzip');
    const nm = await raw('/js/app.js', { 'if-none-match': etag });
    assert.equal(nm.status, 304);
    const v = await raw('/js/app.js?v=017');
    assert.match(v.headers.get('cache-control'), /immutable/);
    const i1 = await (await raw('/v1')).text();
    const i3 = await (await raw('/v3')).text();
    assert.match(i1, /data-v="1"/);
    assert.match(i3, /data-v="3"/);
    assert.notEqual((await raw('/v1')).headers.get('etag'), (await raw('/v3')).headers.get('etag'));
    const png = await raw('/icons/icon-192.png', { 'accept-encoding': 'br' });
    assert.equal(png.headers.get('content-encoding'), null, 'no re-compression of PNG');
  } finally {
    await srv.stop();
  }
});

test('S9 /cue.bin: 48 B, round-trip decode, ETag/304, follows state; /api/time', async () => {
  const { decodeCue, CUE_BYTES } = await import('../public/js/cue.js');
  const { encodeCue } = await import('../server/cue.js');
  // unit round-trip
  const st = { isPlaying: true, mode: 'auto', showChords: true, audioPolicy: 'all', startedAtServerMs: 1765256400123.5, startBeat: -3.25, bpm: 112, tempoScale: 0.95, manualLineIndex: 7, manualWordIndex: -1, kamertonNonce: 300, kamertonAtServerMs: 1765256401000, colorCheckStartMs: 1765256402000, colorCheckUntilMs: 1765256411000 };
  const c = decodeCue(encodeCue({ state: st, seq: 4294967295, carolNo: 1234, live: true, now: 1765256400000, vers: { appVer: 17, packVer: 300, configVer: 9 } }));
  assert.equal(c.playing, true);
  assert.equal(c.showChords, true);
  assert.equal(c.audioPolicy, 'all');
  assert.equal(c.colourCheck, true);
  assert.equal(c.live, true);
  assert.equal(c.carolNo, 1234);
  assert.equal(c.seq, 4294967295);
  assert.equal(c.anchorMs, 1765256400123.5);
  assert.equal(c.anchorBeat, -3.25);
  assert.equal(c.tempoScale, 0.95);
  assert.equal(c.line, 7);
  assert.equal(c.word, -1);
  assert.equal(c.kamertonNonce, 300 & 0xff);
  assert.equal(c.packVer, 300 & 0xff);
  assert.equal(c.colourStartMs, 1765256402000);
  assert.equal(c.kamertonAtMs, 1765256401000);
  assert.equal(c.pollMs, 1000);

  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  try {
    const r = await fetch(`${srv.base}/cue.bin`);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=0, s-maxage=1');
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    const b = new Uint8Array(await r.arrayBuffer());
    assert.equal(b.byteLength, CUE_BYTES);
    const cue = decodeCue(b);
    assert.equal(cue.carolNo, 1, 'cicha-noc is carol 1');
    assert.equal(cue.playing, false);
    assert.equal(cue.appVer, 17);
    const etag = r.headers.get('etag');
    assert.equal((await fetch(`${srv.base}/cue.bin`, { headers: { 'if-none-match': etag } })).status, 304);
    await post(srv.base, '/api/admin/color-check', {}, { 'x-admin-key': KEY });
    const r2 = await fetch(`${srv.base}/cue.bin`, { headers: { 'if-none-match': etag } });
    assert.equal(r2.status, 200);
    const cue2 = decodeCue(new Uint8Array(await r2.arrayBuffer()));
    assert(cue2.seq > cue.seq);
    assert.equal(cue2.colourCheck, true);
    assert(cue2.colourStartMs > Date.now());
    const t = Number(await (await fetch(`${srv.base}/api/time`)).text());
    assert(Math.abs(t - Date.now()) < 1000);
  } finally {
    await srv.stop();
  }
});

test('G7 graph store: O(1) indexes, journal flush, replay after kill -9, compaction', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-g7-'));
  const script = `
    const { InviteGraphStore } = await import(${JSON.stringify(new URL('../server/invite-graph.js', import.meta.url).href)});
    const g = new InviteGraphStore();
    const mode = process.argv[1];
    if (mode === 'write') {
      const root = g.getRoot();
      const link = g.createCustomLink(root.id, 'Rodzina');
      let parent = root;
      for (let i = 0; i < 2000; i++) parent = g.admitChild(i % 3 ? root.id : parent.id, i % 2 ? 'qr' : 'link', 'P' + i, false, i % 5 ? null : link);
      g.deleteCustomLink(root.id, g.createCustomLink(root.id, 'tmp').token);
      g.flush();
      process.kill(process.pid, 'SIGKILL'); // crash: no snapshot, only journal objects
    } else {
      const root = g.getRoot();
      const p = g.getMemberProfile(root);
      console.log(JSON.stringify({ n: g.data.nodes.length, links: p.links.length, uses: p.links[0]?.usesCount, kids: p.childrenCount, seq: g.data.nextSeq, viaQr: root.stats.invitedViaQr }));
      if (mode === 'compact') g.compact();
    }`;
  const run = (mode) => spawnSync(process.execPath, ['--input-type=module', '-e', script, mode], { env: { ...process.env, DATA_DIR: dir, GRAPH_FLUSH_MS: '100000' }, encoding: 'utf8' });
  try {
    run('write');
    const a = JSON.parse(run('read').stdout);
    assert.equal(a.n, 2001);
    assert.equal(a.links, 1, 'deleted link stays deleted after replay');
    assert.equal(a.uses, 400);
    assert.equal(a.seq, 2002);
    assert.equal(a.viaQr + 0 > 0, true);
    JSON.parse(run('compact').stdout);
    assert.equal(fs.readdirSync(path.join(dir, 'graph-journal')).length, 0, 'compaction removes covered journal objects');
    const b = JSON.parse(run('read').stdout);
    assert.deepEqual(b, a);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('S12 POST /api/join: idempotent by client memberToken, validation, then WS auth with it; 503 + Retry-After when shedding', async () => {
  const crypto = await import('node:crypto');
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const root = await srv.openWs();
    root.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    const { profile } = await root.nextMsg((m) => m.type === 'member_authed');

    const tok = crypto.randomBytes(24).toString('base64url');
    const body = { invite: profile.qrToken, memberToken: tok, name: 'Zosia', method: 'qr' };
    const a = await post(srv.base, '/api/join', body);
    assert.equal(a.status, 201);
    assert.equal(a.headers.get('cache-control'), 'no-store');
    const ja = await json(a);
    const b = await json(await post(srv.base, '/api/join', body)); // retry
    assert.equal(b.existing, true);
    assert.equal(b.profile.id, ja.profile.id, 'retry returns the same node');
    assert.equal(ja.activeRoomCode, 'LIVE');

    assert.equal((await post(srv.base, '/api/join', { ...body, memberToken: 'short' })).status, 400);
    assert.equal((await post(srv.base, '/api/join', { ...body, memberToken: crypto.randomBytes(24).toString('hex'), invite: 'nope' })).status, 404);
    assert.equal((await post(srv.base, '/api/join', { invite: profile.qrToken, memberToken: crypto.randomBytes(24).toString('hex') })).status, 400);

    const ws = await srv.openWs();
    ws.sendJson({ type: 'auth_member', memberToken: tok });
    const au = await ws.nextMsg((m) => m.type === 'member_authed');
    assert.equal(au.profile.name, 'Zosia');
    await ws.nextMsg((m) => m.type === 'session_joined');
    for (const w of [admin, root, ws]) w.close();
  } finally {
    await srv.stop();
  }
  const busy = await startServer({ ENV_FILE: '/nonexistent', SHED_INFLIGHT: '0' });
  try {
    const r = await post(busy.base, '/api/join', { invite: 'x', memberToken: 'y'.repeat(40) });
    assert.equal(r.status, 503);
    const ra = Number(r.headers.get('retry-after'));
    assert(ra >= 2 && ra <= 10);
  } finally {
    await busy.stop();
  }
});

test('S11 POST /api/hb: text or JSON body, online + visible in admin graph, memory only, interval scaling', async () => {
  const { intervalSec } = await import('../server/presence.js');
  assert.equal(intervalSec(10), 30);
  assert.equal(intervalSec(2000), 30);
  assert.equal(intervalSec(100000), 300);
  assert.equal(intervalSec(1e6), 300);
  assert(intervalSec(51000) > 140 && intervalSec(51000) < 170);
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    admin.close();
    const node = async () => (await json(await fetch(`${srv.base}/api/admin/graph`, { headers: H }))).graph.nodes[0];
    assert.equal((await node()).online, false);
    const r = await fetch(`${srv.base}/api/hb`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: `${rootMemberToken}:0` });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '30');
    let n = await node();
    assert.equal(n.online, true);
    assert.equal(n.visible, false);
    await post(srv.base, '/api/hb', { memberToken: rootMemberToken, v: 1 });
    n = await node();
    assert.equal(n.visible, true);
    assert.equal((await fetch(`${srv.base}/api/hb`, { method: 'POST', body: 'nobody:1' })).status, 404);
    const { decodeCue } = await import('../public/js/cue.js');
    const cue = decodeCue(new Uint8Array(await (await fetch(`${srv.base}/cue.bin`)).arrayBuffer()));
    assert.equal(cue.hbMs, 30000);
    const { text } = await graphFiles(srv.dataDir);
    assert(!/visible|"t":/.test(text), 'presence never persisted');
  } finally {
    await srv.stop();
  }
});

test('S10 syncMode: ws default, hybrid caps singer sockets at WS_MAX (use_cue), cue moves all singers; owner keeps WS', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent', WS_MAX: '2', CANTARE_ENABLE_CUE: '1' });
  const H = { 'x-admin-key': KEY };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const singer = async () => {
      const w = await srv.openWs();
      w.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
      return { w, m: await w.nextMsg((m) => m.type === 'session_joined' || m.type === 'use_cue') };
    };
    const s = [];
    for (let i = 0; i < 3; i++) s.push(await singer());
    assert(s.every((x) => x.m.type === 'session_joined'), "'ws' mode has no cap");
    assert.equal((await json(await post(srv.base, '/api/admin/session', { syncMode: 'bogus' }, H))).ok, false);
    const ok = await json(await post(srv.base, '/api/admin/session', { syncMode: 'hybrid' }, H));
    assert.equal(ok.schedule.syncMode, 'hybrid');
    const over = await singer();
    assert.equal(over.m.type, 'use_cue');
    assert.equal(over.m.cue, '/cue.bin');
    await post(srv.base, '/api/admin/session', { syncMode: 'cue' }, H);
    for (const x of s) x.w.close();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await singer()).m.type, 'use_cue');
    // the owner always keeps WS
    const ot = await json(await post(srv.base, '/api/admin/owner-ticket', {}, H));
    const o = await srv.openWs();
    o.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    await o.nextMsg((m) => m.type === 'member_authed');
    o.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    const oj = await o.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    const again = await srv.openWs();
    again.sendJson({ type: 'auth_member', memberToken: rootMemberToken, ownerToken: oj.ownerToken });
    assert.equal((await again.nextMsg((m) => m.type === 'session_joined' || m.type === 'use_cue')).type, 'session_joined');
    for (const w of [admin, o, again, over.w]) w.close();
  } finally {
    await srv.stop();
  }
});

test('S14 scale mode: pollHint 30 s idle / 12.5 s near a start, lead >= 30 s, Dyrygent refused in cue mode; ws mode unchanged', async () => {
  const { decodeCue } = await import('../public/js/cue.js');
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent', CANTARE_ENABLE_CUE: '1' });
  const H = { 'x-admin-key': KEY };
  const cue = async () => decodeCue(new Uint8Array(await (await fetch(`${srv.base}/cue.bin`)).arrayBuffer()));
  try {
    assert.equal((await cue()).pollMs, 1000, 'ws mode');
    const s = await json(await post(srv.base, '/api/admin/session', { syncMode: 'cue', leadMs: 2500 }, H));
    assert.equal(s.schedule.effectiveLeadMs, 30000);
    assert.equal((await cue()).pollMs, 30000, 'idle in scale mode');
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const ot = await json(await post(srv.base, '/api/admin/owner-ticket', {}, H));
    const o = await srv.openWs();
    o.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    await o.nextMsg((m) => m.type === 'member_authed');
    o.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    await o.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    o.sendJson({ type: 'leader_action', action: 'play', beat: 0 });
    const p = await o.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    assert(p.state.startedAtServerMs - p.serverTime >= 30000, 'scale-mode lead >= 30 s');
    assert.equal((await cue()).pollMs, 12500, 'near/in a song');
    o.sendJson({ type: 'leader_action', action: 'set_mode', mode: 'conductor' });
    assert.equal((await o.nextMsg((m) => m.type === 'error')).code, 'DYRYGENT_SMALL_ONLY');
    admin.close();
    o.close();
  } finally {
    await srv.stop();
  }
});

test('bcbee65-fix: hybrid/cue refused unless CANTARE_ENABLE_CUE=1; schedule reports cueEnabled; saved scale mode falls back to ws', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    for (const mode of ['hybrid', 'cue']) {
      const r = await post(srv.base, '/api/admin/session', { syncMode: mode }, H);
      assert.equal(r.status, 400, mode);
    }
    const st = await json(await fetch(`${srv.base}/api/admin/session`, { headers: H }));
    assert.equal(st.schedule.syncMode, 'ws');
    assert.equal(st.schedule.cueEnabled, false);
    assert.equal((await post(srv.base, '/api/admin/session', { syncMode: 'ws', leadMs: 3000 }, H)).status, 200);
  } finally {
    await srv.stop();
  }
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createSession } = await import('../server/session.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-cue-off-'));
  try {
    fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ syncMode: 'cue', leadMs: 30000 }));
    const prev = process.env.CANTARE_ENABLE_CUE;
    delete process.env.CANTARE_ENABLE_CUE;
    const s = createSession({ dataDir: dir, initialState: () => ({}) });
    assert.equal(s.data.syncMode, 'ws');
    if (prev !== undefined) process.env.CANTARE_ENABLE_CUE = prev;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('S4-fix: a reconnecting owner and borrower can act (ws in the session room); no silent drop (NOT_LEADER)', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent' });
  const H = { 'x-admin-key': KEY };
  try {
    const stray = await srv.openWs();
    stray.sendJson({ type: 'leader_action', action: 'play' });
    assert.equal((await stray.nextMsg((m) => m.type === 'error')).code, 'NOT_LEADER', 'not in any room: answered, not dropped');
    stray.close();

    const g = await json(await fetch(`${srv.base}/api/admin/graph`, { headers: H }));
    const ot = await json(await post(srv.base, '/api/admin/owner-ticket', {}, H));
    const a = await srv.openWs();
    a.sendJson({ type: 'auth_member', memberToken: g.rootMemberToken });
    const { profile } = await a.nextMsg((m) => m.type === 'member_authed');
    a.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    const owned = await a.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    a.close();
    await new Promise((r) => setTimeout(r, 150));

    const singer = await srv.openWs();
    singer.sendJson({ type: 'claim_invite', token: profile.qrToken, method: 'qr', anonymous: true });
    await singer.nextMsg((m) => m.type === 'session_joined');

    // owner comes back (reload / screen on): its press reaches the singer
    const b = await srv.openWs();
    b.sendJson({ type: 'auth_member', memberToken: g.rootMemberToken, ownerToken: owned.ownerToken });
    const back = await b.nextMsg((m) => m.type === 'session_joined');
    assert.equal(back.holder, 'you');
    b.sendJson({ type: 'leader_action', action: 'play', beat: 0 });
    await singer.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);

    // lend to a borrower, borrower reconnects with its batonToken and still leads
    b.sendJson({ type: 'handoff_create' });
    const bt = await b.nextMsg((m) => m.type === 'handoff_ticket');
    const c = await srv.openWs();
    c.sendJson({ type: 'claim_invite', token: bt.ticket, method: 'qr', name: 'Ola' });
    const adm = await c.nextMsg((m) => m.type === 'invite_admitted');
    c.sendJson({ type: 'handoff_claim', ticket: bt.ticket });
    const bj = await c.nextMsg((m) => m.type === 'session_joined' && m.role === 'conductor');
    c.close();
    await new Promise((r) => setTimeout(r, 150));
    const c2 = await srv.openWs();
    c2.sendJson({ type: 'auth_member', memberToken: adm.memberToken, batonToken: bj.batonToken });
    const cj = await c2.nextMsg((m) => m.type === 'session_joined');
    assert.equal(cj.holder, 'you');
    c2.sendJson({ type: 'leader_action', action: 'pause' });
    await singer.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying);
    for (const w of [b, c2, singer]) w.close();
  } finally {
    await srv.stop();
  }
});
