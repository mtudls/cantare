#!/usr/bin/env node
// B1: Server throughput, latency, join-rate & payload benchmark (zero dependencies).
// Spawns an isolated local server in a temp DATA_DIR (unless --url is passed).
// Usage: node bench/server.mjs [--write] [--duration 3] [--url http://127.0.0.1:3100]

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');

const args = process.argv.slice(2);
const WRITE_MD = args.includes('--write');
const durArgIdx = args.indexOf('--duration');
const DURATION_SEC = durArgIdx >= 0 ? Math.max(1, Number(args[durArgIdx + 1]) || 3) : 3;
const urlArgIdx = args.indexOf('--url');
const EXTERNAL_URL = urlArgIdx >= 0 ? args[urlArgIdx + 1] : null;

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

async function bootTempServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-bench-'));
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
      reject(new Error(`Server exited ${c}\n${out}`));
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

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function httpOnce(agent, opts, bodyBuf = null) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const req = http.request({ ...opts, agent }, (res) => {
      res.resume();
      res.on('end', () => {
        resolve({ status: res.statusCode || 0, ms: performance.now() - t0, etag: res.headers.etag || '' });
      });
    });
    req.on('error', () => resolve({ status: 0, ms: performance.now() - t0, etag: '' }));
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function benchHttp({ baseUrl, reqPath, method = 'GET', headers = {}, bodyFn = null, concurrency = 50, durationSec = 3 }) {
  const u = new URL(reqPath, baseUrl);
  const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency, keepAliveMsecs: 10000 });
  const latencies = [];
  let ok = 0;
  let errors = 0;
  let shed = 0;

  const endAt = performance.now() + durationSec * 1000;
  const startAt = performance.now();

  const worker = async (wid) => {
    let iter = 0;
    while (performance.now() < endAt) {
      const bodyStr = bodyFn ? bodyFn(wid, iter) : null;
      const bodyBuf = bodyStr ? Buffer.from(bodyStr, 'utf8') : null;
      const reqHeaders = bodyBuf
        ? { ...headers, 'Content-Length': bodyBuf.length }
        : headers;
      const r = await httpOnce(
        agent,
        { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: reqHeaders },
        bodyBuf
      );
      latencies.push(r.ms);
      if (r.status >= 200 && r.status < 400) ok += 1;
      else if (r.status === 503 || r.status === 429) shed += 1;
      else errors += 1;
      iter += 1;
    }
  };

  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)));
  const elapsedSec = (performance.now() - startAt) / 1000;
  agent.destroy();

  latencies.sort((a, b) => a - b);
  const total = latencies.length;
  return {
    concurrency,
    rps: Math.round(total / elapsedSec),
    ok,
    shed,
    errors,
    p50: percentile(latencies, 50).toFixed(2),
    p95: percentile(latencies, 95).toFixed(2),
    p99: percentile(latencies, 99).toFixed(2),
  };
}

async function getRootInviteToken(baseUrl, wsUrl) {
  const gRes = await fetch(`${baseUrl}/api/admin/graph?key=bench-key`);
  const g = await gRes.json();
  const rootToken = g.rootMemberToken;

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const t = setTimeout(() => reject(new Error('WS timeout getting invite token')), 4000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'auth_member', memberToken: rootToken }));
    });
    ws.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'member_authed') {
        ws.send(JSON.stringify({ type: 'create_invite_link', label: 'Bench' }));
      } else if (m.type === 'member_profile' && m.createdLink?.token) {
        clearTimeout(t);
        ws.close();
        resolve(m.createdLink.token);
      }
    });
    ws.addEventListener('error', reject);
  });
}

async function benchWsJoins(wsUrl, inviteToken, count = 150) {
  const latencies = [];
  let ok = 0;
  let errors = 0;
  const startAt = performance.now();
  const concurrency = 25;

  let nextIdx = 0;
  const runOne = () =>
    new Promise((resolve) => {
      const idx = nextIdx++;
      if (idx >= count) return resolve(false);
      const t0 = performance.now();
      const ws = new WebSocket(wsUrl);
      let done = false;
      const finish = (isOk) => {
        if (done) return;
        done = true;
        latencies.push(performance.now() - t0);
        if (isOk) ok += 1;
        else errors += 1;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        resolve(true);
      };
      const timer = setTimeout(() => finish(false), 4000);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'claim_invite', token: inviteToken, method: 'link', name: `B${idx}`, anonymous: false }));
      });
      ws.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'invite_admitted') {
          clearTimeout(timer);
          finish(true);
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        finish(false);
      });
    });

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (await runOne()) {
        /* keep going */
      }
    })
  );

  const elapsedSec = (performance.now() - startAt) / 1000;
  latencies.sort((a, b) => a - b);
  return {
    concurrency,
    rps: Math.round(latencies.length / elapsedSec),
    ok,
    shed: 0,
    errors,
    p50: percentile(latencies, 50).toFixed(2),
    p95: percentile(latencies, 95).toFixed(2),
    p99: percentile(latencies, 99).toFixed(2),
  };
}

