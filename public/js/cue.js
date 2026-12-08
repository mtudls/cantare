// Binary cue (D1, ARCHITECTURE §3): 48 bytes, little-endian. Decoder shared by the client and the tests.
// 0 u8 ver · 1 u8 flags · 2 u16 carolNo · 4 u32 seq · 8 f64 anchorMs · 16 i32 anchorBeat×100 · 20 u8 bpm
// 21 u8 tempo% · 22 u16 line · 24 i16 word · 26 u8 kamertonNonce · 27 u8 pollHint(×0.5 s) · 28 u8 hbHint(×10 s)
// 29 u8 appVer · 30 u8 packVer · 31 u8 configVer · 32 f64 colourStartMs · 40 f64 kamertonAtMs
export const CUE_BYTES = 48;
export const CUE_VERSION = 1;
export const FLAG = { playing: 1, dyrygent: 2, chords: 4, audioAll: 8, colour: 16, live: 32 };

/** @param {ArrayBuffer|Uint8Array} buf */
export function decodeCue(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.byteLength < CUE_BYTES) return null;
  const v = new DataView(u8.buffer, u8.byteOffset, CUE_BYTES);
  if (v.getUint8(0) !== CUE_VERSION) return null;
  const f = v.getUint8(1);
  return {
    ver: v.getUint8(0),
    playing: Boolean(f & FLAG.playing),
    mode: f & FLAG.dyrygent ? 'conductor' : 'auto',
    showChords: Boolean(f & FLAG.chords),
    audioPolicy: f & FLAG.audioAll ? 'all' : 'leader-only',
    colourCheck: Boolean(f & FLAG.colour),
    live: Boolean(f & FLAG.live),
    carolNo: v.getUint16(2, true),
    seq: v.getUint32(4, true),
    anchorMs: v.getFloat64(8, true),
    anchorBeat: v.getInt32(16, true) / 100,
    bpm: v.getUint8(20),
    tempoScale: v.getUint8(21) / 100,
    line: v.getUint16(22, true),
    word: v.getInt16(24, true),
    kamertonNonce: v.getUint8(26),
    pollMs: v.getUint8(27) * 500,
    hbMs: v.getUint8(28) * 10000,
    appVer: v.getUint8(29),
    packVer: v.getUint8(30),
    configVer: v.getUint8(31),
    colourStartMs: v.getFloat64(32, true),
    kamertonAtMs: v.getFloat64(40, true),
  };
}

/** Hand-timed carols have fixed numbers (server/pack.js HAND_TIMED_CAROLS). */
export const TIMED_CAROL_IDS = {
  1: 'cicha-noc',
  2: 'wsrod-nocnej-ciszy',
  3: 'bog-sie-rodzi',
  4: 'przybiezeli-do-betlejem',
  5: 'lulajze-jezuniu',
};

const COLOUR_STEP_MS = 3000;

/**
 * A decoded cue as the v016 room state the stage already understands, so the poller and the WS
 * share ONE late-join path: position = f(startBeat, startedAtServerMs, bpm·tempo, server clock).
 * @param {ReturnType<typeof decodeCue>} c
 * @param {string|null} songId resolved from c.carolNo (null = unknown yet)
 */
export function cueToState(c, songId) {
  const colour = c.colourStartMs > 0;
  return {
    songId: songId || TIMED_CAROL_IDS[c.carolNo] || `#${c.carolNo}`,
    mode: c.mode,
    isPlaying: c.playing,
    startBeat: c.anchorBeat,
    startedAtServerMs: c.anchorMs,
    bpm: c.bpm,
    tempoScale: c.tempoScale,
    manualLineIndex: c.line,
    manualWordIndex: c.word,
    showChords: c.showChords,
    audioPolicy: c.audioPolicy,
    kamertonNonce: c.kamertonNonce,
    kamertonAtServerMs: c.kamertonAtMs,
    colorCheckStartMs: colour ? c.colourStartMs : 0,
    colorCheckStepMs: COLOUR_STEP_MS,
    colorCheckUntilMs: colour ? c.colourStartMs + COLOUR_STEP_MS * 3 : 0,
  };
}

/** Parse Cloudflare's /cdn-cgi/trace body: `ts=1765256400.123` (seconds) -> epoch ms, or null. */
export function parseTraceTs(text) {
  const m = /(?:^|\n)ts=(\d+(?:\.\d+)?)/.exec(String(text || ''));
  return m ? Math.round(Number(m[1]) * 1000) : null;
}

/**
 * NTP-style offset from samples {t0, t1 (local ms, send/receive), server (ms)}; the min-RTT sample wins.
 * @returns {{offsetMs:number, rttMs:number}|null}
 */
export function bestOffset(samples) {
  let best = null;
  for (const s of samples) {
    const rtt = Math.max(0, s.t1 - s.t0);
    if (!best || rtt < best.rttMs) best = { rttMs: rtt, offsetMs: Math.round(s.server - (s.t0 + rtt / 2)) };
  }
  return best;
}

/** Next poll delay: the server hint with jitter (±2.5 s at >=10 s, else ±15 %). */
export function nextPollDelay(pollMs, rnd = Math.random) {
  const base = Math.max(500, pollMs || 1000);
  const j = base >= 10000 ? 2500 : base * 0.15;
  return Math.round(base - j + rnd() * 2 * j);
}
