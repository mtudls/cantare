// VOID-3b (team/VOIDS.md): a used conductor code (/c/<ticket>) on a fresh phone must say so BEFORE the name form,
// and a valid one must still reach the hand-off name form and conduct. 360×640, own container cantare-opus-void, 9349.
// Run ONE at a time: node tests/e2e/handoff-void.mjs (exit 0 = pass)
// (scaffold from the REQ-photo walkthrough) (owner 14:54), 360×640: photo → draft → active verses → save (and add to the playlist) →
// the conductor sees only the active verses. Real OCR: the lazy tesseract.js (PL) from its CDN reads
// tests/fixtures/ocr-sample.jpg, handed to the phone's camera input (<input capture=environment>).
// Own container cantare-opus-photo on port 9345. Run ONE at a time: node tests/e2e/photo.mjs (exit 0 = pass)
import { startServer } from '../helpers.js';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const OUT = process.env.SHOTS || fs.mkdtempSync((process.env.TMPDIR || '/tmp') + '/cantare-e2e-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'void-key';
const PIN = '5513-void';
const H = { 'x-admin-key': KEY };
const srv = await startServer({ ADMIN_KEY: KEY, ADMIN_PIN: PIN });
const NAME = 'cantare-opus-void';
const PORT = 9349;
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', '-v', `${FIXTURES}:/fixtures:ro`, 'chromedp/headless-shell:stable', `--remote-debugging-port=${PORT}`], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); } }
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
async function page(name) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  for (const d of ['Page', 'Runtime', 'DOM']) await send(`${d}.enable`, {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
  const p = {
    sessionId,
    go: async (url, wait = 1500) => { await send('Page.navigate', { url: srv.base + url }, sessionId); await sleep(wait); },
    reload: async (wait = 2500) => { await send('Page.reload', {}, sessionId); await sleep(wait); },
    ev: async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId)).result.value,
    shot: async (label) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId); fs.writeFileSync(`${OUT}/${label}.png`, Buffer.from(data, 'base64')); },
  };
  return p;
}
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails += 1; console.log(ok ? 'OK  ' : 'FAIL', name, extra); };
const seen = (p) => p.ev(`JSON.stringify(['gate-name','gate-error','gate-waiting','gate-locked'].filter(id=>{const e=document.getElementById(id); return e && !e.hidden;}))`).then(JSON.parse);

try {
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  // use the code once (another phone took it), as at the event
  const g = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const ws1 = await srv.openWs();
  ws1.sendJson({ type: 'auth_member', memberToken: g.rootMemberToken });
  await ws1.nextMsg((m) => m.type === 'session_joined');
  ws1.sendJson({ type: 'handoff_claim', ticket: ot.ticket });
  await ws1.nextMsg((m) => m.type === 'session_joined' && m.ownerToken);

  const A = await page('fresh-phone-used-code');
  await A.ev(`window.__gates=[]; new MutationObserver(()=>{for(const id of ['gate-name','gate-error']){const e=document.getElementById(id); if(e&&!e.hidden&&!window.__gates.includes(id)) window.__gates.push(id);}}).observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden']})`).catch(() => {});
  await A.go(ot.path, 3500);
  const gates = await seen(A);
  const err = await A.ev(`document.getElementById('gate-error-text').textContent + ' | ' + document.querySelector('#gate-error .lobby-hint').textContent`);
  check('used /c/ code: calm message at once, with how to join', gates.includes('gate-error') && /przekazania/.test(err) && /Podziel się/.test(err), err);
  check('used /c/ code: the name form never appears', !gates.includes('gate-name'), JSON.stringify(gates));
  await A.shot('void-3b-used-code');

  const ot2 = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  const B = await page('fresh-phone-valid-code');
  await B.go(ot2.path, 3000);
  check('valid /c/ code: the hand-off name form', (await seen(B)).includes('gate-name') && (await B.ev(`document.getElementById('gate-name-title')?.textContent || document.querySelector('#gate-name h2')?.textContent || ''`)).includes('Przejmij'));
  await B.ev(`document.getElementById('gate-name-input').value='Nowy'`);
  await B.ev(`document.getElementById('btn-gate-enter').click()`);
  await sleep(3000);
  check('valid /c/ code: after the name the phone conducts', await B.ev(`!document.getElementById('leader-dock').hidden && !document.getElementById('stage-view').hidden`));
  check('no JS errors', errors.length === 0, errors.join(' | '));
  ws1.close();
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `handoff void: ${fails} FAILED` : 'handoff void: all OK');
process.exit(fails ? 1 : 0);
