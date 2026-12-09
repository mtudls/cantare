import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';
import { countPolishSyllables, timeLine, synthesizeTimedCarol } from '../public/js/carol-timing.js';
import { isChordOnlyLine, parseCarolHtml, slugifyPl } from '../scripts/crawl-koledy.mjs';
import { createPackStore } from '../server/pack.js';
import { normalizeOcrText } from '../public/js/admin-carols.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('C2: Polish syllable counting handles i+vowel digrams and hiatus vowels', () => {
  assert.equal(countPolishSyllables('Bóg'), 1);
  assert.equal(countPolishSyllables('się'), 1);
  assert.equal(countPolishSyllables('niebo'), 2);
  assert.equal(countPolishSyllables('Betlejem'), 3);
  assert.equal(countPolishSyllables('Dzieciątka'), 3);
  assert.equal(countPolishSyllables('królowie'), 3);
  assert.equal(countPolishSyllables('Maryi'), 3);
  assert.equal(countPolishSyllables('w'), 0);
  assert.equal(countPolishSyllables('—'), 0);
});

test('C2: fixture durations, refrain dynamics, breath gaps, and vowel-less fallback', () => {
  const sample = {
    n: 101,
    id: 'test-koleda',
    title: 'Testowa kolęda',
    verses: [
      ['Bóg się rodzi w Betlejem', 'Chwała na wysokości'],
      ['Gloria, gloria!'],
    ],
    refrain: ['Gloria, gloria!'],
  };

  const timed = synthesizeTimedCarol(sample);
  assert.equal(timed.bpm, 96);
  assert.equal(timed.handTimed, false);
  assert.equal(timed.defaultMode, 'conductor');
  assert.deepEqual(timed.melody, []);
  assert.deepEqual(timed.chords, []);

  // Verse 1, line 1: Bóg(1) + się(1) + rodzi(2) + w(0.5) + Betlejem(3) = 7.5 beats
  const line1 = timed.verses[0].lines[0];
  assert.equal(line1.breathBefore, true);
  assert.deepEqual(
    line1.words.map((w) => [w.text, w.start, w.dur, w.dyn, w.pitch]),
    [
      ['Bóg', 0, 1, 'mp', 0],
      ['się', 1, 1, 'mp', 0],
      ['rodzi', 2, 2, 'mp', 0],
      ['w', 4, 0.5, 'mp', 0],
      ['Betlejem', 4.5, 3, 'mp', 0],
    ]
  );

  // Verse 1, line 2 starts after +2 beats breath gap (7.5 + 2 = 9.5) and has last-line dyn 'mf'
  const line2 = timed.verses[0].lines[1];
  assert.equal(line2.words[0].start, 9.5);
  assert.equal(line2.words[0].dyn, 'mf');

  // Refrain verse has dyn 'f' and label 'Refren'
  assert.equal(timed.verses[1].label, 'Refren');
  assert.equal(timed.verses[1].lines[0].words[0].dyn, 'f');

  // Compatible with buildSongTimeline()
  const tl = buildSongTimeline(timed);
  assert.equal(tl.flatLines.length, 3);
  assert.equal(tl.totalBeats, timed.verses.length * timed.verseLengthBeats);

  // Vowel-less fallback: even durations summing to 4 beats
  const fallback = timeLine('hmm brr pst —', 0, 'mp');
  assert.deepEqual(
    fallback.words.map((w) => w.dur),
    [1, 1, 1, 1]
  );
  assert.equal(fallback.endBeat, 4);
});

test('C2: the 5 hand-timed carols remain untouched by synthesizeTimedCarol', () => {
  assert.equal(CAROLS.length, 5);
  for (const c of CAROLS) {
    const out = synthesizeTimedCarol(c);
    assert.strictEqual(out, c);
    const tl = buildSongTimeline(out);
    assert.equal(tl.totalBeats, c.verses.length * c.verseLengthBeats);
    assert(c.melody.length > 0);
  }
});

test('C1 parser: drops accords spans and standalone chord lines, preserves verses', () => {
  assert.equal(isChordOnlyLine('D H7 e G A7 D'), true);
  assert.equal(isChordOnlyLine('fis cis h E'), true);
  assert.equal(isChordOnlyLine('C'), false);
  assert.equal(isChordOnlyLine('C7'), true);
  assert.equal(isChordOnlyLine('A u żłóbka Matka Święta'), false);

  const html = `
    <div class="fiszka koleda">
      <h2>Dzisiaj w Betlejem<a href="x.pdf"><img src="a.png"></a></h2>
      <div class='lyrics'>
        <div class='row'><div class='column'>Dzisiaj w Betlejem</div><span class='accords'>D A</span></div>
        <div class='row'><div class='column'>Wesoła nowina</div><span class='accords'>A D</span></div>
        <br><br>
        D A G D<br>
        Maryja Panna Dzieciątko piastuje<br>
        I Józef święty Ono pielęgnuje
      </div>
      <div class='video'><iframe src="https://youtube.com/embed/x"></iframe></div>
    </div>
  `;
  const parsed = parseCarolHtml(html);
  assert.equal(parsed.id, 'dzisiaj-w-betlejem');
  assert.equal(parsed.title, 'Dzisiaj w Betlejem');
  assert.deepEqual(parsed.verses, [
    ['Dzisiaj w Betlejem', 'Wesoła nowina'],
    ['Maryja Panna Dzieciątko piastuje', 'I Józef święty Ono pielęgnuje'],
  ]);
  assert.equal(slugifyPl('Bóg się rodzi'), 'bog-sie-rodzi');
});

