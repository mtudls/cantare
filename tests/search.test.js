// Q1: full-text carol search (public/js/carol-search.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldPl, parseQuery, buildIndex, search, renderMarked, SNIPPET_MAX } from '../public/js/carol-search.js';
import { CAROLS } from '../public/js/carols.js';

const pack = (id, title, verses, extra = {}) => ({ id, title, verses, ...extra });
const CORPUS = [
  pack('a', 'Gdy śliczna Panna', [['Gdy śliczna Panna Syna kołysała', 'z wielkim weselem tak Jemu śpiewała']]),
  pack('b', 'W żłobie leży', [['W żłobie leży, któż pobieży', 'kolędować małemu']]),
  pack('c', 'Pasterze mili', [['Pasterze mili, coście czynili', 'leży w żłobie Dziecię Boże']]),
  pack('d', 'Mędrcy świata', [['Leży w żłobie na sianie', 'Mędrcy świata, monarchowie']]),
  pack('e', 'Długa', [[`${'la '.repeat(40)}wielka radość w żłobie ${'na '.repeat(40)}`]]),
  pack('f', 'Zła <b>', [['<img src=x onerror=alert(1)> & żłobie']]),
];
const idx = buildIndex(CORPUS);
const ids = (q) => search(idx, q).results.map((r) => r.carol.id);

