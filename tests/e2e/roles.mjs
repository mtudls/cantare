// Name and roles (0.17.11, team/ROLES.md; owner 16:34): every screen shows the name; an admin device has
// „Admin · Prowadzący · imię”, a conductor „Prowadzący · imię”, a regular singer only the name (not a control).
// SHOTS=team/shots node tests/e2e/roles.mjs  (own container cantare-roles-e2e, port 9341; exit 0 = pass)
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
const NAME = 'cantare-roles-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9341'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9341/json/version')).json(); } catch { await sleep(250); } }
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
const shot = (p, label) => p.shot(`roles-${String(++n).padStart(2, '0')}-${label}`);
const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; };
const bar = (p) => p.ev(`JSON.stringify((()=>{const b=document.getElementById('role-bar'); if(!b||b.hidden||!b.getClientRects().length) return null; return [...b.querySelectorAll('.role-btn')].filter((x)=>!x.hidden && x.getClientRects().length).map((x)=>({role:x.dataset.role,text:x.textContent.trim(),on:x.getAttribute('aria-current')==='true',h:Math.round(x.getBoundingClientRect().height),w:Math.round(x.getBoundingClientRect().width)}))})())`).then(JSON.parse);
const role = (p, r) => p.ev(`document.querySelector('#role-bar [data-role="${r}"]').click()`);
const twoTaps = (p, sel) => p.ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}); b.click(); setTimeout(()=>b.click(), 700);})()`);
const follower = (p) => p.ev(`!document.getElementById('stage-view').hidden && document.getElementById('leader-dock').hidden && !document.getElementById('follower-dock').hidden && document.getElementById('reclaim-dock').hidden`);

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
  const join = async (p, name) => { await p.go('/q/' + rootProfile.qrToken, 800); await p.ev(`document.getElementById('gate-name-input').value=${JSON.stringify(name)}`); await tap(p, '#btn-gate-enter'); await until(() => vis(p, '#stage-view')); };
  const K = await page('conductor'); await join(K, 'Kasia');
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await K.go(ot.path, 2500);
  check('setup: Kasia conducts (not an admin)', await K.leader());
  const S = await page('singer'); await join(S, 'Ola');
  const P = await page('admin-phone'); await join(P, 'Adam');
  const { token } = await (await fetch(srv.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json();
  await P.ev(`localStorage.setItem('cantare_admin_token_v1', ${JSON.stringify(token)})`);
  await P.reload(3000);

  // ---- 1. a regular singer: the name, plain, top-centre; no fields; nothing moved ----
  const who = JSON.parse(await S.ev(`JSON.stringify((()=>{const e=document.querySelector('#stage-view [data-who]'); const r=e.getBoundingClientRect(); const badge=document.querySelector('#stage-view .room-badge').getBoundingClientRect(); const share=document.querySelector('#stage-view [data-share-open]').getBoundingClientRect(); return {text:e.textContent, tag:e.tagName, cx:r.left+r.width/2, y:r.top, left:r.left>=badge.right, right:r.right<=share.left, clickable:!!e.closest('button,a')}})())`));
  check('singer: the name entered at the start, top-centre, between the people count and „Zaproś”', who.text === 'Ola' && who.left && who.right && who.y < 60 && Math.abs(who.cx - 180) < 60, JSON.stringify(who));
  check('singer: it is text, not a control; no role fields', who.clickable === false && (await bar(S)) === null);
  const geo = async (p) => JSON.parse(await p.ev(`JSON.stringify([document.querySelector('.stage-header').getBoundingClientRect().height, document.getElementById('lyric-stage').getBoundingClientRect().top])`));
  const g1 = await geo(S); await S.ev(`document.querySelector('#stage-view [data-who]').style.display='none'`); const g0 = await geo(S); await S.ev(`document.querySelector('#stage-view [data-who]').style.display=''`);
  check('singer: the name does not move the lyrics (header as tall as without it)', JSON.stringify(g0) === JSON.stringify(g1) && g1[0] === 109.75, `${g1} vs ${g0}`);
  await shot(S, 'singer-name');

  // ---- 2. a conductor who is not an admin: „Prowadzący” · name ----
  let b = await bar(K);
  check('conductor: two fields, „Prowadzący” active', b && b.length === 2 && b[0].text === 'Prowadzący' && b[0].on && b[1].text === 'Kasia' && !b[1].on, JSON.stringify(b));
  check('conductor: glove targets (56 px), equal widths, inside the screen', b.every((x) => x.h >= 56) && Math.abs(b[0].w - b[1].w) <= 1 && (await K.ev('document.documentElement.scrollWidth')) <= 360);
  await shot(K, 'conductor-fields');
  await tap(K, '#btn-play-pause'); await sleep(6000);
  const st = (await session()).state;
  const tl = buildSongTimeline(CAROLS.find((c) => c.id === st.songId));
  const bpms = (st.bpm * st.tempoScale) / 60000;
  const onsetAt = (l, w) => st.startedAtServerMs + (tl.flatLines[l].words[w].absStart - st.startBeat) / bpms;
  const worst = (on) => (on.length ? Math.max(...on.map(([l, w, , t]) => Math.abs(t - onsetAt(l, w)))) : NaN);
  const T = Date.now();
  await role(K, 'me'); await sleep(600);
  b = await bar(K);
  check('conductor taps the name: the participant view, name active, no controls', (await follower(K)) && b[1].on && !b[0].on && (await K.ev(`document.getElementById('stage-view').classList.contains('is-follower')`)), JSON.stringify(b));
  await shot(K, 'conductor-as-participant');
  await sleep(5000);
  const now1 = await session();
  check('conducting stays held on the server; the song is not touched', now1.holderConnected && now1.holderMemberId === now1.ownerMemberId && now1.state.isPlaying && now1.state.startedAtServerMs === st.startedAtServerMs);
  check('nothing was sent by the switch', !(await K.ev('window.__sent')).some(([, t]) => t >= T));
  const kOn = (await K.ev('window.__onsets')).filter(([, , , t]) => t > T + 800);
  check('the participant view is synced like any singer (words on the clock)', kOn.length >= 2 && worst(kOn) <= 30, `${kOn.length} onsets, worst ${worst(kOn).toFixed(1)} ms`);
  const sOn = (await S.ev('window.__onsets')).filter(([, , , t]) => t > T - 500);
  check('the regular singer never noticed (±30 ms)', sOn.length >= 2 && worst(sOn) <= 30, `worst ${worst(sOn).toFixed(1)} ms`);
  await role(K, 'conductor'); await sleep(500);
  check('„Prowadzący” brings the controls back', (await K.leader()) && (await bar(K))[0].on);

  // ---- 3. the admin phone: Admin → Prowadzący → name → back ----
  b = await bar(P);
  check('admin phone in the app: „Admin” · „Prowadzący” · „Adam”, the name active', b && b.length === 3 && b.map((x) => x.text).join('|') === 'Admin|Prowadzący|Adam' && b[2].on && !b[0].on && !b[1].on && b.every((x) => x.h >= 56), JSON.stringify(b));
  check('admin phone: no field text is cut off at 360 px', (await P.ev(`[...document.querySelectorAll('#role-bar .role-btn')].every((x) => x.scrollWidth <= x.clientWidth)`)) === true);
  check('admin phone: it is a participant now (no controls)', await follower(P));
  await shot(P, 'admin-phone-participant');
  await role(P, 'admin'); await sleep(2500);
  check('„Admin” opens /admin, already logged in', (await P.ev('location.pathname')) === '/admin' && (await vis(P, '#dash-view')) && !(await vis(P, '#auth-view')));
  const ab = JSON.parse(await P.ev(`JSON.stringify([...document.querySelectorAll('#role-bar .role-btn')].map((x)=>[x.textContent.trim(), x.getAttribute('aria-current')==='true', Math.round(x.getBoundingClientRect().height)]))`));
  check('/admin has the same row, „Admin” active, own name third; no „Wejdź jako Założyciel”', JSON.stringify(ab.map((x) => x[0])) === JSON.stringify(['Admin', 'Prowadzący', 'Adam']) && ab[0][1] && ab.every((x) => x[2] >= 56) && !(await P.ev(`!!document.getElementById('btn-enter-root')`)), JSON.stringify(ab));
  check('/admin: no sideways scroll at 360 px', (await P.ev('document.documentElement.scrollWidth')) <= 360);
  await shot(P, 'admin-phone-admin');
  const holderBefore = (await session()).holderMemberId;
  await role(P, 'conductor'); await sleep(2200);
  check('„Prowadzący” in /admin (not conducting): shows „Przejmij prowadzenie”; nothing is taken over by the tap', (await vis(P, '#ss-take')) && (await P.ev('location.pathname')) === '/admin' && (await session()).holderMemberId === holderBefore && (await K.leader()));
  await shot(P, 'admin-phone-takeover-button');
  // neon's trap (roles NOT OK 0383b59): Admin → name → „Prowadzący” → takeover must land on the controls.
  await role(P, 'me'); await sleep(3500);
  check('the name in /admin (not conducting): the participant view, remembered for this tab', (await P.ev('location.pathname')) !== '/admin' && (await follower(P)) && (await P.ev(`sessionStorage.getItem('cantare_view_singer_v1')`)) === '1');
  await role(P, 'conductor'); await sleep(3500);
  check('„Prowadzący” in the app (not conducting): /admin with „Przejmij prowadzenie”; nothing taken over', (await P.ev('location.pathname')) === '/admin' && (await vis(P, '#ss-take')) && (await session()).holderMemberId === holderBefore && (await K.leader()));
  await twoTaps(P, '#ss-take'); await sleep(5000);
  b = await bar(P);
  check('takeover after the participant view: conductor controls, not the participant view', (await P.leader()) && !(await follower(P)) && (await P.ev(`sessionStorage.getItem('cantare_view_singer_v1')`)) === null);
  check('two taps on „Przejmij prowadzenie”: the admin phone conducts, „Prowadzący” active', (await P.ev('location.pathname')) !== '/admin' && (await P.leader()) && b && b.length === 3 && b[1].on, JSON.stringify(b));
  check('its own account was kept (Adam, not the founder)', b[2].text === 'Adam');
  check('the song went on through the takeover', (await session()).state.isPlaying && (await session()).state.startedAtServerMs === st.startedAtServerMs);
  await shot(P, 'admin-phone-conducting');
  check('Kasia lost conducting: her fields are gone, the name is plain text again', (await bar(K)) === null && (await follower(K)) && (await K.ev(`document.querySelector('#stage-view [data-who]').textContent`)) === 'Kasia' && (await vis(K, '#stage-view [data-who]')));
  await shot(K, 'ex-conductor-singer');
  await role(P, 'me'); await sleep(600);
  check('admin taps the name: participant view, still the holder on the server', (await follower(P)) && (await bar(P))[2].on && (await session()).holderConnected);
  await role(P, 'conductor'); await sleep(500);
  check('back to the controls', await P.leader());
  await role(P, 'admin'); await sleep(2500);
  check('to /admin again', (await P.ev('location.pathname')) === '/admin' && (await vis(P, '#dash-view')));
  await role(P, 'conductor'); await sleep(3500);
  check('„Prowadzący” in /admin on the device whose account conducts: straight to its controls', (await P.ev('location.pathname')) !== '/admin' && (await P.leader()), await P.ev('location.pathname'));
  await role(P, 'admin'); await sleep(2500);
  await role(P, 'me'); await sleep(3500);
  check('the name in /admin: the participant view', (await P.ev('location.pathname')) !== '/admin' && (await follower(P)) && (await bar(P))[2].on);
  check('the song still plays for everyone', (await session()).state.isPlaying && (await session()).state.startedAtServerMs === st.startedAtServerMs);
  const sAll = (await S.ev('window.__onsets')).filter(([, , , t]) => t > T);
  check('the singer’s words stayed on time through every switch (±30 ms)', sAll.length >= 6 && worst(sAll) <= 30, `${sAll.length} onsets, worst ${worst(sAll).toFixed(1)} ms`);

  // opus's trap (roles NOT OK 1d8f114): conducting given over the live connection (admin picks the device in the tree).
  const adamId = (await session()).holderMemberId;
  const assign = (memberId) => fetch(srv.base + '/api/admin/assign-conductor', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId }) });
  await assign(holderBefore); await sleep(1500);
  check('tree pick gives conducting to Kasia: her controls; the admin phone is a participant', (await K.leader()) && (await follower(P)) && (await session()).holderMemberId === holderBefore);
  await role(P, 'me'); await sleep(500);
  check('admin phone (not conducting) taps its name: participant view remembered', (await P.ev(`sessionStorage.getItem('cantare_view_singer_v1')`)) === '1' && (await follower(P)));
  await assign(adamId); await sleep(1500);
  b = await bar(P);
  check('tree pick gives conducting to the admin phone in the participant view: controls shown, „Prowadzący” active', (await session()).holderMemberId === adamId && (await P.leader()) && !(await follower(P)) && b[1].on && (await P.ev(`sessionStorage.getItem('cantare_view_singer_v1')`)) === null, JSON.stringify(b));
  await role(P, 'me'); await sleep(500);
  await P.reload(3000);
  check('a holder who chose the participant view keeps it across a reload', (await follower(P)) && (await bar(P))[2].on && (await session()).holderConnected);

  // ---- 4. the Gospel screen: the name is there too ----
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end' }) });
  check('not active: the singer is on the Gospel screen', await until(() => S.ev(`document.getElementById('wait-view').classList.contains('gospel-on')`), 12000));
  const gw = JSON.parse(await S.ev(`JSON.stringify((()=>{const e=document.querySelector('#wait-view [data-who]'); const r=e.getBoundingClientRect(); return {text:e.textContent, cx:r.left+r.width/2, y:r.top, vis:e.getClientRects().length>0}})())`));
  check('Gospel screen: the name top-centre', gw.vis && gw.text === 'Ola' && gw.y < 60 && Math.abs(gw.cx - 180) < 60, JSON.stringify(gw));
  check('Gospel screen: still no controls but „Zaproś” and the line „Kolędowanie domowe”', (await S.ev(`[...document.querySelectorAll('#wait-view button, #wait-view a')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-label') || e.textContent.trim()).join('|')`)) === 'Zaproś|Kolędowanie domowe', await S.ev(`[...document.querySelectorAll('#wait-view button, #wait-view a')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join('|')`));
  await shot(S, 'gospel-name');
  check('admin in the participant view sees the Gospel too, with the fields', (await until(() => P.ev(`document.getElementById('wait-view').classList.contains('gospel-on')`), 8000)) && (await bar(P)).length === 3);
  await shot(P, 'admin-phone-gospel');
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `roles e2e: ${fails} FAILED` : 'roles e2e: all OK');
process.exit(fails ? 1 : 0);
