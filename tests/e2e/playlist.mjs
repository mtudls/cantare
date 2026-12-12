// Playlist walkthrough (team/PLAYLIST.md): laptop admin 1280×800 + phone admin 360×640 + conductor + singer.
// Add by search, drag on the laptop, ↑ ↓ ✕ on the phone, the other device follows, a stale device gets the 409
// message, restart, a hidden carol, then the conductor's songbook: playlist first, „następna”, tap, ▶, singer follows.
// SHOTS=team/shots node tests/e2e/playlist.mjs  (own container cantare-playlist-e2e, port 9339; exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { CAROLS, buildSongTimeline } from '../../public/js/carols.js';

const OUT = process.env.SHOTS || fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'smoke-key';
const PIN = '7310-smoke';
const H = { 'x-admin-key': KEY };
const srv = await startServer({ ADMIN_KEY: KEY, ADMIN_PIN: PIN });
const NAME = 'cantare-playlist-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9339'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9339/json/version')).json(); } catch { await sleep(250); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = []; const takeoverRequests = {};
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
  if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/api/admin/takeover')) takeoverRequests[m.sessionId] = (takeoverRequests[m.sessionId] || 0) + 1;
  if (m.method === 'Runtime.exceptionThrown') errors.push(`EXC ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console.error ${m.params.args.map((a) => a.value || a.description).join(' ')}`);
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

