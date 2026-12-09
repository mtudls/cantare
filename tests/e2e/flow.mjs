// Cantare browser smoke (flow). Headless Chrome over raw CDP, no dependencies.
// Run ONE at a time: node tests/e2e/flow.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const OUT = fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startServer({ ADMIN_KEY: 'smoke-key' });
try { execSync('docker rm -f cantare-smoke 2>/dev/null'); } catch {}
spawn('docker', ['run', '--rm', '--name', 'cantare-smoke', '--network', 'host', 'chromedp/headless-shell:stable',
  '--remote-debugging-port=9333', '--autoplay-policy=no-user-gesture-required'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 40; i++) { try { ver = await (await fetch('http://127.0.0.1:9333/json/version')).json(); break; } catch { await sleep(250); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else listeners.forEach((l) => l(m));
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const errors = []; const frames = {};
listeners.push((m) => {
  if (m.method === 'Runtime.exceptionThrown') errors.push(`[${m.sessionId.slice(0, 4)}] EXC ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`[${m.sessionId.slice(0, 4)}] console.error ${m.params.args.map((a) => a.value || a.description).join(' ')}`);
  if (m.method === 'Network.webSocketFrameReceived') (frames[m.sessionId] ||= []).push(m.params.response.payloadData);
  if (m.method === 'Network.loadingFailed' ) errors.push(`[${m.sessionId.slice(0, 4)}] loadingFailed ${m.params.errorText}`);
});
async function page(name) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  for (const d of ['Page', 'Runtime', 'Network']) await send(`${d}.enable`, {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 700, deviceScaleFactor: 2, mobile: true }, sessionId);
  const p = {
    name, sessionId,
    go: async (url) => { await send('Page.navigate', { url: srv.base + url }, sessionId); await sleep(1200); },
    ev: async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId)).result.value,
    shot: async (label) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId); fs.writeFileSync(`${OUT}/${label}.png`, Buffer.from(data, 'base64')); },
    click: (sel) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return 'MISSING ${sel}'; if(e.hidden||e.disabled||e.offsetParent===null) return 'NOT-VISIBLE ${sel}'; e.click(); return 'ok'})()`),
    state: () => p.ev(`JSON.stringify({gate:!document.getElementById('gate-view').hidden, wait:!document.getElementById('wait-view').hidden, stage:!document.getElementById('stage-view').hidden, leader:!document.getElementById('leader-dock').hidden, reclaim:!document.getElementById('reclaim-dock').hidden, follower:!document.getElementById('follower-dock').hidden, title:document.getElementById('stage-song-title').textContent, active:(document.querySelector('.word.active')||{}).textContent||null, line:document.getElementById('line-active').textContent.slice(0,40), visibleButtons:[...document.querySelectorAll('button,input,a')].filter(e=>e.offsetParent!==null&&!e.disabled).map(e=>e.id||e.className).join(','), when:document.getElementById('wait-when').textContent, lite:document.documentElement.classList.contains('lite'), sync:document.querySelector('#follower-dock [data-sync-age]')?.textContent})`),
  };
  return p;
}
const log = (...a) => console.log(...a);
// root token + root invite QR
const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'smoke-key' } })).json();
const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: { 'x-admin-key': 'smoke-key' } })).json();

const A = await page('conductor'); const B = await page('singer'); const C = await page('borrower');
await A.go('/'); log('A locked gate', await A.state()); await A.shot('01-gate-locked');
await A.go('/?rootToken=' + adm.rootMemberToken); log('A as root (no baton yet)', await A.state());
await A.go(ot.path); log('A after owner ticket', await A.state()); await A.shot('02-conductor');
await B.go('/q/' + rootProfile.qrToken); log('B name gate', await B.state()); await B.shot('03-name-gate');
await B.ev(`document.getElementById('gate-name-input').value='Kasia'`); log('B submit', await B.click('#btn-gate-enter')); await sleep(900);
log('B singer', await B.state()); await B.shot('04-singer-idle');
log('A play', await A.click('#btn-play-pause')); await sleep(7000);
log('A playing', await A.state()); log('B playing', await B.state()); await A.shot('05-conductor-playing'); await B.shot('06-singer-playing');
const a1 = await A.ev(`(document.querySelector('.word.active')||{}).textContent`); const b1 = await B.ev(`(document.querySelector('.word.active')||{}).textContent`); log('same word?', a1, b1);
log('A pause', await A.click('#btn-play-pause')); await sleep(400);
log('A songbook', await A.click('#btn-open-songbook')); await sleep(300); await A.shot('07-songbook'); log('A pick 3rd', await A.click('#song-list .song-item:nth-child(3)')); await sleep(500);
log('titles', (await A.state()), (await B.state()));
log('A dyrygent', await A.click('#mode-conductor')); await sleep(300); log('A next', await A.click('#btn-cond-next')); await sleep(500); log('B after tap', await B.state()); await B.shot('08-singer-dyrygent');
// hand-off
frames[A.sessionId] = []; log('A handoff', await A.click('#btn-handoff')); await sleep(600); await A.shot('09-handoff-qr');
const tk = (frames[A.sessionId] || []).map((f) => { try { return JSON.parse(f); } catch { return {}; } }).find((m) => m.type === 'handoff_ticket');
log('ticket', Boolean(tk));
await C.go('/c/' + tk.ticket); log('C handoff gate', await C.state()); await C.shot('10-borrower-gate');
log('C anon', await C.click('#btn-gate-anon')); await sleep(1200);
log('C borrower', await C.state()); log('A lent', await A.state()); await C.shot('11-borrower'); await A.shot('12-owner-reclaim');
log('C next', await C.click('#btn-cond-next')); await sleep(400); log('B follows borrower', (await B.state()));
log('A reclaim', await A.click('#btn-reclaim')); await sleep(700); log('A back', await A.state()); log('C after reclaim', await C.state());
// colour check from admin
const cc = await fetch(srv.base + '/api/admin/color-check', { method: 'POST', headers: { 'x-admin-key': 'smoke-key' } }); log('color-check', cc.status); await sleep(3600);
await B.shot('13-singer-colour'); log('B overlay', await B.ev(`document.getElementById('orszak-overlay').className+' hidden='+document.getElementById('orszak-overlay').hidden`));
log('B tap overlay', await B.click('#orszak-overlay')); log('B overlay after tap hidden=', await B.ev(`document.getElementById('orszak-overlay').hidden`));
// schedule in the future -> waiting screen
const sc = await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: { 'x-admin-key': 'smoke-key', 'Content-Type': 'application/json' }, body: JSON.stringify({ startAt: Date.now() + 3600e3, endAt: Date.now() + 7200e3 }) }); log('schedule', sc.status); await sleep(9500);
log('B future', await B.state()); await B.shot('14-singer-waiting'); log('A future (owner stays on stage)', await A.state());
// reload singer: straight back in
await B.go('/'); log('B reload', await B.state());
log('ERRORS', errors.length ? errors : 'none');
ws.close(); try { execSync('docker rm -f cantare-smoke'); } catch {} await srv.stop(); process.exit(errors.length ? 1 : 0);
