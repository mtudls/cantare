// Kolędowanie domowe (0.18.0, team/LEAD.md; owner 12 Dec): any member starts their own beside the shared one; people
// get in only through „Zaproś” (QR on request, or „Wyślij zaproszenie”); two-tap hand-over; „Poproś o prowadzenie”
// with the leader's consent; ending returns everyone to the shared kolędowanie. 360×640, a small slow phone, a laptop.
// SHOTS=team/shots node tests/e2e/home.mjs  (own container cantare-home-e2e, port 9342; exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { decodeQrSvg } from '../qr-decode.js';

const OUT = process.env.SHOTS || fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'smoke-key';
const H = { 'x-admin-key': KEY };
const JSONH = { ...H, 'Content-Type': 'application/json' };
const PIN = '7310-smoke'; // a test value for this throwaway server only
const srv = await startServer({ ADMIN_KEY: KEY, ADMIN_PIN: PIN, HOME_ASK_GAP_MS: '1', CANTARE_ENABLE_CUE: '1' });
const NAME = 'cantare-home-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9342'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9342/json/version')).json(); } catch { await sleep(250); } }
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
const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; };
const bar = (p) => p.ev(`JSON.stringify((()=>{const b=document.getElementById('role-bar'); if(!b||b.hidden||!b.getClientRects().length) return null; return [...b.querySelectorAll('.role-btn')].filter((x)=>!x.hidden && x.getClientRects().length).map((x)=>({role:x.dataset.role,text:x.textContent.trim(),on:x.getAttribute('aria-current')==='true',h:Math.round(x.getBoundingClientRect().height),w:Math.round(x.getBoundingClientRect().width)}))})())`).then(JSON.parse);
const shot = (p, label) => p.shot(`home-${String(++n).padStart(2, '0')}-${label}`);
const toast = (p) => p.ev(`(document.querySelector('.toast:not([hidden])')||{}).textContent||''`);
const follower = (p) => p.ev(`!document.getElementById('stage-view').hidden && document.getElementById('leader-dock').hidden && !document.getElementById('follower-dock').hidden`);
const LINE = '#follower-dock [data-home-open]';
const lineText = (p, sel = LINE) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); return e && !e.hidden && e.getClientRects().length ? e.textContent.trim() : null})()`);
const sheetText = (p, id) => p.ev(`document.querySelector('#${id} .modal-sheet').innerText.replace(/\\s+/g,' ').trim()`);
const title = (p) => p.ev(`(document.getElementById('stage-song-title-plain')||{}).textContent||document.getElementById('stage-song-title').textContent`);
const JARGON = /\blink|\bkod(?!\s+QR)|sesj|pok[oó]j|token|serwer/i;
const homes = async () => (await (await fetch(srv.base + '/api/admin/home/end', { method: 'POST', headers: JSONH, body: '{}' })).json()).homes;
const live = async () => (await (await fetch(srv.base + '/api/admin/session', { headers: H })).json());

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
  const join = async (p, name, qr = rootProfile.qrToken) => { await p.go('/q/' + qr, 800); await until(() => vis(p, '#gate-name-input')); await p.ev(`document.getElementById('gate-name-input').value=${JSON.stringify(name)}`); await tap(p, '#btn-gate-enter'); await until(() => vis(p, '#stage-view')); };
  const A = await page('ala'); await join(A, 'Ala');
  const O = await page('ola'); await join(O, 'Ola');
  const J = await page('jan'); await join(J, 'Jan');
  await sleep(1500);
  const live0 = await live();

  // ---- 1. the entry: one line of text between carols; it floats, so the lyrics do not move ----
  check('singer between carols: one line „Kolędowanie domowe” above the footer', (await lineText(A)) === 'Kolędowanie domowe');
  const lb = await box(A, LINE);
  check('the line: a 56 px target, inside the 360 px screen', lb.h >= 56 && lb.x >= 0 && lb.r <= 360 && (await A.ev('document.documentElement.scrollWidth')) <= 360, JSON.stringify(lb));
  const lyricY = async (p) => (await box(p, '#lyric-stack')).y;
  const y0 = await lyricY(A);
  await A.ev(`document.querySelector(${JSON.stringify(LINE)}).hidden = true`); const y1 = await lyricY(A);
  await A.ev(`document.querySelector(${JSON.stringify(LINE)}).hidden = false`);
  check('the line is out of the layout: lyrics at the same height with and without it', y0 === y1, `${y0} vs ${y1}`);
  await shot(A, 'singer-line');
  await mouse(A, lb.x + lb.w / 2, lb.y + lb.h / 2); await sleep(400);
  let st = await sheetText(A, 'home-modal');
  check('tap 1: the sheet says what it is and offers „Zacznij kolędowanie domowe”', (await vis(A, '#home-modal')) && /^Kolędowanie domowe/.test(st) && /Ty prowadzisz/.test(st) && (await vis(A, '#btn-home-start')) && !(await vis(A, '#btn-home-ask')) && !(await vis(A, '#btn-home-end')), st);
  check('no jargon and no code to type in the sheet', !JARGON.test(st) && (await A.ev(`document.querySelectorAll('#home-modal input').length`)) === 0, st);
  check('the sheet fits the screen; the button is a 56 px target', (await box(A, '#home-modal .modal-sheet')).b <= 640 && (await box(A, '#btn-home-start')).h >= 56);
  await shot(A, 'sheet-start');

  // ---- 2. start: tap 2; conductor controls; the shared kolędowanie hears nothing ----
  await tap(A, '#btn-home-start'); await sleep(1200);
  let b = await bar(A);
  check('tap 2: Ala conducts her own (controls, „Prowadzący · Ala”)', (await A.leader()) && b && b.length === 2 && b[0].text === 'Prowadzący' && b[0].on && b[1].text === 'Ala', JSON.stringify(b));
  check('she is told, in one line that is not cut off', (await toast(A)) === 'Prowadzisz kolędowanie domowe' && (await A.ev(`(()=>{const e=document.querySelector('.toast'); return e.scrollWidth <= e.clientWidth})()`)), await toast(A));
  check('people count: only her', (await A.ev(`document.getElementById('participant-count').textContent`)) === '1');
  check('the others stay in the shared kolędowanie', (await follower(O)) && (await follower(J)) && (await lineText(O)) === 'Kolędowanie domowe');
  check('/admin sees one kolędowanie domowe led by Ala', JSON.stringify((await homes()).map((h) => [h.leaderName, h.people])) === '[["Ala",1]]');
  await shot(A, 'leader-started');

  // ---- 3. „Zaproś”: one tap away; „Wyślij zaproszenie” first, the QR code on request ----
  await tap(A, '#stage-view [data-share-open]'); await sleep(400);
  st = await sheetText(A, 'share-modal');
  check('„Zaproś” (one tap): „Wyślij zaproszenie” and „Pokaż kod QR”; it says where it invites to', /^Zaproś/.test(st) && /Zapraszasz do kolędowania domowego\./.test(st) && st.indexOf('Wyślij zaproszenie') < st.indexOf('Pokaż kod QR') && st.indexOf('Wyślij zaproszenie') > 0, st);
  check('the QR code is not shown until asked for', !(await vis(A, '#share-qr-box')) && !(await A.ev(`!!document.querySelector('#share-qr-box svg')`)));
  check('both buttons are 56 px targets, full width', (await box(A, '#btn-share-send')).h >= 56 && (await box(A, '#btn-share-qr')).h >= 56 && (await box(A, '#btn-share-send')).w >= 250);
  await shot(A, 'zapros-two-buttons');
  await tap(A, '#btn-share-send'); await sleep(200);
  const shared = await A.ev('window.__shared');
  const alaQr = (await A.ev(`document.getElementById('share-qr-box').dataset.url`));
  check('„Wyślij zaproszenie” hands the phone her personal invite with a plain sentence', shared.length === 1 && shared[0].url === alaQr && shared[0].text === 'Zapraszam na kolędowanie domowe.' && new RegExp('^' + srv.base + '/q/[\\w-]{8,}$').test(alaQr), JSON.stringify(shared).replace(/\/q\/[\w-]+/g, '/q/…'));
  await tap(A, '#btn-share-qr'); await sleep(900);
  const svg = await A.ev(`document.querySelector('#share-qr-box svg')?.outerHTML || ''`);
  let decoded = ''; try { decoded = decodeQrSvg(svg); } catch (e) { decoded = 'ERR ' + e.message; }
  const qrb = await box(A, '#share-qr-box');
  st = await sheetText(A, 'share-modal');
  check('„Pokaż kod QR”: a big QR code that decodes to the same invite, with „Zeskanuj aparatem telefonu”', decoded === alaQr && qrb.w >= 240 && /Zeskanuj aparatem telefonu/.test(st) && !(await vis(A, '#btn-share-qr')), `${Math.round(qrb.w)} px`);
  check('the sheet with the QR code still fits the screen', (await box(A, '#share-modal .modal-sheet')).b <= 640, String((await box(A, '#share-modal .modal-sheet')).b));
  await shot(A, 'zapros-qr');
  await tap(A, '#btn-close-share');
  // in the shared kolędowanie the same sheet, without the home sentence
  await tap(J, '#stage-view [data-share-open]'); await sleep(400);
  st = await sheetText(J, 'share-modal');
  check('shared kolędowanie: the same two buttons, QR on request, no home sentence', /Wyślij zaproszenie/.test(st) && /Pokaż kod QR/.test(st) && !/domowego/.test(st) && !(await vis(J, '#share-qr-box')), st);
  await tap(J, '#btn-close-share');

  // ---- 4. an installed member opens the invite: the same account, no name form, in Ala's kolędowanie domowe ----
  const olaId = await O.ev(`localStorage.getItem('cantare_member_id_v1')`);
  const olaToken = await O.ev(`localStorage.getItem('carmen_member_token_v1') || ''`);
  await O.go(alaQr.replace(srv.base, ''), 2500);
  await until(() => lineText(O).then((x) => /prowadzi Ala/.test(x || '')));
  check('Ola opens Ala’s invite: no gate, no name form, straight to the singing screen', (await follower(O)) && !(await vis(O, '#gate-view')));
  check('she is the same person (same account, same name)', (await O.ev(`localStorage.getItem('cantare_member_id_v1')`)) === olaId && (await O.ev(`localStorage.getItem('carmen_member_token_v1') || ''`)) === olaToken && (await O.ev(`document.querySelector('#stage-view [data-who]').textContent`)) === 'Ola');
  check('her line says where she is: „Kolędowanie domowe · prowadzi Ala”', (await lineText(O)) === 'Kolędowanie domowe · prowadzi Ala');
  check('her address is her own invite again, not Ala’s', (await O.ev('location.pathname')) !== new URL(alaQr).pathname && /^\/q\//.test(await O.ev('location.pathname')));
  check('both see 2 people', (await A.ev(`document.getElementById('participant-count').textContent`)) === '2' && (await O.ev(`document.getElementById('participant-count').textContent`)) === '2');
  await shot(O, 'member-joined');
  await O.reload(2500);
  check('a reload (her own address) keeps her there and asks nothing', (await lineText(O)) === 'Kolędowanie domowe · prowadzi Ala' && (await follower(O)));

  // ---- 5. a participant's „Zaproś” invites into the same one: a newcomer through OLA's invite ----
  await tap(O, '#stage-view [data-share-open]'); await sleep(300);
  const olaQr = await O.ev(`document.getElementById('share-qr-box').dataset.url`);
  check('a participant’s „Zaproś” says it invites to the kolędowanie domowe', /Zapraszasz do kolędowania domowego\./.test(await sheetText(O, 'share-modal')));
  await tap(O, '#btn-close-share');
  const N = await page('nela'); await join(N, 'Nela', olaQr.replace(srv.base + '/q/', ''));
  await until(() => lineText(N).then((x) => /prowadzi Ala/.test(x || '')));
  check('Nela (new) scans Ola’s code: name form once, then in Ala’s kolędowanie domowe', (await follower(N)) && (await lineText(N)) === 'Kolędowanie domowe · prowadzi Ala');
  check('3 people in it; the shared one still shows its own count', (await A.ev(`document.getElementById('participant-count').textContent`)) === '3');

  // ---- 6. a carol in the home: everyone in it together; the shared kolędowanie silent ----
  const jTitle0 = await title(J);
  await tap(A, '#btn-play-pause'); await sleep(9000);
  const on = async (p) => new Map((await p.ev('window.__onsets')).map(([l, w, , t]) => [`${l}:${w}`, t]));
  const [oa, oo, onn] = [await on(A), await on(O), await on(N)];
  const common = [...oo.keys()].filter((k) => onn.has(k) && oa.has(k));
  const spread = Math.max(...common.map((k) => Math.max(oa.get(k), oo.get(k), onn.get(k)) - Math.min(oa.get(k), oo.get(k), onn.get(k))));
  check('words light on all three phones together (±30 ms)', common.length >= 2 && spread <= 30, `${common.length} words, spread ${spread.toFixed(1)} ms`);
  check('3-2-1 before the first word, as in the shared kolędowanie', (await O.ev('window.__cd.length')) >= 2);
  check('the shared kolędowanie heard nothing (no word, same state)', (await J.ev('window.__onsets.length')) === 0 && (await title(J)) === jTitle0 && JSON.stringify((await live()).state) === JSON.stringify(live0.state));
  check('mid-carol the line is gone for singers (nothing to tap while singing)', (await lineText(O)) === null && (await lineText(N)) === null);
  await shot(O, 'singer-mid-carol');
  await tap(A, '#btn-play-pause'); await sleep(800);
  check('between carols it is back', (await lineText(O)) === 'Kolędowanie domowe · prowadzi Ala');

  // ---- 7. „Poproś o prowadzenie”: the leader decides ----
  await tap(O, LINE); await sleep(300);
  st = await sheetText(O, 'home-modal');
  check('a singer’s sheet: who leads, „Poproś o prowadzenie”, „Wróć do wspólnego kolędowania”', /Prowadzi Ala\./.test(st) && (await vis(O, '#btn-home-ask')) && (await vis(O, '#btn-home-leave')) && !(await vis(O, '#btn-home-start')) && !(await vis(O, '#btn-home-end')) && !JARGON.test(st), st);
  await shot(O, 'sheet-singer');
  await tap(O, '#btn-home-ask'); await sleep(600);
  check('Ola is told to wait for consent; she does not get the controls', (await toast(O)) === 'Prośba wysłana do prowadzącego' && (await follower(O)));
  const askText = await A.ev(`document.getElementById('home-ask-text').textContent`);
  const yes = await box(A, '#btn-home-ask-yes'); const no = await box(A, '#btn-home-ask-no'); const askBar = await box(A, '#home-ask-bar');
  check('Ala sees „Ola prosi o prowadzenie” with „Przekaż” / „Nie teraz” (56 px), inside the screen', (await vis(A, '#home-ask-bar')) && askText === 'Ola prosi o prowadzenie' && yes.h >= 56 && no.h >= 56 && askBar.x >= 0 && askBar.r <= 360, askText);
  check('the bar does not cover her play button', askBar.b < (await box(A, '#btn-play-pause')).y);
  await shot(A, 'leader-asked');
  await tap(A, '#btn-home-ask-no'); await sleep(600);
  check('„Nie teraz”: nothing changes; Ola is told', (await A.leader()) && (await follower(O)) && (await toast(O)) === 'Prowadzący odpowiada: nie teraz' && !(await vis(A, '#home-ask-bar')));
  await tap(O, LINE); await sleep(300); await tap(O, '#btn-home-ask'); await sleep(600);
  await tap(A, '#btn-home-ask-yes'); await sleep(1200);
  b = await bar(O);
  check('„Przekaż” (one tap): Ola conducts, Ala sings; both are told', (await O.leader()) && (await follower(A)) && b && b[0].text === 'Prowadzący' && b[0].on && (await bar(A)) === null && /Prowadzisz/.test(await toast(O)) && /Prowadzenie przekazane/.test(await toast(A)), `${await toast(O)} | ${await toast(A)}`);
  check('everyone’s line names the new leader', (await lineText(A)) === 'Kolędowanie domowe · prowadzi Ola' && (await lineText(N)) === 'Kolędowanie domowe · prowadzi Ola');
  check('/admin: led by Ola now', (await homes())[0].leaderName === 'Ola');

  // ---- 8. handing over in two taps ----
  check('the leader has „Przekaż” in her dock', await vis(O, '#btn-handoff'));
  await tap(O, '#btn-handoff'); await sleep(700);
  const people = JSON.parse(await O.ev(`JSON.stringify([...document.querySelectorAll('#home-people .home-person')].map((x)=>[x.textContent, Math.round(x.getBoundingClientRect().height)]))`));
  check('tap 1: the people here by name (not herself), each a 56 px target', JSON.stringify(people.map((x) => x[0]).sort()) === '["Ala","Nela"]' && people.every((x) => x[1] >= 56) && !(await vis(O, '#handoff-modal')), JSON.stringify(people));
  await shot(O, 'sheet-leader');
  await O.ev(`[...document.querySelectorAll('#home-people .home-person')].find((x)=>x.textContent==='Ala').click()`); await sleep(1200);
  check('tap 2: Ala conducts again; the sheet is closed', (await A.leader()) && (await follower(O)) && !(await vis(O, '#home-modal')));

  // ---- 9. the shared kolędowanie's tools leave people in a home alone ----
  const pick = await fetch(srv.base + '/api/admin/assign-conductor', { method: 'POST', headers: JSONH, body: JSON.stringify({ memberId: olaId }) });
  const pickBody = await pick.json();
  check('admin tree pick of someone in a home: refused with a plain line; she keeps singing', pick.status === 409 && pickBody.message === 'Ola jest teraz w kolędowaniu domowym.' && (await follower(O)) && !(await live()).holderConnected, JSON.stringify(pickBody));

  // ---- 10. a singer returns by herself ----
  await tap(N, LINE); await sleep(300); await tap(N, '#btn-home-leave'); await sleep(1200);
  check('Nela taps „Wróć do wspólnego kolędowania”: back in the shared one, the line offers a new start', (await follower(N)) && (await lineText(N)) === 'Kolędowanie domowe' && (await A.ev(`document.getElementById('participant-count').textContent`)) === '2');

  // ---- 11. the leader ends it: two taps on „Zakończ”; everyone returns, told once ----
  await tap(A, '#btn-handoff'); await sleep(500);
  await tap(A, '#btn-home-end'); await sleep(300);
  check('„Zakończ kolędowanie domowe” asks once more', (await txt(A, '#btn-home-end')) === 'Na pewno? Stuknij jeszcze raz' && (await A.leader()) && (await homes()).length === 1);
  await shot(A, 'end-confirm');
  await tap(A, '#btn-home-end'); await sleep(1500);
  check('ended: Ola is told and is in the shared kolędowanie', (await toast(O)) === 'Ala kończy kolędowanie domowe' && (await follower(O)) && (await lineText(O)) === 'Kolędowanie domowe', await toast(O));
  check('Ala too: no controls, no role row, the plain line', (await follower(A)) && (await bar(A)) === null && (await lineText(A)) === 'Kolędowanie domowe' && /zakończone/.test(await toast(A)));
  check('/admin: none left; the shared state was never touched', (await homes()).length === 0 && JSON.stringify((await live()).state) === JSON.stringify(live0.state));
  await shot(O, 'back-in-shared');

  // ---- 12. before the shared kolędowanie is active (Gospel screen): the line is there and starting works ----
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: JSONH, body: JSON.stringify({ action: 'end' }) });
  check('shared not active: Jan is on the Gospel screen', await until(() => J.ev(`document.getElementById('wait-view').classList.contains('gospel-on')`), 12000));
  const WL = '#wait-view [data-home-open]';
  const wl = await box(J, WL);
  check('Gospel screen: the line „Kolędowanie domowe”, a 56 px target on screen', (await lineText(J, WL)) === 'Kolędowanie domowe' && wl.h >= 56 && wl.b <= 640 && wl.x >= 0 && wl.r <= 360, JSON.stringify(wl));
  await shot(J, 'gospel-line');
  await tap(J, WL); await sleep(300); await tap(J, '#btn-home-start');
  check('Jan starts one from there: the singing screen with controls', await until(() => J.leader(), 6000));
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: JSONH, body: JSON.stringify({ action: 'activate' }) }); await sleep(5000);
  const dl = await box(J, '#leader-dock [data-home-open]');
  check('the shared schedule switching does not move him; he is still in his own', (await J.leader()) && (await homes()).length === 1 && (await homes())[0].leaderName === 'Jan');
  check('conductor dock: „Kolędowanie domowe” beside the mode switch, inside 360 px, not over the lyrics', (await lineText(J, '#leader-dock [data-home-open]')) === 'Kolędowanie domowe' && dl.r <= 360 && dl.h >= 46 && dl.y >= (await box(J, '#leader-dock')).y && (await J.ev('document.documentElement.scrollWidth')) <= 360, JSON.stringify(dl));
  await tap(J, '#leader-dock [data-home-open]'); await sleep(500);
  check('it opens the leader’s sheet („Przekaż prowadzenie”, „Zakończ kolędowanie domowe”)', (await vis(J, '#btn-home-end')) && /Nikogo tu jeszcze nie ma/.test(await sheetText(J, 'home-modal')));
  await tap(J, '#btn-close-home');
  await shot(J, 'leader-line');

  // ---- 13. a small slow phone (320×568, CPU ×6) joins and follows ----
  const P = await page('old', { width: 320, height: 568 });
  await send('Emulation.setCPUThrottlingRate', { rate: 6 }, P.sessionId);
  await tap(J, '#stage-view [data-share-open]'); await sleep(300);
  const janQr = await J.ev(`document.getElementById('share-qr-box').dataset.url`);
  await tap(J, '#btn-close-share');
  await join(P, 'Babcia', janQr.replace(srv.base + '/q/', ''));
  await until(() => lineText(P).then((x) => /prowadzi Jan/.test(x || '')), 15000);
  const pl = await box(P, LINE);
  check('old phone: in Jan’s kolędowanie domowe; the line fits 320 px and is a 56 px target', (await lineText(P)) === 'Kolędowanie domowe · prowadzi Jan' && pl.h >= 56 && pl.x >= 0 && pl.r <= 320 && (await P.ev('document.documentElement.scrollWidth')) <= 320, JSON.stringify(pl));
  await tap(P, LINE); await sleep(800);
  check('old phone: the sheet fits 568 px', (await vis(P, '#btn-home-ask')) && (await box(P, '#home-modal .modal-sheet')).b <= 568 && (await box(P, '#home-modal .modal-sheet')).r <= 320);
  await shot(P, 'old-phone-sheet');
  await tap(P, '#btn-close-home');
  await tap(P, '#stage-view [data-share-open]'); await sleep(500); await tap(P, '#btn-share-qr'); await sleep(2500);
  const cap = await box(P, '#share-qr-wrap .share-sub'); const sheetP = await box(P, '#share-modal .modal-sheet');
  check('old phone: „Zaproś” with the QR code fits 568 px, caption in view, nothing to scroll', (await P.ev(`!!document.querySelector('#share-qr-box svg')`)) && sheetP.b <= 568 && cap.b <= sheetP.b - 8 && (await P.ev(`(()=>{const e=document.querySelector('#share-modal .modal-sheet'); return e.scrollHeight <= e.clientHeight + 1})()`)) && (await box(P, '#share-qr-box')).w >= 200, `sheet ${sheetP.b}, caption ${cap.b}, qr ${(await box(P, '#share-qr-box')).w}`);
  await shot(P, 'old-phone-qr');
  await tap(P, '#btn-close-share');
  await tap(J, '#btn-play-pause'); await sleep(11000);
  const [oj, op] = [await on(J), await on(P)];
  const both = [...op.keys()].filter((k) => oj.has(k));
  const gap = Math.max(...both.map((k) => Math.abs(oj.get(k) - op.get(k))));
  check('old phone sings with the leader (±60 ms at CPU ×6)', both.length >= 2 && gap <= 60, `${both.length} words, worst ${gap.toFixed(1)} ms`);
  await tap(J, '#btn-play-pause'); await sleep(500);

  // ---- 13b. /admin on a phone: the list, „Zakończ” with a second tap; the people are returned and told ----
  const AD = await page('admin');
  const { token } = await (await fetch(srv.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json();
  await AD.go('/admin', 600);
  await AD.ev(`localStorage.setItem('cantare_admin_token_v1', ${JSON.stringify(token)})`);
  await AD.reload(2500);
  await AD.ev(`document.querySelector('.tab[data-tab="session"]').click()`); await sleep(1500);
  await AD.ev(`document.getElementById('ss-homes').scrollIntoView({block:'center'})`); await sleep(300);
  const rowText = await AD.ev(`(document.querySelector('#ss-homes .ss-home-text')||{}).textContent||''`);
  check('admin: card „Kolędowania domowe” with „Prowadzi Jan · osób: 2 · <kolęda>”', (await txt(AD, '#ss-homes h3')) === 'Kolędowania domowe' && /^Prowadzi Jan · osób: 2 · \S/.test(rowText) && !JARGON.test(rowText), rowText);
  const eb = await box(AD, '#ss-homes .ss-home-end');
  check('admin: „Zakończ” is a 56 px target inside 360 px; the page does not scroll sideways', eb.h >= 56 && eb.r <= 360 && (await AD.ev('document.documentElement.scrollWidth')) <= 360, JSON.stringify(eb));
  await shot(AD, 'admin-list');
  await tap(AD, '#ss-homes .ss-home-end'); await sleep(500);
  check('admin: the first tap only asks („Na pewno? …”)', /Na pewno/.test(await txt(AD, '#ss-homes .ss-home-end')) && (await homes()).length === 1, await txt(AD, '#ss-homes .ss-home-end'));
  await tap(AD, '#ss-homes .ss-home-end'); await sleep(1500);
  check('admin: the second tap ends it; the card is gone', (await homes()).length === 0 && !(await vis(AD, '#ss-homes')));
  check('Jan and the old phone are back in the shared kolędowanie and told why', (await follower(J)) && (await follower(P)) && (await lineText(P)) === 'Kolędowanie domowe' && (await toast(J)) === 'Kolędowanie domowe się zakończyło', await toast(J));
  await tap(J, LINE); await sleep(300); await tap(J, '#btn-home-start'); await sleep(1200);
  check('admin: a new one appears in the list without a reload', (await J.leader()) && /^Prowadzi Jan · osób: 1/.test(await AD.ev(`(document.querySelector('#ss-homes .ss-home-text')||{}).textContent||''`)));

  // ---- 14. a laptop ----
  const D = await page('laptop', { width: 1280, height: 800, mobile: false }); await join(D, 'Laptop');
  await until(() => lineText(D).then((x) => x === 'Kolędowanie domowe'));
  await tap(D, LINE); await sleep(300);
  check('laptop: the line and the sheet work', (await vis(D, '#btn-home-start')) && (await box(D, '#home-modal .modal-sheet')).b <= 800);
  await shot(D, 'laptop-sheet');

  await tap(D, '#btn-close-home');

  // ---- 15. review of 3932521 ----
  // (neon 1) the leader's second device: the leader's sheet, never „Poproś” or a one-tap „Wróć” that ends it for all
  const [janId, janTok] = [await J.ev(`localStorage.getItem('cantare_member_id_v1')`), await J.ev(`localStorage.getItem('carmen_member_token_v1')`)];
  const J2 = await page('jan2');
  await J2.go('/', 600);
  await J2.ev(`localStorage.setItem('cantare_member_id_v1', ${JSON.stringify(janId)}); localStorage.setItem('carmen_member_token_v1', ${JSON.stringify(janTok)})`);
  await J2.reload(3000);
  await until(() => lineText(J2).then((x) => /prowadzisz/.test(x || '')));
  check('Jan’s second device: no controls here, the line says he leads', (await follower(J2)) && (await lineText(J2)) === 'Kolędowanie domowe · prowadzisz' && (await J.leader()));
  await tap(J2, LINE); await sleep(600);
  check('its sheet is the leader’s: no „Poproś o prowadzenie”, no one-tap „Wróć”; „Zakończ” is there', (await vis(J2, '#btn-home-end')) && !(await vis(J2, '#btn-home-ask')) && !(await vis(J2, '#btn-home-leave')) && !(await vis(J2, '#btn-home-start')), await sheetText(J2, 'home-modal'));
  await shot(J2, 'second-device-sheet');
  // (note) a bounced touch is not the second tap: two clicks in the same instant only arm the button
  await J2.ev(`(()=>{const b=document.getElementById('btn-home-end'); b.click(); b.click();})()`); await sleep(600);
  check('two taps within 300 ms do not end it; the button asks once more', (await homes()).length === 1 && (await txt(J2, '#btn-home-end')) === 'Na pewno? Stuknij jeszcze raz' && (await J.leader()));
  await tap(J2, '#btn-close-home');

  // (opus 1) the shared conductor: the dock line is offered between carols only (a pause mid-song is mid-carol)
  const lapId = await D.ev(`localStorage.getItem('cantare_member_id_v1')`);
  await fetch(srv.base + '/api/admin/assign-conductor', { method: 'POST', headers: JSONH, body: JSON.stringify({ memberId: lapId }) });
  check('the laptop conducts the shared kolędowanie', await until(() => D.leader(), 6000));
  const DOCK = '#leader-dock [data-home-open]';
  check('between carols its dock offers „Kolędowanie domowe”', await until(() => lineText(D, DOCK).then((x) => x === 'Kolędowanie domowe'), 4000));
  await tap(D, '#btn-play-pause'); await sleep(9000);
  check('while the carol plays: not offered', (await lineText(D, DOCK)) === null);
  await tap(D, '#btn-play-pause'); await sleep(800);
  const paused = (await live()).state;
  check('paused mid-song: still not offered', !paused.isPlaying && paused.startBeat > 0 && (await lineText(D, DOCK)) === null, JSON.stringify([paused.isPlaying, paused.startBeat]));
  await shot(D, 'shared-conductor-mid-carol');

  // (neon 2) the shared kolędowanie switches to Orszak, then the kolędowanie domowe ends: nothing of it stays behind
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: JSONH, body: JSON.stringify({ syncMode: 'cue', leadMs: 3500 }) }); await sleep(1500);
  check('Orszak for the shared one: Jan’s kolędowanie domowe goes on', (await live()).schedule.syncMode === 'cue' && (await J.leader()) && (await homes()).length === 1, JSON.stringify((await live()).schedule));
  await fetch(srv.base + '/api/admin/home/end', { method: 'POST', headers: JSONH, body: JSON.stringify({ code: (await homes())[0].code }) }); await sleep(4000);
  check('ended: Jan is a singer of the shared one, no leftover line', (await homes()).length === 0 && (await follower(J)) && (await lineText(J)) === null && (await bar(J)) === null, JSON.stringify([(await homes()).length, await follower(J), await lineText(J), await bar(J), await J.leader(), await toast(J), await vis(J, '#wait-view')]));
  await tap(J, '#stage-view [data-share-open]'); await sleep(400);
  st = await sheetText(J, 'share-modal');
  check('his „Zaproś” no longer says „kolędowania domowego”', /Wyślij zaproszenie/.test(st) && !/domowego/.test(st), st);
  await tap(J, '#btn-close-share');
  await shot(J, 'after-end-in-orszak');

  check('no JS errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  fails += 1; console.log('FAIL exception', e.stack || e.message);
} finally {
  console.log('screenshots:', OUT);
  ws.close(); try { execSync(`docker rm -f ${NAME}`); } catch {}
  await srv.stop();
  console.log(fails ? `home e2e: ${fails} FAILED` : 'home e2e: all OK');
  process.exit(fails ? 1 : 0);
}
