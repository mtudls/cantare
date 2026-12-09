// ADMIN 0.17.5 (team/ADMIN-0175.md §1, §2, §4 + owner 13:08 confirm): /admin Kolędowanie on a phone (360×640) and a
// laptop (1280×800), an old conductor and a singer. Checks: Podgląd vs the singer (±50 ms per word), CPU at 6×,
// placement and glove sizes at 360, the confirm tap (one tap = no request, <300 ms ignored, 3 s reset, two taps =
// exactly one request), the takeover from the phone mid-song (singer unbroken, identity rule), a reload keeps it.
// Run ONE at a time: node tests/e2e/admin-takeover.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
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
const take = (p) => p.ev(`(()=>{const b=document.getElementById('ss-take'); return {text:b.textContent, confirm:b.classList.contains('confirm'), disabled:b.disabled, h:b.getBoundingClientRect().height}})()`);

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();

  const A = await page('old-conductor');
  await A.go('/q/' + rootProfile.qrToken, 800);
  await A.ev(`document.getElementById('gate-name-input').value='Kasia'`);
  await A.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(2000);
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await A.go(ot.path, 2500);
  check('old phone conducts', await A.leader());
  const S = await page('singer');
  await S.go('/q/' + rootProfile.qrToken, 800);
  await S.ev(`document.getElementById('gate-name-input').value='Ola'`);
  await S.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(2000);

  const P = await page('admin-phone');
  await adminPage(P);
  const L = await page('admin-laptop', { width: 1280, height: 800, mobile: false });
  await adminPage(L);

  // placement and sizes at 360×640 (§4)
  const lay = JSON.parse(await P.ev(`JSON.stringify((()=>{const r=(id)=>document.getElementById(id).getBoundingClientRect(); return {pv:r('ss-preview'), take:r('ss-take'), cardInner:(()=>{const c=document.getElementById('ss-take').parentElement; const cs=getComputedStyle(c); return c.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);})(), sw:Math.max(0,...[...document.querySelectorAll('#session-panel *')].map(e=>e.getBoundingClientRect().right)), tabs:document.documentElement.scrollWidth, heading:document.getElementById('pv-heading').textContent, now:document.getElementById('ss-take-now').textContent, hint:document.getElementById('ss-take-hint').textContent};})())`));
  check('phone: Podgląd and Przejmij visible without scrolling', lay.pv.top >= 0 && lay.take.bottom <= 640, `preview top ${Math.round(lay.pv.top)}, button bottom ${Math.round(lay.take.bottom)}`);
  check('phone: Przejmij is a glove target (≥ 56 px, full width)', lay.take.height >= 56 && lay.take.width >= lay.cardInner - 1, `${Math.round(lay.take.width)}×${Math.round(lay.take.height)} (card ${Math.round(lay.cardInner)})`);
  check('phone: nothing in Kolędowanie wider than the screen', lay.sw <= 360, `right edge ${Math.round(lay.sw)}`);
  if (lay.tabs > 360) console.log('NOTE page scrollWidth', lay.tabs, '(the tab row in admin.html, also on Drzewko; not in this change)');
  check('wording: heading, holder line, hint', lay.heading === 'Podgląd — to widzą śpiewający' && lay.now === 'Teraz prowadzi: Kasia' && lay.hint.includes('Śpiew nie zostanie przerwany'), `${lay.heading} | ${lay.now} | ${lay.hint}`);
  check('idle preview says nothing is sung', (await P.ev(`document.getElementById('pv-line').textContent`)) === 'Nic nie jest teraz śpiewane');
  await P.shot('a175-phone-idle'); await L.shot('a175-laptop-idle');

  // play; the preview counts down, then follows the singer word by word
  await A.ev(`document.getElementById('btn-play-pause').click()`);
  await sleep(1200);
  const chip = await P.ev(`document.getElementById('pv-chip').textContent`);
  check('preview shows the countdown', /^start za [123] s$/.test(chip), chip);
  await sleep(9000);
  await P.shot('a175-phone-preview'); await L.shot('a175-laptop-preview');
  const st = (await session()).state;
  const tl = buildSongTimeline(CAROLS.find((c) => c.id === st.songId));
  const bpms = (st.bpm * st.tempoScale) / 60000;
  const onsetAt = (l, w) => st.startedAtServerMs + (tl.flatLines[l].words[w].absStart - st.startBeat) / bpms;
  for (const [who, p] of [['phone', P], ['laptop', L]]) {
    const pv = (await p.ev('window.__pv')).filter(([k]) => !k.endsWith(':-1'));
    const errs = pv.map(([k, t]) => { const [l, w] = k.split(':').map(Number); return t - onsetAt(l, w); });
    const worst = Math.max(...errs.map(Math.abs));
    check(`${who} preview: every lit word within ±50 ms of the singers' clock`, pv.length >= 5 && worst <= 50, `${pv.length} words, worst ${worst.toFixed(1)} ms`);
  }
  const sOn = await S.ev('window.__onsets');
  const pvKeys = new Set((await P.ev('window.__pv')).map(([k]) => k));
  const sungKeys = sOn.map(([l, w]) => `${l}:${w}`);
  check('preview lit the same words as the singer', sungKeys.length >= 5 && sungKeys.every((k) => pvKeys.has(k)), `${sungKeys.filter((k) => !pvKeys.has(k)).join(' ') || 'all'}`);
  const sTitle = await S.ev(`document.getElementById('stage-song-title').textContent`);
  check('preview carol = singer carol', (await P.ev(`document.getElementById('pv-title').textContent`)) === sTitle, sTitle);

  // cost at 6× CPU while a song plays
  await send('Emulation.setCPUThrottlingRate', { rate: 6 }, P.sessionId);
  const t0 = await P.metric('TaskDuration'); const w0 = Date.now();
  await sleep(10000);
  const busy = (await P.metric('TaskDuration')) - t0; const wall = (Date.now() - w0) / 1000;
  await send('Emulation.setCPUThrottlingRate', { rate: 1 }, P.sessionId);
  check('preview main thread < 5 % at 6× CPU', busy / wall < 0.05, `${((busy / wall) * 100).toFixed(2)} %`);

  // confirm tap (owner 13:08)
  let b = await take(P);
  check('button reads „Przejmij prowadzenie”', b.text === 'Przejmij prowadzenie' && !b.confirm && !b.disabled, b.text);
  await P.ev(`document.getElementById('ss-take').click()`); await sleep(100);
  b = await take(P);
  check('one tap: „Na pewno? Stuknij jeszcze raz”, danger colour, same size, nothing sent', b.text === 'Na pewno? Stuknij jeszcze raz' && b.confirm && b.h === lay.take.height && (await P.ev('window.__tk')) === 0, `${b.text} ${b.h}`);
  await P.shot('a175-phone-armed');
  // A gloved double tap: both taps in the page, 50 ms apart (a screenshot in between can take longer than 300 ms).
  await sleep(3200); // the armed state from above resets first
  await P.ev(`(()=>{const b=document.getElementById('ss-take'); b.click(); setTimeout(()=>b.click(), 50);})()`);
  await sleep(150);
  check('second tap inside 300 ms does not confirm', (await P.ev('window.__tk')) === 0 && (await take(P)).confirm);
  await sleep(3200);
  b = await take(P);
  check('no second tap in 3 s: back to „Przejmij prowadzenie” by itself, nothing sent', b.text === 'Przejmij prowadzenie' && !b.confirm && (await P.ev('window.__tk')) === 0, b.text);
  await P.shot('a175-phone-reset');
  check('laptop untouched by the phone’s taps', (await L.ev('window.__tk')) === 0);

  // the real takeover from the phone, mid-song: tap, then tap again after 600 ms
  check('phone admin has no member token of its own', (await P.ev(`localStorage.getItem('carmen_member_token_v1')`)) === null);
  const before = (await session()).state;
  const T = Date.now();
  await P.ev(`(()=>{const b=document.getElementById('ss-take'); b.click(); setTimeout(()=>b.click(), 600); setTimeout(()=>b.click(), 700);})()`);
  await sleep(700 + 3500);
  check('phone: three taps (arm, confirm, extra) = exactly one takeover request', takeoverRequests[P.sessionId] === 1, String(takeoverRequests[P.sessionId]));
  check('phone: the conductor screen in the same tab', /^\/q\/[\w-]+$/.test(await P.ev(`location.pathname`)) && (await P.leader()), await P.ev('location.href'));
  check('laptop sent no takeover request', !takeoverRequests[L.sessionId]);
  check('phone signed in as root (no token of its own before)', (await P.ev(`localStorage.getItem('carmen_member_token_v1')`)) === adm.rootMemberToken);
  check('old conductor revoked', !(await A.leader()));
  const after = await session();
  check('holder = the phone, connected', after.holderConnected && after.ownerMemberId === after.holderMemberId);
  for (const k of ['isPlaying', 'songId', 'startBeat', 'startedAtServerMs']) check(`song not restarted: ${k}`, after.state[k] === before[k]);
  await sleep(1000);
  const nowLine = await L.ev(`document.getElementById('ss-take-now').textContent`);
  check('laptop: „Teraz prowadzi: …” follows', nowLine.startsWith('Teraz prowadzi: ') && !nowLine.includes('Kasia'), nowLine);
  await P.shot('a175-phone-conducting'); await L.shot('a175-laptop-after');
  const onsets = (await S.ev('window.__onsets')).filter(([, , , t]) => t > T - 1000);
  const worst = Math.max(...onsets.map(([l, w, , t]) => Math.abs(t - onsetAt(l, w))));
  check('singer: words keep their time across the takeover (±30 ms)', onsets.length >= 3 && worst <= 30, `${onsets.length} onsets, worst ${worst.toFixed(1)} ms`);
  check('singer: no countdown after the start', (await S.ev('window.__cd')).filter(([h, t]) => !h && t > T - 1000).length === 0);
  check('new holder sends no select/play/seek on boot', !(await P.ev('window.__sent')).some(([a]) => ['select_song', 'play', 'seek'].includes(a)));
  check('old holder sends no pause', !(await A.ev('window.__sent')).some(([a, t]) => a === 'pause' && t >= T));

  // reload keeps the phone as holder
  await P.reload(3500);
  check('reload: the phone still conducts', await P.leader());
  check('reload: server holder unchanged', (await session()).holderMemberId === after.holderMemberId);
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `admin takeover: ${fails} FAILED` : 'admin takeover: all OK');
process.exit(fails ? 1 : 0);