test('Q1 folding: Polish diacritics and case, length kept', () => {
  assert.equal(foldPl('ŻŁÓBEK Ąę Ść Ńź'), 'zlobek ae sc nz');
  const s = 'Wśród nocnej ciszy, ŁÓDŹ';
  assert.equal(foldPl(s).length, s.length);
  assert.deepEqual(ids('zlobie').sort(), ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(ids('ŻŁOBIE').sort(), ids('zlobie').sort());
});

test('Q1 multi-word input is an AND', () => {
  assert.deepEqual(ids('lezy zlobie').sort(), ['b', 'c', 'd']);
  assert.deepEqual(ids('lezy zlobie sianie'), ['d']);
  assert.equal(search(idx, 'zlobie xyz').total, 0);
  assert.equal(search(idx, '   '), null);
});

test('Q1 last word is a prefix; earlier words are whole words', () => {
  assert.deepEqual(ids('zlo').sort(), ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(ids('pas'), ['c']);
  assert.equal(search(idx, 'pas mili').total, 0, '"pas" is not a whole word');
  assert.equal(search(idx, 'zlo ').total, 0, 'a trailing space completes the word');
  assert.deepEqual(parseQuery('W żłob'), { terms: ['w', 'zlob'], prefixLast: true });
  assert.equal(search(idx, 'ezy').total, 0, 'prefix means word start, not substring');
});

test('Q1 ranking: title, then first line, then lyrics; then terms matched, then position', () => {
  // b: title; c: line 2; d: first line ("Leży w żłobie"); e: lyrics only
  assert.deepEqual(ids('lezy'), ['b', 'd', 'c']);
  assert.deepEqual(search(idx, 'lezy').results.map((r) => r.group), [0, 1, 2]);
  // "zlobie": b (title); then first lines d, f, e by position (d and f earlier than e); c only in line 2
  const z = search(idx, 'zlobie').results;
  assert.deepEqual(z.map((r) => r.carol.id), ['b', 'd', 'f', 'e', 'c']);
  // within a group: more terms matched in that field wins
  const two = buildIndex([pack('x', 'Noc', [['zzz']], {}), pack('y', 'Cicha noc', [['zzz']])]);
  assert.deepEqual(search(two, 'cicha noc').results.map((r) => r.carol.id), ['y']);
  const two2 = buildIndex([pack('x', 'Noc święta', [['cicha']]), pack('y', 'Cicha noc', [['aaa']])]);
  assert.deepEqual(search(two2, 'cicha noc').results.map((r) => r.carol.id), ['y', 'x']);
});

test('Q1 snippet: one line, bounded, marks inside the text and on the matched fragment', () => {
  for (const q of ['zlobie', 'wielka rad', 'lezy zlobie', 'la']) {
    for (const r of search(idx, q).results) {
      const { text, marks } = r.snippet;
      assert(!text.includes('\n'));
      assert(text.length <= SNIPPET_MAX + 2, `${q}: ${text.length}`);
      let prev = 0;
      for (const [a, b] of marks) {
        assert(a >= prev && a < b && b <= text.length, `${q}: ${a},${b} in ${text.length}`);
        prev = b;
      }
    }
  }
  const e = search(idx, 'wielka').results[0];
  assert.equal(e.carol.id, 'e');
  assert(e.snippet.text.startsWith('…') && e.snippet.text.endsWith('…'));
  const [a, b] = e.snippet.marks[0];
  assert.equal(e.snippet.text.slice(a, b), 'wielka');
  const b0 = search(idx, 'zlob').results[0];
  assert.deepEqual(b0.snippet.marks.map(([x, y]) => b0.snippet.text.slice(x, y)), ['żłob']);
  assert.deepEqual(b0.title.marks.map(([x, y]) => b0.title.text.slice(x, y)), ['żłob']);
});

test('Q1 snippets are rendered as text nodes and <mark> only (no HTML from lyrics)', () => {
  // Minimal DOM stand-in: records what is created.
  const made = [];
  const node = (type, extra = {}) => ({ type, children: [], appendChild(c) { this.children.push(c); }, ...extra });
  const doc = {
    createDocumentFragment: () => node('frag'),
    createTextNode: (t) => (made.push('text'), { type: 'text', data: t }),
    createElement: (tag) => (made.push(tag), node(tag)),
  };
  const r = search(idx, 'zlobie').results.find((x) => x.carol.id === 'f');
  const frag = renderMarked(doc, r.snippet);
  assert.deepEqual([...new Set(made)].sort(), ['mark', 'text']);
  const flat = (n) => (n.type === 'text' ? n.data : n.children.map(flat).join(''));
  assert.equal(flat(frag), r.snippet.text);
  assert(r.snippet.text.includes('<img'), 'markup stays literal text');
  assert.equal(frag.children.find((c) => c.type === 'mark').children[0].data, 'żłobie');
  const src = renderMarked.toString();
  assert(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
});

test('Q1 hand-timed carols are indexed from their words', () => {
  const ix = buildIndex(CAROLS);
  const r = search(ix, 'matka czuwa').results;
  assert.equal(r[0].carol.id, CAROLS.find((c) => c.title === 'Cicha noc').id);
  assert.equal(r[0].group, 2);
  assert.equal(search(ix, 'cicha').results[0].group, 0);
});

test('Q2 songbook: search loads on demand, is precached, and its label avoids the forbidden word', async () => {
  const fs = await import('node:fs');
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const shell = read('public/js/shell.js');
  assert(shell.includes("import('./carol-search.js')"), 'dynamic import in the shell');
  assert(!/function buildIndex|from '\.\/carol-search\.js'/.test(shell), 'not bundled into the first-lyric path');
  assert(read('public/sw.js').includes("'/js/carol-search.js'"));
  const { DEFAULT_LABELS } = await import('../public/js/labels.js');
  assert.match(DEFAULT_LABELS['songbook.search'], /tekst/);
  assert(!/pok[oó]j/i.test(DEFAULT_LABELS['songbook.search'] + DEFAULT_LABELS['songbook.more']));
});

test('Q3 admin carol list: same module, lazy, hits filled from text nodes', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/js/admin-carols.js', import.meta.url), 'utf8');
  assert(src.includes("import('./carol-search.js')"));
  assert(!/^import .*carol-search/m.test(src), 'not loaded until the box is focused');
  assert(/\$\{hit \? '' : esc\(c\.title\)\}/.test(src), 'a hit title is never put into the HTML template');
  assert(src.includes('renderMarked(document, hit.snippet)'));
});

test('Q4 sliced build gives the same index', async () => {
  const { buildIndexAsync } = await import('../public/js/carol-search.js');
  const a = buildIndex(CORPUS.concat(CAROLS));
  const b = await buildIndexAsync(CORPUS.concat(CAROLS), 0);
  assert.deepEqual(b.words, a.words);
  assert.deepEqual(b.postings, a.postings);
  assert.deepEqual(search(b, 'zlobie lez').results.map((r) => r.carol.id), search(a, 'zlobie lez').results.map((r) => r.carol.id));
});
