// U7 (opus): cue decoder helpers + SyncClient cue poller against a real server in syncMode 'cue'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, json } from './helpers.js';
import { cueToState, parseTraceTs, bestOffset, nextPollDelay, decodeCue } from '../public/js/cue.js';
import { encodeCue } from '../server/cue.js';

const KEY = 'u7-admin-key-0123456789';

test('U7 cue helpers: state mapping, trace ts, min-RTT offset, jittered delay', () => {
  const st = { isPlaying: true, mode: 'auto', startedAtServerMs: 1765256430000, startBeat: 0, bpm: 112, tempoScale: 1, manualLineIndex: 0, manualWordIndex: -1, kamertonNonce: 3, kamertonAtServerMs: 0, colorCheckStartMs: 1765256440000, colorCheckUntilMs: 1765256449000 };
  const c = decodeCue(encodeCue({ state: st, seq: 9, carolNo: 3, live: true, now: 1765256400000, vers: { appVer: 17, packVer: 1, configVer: 1 } }));
  const s = cueToState(c, null);
  assert.equal(s.songId, 'bog-sie-rodzi');
  assert.equal(s.isPlaying, true);
  assert.equal(s.startedAtServerMs, 1765256430000);
  assert.equal(s.colorCheckUntilMs - s.colorCheckStartMs, 9000);
  assert.equal(cueToState({ ...c, carolNo: 777 }, null).songId, '#777');
  assert.equal(cueToState({ ...c, carolNo: 777 }, 'gdy-sliczna-panna').songId, 'gdy-sliczna-panna');
  assert.equal(parseTraceTs('fl=1\nh=x\nts=1765256400.123\nip=…'), 1765256400123);
  assert.equal(parseTraceTs('<html>'), null);
  const b = bestOffset([
    { t0: 1000, t1: 1400, server: 6000 },
    { t0: 2000, t1: 2040, server: 7015 },
  ]);
  assert.deepEqual(b, { rttMs: 40, offsetMs: 4995 });
  for (let i = 0; i < 200; i += 1) {
    const d = nextPollDelay(12500);
    assert(d >= 10000 && d <= 15000, `12.5 s hint -> 10-15 s (${d})`);
    const e = nextPollDelay(1000);
    assert(e >= 850 && e <= 1150);
  }
});

function installBrowserStubs(base, store) {
  const listeners = {};
  globalThis.window = { location: new URL(base) };
  globalThis.document = { hidden: false, addEventListener: (t, f) => ((listeners[t] ||= []).push(f)) };
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => (store[k] = String(v)),
    removeItem: (k) => delete store[k],
  };
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = (u, o) => {
    calls.push(String(u));
    return realFetch(String(u).startsWith('/') ? base + u : u, o);
  };
  // Node defines a read-only global navigator: redefine it for the beacon.
  Object.defineProperty(globalThis, 'navigator', {
    value: { sendBeacon: (u, body) => (realFetch(base + u, { method: 'POST', body }), true) },
    configurable: true,
    writable: true,
  });
  return { calls, restore: () => (globalThis.fetch = realFetch) };
}

test('U7 SyncClient in cue mode: use_cue -> poll -> stage via the late-join path; play arrives on resync; hb marks online', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent', CANTARE_ENABLE_CUE: '1' });
  const H = { 'x-admin-key': KEY, 'content-type': 'application/json' };
  const stubs = installBrowserStubs(srv.base, {});
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    // owner phone (WS) to press play
    const ot = await json(await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H, body: '{}' }));
    const owner = await srv.openWs();
    owner.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    await owner.nextMsg((m) => m.type === 'member_authed');
    owner.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    await owner.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    await fetch(`${srv.base}/api/admin/session`, { method: 'POST', headers: H, body: JSON.stringify({ syncMode: 'cue', leadMs: 2500 }) });

    // a singer phone: member token in storage, the real SyncClient
    globalThis.localStorage.setItem('carmen_member_token_v1', rootMemberToken);
    const { SyncClient } = await import('../public/js/sync.js');
    const events = [];
    const wait = (pred, ms = 6000) =>
      new Promise((res, rej) => {
        const t0 = Date.now();
        const iv = setInterval(() => {
          const e = events.find(pred);
          if (e) {
            clearInterval(iv);
            res(e);
          } else if (Date.now() - t0 > ms) {
            clearInterval(iv);
            rej(new Error('timeout; got ' + events.map((x) => x.k).join(',')));
          }
        }, 20);
      });
    const sync = new SyncClient({
      onSessionJoined: (m) => events.push({ k: 'joined', m }),
      onStateSync: (state, t) => events.push({ k: 'state', state, t }),
      onClockSync: (rtt, off) => events.push({ k: 'clock', rtt, off }),
      onConnectionChange: (c) => events.push({ k: 'conn', c }),
      onConfigChanged: (cfg) => events.push({ k: 'config', cfg }),
    });
    sync.connect();
    const joined = await wait((e) => e.k === 'joined');
    assert.equal(joined.m.viaCue, true);
    assert.equal(joined.m.role, 'singer');
    assert.equal(joined.m.state.songId, 'cicha-noc');
    assert.equal(joined.m.state.isPlaying, false);
    assert(sync._cueMode && sync._cuePolling, 'switched to polling');
    const clk = await wait((e) => e.k === 'clock');
    assert(Math.abs(clk.off) < 50, `same-host clock offset ~0 (${clk.off})`);
    assert(stubs.calls.includes('/api/time'), 'no Cloudflare here: /api/time fallback');
    await wait((e) => e.k === 'config');
    // the WS must not reconnect in a loop after use_cue
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(sync._reconnectAttempt, 0);

    owner.sendJson({ type: 'leader_action', action: 'play', beat: 0 });
    const played = await owner.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    assert(played.state.startedAtServerMs - played.serverTime >= 30000, 'scale-mode lead');
    sync.resync(); // what the app does on visibility return
    const st = await wait((e) => e.k === 'state' && e.state.isPlaying);
    assert.equal(st.state.startedAtServerMs, played.state.startedAtServerMs, 'same anchor as WS: one late-join path');
    assert.equal(st.state.startBeat, played.state.startBeat);
    assert.equal(sync._cuePollMs, 12500, 'server-driven interval near a start');

    const g = await json(await fetch(`${srv.base}/api/admin/graph`, { headers: H }));
    assert.equal(g.graph.nodes[0].online, true, 'HTTP heartbeat marks the singer online');
    sync.stopCuePolling();
    sync.ws?.close();
    admin.close();
    owner.close();
  } finally {
    stubs.restore();
    await srv.stop();
  }
});
