// REQ-photo walkthrough (owner 14:54), 360×640: photo → draft → active verses → save (and add to the playlist) →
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
const KEY = 'photo-key';
const PIN = '5512-photo';
const H = { 'x-admin-key': KEY };
const srv = await startServer({ ADMIN_KEY: KEY, ADMIN_PIN: PIN });
const NAME = 'cantare-opus-photo';
const PORT = 9345;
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
const cards = (p) => p.ev(`JSON.stringify([...document.querySelectorAll('#cp-verse-list .cp-verse')].map(c=>({text:c.querySelector('textarea').value, on:c.querySelector('.cp-verse-toggle').getAttribute('aria-pressed')!=='false'})))`).then(JSON.parse);
const TITLE = 'Bóg się rodzi — z kartki';

try {
  const P = await page('admin-phone');
  const { token } = await (await fetch(srv.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN }) })).json();
  await P.go('/admin', 600);
  await P.ev(`localStorage.setItem('cantare_admin_token_v1', ${JSON.stringify(token)})`);
  await P.reload(2000);
  await P.ev(`document.querySelector('.tab[data-tab="carols"]').click()`);
  await sleep(1500);

  // 1. photo: a big camera button on a phone; the laptop picker is hidden here
  const lay = JSON.parse(await P.ev(`JSON.stringify((()=>{const cam=document.querySelector('.cp-ocr-phone').getBoundingClientRect(); const lap=document.querySelector('.cp-ocr-laptop'); const inp=document.getElementById('cp-ocr-camera'); return {cam:{h:cam.height,w:cam.width,top:cam.top}, lapHidden:getComputedStyle(lap).display==='none', capture:inp.getAttribute('capture'), accept:inp.accept, right:Math.max(0,...[...document.querySelectorAll('#carols-panel *')].filter(e=>!e.closest('[hidden]')).map(e=>e.getBoundingClientRect().right))};})())`));
  check('phone: „Zrób zdjęcie tekstu” is a big button that opens the camera', lay.cam.h >= 56 && lay.capture === 'environment' && lay.accept === 'image/*', JSON.stringify(lay.cam));
  check('phone: the laptop file picker is not shown', lay.lapHidden);
  check('phone: nothing in Śpiewnik wider than the screen', lay.right <= 360, `right edge ${Math.round(lay.right)}`);
  await P.shot('photo-01-camera-button');

  const { root } = await send('DOM.getDocument', {}, P.sessionId);
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#cp-ocr-camera' }, P.sessionId);
  await send('DOM.setFileInputFiles', { nodeId, files: ['/fixtures/ocr-sample.jpg'] }, P.sessionId);
  let status = '';
  const t0 = Date.now();
  let sawProgress = false;
  while (Date.now() - t0 < 120000) {
    status = await P.ev(`document.getElementById('cp-ocr-status').textContent`);
    if (/Rozpoznawanie tekstu \(PL\): \d+%/.test(status)) sawProgress = true;
    if (/Rozpoznano tekst|Błąd OCR|Nie rozpoznano/.test(status)) break;
    await sleep(250);
  }
  check('OCR shows progress while it runs', sawProgress);
  check('OCR finished', /Rozpoznano tekst/.test(status), `${status} (${Math.round((Date.now() - t0) / 1000)} s)`);

  // 2. draft: title + 3 verses, one box each, all active
  let c = await cards(P);
  const title = await P.ev(`document.getElementById('cp-title').value`);
  check('draft: title from the photo', /B[oó]g si[eę] rodzi/.test(title), title);
  const lines = c.flatMap((v) => v.text.split('\n')).filter(Boolean);
  check('draft: every line read, split into verse boxes, all active', lines.length === 12 && c.length >= 3 && c.every((v) => v.on), `${lines.length} lines in ${c.length} boxes: ${c.map((v) => v.text.split('\n')[0]).join(' | ')}`);
  check('draft: Polish letters read', /Nieskończony/.test(lines.join(' ')) && /szczęście/.test(lines.join(' ')) && /ojczyznę/.test(lines.join(' ')));
  await P.shot('photo-02-draft');
  // The admin corrects the draft: the title (it clashes with the hand-timed „Bóg się rodzi”) and the verse split, which
  // OCR guesses from the gaps on the page (here: three stanzas of four lines). An emptied box is dropped on save.
  await P.ev(`(()=>{const t=document.getElementById('cp-title'); t.value=${JSON.stringify(TITLE)}; t.dispatchEvent(new Event('input',{bubbles:true}));
    const tas=[...document.querySelectorAll('#cp-verse-list textarea')]; const ls=${JSON.stringify(lines)};
    tas.forEach((ta,i)=>{ ta.value = i < 3 ? ls.slice(i*4, i*4+4).join('\\n') : ''; ta.dispatchEvent(new Event('input',{bubbles:true})); });})()`);
  c = await cards(P);
  check('draft corrected: 3 stanzas', c.filter((v) => v.text.trim()).length === 3, c.map((v) => v.text.split('\n')[0]).join(' | '));

  // the draft survives a reload (a phone call)
  await P.reload(2000);
  await P.ev(`document.querySelector('.tab[data-tab="carols"]').click()`);
  await sleep(800);
  const restored = await cards(P);
  check('draft survives a reload', (await P.ev(`document.getElementById('cp-title').value`)) === TITLE && JSON.stringify(restored) === JSON.stringify(c), await P.ev(`document.getElementById('cp-save-status').textContent`));
  check('nothing published before „Zapisz”', !(await (await fetch(srv.base + '/api/admin/carols', { headers: H })).json()).carols.some((x) => x.title === TITLE));

  // 3. active verses: switch verse 2 off; the toggle is a glove target and does not move while typing
  const tg = JSON.parse(await P.ev(`JSON.stringify((()=>{const b=document.querySelectorAll('.cp-verse-toggle')[1].getBoundingClientRect(); return {h:b.height,w:b.width,y:b.top};})())`));
  check('toggle „aktywna” ≥ 56 px', tg.h >= 56 && tg.w >= 56, `${Math.round(tg.w)}×${Math.round(tg.h)}`);
  await P.ev(`document.querySelectorAll('.cp-verse-toggle')[1].click()`);
  const y0 = await P.ev(`document.querySelectorAll('.cp-verse-toggle')[2].getBoundingClientRect().top`);
  await P.ev(`(()=>{const t=document.querySelectorAll('#cp-verse-list textarea')[2]; t.value+= '\\nlinia dopisana'; t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const y1 = await P.ev(`document.querySelectorAll('.cp-verse-toggle')[2].getBoundingClientRect().top`);
  check('the toggle above a verse does not move when that verse is edited', y0 === y1, `${y0} → ${y1}`);
  await P.ev(`(()=>{const t=document.querySelectorAll('#cp-verse-list textarea')[2]; t.value=t.value.replace('\\nlinia dopisana',''); t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  c = await cards(P);
  check('verse 2 is off (greyed), 1 and 3 on', !c[1].on && c[0].on && c[2].on && (await P.ev(`document.querySelectorAll('.cp-verse')[1].classList.contains('off')`)));
  await P.shot('photo-03-verse-off');

  // 4. save and add to the playlist (the event goes out after the save)
  await P.ev(`window.__pl=[]; window.addEventListener('cantare:playlist-add', (e)=>window.__pl.push(e.detail))`);
  await P.ev(`document.getElementById('cp-btn-save-playlist').click()`);
  await sleep(1500);
  const saved = (await (await fetch(srv.base + '/api/admin/carols', { headers: H })).json()).carols.find((x) => x.title === TITLE);
  check('saved: 3 verses stored, verse 2 inactive', saved && saved.verses.length === 3 && JSON.stringify(saved.inactive) === '[1]', JSON.stringify(saved?.inactive));
  const pl = await P.ev('window.__pl');
  check('„Zapisz i dodaj do playlisty” asks for the saved carol', pl.length === 1 && pl[0].id === saved?.id, JSON.stringify(pl));
  check('„Dodano do playlisty.” is shown', (await P.ev(`document.getElementById('cp-save-status').textContent`)) === 'Dodano do playlisty.', await P.ev(`document.getElementById('cp-save-status').textContent`));
  const plist = await (await fetch(srv.base + '/api/admin/playlist', { headers: H })).json();
  check('GET /api/admin/playlist has the new carol', plist.items.some((x) => x.id === saved?.id), JSON.stringify(plist.items.map((x) => x.id)));
  // „+ do playlisty” on a list row: once adds, a second tap says it is already there
  await P.ev(`(()=>{const s=document.getElementById('cp-search'); s.value='Lulajże'; s.dispatchEvent(new Event('input'));})()`);
  await sleep(800);
  const rowAdd = `[...document.querySelectorAll('#cp-list .cp-row')].find(r=>r.textContent.includes('Lulajże'))?.querySelector('[data-act="playlist"]')`;
  check('„+ do playlisty” is a glove target on a phone', (await P.ev(`${rowAdd}.getBoundingClientRect().height`)) >= 56);
  await P.ev(`${rowAdd}.click()`); await sleep(800);
  const first = await P.ev(`${rowAdd}.textContent`);
  await P.ev(`${rowAdd}.click()`); await sleep(800);
  const second = await P.ev(`${rowAdd}.textContent`);
  check('row: first tap „Dodano do playlisty.”, second „Już na liście.”', first === 'Dodano do playlisty.' && second === 'Już na liście.', `${first} | ${second}`);
  check('the playlist holds it once', (await (await fetch(srv.base + '/api/admin/playlist', { headers: H })).json()).items.filter((x) => x.id === 'lulajze-jezuniu').length === 1);
  await P.shot('photo-04-row-already');
  check('the draft is gone after saving', (await P.ev(`localStorage.getItem('cantare_carol_draft_v1')`)) === null);
  await P.shot('photo-05-saved');

  // the conductor gets only the active verses
  const meta = await (await fetch(srv.base + '/data/pack-meta.json')).json();
  const item = (await (await fetch(srv.base + meta.url)).json()).find((x) => x.id === saved.id);
  check('pack: only the 2 active verses, in order', item && item.verses.length === 2 && item.verses[0][0].startsWith('Bóg się rodzi') && item.verses[1][0].startsWith('Podnieś'), JSON.stringify(item?.verses?.map((v) => v[0])));
  const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: H })).json();
  const C = await page('conductor');
  await C.go('/?rootToken=' + adm.rootMemberToken, 1500);
  const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: H })).json();
  await C.go(ot.path, 4500);
  await C.ev(`document.getElementById('btn-open-songbook').click()`); await sleep(600);
  const book = JSON.parse(await C.ev(`JSON.stringify({sections:[...document.querySelectorAll('#song-list .song-section')].map(e=>e.textContent), rows:[...document.querySelectorAll('#song-list .song-item-listed')].map(e=>e.textContent)})`));
  check('conductor songbook: „Playlista” first, with the carol from the photo', book.sections[0] === 'Playlista' && book.rows.some((r) => r.includes('z kartki')), JSON.stringify(book));
  await C.shot('photo-06-songbook-playlist');
  await C.ev(`(()=>{const i=document.getElementById('song-search'); i.focus(); i.value='z kartki'; i.dispatchEvent(new Event('input'));})()`);
  await sleep(1500);
  await C.ev(`(()=>{const r=[...document.querySelectorAll('#song-list .song-item')].find(e=>e.textContent.includes('z kartki')); r && r.click();})()`);
  await sleep(1200);
  const stage = JSON.parse(await C.ev(`JSON.stringify({title:document.getElementById('stage-song-title').textContent, verse:(document.getElementById('stage-verse-label')||{}).textContent||'', text:document.getElementById('stage-view').innerText})`));
  check('conductor: the carol from the photo', stage.title.includes('z kartki'), stage.title);
  check('conductor: „Zwrotka 1 / 2” (active verses only)', /1\s*\/\s*2/.test(stage.verse), stage.verse);
  check('conductor: the switched-off verse is not there', !stage.text.includes('Cóż masz, niebo'));
  await C.shot('photo-07-conductor');
  check('no JS errors', errors.length === 0, errors.join(' | '));
  console.log('screenshots:', OUT);
} finally {
  try { ws.close(); } catch {}
  try { execSync(`docker rm -f ${NAME} 2>/dev/null`); } catch {}
  await srv.stop();
}
console.log(fails ? `photo walkthrough: ${fails} FAILED` : 'photo walkthrough: all OK');
process.exit(fails ? 1 : 0);
