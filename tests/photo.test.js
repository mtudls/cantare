// REQ-photo (owner 14:54): photo → draft → active verses. Server side: the active-verse filter lives in ONE place
// (pack.js rebuild), so the conductor, the singers and the timing („Zwrotka 1 / N”) see only active verses; carols
// with nothing switched off are byte-identical; a change to the carol being sung waits for its next start (Q-P1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPackStore } from '../server/pack.js';
import { synthesizeTimedCarol } from '../public/js/carol-timing.js';
import { startServer } from './helpers.js';

const SEED = JSON.parse(fs.readFileSync(new URL('../server/seed/koledy.json', import.meta.url), 'utf8'));
const SEED_LIST = Array.isArray(SEED) ? SEED : SEED.carols;
const ID = 'a-baczciez-pastuszki'; // seed carol with 4 verses, no refrain
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-photo-'));
async function fetchPack(base) {
  const meta = await (await fetch(`${base}/data/pack-meta.json`)).json();
  return { meta, list: await (await fetch(base + meta.url)).json() };
}
const H = { 'x-admin-key': 'photo-key', 'Content-Type': 'application/json' };

test('existing carols are byte-identical when nothing is toggled (and after a toggle is undone)', async () => {
  const srv = await startServer({ ADMIN_KEY: 'photo-key' });
  try {
    const a = await fetchPack(srv.base);
    const seedItem = SEED_LIST.find((c) => c.id === ID);
    assert.deepEqual(a.list.find((c) => c.id === ID), { n: seedItem.n, id: ID, title: seedItem.title, verses: seedItem.verses });
    for (const c of a.list) assert.ok(!('inactive' in c) && !('active' in c), `${c.id}: no new fields in the pack`);
    // switch verse 2 off, then on again: the pack entry is exactly the seed entry again
    const verses = seedItem.verses.map((v) => v.join('\n'));
    let r = await fetch(`${srv.base}/api/admin/carols`, { method: 'POST', headers: H, body: JSON.stringify({ id: ID, title: seedItem.title, verses, active: [true, false, true, true] }) });
    assert.equal(r.status, 200);
    r = await fetch(`${srv.base}/api/admin/carols`, { method: 'POST', headers: H, body: JSON.stringify({ id: ID, title: seedItem.title, verses, active: [true, true, true, true] }) });
    assert.equal(r.status, 200);
    const b = await fetchPack(srv.base);
    assert.equal(JSON.stringify(b.list.find((c) => c.id === ID)), JSON.stringify(a.list.find((c) => c.id === ID)));
  } finally {
    await srv.stop();
  }
});

test('active verses: only those reach the pack, in order; stored inactive ones stay in admin; survives restart', () => {
  const dir = tmp();
  const store = createPackStore({ dataDir: dir });
  const r = store.upsertCarol({
    title: 'Kolęda ze zdjęcia',
    verses: ['Pierwsza zwrotka\nlinia druga', '', 'Druga zwrotka', 'Trzecia zwrotka\nkoniec'],
    active: [true, true, false, true], // the empty one is dropped together with its flag
  });
  assert.equal(r.status, 201);
  const id = r.body.carol.id;
  assert.deepEqual(r.body.carol.inactive, [1]);
  const admin = store.listForAdmin().find((c) => c.id === id);
  assert.equal(admin.verses.length, 3, 'admin keeps every verse');
  assert.deepEqual(admin.inactive, [1]);
  // after a restart (new store on the same data dir)
  const again = createPackStore({ dataDir: dir });
  assert.deepEqual(again.listForAdmin().find((c) => c.id === id).inactive, [1]);
});

