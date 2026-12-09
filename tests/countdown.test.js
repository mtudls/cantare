// Countdown (owner 09 Dec 12:41): "UX byłby lepszy gdyby licznik (3,2,1) szedł co 1 s."
// The 3-2-1 overlay ticks once per wall-clock second, anchored to the song start on the shared clock; a start
// from the top lands the first word one lead after the press; digits that do not fit in the lead are not shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, json } from './helpers.js';
import { countdownAt, locate } from '../public/js/playhead.js';
import { DEFAULT_LEAD_MS } from '../server/session.js';

const KEY = 'countdown-key';
const TOL = 30; // ms

const songStart = (s) => s.startedAtServerMs + (-s.startBeat * 60000) / (s.bpm * s.tempoScale);

/** The press P, then label at every ms from P to the start S: returns [{label, from}] runs. */
function runs(state, leadMs, press) {
  const S = songStart(state);
  const out = [];
  for (let t = press; t < S; t += 1) {
    const { label } = countdownAt(state, t, leadMs);
    if (!out.length || out[out.length - 1].label !== label) out.push({ label, from: t - S });
  }
  return out;
}

test('default lead is 3.5 s: a full 3-2-1', () => {
  assert.equal(DEFAULT_LEAD_MS, 3500);
});

test('digits tick on whole seconds before the start, in any tempo (±30 ms)', () => {
  for (const bpm of [60, 92, 120, 180]) {
    for (const tempoScale of [0.75, 1, 1.25]) {
      const press = 1_000_000;
      const lead = 3500;
      const countIn = (3 * 60000) / (bpm * tempoScale);
      const state = { isPlaying: true, startBeat: -3, startedAtServerMs: press + lead - countIn, bpm, tempoScale };
      const r = runs(state, lead, press);
      assert.deepEqual(r.map((x) => x.label), ['·', '3', '2', '1'], `${bpm} bpm ×${tempoScale}`);
      const want = [-3500, -3000, -2000, -1000];
      r.forEach((x, i) => assert(Math.abs(x.from - want[i]) <= TOL, `${bpm}×${tempoScale} "${x.label}" at ${x.from}`));
      // "1" ends exactly at the start: beat 0 is reached there and the overlay is gone (beat >= 0)
      const S = songStart(state);
      assert(Math.abs(S - (press + lead)) <= TOL);
      assert.equal(locate({ flatLines: [], totalBeats: 10 }, state, S + 1).countdown, false);
      assert.equal(locate({ flatLines: [], totalBeats: 10 }, state, S - TOL).countdown, true);
    }
  }
});

test('nextMs is the next label change, so the render loop wakes on the second', () => {
  const state = { isPlaying: true, startBeat: -3, startedAtServerMs: 10_000, bpm: 100, tempoScale: 1 };
  const S = songStart(state);
  assert.equal(countdownAt(state, S - 3400, 3500).nextMs, S - 3000);
  assert.equal(countdownAt(state, S - 2999, 3500).nextMs, S - 2000);
  assert.equal(countdownAt(state, S - 1500, 3500).nextMs, S - 1000);
  assert.equal(countdownAt(state, S - 10, 3500).nextMs, S);
  assert.equal(countdownAt(state, S - 2500, 2500).nextMs, S - 2000);
});

test('an admin lead under 3.5 s shows only the digits that fit', () => {
  const cases = [
    [3000, ['3', '2', '1']],
    [2500, ['·', '2', '1']],
    [2000, ['2', '1']],
    [1500, ['·', '1']],
    [1000, ['1']],
  ];
  for (const [lead, want] of cases) {
    const press = 50_000;
    const state = { isPlaying: true, startBeat: -3, startedAtServerMs: press + lead - 1800, bpm: 100, tempoScale: 1 };
    assert.deepEqual(runs(state, lead, press).map((x) => x.label), want, `lead ${lead}`);
  }
  // scale mode (30 s): quiet "·" for 27 s, then 3-2-1
  const state = { isPlaying: true, startBeat: -3, startedAtServerMs: 30_000 - 1800, bpm: 100, tempoScale: 1 };
  assert.deepEqual(runs(state, 30000, 0).map((x) => [x.label, x.from]), [['·', -30000], ['3', -3000], ['2', -2000], ['1', -1000]]);
});

test('server: a start from the top puts the first word one lead after the press (±30 ms); scale mode keeps 30 s', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY, ENV_FILE: '/nonexistent', CANTARE_ENABLE_CUE: '1' });
  const H = { 'x-admin-key': KEY, 'Content-Type': 'application/json' };
  try {
    const admin = await srv.openWs();
    admin.sendJson({ type: 'admin_subscribe', adminKey: KEY });
    const { rootMemberToken } = await admin.nextMsg((m) => m.type === 'admin_graph_update');
    const owner = await srv.openWs();
    owner.sendJson({ type: 'auth_member', memberToken: rootMemberToken });
    await owner.nextMsg((m) => m.type === 'session_joined');
    const ot = await json(await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H }));
    owner.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    const joined = await owner.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    const epoch = joined.conductorEpoch;
    const play = async (bpm) => {
      owner.sendJson({ type: 'leader_action', action: 'select_song', songId: 'cicha-noc', bpm, epoch });
      await owner.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying && m.state.bpm === bpm);
      const t0 = Date.now();
      owner.sendJson({ type: 'leader_action', action: 'play', beat: -3, epoch });
      const m = await owner.nextMsg((x) => x.type === 'state_sync' && x.state.isPlaying);
      return { S: songStart(m.state), press: m.serverTime, t0, state: m.state };
    };
    for (const bpm of [60, 120]) {
      const { S, press } = await play(bpm);
      assert(Math.abs(S - (press + 3500)) <= TOL, `${bpm} bpm: start ${S - press} ms after the press`);
      owner.sendJson({ type: 'leader_action', action: 'pause', epoch });
      await owner.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying);
    }
    // config carries the effective lead for the client's fit rule
    const cfg = await json(await fetch(srv.base + '/api/config'));
    assert.equal(cfg.effectiveLeadMs, 3500);
    // a resume from the middle is unchanged: it waits out the lead at the resume point
    owner.sendJson({ type: 'leader_action', action: 'play', beat: 8, epoch });
    const mid = await owner.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    assert(Math.abs(mid.state.startedAtServerMs - (mid.serverTime + 3500)) <= TOL);
    // scale mode is untouched: its 30 s minimum lead still applies, and the first word lands 30 s after the press
    owner.sendJson({ type: 'leader_action', action: 'pause', epoch });
    await owner.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying);
    const sc = await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: H, body: JSON.stringify({ syncMode: 'cue', leadMs: 3500 }) });
    assert.equal((await json(sc)).schedule.effectiveLeadMs, 30000);
    const big = await play(100);
    assert(Math.abs(big.S - (big.press + 30000)) <= TOL, `scale: start ${big.S - big.press} ms after the press`);
    for (const w of [admin, owner]) w.close();
  } finally {
    await srv.stop();
  }
});

test('late joiners skip the countdown', () => {
  const state = { isPlaying: true, startBeat: -3, startedAtServerMs: 100_000, bpm: 100, tempoScale: 1 };
  const S = songStart(state);
  for (const late of [1, 500, 5000, 60000]) assert.equal(locate({ flatLines: [], totalBeats: 1000 }, state, S + late).countdown, false);
});
