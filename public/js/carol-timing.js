// Cantare — Deterministic Polish syllable-based timing for text-only carols (D15)
// Produces the exact carol/word shape consumed by public/js/carols.js buildSongTimeline().

const POLISH_SYLLABLE_RE = /i[aąeęoóuy]|[aąeęioóuy]/gi;
const DEFAULT_BPM = 96;
const BREATH_BEATS_PER_LINE = 2;
const FALLBACK_LINE_BEATS = 4;

const DYN_LABELS = {
  mp: 'mp · ciepło',
  mf: 'mf · pełnie',
  f: 'f · donośnie',
};

/**
 * Count Polish syllables in a word: 1 per vowel group, with `i` + vowel treated as one.
 * @param {string} word
 * @returns {number}
 */
export function countPolishSyllables(word) {
  if (!word || typeof word !== 'string') return 0;
  const matches = word.match(POLISH_SYLLABLE_RE);
  return matches ? matches.length : 0;
}

function normalizeLineForCompare(line) {
  return String(line || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function isMatchingRefrain(verseLines, refrainLines) {
  if (!Array.isArray(refrainLines) || refrainLines.length === 0) return false;
  if (verseLines.length !== refrainLines.length) return false;
  for (let i = 0; i < verseLines.length; i += 1) {
    if (normalizeLineForCompare(verseLines[i]) !== normalizeLineForCompare(refrainLines[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Time a single lyric line starting at `startBeat`.
 * Uses 1 beat per Polish syllable; falls back to even timing if the line has no vowels.
 * @param {string} lineText
 * @param {number} startBeat
 * @param {'mp'|'mf'|'f'} dyn
 * @returns {{ words: Array<{text:string,start:number,dur:number,dyn:string,pitch:number,swell:boolean}>, endBeat: number }}
 */
export function timeLine(lineText, startBeat, dyn = 'mp') {
  const tokens = String(lineText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return { words: [], endBeat: startBeat };
  }

  const counts = tokens.map((tok) => countPolishSyllables(tok));
  const totalSyllables = counts.reduce((sum, c) => sum + c, 0);

  let cursor = startBeat;
  const words = [];

  if (totalSyllables === 0) {
    // Vowel-less fallback: even timing across words over one 4/4 bar
    const evenDur = Math.round((FALLBACK_LINE_BEATS / tokens.length) * 100) / 100;
    for (const text of tokens) {
      words.push({ text, start: cursor, dur: evenDur, dyn, pitch: 0, swell: false });
      cursor = Math.round((cursor + evenDur) * 100) / 100;
    }
  } else {
    for (let i = 0; i < tokens.length; i += 1) {
      // Single-consonant Polish prepositions ("w", "z") get 0.5 beat so they still illuminate
      const dur = counts[i] > 0 ? counts[i] : 0.5;
      words.push({ text: tokens[i], start: cursor, dur, dyn, pitch: 0, swell: false });
      cursor = Math.round((cursor + dur) * 100) / 100;
    }
  }

  return { words, endBeat: cursor };
}

/**
 * Convert a compact pack carol ({ n, id, title, verses: string[][], refrain?: string[] })
 * into the full carol object compatible with buildSongTimeline() and the expressive renderer.
 * Leaves hand-timed carols untouched if passed through.
 */
export function synthesizeTimedCarol(raw) {
  if (!raw) return null;
  if (raw.handTimed || (Array.isArray(raw.melody) && raw.melody.length > 0)) {
    return raw;
  }

  const rawVerses = Array.isArray(raw.verses) ? raw.verses : [];
  const refrainLines = Array.isArray(raw.refrain) ? raw.refrain : null;
  const bpm = typeof raw.bpm === 'number' && raw.bpm >= 40 && raw.bpm <= 200 ? raw.bpm : DEFAULT_BPM;

  let stanzaNum = 0;
  let maxVerseBeats = 0;
  const builtVerses = [];

  for (let vIdx = 0; vIdx < rawVerses.length; vIdx += 1) {
    const rawLines = Array.isArray(rawVerses[vIdx]) ? rawVerses[vIdx] : [];
    const cleanLines = rawLines.map((l) => String(l || '').trim()).filter(Boolean);
    if (cleanLines.length === 0) continue;

    const isRefrain = isMatchingRefrain(cleanLines, refrainLines);
    if (!isRefrain) stanzaNum += 1;

    let beatCursor = 0;
    const lines = [];

    for (let lIdx = 0; lIdx < cleanLines.length; lIdx += 1) {
      const isLastLine = lIdx === cleanLines.length - 1;
      const dyn = isRefrain ? 'f' : isLastLine ? 'mf' : 'mp';
      const timed = timeLine(cleanLines[lIdx], beatCursor, dyn);

      lines.push({
        breathBefore: true,
        chord: '',
        dynamicLabel: DYN_LABELS[dyn] || DYN_LABELS.mp,
        words: timed.words,
      });

      beatCursor = Math.round((timed.endBeat + BREATH_BEATS_PER_LINE) * 100) / 100;
    }

    if (beatCursor > maxVerseBeats) maxVerseBeats = beatCursor;

    builtVerses.push({
      number: isRefrain ? 0 : stanzaNum,
      label: isRefrain ? 'Refren' : `Zwrotka ${stanzaNum}`,
      isRefrain,
      lengthBeats: beatCursor,
      lines,
    });
  }

  const verseLengthBeats = Math.max(8, Math.ceil(maxVerseBeats));

  return {
    n: raw.n,
    id: raw.id,
    title: raw.title,
    subtitle: raw.subtitle || 'Tradycyjna kolęda',
    mood: raw.mood || 'Tradycyjna · tekst',
    key: raw.key || '',
    meter: '4/4',
    beatsPerBar: 4,
    bpm,
    verseLengthBeats,
    startingChord: null,
    startingNote: null,
    melody: [],
    chords: [],
    handTimed: false,
    defaultMode: 'conductor',
    verses: builtVerses,
  };
}
