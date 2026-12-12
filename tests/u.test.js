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
  ]) {
    assert(!html.includes(gone), `${gone} still in index.html`);
    assert(!app.includes(gone), `${gone} still in app.js`);
  }
  // U24 and the „Kolędowanie domowe” line (0.18.0) share one floating box, tested below
  const STAGE_INSTALL = /<div class="stage-install" data-stage-install hidden>[\s\S]*?<\/div>\s*(?:<button[^>]*data-home-open[^>]*>[^<]*<\/button>\s*)?<\/div>/g;
  const followerDock = /<footer id="follower-dock"[\s\S]*?<\/footer>/.exec(html)[0].replace(STAGE_INSTALL, '');
  assert(!/<button|<input|<a /.test(followerDock), 'singer footer must have no controls');
  assert(/id="conductor-header-actions" hidden/.test(html), 'header actions start hidden');
  assert(/id="btn-open-songbook"[^>]*hidden/.test(html), 'songbook button exists only for the conductor');
  // Every control on the stage (outside the follower dock) starts hidden: a singer's stage has zero buttons.
  const stage = /<main id="stage-view"[\s\S]*?<\/main>/.exec(html)[0];
  const hiddenBlocks = stage
    .replace(/<span class="header-right-conductor" id="conductor-header-actions" hidden>[\s\S]*?<\/span>/, '')
    .replace(/<footer id="reclaim-dock"[\s\S]*?<\/footer>/, '')
    .replace(STAGE_INSTALL, '')
    .replace(/<footer id="leader-dock"[\s\S]*?<\/footer>/, '');
  for (const m of hiddenBlocks.matchAll(/<(button|input|a)\b[^>]*>/g)) assert(/\bhidden\b/.test(m[0]), `visible control: ${m[0]}`);
  assert(!/color_check/.test(app), 'the client never sends color_check');
  // Owner 14:24: the one singer control is „Zaproś” (U23; „Podziel się” before 0.17.12); it too starts hidden, until the member has a QR token.
  const singerButtons = [...hiddenBlocks.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]).filter((b) => !b.includes('btn-open-songbook'));
  assert.equal(singerButtons.length, 1, singerButtons.join(' '));
  assert.match(singerButtons[0], /data-share-open hidden>/);
});

