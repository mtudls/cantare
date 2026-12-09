// ADMIN 0.17.5 prototype (team/ADMIN-0175.md §1): „Przejmij prowadzenie” in the middle of a song, before any UI.
// Three 360×640 browsers: the old conductor, a singer, the admin's device (already a member). The admin device claims
// a takeover ticket at /c/<ticket> mid-song. Asserts on the singer: every word onset within ±30 ms of the ORIGINAL
// anchor (none missed around the takeover), no countdown overlay; the new holder sends no select/play/seek on boot,
// the old holder sends no pause on losing the baton.
// Run ONE at a time: node tests/e2e/takeover.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { CAROLS, buildSongTimeline } from '../../public/js/carols.js';

const OUT = fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'smoke-key';
const H = { 'x-admin-key': KEY };
const TOL = 30;
const srv = await startServer({ ADMIN_KEY: KEY });
const NAME = 'cantare-smoke';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9333'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9333/json/version')).json(); } catch { await sleep(250); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(`EXC ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console.error ${m.params.args.map((a) => a.value || a.description).join(' ')}`);
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

// Every page records its leader_action sends, the singer's word onsets (the app's own probe) and the countdown overlay.
const INSTRUMENT = `
window.__sent = []; window.__onsets = []; window.__cd = [];
const __send = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m.type === 'leader_action') window.__sent.push([m.action, Date.now()]); } catch {} return __send.call(this, d); };
window.__cantareProbe = (l, w, late) => window.__onsets.push([l, w, late, Date.now()]);
document.addEventListener('DOMContentLoaded', () => {
  const o = document.getElementById('countdown-overlay');
  if (o) new MutationObserver(() => window.__cd.push([o.hidden, Date.now()])).observe(o, { attributes: true, attributeFilter: ['hidden'] });
});`;
async function page(name) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  for (const d of ['Page', 'Runtime']) await send(`${d}.enable`, {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT }, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
  const p = {
    name,
    go: async (url, wait = 1500) => { await send('Page.navigate', { url: srv.base + url }, sessionId); await sleep(wait); },
    ev: async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId)).result.value,
    shot: async (label) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId); fs.writeFileSync(`${OUT}/${label}.png`, Buffer.from(data, 'base64')); },
    leader: () => p.ev(`!document.getElementById('leader-dock').hidden && !document.getElementById('stage-view').hidden`),
  };
  return p;
}
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails += 1; console.log(ok ? 'OK  ' : 'FAIL', name, extra); };
const session = async () => (await (await fetch(srv.base + '/api/admin/session', { headers: H })).json());