const INSTRUMENT = `
window.__sent = []; window.__onsets = []; window.__cd = []; window.__tk = 0; window.__pv = [];
const __send = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m.type === 'leader_action') window.__sent.push([m.action, Date.now()]); } catch {} return __send.call(this, d); };
const __fetch = window.fetch;
window.fetch = function (u, o) { if (String(u).includes('/api/admin/takeover')) window.__tk += 1; return __fetch.call(this, u, o); };
window.__cantareProbe = (l, w, late) => window.__onsets.push([l, w, late, Date.now()]);
document.addEventListener('DOMContentLoaded', () => {
  const o = document.getElementById('countdown-overlay');
  if (o) new MutationObserver(() => window.__cd.push([o.hidden, Date.now()])).observe(o, { attributes: true, attributeFilter: ['hidden'] });
});`;
async function page(name, { width = 360, height = 640, mobile = true } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  for (const d of ['Page', 'Runtime', 'Performance', 'Network']) await send(`${d}.enable`, {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT }, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }, sessionId);
  const p = {
    name, sessionId,
    go: async (url, wait = 1500) => { await send('Page.navigate', { url: srv.base + url }, sessionId); await sleep(wait); },
    reload: async (wait = 2500) => { await send('Page.reload', {}, sessionId); await sleep(wait); },
    ev: async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId)).result.value,
    shot: async (label) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId); fs.writeFileSync(`${OUT}/${label}.png`, Buffer.from(data, 'base64')); },
    leader: () => p.ev(`!!document.getElementById('leader-dock') && !document.getElementById('leader-dock').hidden && !document.getElementById('stage-view').hidden`),
    metric: async (name) => (await send('Performance.getMetrics', {}, sessionId)).metrics.find((m) => m.name === name).value,
  };
  return p;
}
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails += 1; console.log(ok ? 'OK  ' : 'FAIL', name, extra); };
const session = async () => (await (await fetch(srv.base + '/api/admin/session', { headers: H })).json());
async function adminPage(p) {
  const { token } = await (await fetch(srv.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json();
  await p.go('/admin', 600);
  await p.ev(`localStorage.setItem('cantare_admin_token_v1', ${JSON.stringify(token)})`);
  await p.reload(2000);
  await p.ev(`document.querySelector('.tab[data-tab="session"]').click()`);
  await sleep(1500);
  // the preview card records every change of its lit word
  await p.ev(`(()=>{const l=document.getElementById('pv-line'); new MutationObserver(()=>{const k=l.dataset.line+':'+l.dataset.word; const a=window.__pv; if(!a.length||a[a.length-1][0]!==k) a.push([k,Date.now()]);}).observe(l,{attributes:true,attributeFilter:['data-line','data-word'],childList:true});})()`);
}

const vis = (p, sel) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && e.getClientRects().length>0})()`);
const txt = (p, sel) => p.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
const tap = (p, sel) => p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const box = async (p, sel) => JSON.parse(await p.ev(`JSON.stringify((()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom}})())`));
const rows = (p) => p.ev(`[...document.querySelectorAll('#pl-list .pl-row .pl-title')].map((e)=>e.firstChild.textContent.trim())`);
const type = async (p, q) => { await p.ev(`(()=>{const i=document.getElementById('pl-search'); i.focus(); i.value=${JSON.stringify(q)}; i.dispatchEvent(new Event('input',{bubbles:true}));})()`); for (let i = 0; i < 40; i++) { if (await p.ev(`document.querySelectorAll('#pl-hits .pl-hit').length > 0`)) return; await sleep(100); } };
const addBySearch = async (p, q) => { await type(p, q); await tap(p, '#pl-hits .pl-hit'); await sleep(500); };
let n = 0;
const shot = (p, label) => p.shot(`pl-${String(++n).padStart(2, '0')}-${label}`);

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
  const join = async (p, name) => { await p.go('/q/' + rootProfile.qrToken, 800); await p.ev(`document.getElementById('gate-name-input').value=${JSON.stringify(name)}`); await tap(p, '#btn-gate-enter'); await sleep(2000); };
  const A = await page('conductor'); await join(A, 'Kasia');
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await A.go(ot.path, 2500);
  check('setup: Kasia conducts', await A.leader());
  const S = await page('singer'); await join(S, 'Ola');
  const L = await page('admin-laptop', { width: 1280, height: 800, mobile: false }); await adminPage(L);
  const P = await page('admin-phone'); await adminPage(P);
  await sleep(800);

  // 1. the card: last on Kolędowanie, explains itself, empty
  const takeL0 = (await box(L, '#ss-take')).y; const takeP0 = (await box(P, '#ss-take')).y;
  check('card below the other cards, with its hint', (await txt(L, '#pl-heading')) === 'Playlista na kolędowanie' && /na górze śpiewnika, w tej kolejności/.test(await txt(L, '#pl-hint')) && (await L.ev(`[...document.querySelector('.ss-grid').children].filter((e) => !e.hidden).pop().id`)) === 'ss-playlist');
  check('empty state says what to do', (await txt(L, '#pl-empty')) === 'Playlista jest pusta. Wyszukaj kolędę powyżej.');
  await L.ev(`document.getElementById('ss-playlist').scrollIntoView({block:'start'})`); await sleep(200);
  await shot(L, 'laptop-empty');

  // 2. add three by search on the laptop
  await type(L, 'cicha');
  check('search finds carols (same search as the songbook)', /Cicha noc/.test(await txt(L, '#pl-hits .pl-hit')));
  await shot(L, 'laptop-search');
  await tap(L, '#pl-hits .pl-hit'); await sleep(500);
  await addBySearch(L, 'bog sie rodzi');
  await addBySearch(L, 'wsrod nocnej');
  const three = await rows(L);
  check('three carols, in the order added, numbered', three.length === 3 && /Cicha noc/.test(three[0]) && /Bóg się rodzi/.test(three[1]) && /Wśród nocnej ciszy/.test(three[2]) && (await txt(L, '#pl-list .pl-row .pl-num')) === '1.', three.join(' | '));
  check('search box cleared after adding', (await L.ev(`document.getElementById('pl-search').value`)) === '' && (await L.ev(`document.querySelectorAll('#pl-hits .pl-hit').length`)) === 0);
  await type(L, 'cicha');
  check('a carol on the list cannot be added twice („już na liście”)', (await L.ev(`document.querySelector('#pl-hits .pl-hit').disabled`)) === true && /już na liście/.test(await txt(L, '#pl-hits .pl-hit')));
  await L.ev(`(()=>{const i=document.getElementById('pl-search'); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  check('the phone admin follows within 1 s', JSON.stringify(await rows(P)) === JSON.stringify(three), (await rows(P)).join(' | '));
  await shot(L, 'laptop-three');

  // 3. laptop: drag the first row below the last (real mouse)
  check('laptop: drag handle shown, arrows hidden', (await vis(L, '#pl-list .pl-handle')) && !(await vis(L, '#pl-list .pl-up')));
  const h = await box(L, '#pl-list .pl-row:nth-child(1) .pl-handle'); const last = await box(L, '#pl-list .pl-row:nth-child(3)');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: h.x + h.w / 2, y: h.y + h.h / 2, button: 'left', clickCount: 1 }, L.sessionId);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x + h.w / 2, y: last.y + last.h - 6, button: 'left' }, L.sessionId);
  await sleep(150);
  check('drag shows where the row will land', (await L.ev(`document.querySelector('#pl-list .pl-row:nth-child(3)').classList.contains('drop-after')`)) === true);
  await shot(L, 'laptop-dragging');
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: h.x + h.w / 2, y: last.y + last.h - 6, button: 'left', clickCount: 1 }, L.sessionId);
  await sleep(700);
  const dragged = await rows(L);
  check('drag moved the first carol to the end', /Bóg się rodzi/.test(dragged[0]) && /Wśród nocnej/.test(dragged[1]) && /Cicha noc/.test(dragged[2]), dragged.join(' | '));
  check('phone follows the drag', JSON.stringify(await rows(P)) === JSON.stringify(dragged));

  // 4. phone: ↑ ↓ ✕, glove sizes, no sideways scroll
  await P.ev(`document.getElementById('ss-playlist').scrollIntoView({block:'start'})`); await sleep(200);
  check('phone: arrows shown, drag handle hidden', (await vis(P, '#pl-list .pl-up')) && (await vis(P, '#pl-list .pl-down')) && !(await vis(P, '#pl-list .pl-handle')));
  const sizes = JSON.parse(await P.ev(`JSON.stringify([...document.querySelectorAll('#pl-list .pl-row:nth-child(2) .pl-btn')].filter((b)=>b.getClientRects().length).map((b)=>{const r=b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.x)]}))`));
  const rowH = (await box(P, '#pl-list .pl-row')).h; const sbox = await box(P, '#pl-search');
  check('phone: ↑ ↓ ✕ are glove targets (≥ 48×56), ✕ apart from ↓', sizes.length === 3 && sizes.every(([w, hh]) => w >= 48 && hh >= 56) && sizes[2][2] - (sizes[1][2] + sizes[1][0]) >= 8, JSON.stringify(sizes));
  check('phone: rows and search box ≥ 56 px, no sideways scroll', rowH >= 56 && sbox.h >= 56 && (await P.ev('document.documentElement.scrollWidth')) <= 360, `row ${rowH}, search ${sbox.h}`);
  const tw = (await box(P, '#pl-list .pl-row .pl-title')).w;
  check('phone: the title has room to be read (≥ 180 px)', tw >= 180, `${Math.round(tw)} px`);
  check('phone: first ↑ and last ↓ are disabled', (await P.ev(`document.querySelector('#pl-list .pl-row:first-child .pl-up').disabled && document.querySelector('#pl-list .pl-row:last-child .pl-down').disabled`)) === true);
  await shot(P, 'phone-list');
  await tap(P, '#pl-list .pl-row:nth-child(1) .pl-down'); await sleep(600);
  let now = await rows(P);
  check('phone ↓ moves the row down', /Wśród nocnej/.test(now[0]) && /Bóg się rodzi/.test(now[1]), now.join(' | '));
  await tap(P, '#pl-list .pl-row:nth-child(3) .pl-up'); await sleep(600);
  now = await rows(P);
  check('phone ↑ moves the row up', /Cicha noc/.test(now[1]) && /Bóg się rodzi/.test(now[2]), now.join(' | '));
  await addBySearch(P, 'baczciez');
  await tap(P, '#pl-list .pl-row:nth-child(3) .pl-x'); await sleep(600);
  now = await rows(P);
  check('phone: added a fourth, ✕ removed one at once (no confirm)', now.length === 3 && !now.some((x) => /Bóg się rodzi/.test(x)) && /baczcie/i.test(now[2]), now.join(' | '));
  check('laptop follows the phone', JSON.stringify(await rows(L)) === JSON.stringify(now));

  // 5. a device with an old revision: told, and shown the current list
  await P.ev(`(()=>{const f=window.fetch; window.fetch=(u,o)=>{ if(String(u).endsWith('/api/admin/playlist')&&o&&o.method==='POST'){const b=JSON.parse(o.body); b.rev-=1; o={...o, body:JSON.stringify(b)}; window.fetch=f;} return f(u,o)}})()`);
  await tap(P, '#pl-list .pl-row:nth-child(2) .pl-up'); await sleep(700);
  check('stale device: „Lista zmieniła się na innym urządzeniu.” and the server’s list', (await txt(P, '#pl-msg')) === 'Lista zmieniła się na innym urządzeniu.' && JSON.stringify(await rows(P)) === JSON.stringify(now), await txt(P, '#pl-msg'));
  await shot(P, 'phone-stale');

  // 6. nothing above the card moved
  await L.ev('window.scrollTo(0,0)'); await P.ev('window.scrollTo(0,0)'); await sleep(200);
  check('„Przejmij prowadzenie” did not move on either device', (await box(L, '#ss-take')).y === takeL0 && (await box(P, '#ss-take')).y === takeP0, `${takeL0} / ${takeP0}`);

  // 7. restart: the list survives
  await sleep(400); await srv.restart(); await sleep(500);
  await L.reload(2500); await tap(L, '.tab[data-tab="session"]'); await sleep(1800);
  check('after a server restart the list is the same', JSON.stringify(await rows(L)) === JSON.stringify(now), (await rows(L)).join(' | '));

  // 8. a hidden carol: greyed in /admin, absent for the conductor
  await fetch(srv.base + '/api/admin/carols/a-baczciez-pastuszki', { method: 'DELETE', headers: H }); await sleep(900);
  const off = await L.ev(`(()=>{const r=[...document.querySelectorAll('#pl-list .pl-row')].find((x)=>/baczcie/i.test(x.textContent)); return r ? [r.classList.contains('off'), r.querySelector('small')?.textContent, r.querySelector('.pl-x').disabled] : null})()`);
  check('hidden carol stays in place, greyed, „niedostępna w śpiewniku”, ✕ works', off && off[0] === true && off[1] === 'niedostępna w śpiewniku' && off[2] === false, JSON.stringify(off));
  await L.ev(`document.getElementById('ss-playlist').scrollIntoView({block:'start'})`); await sleep(200);
  await shot(L, 'laptop-hidden-carol');

  // 9. conductor: playlist first in the songbook, „następna”, tap chooses, ▶ starts, singer follows
  await A.reload(3000);
  await tap(A, '#btn-open-songbook'); await sleep(600);
  const sb = JSON.parse(await A.ev(`JSON.stringify((()=>{const l=document.getElementById('song-list'); const kids=[...l.children]; const all=kids.findIndex((k)=>k.classList.contains('song-section') && k.textContent==='Wszystkie kolędy'); const listed=kids.slice(1, all); return {first:kids[0].textContent, firstIsSection:kids[0].classList.contains('song-section'), titles:listed.map((k)=>k.querySelector('.song-item-title').textContent), next:listed.map((k)=>!!k.querySelector('.song-item-next')), h:listed.map((k)=>Math.round(k.getBoundingClientRect().height)), rest:kids.length-all-1}})())`));
  check('songbook: „Playlista” first, numbered, hidden carol left out', sb.firstIsSection && sb.first === 'Playlista' && sb.titles.length === 2 && /^1\. Wśród nocnej/.test(sb.titles[0]) && /^2\. Cicha noc/.test(sb.titles[1]), sb.titles.join(' | '));
  check('songbook: the usual list is still there under „Wszystkie kolędy”', sb.rest > 100, String(sb.rest));
  check('songbook: playlist rows ≥ 56 px', sb.h.every((x) => x >= 56), sb.h.join(','));
  check('songbook: „następna” on the first carol (the current one, Cicha noc, is the last on the list → none) or on the right row', sb.next.filter(Boolean).length <= 1, JSON.stringify(sb.next));
  await shot(A, 'conductor-songbook');
  await tap(A, '#song-list .song-item-listed'); await sleep(900);
  check('a tap chooses the carol and does not start it', (await txt(A, '#stage-song-title')) === 'Wśród nocnej ciszy' && (await session()).state.isPlaying === false, await txt(A, '#stage-song-title'));
  check('singer sees the chosen carol', (await txt(S, '#stage-song-title-plain')) === 'Wśród nocnej ciszy' || (await txt(S, '#stage-song-title')) === 'Wśród nocnej ciszy');
  await tap(A, '#btn-play-pause'); await sleep(1500);
  check('▶ starts it; the singer counts in', (await session()).state.isPlaying === true && (await S.ev(`!document.getElementById('countdown-overlay').hidden`)) === true);
  await shot(S, 'singer-playlist-carol');
  await tap(A, '#btn-play-pause'); await sleep(400);
  await tap(A, '#btn-open-songbook'); await sleep(600);
  const nx = await A.ev(`[...document.querySelectorAll('#song-list .song-item-listed')].map((k)=>[k.querySelector('.song-item-title').textContent, !!k.querySelector('.song-item-next'), k.classList.contains('active')])`);
  check('„następna” moved on to the carol after the current one', nx[0][2] === true && nx[0][1] === false && nx[1][1] === true && (await txt(A, '#song-list .song-item-next')) === 'następna', JSON.stringify(nx));
  await shot(A, 'conductor-songbook-next');
  await A.ev(`(()=>{const i=document.getElementById('song-search'); i.value='lul'; i.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(500);
  check('typing in the songbook search hides the playlist section', (await A.ev(`document.querySelectorAll('#song-list .song-section').length`)) === 0);
  check('singer got no playlist', (await S.ev(`document.querySelectorAll('.song-section, .song-item-listed').length`)) === 0);
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `playlist e2e: ${fails} FAILED` : 'playlist e2e: all OK');
process.exit(fails ? 1 : 0);
