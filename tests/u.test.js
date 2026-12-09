// Lane U: singer/conductor client. Static checks on the shell (no browser needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LABELS, t, setLabelOverrides } from '../public/js/labels.js';
import { buildShell, SHELL_OUT } from '../scripts/build-shell.mjs';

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
  // REQ-transfer: the discreet „Przenieś moją aplikację…” link is the only exception (hidden while a song plays).
  const withoutMove = followerDock.replace(/<button type="button" class="move-app-link move-app-stage" data-move-app hidden[^>]*>[^<]*<\/button>/, '');
  assert(!/<button|<input|<a /.test(withoutMove), 'singer footer must have no controls');
  assert(/id="conductor-header-actions" hidden/.test(html), 'header actions start hidden');
  assert(/id="btn-open-songbook"[^>]*hidden/.test(html), 'songbook button exists only for the conductor');
  // Every control on the stage (outside the follower dock) starts hidden: a singer's stage has zero buttons.
  const stage = /<main id="stage-view"[\s\S]*?<\/main>/.exec(html)[0];
  const hiddenBlocks = stage
    .replace(/<div class="header-right" id="conductor-header-actions" hidden>[\s\S]*?<\/div>\s*<\/header>/, '</header>')
    .replace(/<footer id="reclaim-dock"[\s\S]*?<\/footer>/, '')
    .replace(/<footer id="leader-dock"[\s\S]*?<\/footer>/, '');
  for (const m of hiddenBlocks.matchAll(/<(button|input|a)\b[^>]*>/g)) assert(/\bhidden\b/.test(m[0]), `visible control: ${m[0]}`);
  assert(!/color_check/.test(app), 'the client never sends color_check');
});

