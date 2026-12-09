// Cantare browser smoke (transfer, REQ-transfer): „Przenieś moją aplikację na inne urządzenie” between two phones at 360×640. Headless Chrome over raw CDP, no dependencies.
// Run ONE at a time: node tests/e2e/transfer.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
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
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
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
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails += 1; log(ok ? 'OK  ' : 'FAIL', name, extra); };
const vis = (p, sel) => p.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e||e.hidden) return false; const r=e.getBoundingClientRect(); return r.width>0 && r.height>0 && getComputedStyle(e).visibility!=='hidden' && !e.closest('[hidden]')})()`);
const nodes = async () => (await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'smoke-key' } })).json()).graph.nodes.length;
const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'smoke-key' } })).json();
const rootWs = await srv.openWs(); rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken }));
const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile; rootWs.close();

const A = await page('old-phone');
await A.go('/q/' + rootProfile.qrToken); await sleep(400);
await A.ev(`document.getElementById('gate-name-input').value='Kasia'`); await A.click('#btn-gate-enter'); await sleep(2500);
const n0 = await nodes();
const idA = await A.ev(`document.getElementById('wait-member').textContent`);
check('old phone: singer in the kolędowanie', JSON.parse(await A.state()).stage, idA);
check('discreet link visible on the stage between songs', await vis(A, '#follower-dock [data-move-app]'));
check('no 12-letter key anywhere', !(await A.ev(`document.body.innerText`)).match(/[A-Z]{4}-[A-Z]{4}-[A-Z]{4}|Klucz konta/));
check('link is a 48 px touch target', (await A.ev(`document.querySelector('#follower-dock [data-move-app]').getBoundingClientRect().height`)) >= 48);
// a WS conductor plays: the link disappears from the singer's stage during the song, comes back on pause
const cond = await srv.openWs();
cond.send(JSON.stringify({ type: 'auth_member', memberToken: adm.rootMemberToken })); await cond.nextMsg((m) => m.type === 'member_authed');
const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: { 'x-admin-key': 'smoke-key' } })).json();
cond.send(JSON.stringify({ type: 'handoff_claim', ticket: ot.ticket })); await cond.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);
cond.send(JSON.stringify({ type: 'leader_action', action: 'play', beat: 0 })); await sleep(3500);
check('link hidden while a carol plays', !(await vis(A, '#follower-dock [data-move-app]')), JSON.parse(await A.state()).active || '');
await A.shot('49-singing-no-link');
cond.send(JSON.stringify({ type: 'leader_action', action: 'pause' })); await sleep(800);
check('link back after pause', await vis(A, '#follower-dock [data-move-app]'));
const cls = await A.ev(`new Promise(r=>{let v=0;new PerformanceObserver(l=>{for(const e of l.getEntries()) if(!e.hadRecentInput) v+=e.value}).observe({type:'layout-shift',buffered:true}); setTimeout(()=>r(v),100)})`);
log('CLS so far (old phone)', cls);
log('sheet loaded before tap', await A.ev(`performance.getEntriesByType('resource').some(r=>r.name.includes('move-sheet'))`));
log('tap', await A.click('#follower-dock [data-move-app]')); await sleep(800);
check('sheet open with a QR code', await vis(A, '.move-sheet') && (await A.ev(`!!document.querySelector('.move-sheet .move-qr svg')`)));
const url1 = await A.ev(`document.querySelector('.move-sheet .move-link-url').textContent`);
check('link is /m/<token> on this origin', url1.startsWith(srv.base + '/m/'), url1);
await A.shot('50-move-sheet');
await A.click('.move-sheet .icon-btn'); await sleep(200);
await A.click('#follower-dock [data-move-app]'); await sleep(800);
const url2 = await A.ev(`document.querySelector('.move-sheet .move-link-url').textContent`);
check('reopening makes a new link', url2 !== url1 && url2.startsWith(srv.base + '/m/'));

const B = await page('new-phone');
await B.go(new URL(url1).pathname); await sleep(800);
check('first link is dead after reopening (calm error)', await vis(B, '#gate-error'), await B.ev(`document.getElementById('gate-error-text').textContent`));
await B.shot('51-old-link');
await B.go(new URL(url2).pathname); await sleep(2000);
const sb = JSON.parse(await B.state());
check('new phone lands in the singer view as the same member', (sb.wait || sb.stage) && (await B.ev(`document.getElementById('wait-member').textContent`)) === idA);
check('address bar cleaned', (await B.ev('location.pathname')) === '/');
check('no new node', (await nodes()) === n0);
await B.shot('52-new-phone');
await sleep(500);
check('old phone shows the moved screen', await vis(A, '#gate-moved'), await A.ev(`document.querySelector('#gate-moved h2').textContent`));
check('old phone: sheet closed, no stage', !(await vis(A, '.move-sheet')) && !JSON.parse(await A.state()).stage);
await A.shot('53-old-phone-moved');
await A.go('/'); await sleep(1200);
check('old phone after reload: no account, normal invite gate', await vis(A, '#gate-locked'));
await B.go('/'); await sleep(1500);
check('new phone after reload: still the member', (await B.ev(`document.getElementById('wait-member').textContent`)) === idA);
await B.go(new URL(url2).pathname); await sleep(1200);
check('used link: the new phone just stays the member', (await B.ev(`document.getElementById('wait-member').textContent`)) === idA && !(await vis(B, '#gate-error')));
const C = await page('third-phone'); await C.go(new URL(url2).pathname); await sleep(1000);
check('used link on a fresh phone: calm error, no account', await vis(C, '#gate-error') && (await nodes()) === n0);
log('ERRORS', errors.length ? errors : 'none');
ws.close(); try { execSync('docker rm -f cantare-smoke'); } catch {} await srv.stop();
console.log('screens:', OUT);
process.exit(errors.length || fails ? 1 : 0);
