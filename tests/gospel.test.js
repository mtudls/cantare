// Gospel screen while the kolędowanie is not active (team/GOSPEL.md; owner 15:22, 15:29 „Przekład Biblia Wujka”).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.js';

const KEY = 'gospel-key';
const H = { 'x-admin-key': KEY, 'Content-Type': 'application/json' };
const send = (ws, m) => ws.send(JSON.stringify(m));
const seed = JSON.parse(fs.readFileSync(new URL('../server/seed/ewangelia-wujek.json', import.meta.url), 'utf8'));
const post = async (srv, body) => {
  const r = await fetch(`${srv.base}/api/admin/session`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('gospel text: the four passages, quoted faithfully — identical to the saved Wikisource pages, original spelling', () => {
  assert.match(seed.translation, /Biblia Wujka.*1923/);
  assert.match(seed.source, /^https:\/\/pl\.wikisource\.org\/wiki\/Biblia_Wujka/);
  assert.equal(seed.words, undefined, 'no spelling table: nothing is changed');
  assert.equal(seed.letters, undefined);
  assert.deepEqual(seed.passages.map((p) => p.ref), ['Łk 2, 1–20', 'Mt 1, 18–25', 'Mt 2, 1–12', 'J 1, 1–14']);
  // The pages as fetched (rendered text of the recorded revisions), read here independently of the seed file.
  const fixture = { 'ew-lk-2-1-20': ['lk-2.txt', 1, 20], 'ew-mt-1-18-25': ['mt-1.txt', 18, 25], 'ew-mt-2-1-12': ['mt-2.txt', 1, 12], 'ew-j-1-1-14': ['j-1.txt', 1, 14] };
  const versesOf = (file) => {
    const t = fs.readFileSync(new URL(`./fixtures/wujek-1923/${file}`, import.meta.url), 'utf8');
    const lines = t.slice(t.indexOf('ROZDZIAŁ')).split('\n').map((l) => l.trim()).slice(2); // chapter heading, summary
    const out = {};
    let cur = 1;
    let buf = [];
    for (const l of lines) {
      const m = /^(\d+)\s+(.*)$/.exec(l);
      if (m && Number(m[1]) === cur + 1) {
        out[cur] = buf.join(' ');
        cur = Number(m[1]);
        buf = [m[2]];
      } else if (l && !/^\[\d+\]$/.test(l)) buf.push(l);
    }
    out[cur] = buf.join(' ');
    return out;
  };
  // the only things left out: page markers of the scan ([872]) and the footnote marks after a chapter's last verse
  const tidy = (x) => x.replace(/\[\d+\]/g, '').split(' ↑')[0].replace(/\s+/g, ' ').trim();
  let n = 0;
  for (const p of seed.passages) {
    assert.ok(p.page.startsWith('Biblia Wujka (1923)/') && Number.isInteger(p.revid), 'source page and revision recorded');
    const [file, from, to] = fixture[p.id];
    const src = versesOf(file);
    assert.equal(p.verses.length, to - from + 1);
    p.verses.forEach((v, i) => {
      assert.equal(v.n, from + i, 'consecutive: nothing dropped, nothing merged');
      assert.equal(v.text, tidy(src[v.n]), `${p.ref} ${v.n}: character for character`);
      assert.ok(v.text.length > 15 && !/[\[\]↑]|\d/.test(v.text));
      n += 1;
    });
  }
  assert.equal(n, 54);
  // original spelling is kept (these are the 1923 forms)
  const all = seed.passages.flatMap((p) => p.verses.map((v) => v.text)).join(' ');
  for (const w of ['Józeph', 'Bethlehem', 'Nazareth', 'Marya', 'téż', 'dobréj woléj', 'W niem był żywot', 'mirrhę']) assert.ok(all.includes(w), w);
  assert.match(seed.passages[0].verses[0].text, /^I stało się w one dni, wyszedł dekret od Cesarza Augusta/);
  assert.match(seed.passages[3].verses[0].text, /^Na początku było Słowo, a Słowo było u Boga, a Bogiem było Słowo\.$/);
});

test('gospel in the pack: at the end, no `verses` (old shells skip it), never a carol', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const meta = await (await fetch(`${srv.base}/data/pack-meta.json`)).json();
    const pack = await (await fetch(srv.base + meta.url)).json();
    const gospel = pack.filter((x) => x.kind === 'gospel');
    assert.deepEqual(gospel.map((g) => g.ref), ['Łk 2, 1–20', 'Mt 1, 18–25', 'Mt 2, 1–12', 'J 1, 1–14']);
    assert.deepEqual(pack.slice(-4), gospel, 'after every carol');
    for (const g of gospel) {
      assert.equal(g.verses, undefined);
      assert.ok(Array.isArray(g.paragraphs) && g.paragraphs.length >= 8 && g.paragraphs.every((p) => typeof p === 'string'));
      assert.equal(g.title, g.ref);
    }
    // the filter every shell since 0.17.3 applies to pack entries
    const carols = pack.filter((raw) => raw && raw.id && Array.isArray(raw.verses));
    assert.equal(carols.length, pack.length - 4);
    assert.equal(meta.count, carols.length, 'the carol count does not include them');
    const admin = await (await fetch(`${srv.base}/api/admin/carols`, { headers: H })).json();
    assert.ok(!admin.carols.some((c) => c.id.startsWith('ew-')), 'not in Śpiewnik');
    assert.equal((await (await fetch(`${srv.base}/api/admin/playlist/add`, { method: 'POST', headers: H, body: JSON.stringify({ id: 'ew-lk-2-1-20' }) })).json()).error, 'UNKNOWN_CAROL', 'not addable to the playlist');
    const app = fs.readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
    assert.match(app, /builtIn\.has\(raw\.id\) \|\| !Array\.isArray\(raw\.verses\)\) continue;/, 'the songbook still takes only entries with verses');
  } finally {
    await srv.stop();
  }
});

