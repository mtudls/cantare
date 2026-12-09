#!/usr/bin/env node
// R1: End-to-end multi-browser smoke on :3100 using real Chromium 159 (isolated browser contexts).
// Covers: admin PIN login, tree diodes/ring, owner ticket, singer zero-button stage,
// conductor hand-off QR + reclaim, admin-only Orszak RGB colour check, label edit + pokój guard,
// carol add + live visibility in conductor songbook, zero uncaught page errors.

import '../server/env.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');
const SMOKE_BASE_URL = (process.env.SMOKE_BASE_URL || '').replace(/\/+$/, '');
const WRITE_BENCH = process.argv.includes('--write') || process.env.SMOKE_WRITE_BENCH === '1';
const PORT = Number(process.env.SMOKE_PORT || 3100);
const PIN = SMOKE_BASE_URL ? (process.env.ADMIN_PIN || '') : '482916';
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

async function runLiveSmoke(baseUrl, chrome, browser) {
  if (!PIN) throw new Error('ADMIN_PIN is required for live smoke (loaded from .env)');
  const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws';
  const pages = [];
  const steps = [];
  let rootWs = null;
  let smokeLinkToken = null;
  let ownerEpoch = 0;
  let failedStep = null;

  const record = (name, ok, detail) => {
    steps.push({ name, ok, detail });
    console.log(`${ok ? '✓' : '✗'} ${name}: ${detail}`);
    if (!ok && !failedStep) failedStep = name;
  };

  let startSpreadMs = null;
  let colorSpreadMs = null;

  try {
    // 1. Admin PIN login (never log PIN)
    const admin = await newIsolatedPage(browser, chrome.cdpPort, 'admin');
    pages.push(admin);
    await admin.goto(`${baseUrl}/admin`);
    await admin.eval(`(() => {
      document.getElementById('admin-pin-input').value = ${JSON.stringify(PIN)};
      document.getElementById('admin-login-form').requestSubmit();
    })()`);
    await admin.waitFor(`!document.getElementById('dash-view').hidden`, 'admin dashboard visible', 12000);
    const adminToken = await admin.eval(`localStorage.getItem('cantare_admin_token_v1')`);
    assert(adminToken && !adminToken.includes(PIN), 'Admin token missing or leaked PIN');
    record('Admin PIN login', true, 'dashboard rendered, token stored (PIN not stored)');

    // 2. Create ONE invite link labelled "smoke-test" (will be deleted in finally)
    const graphRes = await fetch(`${baseUrl}/api/admin/graph`, { headers: { 'x-admin-token': adminToken } });
    assert.equal(graphRes.status, 200, `graph status ${graphRes.status}`);
    const graphData = await graphRes.json();
    const rootToken = graphData.rootMemberToken;
    assert(rootToken, 'rootMemberToken missing');

    const ticketRes = await fetch(`${baseUrl}/api/admin/owner-ticket`, {
      method: 'POST',
      headers: { 'x-admin-token': adminToken },
    });
    assert.equal(ticketRes.status, 200, `owner-ticket status ${ticketRes.status}`);
    const { ticket: ownerTicket } = await ticketRes.json();

    smokeLinkToken = await new Promise((resolve, reject) => {
      rootWs = new WebSocket(wsUrl);
      let tok = null;
      let ownerReady = false;
      const t = setTimeout(() => reject(new Error('root WS setup timeout')), 12000);
      rootWs.addEventListener('open', () => {
        rootWs.send(JSON.stringify({ type: 'auth_member', memberToken: rootToken }));
      });
      rootWs.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'member_authed') {
          rootWs.send(JSON.stringify({ type: 'handoff_claim', ticket: ownerTicket }));
          rootWs.send(JSON.stringify({ type: 'create_invite_link', label: 'smoke-test' }));
        } else if (m.type === 'session_joined' && m.role === 'owner' && m.holder === 'you') {
          ownerEpoch = m.epoch || 0;
          ownerReady = true;
          if (tok) {
            clearTimeout(t);
            resolve(tok);
          }
        } else if (m.type === 'member_profile' && m.createdLink?.token) {
          tok = m.createdLink.token;
          if (ownerReady) {
            clearTimeout(t);
            resolve(tok);
          }
        }
      });
      rootWs.addEventListener('error', (e) => {
        clearTimeout(t);
        reject(e);
      });
    });
    record('Create invite link "smoke-test"', true, 'created via root WS');

    // 3. Two headless phones join anonymously + check zero buttons + footer v017 + SW 017
    const phone1 = await newIsolatedPage(browser, chrome.cdpPort, 'phone1');
    const phone2 = await newIsolatedPage(browser, chrome.cdpPort, 'phone2');
    pages.push(phone1, phone2);

    const joinPhone = async (p) => {
      await p.goto(`${baseUrl}/i/${smokeLinkToken}`);
      await p.waitFor(`!document.getElementById('gate-name').hidden`, 'name gate', 12000);
      await p.eval(`document.getElementById('btn-gate-anon').click()`);
      await p.waitFor(`!document.getElementById('stage-view').hidden`, 'stage visible', 12000);

      const visibleBtns = await p.eval(`(() => {
        const st = document.getElementById('stage-view');
        return Array.from(st.querySelectorAll('button')).filter((b) => {
          if (b.hidden || b.disabled) return false;
          const cs = getComputedStyle(b);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && b.getBoundingClientRect().width > 0;
        }).map((b) => b.id || b.textContent.trim());
      })()`);
      assert.deepEqual(visibleBtns, [], `Singer stage has buttons: ${visibleBtns}`);

      const footerVer = await p.eval(`document.querySelector('#stage-view [data-version-label]')?.textContent?.trim()`);
      assert.equal(footerVer, 'v017', `Expected footer v017, got ${footerVer}`);

      // Wait up to 8 s for Service Worker registration & cantare-pwa-017 cache
      const swInfo = await p.waitFor(
        `(async () => {
          if (!('serviceWorker' in navigator)) return null;
          const reg = await navigator.serviceWorker.getRegistration();
          const keys = 'caches' in window ? await caches.keys() : [];
          const has017 = keys.some((k) => k.includes('017'));
          const active = Boolean(reg && (reg.active || reg.installing || reg.waiting));
          return active && has017 ? { caches: keys, script: (reg.active || reg.installing || reg.waiting).scriptURL } : null;
        })()`,
        'SW v017 registered & cached',
        10000
      );
      return { footerVer, swInfo };
    };

    const [p1Meta, p2Meta] = await Promise.all([joinPhone(phone1), joinPhone(phone2)]);
    record(
      '2 phones anonymous join + zero buttons + v017 footer + SW 017',
      true,
      `footer=${p1Meta.footerVer}/${p2Meta.footerVer}, SW caches=${p1Meta.swInfo.caches.join(',')}`
    );

    // 4. Conductor starts song with 2.5 s lead; measure start-time spread between the 2 phones
    const armWordObserver = (p) =>
      p.eval(`(() => {
        window.__smokeFirstWordAt = null;
        window.__smokeOverlayAt = null;
        const line = document.getElementById('line-active');
        const scan = () => {
          if (window.__smokeFirstWordAt) return;
          const act = line && line.querySelector('.word.active');
          if (act) window.__smokeFirstWordAt = Date.now();
        };
        if (line) {
          new MutationObserver(scan).observe(line, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
        }
        const ov = document.getElementById('orszak-overlay');
        if (ov) {
          new MutationObserver(() => {
            if (!ov.hidden && !window.__smokeOverlayAt) window.__smokeOverlayAt = Date.now();
          }).observe(ov, { attributes: true, attributeFilter: ['hidden', 'class'] });
        }
      })()`);

    await Promise.all([armWordObserver(phone1), armWordObserver(phone2)]);
    // Allow 4-sample WS clock calibration on both phones to settle
    await sleep(900);

    rootWs.send(JSON.stringify({ type: 'leader_action', epoch: ownerEpoch, action: 'select_song', songId: 'cicha-noc', bpm: 112 }));
    await sleep(200);
    rootWs.send(JSON.stringify({ type: 'leader_action', epoch: ownerEpoch, action: 'play', beat: 0, leadInMs: 2500 }));

    const [t1, t2] = await Promise.all([
      phone1.waitFor(`window.__smokeFirstWordAt`, 'phone1 first word lit', 10000),
      phone2.waitFor(`window.__smokeFirstWordAt`, 'phone2 first word lit', 10000),
    ]);
    startSpreadMs = Math.abs(t1 - t2);
    record('Conductor play (2.5 s lead) + 2-phone start spread', startSpreadMs < 150, `spread=${startSpreadMs} ms (t1=${t1}, t2=${t2})`);

    rootWs.send(JSON.stringify({ type: 'leader_action', epoch: ownerEpoch, action: 'pause' }));
    await sleep(200);

    // 5. Admin colour check (do NOT change schedule, sync mode or labels)
    const ccRes = await fetch(`${baseUrl}/api/admin/color-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ leadMs: 2500 }),
    });
    assert.equal(ccRes.status, 200, `color-check status ${ccRes.status}`);

    const [o1, o2] = await Promise.all([
      phone1.waitFor(`window.__smokeOverlayAt`, 'phone1 Orszak overlay', 10000),
      phone2.waitFor(`window.__smokeOverlayAt`, 'phone2 Orszak overlay', 10000),
    ]);
    colorSpreadMs = Math.abs(o1 - o2);
    await phone1.eval(`document.getElementById('orszak-overlay').click()`);
    await sleep(200);
    const stillOn = await phone1.eval(`!document.getElementById('orszak-overlay').hidden`);
    assert.equal(stillOn, true, 'Singer click dismissed Orszak overlay');
    record('Admin colour check (2.5 s lead, non-dismissible)', true, `overlay spread=${colorSpreadMs} ms, singer cannot dismiss`);

    // 6. Zero uncaught page errors
    const allErrors = pages.flatMap((p) => p.errors);
    record('Zero uncaught JS errors', allErrors.length === 0, allErrors.length ? allErrors.join('; ') : '0 errors across 3 contexts');
  } catch (err) {
    record(failedStep || 'Live smoke exception', false, err.message);
  } finally {
    // Cleanup: pause playback and delete the smoke-test invite link!
    if (rootWs && rootWs.readyState === WebSocket.OPEN) {
      try {
        rootWs.send(JSON.stringify({ type: 'leader_action', epoch: ownerEpoch, action: 'pause' }));
      } catch {
        /* ignore */
      }
      if (smokeLinkToken) {
        try {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 3000);
            const onMsg = (ev) => {
              if (ev.data === '1' || ev.data === '0') return;
              const m = JSON.parse(ev.data);
              if (m.type === 'member_profile') {
                clearTimeout(t);
                rootWs.removeEventListener('message', onMsg);
                resolve();
              }
            };
            rootWs.addEventListener('message', onMsg);
            rootWs.send(JSON.stringify({ type: 'delete_invite_link', token: smokeLinkToken }));
          });
          record('Cleanup: delete "smoke-test" invite link', true, 'deleted');
        } catch (e) {
          record('Cleanup: delete "smoke-test" invite link', false, e.message);
        }
      }
      rootWs.close();
    }
    for (const p of pages) p.close();
  }

  const allPassed = !failedStep && steps.every((s) => s.ok);
  const verdict = allPassed ? 'LIVE SMOKE: PASS' : `LIVE SMOKE: FAIL ${failedStep || 'unknown'}`;
  const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
  const md = [
    `## Live smoke v017 — ${nowIso} (${baseUrl})`,
    '',
    '| Step | Result | Details |',
    '|---|---|---|',
    ...steps.map((s) => `| ${s.name} | ${s.ok ? 'PASS' : 'FAIL'} | ${s.detail} |`),
    '',
    `- **2-phone start-time spread (2.5 s lead):** ${startSpreadMs !== null ? `**${startSpreadMs} ms**` : 'N/A'}`,
    `- **2-phone Orszak colour-check spread:** ${colorSpreadMs !== null ? `**${colorSpreadMs} ms**` : 'N/A'}`,
    '',
    verdict,
    '',
  ].join('\n');

  console.log('\n' + md);
  if (WRITE_BENCH) {
    fs.appendFileSync(BENCH_MD, `\n${md}`, 'utf8');
    console.log(`Appended Live smoke v017 to ${BENCH_MD}`);
  }
  if (!allPassed) process.exitCode = 1;
}

async function main() {
  if (SMOKE_BASE_URL) {
    const chrome = await bootChrome();
    const browser = await connectWs(chrome.browserWs);
    try {
      await runLiveSmoke(SMOKE_BASE_URL, chrome, browser);
    } finally {
      browser.close();
      await chrome.stop();
    }
    return;
  }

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
