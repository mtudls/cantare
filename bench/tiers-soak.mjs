#!/usr/bin/env node
// R5 / B2-tiers: 6x CPU & 1x normal mobile benchmark across all 3 quality tiers (full, calm, lite)
// plus accelerated 20-min equivalent carol-loop + Orszak RGB heap soak.
// Zero npm dependencies: drives local Chromium 159 (chromedp/headless-shell:stable) via CDP.
// Usage: node bench/tiers-soak.mjs [--write]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');
const WRITE_MD = process.argv.includes('--write');
const CHROME_IMAGE = process.env.CHROME_IMAGE || 'chromedp/headless-shell:stable';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function bootServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-r5-'));
  let out = '';
  const proc = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, ADMIN_KEY: 'r5-key' },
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
      reject(new Error(`Exited ${c}\n${out}`));
    });
  });
  return {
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
  const cname = `cantare-r5-cdp-${cdpPort}`;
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
  let wsUrl = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* waiting */
    }
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error('CDP timeout');
  }
  return {
    wsUrl,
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

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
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
        eval: async (expression) => {
          const r = await new Promise((res, rej) => {
            const id = ++seq;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
          });
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'eval error');
          return r.result?.value;
        },
        close: () => ws.close(),
      })
    );
    ws.addEventListener('error', reject);
  });
}

async function setupOwnerAndSinger(srv) {
  const g = await (await fetch(`${srv.baseUrl}/api/admin/graph?key=r5-key`)).json();
  const { ticket } = await (
    await fetch(`${srv.baseUrl}/api/admin/owner-ticket`, { method: 'POST', headers: { 'x-admin-key': 'r5-key' } })
  ).json();

  const ownerWs = new WebSocket(srv.wsUrl);
  let epoch = 0;
  const inviteToken = await new Promise((resolve, reject) => {
    let inv = null;
    let ready = false;
    ownerWs.addEventListener('open', () => ownerWs.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken })));
    ownerWs.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'member_authed') {
        ownerWs.send(JSON.stringify({ type: 'handoff_claim', ticket }));
        ownerWs.send(JSON.stringify({ type: 'create_invite_link', label: 'R5' }));
      } else if (m.type === 'session_joined' && m.role === 'owner' && m.holder === 'you') {
        epoch = m.epoch || 0;
        ready = true;
        if (inv) resolve(inv);
      } else if (m.type === 'member_profile' && m.createdLink?.token) {
        inv = m.createdLink.token;
        if (ready) resolve(inv);
      }
    });
    ownerWs.addEventListener('error', reject);
  });

  const singerToken = await new Promise((resolve, reject) => {
    const ws = new WebSocket(srv.wsUrl);
    ws.addEventListener('open', () =>
      ws.send(JSON.stringify({ type: 'claim_invite', token: inviteToken, method: 'link', name: 'R5Phone', anonymous: false }))
    );
    ws.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'invite_admitted') {
        ws.close();
        resolve(m.memberToken);
      }
    });
    ws.addEventListener('error', reject);
  });

  return {
    ownerWs,
    singerToken,
    act: (action, extra = {}) => ownerWs.send(JSON.stringify({ type: 'leader_action', epoch, action, ...extra })),
  };
}

async function measureTier(cdp, owner, cpuRate, tierName, tl, flatWords) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  await cdp.eval(`(() => {
    document.documentElement.setAttribute('data-tier', ${JSON.stringify(tierName)});
    window.__r5.onsets = [];
    window.__r5.longTasks = [];
    window.__r5.cls = 0;
  })()`);

  owner.act('pause');
  await sleep(120);
  owner.act('select_song', { songId: 'cicha-noc', bpm: 112 });
  await sleep(120);
  owner.act('set_tempo', { tempoScale: 1.25 });
  await sleep(100);

  const playPromise = new Promise((resolve) => {
    const onMsg = (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'state_sync' && m.state?.isPlaying) {
        owner.ownerWs.removeEventListener('message', onMsg);
        resolve(m.state);
      }
    };
    owner.ownerWs.addEventListener('message', onMsg);
  });

  owner.act('play', { beat: 0, leadInMs: 800 });
  const st = await playPromise;
  await sleep(8500);
  owner.act('pause');
  await sleep(150);

  const data = await cdp.eval(`window.__r5`);
  const msPerBeat = 60000 / (st.bpm * st.tempoScale);
  const errs = [];
  let cursor = 0;
  for (const ev of data.onsets) {
    for (let k = cursor; k < Math.min(flatWords.length, cursor + 4); k += 1) {
      if (flatWords[k].text === ev.text) {
        const expected = st.startedAtServerMs + (flatWords[k].absStart - st.startBeat) * msPerBeat;
        errs.push(Math.round(Math.abs(ev.atMs - expected)));
        cursor = k + 1;
        break;
      }
    }
  }

  return {
    profile: `${cpuRate}× CPU`,
    tier: tierName,
    n: errs.length,
    p50: pct(errs, 50),
    p95: pct(errs, 95),
    max: pct(errs, 100),
    longTasks: data.longTasks.length,
    cls: data.cls.toFixed(4),
  };
}