test('the pack and the timing see only the active N („Zwrotka 1 / N”)', async () => {
  const srv = await startServer({ ADMIN_KEY: 'photo-key' });
  try {
    const seedItem = SEED_LIST.find((c) => c.id === ID);
    const verses = seedItem.verses.map((v) => v.join('\n'));
    const r = await fetch(`${srv.base}/api/admin/carols`, { method: 'POST', headers: H, body: JSON.stringify({ id: ID, title: seedItem.title, verses, active: [false, true, false, true] }) });
    assert.equal(r.status, 200);
    const { list } = await fetchPack(srv.base);
    const item = list.find((c) => c.id === ID);
    assert.deepEqual(item.verses, [seedItem.verses[1], seedItem.verses[3]], 'active verses, in order');
    const timed = synthesizeTimedCarol(item);
    assert.equal(timed.verses.length, 2, 'the stage shows „Zwrotka n / 2”');
    // the admin list still has all 4, two greyed
    const adm = await (await fetch(`${srv.base}/api/admin/carols`, { headers: H })).json();
    const row = adm.carols.find((c) => c.id === ID);
    assert.equal(row.verses.length, 4);
    assert.deepEqual(row.inactive, [0, 2]);
  } finally {
    await srv.stop();
  }
});

test('Q-P2 default: the last active verse cannot be switched off', () => {
  const store = createPackStore({ dataDir: tmp() });
  const r = store.upsertCarol({ title: 'Nic', verses: ['a', 'b'], active: [false, false] });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NO_ACTIVE_VERSE');
});

test('Q-P1 default: a verse switched off mid-song (playing or paused) reaches phones only at the next start or the next carol', async () => {
  const srv = await startServer({ ADMIN_KEY: 'photo-key' });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const ws = await srv.openWs();
    ws.sendJson({ type: 'auth_member', memberToken: g.rootMemberToken });
    await ws.nextMsg((m) => m.type === 'session_joined');
    const ot = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: H })).json();
    ws.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
    await ws.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
    const act = async (msg, done) => {
      ws.sendJson({ type: 'leader_action', ...msg });
      await ws.nextMsg((m) => m.type === 'state_sync' && done(m.state));
    };
    const seedItem = SEED_LIST.find((c) => c.id === ID);
    const verses = seedItem.verses.map((v) => v.join('\n'));
    const setActive = async (active) => {
      const r = await fetch(`${srv.base}/api/admin/carols`, { method: 'POST', headers: H, body: JSON.stringify({ id: ID, title: seedItem.title, verses, active }) });
      assert.equal(r.status, 200);
    };
    const versesNow = async () => (await fetchPack(srv.base)).list.find((c) => c.id === ID).verses.length;
    const waitFor = async (n) => {
      for (let i = 0; i < 40 && (await versesNow()) !== n; i += 1) await new Promise((res) => setTimeout(res, 25));
      return versesNow();
    };

    // 1. playing past the start → switch verse 4 off → held; pause in the middle → still held (a late joiner too)
    await act({ action: 'select_song', songId: ID, bpm: 96 }, (s) => s.songId === ID);
    await act({ action: 'play', beat: 6 }, (s) => s.isPlaying); // resumed in the middle of verse 1/2
    await setActive([true, true, true, false]);
    assert.equal(await versesNow(), 4, 'playing: held');
    // other carols are not held
    assert.equal((await fetch(`${srv.base}/api/admin/carols`, { method: 'POST', headers: H, body: JSON.stringify({ title: 'Inna', verses: ['x'] }) })).status, 201);
    assert.ok((await fetchPack(srv.base)).list.some((c) => c.title === 'Inna'));
    await act({ action: 'pause' }, (s) => !s.isPlaying && s.startBeat > 0);
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(await versesNow(), 4, 'paused mid-song: still held, so a resume lands on the same line');
    const late = await fetchPack(srv.base); // a phone joining during the pause
    assert.equal(late.list.find((c) => c.id === ID).verses.length, 4, 'late joiner during the pause: same verses as everyone');
    // 2. restart from the top → published
    await act({ action: 'seek', beat: 0 }, (s) => !s.isPlaying && s.startBeat === 0);
    assert.equal(await waitFor(3), 3, 'restart from the top: the change is out');

    // 3. switch it back on mid-song, then ▶ from the top (countdown) publishes at the start
    await act({ action: 'play', beat: 6 }, (s) => s.isPlaying && s.startBeat === 6);
    await setActive([true, true, true, true]);
    assert.equal(await versesNow(), 3, 'held again while playing');
    await act({ action: 'pause' }, (s) => !s.isPlaying);
    await act({ action: 'play', beat: -3 }, (s) => s.isPlaying && s.startBeat === -3);
    assert.equal(await waitFor(4), 4, 'a start from the top publishes during the countdown');

    // 4. mid-song again, then another carol is chosen → published
    await new Promise((res) => setTimeout(res, 3700)); // past the 3.5 s lead + count-in → the song has begun
    await setActive([false, true, true, true]);
    assert.equal(await versesNow(), 4, 'held');
    await act({ action: 'select_song', songId: 'cicha-noc', bpm: 112 }, (s) => s.songId === 'cicha-noc');
    assert.equal(await waitFor(3), 3, 'another carol chosen: the change is out');
    ws.close();
  } finally {
    await srv.stop();
  }
});

