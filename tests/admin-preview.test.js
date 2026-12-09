// ADMIN 0.17.5 Podgląd (team/ADMIN-0175.md §2): the admin socket hears the room state on EVERY change (play, pause,
// seek, song, tempo) with serverTime, so the preview needs no requests per word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const KEY = 'preview-key';
const H = { 'x-admin-key': KEY };
const send = (ws, m) => ws.send(JSON.stringify(m));

test('admin_session follows play, pause, seek, song and tempo, with serverTime, matching the singer state', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const admin = await srv.openWs();
    send(admin, { type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const first = await admin.nextMsg((m) => m.type === 'admin_session');
    assert.ok(Math.abs(first.serverTime - Date.now()) < 1000, 'serverTime on subscribe');
    const singer = await srv.openWs();
    send(singer, { type: 'auth_member', memberToken: rootMemberToken });
    await singer.nextMsg((m) => m.type === 'session_joined');
    const ot = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H })).json();
    const cond = await srv.openWs();
    send(cond, { type: 'auth_member', memberToken: rootMemberToken });
    await cond.nextMsg((m) => m.type === 'session_joined');
    send(cond, { type: 'handoff_claim', ticket: ot.ticket });
    await cond.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);

    const steps = [
      [{ action: 'select_song', songId: 'bog-sie-rodzi', bpm: 100 }, (s) => s.songId === 'bog-sie-rodzi' && !s.isPlaying],
      [{ action: 'play', beat: -3 }, (s) => s.isPlaying && s.startBeat === -3],
      [{ action: 'set_tempo', tempoScale: 1.1 }, (s) => s.tempoScale === 1.1],
      [{ action: 'seek', beat: 12 }, (s) => s.startBeat === 12],
      [{ action: 'pause' }, (s) => !s.isPlaying && s.songId === 'bog-sie-rodzi' && s.startBeat >= 12],
    ];
    for (const [action, done] of steps) {
      send(cond, { type: 'leader_action', ...action });
      const sung = await singer.nextMsg((m) => m.type === 'state_sync' && done(m.state));
      const seen = await admin.nextMsg((m) => m.type === 'admin_session' && done(m.state), 1000);
      assert.deepEqual(seen.state, sung.state, `${action.action}: admin sees exactly the singer state`);
      assert.ok(Math.abs(seen.serverTime - sung.serverTime) < 50, `${action.action}: serverTime`);
    }
    for (const w of [admin, singer, cond]) w.close();
  } finally {
    await srv.stop();
  }
});

// ---- pure parts (public/js/admin-preview.js) ----
import { previewAt, nextChangeMs, createConfirmTap } from '../public/js/admin-preview.js';
import { locate } from '../public/js/playhead.js';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';

test('Podgląd: idle, countdown seconds, playing word = the singer playhead, paused, Dyrygent', () => {
  const carol = CAROLS.find((c) => c.id === 'cicha-noc');
  const tl = buildSongTimeline(carol);
  const idle = { songId: carol.id, mode: 'auto', isPlaying: false, startBeat: 0, startedAtServerMs: 0, bpm: 112, tempoScale: 1 };
  assert.equal(previewAt(tl, idle, 5000).chip, 'idle');
  const S = 100_000; // song start (beat 0)
  const st = { ...idle, isPlaying: true, startBeat: -3, startedAtServerMs: S - (3 * 60000) / 112 };
  assert.deepEqual([previewAt(tl, st, S - 2500).chip, previewAt(tl, st, S - 2500).seconds], ['countdown', 3]);
  assert.equal(previewAt(tl, st, S - 999).seconds, 1);
  // over the first minute, every 7 ms: line and lit word equal the singer's locate()
  let lit = 0;
  for (let now = S + 1; now < S + 60000; now += 7) {
    const p = previewAt(tl, st, now);
    const s = locate(tl, st, now);
    assert.equal(p.chip, 'playing');
    assert.deepEqual([p.lineIdx, p.wordIdx], [s.lineIdx, s.wordIdx], `t+${now - S}`);
    assert.equal(p.verse, tl.flatLines[s.lineIdx].verseIndex + 1);
    if (p.wordIdx >= 0) lit += 1;
  }
  assert.ok(lit > 1000);
  const paused = { ...idle, startBeat: 20 };
  assert.equal(previewAt(tl, paused, 0).chip, 'paused');
  assert.equal(previewAt(tl, paused, 0).lineIdx, locate(tl, paused, 0).lineIdx);
  const dyr = { ...idle, mode: 'conductor', manualLineIndex: 2, manualWordIndex: 1 };
  assert.deepEqual([previewAt(tl, dyr, 0).lineIdx, previewAt(tl, dyr, 0).wordIdx], [2, 1]);
});

test('Podgląd: the timer wakes exactly on word edges and countdown seconds (no polling)', () => {
  const carol = CAROLS.find((c) => c.id === 'cicha-noc');
  const tl = buildSongTimeline(carol);
  const S = 100_000;
  const st = { songId: carol.id, mode: 'auto', isPlaying: true, startBeat: -3, startedAtServerMs: S - (3 * 60000) / 112, bpm: 112, tempoScale: 1 };
  assert.equal(Math.round(nextChangeMs(tl, st, S - 3400)), S - 3000);
  assert.equal(Math.round(nextChangeMs(tl, st, S - 1500)), S - 1000);
  assert.equal(Math.round(nextChangeMs(tl, st, S - 200)), S);
  let now = S + 1;
  let wakes = 0;
  while (now < S + 20000) {
    const next = nextChangeMs(tl, st, now);
    assert.ok(next > now, 'moves forward');
    const before = previewAt(tl, st, next - 1);
    const at = previewAt(tl, st, next + 1);
    assert.ok(before.wordIdx !== at.wordIdx || before.lineIdx !== at.lineIdx, `a change at ${next - S}`);
    now = next + 1;
    wakes += 1;
  }
  assert.ok(wakes > 10 && wakes < 200, `${wakes} wakes in 20 s`);
  assert.equal(nextChangeMs(tl, { ...st, isPlaying: false }, S), Infinity);
});

test('confirm tap (owner 13:08): one tap sends nothing, two taps in 3 s fire once, after 3 s re-arms, <300 ms ignored', () => {
  const c = createConfirmTap({ windowMs: 3000, guardMs: 300 });
  assert.equal(c.tap(0), 'arm');
  assert.equal(c.armed, true);
  assert.equal(c.tap(120), 'ignore', 'gloved double tap');
  assert.equal(c.tap(299), 'ignore');
  assert.equal(c.tap(800), 'fire');
  assert.equal(c.armed, false);
  assert.equal(c.tap(900), 'arm', 'after firing, the next tap arms again');
  assert.equal(c.tap(3900), 'arm', 'a tap after 3 s only re-arms');
  assert.equal(c.tap(6800), 'fire');
  c.tap(10_000);
  c.reset();
  assert.equal(c.tap(10_500), 'arm', 'reset (timer, socket closed) disarms');
});