test('U23: „Zaproś” for every singer — the plain word top-right, 56 px hit area, sheet with the QR code and „Wyślij zaproszenie”; song untouched', () => {
  const css = read('styles.css');
  // owner 12 Dec: the plain word, not the symbol; „wyświetl QR kod albo wyślij zaproszenie”; no jargon
  assert.equal(DEFAULT_LABELS['share.open'], 'Zaproś');
  assert.equal(DEFAULT_LABELS['share.title'], 'Zaproś');
  assert.equal(DEFAULT_LABELS['share.send'], 'Wyślij zaproszenie');
  for (const k of ['share.copy', 'share.share']) assert.equal(DEFAULT_LABELS[k], undefined, k);
  for (const k of ['share.open', 'share.title', 'share.hint', 'share.send', 'share.copied', 'gate.locked.title', 'gate.locked.hint']) assert.doesNotMatch(DEFAULT_LABELS[k], /link|Podziel|Udostępnij|sesj|pok[oó]j/i, k);
  assert.ok(!html.includes('share-icon') && !html.includes('Podziel się'), 'no share symbol, no old wording');
  assert.equal((html.match(/<span class="icon-btn share-face" data-l="share\.open">Zaproś<\/span>/g) || []).length, 2);
  // on the stage (inside .header-right, outside the conductor-only block) and on the waiting screen
  const right = /<div class="header-right">[\s\S]*?<\/div>\s*<\/header>/.exec(html)[0];
  assert.match(right.replace(/<span class="header-right-conductor"[\s\S]*?<\/span>/, ''), /class="share-btn" data-share-open hidden/);
  assert.match(/<main id="wait-view"[\s\S]*?<\/main>/.exec(html)[0], /class="share-btn share-btn-wait" data-share-open hidden/);
  assert.equal((html.match(/data-share-open/g) || []).length, 2);
  // 46 px high box (header height unchanged) with a hit area at least 56 px each way
  assert.match(css, /\.share-btn \{[^}]*min-width: 56px;\s*height: 56px;\s*margin: -13px -5px;/);
  assert.match(css, /\.share-face \{[^}]*font-size: 1rem;/);
  assert.match(css, /\.share-backdrop \{\s*backdrop-filter: none;/, 'no blur over the running lyrics');
  assert.match(css, /\.qr-box-lg \{[^}]*background: #fff;/);
  // the sheet (owner 12 Dec): „Wyślij zaproszenie” first, „Pokaż kod QR” second; the QR code only on request
  const sheet = /<div id="share-modal"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(html)[0];
  for (const id of ['share-qr-box', 'btn-share-send', 'btn-share-qr', 'btn-close-share']) assert(sheet.includes(`id="${id}"`), id);
  assert.equal((sheet.match(/<button\b/g) || []).length, 3);
  assert.ok(sheet.indexOf('btn-share-send') < sheet.indexOf('btn-share-qr'), 'send first');
  assert.match(sheet, /<div id="share-qr-wrap" hidden>\s*<div class="qr-box qr-box-lg" id="share-qr-box">/, 'the QR code starts hidden');
  assert.equal(DEFAULT_LABELS['share.qr'], 'Pokaż kod QR');
  assert.equal(DEFAULT_LABELS['share.hint'], 'Zeskanuj aparatem telefonu');
  assert.match(app, /shareQrWrap\.hidden = true; \/\/ the QR code only on request/);
  assert.match(css, /\.share-row \.btn \{\s*min-height: 56px;/);
  // the personal /q/ link, black on white; opening never sends anything or touches the room state
  const open = /function openShare\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  assert.match(open, /\/q\/\$\{memberProfile\.qrToken\}/);
  assert.doesNotMatch(open, /dispatchLeaderAction|sync\.|roomState|fetch\(/);
  assert.match(app, /SHARE_QR_COLORS = \{ fg: '#000', bg: '#fff' \}/);
  assert.match(app, /for \(const b of shareOpenBtns\) b\.hidden = !profile\.qrToken;/);
  // „Wyślij zaproszenie”: the phone's send sheet, else the invitation is copied
  assert.match(app, /if \(typeof navigator\.share !== 'function'\) return copyInvite\(\);/);
});

test('NOLINK: no „link” in any text a singer or conductor can see (owner 12 Dec: „Unikamy żargonu”)', () => {
  // move.* belongs to the device-move UI, hidden since 0.17.9 (MOVE_UI_SHOWN = false)
  const jargon = Object.entries(DEFAULT_LABELS).filter(([k, v]) => !k.startsWith('move.') && /\blink/i.test(String(v).replace(/\{\w+\}/g, '')));
  assert.deepEqual(jargon, []);
  assert.doesNotMatch(html.replace(/<link\b[^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' '), /\blink/i, 'no „link” in the page text');
  const server = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /(message|notice): (['`])(?:(?!\2).)*\blink/i, 'no „link” in messages the server sends to phones');
  assert.equal(DEFAULT_LABELS['invite.link.add'], '+ Zaproszenie');
  assert.equal(DEFAULT_LABELS['invite.link.copy'], 'Kopiuj zaproszenie');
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

test('skins removed (owner, 9 Dec): one skin only, no v2/v3 rules, no candle layer, no variant code in the client', () => {
  const css = read('styles.css');
  const html = read('index.html');
  const sw = read('sw.js');
  for (const [name, src] of [['styles.css', css], ['index.html', html], ['app.js', app], ['sw.js', sw]]) {
    assert.ok(!/data-v\b|\bVARIANTS?\b|\.candle\b|id="candle"|candlePulse|\/v[123]\b/.test(src), `${name} still mentions variants`);
  }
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
  assert.match(app, /onPresence[\s\S]{0,200}showPeople\(\);/);
  assert.match(app, /function showPeople\(\) \{[\s\S]{0,120}participantCountEl\.textContent = n;/);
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

test('U22: a lit word never reaches into the space before the next word (--fit), and mp lights three dynamics dots', async () => {
  const { LIT_SCALE, LIT_OVERHANG_EM, litFit } = await import('../public/js/playhead.js');
  const css = read('styles.css');
  const app = read('js/app.js');
  // the JS scale table is the CSS one, and every lit transform goes through --fit (lite tier too)
  for (const [dyn, sc] of Object.entries(LIT_SCALE)) {
    const at = css.indexOf(`.word.active.dyn-${dyn} .wl {`);
    assert.ok(at >= 0, dyn);
    assert.ok(css.slice(at, css.indexOf('}', at)).includes(`scale(calc(${sc} * var(--fit, 1)))`), `${dyn} scale`);
  }
  assert.match(css, /\[data-tier='lite'\] \.word\.active \.wl \{\s*transform: translate3d\(-50%, 0, 0\) scale\(var\(--fit, 1\)\);/);
  assert.match(app, /lineActiveEl\.appendChild\(frag\);\s*fitLitWords\(currLine\);/);
  assert.match(app, /classList\.add\('fitting'\);\s*void lineActiveEl\.offsetWidth;\s*lineActiveEl\.classList\.remove\('fitting'\)/);
  assert.match(css, /\.fitting \.wl \{\s*transition: none;/);
  // the resting lit layer is fitted too, so it is never wider than its final size while it fades in
  assert.match(css, /\n\.wl \{[^}]*transform: translate3d\(-50%, 0, 0\) scale\(var\(--fit, 1\)\);/);
  // „Pokój” at 360 px: resting 110 px, lit (weight 600) 114 px, mp scale 1.05, 35 px font, word gap 0.3em
  const em = 35;
  const gap = 0.3 * em;
  for (const [rest, lit, dyn] of [[110, 114, 'mp'], [210, 228, 'ff'], [60, 61, 'pp'], [300, 330, 'f']]) {
    const fit = litFit(rest, lit, LIT_SCALE[dyn], em);
    const shown = lit * LIT_SCALE[dyn] * fit;
    const overhang = (shown - rest) / 2;
    assert.ok(overhang <= LIT_OVERHANG_EM * em + 0.2, `${dyn}: overhang ${overhang}`);
    assert.ok(gap - overhang >= 0.2 * em, `${dyn}: at least 0.2em of space stays before the next word`);
    assert.ok(fit <= 1 && fit > 0.7);
  }
  assert.equal(litFit(100, 100, 1.0, em), 1, 'a word that already fits is left alone');
  assert.equal(litFit(0, 0, 1.05, em), 1);
  // dots: order pp…ff, lit up to and including the current level, so mp lights 3
  const levels = [...read('index.html').matchAll(/class="em-dot" data-level="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(levels, ['pp', 'p', 'mp', 'mf', 'f', 'ff']);
  assert.match(app, /const DYN_LEVELS = \['pp', 'p', 'mp', 'mf', 'f', 'ff'\];/);
  assert.match(app, /dot\.classList\.toggle\('lit', idx <= levelIdx\)/);
  assert.equal(levels.filter((_, idx) => idx <= levels.indexOf('mp')).length, 3);
});

test('U24: install pill — waiting screen and between songs only, out of the layout, hidden when installed; iOS hint dismissible', () => {
  const css = read('styles.css');
  assert.ok(DEFAULT_LABELS['wait.install'].includes('Zainstaluj aplikację'));
  assert.ok(DEFAULT_LABELS['install.ios.b'].includes('Do ekranu początkowego'));
  assert.equal((html.match(/class="ios-share"/g) || []).length, 3, 'the iOS share glyph in every copy of the hint');
  // three places: the waiting screen, above the singer dock, above the owner-without-baton dock; all start hidden
  assert.equal((html.match(/data-install-btn hidden/g) || []).length, 3);
  assert.equal((html.match(/data-install-ios hidden/g) || []).length, 3);
  assert.equal((html.match(/class="stage-install" data-stage-install hidden/g) || []).length, 2);
  assert.match(/<main id="wait-view"[\s\S]*?<\/main>/.exec(html)[0], /data-install-btn hidden/);
  assert.doesNotMatch(/<footer id="leader-dock"[\s\S]*?<\/footer>/.exec(html)[0], /data-install-(btn|ios)/, 'not in the conductor dock');
  // out of the layout on the stage
  assert.match(css, /\.stage-install \{\s*position: absolute;[^}]*bottom: 100%;/);
  assert.match(css, /\.install-pill \{\s*min-height: 56px;/);
  assert.match(css, /\.install-ios-close \{[^}]*width: 56px;\s*height: 56px;/);
  const fn = /function renderInstall\(\) \{[\s\S]*?\n\}/.exec(app)[0];
  assert.match(fn, /const installed = appInstalled \|\| isStandalone\(\);/);
  assert.match(fn, /canPrompt = !installed && Boolean\(deferredInstallPrompt\)/);
  assert.match(fn, /iosHint = !installed && !canPrompt && isIos\(\) && !iosHintDismissed/);
  assert.match(fn, /const between = !stageView\.hidden && !isMidSong\(\) && !begun;/);
  assert.match(fn, /const pill = \(canPrompt \|\| iosHint\) && !conducting\(\);/);
  assert.match(fn, /setHidden\(el, !\(between && \(pill \|\| homeLineShown\(\)\)\)\)/, 'the box shows between carols only');
  assert.match(app, /roomState = \{ \.\.\.roomState, \.\.\.nextState \};\n  renderInstall\(\);/, 'hidden the moment a song starts');
  assert.match(app, /addEventListener\('appinstalled'/);
  assert.match(app, /display-mode: standalone/);
  assert.match(app, /localStorage\.setItem\(IOS_HINT_KEY, '1'\)/);
  assert.match(app, /ev\.prompt\(\);/);
});

test('DOMOWE review of 3932521: a polled session is never a home; home_ended clears it; „Zakończ” has the bounce guard and its own message', () => {
  const app = read('js/app.js');
  const server = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(app, /home = msg\.viaCue \? null : msg\.home \|\| null;/);
  assert.match(app, /msg\.type === 'home_ended'\) \{\s*home = null;\s*renderHome\(\);/);
  assert.match(app, /msg\.type === 'home_out'\) \{[^}]*home = null;\s*if \(msg\.schedule\) schedule = \{ \.\.\.schedule, \.\.\.msg\.schedule \};/);
  assert.match(app, /if \(holding\) \{\s*holding = false;\s*homeOutAt = Date\.now\(\);\s*forgetViewAsSinger\(\);/, 'the home’s controls go with it');
  assert.match(app, /if \(homeEndArmed && Date\.now\(\) - homeEndArmed < 300\) return;/);
  assert.match(app, /sync\.home\('home_end'\);/);
  assert.equal((app.match(/sync\.home\('home_leave'\)/g) || []).length, 1, 'only the singer’s „Wróć” leaves');
  assert.match(server, /leads: room\.leaderMemberId === ws\._memberId/);
  assert.match(server, /sockets\.has\(liveRoom\.leaderWs\) && carolBegun\(liveRoom\.state\)/);
});
