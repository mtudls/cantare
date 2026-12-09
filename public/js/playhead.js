// Cantare — the one place where "which word is it now?" is answered.
// Position always comes from the anchor in the shared state plus the synced clock:
//   beat = startBeat + (now - startedAtServerMs) * bpm * tempoScale / 60000
// First join, reconnect, screen-on, reopen and every scheduled tick use exactly this, so a phone that
// arrives late lands on the same word as everyone else. Nothing is accumulated between calls.

/**
 * Lead time before a resume from the middle of a carol (startBeat >= 0): everyone waits at the resume
 * point with the breath cue, instead of the lyric running backwards from it. A start from the top
 * (startBeat < 0) counts down through the lead as before.
 */
export function isArmed(state, nowMs) {
  return Boolean(state.isPlaying && state.startBeat >= 0 && nowMs < state.startedAtServerMs);
}

/** @returns {number} current beat (negative during the 3-2-1 lead-in) */
export function beatAt(state, nowMs) {
  if (!state.isPlaying || isArmed(state, nowMs)) return state.startBeat;
  return state.startBeat + ((nowMs - state.startedAtServerMs) * state.bpm * state.tempoScale) / 60000;
}

export function lineIndexAt(timeline, beat) {
  const lines = timeline.flatLines;
  for (let i = 0; i < lines.length; i += 1) {
    if (beat < lines[i].endBeat) return i;
  }
  return Math.max(0, lines.length - 1);
}

/**
 * Where the song is at nowMs.
 * @returns {{beat:number, lineIdx:number, wordIdx:number, countdown:boolean}}
 *   wordIdx is -1 between words; countdown is true only before beat 0 of a playing song.
 */
export function locate(timeline, state, nowMs, leadBeats = 0) {
  const beat = beatAt(state, nowMs) + (state.isPlaying ? leadBeats : 0);
  const clamped = Math.max(0, Math.min(timeline.totalBeats, beat));
  const lineIdx = lineIndexAt(timeline, clamped);
  const line = timeline.flatLines[lineIdx];
  let wordIdx = -1;
  if (line && state.isPlaying && !isArmed(state, nowMs)) {
    for (let i = 0; i < line.words.length; i += 1) {
      if (beat >= line.words[i].absStart && beat < line.words[i].absEnd) {
        wordIdx = i;
        break;
      }
    }
  }
  return { beat, lineIdx, wordIdx, countdown: Boolean(state.isPlaying && beat < 0) };
}

/**
 * The 3-2-1 overlay (owner 09 Dec 12:41): one digit per wall-clock second, anchored to the song start (beat 0) on
 * the shared clock: "3" from start-3 s, "2" from start-2 s, "1" from start-1 s until the start. A digit whose whole
 * second does not fit inside the lead (start - leadMs = the press) is not shown; before the first digit, "·".
 * Call only while a start from the top is counting in (playing, beat < 0).
 * @returns {{label:string, nextMs:number}} nextMs = server time the label changes next
 */
export function countdownAt(state, nowMs, leadMs) {
  const startMs = state.startedAtServerMs + (-state.startBeat * 60000) / (state.bpm * state.tempoScale);
  const count = Math.ceil((startMs - nowMs) / 1000);
  const fits = Math.min(3, Math.floor((Number(leadMs) || 0) / 1000));
  if (count >= 1 && count <= fits) return { label: String(count), nextMs: startMs - (count - 1) * 1000 };
  return { label: '·', nextMs: count > fits ? startMs - fits * 1000 : startMs };
}

// Lit-word fit (see app.js fitLitWords). Pure, so node tests can check it.
export const LIT_SCALE = { pp: 1.01, p: 1.03, mp: 1.05, mf: 1.08, f: 1.12, ff: 1.16 }; // = styles.css scales
export const LIT_OVERHANG_EM = 0.05;
export function litFit(restW, litW, scale, emPx) {
  if (!(restW > 0) || !(litW > 0)) return 1;
  const fit = (restW + 2 * LIT_OVERHANG_EM * emPx) / (litW * scale);
  return fit >= 1 ? 1 : Math.round(fit * 1000) / 1000;
}

/**
 * Playlist (team/PLAYLIST.md §5): the id marked „następna” in the conductor's songbook. Derived, no stored state:
 * the item after the current carol; the first item when the current carol is not on the list; none after the last.
 */
export function nextOnPlaylist(items, currentId) {
  if (!items.length) return null;
  const at = items.indexOf(currentId);
  if (at < 0) return items[0];
  return at + 1 < items.length ? items[at + 1] : null;
}