function measureShellSizes() {
  const shellFiles = [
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
  let raw = 0;
  let gz = 0;
  let br = 0;
  const rows = [];
  for (const rel of shellFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const buf = fs.readFileSync(full);
    const g = zlib.gzipSync(buf, { level: 9 }).length;
    const b = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    raw += buf.length;
    gz += g;
    br += b;
    rows.push({ file: rel, raw: buf.length, gz: g, br: b });
  }
  return { raw, gz, br, rows };
}

async function main() {
  const srv = EXTERNAL_URL ? { baseUrl: EXTERNAL_URL, wsUrl: EXTERNAL_URL.replace(/^http/, 'ws') + '/ws', stop: async () => {} } : await bootTempServer();

  try {
    // Detect which state/cue endpoint exists (check content-type so SPA HTML fallback doesn't fool us)
    const cueProbe = await fetch(`${srv.baseUrl}/cue.bin`);
    const cueCt = cueProbe.headers.get('content-type') || '';
    const hasCue = (cueProbe.status === 200 || cueProbe.status === 304) && cueCt.includes('octet-stream');
    const cuePath = hasCue ? '/cue.bin' : '/api/config';
    const cueEtag = hasCue ? cueProbe.headers.get('etag') || '' : '';

    const joinProbe = await fetch(`${srv.baseUrl}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const joinCt = joinProbe.headers.get('content-type') || '';
    const hasHttpJoin = joinProbe.status !== 404 && joinCt.includes('application/json');

    const results = [];
    for (const c of [10, 50, 200]) {
      const r = await benchHttp({
        baseUrl: srv.baseUrl,
        reqPath: cuePath,
        headers: cueEtag ? { 'If-None-Match': cueEtag } : {},
        concurrency: c,
        durationSec: DURATION_SEC,
      });
      results.push({ target: `${cuePath}${cueEtag ? ' (304)' : ''}`, ...r });
    }

    // Shell HTML benchmark
    const htmlRes = await benchHttp({ baseUrl: srv.baseUrl, reqPath: '/', concurrency: 50, durationSec: DURATION_SEC });
    results.push({ target: 'GET /', ...htmlRes });

    // Joins benchmark (HTTP POST /api/join if P1 landed, else WS claim_invite baseline)
    const inviteToken = await getRootInviteToken(srv.baseUrl, srv.wsUrl);
    if (hasHttpJoin) {
      let seq = 0;
      for (const c of [20, 100]) {
        const jr = await benchHttp({
          baseUrl: srv.baseUrl,
          reqPath: '/api/join',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          bodyFn: () => {
            const id = ++seq;
            return JSON.stringify({
              invite: inviteToken,
              memberToken: `bench_token_${String(id).padStart(24, '0')}_cantare`,
              name: `Singer${id}`,
              method: 'link',
            });
          },
          concurrency: c,
          durationSec: DURATION_SEC,
        });
        results.push({ target: 'POST /api/join', ...jr });
      }
    } else {
      const wsJoin = await benchWsJoins(srv.wsUrl, inviteToken, 150);
      results.push({ target: 'WS claim_invite (P0 baseline)', ...wsJoin });
    }

    const shell = measureShellSizes();
    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    const sha = gitSha();

    const lines = [
      `## B1 Server Bench — ${nowIso} (\`${sha}\`, Node ${process.version})`,
      '',
      '| Endpoint | Conc | req/s | OK | 503/429 | Err | p50 ms | p95 ms | p99 ms |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...results.map(
        (r) => `| \`${r.target}\` | ${r.concurrency} | **${r.rps}** | ${r.ok} | ${r.shed} | ${r.errors} | ${r.p50} | ${r.p95} | ${r.p99} |`
      ),
      '',
      `**Singer shell payload (current):** ${(shell.raw / 1024).toFixed(1)} KB raw · ${(shell.gz / 1024).toFixed(1)} KB gzip · **${(shell.br / 1024).toFixed(1)} KB brotli** (budget: ≤ 30 KB br).`,
      '',
    ];

    const md = lines.join('\n');
    console.log(md);

    if (WRITE_MD) {
      const header = fs.existsSync(BENCH_MD)
        ? ''
        : '# Cantare Benchmarks (`team/BENCH.md`)\n\nMeasured locally on srv001 against isolated server instances. Budgets in `team/BRIEF.md`.\n\n';
      fs.appendFileSync(BENCH_MD, `${header}${md}\n`, 'utf8');
      console.log(`Appended to ${BENCH_MD}`);
    }
  } finally {
    await srv.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
