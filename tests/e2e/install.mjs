// U24 install pill (owner 14:43): Android/Chrome gets „Zainstaluj aplikację” once beforeinstallprompt fired (faked here),
// iOS gets a dismissible hint; on the waiting screen and between songs only, never mid-song, never shifting the lyrics;
// hidden when installed. Walkthrough at 360×640: SHOTS=team/shots node tests/e2e/install.mjs  (exit 0 = pass)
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
const NAME = 'cantare-install-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9338'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9338/json/version')).json(); } catch { await sleep(250); } }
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
const vis = (p, sel) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && e.getClientRects().length>0})()`);
const txt = (p, sel) => p.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
const tap = (p, sel) => p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const box = async (p, sel) => JSON.parse(await p.ev(`JSON.stringify((()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom}})())`));
const mouse = async (p, x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, p.sessionId); };
let n = 0;
const shot = (p, label) => p.shot(`install-${String(++n).padStart(2, '0')}-${label}`);
const FIRE = `(()=>{const e=new Event('beforeinstallprompt',{cancelable:true}); e.prompt=()=>{window.__prompted=(window.__prompted||0)+1}; e.userChoice=Promise.resolve({outcome:'accepted'}); window.dispatchEvent(e); return e.defaultPrevented})()`;
const PILL = '#follower-dock [data-install-btn]';
const geo = async (p) => JSON.parse(await p.ev(`JSON.stringify([document.querySelector('.stage-header').getBoundingClientRect().height, document.getElementById('lyric-stage').getBoundingClientRect().top, document.getElementById('lyric-stage').getBoundingClientRect().height, document.getElementById('line-active').getBoundingClientRect().top, document.getElementById('follower-dock').getBoundingClientRect().top])`));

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

  // 1. Android/Chrome: nothing until the browser says the app can be installed
  check('no pill before beforeinstallprompt', !(await vis(S, PILL)) && !(await vis(S, '#follower-dock [data-install-ios]')));
  const g0 = await geo(S);
  check('the page keeps the browser’s own banner away (preventDefault)', (await S.ev(FIRE)) === true);
  await sleep(200);
  check('between songs: „Zainstaluj aplikację” above the singer’s dock', (await vis(S, PILL)) && /Zainstaluj aplikację/.test(await txt(S, PILL)), await txt(S, PILL));
  const pb = await box(S, PILL); const dock = await box(S, '#follower-dock');
  check('glove target, above the dock, inside the screen', pb.h >= 56 && pb.b <= dock.y && pb.x >= 0 && pb.r <= 360, `${Math.round(pb.w)}×${Math.round(pb.h)} at y ${Math.round(pb.y)}`);
  const g1 = await geo(S);
  check('no shift: header, lyric area, lyric line and dock where they were', JSON.stringify(g0) === JSON.stringify(g1), `${g0} vs ${g1}`);
  await shot(S, 'stage-between-songs');

  // 2. never mid-song
  await tap(A, '#btn-play-pause');
  let goneAfter = -1; const t0 = Date.now();
  for (let i = 0; i < 40; i++) { if (!(await vis(S, PILL))) { goneAfter = Date.now() - t0; break; } await sleep(25); }
  check('gone as soon as the song starts (countdown included)', goneAfter >= 0 && goneAfter < 1000, `${goneAfter} ms after the press`);
  let seen = false; for (let i = 0; i < 16; i++) { await sleep(400); if (await vis(S, PILL)) seen = true; }
  check('never shown while the song plays', !seen);
  check('no shift mid-song either', JSON.stringify((await geo(S)).slice(0, 3)) === JSON.stringify(g0.slice(0, 3)));
  await shot(S, 'stage-mid-song');
  await tap(A, '#btn-play-pause'); await sleep(900);
  check('back after the song is stopped', await vis(S, PILL));

  // 3. tap → the browser's install prompt, once; then hidden
  await tap(S, PILL); await sleep(200);
  check('tap calls prompt() once and the pill goes', (await S.ev('window.__prompted')) === 1 && !(await vis(S, PILL)));
  await S.ev(FIRE); await sleep(150);
  check('a new offer shows it again', await vis(S, PILL));
  await S.ev(`window.dispatchEvent(new Event('appinstalled'))`); await sleep(150);
  check('appinstalled hides it', !(await vis(S, PILL)));
  await S.ev(FIRE); await sleep(150);
  check('and it stays hidden once installed', !(await vis(S, PILL)));

  // 4. already installed (display-mode: standalone)
  const T = await page('installed');
  // headless Chrome cannot emulate display-mode, so the media query itself is answered as an installed app would
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `const __mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/display-mode:\\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : __mm(q));` }, T.sessionId);
  await join(T, 'Zosia'); await T.ev(FIRE); await sleep(200);
  check('standalone: emulation active', (await T.ev(`matchMedia('(display-mode: standalone)').matches`)) === true);
  check('standalone: no pill, no hint', !(await vis(T, PILL)) && !(await vis(T, '#follower-dock [data-install-ios]')));

  // 5. the conductor's screen has none
  await A.ev(FIRE); await sleep(150);
  check('conductor: no pill on the conducting screen', (await A.ev(`[...document.querySelectorAll('#stage-view [data-install-btn], #stage-view [data-install-ios]')].every((e)=>e.getClientRects().length===0)`)) === true);

  // 6. iPhone: no prompt API, a short hint that can be dismissed for good
  const I = await page('iphone');
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', platform: 'iPhone' }, I.sessionId);
  await join(I, 'Jan');
  const HINT = '#follower-dock [data-install-ios]';
  check('iPhone: hint with the share glyph → „Do ekranu początkowego”, no install button', (await vis(I, HINT)) && (await vis(I, HINT + ' svg.ios-share')) && /Do ekranu początkowego/.test(await txt(I, HINT)) && !(await vis(I, PILL)), (await txt(I, HINT)).trim().replace(/\s+/g, ' '));
  const hb = await box(I, HINT); const xb = await box(I, HINT + ' [data-install-ios-close]');
  check('iPhone: hint inside the screen, ✕ is a 56 px target', hb.x >= 0 && hb.r <= 360 && xb.w >= 56 && xb.h >= 56, `${Math.round(hb.w)} px wide, ✕ ${Math.round(xb.w)}×${Math.round(xb.h)}`);
  await shot(I, 'iphone-hint');
  await tap(I, HINT + ' [data-install-ios-close]'); await sleep(150);
  check('iPhone: ✕ dismisses', !(await vis(I, HINT)));
  await I.reload(3000);
  check('iPhone: stays dismissed after a reload', !(await vis(I, HINT)) && (await vis(I, '#stage-view')));

  // 7. waiting screen
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ startAt: new Date(Date.now() + 3600e3).toISOString(), endAt: new Date(Date.now() + 7200e3).toISOString() }) });
  await sleep(2500);
  const W = await page('new-singer'); await join(W, 'Ewa'); await W.ev(FIRE); await sleep(200);
  check('waiting screen: pill shown', (await vis(W, '#wait-view')) && (await vis(W, '#wait-view [data-install-btn]')) && (await box(W, '#wait-view [data-install-btn]')).h >= 56);
  await W.ev(`document.querySelector('#wait-view [data-install-btn]').scrollIntoView({block:'center'})`); await sleep(200);
  await shot(W, 'waiting-screen');
  await tap(W, '#wait-view [data-install-btn]'); await sleep(200);
  check('waiting screen: tap calls prompt()', (await W.ev('window.__prompted')) === 1);
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `install e2e: ${fails} FAILED` : 'install e2e: all OK');
process.exit(fails ? 1 : 0);