test('C3: pack.js merges seed + custom - tombstones, immutable pack.<ver>.json, admin CRUD, protects timed 5', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-pack-'));
  const seedFile = path.join(tmpDir, 'seed.json');
  fs.writeFileSync(
    seedFile,
    JSON.stringify([
      { n: 100, id: 'dzisiaj-w-betlejem', title: 'Dzisiaj w Betlejem', verses: [['Dzisiaj w Betlejem']] },
      { n: 101, id: 'gdy-sliczna-panna', title: 'Gdy śliczna Panna', verses: [['Gdy śliczna Panna']] },
    ]),
    'utf8'
  );

  let changedCount = 0;
  const pack = createPackStore({
    dataDir: tmpDir,
    seedFile,
    isAdmin: (req) => req.headers['x-admin-token'] === 'ok-tok',
    onChanged: () => {
      changedCount += 1;
    },
  });

  const srv = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    if (!pack.handle(req, res, urlObj)) {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Pack meta + immutable pack + 304 ETag
    const meta1 = await (await fetch(`${base}/data/pack-meta.json`)).json();
    assert.equal(meta1.count, 2);
    assert(meta1.url.startsWith('/data/pack.'));

    const pRes = await fetch(`${base}${meta1.url}`);
    assert.equal(pRes.status, 200);
    assert(pRes.headers.get('cache-control').includes('immutable'));
    const etag = pRes.headers.get('etag');
    const items1 = await pRes.json();
    assert.equal(items1.filter((x) => x.kind !== 'gospel').length, 2); // Gospel passages ride at the end of the pack (0.17.10)

    const p304 = await fetch(`${base}${meta1.url}`, { headers: { 'if-none-match': etag } });
    assert.equal(p304.status, 304);

    // Stale pack version must return 404 (never serve mismatched bytes under an old immutable URL)
    const pStale = await fetch(`${base}/data/pack.0-stale.json`);
    assert.equal(pStale.status, 404);

    // 2. Unauth admin rejected
    const unauth = await fetch(`${base}/api/admin/carols`, { method: 'POST', body: '{}' });
    assert.equal(unauth.status, 401);

    // 3. Add custom carol -> stable n >= 1000, bumps pack ver
    const addRes = await fetch(`${base}/api/admin/carols`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': 'ok-tok' },
      body: JSON.stringify({ title: 'Kolęda z OCR', verses: 'Pierwszy wers\nDrugi wers\n\nDruga zwrotka' }),
    });
    assert.equal(addRes.status, 201);
    const added = await addRes.json();
    assert.equal(added.carol.n, 1000);
    assert.equal(added.carol.verses.length, 2);
    assert.notEqual(added.pack.ver, meta1.ver);
    assert.equal(added.pack.count, 3);
    assert.equal(changedCount, 1);

    // 4. Protecting the 5 hand-timed carols
    const delTimed = await fetch(`${base}/api/admin/carols/cicha-noc`, {
      method: 'DELETE',
      headers: { 'x-admin-token': 'ok-tok' },
    });
    assert.equal(delTimed.status, 400);

    // 5. Hide seed carol (tombstone) and restore it
    const hideSeed = await fetch(`${base}/api/admin/carols/gdy-sliczna-panna`, {
      method: 'DELETE',
      headers: { 'x-admin-token': 'ok-tok' },
    });
    assert.equal(hideSeed.status, 200);
    assert.equal((await hideSeed.json()).pack.count, 2);

    const restoreSeed = await fetch(`${base}/api/admin/carols/gdy-sliczna-panna/restore`, {
      method: 'POST',
      headers: { 'x-admin-token': 'ok-tok' },
    });
    assert.equal(restoreSeed.status, 200);
    assert.equal((await restoreSeed.json()).pack.count, 3);

    // 6. Persists across store reload
    const reloaded = createPackStore({ dataDir: tmpDir, seedFile });
    assert.equal(reloaded.getMeta().count, 3);
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('C5: OCR normalization and zero tesseract references in singer files or sw.js', () => {
  assert.equal(normalizeOcrText('  Cicha   noc \r\n\r\n\r\n Święta noc  '), 'Cicha noc\n\nŚwięta noc');

  const singerFiles = [
    'public/index.html',
    'public/sw.js',
    'public/js/app.js',
    'public/js/sync.js',
    'public/js/carols.js',
    'public/js/audio.js',
    'public/js/qr.js',
    'public/js/carol-timing.js',
    'public/js/labels.js',
  ];
  for (const rel of singerFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    assert.equal(/tesseract/i.test(content), false, `Found tesseract in singer file ${rel}`);
  }

  const adminCarolsSrc = fs.readFileSync(path.join(ROOT, 'public/js/admin-carols.js'), 'utf8');
  assert.equal(/\bpok[oó]j/i.test(adminCarolsSrc), false, 'Found forbidden word in admin-carols.js');
});

test('C1 seed integrity: no parser debris (>, \\", verse numbers, HTML) and no duplicate titles', () => {
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/seed/koledy.json'), 'utf8'));
  assert(seed.length >= 250, `Expected >=250 seed carols, got ${seed.length}`);
  const seenTitles = new Set();
  const seenIds = new Set();
  const debrisRe = /^>|\\["']|^\d+[.)]\s*|[<>]/;

  for (const c of seed) {
    assert(!seenIds.has(c.id), `Duplicate carol id: ${c.id}`);
    seenIds.add(c.id);
    const normTitle = slugifyPl(c.title);
    assert(!seenTitles.has(normTitle), `Duplicate carol title: ${c.title}`);
    seenTitles.add(normTitle);
    assert(Array.isArray(c.verses) && c.verses.length > 0, `Empty verses: ${c.id}`);
    for (const v of c.verses) {
      for (const line of v) {
        assert.equal(debrisRe.test(line), false, `Parser debris in ${c.id}: ${line}`);
      }
    }
  }
});
