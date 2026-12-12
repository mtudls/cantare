// U23 „Zaproś” (owner 14:24; plain word since 0.17.12, owner 12 Dec): every singer has the word „Zaproś” top-right; it opens
// a sheet with the personal invite QR and „Wyślij zaproszenie”. The song must keep running underneath: word onsets ±30 ms and no
// layout shift. Also the UX walkthrough at 360×640: SHOTS=team/shots node tests/e2e/share.mjs  (exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { CAROLS, buildSongTimeline } from '../../public/js/carols.js';
import { decodeQrSvg } from '../qr-decode.js';

const OUT = process.env.SHOTS || fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'smoke-key';
const PIN = '7310-smoke';
const H = { 'x-admin-key': KEY };
const srv = await startServer({ ADMIN_KEY: KEY, ADMIN_PIN: PIN });
const NAME = 'cantare-share-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9337'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9337/json/version')).json(); } catch { await sleep(250); } }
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
window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; /* the sheet growing right after the tap on „Pokaż kod QR” is its answer, as CLS defines it */ }).observe({ type: 'layout-shift', buffered: true }); } catch {}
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
const shot = (p, label) => p.shot(`share-${String(++n).padStart(2, '0')}-${label}`);
const STAGE_BTN = '#stage-view [data-share-open]';
const WAIT_BTN = '#wait-view [data-share-open]';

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

  // 1. the word: top-right, visible, a 56 px hit area
  for (let i = 0; i < 40 && !(await vis(S, STAGE_BTN)); i++) await sleep(200); // a new singer fades in from the waiting screen
  check('singer: „Zaproś” visible on the singing screen', await vis(S, STAGE_BTN));
  const b = await box(S, STAGE_BTN); const badge = await box(S, '#stage-view .room-badge');
  check('top-right corner, level with the people count', b.r > 330 && b.y < 70 && Math.abs((b.y + b.h / 2) - (badge.y + badge.h / 2)) < 2, `x ${Math.round(b.x)}–${Math.round(b.r)}, y ${Math.round(b.y)}`);
  const face = JSON.parse(await S.ev(`JSON.stringify((()=>{const e=document.querySelector(${JSON.stringify(STAGE_BTN)}); const f=e.querySelector('.share-face'); return {text:e.textContent.trim(), svg:!!e.querySelector('svg'), px:parseFloat(getComputedStyle(f).fontSize), cut:f.scrollWidth>f.clientWidth}})())`));
  check('it is the plain word „Zaproś” (no symbol), 16 px, not cut off', face.text === 'Zaproś' && !face.svg && face.px >= 16 && !face.cut, JSON.stringify(face));
  const cx = b.x + b.w / 2; const cy = b.y + b.h / 2;
  const hit = await S.ev(`[[-27,0],[0,-27],[0,27],[12,0]].every(([dx,dy])=>{const e=document.elementFromPoint(${cx}+dx, ${cy}+dy); return !!e && !!e.closest('[data-share-open]')})`);
  check('hit area at least 56 px (taps 27 px from the centre land on it)', hit === true);
  // the button may appear mid-song (late join): the header and the lyrics must not move when it does
  const hh = async () => JSON.parse(await S.ev(`JSON.stringify([document.querySelector('.stage-header').getBoundingClientRect().height, document.querySelector('.lyric-stage').getBoundingClientRect().top])`));
  const shown = await hh();
  await S.ev(`document.querySelector(${JSON.stringify(STAGE_BTN)}).hidden = true`); const hiddenH = await hh();
  await S.ev(`document.querySelector(${JSON.stringify(STAGE_BTN)}).hidden = false`);
  check('header and lyrics at the same height with the button shown and hidden', shown[0] === hiddenH[0] && shown[1] === hiddenH[1], `${shown} vs ${hiddenH}`);
  await shot(S, 'singer-stage');

  // 2. a song plays; open the sheet with a real tap at the edge of the hit area
  await tap(A, '#btn-play-pause'); await sleep(7000);
  const st = (await session()).state;
  const tl = buildSongTimeline(CAROLS.find((c) => c.id === st.songId));
  const bpms = (st.bpm * st.tempoScale) / 60000;
  const onsetAt = (l, w) => st.startedAtServerMs + (tl.flatLines[l].words[w].absStart - st.startBeat) / bpms;
  const worstOf = (on) => Math.max(...on.map(([l, w, , t]) => Math.abs(t - onsetAt(l, w))));
  const before = await S.ev('window.__onsets');
  const lyric0 = await box(S, '#line-active'); const header0 = await box(S, '.stage-header'); const cls0 = await S.ev('window.__cls');
  const T = Date.now();
  await mouse(S, cx - 26, cy);
  await sleep(700);
  check('tap opens the sheet', await vis(S, '#share-modal'));
  // 0.18.0 (owner 12 Dec): „Wyślij zaproszenie” first; the QR code only after „Pokaż kod QR”
  const first = await S.ev(`document.querySelector('#share-modal .modal-sheet').innerText`);
  check('sheet opens with two buttons and no QR code yet', /Wyślij zaproszenie/.test(first) && /Pokaż kod QR/.test(first) && first.indexOf('Wyślij zaproszenie') < first.indexOf('Pokaż kod QR') && !(await vis(S, '#share-qr-box')) && !(await S.ev(`!!document.querySelector('#share-qr-box svg')`)), first.replace(/\s+/g, ' '));
  { const qb = await box(S, '#btn-share-qr'); await mouse(S, qb.x + qb.w / 2, qb.y + qb.h / 2); } // a real tap: the sheet growing is the answer to it
  await sleep(900);
  const svg = await S.ev(`document.querySelector('#share-qr-box svg')?.outerHTML || ''`);
  const link = await S.ev(`document.getElementById('share-qr-box').dataset.url`);
  const sheetText = await S.ev(`document.querySelector('#share-modal .modal-sheet').innerText`);
  check('with the QR code: „Zaproś”, „Wyślij zaproszenie”, one sentence; no address, no jargon', /^Zaproś/.test(sheetText.trim()) && /Zeskanuj aparatem telefonu/.test(sheetText) && /Wyślij zaproszenie/.test(sheetText) && !/https?:|\/q\/|link|Podziel|Udostępnij|Kopiuj/i.test(sheetText), sheetText.replace(/\s+/g, ' '));
  let decoded = ''; try { decoded = decodeQrSvg(svg); } catch (e) { decoded = 'ERR ' + e.message; }
  check('QR decodes (independent reader) to the personal /q/ invite', decoded === link && new RegExp('^' + srv.base + '/q/[\\w-]{8,}$').test(decoded), decoded.replace(/\/q\/.*/, '/q/…'));
  check('it is Ola’s own invite, not the one she joined with', decoded !== srv.base + '/q/' + rootProfile.qrToken);
  const qr = await box(S, '#share-qr-box');
  const qrStyle = JSON.parse(await S.ev(`JSON.stringify((()=>{const s=document.querySelector('#share-qr-box svg'); return {bg:getComputedStyle(document.getElementById('share-qr-box')).backgroundColor, rect:s.querySelector('rect').getAttribute('fill'), fg:s.querySelector('path').getAttribute('fill')}})())`));
  check('QR large and high-contrast (black on white, ≥ 240 px at 360 px)', qr.w >= 240 && qr.w === qr.h && qrStyle.fg === '#000' && qrStyle.rect === '#fff' && qrStyle.bg === 'rgb(255, 255, 255)', `${Math.round(qr.w)} px ${JSON.stringify(qrStyle)}`);
  check('sheet fits the screen', (await box(S, '#share-modal .modal-sheet')).b <= 640 && (await S.ev('document.documentElement.scrollWidth')) <= 360);
  await shot(S, 'singer-sheet-open');
  await sleep(6500);
  const during = (await S.ev('window.__onsets')).filter(([, , , t]) => t > T);
  check('sheet open: word onsets within ±30 ms of the clock', during.length >= 2 && worstOf(during) <= 30, `${during.length} onsets, worst ${worstOf(during).toFixed(1)} ms (before: ${worstOf(before).toFixed(1)} ms)`);
  const lyric1 = await box(S, '#line-active'); const header1 = await box(S, '.stage-header');
  check('no layout shift of the lyrics or the header', lyric1.y === lyric0.y && lyric1.h === lyric0.h && header1.h === header0.h && (await S.ev('window.__cls')) - cls0 < 0.001, `lyric y ${lyric0.y} → ${lyric1.y}, CLS +${((await S.ev('window.__cls')) - cls0).toFixed(4)}`);
  const now = (await session()).state;
  check('song untouched (playing, same anchor)', now.isPlaying && now.startedAtServerMs === st.startedAtServerMs && now.startBeat === st.startBeat);
  check('singer sent nothing to the room', (await S.ev('window.__sent')).length === 0);

  // 3. copy, share, close
  const sd = await box(S, '#btn-share-send');
  check('„Wyślij zaproszenie” stays above the QR code, 56 px high', (await txt(S, '#btn-share-send')) === 'Wyślij zaproszenie' && sd.h >= 56 && sd.b <= qr.y && (await S.ev(`[...document.querySelectorAll('#share-modal .share-row button')].filter((x) => !x.hidden).length`)) === 1, `${Math.round(sd.h)} px`);
  await tap(S, '#btn-share-send'); await sleep(200);
  const shared = await S.ev('window.__shared');
  check('it hands the invite to the phone’s own send sheet', shared.length === 1 && shared[0].url === link);
  // a device without a send sheet (a laptop): the invitation is copied, with feedback at once
  await S.ev(`Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })`);
  await tap(S, '#btn-share-send'); await sleep(400);
  const toast = await S.ev(`(document.querySelector('.toast:not([hidden])')||{}).textContent||''`);
  check('no send sheet: copied, with feedback at once', toast === 'Zaproszenie skopiowane. Wklej je w wiadomości.' || toast === link, toast.replace(/\/q\/.*/, '/q/…'));
  const x = await box(S, '#btn-close-share');
  await mouse(S, x.x + x.w / 2, x.y + x.h / 2); await sleep(300);
  check('✕ closes', !(await vis(S, '#share-modal')));
  await mouse(S, cx, cy); await sleep(500);
  check('opens again', await vis(S, '#share-modal'));
  await mouse(S, 180, 30); await sleep(300);
  check('a tap outside closes', !(await vis(S, '#share-modal')));
  const after = (await S.ev('window.__onsets')).filter(([, , , t]) => t > T);
  check('still on time after closing', worstOf(after) <= 30, `worst ${worstOf(after).toFixed(1)} ms`);

  // 4. the scanned link works: a new phone lands on the name gate under Ola
  const X = await page('scanner'); await X.go(decoded.replace(srv.base, ''), 1500);
  check('scanned link opens the invite gate', (await vis(X, '#gate-name-input')) && !(await vis(X, '#stage-view')));
  await shot(X, 'scanned-link-gate');

  // 5. the conductor has it too; the device-move link is still separate
  check('conductor: „Zaproś” next to the conductor buttons', (await vis(A, STAGE_BTN)) && (await vis(A, '#btn-audio-toggle')));
  await tap(A, STAGE_BTN); await sleep(600);
  check('conductor: sheet opens, song still playing', (await vis(A, '#share-modal')) && (await session()).state.isPlaying);
  await shot(A, 'conductor-sheet');
  await tap(A, '#btn-close-share');
  check('no JS errors so far', errors.length === 0, errors.join(' | '));

  // 6. desktop singer
  const D = await page('desktop', { width: 1280, height: 800, mobile: false }); await join(D, 'Marek');
  for (let i = 0; i < 30 && !(await vis(D, STAGE_BTN)); i++) await sleep(200); // a new singer fades in from the waiting screen
  check('desktop: „Zaproś” visible top-right', (await vis(D, STAGE_BTN)) && (await box(D, STAGE_BTN)).r > 1200);
  await tap(D, STAGE_BTN); await sleep(400); await tap(D, '#btn-share-qr'); await sleep(800);
  check('desktop: sheet with a QR', (await vis(D, '#share-modal')) && (await D.ev(`!!document.querySelector('#share-qr-box svg')`)));
  await shot(D, 'desktop-sheet');

  // 7. waiting screen (kolędowanie scheduled for later)
  await tap(A, '#btn-play-pause'); await sleep(300);
  const future = new Date(Date.now() + 3600e3).toISOString();
  await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ startAt: future, endAt: new Date(Date.now() + 7200e3).toISOString() }) });
  await sleep(2500);
  check('waiting screen shown', await vis(S, '#wait-view'));
  check('waiting screen: „Zaproś” top-right', (await vis(S, WAIT_BTN)) && (await box(S, WAIT_BTN)).r > 330 && (await box(S, WAIT_BTN)).y < 70);
  check('waiting screen: the device-move link is not shown (owner 16:18)', !(await vis(S, '#wait-view [data-move-app]')));
  await shot(S, 'waiting-screen');
  await tap(S, WAIT_BTN); await sleep(400); await tap(S, '#btn-share-qr'); await sleep(800);
  let d2 = ''; try { d2 = decodeQrSvg(await S.ev(`document.querySelector('#share-qr-box svg').outerHTML`)); } catch {}
  check('waiting screen: sheet opens with the same personal QR', (await vis(S, '#share-modal')) && d2 === decoded);
  await shot(S, 'waiting-sheet');
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `share e2e: ${fails} FAILED` : 'share e2e: all OK');
process.exit(fails ? 1 : 0);
