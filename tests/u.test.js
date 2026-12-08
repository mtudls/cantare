// Lane U: singer/conductor client. Static checks on the shell (no browser needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LABELS, t, setLabelOverrides } from '../public/js/labels.js';

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const html = read('index.html');
const app = read('js/app.js');

test('U1: every label key used in the shell exists in the default dictionary', () => {
  const used = new Set();
  for (const m of html.matchAll(/data-l(?:-ph|-aria|-title)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of app.matchAll(/\bt\(\s*'([^']+)'/g)) used.add(m[1]);
  for (const m of app.matchAll(/key: '([a-z]+\.[a-z.]+)'/g)) used.add(m[1]);
  assert(used.size > 60, `only ${used.size} keys found`);
  const missing = [...used].filter((k) => !(k in DEFAULT_LABELS));
  assert.deepEqual(missing, []);
});

test('U1: overrides win, placeholders fill, unknown keys fall back', () => {
  setLabelOverrides({ 'conductor.role': 'Wodzirej', 'wait.in': '' });
  assert.equal(t('conductor.role'), 'Wodzirej');
  assert.equal(t('wait.in', { t: '5 min' }), 'za 5 min'); // empty override = default
  assert.equal(t('stage.sync.count', { n: 7 }), 'Zsynchronizowano · 7 os.');
  assert.equal(t('no.such.key'), 'no.such.key');
  setLabelOverrides(null);
  assert.equal(t('conductor.role'), 'Prowadzący kolędowanie');
});

test('U1: the UI never says "pokój" (labels, shell HTML, client JS; lyrics excluded)', () => {
  const re = /pok[oó]j/i;
  for (const [k, v] of Object.entries(DEFAULT_LABELS)) assert(!re.test(v), `label ${k}`);
  for (const f of ['index.html', 'js/app.js', 'js/sync.js', 'js/labels.js', 'sw.js']) {
    assert(!re.test(read(f)), f);
  }
});

test('U2: v1 shell has no codes, no lobby, and no singer controls', () => {
  for (const gone of [
    'code-cell',
    'join-form',
    'btn-create-room',
    'btn-solo-demo',
    'btn-leave-room',
    'btn-room-badge',
    'btn-follower-audio',
    'btn-follower-chords',
    'btn-color-check',
    'share-modal',
  ]) {
    assert(!html.includes(gone), `${gone} still in index.html`);
    assert(!app.includes(gone), `${gone} still in app.js`);
  }
  const followerDock = /<footer id="follower-dock"[\s\S]*?<\/footer>/.exec(html)[0];
  assert(!/<button|<input|<a /.test(followerDock), 'singer footer must have no controls');
  assert(/id="conductor-header-actions" hidden/.test(html), 'header actions start hidden');
  assert(/id="btn-open-songbook"[^>]*disabled/.test(html), 'song title is not tappable by default');
  assert(!/color_check/.test(app), 'the client never sends color_check');
});