test('U5: service worker — content-stamped version, shell list exists on disk, live & admin paths bypassed', () => {
  const sw = read('sw.js');
  assert.match(sw, /const VERSION = '__BUILD_STAMP__';/, 'sw.js uses content-generated build stamp placeholder');
  assert.match(app, /document\.documentElement\.dataset\.ver/, 'app reads release version from stamped HTML');
  assert.match(app, /document\.documentElement\.dataset\.build/, 'app reads build stamp from stamped HTML');
  assert.match(html, /\^cantare-pwa-\\d\{3\}\$/, 'purge script targets legacy numeric caches only');
  const shell = /const SHELL = \[([\s\S]*?)\];/.exec(sw)[1].match(/'[^']+'/g).map((s) => s.slice(1, -1));
  for (const f of shell) assert(fs.existsSync(path.join(PUB, f)), `${f} missing`);
  // the page loads one bundle; everything the bundle loads lazily is precached too (offline start)
  assert(shell.includes('/js/shell.js') && /s\.src = '\/js\/shell\.js'/.test(html));
  const bundle = read('js/shell.js');
  assert(!/^import\s/m.test(bundle) && !/^export\s/m.test(bundle), 'the bundle has no static imports or exports');
  for (const f of shell.filter((x) => x.startsWith('/js/'))) {
    for (const m of read(f.slice(1)).matchAll(/(?:from |import\()'\.\/([\w-]+\.js)'/g)) {
      assert(shell.includes(`/js/${m[1]}`), `${m[1]} (imported by ${f}) not precached`);
    }
  }
  for (const p of ['/cue.bin', '/cdn-cgi/', '/api/', '/ws', '/admin', '/js/admin']) assert(sw.includes(`'${p}'`), `${p} not bypassed`);
  assert(sw.includes("'cantare-data'"));
  assert(!/tesseract/i.test(sw + app + html), 'OCR must never reach the singer shell');
});

test('U13: the singer shell loads nothing from a third party', () => {
  const css = read('styles.css');
  assert(!/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'index.html references an absolute URL');
  assert(!/@import|url\(\s*['"]?https?:/.test(css), 'styles.css pulls a remote resource');
  assert(!/fonts\.g(oogleapis|static)/.test(html + css));
});

test('U10: word lighting is compositor-only and nothing renders per frame', () => {
  const css = read('styles.css');
  // lit-layer rules may only touch paint-once properties plus opacity/transform
  const activeRules = [...css.matchAll(/\.word\.active[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert(activeRules.length >= 7);
  for (const body of activeRules) {
    const props = [...body.matchAll(/^\s*([a-z-]+)\s*:/gm)].map((m) => m[1]);
    for (const p of props) assert(['opacity', 'transform', 'animation'].includes(p), `.word.active sets ${p}`);
  }
  assert(!/transition:[^;]*(width|background|text-shadow|box-shadow|letter-spacing|color)/.test(
    css.slice(css.indexOf('ANTI-CRINGE'), css.indexOf('Expression Meter'))
  ));
  assert(/\.progress-fill \{[^}]*transform: scaleX\(0\)/.test(css));
  assert(!/progressFill\.style\.width/.test(app));
  // the only requestAnimationFrame users are bounded samplers, never a render loop
  assert(!/requestAnimationFrame\(animationLoop\)|function animationLoop/.test(app));
  assert(/tickTimer = setTimeout\(tick, delay\)/.test(app));
});

test('U14: quality tiers change visuals only', () => {
  const css = read('styles.css');
  for (const tier of ['calm', 'lite']) assert(css.includes(`[data-tier='${tier}']`), tier);
  assert(/const TIERS = \['lite', 'calm', 'full'\]/.test(app));
  assert(/RISE_AFTER_MS = 60000/.test(app), 'rise at most once per 60 s');
  assert(/prefers-reduced-motion/.test(app) && /prefers-reduced-motion/.test(css));
  // the tier never appears in timing code: renderAuto and tick do not read it
  const timing = app.slice(app.indexOf('function renderAuto'), app.indexOf('// ==================== ADAPTIVE QUALITY TIERS'));
  assert(!/tierIdx|data-tier|TIERS/.test(timing), 'timing path must not depend on the tier');
  // device hints are read, never stored or sent
  assert(!/(deviceMemory|hardwareConcurrency)[^;]*(localStorage|fetch|send)/.test(app));
});

test('U13b: the synth, the QR generator and the text-carol timer are not on the path to the first lyric', () => {
  const statics = [...app.matchAll(/^import .* from '\.\/([\w-]+\.js)';$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(statics, ['carols.js', 'labels.js', 'playhead.js', 'sync.js']);
  for (const lazy of ['audio.js', 'qr.js', 'carol-timing.js']) assert(app.includes(`import('./${lazy}')`), lazy);
});

test('U9: inline boot loader retries by itself and stays under 2 KB', () => {
  const m = /<script>\s*\(function \(\) \{\s*var KEY = 'cantare-boot-tries';[\s\S]*?<\/script>/.exec(html);
  assert(m, 'boot loader missing');
  assert(Buffer.byteLength(m[0]) <= 2048, `loader is ${Buffer.byteLength(m[0])} bytes`);
  assert(/location\.reload\(\)/.test(m[0]) && /Math\.random\(\)/.test(m[0]), 'reload with jitter');
  assert(/id="boot-wait"[^>]*hidden/.test(html), 'wait message starts hidden');
  const wait = /<div id="boot-wait"[\s\S]*?<\/div>\s*<script>/.exec(html)[0];
  assert(!/<button|<a |<input/.test(wait), 'no retry button: the user never has to act');
  assert(/__cantareBooted\?\.\(\)/.test(app));
});

test('U8: joining is an idempotent background HTTP call; the client never claims over the socket', () => {
  assert(/fetch\('\/api\/join'/.test(app));
  assert(!/sync\.claimInvite\(/.test(app), 'the WS claim path is not used by the UI any more');
  assert(/crypto\.getRandomValues/.test(app), 'the phone makes its own member token');
  assert(/Retry-After/.test(app) && /Math\.random\(\) \* Math\.min\(30000/.test(app), 'honours Retry-After, full-jitter backoff to 30 s');
  assert(/sync\.startCuePolling\(\)/.test(app), 'follows the cue before the join lands');
  assert('join.pending' in DEFAULT_LABELS);
});

test('U11/U12: variants are skins on one engine', () => {
  const css = read('styles.css');
  assert(css.includes("[data-v='2']") && css.includes("[data-v='3']"));
  // skins restyle; they never touch timing, and the v3 pulse is opacity only and Full-tier only
  const skins = css.slice(css.indexOf('UX VARIANTS'));
  assert(!/transition|animation:/.test(skins.replace(/\/\*[\s\S]*?\*\//g, '')), 'skins add no new transitions');
  assert(/candle\.animate\(\[\{ opacity: peak \}, \{ opacity: peak \* 0\.28 \}\]/.test(app));
  assert(/VARIANT !== '3' \|\| tierIdx !== 2/.test(app));
  const timing = app.slice(app.indexOf('function renderAuto'), app.indexOf('// ---- Scheduler ----'));
  assert(!/VARIANT/.test(timing), 'the timing path does not know about variants');
});

test('U13c: public/js/shell.js is the current build of the shell modules', () => {
  assert.equal(fs.readFileSync(SHELL_OUT, 'utf8'), buildShell(), 'stale bundle: run `npm run build` and commit public/js/shell.js');
});

test('U20: one connection dot (bottom right, grey at once on disconnect); top left shows the same dot with the number of people, for everyone', () => {
  const html = read('index.html');
  const css = read('styles.css');
  const app = read('js/app.js');
  for (const gone of ['live-dot', 'sync-dot']) {
    assert.ok(!html.includes(gone), `${gone} still in index.html`);
    assert.ok(!css.includes(gone), `${gone} still in styles.css`);
    assert.ok(!app.includes(gone), `${gone} still in app.js`);
  }
  // top left: dot + people count, visible to singers too (count comes from the existing presence message)
  assert.match(html, /<div class="room-badge">\s*<span class="hb-dot" data-hb-dot aria-hidden="true"><\/span>\s*<span class="participant-pill" id="participant-count">/);
  assert.ok(!/participantCountEl\.hidden/.test(app), 'the count is not hidden from singers');
  assert.match(app, /onPresence[\s\S]{0,200}participantCountEl\.textContent/);
  assert.match(app, /status-col-right[^\n]*data-hb-dot/, 'hb-dot sits in the right column of the status strip');
  assert.equal(app.match(/data-hb-dot aria-hidden/g).length, 1, 'one dot per status strip');
  // immediate: the connection handler repaints the dot itself, not only the 1 s timer
  assert.match(app, /onConnectionChange\(connected\) \{[^}]*renderHbDot\(\)/);
  assert.match(app, /function renderHbDot[\s\S]{0,200}sync\.connected && lastHeartbeatAt > 0 && now - lastHeartbeatAt <= HB_GRACE_MS/);
  assert.match(app, /HB_GRACE_MS = 50000/);
  // no fade on the way to grey
  const rule = css.slice(css.indexOf('.hb-dot {'), css.indexOf('}', css.indexOf('.hb-dot {')));
  assert.ok(!/transition/.test(rule), 'grey must not fade in');
});

test('U21: dynamics dots are a vertical column left of the lyrics (pp bottom, ff top), in the stage padding, transform/opacity only', () => {
  const css = read('styles.css');
  const html = read('index.html');
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, `${sel} rule missing`);
    return css.slice(at, css.indexOf('}', at));
  };
  const meter = rule('.expression-meter');
  assert.match(meter, /flex-direction: column-reverse/, 'first dot (pp) at the bottom');
  assert.match(meter, /left: calc\(12px \+ env\(safe-area-inset-left/, 'clear of the edge, safe area respected');
  assert.match(meter, /top: 50%/);
  assert.ok(!/bottom:/.test(meter));
  assert.ok(!/\.expression-meter \{[^}]*bottom:/.test(css), 'no leftover bottom placement');
  // column: 12 px from the edge + 6 px dot (scale 1.3 when lit) ends before the 26 px text padding
  const stage = rule('.lyric-stage');
  assert.match(stage, /padding: 18px 14px 18px calc\(26px \+ env\(safe-area-inset-left/);
  assert.ok(12 + 6 * 1.3 < 26);
  assert.equal(14 + 26, 40, 'text width at 360 px unchanged (was 20 + 20)');
  const dot = rule('.em-dot');
  assert.match(dot, /transition: transform 200ms ease, opacity 200ms ease/);
  const levels = [...html.matchAll(/class="em-dot" data-level="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(levels, ['pp', 'p', 'mp', 'mf', 'f', 'ff']);
  assert.ok(!/em-label|em-text/.test(html), 'no labels added');
});
