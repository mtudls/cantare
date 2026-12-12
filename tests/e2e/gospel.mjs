// Gospel screen (0.17.10, team/GOSPEL.md): while the kolędowanie is not active singers see the Christmas Gospel
// scrolling by itself; „Zakończ” / „Aktywuj” in /admin switch every phone at the same clock moment with a crossfade.
// SHOTS=team/shots node tests/e2e/gospel.mjs  (own container cantare-gospel-e2e, port 9340; exit 0 = pass)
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
const NAME = 'cantare-gospel-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9340'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9340/json/version')).json(); } catch { await sleep(250); } }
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
window.__shared = []; try { Object.defineProperty(navigator, 'share', { value: (d) => { window.__shared.push(d); return Promise.resolve(); }, configurable: true }); } catch {}
window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
window.__sw = [];
document.addEventListener('DOMContentLoaded', () => {
  for (const id of ['stage-view', 'wait-view']) { const v = document.getElementById(id); if (v) new MutationObserver(() => window.__sw.push([id, v.hidden, v.classList.contains('view-fading'), Date.now()])).observe(v, { attributes: true, attributeFilter: ['hidden', 'class'] }); }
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
const vis = (p, sel) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && e.getClientRects().length>0})()`);
const txt = (p, sel) => p.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
const tap = (p, sel) => p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const box = async (p, sel) => JSON.parse(await p.ev(`JSON.stringify((()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom}})())`));
const mouse = async (p, x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, p.sessionId); };
let n = 0;
const shot = (p, label) => p.shot(`gospel-${String(++n).padStart(2, '0')}-${label}`);
const ty = (p) => p.ev(`new DOMMatrixReadOnly(getComputedStyle(document.getElementById('gospel-track')).transform).m42`);
const visibleControls = (p) => p.ev(`[...document.querySelectorAll('#wait-view button, #wait-view a, #wait-view input')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getAttribute('aria-label') || e.textContent.trim()).join(' | ')`);
const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; };
const twoTaps = (p, sel) => p.ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}); b.click(); setTimeout(()=>b.click(), 700);})()`);
const fadeStart = async (p, view, since) => ((await p.ev('window.__sw')).find(([id, , fading, t]) => id === view && fading && t >= since) || [])[3];
async function adminPage(p) {
  const { token } = await (await fetch(srv.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json();
  await p.go('/admin', 600);
  await p.ev(`localStorage.setItem('cantare_admin_token_v1', ${JSON.stringify(token)})`);
  await p.reload(2000);
  await p.ev(`document.querySelector('.tab[data-tab="session"]').click()`);
  await sleep(1800);
}

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
  const join = async (p, name) => { await p.go('/q/' + rootProfile.qrToken, 800); await p.ev(`document.getElementById('gate-name-input').value=${JSON.stringify(name)}`); await tap(p, '#btn-gate-enter'); await sleep(2000); };
  const A = await page('conductor'); await join(A, 'Kasia');
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await A.go(ot.path, 2500);
  check('setup: Kasia conducts', await A.leader());
  const S1 = await page('singer-1'); await join(S1, 'Ola');
  const S2 = await page('singer-2'); await join(S2, 'Jan');
  const S3 = await page('singer-calm');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, S3.sessionId);
  await join(S3, 'Ewa');
  const singers = [S1, S2, S3];
  const P = await page('admin-phone'); await adminPage(P);

  // ---- 1. active by default: nothing changes until the admin ends it ----
  check('default: singers are on the carol screen', (await Promise.all(singers.map((s) => vis(s, '#stage-view')))).every(Boolean));
  const take0 = (await box(P, '#ss-take')).y;
  const liveBox = await box(P, '#ss-live'); const takeBox = await box(P, '#ss-take');
  check('admin: „Aktywne — śpiewający widzą kolędy” and „Zakończ kolędowanie”, under „Przejmij”', (await txt(P, '#ss-live-now')) === 'Aktywne — śpiewający widzą kolędy' && (await txt(P, '#ss-live')) === 'Zakończ kolędowanie' && liveBox.y > takeBox.b, `${await txt(P, '#ss-live-now')} / ${await txt(P, '#ss-live')}`);
  check('admin: glove target, „Przejmij” still above the fold', liveBox.h >= 56 && takeBox.b <= 640, `${Math.round(liveBox.h)} px, Przejmij bottom ${Math.round(takeBox.b)}`);
  await P.ev(`document.getElementById('ss-live-card').scrollIntoView({block:'center'})`); await sleep(200);
  await shot(P, 'admin-active');
  const lyricTop0 = (await box(S1, '#lyric-stage')).y;

  // ---- 2. „Zakończ kolędowanie” during a song ----
  await tap(A, '#btn-play-pause'); await sleep(5500);
  check('a song is playing', (await session()).state.isPlaying);
  await tap(P, '#ss-live'); await sleep(200);
  check('one tap only asks to confirm', (await txt(P, '#ss-live')) === 'Na pewno? Stuknij jeszcze raz' && (await session()).schedule.endAt === null);
  await shot(P, 'admin-confirm');
  await sleep(3200);
  check('no second tap: back to „Zakończ kolędowanie”, nothing sent', (await txt(P, '#ss-live')) === 'Zakończ kolędowanie' && (await session()).schedule.endAt === null);
  const T1 = Date.now();
  await twoTaps(P, '#ss-live'); await sleep(1500);
  const endAt = (await session()).schedule.endAt;
  check('two taps: the end is set one lead ahead (3.5 s)', endAt && Math.abs(endAt - (T1 + 700 + 3500)) < 400, `${endAt - T1} ms after the first tap`);
  check('until that moment singers still sing', (await vis(S1, '#stage-view')) && (await session()).state.isPlaying);
  await sleep(Math.max(0, endAt - Date.now()) + 1500);
  const outs = await Promise.all(singers.map((s) => fadeStart(s, 'stage-view', T1)));
  check('every phone starts the crossfade at the same moment (±50 ms of the end time)', outs.every((t) => t && Math.abs(t - endAt) <= 50), outs.map((t) => (t ? t - endAt : 'none')).join(', ') + ' ms');
  check('the song stopped for everyone at the switch', (await session()).state.isPlaying === false);
  check('the conductor keeps the carol screen', await A.leader());

  // ---- 3. the Gospel screen ----
  await sleep(600);
  check('singers see the Gospel', (await Promise.all(singers.map((s) => s.ev(`document.getElementById('wait-view').classList.contains('gospel-on') && !document.getElementById('gospel').hidden && document.getElementById('stage-view').hidden`)))).every(Boolean));
  check('reference first, then the text (Wujek)', (await txt(S1, '#gospel-track .gospel-ref')) === 'Łk 2, 1–20' && /^I stało się w one dni, wyszedł dekret od Cesarza Augusta/.test(await txt(S1, '#gospel-track p')));
  const refs = await S1.ev(`[...document.querySelectorAll('#gospel-track > div:first-child .gospel-ref')].map((e) => e.textContent)`);
  check('four passages in order', JSON.stringify(refs) === JSON.stringify(['Łk 2, 1–20', 'Mt 1, 18–25', 'Mt 2, 1–12', 'J 1, 1–14']), refs.join(' | '));
  const loop = JSON.parse(await S1.ev(`JSON.stringify((()=>{const t=document.getElementById('gospel-track'); const [a,b]=t.children; return {a:a.offsetHeight,b:b.offsetHeight,dur:getComputedStyle(t).animationDuration,iter:getComputedStyle(t).animationIterationCount,hidden2:b.getAttribute('aria-hidden')}})())`));
  check('seamless loop: two equal copies, the column moves by exactly one, for ever', loop.a === loop.b && loop.a > 1500 && loop.iter === 'infinite' && loop.hidden2 === 'true' && Math.abs(parseFloat(loop.dur) - loop.a / 12) <= 1, JSON.stringify(loop));
  const y0 = await ty(S1); const tA = Date.now(); await sleep(4000); const y1 = await ty(S1); const speed = (y0 - y1) / ((Date.now() - tA) / 1000);
  check('it scrolls by itself, slowly (about 12 px/s)', speed > 9 && speed < 15, `${speed.toFixed(1)} px/s`);
  const steps = []; for (let i = 0; i < 12; i++) { steps.push(Math.round(await ty(S3))); await sleep(400); }
  const distinct = [...new Set(steps)];
  check('reduced motion / lite: it moves in steps of a line, not continuously', (await S3.ev(`document.getElementById('gospel-track').classList.contains('stepped')`)) && distinct.length >= 2 && distinct.length <= 4, distinct.join(' → '));
  check('no buttons but „Zaproś” and the one line „Kolędowanie domowe” (0.18.0)', (await visibleControls(S1)) === 'Zaproś | Kolędowanie domowe', await visibleControls(S1));
  await S1.ev(`(()=>{const e=new Event('beforeinstallprompt',{cancelable:true}); e.prompt=()=>{}; e.userChoice=Promise.resolve({}); window.dispatchEvent(e);})()`); await sleep(300);
  check('„Zainstaluj” stays hidden here even when the browser offers it; no move link', (await visibleControls(S1)) === 'Zaproś | Kolędowanie domowe', await visibleControls(S1));
  check('connection dot and people count stay', (await vis(S1, '#gospel-badge [data-hb-dot]')) && (await txt(S1, '#gospel-badge [data-people]')) === (await txt(S1, '#participant-count')) && Number(await txt(S1, '#gospel-badge [data-people]')) >= 4, await txt(S1, '#gospel-badge [data-people]'));
  check('one status line on top (today’s text)', (await txt(S1, '#wait-when')) === 'Kolędowanie zakończone. Dziękujemy za wspólny śpiew!' && (await vis(S1, '#wait-when')), await txt(S1, '#wait-when'));
  check('nothing wider than the screen', (await S1.ev('document.documentElement.scrollWidth')) <= 360);
  await shot(S1, 'singer-gospel');
  await sleep(2500); await shot(S1, 'singer-gospel-later');
  await shot(S3, 'singer-gospel-calm');

  // cost on a slow phone
  await send('Emulation.setCPUThrottlingRate', { rate: 6 }, S1.sessionId);
  const t0 = await S1.metric('TaskDuration'); const w0 = Date.now(); await sleep(8000);
  const busy = ((await S1.metric('TaskDuration')) - t0) / ((Date.now() - w0) / 1000);
  await send('Emulation.setCPUThrottlingRate', { rate: 1 }, S1.sessionId);
  check('main thread under 2 % at 6× CPU while it scrolls', busy < 0.02, `${(busy * 100).toFixed(2)} %`);

  // „Zaproś” still works over it
  await tap(S1, '#wait-view [data-share-open]'); await sleep(400); await tap(S1, '#btn-share-qr'); await sleep(800);
  check('„Zaproś” opens the QR over the Gospel', (await vis(S1, '#share-modal')) && (await S1.ev(`!!document.querySelector('#share-qr-box svg')`)));
  await shot(S1, 'singer-gospel-share');
  await tap(S1, '#btn-close-share');

  // ---- 4. joining while not active; and with the pack not arriving: the waiting card, never an empty box ----
  const L = await page('late-joiner'); await join(L, 'Marek');
  check('a singer who joins now lands on the Gospel', await until(() => L.ev(`document.getElementById('wait-view').classList.contains('gospel-on')`)), await L.ev(`JSON.stringify({gate:!document.getElementById('gate-view').hidden, wait:!document.getElementById('wait-view').hidden, stage:!document.getElementById('stage-view').hidden, when:document.getElementById('wait-when').textContent, kids:document.getElementById('gospel-track').children.length, gateText:document.getElementById('gate-view').innerText.slice(0,120)})`));
  const NP = await page('no-pack');
  await send('Network.setBlockedURLs', { urls: ['*/data/pack.*'] }, NP.sessionId);
  await join(NP, 'Zosia'); await sleep(4000);
  check('pack not arriving: the ordinary waiting card with its text, no empty Gospel box', (await vis(NP, '#wait-view')) && !(await NP.ev(`document.getElementById('wait-view').classList.contains('gospel-on')`)) && (await vis(NP, '#wait-view .wait-card .lobby-hint')) && !(await vis(NP, '#gospel')), (await txt(NP, '#wait-view .wait-card .lobby-hint')).trim());
  await shot(NP, 'singer-no-pack-waiting-card');

  // ---- 5. admin while not active ----
  await sleep(500);
  check('admin: „W przygotowaniu — śpiewający widzą Ewangelię”, button „Aktywuj kolędowanie”', (await txt(P, '#ss-live-now')) === 'W przygotowaniu — śpiewający widzą Ewangelię' && (await txt(P, '#ss-live')) === 'Aktywuj kolędowanie', `${await txt(P, '#ss-live-now')} / ${await txt(P, '#ss-live')}`);
  check('admin: Podgląd says singers see the Gospel', (await txt(P, '#pv-title')) === 'Śpiewający widzą Ewangelię');
  await P.ev('window.scrollTo(0,0)'); await sleep(200);
  check('admin: „Przejmij prowadzenie” did not move', (await box(P, '#ss-take')).y === take0, `${take0} → ${(await box(P, '#ss-take')).y}`);
  await shot(P, 'admin-preparing');

  // ---- 6. „Aktywuj kolędowanie” ----
  const T2 = Date.now();
  await twoTaps(P, '#ss-live'); await sleep(1500);
  const startAt = (await session()).schedule.startAt;
  check('activate: the start is set one lead ahead, no end', startAt && Math.abs(startAt - (T2 + 700 + 3500)) < 400 && (await session()).schedule.endAt === null);
  await sleep(Math.max(0, startAt - Date.now()) + 1500);
  const ins = await Promise.all([...singers, L].map((s) => fadeStart(s, 'wait-view', T2)));
  check('every phone leaves the Gospel at the same moment (±50 ms of the start time)', ins.every((t) => t && Math.abs(t - startAt) <= 50), ins.map((t) => (t ? t - startAt : 'none')).join(', ') + ' ms');
  check('singers are back on the carol screen, fully visible', (await Promise.all(singers.map((s) => s.ev(`!document.getElementById('stage-view').hidden && document.getElementById('wait-view').hidden && getComputedStyle(document.getElementById('stage-view')).opacity === '1'`)))).every(Boolean));
  check('lyrics where they always are (no shift after the fade)', (await box(S1, '#lyric-stage')).y === lyricTop0, `${lyricTop0} → ${(await box(S1, '#lyric-stage')).y}`);
  check('admin follows: „Aktywne”, „Zakończ kolędowanie”', (await txt(P, '#ss-live-now')) === 'Aktywne — śpiewający widzą kolędy' && (await txt(P, '#ss-live')) === 'Zakończ kolędowanie');
  const J = await page('joins-active'); await join(J, 'Tomek');
  check('a singer who joins now goes to the carols', await until(() => vis(J, '#stage-view')), await J.ev(`JSON.stringify({gate:!document.getElementById('gate-view').hidden, wait:!document.getElementById('wait-view').hidden, gateText:document.getElementById('gate-view').innerText.slice(0,160)})`));
  await shot(S1, 'singer-back-on-carols');
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `gospel e2e: ${fails} FAILED` : 'gospel e2e: all OK');
process.exit(fails ? 1 : 0);