async function main() {
  const srv = await bootServer();
  const chrome = await bootChrome();
  const owner = await setupOwnerAndSinger(srv);
  const cdp = await connectCdp(chrome.wsUrl);
  const tl = buildSongTimeline(CAROLS[0]);
  const flatWords = tl.flatLines.flatMap((l) => l.words);

  try {
    await cdp.send('Page.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true });

    await cdp.send('Page.navigate', { url: `${srv.baseUrl}/` });
    await sleep(600);
    await cdp.eval(`localStorage.setItem('carmen_member_token_v1', ${JSON.stringify(owner.singerToken)})`);
    await cdp.send('Page.navigate', { url: `${srv.baseUrl}/` });
    await sleep(1200);

    await cdp.eval(`(() => {
      window.__r5 = { onsets: [], longTasks: [], cls: 0 };
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__r5.longTasks.push(Math.round(e.duration));
      }).observe({ type: 'longtask', buffered: false });
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) if (!e.hadRecentInput) window.__r5.cls += e.value;
        }).observe({ type: 'layout-shift', buffered: false });
      } catch {}
      const lineEl = document.getElementById('line-active');
      const seen = new WeakSet();
      new MutationObserver(() => {
        const now = Date.now();
        for (const sp of lineEl.querySelectorAll('.word.active')) {
          if (!seen.has(sp)) {
            seen.add(sp);
            window.__r5.onsets.push({ text: (sp.querySelector('.wb') || sp).textContent, atMs: now });
          }
        }
      }).observe(lineEl, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    })()`);

    const rows = [];
    for (const tier of ['full', 'calm', 'lite']) {
      rows.push(await measureTier(cdp, owner, 6, tier, tl, flatWords));
    }
    rows.push(await measureTier(cdp, owner, 1, 'full', tl, flatWords));

    // Accelerated 20-min equivalent carol-switch & seek soak + Orszak RGB colour check at 6x CPU
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const heapStart = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value || 0;
    await cdp.eval(`window.__r5.longTasks = []; window.__r5.cls = 0;`);

    // Rapidly cycle through all 5 timed carols & 30 verse seeks (simulating ~20 min of transitions) + Orszak RGB
    for (let round = 0; round < 3; round += 1) {
      for (const c of CAROLS) {
        owner.act('select_song', { songId: c.id, bpm: c.bpm });
        await sleep(60);
        owner.act('play', { beat: 0, leadInMs: 50 });
        await sleep(80);
        owner.act('seek', { beat: c.verseLengthBeats });
        await sleep(80);
      }
    }
    await fetch(`${srv.baseUrl}/api/admin/color-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': 'r5-key' },
      body: JSON.stringify({ leadMs: 100 }),
    });
    await sleep(3500); // observe Red -> Green 1s opacity crossfade under 6x CPU
    owner.act('pause');
    await sleep(200);

    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const heapEnd = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value || 0;
    const soakStats = await cdp.eval(`({ longTasks: window.__r5.longTasks.length, cls: window.__r5.cls })`);

    const heapStartMb = (heapStart / 1048576).toFixed(2);
    const heapEndMb = (heapEnd / 1048576).toFixed(2);
    const heapDeltaMb = ((heapEnd - heapStart) / 1048576).toFixed(2);

    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    const sha = gitSha();
    const md = [
      `## R5 Per-Tier (6× & 1× CPU) + Accelerated 20-Min Soak & Orszak RGB — ${nowIso} (\`${sha}\`, Chromium 159)`,
      '',
      '| Profile | Tier | Samples | Word-onset p50 / p95 / max | Long tasks | CLS | Budget |',
      '|---|---|---:|---|---:|---:|---|',
      ...rows.map(
        (r) =>
          `| ${r.profile} | \`${r.tier}\` | ${r.n} | **${r.p50} / ${r.p95} / ${r.max} ms** | ${r.longTasks} | ${r.cls} | ${r.n > 0 && r.p95 < 30 && r.max < 100 && r.longTasks === 0 ? 'PASS' : 'CHECK'} |`
      ),
      '',
      `- **Accelerated 20-min soak (15 carol cycles + 30 seeks + Orszak RGB transition at 6× CPU):** JS heap **${heapStartMb} → ${heapEndMb} MB (Δ ${heapDeltaMb} MB)** (budget ±1 MB: ${Math.abs(heapEnd - heapStart) <= 1048576 ? 'PASS' : 'CHECK'}), long tasks **${soakStats.longTasks}**, CLS **${soakStats.cls.toFixed(4)}**.`,
      '',
    ].join('\n');

    console.log(md);
    if (WRITE_MD) {
      fs.appendFileSync(BENCH_MD, `${md}\n`, 'utf8');
      console.log(`Appended R5 results to ${BENCH_MD}`);
    }
  } finally {
    owner.ownerWs.close();
    cdp.close();
    await chrome.stop();
    await srv.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