test('„Zakończ” / „Aktywuj”: the existing schedule, one lead ahead; a playing song stops at the switch', async () => {
  const srv = await startServer({ ADMIN_KEY: KEY });
  try {
    const g = await (await fetch(`${srv.base}/api/admin/graph`, { headers: H })).json();
    const ws = await srv.openWs();
    send(ws, { type: 'auth_member', memberToken: g.rootMemberToken });
    const root = (await ws.nextMsg((m) => m.type === 'member_authed')).profile;
    await ws.nextMsg((m) => m.type === 'session_joined');
    await fetch(`${srv.base}/api/admin/assign-conductor`, { method: 'POST', headers: H, body: JSON.stringify({ memberId: root.id }) });
    await ws.nextMsg((m) => m.type === 'session_joined' && m.holder === 'you');
    await post(srv, { leadMs: 1000 });

    let v = (await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json()).schedule;
    assert.equal(v.live, true, 'an empty schedule is active: nothing changes at the deploy');
    assert.equal((await post(srv, { action: 'nonsense' })).status, 400);
    assert.equal((await post(srv, { action: 'end' }, {})).status, 200);

    send(ws, { type: 'leader_action', action: 'play', beat: 0 });
    await ws.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);
    await post(srv, { action: 'activate' });
    await new Promise((r) => setTimeout(r, 1200));
    send(ws, { type: 'leader_action', action: 'play', beat: 0 });
    await ws.nextMsg((m) => m.type === 'state_sync' && m.state.isPlaying);

    const t0 = Date.now();
    const end = await post(srv, { action: 'end' });
    assert.equal(end.status, 200);
    assert.ok(Math.abs(end.body.schedule.endAt - (t0 + 1000)) < 150, 'ends one lead from now');
    assert.equal(end.body.schedule.live, true, 'still active until that moment');
    const sched = await ws.nextMsg((m) => m.type === 'schedule' && m.schedule.endAt === end.body.schedule.endAt, 500);
    assert.ok(sched, 'phones are told the moment at once');
    const stopped = await ws.nextMsg((m) => m.type === 'state_sync' && !m.state.isPlaying, 3000);
    assert.ok(Date.now() >= end.body.schedule.endAt - 20 && Date.now() - end.body.schedule.endAt < 800, 'the song stopped at the switch, not before');
    assert.ok(stopped.state.startBeat >= 0);
    v = (await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json()).schedule;
    assert.equal(v.live, false);

    const t1 = Date.now();
    const act = await post(srv, { action: 'activate' });
    assert.ok(Math.abs(act.body.schedule.startAt - (t1 + 1000)) < 150 && act.body.schedule.endAt === null);
    assert.equal(act.body.schedule.live, false, 'not yet');
    await new Promise((r) => setTimeout(r, 1150));
    assert.equal((await (await fetch(`${srv.base}/api/admin/session`, { headers: H })).json()).schedule.live, true);

    // ending while a later start is scheduled clears that start (end must stay after start)
    await post(srv, { startAt: Date.now() + 3600e3, endAt: null });
    const e2 = await post(srv, { action: 'end' });
    assert.equal(e2.status, 200);
    assert.equal(e2.body.schedule.startAt, null);
    assert.equal((await fetch(`${srv.base}/api/admin/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end' }) })).status, 401);
    ws.close();
  } finally {
    await srv.stop();
  }
});

test('gospel screen (client): no controls, CSS-only motion, clock-timed crossfade, never an empty box', () => {
  const read = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
  const app = read('js/app.js');
  const css = read('styles.css');
  const html = read('index.html');
  const sessionJs = read('js/admin-session.js');
  const gospel = /<section id="gospel"[\s\S]*?<\/section>/.exec(html)[0];
  assert.ok(!/<button|<a |<input/.test(gospel), 'the Gospel itself has no controls');
  assert.match(html, /id="gospel-badge" hidden>\s*<span class="hb-dot" data-hb-dot[^>]*><\/span>\s*<span class="participant-pill" data-people>/);
  // motion: one keyframe animation on transform; nothing per frame in JS
  assert.match(css, /@keyframes gospelScroll \{\s*from \{\s*transform: translate3d\(0, 0, 0\);\s*\}\s*to \{\s*transform: translate3d\(0, -50%, 0\);/);
  assert.match(css, /\.gospel-track\.stepped \{\s*animation-timing-function: steps\(/);
  const fn = app.slice(app.indexOf('// ==================== GOSPEL SCREEN'), app.indexOf("window.addEventListener('resize'", app.indexOf('// ==================== GOSPEL SCREEN')));
  assert.ok(!/requestAnimationFrame|setInterval/.test(fn), 'no frame loop');
  assert.match(fn, /const GOSPEL_PX_PER_S = 12;/);
  assert.match(fn, /tierIdx === 0 \|\| window\.matchMedia\?\.\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(fn, /el\.textContent = text;/, 'text nodes only');
  // shown only when the text is there and the phone is in the session: otherwise the ordinary waiting card stays
  assert.match(fn, /const on = gospelPassages\.length > 0 && !waitView\.hidden && sessionJoined;/);
  // hidden on that screen: install, invite card, member name (and the device-move link is hidden everywhere)
  for (const sel of ['[data-install-btn]', '[data-install-ios]', '#wait-invite', '#wait-member']) assert.ok(css.includes(`#wait-view.gospel-on ${sel}`), sel);
  assert.ok(!css.includes('#wait-view.gospel-on [data-share-open]'), '„Podziel się” stays');
  // the switch: a timer on the next schedule boundary, 300 ms out + 300 ms in, opacity only
  assert.match(app, /function armSwitchTimer\(\) \{[\s\S]*?\[schedule\.startAt, schedule\.endAt\]\.filter\(\(x\) => x && x > now\)/);
  assert.match(css, /#wait-view,\s*\.stage-view \{\s*transition: opacity 300ms linear;/);
  assert.match(css, /\.view-fading \{\s*opacity: 0;/);
  // admin: one button with the takeover's confirm, under „Przejmij”
  assert.ok(sessionJs.indexOf('id="ss-live-card"') > sessionJs.indexOf('id="ss-take-msg"') && sessionJs.indexOf('id="ss-live-card"') < sessionJs.indexOf('<h3>Stan</h3>'));
  assert.match(sessionJs, /const liveTap = createConfirmTap\(\{ windowMs: 3000, guardMs: 300 \}\);/);
  assert.match(sessionJs, /action: \$\('ss-live'\)\.dataset\.live === '1' \? 'end' : 'activate'/);
});