// ---- client, pure (public/js/admin-carols.js) ----
import { normalizeOcrText, ocrToDraft, splitVerseText, saveDraft, loadDraft, clearDraft, DRAFT_KEY } from '../public/js/admin-carols.js';

// What tesseract (PL) gives for a photographed page: ragged spaces, CRLF, a stray empty line run, trailing blanks.
const SAMPLE_OCR = 'Bóg się rodzi\r\n\r\nBóg się rodzi,  moc truchleje,\r\nPan niebiosów obnażony;  \r\n\r\n\r\n\r\nOgień krzepnie, blask ciemnieje,\r\nma granice Nieskończony.\r\n\r\n   \r\nWzgardzony, okryty chwałą,\r\nśmiertelny Król nad wiekami!\r\n';

test('normalize + draft on a sample photo text: title, verses split on blank lines, Polish letters kept', () => {
  const n = normalizeOcrText(SAMPLE_OCR);
  assert.ok(!/\r|  |\n{3,}/.test(n), 'no CR, double spaces or runs of blank lines');
  const d = ocrToDraft(SAMPLE_OCR);
  assert.equal(d.title, 'Bóg się rodzi');
  assert.deepEqual(d.verses, [
    'Bóg się rodzi, moc truchleje,\nPan niebiosów obnażony;',
    'Ogień krzepnie, blask ciemnieje,\nma granice Nieskończony.',
    'Wzgardzony, okryty chwałą,\nśmiertelny Król nad wiekami!',
  ]);
  // a title already typed: everything is verses
  assert.equal(ocrToDraft(SAMPLE_OCR, { hasTitle: true }).title, '');
  assert.equal(ocrToDraft(SAMPLE_OCR, { hasTitle: true }).verses.length, 4);
  assert.deepEqual(ocrToDraft('   '), { title: '', verses: [] });
  assert.deepEqual(splitVerseText('a\nb\n \nc'), ['a\nb', 'c']);
});

test('the draft survives a reload (localStorage) and goes when saved or cleared', () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const draft = { editingId: null, title: 'Bóg się rodzi', refrain: '', verses: [{ text: 'a', active: true }, { text: 'b', active: false }] };
  saveDraft(storage, draft);
  assert.ok(mem.has(DRAFT_KEY));
  assert.deepEqual(loadDraft(storage), draft);
  saveDraft(storage, { editingId: null, title: ' ', refrain: '', verses: [{ text: '', active: true }] });
  assert.equal(loadDraft(storage), null, 'an empty editor leaves no draft');
  saveDraft(storage, draft);
  clearDraft(storage);
  assert.equal(loadDraft(storage), null);
  mem.set(DRAFT_KEY, '{broken');
  assert.equal(loadDraft(storage), null, 'a broken draft is ignored, never a crash');
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {} };
  assert.doesNotThrow(() => saveDraft(full, draft));
});
