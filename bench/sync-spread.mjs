#!/usr/bin/env node
// B3: Multi-client sync spread & clock-offset benchmark (zero dependencies).
// Spawns N headless clients against an isolated local server, runs 4-sample clock calibration,
// triggers a scheduled start, and measures clock error, delivery latency, and start-instant spread.
// Usage: node bench/sync-spread.mjs [--n 200] [--write]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');

const args = process.argv.slice(2);
const WRITE_MD = args.includes('--write');
const nIdx = args.indexOf('--n');
const CLIENT_COUNT = nIdx >= 0 ? Math.max(5, Number(args[nIdx + 1]) || 200) : 200;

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

async function bootTempServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-spread-'));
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

function connectClient(wsUrl, inviteToken, idx) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const samples = [];
    let clockOffsetMs = 0;
    let admitted = false;
    let syncPromiseResolve = null;

    const client = {
      ws,
      clockOffsetMs: 0,
      waitForPlay: () =>
        new Promise((res) => {
          syncPromiseResolve = res;
        }),
      close: () => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      },
    };

    const timer = setTimeout(() => reject(new Error(`Client ${idx} setup timeout`)), 10000);

    function checkReady() {
      if (admitted && samples.length >= 4) {
        clearTimeout(timer);
        const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        clockOffsetMs = Math.round(best.offset);
        client.clockOffsetMs = clockOffsetMs;
        resolve(client);
      }
    }

    ws.addEventListener('open', () => {
      // Claim invite once (staggered slightly to avoid instant TCP listen backlog drop)
      ws.send(JSON.stringify({ type: 'claim_invite', token: inviteToken, method: 'link', name: `S${idx}`, anonymous: false }));
      // 4-sample clock calibration matching public/js/sync.js
      for (let i = 0; i < 4; i += 1) {
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', t0: Date.now() }));
          }
        }, i * 40);
      }
    });

    ws.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'pong') {
        const t1 = Date.now();
        const rtt = Math.max(0, t1 - m.t0);
        const offset = m.serverTime - (m.t0 + rtt / 2);
        samples.push({ rtt, offset });
        checkReady();
      } else if (m.type === 'session_joined') {
        admitted = true;
        checkReady();
      } else if (m.type === 'state_sync' && m.state?.isPlaying && syncPromiseResolve) {
        const recvAt = Date.now();
        const trueAnchorMs = m.state.startedAtServerMs;
        const computedStartMs = trueAnchorMs - client.clockOffsetMs;
        const delayMs = Math.max(0, computedStartMs - recvAt);
        const cb = syncPromiseResolve;
        syncPromiseResolve = null;
        setTimeout(() => {
          const firedAt = Date.now();
          cb({
            recvAt,
            trueAnchorMs,
            computedStartMs,
            firedAt,
            clockErrMs: Math.abs(client.clockOffsetMs),
            computedErrMs: Math.abs(computedStartMs - trueAnchorMs),
            fireErrMs: Math.abs(firedAt - trueAnchorMs),
          });
        }, delayMs);
      }
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  const srv = await bootTempServer();
  const clients = [];
  let ownerWs;

  try {
    // 1. Get root token + invite link + owner ticket
    const g = await (await fetch(`${srv.baseUrl}/api/admin/graph?key=bench-key`)).json();
    const rootToken = g.rootMemberToken;

    const ticketRes = await fetch(`${srv.baseUrl}/api/admin/owner-ticket`, {
      method: 'POST',
      headers: { 'x-admin-key': 'bench-key' },
    });
    const { ticket: ownerTicket } = await ticketRes.json();

    const inviteToken = await new Promise((resolve, reject) => {
      ownerWs = new WebSocket(srv.wsUrl);
      let invTok = null;
      let hasOwner = false;
      const t = setTimeout(() => reject(new Error('Owner setup timeout')), 5000);
      ownerWs.addEventListener('open', () => {
        ownerWs.send(JSON.stringify({ type: 'auth_member', memberToken: rootToken }));
      });
      ownerWs.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'member_authed') {
          ownerWs.send(JSON.stringify({ type: 'handoff_claim', ticket: ownerTicket }));
          ownerWs.send(JSON.stringify({ type: 'create_invite_link', label: 'SpreadBench' }));
        } else if (m.type === 'session_joined' && m.role === 'owner' && m.holder === 'you') {
          hasOwner = true;
          if (invTok) {
            clearTimeout(t);
            resolve(invTok);
          }
        } else if (m.type === 'member_profile' && m.createdLink?.token) {
          invTok = m.createdLink.token;
          if (hasOwner) {
            clearTimeout(t);
            resolve(invTok);
          }
        }
      });
      ownerWs.addEventListener('error', reject);
    });

    // 2. Connect N singer clients in batches of 40 so local OS accepts all cleanly
    for (let i = 0; i < CLIENT_COUNT; i += 40) {
      const batch = [];
      for (let j = i; j < Math.min(CLIENT_COUNT, i + 40); j += 1) {
        batch.push(connectClient(srv.wsUrl, inviteToken, j));
      }
      const connected = await Promise.all(batch);
      clients.push(...connected);
    }

    // 3. Arm all listeners & trigger scheduled start (leadInMs = 1200ms)
    const waitPromises = clients.map((c) => c.waitForPlay());
    const sentAt = Date.now();
    ownerWs.send(JSON.stringify({ type: 'leader_action', action: 'play', beat: 0, leadInMs: 1200 }));

    const measurements = await Promise.all(waitPromises);

    const clockErrs = measurements.map((m) => m.clockErrMs);
    const deliveryMs = measurements.map((m) => Math.max(0, m.recvAt - sentAt));
    const computedErrs = measurements.map((m) => m.computedErrMs);
    const fireErrs = measurements.map((m) => m.fireErrMs);

    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    const sha = gitSha();
    const md = [
      `## B3 Sync Spread — ${nowIso} (\`${sha}\`, N=${clients.length} WS clients)`,
      '',
      '| Metric | p50 ms | p95 ms | max ms | Budget |',
      '|---|---:|---:|---:|---|',
      `| Clock-offset error (4 samples) | ${pct(clockErrs, 50)} | ${pct(clockErrs, 95)} | ${pct(clockErrs, 100)} | < 20 ms |`,
      `| Play cue delivery (WS fan-out) | ${pct(deliveryMs, 50)} | ${pct(deliveryMs, 95)} | ${pct(deliveryMs, 100)} | < 2000 ms |`,
      `| Computed start-anchor error | ${pct(computedErrs, 50)} | ${pct(computedErrs, 95)} | ${pct(computedErrs, 100)} | < 20 ms |`,
      `| Scheduled start fire spread | ${pct(fireErrs, 50)} | ${pct(fireErrs, 95)} | ${pct(fireErrs, 100)} | p95 < 30 ms, max < 100 ms |`,
      '',
    ].join('\n');

    console.log(md);
    if (WRITE_MD) {
      fs.appendFileSync(BENCH_MD, `${md}\n`, 'utf8');
      console.log(`Appended to ${BENCH_MD}`);
    }
  } finally {
    ownerWs?.close();
    for (const c of clients) c.close();
    await srv.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
