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
