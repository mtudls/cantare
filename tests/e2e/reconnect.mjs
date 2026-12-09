// Cantare browser smoke (reconnect). Headless Chrome over raw CDP, no dependencies.
// Run ONE at a time: node tests/e2e/reconnect.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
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
const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'smoke-key' } })).json();
const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();
const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: { 'x-admin-key': 'smoke-key' } })).json();
const A = await page('owner'); const B = await page('singer');
const short = async (p) => { const s = JSON.parse(await p.state()); return `stage=${s.stage} wait=${s.wait} gate=${s.gate} leader=${s.leader} reclaim=${s.reclaim} active=${s.active} line=${s.line.slice(0, 18)}`; };
// owner arrives as a brand-new phone through the admin QR (the real rehearsal path)
await A.go(ot.path); log('A new phone at owner QR', await short(A));
log('A anon', await A.click('#btn-gate-anon')); await sleep(1200); log('A owner', await short(A));
await B.go('/q/' + rootProfile.qrToken); await B.click('#btn-gate-anon'); await sleep(1000);
const word = (p) => p.ev(`(document.querySelector('.word.active')||{dataset:{}}).dataset.wordIdx+'@'+document.getElementById('line-active').textContent.slice(0,10)`);
const playing = (p) => p.ev(`document.getElementById('play-icon').textContent`);
let bad = 0; const check = (name, ok, extra = '') => { log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) bad++; };
// 1. owner reloads, then conducts
await A.go('/'); await sleep(300);
check('1 owner reload: dock shown', JSON.parse(await A.state()).leader);
await A.click('#btn-play-pause'); await sleep(6500);
let a = await word(A), b = await word(B);
check('1 owner reload: play reaches both phones', a === b && !a.startsWith('undefined'), `${a} ${b}`);
// 2. server restart mid-song (deploy): same word, owner still conducts
await srv.restart(); await sleep(6500);
a = await word(A); b = await word(B);
check('2 restart: same word on both', a === b && !a.startsWith('undefined'), `${a} ${b}`);
await A.click('#btn-play-pause'); await sleep(700);
check('2 restart: owner can pause', (await B.ev(`document.querySelector('.word.active')===null`)) === true && (await playing(A)) === '▶');
// 3. hand-off, borrower reloads, borrower conducts, owner reclaims
frames[A.sessionId] = []; await A.click('#btn-handoff'); await sleep(600);
const tk = (frames[A.sessionId] || []).map((f) => { try { return JSON.parse(f); } catch { return {}; } }).find((m) => m.type === 'handoff_ticket');
const C = await page('borrower'); await C.go('/c/' + tk.ticket); await C.click('#btn-gate-anon'); await sleep(1200);
check('3 borrower has the dock', JSON.parse(await C.state()).leader);
await C.go('/'); await sleep(300);
check('3 borrower reload: dock shown', JSON.parse(await C.state()).leader);
await C.click('#btn-play-pause'); await sleep(6500);
a = await word(C); b = await word(B);
check('3 borrower reload: play reaches singer', a === b && !a.startsWith('undefined'), `${a} ${b}`);
await A.go('/'); await sleep(300);
check('3 owner reload while lent: reclaim button', JSON.parse(await A.state()).reclaim);
await A.click('#btn-reclaim'); await sleep(700);
check('3 reclaim: owner has the dock, borrower does not', JSON.parse(await A.state()).leader && !JSON.parse(await C.state()).leader);
await A.click('#btn-play-pause'); await sleep(600);
check('3 reclaim: owner can pause', (await playing(A)) === '▶' && (await B.ev(`document.querySelector('.word.active')===null`)) === true);
// 4. singer screen off/on mid-song
await A.click('#btn-play-pause'); await sleep(6000);
const vis = (p, hidden) => p.ev(`Object.defineProperty(document,'hidden',{value:${hidden},configurable:true}); Object.defineProperty(document,'visibilityState',{value:'${hidden ? 'hidden' : 'visible'}',configurable:true}); document.dispatchEvent(new Event('visibilitychange'))`);
await vis(B, true); await sleep(5000); await vis(B, false); await sleep(800);
a = await word(A); b = await word(B);
check('4 singer screen off/on: same word', a === b && !a.startsWith('undefined'), `${a} ${b}`);
// 5. owner socket drops and comes back (network blip), then pauses
await A.ev(`window.dispatchEvent(new Event('offline'))`);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }, A.sessionId); await sleep(3000);
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, A.sessionId); await sleep(9000);
await A.click('#btn-play-pause'); await sleep(800);
check('5 owner network blip: can pause', (await playing(A)) === '▶' && (await B.ev(`document.querySelector('.word.active')===null`)) === true);
log(bad ? `FAILED ${bad}` : 'ALL OK'); log('ERRORS', errors.length ? errors.filter((e) => !/DISCONNECTED|loadingFailed/.test(e)) : 'none');
ws.close(); try { execSync('docker rm -f cantare-smoke'); } catch {} await srv.stop(); process.exit(bad ? 1 : 0);
