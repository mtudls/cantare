// Cantare browser smoke (features). Headless Chrome over raw CDP, no dependencies.
// Run ONE at a time: node tests/e2e/features.mjs  (needs docker image chromedp/headless-shell:stable; exit 0 = pass)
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
const J = async (p, expr) => p.ev(expr);
const H = { 'x-admin-key': 'smoke-key', 'Content-Type': 'application/json' };
let bad = 0; const check = (name, ok, extra = '') => { log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) bad++; };
const txt = (p, id) => p.ev(`(document.getElementById('${id}')||{}).textContent`);
const hid = (p, id) => p.ev(`document.getElementById('${id}').hidden`);
// tempo change while playing keeps phones together
await A.click('#btn-play-pause'); await sleep(5500);
await A.click('#btn-tempo-up'); await A.click('#btn-tempo-up'); await sleep(2500);
let a = await word(A), b = await word(B);
check('tempo +10% mid-song: same word', a === b && !a.startsWith('undefined'), `${a} ${b} ${await txt(A, 'tempo-label')}`);
// verse pill seek while playing
await A.click('.verse-pill:nth-child(2)'); await sleep(1500);
a = await word(A); b = await word(B);
check('verse 2 pill: same word, verse label', a === b && /2/.test(await txt(B, 'stage-verse-label')), `${a} ${b} ${await txt(B, 'stage-verse-label')}`);
// chords
await A.click('#btn-open-songbook'); await sleep(200); await A.click('#opt-chords'); await A.click('#btn-close-songbook'); await sleep(500);
check('chords toggle shows a chord on the singer', (await hid(B, 'active-chord')) === false, await txt(B, 'active-chord'));
// Dyrygent while playing pauses and holds the line
await A.click('#mode-conductor'); await sleep(500);
const l0 = await txt(B, 'line-active'); await A.click('#btn-cond-next'); await sleep(400); const l1 = await txt(B, 'line-active');
check('Dyrygent: tap moves the singer one line', l0 !== l1 && (await B.ev(`document.getElementById('line-active').classList.contains('conductor-line')`)));
await A.click('#line-active .word:nth-child(2)'); await sleep(400);
check('Dyrygent: tapping a word lights that word on the singer', (await B.ev(`(document.querySelector('.word.active')||{dataset:{}}).dataset.wordIdx`)) === '1');
// back to auto, song end auto-pause
await A.click('#mode-auto'); await sleep(300);
await A.click('.verse-pill:last-child'); await sleep(300);
await A.ev(`(()=>{const w=[...document.querySelectorAll('#line-next')]; })()`);
// announcement + label override, live
await fetch(srv.base + '/api/admin/announcement', { method: 'POST', headers: H, body: JSON.stringify({ text: 'Za 5 minut Cicha noc!' }) }); await sleep(500);
check('announcement banner on the singer stage', /Za 5 minut/.test(await B.ev(`[...document.querySelectorAll('[data-announcement-banner]')].filter(e=>!e.hidden&&e.offsetParent).map(e=>e.textContent.trim()).join('|')`)));
const lr = await fetch(srv.base + '/api/admin/labels', { method: 'POST', headers: H, body: JSON.stringify({ labels: { 'stage.sync.ok': 'Śpiewamy razem', 'conductor.mode.tap': 'Batuta' } }) }); await sleep(600);
check('label override reaches singer and conductor live', (await txt(B, 'follower-sync-text')) === 'Śpiewamy razem' && (await txt(A, 'mode-conductor')).trim() === 'Batuta', `${lr.status} ${await txt(B, 'follower-sync-text')}`);
const bad1 = await fetch(srv.base + '/api/admin/labels', { method: 'POST', headers: H, body: JSON.stringify({ labels: { 'wait.title': 'Nasz pokój' } }) });
check('forbidden word rejected by the server', bad1.status === 400);
// invite link with a label, joined by name
await A.click('#btn-open-invite-stage'); await sleep(300);
await A.ev(`document.getElementById('invite-label-input').value='Rodzina'`); await A.ev(`document.getElementById('create-link-form').requestSubmit()`); await sleep(600);
const linkTok = await A.ev(`(function(){const p=JSON.parse(JSON.stringify(0)); return null})()`);
const qrShown = await A.ev(`document.querySelector('#personal-qr-box svg')!==null`);
check('invite sheet: personal QR drawn, link listed', qrShown && /Rodzina/.test(await txt(A, 'invite-links-list')));
frames[A.sessionId] = frames[A.sessionId] || [];
const prof = frames[A.sessionId].map((f) => { try { return JSON.parse(f); } catch { return {}; } }).filter((m) => m.type === 'member_profile' && m.createdLink).pop();
const D = await page('named'); await D.go('/i/' + prof.createdLink.token); await sleep(300);
check('link gate shows the label badge', /Rodzina/.test(await txt(D, 'gate-invite-badge')));
await D.ev(`document.getElementById('gate-name-input').value='Babcia Zosia'`); await D.click('#btn-gate-enter'); await sleep(1200);
check('named singer lands on the stage', JSON.parse(await D.state()).stage);
// transfer key on another device
const key = await B.ev(`document.getElementById('wait-key').textContent`);
const E = await page('second-device'); await E.go('/'); await E.click('#btn-toggle-transfer');
await E.ev(`document.getElementById('transfer-code-input').value=${JSON.stringify(key)}`); await E.ev(`document.getElementById('transfer-form').requestSubmit()`); await sleep(1200);
check('12-letter key opens the same account on a second device', JSON.parse(await E.state()).stage && /^[A-Z]{4}-[A-Z]{4}-[A-Z]{4}$/.test(key), key);
// a member opening another invite link just walks in
await B.go('/i/' + prof.createdLink.token); await sleep(300);
check('existing member opening an invite link walks straight in', JSON.parse(await B.state()).stage);
// song end: conductor auto-pauses
await A.click('#btn-close-invite'); 
const total = await A.ev(`document.querySelectorAll('.verse-pill').length`);
await A.click('.verse-pill:last-child'); await sleep(300); await A.click('#btn-play-pause'); await sleep(1000);
check('plays from the last verse', (await txt(A, 'play-icon')) === '⏸', `verses ${total}`);
// colour check during a song, then stop
const cc = await fetch(srv.base + '/api/admin/color-check', { method: 'POST', headers: H, body: '{}' }); await sleep(3200);
check('colour check shows on singer and conductor', (await hid(B, 'orszak-overlay')) === false && (await hid(A, 'orszak-overlay')) === false, String(cc.status));
await fetch(srv.base + '/api/admin/color-check', { method: 'POST', headers: H, body: JSON.stringify({ stop: true }) }); await sleep(500);
check('colour check stop hides it', (await hid(B, 'orszak-overlay')) === true);
// zero PII on disk
const fs2 = await import('node:fs'); const files = fs2.readdirSync(srv.dataDir, { recursive: true }).filter((f) => /\.(json|ndjson)$/.test(f));
const blob = files.map((f) => fs2.readFileSync(srv.dataDir + '/' + f, 'utf8')).join('\n');
check('no PII fields in any data file', !/"(ip|ua|userAgent|device|lastSeenAt|os|browser|screen|timezone|lang(uage)?|visible)"/i.test(blob), files.join(','));
log(bad ? `FAILED ${bad}` : 'ALL OK'); log('ERRORS', errors.length ? errors : 'none');
ws.close(); try { execSync('docker rm -f cantare-smoke'); } catch {} await srv.stop(); process.exit(bad ? 1 : 0);