try {
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();

  // old conductor: an invited phone that got the owner code
  const A = await page('old-conductor');
  await A.go('/q/' + rootProfile.qrToken, 800);
  await A.ev(`document.getElementById('gate-name-input').value='Kasia'`);
  await A.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(2000);
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await A.go(ot.path, 2500);
  check('old phone conducts', await A.leader());

  // singer
  const S = await page('singer');
  await S.go('/q/' + rootProfile.qrToken, 800);
  await S.ev(`document.getElementById('gate-name-input').value='Ola'`);
  await S.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(2000);

  // the admin's device, already a member (identity rule: its own token is kept)
  const C = await page('admin-device');
  await C.go('/q/' + rootProfile.qrToken, 800);
  await C.ev(`document.getElementById('gate-name-input').value='Admin'`);
  await C.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(2000);
  check('admin device is a singer before', !(await C.leader()));

  // play from the top, then take over in the middle of the song
  await A.ev(`document.getElementById('btn-play-pause').click()`);
  await sleep(4000 + 6000);
  const before = (await session()).state;
  const carol = CAROLS.find((c) => c.id === before.songId);
  check('song is a timed carol and playing', Boolean(carol && before.isPlaying), before.songId);
  const tl = buildSongTimeline(carol);
  const bpms = (before.bpm * before.tempoScale) / 60000;
  const onsetAt = (l, w) => before.startedAtServerMs + (tl.flatLines[l].words[w].absStart - before.startBeat) / bpms;

  // a second admin device (laptop) presses at the same moment: its ticket is minted at the same epoch
  const L = await page('admin-laptop');
  await L.go('/q/' + rootProfile.qrToken, 800);
  await L.ev(`document.getElementById('gate-name-input').value='Laptop'`);
  await L.ev(`document.getElementById('btn-gate-enter').click()`); await sleep(1500);
  const tkLate = await (await fetch(srv.base + '/api/admin/takeover', { method: 'POST', headers: H })).json();
  const tk = await (await fetch(srv.base + '/api/admin/takeover', { method: 'POST', headers: H })).json();
  const T = Date.now();
  await C.go(tk.path, 0);
  await sleep(6000);
  const after = await session();
  await C.shot('tk-admin-device'); await A.shot('tk-old-conductor'); await S.shot('tk-singer');

  check('admin device now conducts', await C.leader());
  check('old phone no longer conducts', !(await A.leader()));
  check('server: holder is the admin device, epoch bumped', after.holderConnected && after.holderMemberId !== null && after.epoch > 0, JSON.stringify({ h: after.holderMemberId, e: after.epoch }));
  for (const k of ['isPlaying', 'songId', 'startBeat', 'startedAtServerMs', 'bpm', 'tempoScale']) check(`state.${k} unchanged`, after.state[k] === before[k], `${before[k]} → ${after.state[k]}`);

  const onsets = await S.ev('window.__onsets');
  const errs = onsets.map(([l, w, , t]) => t - onsetAt(l, w));
  const worst = Math.max(...errs.map(Math.abs));
  check(`singer: every onset within ±${TOL} ms of the original anchor`, onsets.length >= 5 && worst <= TOL, `${onsets.length} onsets, worst ${worst.toFixed(1)} ms`);
  // no word missed around the takeover: every word due in [T-2 s, T+5 s] lit
  const due = [];
  tl.flatLines.forEach((ln, l) => ln.words.forEach((_, w) => { const at = onsetAt(l, w); if (at > T - 2000 && at < T + 5000) due.push(`${l}:${w}`); }));
  const seen = new Set(onsets.map(([l, w]) => `${l}:${w}`));
  const missed = due.filter((k) => !seen.has(k));
  check('singer: no word missed around the takeover', due.length > 3 && missed.length === 0, `${due.length} due, missed ${missed.join(' ') || 'none'}`);
  const cd = (await S.ev('window.__cd')).filter(([hidden, t]) => !hidden && t > before.startedAtServerMs + 3 / bpms);
  check('singer: no countdown after the song started', cd.length === 0, JSON.stringify(cd));
  const cdC = (await C.ev('window.__cd')).filter(([hidden]) => !hidden);
  check('admin device: no countdown on taking over', cdC.length === 0, JSON.stringify(cdC));

  // the laptop claims second: first claim wins, it gets the calm message and sings along
  await L.go(tkLate.path, 2500);
  const toast = await L.ev(`(()=>{const t=document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''})()`);
  check('second device: „Prowadzi teraz inne urządzenie”, sings along', toast.includes('Prowadzi teraz inne urządzenie') && !(await L.leader()) && (await L.ev(`!document.getElementById('stage-view').hidden`)), toast);
  check('second device did not take it', (await session()).holderMemberId === after.holderMemberId && (await C.leader()));
  await L.shot('tk-laptop-lost');

  const sentC = await C.ev('window.__sent');
  check('new holder sends no select/play/seek on boot', !sentC.some(([a]) => ['select_song', 'play', 'seek'].includes(a)), JSON.stringify(sentC));
  const sentA = (await A.ev('window.__sent')).filter(([, t]) => t >= T);
  check('old holder sends no pause on losing the baton', !sentA.some(([a]) => a === 'pause'), JSON.stringify(sentA));
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `takeover prototype: ${fails} FAILED` : 'takeover prototype: all OK');
process.exit(fails ? 1 : 0);
