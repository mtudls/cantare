// /cue.bin encoder (S9, D1). Layout and decoder: public/js/cue.js.
import { CUE_BYTES, CUE_VERSION, FLAG } from '../public/js/cue.js';

const u8c = (n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
const u16c = (n) => Math.max(0, Math.min(0xffff, Math.round(Number(n) || 0)));
const i16c = (n) => Math.max(-0x8000, Math.min(0x7fff, Math.round(Number(n) || 0)));
const i32c = (n) => Math.max(-0x80000000, Math.min(0x7fffffff, Math.round(Number(n) || 0)));

/**
 * @param {object} p
 * @param {object} p.state v016 room state
 * @param {number} p.seq
 * @param {number} p.carolNo
 * @param {boolean} p.live
 * @param {number} p.now
 * @param {{appVer:number, packVer:number, configVer:number}} p.vers
 * @param {number} [p.pollHint] ×0.5 s (2 = 1 s)
 * @param {number} [p.hbHint] ×10 s (3 = 30 s)
 */
export function encodeCue({ state: s, seq, carolNo, live, now, vers, pollHint = 2, hbHint = 3 }) {
  const buf = Buffer.alloc(CUE_BYTES);
  let flags = 0;
  if (s.isPlaying) flags |= FLAG.playing;
  if (s.mode === 'conductor') flags |= FLAG.dyrygent;
  if (s.showChords) flags |= FLAG.chords;
  if (s.audioPolicy === 'all') flags |= FLAG.audioAll;
  if (s.colorCheckUntilMs && s.colorCheckUntilMs > now) flags |= FLAG.colour;
  if (live) flags |= FLAG.live;
  buf.writeUInt8(CUE_VERSION, 0);
  buf.writeUInt8(flags, 1);
  buf.writeUInt16LE(u16c(carolNo), 2);
  buf.writeUInt32LE(seq >>> 0, 4);
  buf.writeDoubleLE(Number(s.startedAtServerMs) || 0, 8);
  buf.writeInt32LE(i32c((Number(s.startBeat) || 0) * 100), 16);
  buf.writeUInt8(u8c(s.bpm), 20);
  buf.writeUInt8(u8c((Number(s.tempoScale) || 1) * 100), 21);
  buf.writeUInt16LE(u16c(s.manualLineIndex), 22);
  buf.writeInt16LE(i16c(s.manualWordIndex ?? -1), 24);
  buf.writeUInt8((Number(s.kamertonNonce) || 0) & 0xff, 26);
  buf.writeUInt8(u8c(pollHint), 27);
  buf.writeUInt8(u8c(hbHint), 28);
  buf.writeUInt8((vers.appVer || 0) & 0xff, 29);
  buf.writeUInt8((vers.packVer || 0) & 0xff, 30);
  buf.writeUInt8((vers.configVer || 0) & 0xff, 31);
  buf.writeDoubleLE(s.colorCheckUntilMs ? Number(s.colorCheckStartMs) || 0 : 0, 32);
  buf.writeDoubleLE(Number(s.kamertonAtServerMs) || 0, 40);
  return buf;
}
