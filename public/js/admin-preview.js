// ADMIN 0.17.5 (team/ADMIN-0175.md §1–2): pure parts of „Podgląd” and of the confirm tap on „Przejmij prowadzenie”.
// No DOM, so node tests run them against the same playhead the singers use.
import { locate, isArmed } from './playhead.js';

/**
 * What the singers see at nowMs (server clock), from the room state and the carol timeline.
 * @returns {{chip:'idle'|'paused'|'countdown'|'playing', lineIdx:number, wordIdx:number, verse:number, verses:number, seconds:number}}
 *   verse is 1-based; seconds = whole seconds until the start (countdown, or a resume waiting out its lead).
 */
export function previewAt(timeline, state, nowMs) {
  const lines = timeline?.flatLines || [];
  const verses = lines.reduce((n, l) => Math.max(n, (l.verseIndex ?? 0) + 1), 0);
  const out = (chip, lineIdx = 0, wordIdx = -1, seconds = 0) => ({
    chip,
    lineIdx,
    wordIdx,
    verse: (lines[lineIdx]?.verseIndex ?? 0) + 1,
    verses,
    seconds,
  });
  if (!state || !lines.length) return out('idle');
  if (state.mode === 'conductor') {
    const l = Math.max(0, Math.min(lines.length - 1, state.manualLineIndex | 0));
    return out('playing', l, state.manualWordIndex ?? -1);
  }
  const at = locate(timeline, state, nowMs);
  if (!state.isPlaying) return state.startBeat > 0 ? out('paused', at.lineIdx) : out('idle');
  if (isArmed(state, nowMs)) return out('countdown', at.lineIdx, -1, Math.ceil((state.startedAtServerMs - nowMs) / 1000));
  if (at.countdown) {
    const startMs = state.startedAtServerMs + (-state.startBeat * 60000) / (state.bpm * state.tempoScale);
    return out('countdown', 0, -1, Math.ceil((startMs - nowMs) / 1000));
  }
  return out('playing', at.lineIdx, at.wordIdx);
}

/** Server time of the next change of previewAt (a word or line edge, or the next countdown second); Infinity when still. */
export function nextChangeMs(timeline, state, nowMs) {
  const lines = timeline?.flatLines || [];
  if (!state || !state.isPlaying || state.mode === 'conductor' || !lines.length) return Infinity;
  if (isArmed(state, nowMs)) {
    const left = state.startedAtServerMs - nowMs;
    return nowMs + (left - Math.floor((left - 1) / 1000) * 1000);
  }
  const bpms = (state.bpm * state.tempoScale) / 60000;
  const at = locate(timeline, state, nowMs);
  const toMs = (b) => nowMs + (b - at.beat) / bpms;
  if (at.countdown) {
    const startMs = toMs(0);
    const left = startMs - nowMs;
    return left > 1000 ? startMs - Math.floor((left - 1) / 1000) * 1000 : startMs;
  }
  const line = lines[at.lineIdx];
  let next = at.beat < line.endBeat ? line.endBeat : Infinity;
  for (const w of line.words) {
    if (w.absStart > at.beat && w.absStart < next) next = w.absStart;
    if (w.absEnd > at.beat && w.absEnd < next) next = w.absEnd;
  }
  return next === Infinity ? Infinity : toMs(next);
}

/**
 * Owner 13:08: a second tap confirms. tap(now) → 'arm' (first tap: nothing is sent, the button asks „Na pewno?”),
 * 'ignore' (inside guardMs of the first: a gloved double tap is not a confirmation), 'fire' (second tap within
 * windowMs). Past windowMs the next tap arms again. reset() disarms (the 3 s timer, the socket closing).
 */
export function createConfirmTap({ windowMs = 3000, guardMs = 300 } = {}) {
  let armedAt = null;
  return {
    tap(now) {
      if (armedAt === null || now - armedAt >= windowMs) {
        armedAt = now;
        return 'arm';
      }
      if (now - armedAt < guardMs) return 'ignore';
      armedAt = null;
      return 'fire';
    },
    reset() {
      armedAt = null;
    },
    get armed() {
      return armedAt !== null;
    },
  };
}
