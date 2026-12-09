// Cantare E2E test: automatic updates across singer, conductor, and /admin (REQ-autoupdate).
// Run: node tests/e2e/autoupdate.mjs (requires docker image chromedp/headless-shell:stable; exit 0 = pass)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer, freePort } from '../helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONTAINER = `cantare-e2e-au-${process.pid}`;
const UPDATE_MS = 700;
const PIN = '424242';

/** Transparent HTTP + WS pass-through proxy that records HTTP response status codes (incl. SW 304s). */
async function startCountingProxy(targetPort) {
  const port = await freePort();
  /** @type {Array<{method:string, path:string, status:number, inm:boolean}>} */
  const log = [];
  const server = http.createServer((req, res) => {
    const pReq = http.request(
      {
        host: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (pRes) => {
        const pathname = (req.url || '/').split('?')[0];
        log.push({
          method: req.method || 'GET',
          path: pathname,
          status: pRes.statusCode || 0,
          inm: Boolean(req.headers['if-none-match']),
        });
        res.writeHead(pRes.statusCode || 500, pRes.headers);
        pRes.pipe(res);
      }
    );
    pReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(pReq);
  });

  const sockets = new Set();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  server.on('upgrade', (req, clientSock, head) => {
    sockets.add(clientSock);
    clientSock.on('close', () => sockets.delete(clientSock));
    const upstream = net.connect(targetPort, '127.0.0.1', () => {
      const hdrs = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        hdrs.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      }
      upstream.write(hdrs.join('\r\n') + '\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSock);
      clientSock.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on('close', () => sockets.delete(upstream));
    upstream.on('error', () => clientSock.destroy());
    clientSock.on('error', () => upstream.destroy());
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    port,
    base: `http://127.0.0.1:${port}`,
    log,
    stop: () =>
      new Promise((resolve) => {
        for (const s of sockets) s.destroy();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

async function waitUntil(fn, timeoutMs = 10000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await sleep(150);
  }
  throw new Error(`Timeout waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-e2e-au-'));
const pubCopy = path.join(tmpDir, 'public');
const pkgCopy = path.join(tmpDir, 'package.json');
fs.cpSync(path.join(ROOT, 'public'), pubCopy, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'package.json'), pkgCopy);

const srv = await startServer({
  ADMIN_PIN: PIN,
  ADMIN_KEY: 'e2e-au-key',
  PUBLIC_DIR: pubCopy,
  PACKAGE_JSON: pkgCopy,
  ENV_FILE: '/nonexistent',
});
const proxy = await startCountingProxy(srv.port);
const cdpPort = await freePort();

let ws = null;
try {
  try {
    execSync(`docker rm -f ${CONTAINER} 2>/dev/null`);
  } catch {
    /* ignore */
  }
  spawn(
    'docker',
    [
      'run',
      '--rm',
      '--name',
      CONTAINER,
      '--network',
      'host',
      'chromedp/headless-shell:stable',
      `--remote-debugging-port=${cdpPort}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
    { stdio: 'ignore' }
  );

  const cdpVer = await waitUntil(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  }, 15000, 'headless Chrome CDP');

  ws = new WebSocket(cdpVer.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));

  let seq = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.rej(new Error(JSON.stringify(m.error)));
      else p.res(m.result);
    } else {
      listeners.forEach((l) => l(m));
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const i = ++seq;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params, sessionId }));
    });

  const errors = [];
  listeners.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push(`[${m.sessionId?.slice(0, 4)}] EXC ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(`[${m.sessionId?.slice(0, 4)}] console.error ${m.params.args.map((a) => a.value || a.description).join(' ')}`);
    }
  });

  async function openClient(name, { mobile = true } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    for (const d of ['Page', 'Runtime', 'Network']) await send(`${d}.enable`, {}, sessionId);
    await send(
      'Emulation.setDeviceMetricsOverride',
      mobile
        ? { width: 375, height: 700, deviceScaleFactor: 2, mobile: true }
        : { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    return {
      name,
      sessionId,
      go: async (urlPath) => {
        await send('Page.navigate', { url: proxy.base + urlPath }, sessionId);
        await sleep(800);
      },
      ev: async (expr) => {
        const res = await send(
          'Runtime.evaluate',
          { expression: expr, returnByValue: true, awaitPromise: true },
          sessionId
        );
        return res?.result?.value;
      },
      click: async (sel) => {
        const res = await send(
          'Runtime.evaluate',
          {
            expression: `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'MISSING'; e.click(); return 'ok'; })()`,
            returnByValue: true,
          },
          sessionId
        );
        return res?.result?.value;
      },
    };
  }

  // 1. Check version N from server
  const verN = await (await fetch(`${proxy.base}/api/version`)).json();
  console.log('1. Deployed version N:', verN.build);
  assert.match(verN.version, /^\d+\.\d+\.\d+$/);
  assert.match(verN.stamp, /^[0-9a-f]{8}$/);

  // Mint root credentials & conductor owner ticket
  const graphRes = await (await fetch(`${srv.base}/api/admin/graph`, { headers: { 'x-admin-key': 'e2e-au-key' } })).json();
  const rootWs = await srv.openWs();
  rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: graphRes.rootMemberToken }));
  const rootProfile = (await rootWs.nextMsg((m) => m.type === 'member_authed')).profile;
  rootWs.close();
  const ot = await (await fetch(`${srv.base}/api/admin/owner-ticket`, { method: 'POST', headers: { 'x-admin-key': 'e2e-au-key' } })).json();

  // 2. Open conductor, singer, and admin clients on version N with short update interval
  const conductor = await openClient('conductor', { mobile: true });
  const singer = await openClient('singer', { mobile: true });
  const admin = await openClient('admin', { mobile: false });

  await conductor.go(`/?rootToken=${graphRes.rootMemberToken}&updateMs=${UPDATE_MS}`);
  await waitUntil(() => conductor.ev(`!document.getElementById('stage-view').hidden`), 8000, 'conductor stage');
  await conductor.go(`${ot.path}?updateMs=${UPDATE_MS}`);
  await waitUntil(() => conductor.ev(`!document.getElementById('leader-dock').hidden`), 8000, 'conductor baton');

  await singer.go(`/q/${rootProfile.qrToken}?updateMs=${UPDATE_MS}`);
  await waitUntil(() => singer.ev(`!document.getElementById('gate-name').hidden`), 8000, 'singer name gate');
  assert.equal(await singer.click('#btn-gate-anon'), 'ok');
  await waitUntil(() => singer.ev(`!document.getElementById('stage-view').hidden`), 8000, 'singer stage');

  await admin.go(`/admin?updateMs=${UPDATE_MS}`);
  await waitUntil(() => admin.ev(`!document.getElementById('auth-view').hidden`), 8000, 'admin login');
  await admin.ev(`(() => { const i = document.getElementById('admin-pin-input'); i.value = ${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await admin.ev(`document.getElementById('admin-login-form').requestSubmit()`);
  await waitUntil(() => admin.ev(`!document.getElementById('dash-view').hidden`), 8000, 'admin dashboard');

  // Wait for SW controller to claim conductor & singer, and verify admin stays out of SW
  await waitUntil(() => conductor.ev(`Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)`), 8000, 'conductor SW controller');
  await waitUntil(() => singer.ev(`Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)`), 8000, 'singer SW controller');
  const adminHasSw = await admin.ev(`Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)`);
  assert.equal(adminHasSw, false, '/admin must remain outside the Service Worker');

  // Verify plain version N display (no leading "v", no zero padding) in both footer and admin
  const singerFooterN = await singer.ev(`document.querySelector('#follower-dock [data-version-label]')?.textContent`);
  assert.equal(singerFooterN, verN.version, 'footer displays plain release version without leading v');

  const adminVerTextN = await admin.ev(`document.getElementById('admin-version')?.textContent`);
  assert.equal(adminVerTextN, verN.version, 'admin displays plain release version without leading v');

  // Backdate stored version install timestamp by 2 minutes so we can prove reload updates it to "teraz" & newer ts
  const oldTs = Date.now() - 120000;
  for (const c of [conductor, singer]) {
    await c.ev(`localStorage.setItem('carmen_ver_installed_at_v1', JSON.stringify({ ver: ${JSON.stringify(verN.build)}, ts: ${oldTs} }))`);
  }

  // 3. Prove cheap 304 checks for BOTH /sw.js and /api/version while version N is unchanged
  proxy.log.length = 0;
  await waitUntil(
    () =>
      proxy.log.some((e) => e.path === '/sw.js' && e.status === 304) &&
      proxy.log.some((e) => e.path === '/api/version' && e.status === 304),
    6000,
    '304 update checks for /sw.js and /api/version'
  );
  const sw304s = proxy.log.filter((e) => e.path === '/sw.js' && e.status === 304);
  const apiVer304s = proxy.log.filter((e) => e.path === '/api/version' && e.status === 304);
  console.log(`2. Cheap 304 checks while unchanged: /sw.js=${sw304s.length}, /api/version=${apiVer304s.length}`);

  // Tag each open document with an in-memory nonce so we know for certain whether it reloaded
  await conductor.ev(`window.__docNonce = 'cond-N'`);
  await singer.ev(`window.__docNonce = 'sing-N'`);
  await admin.ev(`window.__docNonce = 'adm-N'`);

  // 4. Make admin dirty (announcement input + label edit) AND start playing a song
  await admin.ev(`(() => { const i = document.getElementById('admin-announcement-input'); i.value = 'Próba komunikatu N'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await admin.click('.tab[data-tab="labels"]'), 'ok');
  await waitUntil(() => admin.ev(`Boolean(document.querySelector('#lb-body tr[data-key="brand.sub"] input'))`), 8000, 'labels tab loaded');
  await admin.ev(`(() => { const i = document.querySelector('#lb-body tr[data-key="brand.sub"] input'); i.value = 'śpiewniki na żywo N'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  assert.equal(await conductor.click('#btn-play-pause'), 'ok');
  const wordDuringPlay = await waitUntil(
    () => singer.ev(`(document.querySelector('.word.active') || {}).textContent || ''`),
    10000,
    'singer active lyric word'
  );
  console.log('3. Song actively playing; singer word:', JSON.stringify(wordDuringPlay));

  // 5. Deploy version N+1 (1-byte change in styles.css, NO manual version bump!)
  fs.appendFileSync(path.join(pubCopy, 'styles.css'), ' ');
  await sleep(350); // past buildTracker check interval
  const verN1 = await (await fetch(`${proxy.base}/api/version`)).json();
  console.log('4. Deployed version N+1 (1-byte CSS edit):', verN1.build);
  assert.notEqual(verN1.stamp, verN.stamp, '1-byte change must generate a new build stamp');

  // 6. Wait > 2 check intervals WHILE song is playing and admin is dirty
  await sleep(UPDATE_MS * 2 + 800);

  const condMid = await conductor.ev(`({ nonce: window.__docNonce || null, build: document.documentElement.dataset.build, playIcon: document.getElementById('play-icon')?.textContent })`);
  const singMid = await singer.ev(`({ nonce: window.__docNonce || null, build: document.documentElement.dataset.build, activeWord: (document.querySelector('.word.active') || {}).textContent || '' })`);
  const admMid = await admin.ev(`({ nonce: window.__docNonce || null, build: document.documentElement.dataset.build, ann: document.getElementById('admin-announcement-input')?.value, lbl: document.querySelector('#lb-body tr[data-key="brand.sub"] input')?.value })`);
  console.log('5. Mid-song & dirty-admin check (must NOT reload):', { condMid, singMid, admMid });

  assert.equal(condMid.nonce, 'cond-N', 'conductor must NOT reload mid-song');
  assert.equal(condMid.playIcon, '⏸', 'conductor song must keep playing uninterrupted');
  assert.equal(singMid.nonce, 'sing-N', 'singer must NOT reload mid-song');
  assert.ok(singMid.activeWord.length > 0, 'singer lyrics must continue uninterrupted');
  assert.equal(admMid.nonce, 'adm-N', 'dirty admin must NOT reload');
  assert.equal(admMid.ann, 'Próba komunikatu N', 'dirty announcement input must not be lost');
  assert.equal(admMid.lbl, 'śpiewniki na żywo N', 'dirty label input must not be lost');

  // 7. End the song (conductor pauses) -> conductor & singer MUST reload automatically within 1 check interval!
  const endAt = Date.now();
  assert.equal(await conductor.click('#btn-play-pause'), 'ok');

  await waitUntil(
    async () => (await conductor.ev(`document.documentElement.dataset.build`)) === verN1.stamp,
    UPDATE_MS + 3500,
    'conductor auto-reload to N+1 after song ends'
  );
  await waitUntil(
    async () => (await singer.ev(`document.documentElement.dataset.build`)) === verN1.stamp,
    UPDATE_MS + 3500,
    'singer auto-reload to N+1 after song ends'
  );
  const reloadMs = Date.now() - endAt;
  console.log(`6. Post-song auto-reload completed in ${reloadMs} ms for conductor & singer -> ${verN1.stamp}`);

  // Verify singer & conductor updated footer version + "zainstalowano" timestamp + SW cache
  await waitUntil(
    () => singer.ev(`document.querySelector('#follower-dock [data-app-age]')?.textContent === 'teraz'`),
    5000,
    'singer footer age "teraz" after reload'
  );
  const singerAfter = await singer.ev(`(async () => ({
    ver: document.querySelector('#follower-dock [data-version-label]')?.textContent,
    age: document.querySelector('#follower-dock [data-app-age]')?.textContent,
    stored: JSON.parse(localStorage.getItem('carmen_ver_installed_at_v1') || 'null'),
    caches: await caches.keys(),
  }))()`);
  console.log('7. Singer footer & SW cache after reload:', singerAfter);
  assert.equal(singerAfter.ver, verN1.version);
  assert.equal(singerAfter.age, 'teraz');
  assert.equal(singerAfter.stored?.ver, verN1.build);
  assert(singerAfter.stored?.ts > oldTs, 'footer install/update timestamp must advance after reload');
  assert(singerAfter.caches.includes(`cantare-pwa-${verN1.version}-${verN1.stamp}`), 'SW cache switched to N+1');
  assert(!singerAfter.caches.includes(`cantare-pwa-${verN.version}-${verN.stamp}`), 'old SW cache pruned');

  // Verify admin is STILL dirty and STILL has NOT reloaded!
  const admStillDirty = await admin.ev(`({ nonce: window.__docNonce || null, build: document.documentElement.dataset.build })`);
  assert.equal(admStillDirty.nonce, 'adm-N', 'admin must still not reload while edits remain unsaved');

  // 8. Save labels first -> announcement is still dirty -> admin must STILL not reload
  assert.equal(await admin.click('#lb-save'), 'ok');
  await waitUntil(() => admin.ev(`document.getElementById('lb-msg')?.textContent?.includes('Zapisano')`), 5000, 'labels saved');
  await sleep(400);
  assert.equal(await admin.ev(`window.__docNonce || null`), 'adm-N', 'admin stays put while announcement is still dirty');

  // 9. Switch back to Tree tab and submit the announcement -> panel is now clean -> admin reloads automatically!
  assert.equal(await admin.click('.tab[data-tab="tree"]'), 'ok');
  await admin.ev(`document.getElementById('admin-announcement-form').requestSubmit()`);
  await waitUntil(
    async () => (await admin.ev(`document.documentElement.dataset.build`)) === verN1.stamp,
    UPDATE_MS + 3500,
    'admin auto-reload to N+1 right after save'
  );
  const adminAfter = await admin.ev(`({
    build: document.documentElement.dataset.build,
    verText: document.getElementById('admin-version')?.textContent,
    hasSw: Boolean(navigator.serviceWorker && navigator.serviceWorker.controller),
  })`);
  console.log('8. Admin after save & auto-reload:', adminAfter);
  assert.equal(adminAfter.build, verN1.stamp);
  assert.equal(adminAfter.verText, verN1.version);
  assert.equal(adminAfter.hasSw, false, '/admin still outside SW after reload');

  // Confirm both admin edits were persisted on the server (nothing lost!)
  const cfgAfter = await (await fetch(`${srv.base}/api/config`)).json();
  assert.equal(cfgAfter.labels['brand.sub'], 'śpiewniki na żywo N', 'saved label persisted');
  assert.equal(cfgAfter.announcement.text, 'Próba komunikatu N', 'saved announcement persisted');

  assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
  console.log('AUTOUPDATE E2E: PASS');
} finally {
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  try {
    execSync(`docker rm -f ${CONTAINER} 2>/dev/null`);
  } catch {
    /* ignore */
  }
  await proxy.stop();
  await srv.stop();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
