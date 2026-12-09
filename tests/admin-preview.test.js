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
