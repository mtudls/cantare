// ADMIN 0.17.5 full walkthrough (owner: „Intuicyjny ux jest ważny”; design team/ADMIN-0175.md). One real flow on a
// laptop (1280×800) and a phone (360×640), with an old conductor and a singer:
//   laptop logs in with the PIN → „Przejdź na telefon” → the phone opens the link → Podgląd → „Przejmij prowadzenie”
//   mid-song (with the confirm tap) → the phone starts the next carol → Back returns to /admin.
// A screenshot per step: SHOTS=team/shots node tests/e2e/admin175.mjs  (ONE run at a time; exit 0 = pass)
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
const NAME = 'cantare-smoke';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9333'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9333/json/version')).json(); } catch { await sleep(250); } }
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
async function adminPageUnused(p) {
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
const box = async (p, sel) => JSON.parse(await p.ev(`JSON.stringify((()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}})())`));
const sw = (p) => p.ev('document.documentElement.scrollWidth');
let n = 0;
const shot = (p, label) => p.shot(`a175-${String(++n).padStart(2, '0')}-${label}`);

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
  const A = await page('old-conductor');
  await A.go('/q/' + rootProfile.qrToken, 800);
  await A.ev(`document.getElementById('gate-name-input').value='Kasia'`); await tap(A, '#btn-gate-enter'); await sleep(2000);
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await A.go(ot.path, 2500);
  check('setup: Kasia conducts', await A.leader());
  const S = await page('singer');
  await S.go('/q/' + rootProfile.qrToken, 800);
  await S.ev(`document.getElementById('gate-name-input').value='Ola'`); await tap(S, '#btn-gate-enter'); await sleep(2000);

  // 1. laptop: PIN login
  const L = await page('admin-laptop', { width: 1280, height: 800, mobile: false });
  await L.go('/admin', 1200);
  check('laptop: PIN form first', (await vis(L, '#auth-view')) && !(await vis(L, '#dash-view')));
  await shot(L, 'laptop-login');
  await L.ev(`(()=>{const i=document.getElementById('admin-pin-input'); i.value=${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('admin-login-form').requestSubmit();})()`);
  await sleep(1800);
  check('laptop: logged in, tree shown', await vis(L, '#dash-view'));
  check('laptop: tree marks Kasia with „prowadzi”', (await txt(L, '#tree-svg .node-group.holder .holder-label')) === 'prowadzi');
  await shot(L, 'laptop-tree');

  // 2. Przejdź na telefon
  const btn = await box(L, '#btn-admin-phone');
  check('laptop: „Przejdź na telefon” in the top bar', (await txt(L, '#btn-admin-phone')) === 'Przejdź na telefon' && btn.y < 160 /* under the role row (0.17.11) */, `y ${Math.round(btn.y)}`);
  await tap(L, '#btn-admin-phone'); await sleep(900);
  const link = await L.ev(`document.getElementById('phone-modal-link').href`);
  check('sheet: title, hint, minutes left', (await txt(L, '#phone-modal-title')) === 'Otwórz panel na telefonie' && /10 minut i tylko raz/.test(await txt(L, '#phone-modal-hint')) && /^Kod ważny jeszcze 10 min$/.test(await txt(L, '#phone-modal-left')), await txt(L, '#phone-modal-left'));
  check('sheet: QR and link only, no buttons', (await L.ev(`document.querySelectorAll('#phone-modal button').length`)) === 0 && (await L.ev(`document.querySelectorAll('#phone-qr svg').length`)) === 1);
  check('link: the code is in the fragment, nothing in the query', /\/admin#k=[\w-]{20,}$/.test(link) && !link.includes('?'), link.replace(/#k=.*/, '#k=…'));
  await shot(L, 'laptop-phone-sheet');

  // 3. the phone opens the link
  const P = await page('admin-phone');
  await P.go(link.replace(srv.base, ''), 2200);
  check('phone: logged in with no PIN', (await vis(P, '#dash-view')) && !(await vis(P, '#auth-view')));
  check('phone: the code is gone from the address bar', (await P.ev('location.href')) === srv.base + '/admin', await P.ev('location.pathname + location.search + location.hash'));
  check('phone: no sideways scroll at 360 px', (await sw(P)) <= 360, String(await sw(P)));
  check('phone: „Przejdź na telefon” is not shown', !(await vis(P, '#btn-admin-phone')));
  await shot(P, 'phone-admin');
  check('laptop: sheet says „Telefon zalogowany”', (await txt(L, '#phone-modal-left')) === 'Telefon zalogowany' && !(await vis(L, '#phone-qr')));
  await shot(L, 'laptop-phone-logged-in');
  await sleep(2000);
  check('laptop: sheet closed by itself, still logged in', !(await vis(L, '#phone-modal')) && (await vis(L, '#dash-view')));

  // 4. the same link again, on another phone: calm message + PIN form
  const X = await page('stranger');
  await X.go(link.replace(srv.base, ''), 1800);
  check('used link: not logged in, calm message, PIN form', (await vis(X, '#auth-view')) && !(await vis(X, '#dash-view')) && /wygasł albo został już użyty/.test(await txt(X, '#auth-err')) && (await vis(X, '#admin-pin-input')), await txt(X, '#auth-err'));
  check('used link: stripped from the address bar too', (await X.ev('location.href')) === srv.base + '/admin');
  await shot(X, 'phone-used-code');
  // closing the sheet kills its code
  await tap(L, '#btn-admin-phone'); await sleep(900);
  const link2 = await L.ev(`document.getElementById('phone-modal-link').href`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, L.sessionId); await sleep(700);
  check('laptop: Escape closes the sheet', !(await vis(L, '#phone-modal')));
  await X.go(link2.replace(srv.base, ''), 1800);
  check('closed sheet: its code is dead', (await vis(X, '#auth-view')) && !(await vis(X, '#dash-view')));

  // 5. Podgląd on the phone
  await tap(P, '.tab[data-tab="session"]'); await tap(L, '.tab[data-tab="session"]'); await sleep(1800);
  check('phone: still no sideways scroll on Kolędowanie', (await sw(P)) <= 360, String(await sw(P)));
  const pvBox = await box(P, '#ss-preview'); const tk = await box(P, '#ss-take');
  check('phone: Podgląd and Przejmij visible without scrolling', pvBox.y >= 0 && tk.b <= 640, `preview top ${Math.round(pvBox.y)}, button bottom ${Math.round(tk.b)}`);
  check('phone: Przejmij is a glove target', tk.h >= 56 && tk.w >= 240, `${Math.round(tk.w)}×${Math.round(tk.h)}`);
  check('phone: idle preview', (await txt(P, '#pv-line')) === 'Nic nie jest teraz śpiewane' && (await txt(P, '#ss-take-now')) === 'Teraz prowadzi: Kasia');
  const y0 = (await box(P, '#ss-take')).y;
  await shot(P, 'phone-preview-idle');
  await tap(A, '#btn-play-pause'); await sleep(1300);
  check('phone: preview counts down', /^start za [123] s$/.test(await txt(P, '#pv-chip')), await txt(P, '#pv-chip'));
  await shot(P, 'phone-preview-countdown');
  await sleep(7000);
  const sTitle = await txt(S, '#stage-song-title');
  check('phone: preview plays the singer’s carol', (await txt(P, '#pv-title')) === sTitle && (await txt(P, '#pv-chip')) === 'gra', `${sTitle} / ${await txt(P, '#pv-chip')}`);
  const y1 = (await box(P, '#ss-take')).y;
  check('the button did not move when the song started', Math.abs(y1 - y0) < 1, `${y0} → ${y1}`);
  await shot(P, 'phone-preview-playing'); await shot(L, 'laptop-preview-playing');

  // 6. Przejmij prowadzenie, mid-song, with the confirm tap
  await tap(P, '#ss-take'); await sleep(150);
  check('one tap: asks to confirm, nothing sent', (await txt(P, '#ss-take')) === 'Na pewno? Stuknij jeszcze raz' && !takeoverRequests[P.sessionId]);
  await shot(P, 'phone-takeover-armed');
  await sleep(3300);
  check('no second tap: back by itself', (await txt(P, '#ss-take')) === 'Przejmij prowadzenie' && !takeoverRequests[P.sessionId]);
  await sleep(6000); // several lyric lines pass, some wrap
  const y2 = (await box(P, '#ss-take')).y;
  check('the button never moved while lyrics changed', Math.abs(y2 - y1) < 1, `${y1} → ${y2}`);
  await shot(P, 'phone-takeover-reset');
  const before = (await session()).state; const T = Date.now();
  await P.ev(`(()=>{const b=document.getElementById('ss-take'); b.click(); setTimeout(()=>b.click(), 700);})()`);
  await sleep(700 + 3500);
  check('two taps: exactly one request, conductor screen in the same tab', takeoverRequests[P.sessionId] === 1 && /^\/q\/[\w-]+$/.test(await P.ev('location.pathname')) && (await P.leader()));
  check('Kasia no longer conducts', !(await A.leader()));
  const after = await session();
  for (const k of ['isPlaying', 'songId', 'startBeat', 'startedAtServerMs']) check(`song not restarted: ${k}`, after.state[k] === before[k]);
  check('singer: no countdown again', (await S.ev('window.__cd')).filter(([h, t]) => !h && t > T).length === 0);
  { const on = await S.ev('window.__onsets'); const late = on.filter(([, , , t]) => t > T);
    check('singer: words kept coming (slow carol: about one word every 2 s)', late.length >= 2, `${on.length} onsets, ${late.length} after the takeover, last ${on.length ? on[on.length - 1][3] - T : '-'} ms vs takeover; beat state ${JSON.stringify(after.state).slice(0, 200)}; singer line ${await txt(S, '#line-active')}`); }
  await shot(P, 'phone-conducting'); await shot(A, 'old-conductor-after'); await shot(S, 'singer-after-takeover');
  check('laptop: „Teraz prowadzi” follows', /^Teraz prowadzi: /.test(await txt(L, '#ss-take-now')) && !(await txt(L, '#ss-take-now')).includes('Kasia'), await txt(L, '#ss-take-now'));
  await tap(L, '.tab[data-tab="tree"]'); await sleep(600);
  check('laptop: the tree marks the new holder (the root)', (await L.ev(`document.querySelector('#tree-svg .node-group.holder')?.dataset.nodeId`)) === after.holderMemberId, after.holderMemberId);
  await shot(L, 'laptop-tree-after');

  // 7. the phone starts the next carol
  await tap(P, '#btn-open-songbook'); await sleep(500);
  await shot(P, 'phone-songbook');
  await tap(P, '#song-list .song-item:nth-child(3)'); await sleep(900);
  const next = await txt(P, '#stage-song-title');
  check('next carol chosen on the phone', next && next !== sTitle, next);
  if (!(await P.ev(`document.getElementById('play-icon').textContent === '⏸'`))) await tap(P, '#btn-play-pause');
  await sleep(6500);
  check('singer follows the next carol', (await txt(S, '#stage-song-title')) === next && (await S.ev('window.__onsets')).filter(([, , , t]) => t > Date.now() - 4000).length >= 1, await txt(S, '#stage-song-title'));
  await tap(L, '.tab[data-tab="session"]'); await sleep(900);
  check('laptop preview shows the next carol', (await txt(L, '#pv-title')) === next && (await txt(L, '#pv-chip')) === 'gra', await txt(L, '#pv-title'));
  await shot(P, 'phone-next-carol'); await shot(S, 'singer-next-carol'); await shot(L, 'laptop-preview-next-carol');

  // 8. no dead end: Back on the phone returns to /admin, still logged in
  await P.ev('setTimeout(() => history.back(), 50)'); await sleep(2500); // navigate after the evaluate returns (it raced under load)
  check('phone: Back returns to /admin, logged in', (await P.ev('location.pathname')) === '/admin' && (await vis(P, '#dash-view')));
  await shot(P, 'phone-back-in-admin');
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `admin175 walkthrough: ${fails} FAILED` : 'admin175 walkthrough: all OK');
process.exit(fails ? 1 : 0);
