// Full-text carol search (titles and lyrics). Zero dependencies; loaded with import() on the first focus of a
// search box, never on the path to the first lyric. Shared by the conductor songbook (app.js) and /admin.
//
// Matching: Polish diacritics folded and case ignored ("zlobie" finds "żłobie"). Several words are an AND over
// the whole carol. Every word but the last must match a whole word; the last one matches a word prefix, so
// results follow the user's typing.
// Ranking: title hits, then first-line hits, then lyric hits; inside a group, more terms matched in that field
// first, then the earliest position, then catalogue order.

const WORD = /[\p{L}\p{N}]+/gu;
const FOLD_CHAR = new Map([['ł', 'l'], ['Ł', 'l']]);

function foldChar(ch) {
  let f = FOLD_CHAR.get(ch);
  if (f === undefined) {
    f = ch.toLowerCase().normalize('NFD')[0] || ch;
    if (f.length !== 1) f = ch;
    FOLD_CHAR.set(ch, f);
  }
  return f;
}

/** Lower-case and strip diacritics, keeping every UTF-16 position (output.length === input.length). */
export function foldPl(s) {
  s = String(s ?? '');
  const lower = s.toLowerCase();
  // One native replace (not per-character concatenation, which leaves a rope of cons strings in the index).
  if (lower.length === s.length) return lower.replace(NON_ASCII, foldChar);
  return s.replace(ANY_CHAR, (ch) => foldChar(ch));
}
const NON_ASCII = /[^\x00-\x7f]/g;
const ANY_CHAR = /[^]/g;

/** Folded query terms; `last` is matched as a prefix unless the query ends with a space. */
export function parseQuery(q) {
  const raw = String(q ?? '');
  const terms = foldPl(raw).match(WORD) || [];
  return { terms, prefixLast: terms.length > 0 && !/[^\p{L}\p{N}]$/u.test(raw) };
}

/** Plain lyric lines of a carol in any of the shapes the app uses (hand-timed, pack, admin row). */
function carolLines(c) {
  const lines = [];
  for (const v of Array.isArray(c.verses) ? c.verses : []) {
    if (Array.isArray(v)) {
      for (const l of v) if (typeof l === 'string' && l.trim()) lines.push(l.trim());
    } else if (v && Array.isArray(v.lines)) {
      for (const l of v.lines) {
        const text = Array.isArray(l.words) ? l.words.map((w) => w.text).join(' ') : String(l.text || '');
        if (text.trim()) lines.push(text.trim());
      }
    }
  }
  const refrain = c.refrain || (c.raw && c.raw.refrain);
  if (Array.isArray(refrain)) for (const l of refrain) if (typeof l === 'string' && l.trim()) lines.push(l.trim());
  return lines;
}

function addDoc(docs, post, carol, i) {
  const title = String(carol.title || '');
  const lines = carolLines(carol);
  const lyricsF = foldPl(lines.join('\n'));
  const lineStart = new Int32Array(lines.length);
  for (let k = 1, at = 0; k < lines.length; k += 1) lineStart[k] = at += lines[k - 1].length + 1;
  const titleF = foldPl(title);
  docs.push({ carol, i, title, titleF, lines, lyricsF, lineStart, firstLen: lines.length ? lines[0].length : 0 });
  for (const w of new Set((titleF + ' ' + lyricsF).match(WORD) || [])) {
    const p = post.get(w);
    if (p) p.push(i);
    else post.set(w, [i]);
  }
}

function finish(docs, post) {
  const words = [...post.keys()].sort();
  return { docs, words, postings: words.map((w) => post.get(w)), stamp: new Uint32Array(docs.length), gen: 0 };
}

/**
 * Build the index. `carols` keeps its order (it is the tie-break) and each item is returned as-is in results.
 * Vocabulary is a sorted array of folded words with doc postings, so a prefix is one binary search plus a range.
 */
export function buildIndex(carols) {
  const docs = [];
  const post = new Map();
  carols.forEach((c, i) => addDoc(docs, post, c, i));
  return finish(docs, post);
}

/** Same index, built in slices of about `sliceMs` so a slow phone never gets one long task (6× CPU: ~100 ms). */
export async function buildIndexAsync(carols, sliceMs = 8) {
  const docs = [];
  const post = new Map();
  let t = performance.now();
  for (let i = 0; i < carols.length; i += 1) {
    addDoc(docs, post, carols[i], i);
    if (performance.now() - t > sliceMs) {
      await new Promise((r) => setTimeout(r, 0));
      t = performance.now();
    }
  }
  const ix = finish(docs, post);
  // Warm the JIT and the snippet path off the keystroke path, one search per task (cold first keystrokes
  // were the only ones over 16 ms at 6× CPU).
  for (const q of ['a', 'w zl', 'bog sie r']) {
    await new Promise((r) => setTimeout(r, 0));
    search(ix, q);
  }
  return ix;
}

function lowerBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Matches term at a word start (and, unless prefix, at a word end). Group 1 is the term itself.
function termRe(term, prefix) {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(${escapeRe(term)})${prefix ? '' : '(?![\\p{L}\\p{N}])'}`, 'gu');
}

function firstAt(re, s, from = 0) {
  re.lastIndex = from;
  const m = re.exec(s);
  return m ? m.index + m[0].length - m[1].length : -1;
}

/** All [start, end) ranges of any term in s, merged and sorted. */
function rangesIn(res, s) {
  const out = [];
  for (const re of res) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const end = m.index + m[0].length;
      out.push([end - m[1].length, end]);
      re.lastIndex = end > m.index ? end : m.index + 1;
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push(r);
  }
  return merged;
}

export const SNIPPET_MAX = 72;
const SNIPPET_LEAD = 24;

/**
 * One line of lyrics around the first match. Candidates are the lines holding each term's first match; the one
 * holding the most terms wins (the earliest on a tie). Cut to SNIPPET_MAX characters with "…" on a cut side.
 * marks are [start, end) in snippet.text.
 */
function lineOf(doc, pos) {
  let lo = 0;
  let hi = doc.lineStart.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (doc.lineStart[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function makeSnippet(doc, res) {
  if (!doc.lines.length) return { text: '', marks: [] };
  let best = 0;
  let bestCount = 0;
  let bestAt = -1;
  const tried = new Set();
  for (const first of res) {
    const p = firstAt(first, doc.lyricsF);
    if (p < 0) continue;
    const k = lineOf(doc, p);
    if (tried.has(k)) continue;
    tried.add(k);
    const lineF = doc.lyricsF.slice(doc.lineStart[k], doc.lineStart[k] + doc.lines[k].length);
    let count = 0;
    let at = Infinity;
    for (const re of res) {
      const q = firstAt(re, lineF);
      if (q >= 0) {
        count += 1;
        if (q < at) at = q;
      }
    }
    if (count > bestCount || (count === bestCount && k < best)) {
      best = k;
      bestCount = count;
      bestAt = at;
    }
  }
  const line = doc.lines[best];
  const lineF = doc.lyricsF.slice(doc.lineStart[best], doc.lineStart[best] + line.length);
  let start = 0;
  let end = line.length;
  if (line.length > SNIPPET_MAX) {
    start = Math.max(0, Math.min((bestAt < 0 ? 0 : bestAt) - SNIPPET_LEAD, line.length - SNIPPET_MAX));
    end = start + SNIPPET_MAX;
  }
  const pre = start > 0 ? '…' : '';
  const text = pre + line.slice(start, end) + (end < line.length ? '…' : '');
  const marks = [];
  if (bestCount) {
    for (const [a, b] of rangesIn(res, lineF)) {
      const s = Math.max(a, start);
      const e = Math.min(b, end);
      if (s < e) marks.push([s - start + pre.length, e - start + pre.length]);
    }
  }
  return { text, marks };
}

/**
 * Search. Returns null for an empty query (callers show their normal list), otherwise
 * { total, results: [{ carol, group: 0 title | 1 first line | 2 lyrics, title: {text, marks}, snippet: {text, marks} }] }
 * with at most `limit` results (snippets are built only for those).
 */
export function search(index, query, { limit = 50 } = {}) {
  const { terms, prefixLast } = parseQuery(query);
  if (!terms.length) return null;
  const { docs, words, postings, stamp } = index;
  // AND over the vocabulary: a doc survives term t if its stamp reached t + 1.
  const base = (index.gen += terms.length + 1) - terms.length;
  if (index.gen > 0xfffffff0) {
    stamp.fill(0);
    index.gen = terms.length + 1;
    return search(index, query, { limit });
  }
  const res = [];
  for (let t = 0; t < terms.length; t += 1) {
    const term = terms[t];
    const prefix = prefixLast && t === terms.length - 1;
    res.push(termRe(term, prefix));
    const need = t === 0 ? null : base + t - 1;
    let any = false;
    for (let w = lowerBound(words, term); w < words.length; w += 1) {
      if (prefix ? !words[w].startsWith(term) : words[w] !== term) break;
      for (const d of postings[w]) {
        if (need === null ? stamp[d] < base : stamp[d] === need) {
          stamp[d] = base + t;
          any = true;
        }
      }
    }
    if (!any) return { total: 0, results: [] };
  }
  const want = base + terms.length - 1;
  const hits = [];
  for (let d = 0; d < docs.length; d += 1) {
    if (stamp[d] !== want) continue;
    const doc = docs[d];
    let tCount = 0;
    let tAt = Infinity;
    let fCount = 0;
    let fAt = Infinity;
    let lAt = Infinity;
    for (const re of res) {
      const p = firstAt(re, doc.titleF);
      if (p >= 0) {
        tCount += 1;
        if (p < tAt) tAt = p;
      }
      const q = firstAt(re, doc.lyricsF);
      if (q >= 0 && q < lAt) lAt = q;
      if (q >= 0 && q < doc.firstLen) {
        fCount += 1;
        if (q < fAt) fAt = q;
      }
    }
    const group = tCount ? 0 : fCount ? 1 : 2;
    hits.push({ doc, group, count: group === 0 ? tCount : group === 1 ? fCount : terms.length, at: group === 0 ? tAt : group === 1 ? fAt : lAt });
  }
  hits.sort((a, b) => a.group - b.group || b.count - a.count || a.at - b.at || a.doc.i - b.doc.i);
  const results = hits.slice(0, limit).map((h) => ({
    carol: h.doc.carol,
    group: h.group,
    title: { text: h.doc.title, marks: rangesIn(res, h.doc.titleF) },
    snippet: makeSnippet(h.doc, res),
  }));
  return { total: hits.length, results };
}

/** Text with <mark>ed ranges, built from text nodes only (lyric text never goes through innerHTML). */
export function renderMarked(doc, { text, marks }) {
  const frag = doc.createDocumentFragment();
  let at = 0;
  for (const [a, b] of marks) {
    if (a > at) frag.appendChild(doc.createTextNode(text.slice(at, a)));
    const m = doc.createElement('mark');
    m.appendChild(doc.createTextNode(text.slice(a, b)));
    frag.appendChild(m);
    at = b;
  }
  if (at < text.length) frag.appendChild(doc.createTextNode(text.slice(at)));
  return frag;
}
