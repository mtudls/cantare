// Countdown smoke (owner 12:41): headless Chrome 360×640 as the conductor; press play from the top and record
// every change of #countdown-number against the server clock (same host). Each digit must appear on its whole
// second before the song start (±30 ms; frame time included) and the overlay must be gone at the start.
// Run alone: node tests/e2e/countdown.mjs  (needs docker image chromedp/headless-shell:stable)
import { spawn, execSync } from 'node:child_process';
import { startServer } from '../helpers.js';
import { decodeCue } from '../../public/js/cue.js';

const TOL = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startServer({ ADMIN_KEY: 'cd-key' });
const NAME = 'cantare-countdown-e2e';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9335'], { stdio: 'ignore' });
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) ok = false; };
let ws;
try {
  let ver;
  for (let i = 0; i < 80 && !ver; i += 1) { try { ver = await (await fetch('http://127.0.0.1:9335/json/version')).json(); } catch { await sleep(250); } }
  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)).result.value;
  const go = async (url) => { await send('Page.navigate', { url: srv.base + url }, sessionId); await sleep(1500); };
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'cd-key' } })).json();
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: { 'x-admin-key': 'cd-key' } })).json();
  await go('/?rootToken=' + adm.rootMemberToken);
  await go(ot.path);
  await sleep(1500);
  for (const lead of [3500, 2500]) {
    await fetch(srv.base + '/api/admin/session', { method: 'POST', headers: { 'x-admin-key': 'cd-key', 'Content-Type': 'application/json' }, body: JSON.stringify({ leadMs: lead }) });
    await sleep(500);
    // record label changes on every frame, stamped with Date.now() (same host clock as the server)
    await ev(`(()=>{const run=window.__cdRun=(window.__cdRun||0)+1;window.__cd=[];const n=document.getElementById('countdown-number'),o=document.getElementById('countdown-overlay');let last=null;const f=()=>{const v=o.hidden?'':n.textContent;if(window.__cdRun!==run)return;if(v!==last){window.__cd.push([v,Date.now()]);last=v;} if(window.__cdRun===run&&window.__cd.length<12) requestAnimationFrame(f);};requestAnimationFrame(f);})()`);
    const pressAt = Date.now();
    await ev(`document.getElementById('btn-play-pause').click()`);
    await sleep(300);
    const c = decodeCue(new Uint8Array(await (await fetch(srv.base + '/cue.bin')).arrayBuffer()));
    const S = c.anchorMs + (-c.anchorBeat * 60000) / (c.bpm * c.tempoScale);
    await sleep(Math.max(0, S - Date.now()) + 600);
    const seen = (await ev('window.__cd')).map(([v, t]) => [v, Math.round(t - S)]);
    console.log(`lead ${lead}: start ${Math.round(S - pressAt)} ms after the click; changes vs start: ${JSON.stringify(seen)}`);
    check(Math.abs(S - pressAt - lead) < 150, `lead ${lead}: first word one lead after the click (incl. click latency)`);
    const digits = seen.filter(([v]) => /^\d$/.test(v));
    const want = lead >= 3000 ? ['3', '2', '1'] : ['2', '1'];
    check(JSON.stringify(digits.map(([v]) => v)) === JSON.stringify(want), `lead ${lead}: digits ${digits.map(([v]) => v).join('-')}`);
    for (const [v, at] of digits) check(Math.abs(at + Number(v) * 1000) <= TOL, `lead ${lead}: "${v}" at start${at} ms`);
    const gone = seen.find(([v], i) => v === '' && i > 0 && seen[i - 1][0] === '1');
    check(gone && Math.abs(gone[1]) <= TOL, `lead ${lead}: overlay gone at start${gone ? gone[1] : '?'} ms`);
    await ev(`document.getElementById('btn-play-pause').click()`);
    await sleep(800);
    await ev(`document.getElementById('btn-restart')?.click()`);
    await sleep(800);
  }
} finally {
  try { ws?.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(ok ? 'countdown e2e: all OK' : 'countdown e2e: FAILED');
process.exit(ok ? 0 : 1);
