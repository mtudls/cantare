#!/usr/bin/env node
// R1: End-to-end multi-browser smoke on :3100 using real Chromium 159 (isolated browser contexts).
// Covers: admin PIN login, tree diodes/ring, owner ticket, singer zero-button stage,
// conductor hand-off QR + reclaim, admin-only Orszak RGB colour check, label edit + pokój guard,
// carol add + live visibility in conductor songbook, zero uncaught page errors.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SMOKE_PORT || 3100);
const PIN = '482916';
const CHROME_IMAGE = process.env.CHROME_IMAGE || 'chromedp/headless-shell:stable';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

async function bootServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-smoke-'));
  let out = '';
  const proc = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, ADMIN_PIN: PIN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Boot timeout:\n${out}`)), 5000);
    proc.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('listening')) {
        clearTimeout(t);
        resolve();
      }
    });
    proc.stderr.on('data', (d) => (out += d.toString()));
    proc.on('exit', (c) => {
      clearTimeout(t);
      reject(new Error(`Server exited ${c}\n${out}`));
    });
  });
  return {
    baseUrl: `http://127.0.0.1:${PORT}`,
    stop: () =>
      new Promise((resolve) => {
        proc.once('exit', () => {
          fs.rmSync(dataDir, { recursive: true, force: true });
          resolve();
        });
        proc.kill();
      }),
  };
}

async function bootChrome() {
  const cdpPort = await freePort();
  const cname = `cantare-smoke-cdp-${cdpPort}`;
  const proc = spawn(
    'docker',
    [
      'run', '--rm', '--name', cname, '--network', 'host',
      '--entrypoint', '/headless-shell/headless-shell',
      CHROME_IMAGE,
      '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${cdpPort}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let browserWs = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(200);
    try {
      const v = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
      if (v.webSocketDebuggerUrl) {
        browserWs = v.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* waiting */
    }
  }
  if (!browserWs) {
    proc.kill();
    throw new Error('Timed out waiting for Chromium CDP');
  }
  return {
    cdpPort,
    browserWs,
    stop: () =>
      new Promise((resolve) => {
        const k = spawn('docker', ['rm', '-f', cname], { stdio: 'ignore' });
        k.on('exit', () => {
          proc.kill();
          resolve();
        });
      }),
  };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let seq = 0;
    const pending = new Map();
    const listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });
    ws.addEventListener('open', () =>
      resolve({
        send: (method, params = {}) =>
          new Promise((res, rej) => {
            const id = ++seq;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          }),
        on: (method, fn) => {
          if (!listeners.has(method)) listeners.set(method, new Set());
          listeners.get(method).add(fn);
        },
        close: () => ws.close(),
      })
    );
    ws.addEventListener('error', reject);
  });
}

