// Renders tests/fixtures/ocr-sample.jpg: a "photo" of a printed carol page (title + 3 verses, Polish letters), made by
// headless Chrome. Run: node tests/fixtures/make-ocr-sample.mjs  (needs docker image chromedp/headless-shell:stable)
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = 'cantare-opus-fixture';
try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
spawn('docker', ['run', '--rm', '--name', NAME, '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9346'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:9346/json/version')).json(); } catch { await sleep(250); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#f4f1ea;font:30px/1.45 Georgia,serif;color:#1a1a1a;padding:48px 56px;transform:rotate(-0.6deg)">
<h1 style="font-size:42px;margin:0 0 30px">Bóg się rodzi</h1>
<p style="margin:0 0 30px">Bóg się rodzi, moc truchleje,<br>Pan niebiosów obnażony;<br>Ogień krzepnie, blask ciemnieje,<br>ma granice Nieskończony.</p>
<p style="margin:0 0 30px">Cóż masz, niebo, nad ziemiany?<br>Bóg porzucił szczęście swoje,<br>wszedł między lud ukochany,<br>dzieląc z nim trudy i znoje.</p>
<p style="margin:0">Podnieś rękę, Boże Dziecię,<br>błogosław ojczyznę miłą,<br>w dobrych radach, w dobrym bycie<br>wspieraj jej siłę swą siłą.</p></body>`;
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 1080, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) }, sessionId);
  await sleep(800);
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 }, sessionId);
  fs.writeFileSync(new URL('./ocr-sample.jpg', import.meta.url), Buffer.from(data, 'base64'));
  console.log('wrote tests/fixtures/ocr-sample.jpg', Buffer.from(data, 'base64').length, 'bytes');
} finally {
  ws.close();
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
}
process.exit(0);
