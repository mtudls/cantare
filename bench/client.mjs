#!/usr/bin/env node
// B2: Low-end mobile client benchmark (360x640 DPR 2, 6x CPU throttle, Slow 3G) via CDP.
// Uses zero npm dependencies: drives local `chromedp/headless-shell:stable` over WebSocket CDP.
// Measures: cold/warm load, first-load requests, word-onset error vs shared clock (primary metric),
// long tasks, CLS, idle rAF loop, JS heap delta, and shell brotli size.
// Usage: node bench/client.mjs [--write] [--image chromedp/headless-shell:stable]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');

const args = process.argv.slice(2);
const WRITE_MD = args.includes('--write');
const imgIdx = args.indexOf('--image');
const CHROME_IMAGE = imgIdx >= 0 ? args[imgIdx + 1] : 'chromedp/headless-shell:stable';

function gitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  } catch {
    return 'unknown';
  }
}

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

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function bootTempServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-client-bench-'));
  let out = '';
  const proc = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      ADMIN_KEY: 'bench-key',
      ADMIN_PIN: '987654',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Server boot timeout:\n${out}`)), 5000);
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
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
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
  const cname = `cantare-cdp-${cdpPort}`;
  // Run headless-shell directly on cdpPort with host networking so it reaches 127.0.0.1:<appPort>
  const proc = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--name',
      cname,
      '--network',
      'host',
      '--entrypoint',
      '/headless-shell/headless-shell',
      CHROME_IMAGE,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${cdpPort}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let wsDebuggerUrl = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        wsDebuggerUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* waiting for CDP */
    }
  }
  if (!wsDebuggerUrl) {
    proc.kill();
    throw new Error('Timed out waiting for Chromium CDP');
  }

  return {
    wsDebuggerUrl,
    stop: () =>
      new Promise((resolve) => {
        const killer = spawn('docker', ['rm', '-f', cname], { stdio: 'ignore' });
        killer.on('exit', () => {
          proc.kill();
          resolve();
        });
      }),
  };
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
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

    ws.addEventListener('open', () => {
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
        eval: async (expression) => {
          const r = await new Promise((res, rej) => {
            const id = ++seq;
            pending.set(id, { res, rej });
            ws.send(
              JSON.stringify({
                id,
                method: 'Runtime.evaluate',
                params: { expression, returnByValue: true, awaitPromise: true },
              })
            );
          });
          if (r.exceptionDetails) {
            throw new Error(r.exceptionDetails.text || 'Runtime.evaluate failed');
          }
          return r.result?.value;
        },
        close: () => ws.close(),
      });
    });
    ws.addEventListener('error', reject);
  });
}

async function setupOwnerAndSinger(srv) {
  const g = await (await fetch(`${srv.baseUrl}/api/admin/graph?key=bench-key`)).json();
  const rootToken = g.rootMemberToken;
  const { ticket: ownerTicket } = await (
    await fetch(`${srv.baseUrl}/api/admin/owner-ticket`, {
      method: 'POST',
      headers: { 'x-admin-key': 'bench-key' },
    })
  ).json();

  const ownerWs = new WebSocket(srv.wsUrl);
  const inviteToken = await new Promise((resolve, reject) => {
    let inv = null;
    let ownerReady = false;
    const t = setTimeout(() => reject(new Error('Owner setup timeout')), 5000);
    ownerWs.addEventListener('open', () => {
      ownerWs.send(JSON.stringify({ type: 'auth_member', memberToken: rootToken }));
    });
    ownerWs.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'member_authed') {
        ownerWs.send(JSON.stringify({ type: 'handoff_claim', ticket: ownerTicket }));
        ownerWs.send(JSON.stringify({ type: 'create_invite_link', label: 'ClientBench' }));
      } else if (m.type === 'session_joined' && m.role === 'owner' && m.holder === 'you') {
        ownerReady = true;
        if (inv) {
          clearTimeout(t);
          resolve(inv);
        }
      } else if (m.type === 'member_profile' && m.createdLink?.token) {
        inv = m.createdLink.token;
        if (ownerReady) {
          clearTimeout(t);
          resolve(inv);
        }
      }
    });
    ownerWs.addEventListener('error', reject);
  });

  // Pre-admit one singer token so we can test direct stage cold-load cleanly
  const singerToken = await new Promise((resolve, reject) => {
    const ws = new WebSocket(srv.wsUrl);
    const t = setTimeout(() => reject(new Error('Singer admit timeout')), 5000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'claim_invite', token: inviteToken, method: 'link', name: 'BenchPhone', anonymous: false }));
    });
    ws.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'invite_admitted') {
        clearTimeout(t);
        ws.close();
        resolve(m.memberToken);
      }
    });
    ws.addEventListener('error', reject);
  });

  return { ownerWs, inviteToken, singerToken };
}

function measureCriticalShellBr() {
  const files = [
    'public/index.html',
    'public/styles.css',
    'public/js/app.js',
    'public/js/sync.js',
    'public/js/audio.js',
    'public/js/qr.js',
    'public/js/carols.js',
    'public/js/carol-timing.js',
    'public/js/labels.js',
    'public/js/cue.js',
  ];
  let br = 0;
  let gz = 0;
  for (const rel of files) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const buf = fs.readFileSync(full);
    gz += zlib.gzipSync(buf, { level: 9 }).length;
    br += zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  }
  return { gz, br };
}

async function main() {
  const srv = await bootTempServer();
  const chrome = await bootChrome();
  let cdp;
  let ownerWs;

  try {
    const setup = await setupOwnerAndSinger(srv);
    ownerWs = setup.ownerWs;
    cdp = await createCdpClient(chrome.wsDebuggerUrl);

    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Runtime.enable');

    // Low-end mobile viewport (360x640, DPR 2) + 6x CPU throttle
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360,
      height: 640,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

    // Seed localStorage with memberToken on origin first, then clear cache & test cold load on Slow 3G
    await cdp.send('Page.navigate', { url: `${srv.baseUrl}/` });
    await sleep(800);
    await cdp.eval(`localStorage.setItem('carmen_member_token_v1', ${JSON.stringify(setup.singerToken)})`);
    await cdp.send('Network.clearBrowserCache');

    // Track first-load network requests
    const reqs = [];
    cdp.on('Network.requestWillBeSent', (p) => {
      reqs.push({ url: p.request.url, type: p.type });
    });

    // Slow 3G emulation (400 ms RTT, 400 kbps down/up)
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 400,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (400 * 1024) / 8,
    });

    const navStart = performance.now();
    await cdp.send('Page.navigate', { url: `${srv.baseUrl}/` });

    // Wait for first lyric word or visible stage
    let firstLyricMs = -1;
    for (let i = 0; i < 60; i += 1) {
      await sleep(150);
      const ready = await cdp.eval(`(() => {
        const st = document.getElementById('stage-view');
        const active = document.getElementById('line-active');
        return Boolean(st && !st.hidden && active && active.textContent.trim().length > 0);
      })()`);
      if (ready) {
        firstLyricMs = Math.round(performance.now() - navStart);
        break;
      }
    }

    const firstLoadReqCount = reqs.filter((r) => r.url.startsWith(srv.baseUrl) && !r.url.includes('/ws')).length;
    const thirdPartyReqs = reqs.filter((r) => !r.url.startsWith(srv.baseUrl) && !r.url.startsWith('data:'));

    // Switch back to fast local network for accurate 6x CPU word-onset timing measurement
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 2,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    // Install in-page observers for word-onset error, long tasks, CLS, and idle rAF
    await cdp.eval(`(() => {
      window.__bench = {
        onsets: [],
        longTasks: [],
        cls: 0,
        rafTicks: 0,
        countingRaf: false,
      };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__bench.longTasks.push(Math.round(e.duration));
      }).observe({ type: 'longtask', buffered: true });
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) window.__bench.cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}

      const lineEl = document.getElementById('line-active');
      const seenActive = new WeakSet();
      const scan = () => {
        const now = Date.now();
        const spans = lineEl ? lineEl.querySelectorAll('.word.active') : [];
        for (const sp of spans) {
          if (!seenActive.has(sp)) {
            seenActive.add(sp);
            window.__bench.onsets.push({
              text: (sp.querySelector('.wb') || sp).textContent,
              wordIdx: Number(sp.dataset.wordIdx),
              atMs: now,
            });
          }
        }
      };
      if (lineEl) {
        new MutationObserver(scan).observe(lineEl, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['class'],
        });
      }
      // Count rAF frames cleanly by wrapping requestAnimationFrame
      const origRaf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => origRaf((ts) => {
        if (window.__bench.countingRaf) window.__bench.rafTicks += 1;
        cb(ts);
      });
    })()`);

    // Measure idle rAF ticks while paused (2 seconds)
    await cdp.eval(`window.__bench.rafTicks = 0; window.__bench.countingRaf = true;`);
    await sleep(2000);
    const idleRafTicks = await cdp.eval(`(() => { window.__bench.countingRaf = false; return window.__bench.rafTicks; })()`);

    const heapBefore = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value || 0;

    // Trigger play of Cicha noc (beat 0, 125% tempo, 1200 ms lead) and listen to exact server anchor
    const cicha = CAROLS[0];
    const tl = buildSongTimeline(cicha);
    const flatWords = tl.flatLines.flatMap((l) => l.words);

    const anchorPromise = new Promise((resolve) => {
      const onMsg = (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'state_sync' && m.state?.isPlaying) {
          ownerWs.removeEventListener('message', onMsg);
          resolve(m.state);
        }
      };
      ownerWs.addEventListener('message', onMsg);
    });

    ownerWs.send(JSON.stringify({ type: 'leader_action', action: 'set_tempo', tempoScale: 1.25 }));
    await sleep(100);
    ownerWs.send(JSON.stringify({ type: 'leader_action', action: 'play', beat: 0, leadInMs: 1200 }));
    const playState = await anchorPromise;

    // Wait ~14 seconds so ~10–12 word boundaries fire under 6x CPU throttle
    await sleep(14000);

    // Also trigger admin Orszak RGB colour check and let it run 2s
    await fetch(`${srv.baseUrl}/api/admin/color-check`, {
      method: 'POST',
      headers: { 'x-admin-key': 'bench-key' },
    });
    await sleep(2500);
    ownerWs.send(JSON.stringify({ type: 'leader_action', action: 'pause' }));
    await sleep(300);

    const benchData = await cdp.eval(`window.__bench`);
    const activeTier = (await cdp.eval(`document.documentElement.getAttribute('data-tier') || 'default'`));
    const heapAfter = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value || 0;

    // Match observed word onsets sequentially against Cicha noc timeline
    const msPerBeat = 60000 / (playState.bpm * playState.tempoScale);
    const onsetErrors = [];
    let wCursor = 0;
    for (const ev of benchData.onsets) {
      for (let k = wCursor; k < Math.min(flatWords.length, wCursor + 4); k += 1) {
        if (flatWords[k].text === ev.text) {
          const expectedMs = playState.startedAtServerMs + (flatWords[k].absStart - playState.startBeat) * msPerBeat;
          onsetErrors.push(Math.round(Math.abs(ev.atMs - expectedMs)));
          wCursor = k + 1;
          break;
        }
      }
    }

    const shell = measureCriticalShellBr();
    const heapBeforeMb = (heapBefore / 1048576).toFixed(2);
    const heapAfterMb = (heapAfter / 1048576).toFixed(2);
    const heapDeltaMb = ((heapAfter - heapBefore) / 1048576).toFixed(2);
    const maxLongTask = benchData.longTasks.length ? Math.max(...benchData.longTasks) : 0;

    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    const sha = gitSha();
    const md = [
      `## B2 Mobile Client Bench (6× CPU, 360×640 DPR 2) — ${nowIso} (\`${sha}\`, Chromium 159)`,
      '',
      '| Metric | Measured | Budget | Status |',
      '|---|---|---|---|',
      `| Critical shell payload (br / gz) | **${(shell.br / 1024).toFixed(1)} KB br** (${(shell.gz / 1024).toFixed(1)} KB gz) | ≤ 30 KB br | ${shell.br <= 30720 ? 'PASS' : 'OVER'} |`,
      `| First-load requests (same-origin / 3rd-party) | ${firstLoadReqCount} local / ${thirdPartyReqs.length} 3rd-party | ≤ 4, 0 3rd-party | ${firstLoadReqCount <= 4 && thirdPartyReqs.length === 0 ? 'PASS' : 'OVER'} |`,
      `| Time to first lyric (Slow 3G + 6× CPU, cold) | ${firstLyricMs >= 0 ? `${firstLyricMs} ms` : 'N/A'} | ≤ 3000 ms | ${firstLyricMs >= 0 && firstLyricMs <= 3000 ? 'PASS' : 'CHECK'} |`,
      `| **Word-onset error (6× CPU, tier=\`${activeTier}\`, n=${onsetErrors.length})** | **p50 ${pct(onsetErrors, 50)} ms · p95 ${pct(onsetErrors, 95)} ms · max ${pct(onsetErrors, 100)} ms** | **p95 < 30 ms, max < 100 ms** | ${onsetErrors.length > 0 && pct(onsetErrors, 95) < 30 && pct(onsetErrors, 100) < 100 ? 'PASS' : 'OVER'} |`,
      `| Idle rAF ticks while paused (2 s) | ${idleRafTicks} ticks | 0 ticks | ${idleRafTicks === 0 ? 'PASS' : 'OVER'} |`,
      `| Long tasks (>50 ms) / max | ${benchData.longTasks.length} tasks (max ${maxLongTask} ms) | < 50 ms | ${benchData.longTasks.length === 0 ? 'PASS' : 'OVER'} |`,
      `| CLS | ${benchData.cls.toFixed(4)} | 0 | ${benchData.cls < 0.01 ? 'PASS' : 'OVER'} |`,
      `| JS heap (before → after, Δ) | ${heapBeforeMb} → ${heapAfterMb} MB (Δ ${heapDeltaMb} MB) | flat ±1 MB | ${Math.abs(heapAfter - heapBefore) <= 1048576 ? 'PASS' : 'CHECK'} |`,
      '',
    ].join('\n');

    console.log(md);
    if (WRITE_MD) {
      fs.appendFileSync(BENCH_MD, `${md}\n`, 'utf8');
      console.log(`Appended to ${BENCH_MD}`);
    }
  } finally {
    ownerWs?.close();
    cdp?.close();
    await chrome.stop();
    await srv.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