async function newIsolatedPage(browserCdp, cdpPort, name) {
  const { browserContextId } = await browserCdp.send('Target.createBrowserContext');
  const { targetId } = await browserCdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const pageCdp = await connectWs(`ws://127.0.0.1:${cdpPort}/devtools/page/${targetId}`);
  const errors = [];
  const wsFrames = [];
  await pageCdp.send('Page.enable');
  await pageCdp.send('Network.enable');
  await pageCdp.send('Runtime.enable');
  pageCdp.on('Network.webSocketFrameReceived', (p) => {
    if (p?.response?.payloadData) wsFrames.push(p.response.payloadData);
  });
  pageCdp.on('Runtime.exceptionThrown', (p) => {
    errors.push(`[${name}] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`);
  });

  const evalJs = async (expression) => {
    const r = await pageCdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(`[${name}] eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r.result?.value;
  };

  const waitFor = async (expr, label, timeoutMs = 8000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const v = await evalJs(expr);
      if (v) return v;
      await sleep(100);
    }
    throw new Error(`[${name}] Timeout waiting for: ${label}`);
  };

  return {
    name,
    errors,
    wsFrames,
    goto: async (url) => {
      await pageCdp.send('Page.navigate', { url });
      await waitFor(`document.readyState === 'complete'`, 'load');
    },
    eval: evalJs,
    waitFor,
    close: () => pageCdp.close(),
  };
}

async function main() {
  const srv = await bootServer();
  const chrome = await bootChrome();
  const browser = await connectWs(chrome.browserWs);
  const pages = [];

  try {
    // 1. ADMIN LOGIN WITH PIN
    const admin = await newIsolatedPage(browser, chrome.cdpPort, 'admin');
    pages.push(admin);
    await admin.goto(`${srv.baseUrl}/admin`);
    await admin.eval(`(() => {
      document.getElementById('admin-pin-input').value = ${JSON.stringify(PIN)};
      document.getElementById('admin-login-form').requestSubmit();
    })()`);
    await admin.waitFor(`!document.getElementById('dash-view').hidden`, 'admin dashboard visible');
    const adminToken = await admin.eval(`localStorage.getItem('cantare_admin_token_v1')`);
    assert(adminToken && !adminToken.includes(PIN), 'Admin token stored without raw PIN');
    console.log('✓ 1. Admin PIN login + tree dashboard rendered');

    // 2. ADMIN EDITS LABEL + REJECTS "pokój" + ADDS CUSTOM CAROL + CREATES OWNER TICKET
    const badLbl = await fetch(`${srv.baseUrl}/api/admin/labels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ labels: { 'brand.sub': 'Ten pokój jest zły' } }),
    });
    assert.equal(badLbl.status, 400, 'Server must reject "pokój" in UI labels');

    const okLbl = await fetch(`${srv.baseUrl}/api/admin/labels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ labels: { 'brand.sub': 'Próba generalna 2026' } }),
    });
    assert.equal(okLbl.status, 200);

    // Open Carols tab lazily in admin & add a carol through the real UI
    await admin.eval(`document.querySelector('[data-tab="carols"]')?.click()`);
    await admin.waitFor(`Boolean(document.getElementById('cp-title'))`, 'carols panel lazily mounted');
    await admin.eval(`(() => {
      document.getElementById('cp-title').value = 'Kolęda Próbna';
      document.getElementById('cp-verses').value = 'Śpiewamy razem dzisiaj\\nW jednym rytmie światła\\n\\nDruga zwrotka próbna';
      document.getElementById('cp-form').requestSubmit();
    })()`);
    await admin.waitFor(`document.getElementById('cp-save-status').textContent.includes('Zapisano')`, 'custom carol saved');
    console.log('✓ 2. Labels edit (+ pokój guard) & admin lazy Carols panel add');

    // Create owner ticket
    const { ticket: ownerTicket } = await (
      await fetch(`${srv.baseUrl}/api/admin/owner-ticket`, {
        method: 'POST',
        headers: { 'x-admin-token': adminToken },
      })
    ).json();
    assert(ownerTicket, 'Owner ticket minted');

    // 3. OWNER / CONDUCTOR CLAIMS OWNER TICKET VIA /c/<ticket>
    const owner = await newIsolatedPage(browser, chrome.cdpPort, 'owner');
    pages.push(owner);
    await owner.goto(`${srv.baseUrl}/c/${ownerTicket}`);
    await owner.waitFor(`!document.getElementById('gate-name').hidden`, 'owner name gate');
    await owner.eval(`(() => {
      document.getElementById('gate-name-input').value = 'Dyrygent Jan';
      document.getElementById('gate-name-form').requestSubmit();
    })()`);
    await owner.waitFor(`!document.getElementById('leader-dock').hidden`, 'owner leader dock visible');
    const hasOrszakBtn = await owner.eval(`Boolean(document.getElementById('btn-color-check'))`);
    assert.equal(hasOrszakBtn, false, 'Conductor must NOT have Orszak colour check button');
    console.log('✓ 3. Owner claimed /c/<ticket>, received conductor dock (no Orszak button)');

    // Owner creates an invite link via modal for Singer
    await owner.eval(`document.getElementById('btn-open-invite-stage').click()`);
    await owner.waitFor(`!document.getElementById('invite-modal').hidden`, 'invite modal');
    await owner.eval(`(() => {
      document.getElementById('invite-label-input').value = 'Chór próba';
      document.getElementById('create-link-form').requestSubmit();
    })()`);
    await owner.waitFor(`document.querySelectorAll('#invite-links-list .invite-link-item').length > 0`, 'invite link created');
    const graphData = await (await fetch(`${srv.baseUrl}/api/admin/graph`, { headers: { 'x-admin-token': adminToken } })).json();
    const rootInvite = await owner.eval(`(() => {
      const t = localStorage.getItem('carmen_member_token_v1');
      return Boolean(t);
    })()`);
    assert(rootInvite, 'Owner memberToken stored');

    // Grab the actual link token from the server graph or owner's QR token
    const ownerNode = graphData.graph.nodes.find((n) => n.name === 'Dyrygent Jan');
    assert(ownerNode && ownerNode.online && ownerNode.visible, 'Owner visible ring active in admin graph');
    // Close invite modal on owner
    await owner.eval(`document.getElementById('btn-close-invite').click()`);

    // Create invite link via root WS or owner QR: let's read the QR URL from #personal-qr-box aria/svg or fetch from profile
    const singerInvitePath = await owner.eval(`(() => {
      const a = document.querySelector('#invite-links-list .invite-link-item');
      return a ? true : false;
    })()`);
    assert(singerInvitePath, 'Invite link visible in UI');

    // Use admin's root QR link to invite Singer cleanly
    const rootQrPath = await admin.eval(`(() => {
      // Grab owner's personal QR link from admin graph or create link via WS
      return null;
    })()`);
    void rootQrPath;

    // Fetch a real invite token via owner's personal QR or borrow-link: let's grab from WS API using owner's token
    const inviteToken = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const t = setTimeout(() => reject(new Error('invite token timeout')), 4000);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'auth_member', memberToken: graphData.rootMemberToken })));
      ws.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'member_authed') ws.send(JSON.stringify({ type: 'create_invite_link', label: 'Próba' }));
        else if (m.type === 'member_profile' && m.createdLink?.token) {
          clearTimeout(t);
          ws.close();
          resolve(m.createdLink.token);
        }
      });
    });

    // 4. SINGER JOINS ANONYMOUSLY -> ZERO BUTTONS ON STAGE + CUSTOM LABEL + LYRICS + FOOTER v017
    const singer = await newIsolatedPage(browser, chrome.cdpPort, 'singer');
    pages.push(singer);
    await singer.goto(`${srv.baseUrl}/i/${inviteToken}`);
    await singer.waitFor(`!document.getElementById('gate-name').hidden`, 'singer name gate');
    const customLabelVisible = await singer.eval(`document.body.textContent.includes('Próba generalna 2026')`);
    assert.equal(customLabelVisible, true, 'Admin-edited UI label applied on singer screen');

    await singer.eval(`document.getElementById('btn-gate-anon').click()`);
    await singer.waitFor(`!document.getElementById('stage-view').hidden`, 'singer stage visible');

    const visibleStageButtons = await singer.eval(`(() => {
      const stage = document.getElementById('stage-view');
      return Array.from(stage.querySelectorAll('button')).filter((b) => {
        if (b.hidden || b.disabled) return false;
        const cs = getComputedStyle(b);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && b.getBoundingClientRect().width > 0;
      }).map((b) => b.id || b.textContent.trim());
    })()`);
    assert.deepEqual(visibleStageButtons, [], `Singer stage must have ZERO visible enabled buttons, found: ${visibleStageButtons}`);

    const singerFooterVer = await singer.eval(`document.querySelector('#stage-view [data-version-label]')?.textContent?.trim()`);
    assert.equal(singerFooterVer, 'v017', 'Singer footer shows v017');
    console.log('✓ 4. Singer entered stage anonymously with ZERO buttons, edited label & v017 footer');

    // 5. OWNER SELECTS THE NEWLY ADDED CUSTOM CAROL & SINGER RECEIVES IT
    await owner.eval(`document.getElementById('btn-open-songbook').click()`);
    await owner.waitFor(`!document.getElementById('songbook-modal').hidden`, 'songbook open');
    await owner.waitFor(`Array.from(document.querySelectorAll('#song-list .song-item')).some(el => el.textContent.includes('Kolęda Próbna'))`, 'custom carol in songbook');
    await owner.eval(`Array.from(document.querySelectorAll('#song-list .song-item')).find(el => el.textContent.includes('Kolęda Próbna')).click()`);
    await singer.waitFor(`document.getElementById('stage-song-title').textContent.includes('Kolęda Próbna')`, 'singer synced to custom carol');
    console.log('✓ 5. Conductor picked newly added custom carol; singer synced live');

    // 6. CONDUCTOR HAND-OFF QR -> BORROWER LEADS -> OWNER RECLAIMS
    owner.wsFrames.length = 0;
    await owner.eval(`document.getElementById('btn-handoff').click()`);
    await owner.waitFor(`!document.getElementById('handoff-modal').hidden && document.querySelector('#handoff-qr-box svg')`, 'handoff QR rendered');
    let borrowTicket = null;
    for (const raw of owner.wsFrames) {
      try {
        const m = JSON.parse(raw);
        if (m.type === 'handoff_ticket' && m.ticket) borrowTicket = m.ticket;
      } catch {
        /* ignore */
      }
    }
    assert(borrowTicket, 'Owner received handoff_ticket and rendered QR SVG');
    const borrowTicketUrl = `${srv.baseUrl}/c/${borrowTicket}`;
    await owner.eval(`document.getElementById('btn-close-handoff').click()`);

    const borrower = await newIsolatedPage(browser, chrome.cdpPort, 'borrower');
    pages.push(borrower);
    await borrower.goto(borrowTicketUrl);
    await borrower.waitFor(`!document.getElementById('gate-name').hidden`, 'borrower name gate');
    await borrower.eval(`(() => {
      document.getElementById('gate-name-input').value = 'Zastępca Anna';
      document.getElementById('gate-name-form').requestSubmit();
    })()`);
    await borrower.waitFor(`!document.getElementById('leader-dock').hidden`, 'borrower got leader dock');
    await owner.waitFor(`!document.getElementById('btn-reclaim').closest('[hidden]')`, 'owner sees reclaim button');

    // Borrower waits for custom carol text to load, then advances a line -> Singer updates!
    await borrower.waitFor(`document.querySelectorAll('#line-active .word').length > 0`, 'borrower carol loaded');
    await borrower.eval(`document.getElementById('btn-cond-next').click()`);
    await singer.waitFor(
      `Array.from(document.querySelectorAll('#line-active .word')).map(w => (w.querySelector('.wb') || w).textContent).join(' ').includes('W jednym rytmie')`,
      'singer followed borrower step'
    );

    // Owner reclaims baton -> Borrower drops back to zero-button singer view!
    await owner.eval(`document.getElementById('btn-reclaim').click()`);
    await owner.waitFor(`!document.getElementById('leader-dock').hidden`, 'owner reclaimed dock');
    await borrower.waitFor(`document.getElementById('leader-dock').hidden`, 'borrower lost dock on reclaim');
    console.log('✓ 6. Conductor hand-off QR → borrower stepped lyrics → owner reclaimed instantly');

    // 7. ADMIN-ONLY ORSZAK RGB COLOUR CHECK (singers see it & cannot dismiss it)
    const ccRes = await fetch(`${srv.baseUrl}/api/admin/color-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ leadMs: 200 }),
    });
    assert.equal(ccRes.status, 200);
    await singer.waitFor(`!document.getElementById('orszak-overlay').hidden`, 'singer sees Orszak RGB overlay');
    await singer.eval(`document.getElementById('orszak-overlay').click()`);
    await sleep(250);
    const stillVisible = await singer.eval(`!document.getElementById('orszak-overlay').hidden`);
    assert.equal(stillVisible, true, 'Singer click must NOT dismiss Orszak RGB overlay');
    console.log('✓ 7. Admin-only Orszak RGB colour check active on singer (cannot be dismissed)');

    // 8. ZERO UNCAUGHT ERRORS ACROSS ALL 4 BROWSER CONTEXTS
    const allErrors = pages.flatMap((p) => p.errors);
    assert.deepEqual(allErrors, [], `Uncaught browser errors:\n${allErrors.join('\n')}`);
    console.log('✓ 8. Zero uncaught JS errors across all 4 isolated Chromium contexts (admin, owner, borrower, singer)');
    console.log('\nALL R1 END-TO-END SMOKE CHECKS PASSED on :3100!');
  } finally {
    for (const p of pages) p.close();
    browser.close();
    await chrome.stop();
    await srv.stop();
  }
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err);
  process.exit(1);
});
