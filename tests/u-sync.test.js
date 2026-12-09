// Sync rule (owner): position comes only from the anchor and the clock, on every entry.
// A phone joining at any moment must land on the same word as a phone that followed from the start,
// including after set_tempo / pause / seek re-anchor the state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';
import { synthesizeTimedCarol } from '../public/js/carol-timing.js';
import { beatAt, locate } from '../public/js/playhead.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Deterministic PRNG so a failure is reproducible
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The server's re-anchoring rules (server/index.js leader_action), restated.
function serverApply(s, action, now, arg, leadMs) {
  const cur = beatAt(s, now);
  if (action === 'play') return { ...s, isPlaying: true, startBeat: arg, startedAtServerMs: now + leadMs };
  if (action === 'pause') return { ...s, isPlaying: false, startBeat: Math.max(0, cur), startedAtServerMs: now };
  if (action === 'set_tempo') {
    const next = { ...s, tempoScale: arg };
    if (s.isPlaying) {
      next.startBeat = cur;
      next.startedAtServerMs = now;
    }
    return next;
  }
  if (action === 'seek') return { ...s, startBeat: arg, startedAtServerMs: s.isPlaying ? now + 180 : now };
  throw new Error(action);
}

// Independent reference: a phone that was there from the start and integrates beats segment by segment.
function referenceWord(timeline, segments, t) {
  let beat = null;
  for (const seg of segments) {
    if (t < seg.from) break;
    const until = Math.min(t, seg.to);
    beat = seg.playing ? seg.beat0 + ((until - seg.t0) * seg.bpm * seg.scale) / 60000 : seg.beat0;
    // lead time before a resume from the middle: everyone waits at the resume point, no word is lit
    if (seg.playing && seg.beat0 >= 0 && until < seg.t0) beat = null;
  }
  if (beat === null) return 'none';
  for (const line of timeline.flatLines) {
    for (let i = 0; i < line.words.length; i += 1) {
      if (beat >= line.words[i].absStart && beat < line.words[i].absEnd) return `${line.lineIndex}:${i}`;
    }
  }
  return 'none';
}

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/seed/koledy.json'), 'utf8'));
const carols = [...CAROLS, synthesizeTimedCarol(seed[0]), synthesizeTimedCarol(seed[Math.floor(seed.length / 2)])];

test('late joiners land on the reference word at random offsets, across tempo changes, pauses and seeks', () => {
  const rand = rng(20261209);
  let checked = 0;
  let lit = 0;
  for (const carol of carols) {
    const timeline = buildSongTimeline(carol);
    for (let run = 0; run < 12; run += 1) {
      const leadMs = [320, 2500, 15000, 45000][run % 4];
      let now = 1_765_256_400_000 + Math.floor(rand() * 1e6);
      let s = { isPlaying: false, startBeat: 0, startedAtServerMs: now, bpm: carol.bpm, tempoScale: 1 };
      const snapshots = []; // [{from, state}]
      const segments = [];
      const push = () => {
        snapshots.push({ from: now, state: s });
        if (segments.length) segments[segments.length - 1].to = now;
        segments.push({
          from: now,
          to: Infinity,
          playing: s.isPlaying,
          beat0: s.startBeat,
          t0: s.startedAtServerMs,
          bpm: s.bpm,
          scale: s.tempoScale,
        });
      };
      s = serverApply(s, 'play', now, -3, leadMs);
      push();
      for (let k = 0; k < 8; k += 1) {
        now += 1500 + Math.floor(rand() * 20000);
        const r = rand();
        if (r < 0.55) s = serverApply(s, 'set_tempo', now, 0.75 + Math.round(rand() * 10) * 0.05);
        else if (r < 0.7 && s.isPlaying) s = serverApply(s, 'pause', now);
        else if (r < 0.85 && !s.isPlaying) s = serverApply(s, 'play', now, s.startBeat, leadMs);
        else s = serverApply(s, 'seek', now, Math.floor(rand() * timeline.totalBeats));
        push();
      }
      const end = now + 30000;
      for (let j = 0; j < 60; j += 1) {
        const t = snapshots[0].from + rand() * (end - snapshots[0].from);
        // what a phone joining at t receives: the latest state, nothing else
        const snap = snapshots.filter((x) => x.from <= t).pop().state;
        const got = locate(timeline, snap, t);
        const want = snap.isPlaying ? referenceWord(timeline, segments, t) : 'none';
        assert.equal(got.wordIdx < 0 ? 'none' : `${got.lineIdx}:${got.wordIdx}`, want, `${carol.id} run ${run} t=${t}`);
        // no countdown replay for a phone that arrives after the start
        assert.equal(got.countdown, snap.isPlaying && got.beat < 0);
        if (snap.isPlaying && t > snap.startedAtServerMs && snap.startBeat >= 0) assert.equal(got.countdown, false);
        // a resume never runs backwards: during its lead the position is the resume point itself
        if (snap.isPlaying && snap.startBeat >= 0 && t < snap.startedAtServerMs) {
          assert.equal(got.beat, snap.startBeat);
          assert.equal(got.wordIdx, -1);
        }
        checked += 1;
        if (want !== 'none') lit += 1;
      }
    }
  }
  assert(checked >= 5000, `only ${checked} joins checked`);
  assert(lit > checked / 4, `only ${lit} of ${checked} joins landed on a lit word`);
});

test('there is exactly one beat formula in the client', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
  assert(!/startedAtServerMs\)\s*[*/]/.test(app), 'app.js computes a beat itself');
  assert(/import \{ beatAt, isArmed, lineIndexAt[^}]*\} from '\.\/playhead\.js'/.test(app));
  // the scheduler renders from the clock on every wake; it keeps no running position
  assert(!/currentBeat\s*\+=|beat\s*\+=/.test(app));
});
