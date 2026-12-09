// Cantare browser smoke (join). Singing starts before registration completes; the join retries by itself.
// Run ONE at a time: node tests/e2e/join.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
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
let bad = 0; const check = (name, ok, extra = '') => { log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) bad++; };
const word = (p) => p.ev(`(document.querySelector('.word.active')||{dataset:{}}).dataset.wordIdx+'@'+document.getElementById('line-active').textContent.slice(0,10)`);
const members = async () => (await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'smoke-key' } })).json()).graph.summary.totalNodes;
const A = await page('owner'); await A.go(ot.path); await A.click('#btn-gate-anon'); await sleep(1500);
check('owner joined through the admin code (HTTP join, then hand-off claim)', JSON.parse(await A.state()).leader);
await A.click('#btn-play-pause'); await sleep(500);
const before = await members();
// a singer whose registration cannot get through (server busy / no route for that request)
const B = await page('singer');
await send('Network.setBlockedURLs', { urls: ['*/api/join*'] }, B.sessionId);
await B.go('/q/' + rootProfile.qrToken);
await B.ev(`document.getElementById('gate-name-input').value='Kasia'`); await B.click('#btn-gate-enter');
await sleep(6500);
let a = await word(A), b = await word(B);
check('singer sees the lyrics before the join lands, on the same word', JSON.parse(await B.state()).stage && a === b && !a.startsWith('undefined'), `${a} ${b}`);
check('still unregistered on the server', (await members()) === before);
check('calm notice, no button', /zapisujemy Cię automatycznie/.test(await B.ev(`document.getElementById('follower-sync-text').textContent`)) && JSON.parse(await B.state()).visibleButtons === '');
// reload while pending: carries on by itself
await B.go('/'); await sleep(2500);
check('reload while pending: back on the lyrics, no gate', JSON.parse(await B.state()).stage);
await send('Network.setBlockedURLs', { urls: [] }, B.sessionId);
let joined = false; for (let i = 0; i < 20 && !joined; i++) { await sleep(2000); joined = (await members()) === before + 1; }
check('join lands by itself once the route is back, exactly one node', joined && (await members()) === before + 1);
await sleep(1500);
check('notice gone, outbox empty, member token stored', !/zapisujemy/.test(await B.ev(`document.getElementById('follower-sync-text').textContent`)) && (await B.ev(`localStorage.getItem('cantare_join_outbox_v1')`)) === null && (await B.ev(`Boolean(localStorage.getItem('carmen_member_token_v1'))`)) === true);
a = await word(A); b = await word(B);
check('still on the same word after the switch to the socket', a === b && !a.startsWith('undefined'), `${a} ${b}`);
// invalid invite: a clear message, no endless wait
const C = await page('bad'); await C.go('/i/nosuchtoken123'); await sleep(3200);
const cs = JSON.parse(await C.state());
check('invalid invite shows the error card', cs.gate && !(await C.ev(`document.getElementById('gate-error').hidden`)));
log(bad ? `FAILED ${bad}` : 'ALL OK'); log('ERRORS', errors.length ? errors.filter((e) => !/loadingFailed|BLOCKED/.test(e)) : 'none');
ws.close(); try { execSync('docker rm -f cantare-smoke'); } catch {} await srv.stop(); process.exit(bad ? 1 : 0);
