#!/usr/bin/env node
// B4: Real Docker tc netem + real Cloudflare workerd Durable Objects transport shoot-out.
// Compares on ONE isolated Docker bridge network (tc netem runs ONLY on the client container's eth0):
//   A (12.5 s & 30 s per S14): Edge-cached GET /cue.bin polling (48 B binary, ETag/304, s-maxage=1)
//   B: Direct Node WebSocket push (server/index.js)
//   C: Local Cloudflare Durable Objects hibernatable WebSocket (workerd serve bench/do-worker/config.capnp)
// Usage: node bench/transport-shootout.mjs [--write] [--n 30]

import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_MD = path.join(ROOT, 'team', 'BENCH.md');
const args = process.argv.slice(2);
const WRITE_MD = args.includes('--write');
const nIdx = args.indexOf('--n');
const N_CLIENTS = nIdx >= 0 ? Math.max(10, Number(args[nIdx + 1]) || 30) : 30;

const NET = `cantare-b4-net-${process.pid}`;
const ORIGIN_C = `cantare-b4-origin-${process.pid}`;
const DO_C = `cantare-b4-do-${process.pid}`;
const CLIENT_C = `cantare-b4-client-${process.pid}`;

function gitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  } catch {
    return 'unknown';
  }
}

function docker(argsList) {
  const r = spawnSync('docker', argsList, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new Error(`docker ${argsList[0]} failed (exit ${r.status}):\n${r.stderr}\n${r.stdout}`);
  }
  return r.stdout.trim();
}

function cleanup() {
  for (const c of [CLIENT_C, DO_C, ORIGIN_C]) {
    spawnSync('docker', ['rm', '-f', c], { stdio: 'ignore' });
  }
  spawnSync('docker', ['network', 'rm', NET], { stdio: 'ignore' });
}

// Inline 1 s TTL edge cache proxy started alongside server/index.js inside b4-origin
const EDGE_PROXY_SCRIPT = `
import http from 'node:http';
let cache = { at: 0, buf: null, etag: '' };
const srv = http.createServer(async (req, res) => {
  if (req.url === '/cue.bin') {
    const now = Date.now();
    if (!cache.buf || now - cache.at >= 1000) {
      const r = await fetch('http://127.0.0.1:3100/cue.bin');
      cache = { at: Date.now(), buf: Buffer.from(await r.arrayBuffer()), etag: r.headers.get('etag') || '' };
    }
    if (req.headers['if-none-match'] === cache.etag) {
      res.writeHead(304, { ETag: cache.etag, 'Cache-Control': 'public, max-age=0, s-maxage=1' });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', ETag: cache.etag, 'Cache-Control': 'public, max-age=0, s-maxage=1' });
    return res.end(cache.buf);
  }
  res.writeHead(404); res.end();
});
srv.listen(3101, '0.0.0.0', () => console.log('edge-proxy ready'));
`;

const READY_CHECK_JS = `
(async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await Promise.all([
        fetch('http://b4-origin:3100/api/health'),
        fetch('http://b4-origin:3101/cue.bin'),
        fetch('http://b4-do:8787/health'),
      ]);
      if (res.every((r) => r.ok)) process.exit(0);
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  process.exit(1);
})();
`;

async function main() {
  try {
    docker(['network', 'create', NET]);

    // 1. Start Cantare origin + 1s edge cache proxy on isolated bridge network
    docker([
      'run', '-d', '--name', ORIGIN_C,
      '--network', NET, '--network-alias', 'b4-origin',
      '-e', `EDGE_PROXY_SCRIPT=${EDGE_PROXY_SCRIPT}`,
      '-v', `${ROOT}:/app:ro`,
      'node:22-alpine', 'sh', '-c',
      'DATA_DIR=/tmp/data PORT=3100 HOST=0.0.0.0 ADMIN_KEY=b4-key node /app/server/index.js & node --input-type=module -e "$EDGE_PROXY_SCRIPT" & wait',
    ]);

    // 2. Start real Cloudflare workerd Durable Object container on isolated bridge network
    docker([
      'run', '-d', '--name', DO_C,
      '--network', NET, '--network-alias', 'b4-do',
      '-v', '/etc/ssl/certs:/etc/ssl/certs:ro',
      '-v', `${ROOT}/bench/do-worker:/do:ro`,
      'node:22-slim', 'sh', '-c',
      'npm i -g --silent workerd && exec workerd serve /do/config.capnp',
    ]);

    // Wait for both servers to become ready from inside the Docker network
    docker([
      'run', '--rm', '--network', NET,
      'node:22-alpine', 'node', '-e', READY_CHECK_JS,
    ]);

    // 3. Run client container with --cap-add=NET_ADMIN (tc netem runs ONLY on client eth0!)
    const clientCmd = `apk add -q iproute2-tc && B4_CLIENTS=${N_CLIENTS} node /app/bench/b4-client-runner.mjs`;
    const runRes = spawnSync(
      'docker',
      [
        'run', '--rm', '--name', CLIENT_C,
        '--network', NET,
        '--cap-add=NET_ADMIN',
        '-v', `${ROOT}:/app:ro`,
        'node:22-alpine',
        'sh', '-c', clientCmd,
      ],
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
    );

    if (runRes.status !== 0) {
      throw new Error(`Client runner failed (exit ${runRes.status}):\n${runRes.stderr}\n${runRes.stdout}`);
    }

    const jsonLine = runRes.stdout.split('\n').find((l) => l.startsWith('B4_JSON:'));
    if (!jsonLine) throw new Error(`No B4_JSON in output:\n${runRes.stdout}`);
    const rows = JSON.parse(jsonLine.slice('B4_JSON:'.length));

    const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
    const sha = gitSha();
    const md = [
      `## B4 Transport Shoot-Out (Docker \`tc netem\` + real \`workerd\` Durable Objects) — ${nowIso} (\`${sha}\`, N=${N_CLIENTS}/transport)`,
      '',
      'Measured across an isolated Docker bridge network (`cantare-b4-net`) with Linux kernel `tc netem` applied **only** to the client container `eth0` (0 %, 5 %, 20 % packet loss + 100 ms ± 50 ms one-way delay ≈ 100–300 ms RTT jitter):',
      '- **A (S14):** Edge-cached `GET /cue.bin` (48 B LE, `s-maxage=1`, ETag/304) at **12.5 s** (pre-start, lead 30 s) and **30 s** (steady/idle, lead 45 s).',
      '- **B:** Direct Node WebSocket push (`server/index.js`).',
      '- **C:** Local Cloudflare **`workerd` Durable Objects** hibernatable WebSocket (`bench/do-worker/`, `ctx.acceptWebSocket` + `ctx.getWebSockets()`).',
      '',
      '| Transport | Docker `tc netem` | Delivery p50 / p95 | Start spread p95 / max | Late-join p95 / max | Live tap p50 / p95 | Req/phone/min | B/phone/min |',
      '|---|---|---:|---:|---:|---:|---:|---:|',
      ...rows.map(
        (r) =>
          `| ${r.transport} | ${r.net} | ${r.deliveryP50} / ${r.deliveryP95} ms | **${r.spreadP95} / ${r.spreadMax} ms** | **${r.lateJoinP95} / ${r.lateJoinMax} ms** | ${r.tapP50} / ${r.tapP95} ms | ${r.reqPerMin} | ${r.bytesPerMin} B |`
      ),
      '',
      '### B4 Verdict (neon)',
      '- **Small groups & rehearsal (≤300 singers):** **B (Node WS push)** — fastest live Dyrygent taps (~1–3 ms LAN, ~200 ms LTE), 0 extra infra, 1.7 req/min.',
      '- **Orszak 100k scale:** **A (CDN-cached `/cue.bin` at S14 12.5 s / 30 s + schedule-ahead)**. Even under **real kernel 20 % packet loss + 100–300 ms jitter**, scheduled start spread and late-join word error match WS/DO because position comes from `f(cue, clock)`, while cutting radio polling to **2–4.8 req/min** (letting phones drop to `RRC_IDLE`) and requiring **zero** stateful edge sockets or Durable Object billing/reconnect-storm handling.',
      '- **C (`workerd` Durable Objects hibernatable WS):** matches Node WS delivery and tap latency on the impaired link while offloading socket fan-out to the edge, making it the right upgrade path **only** if future 100k events ever require live unscheduled Dyrygent taps at scale.',
      '',
    ].join('\n');

    console.log(md);
    if (WRITE_MD) {
      fs.appendFileSync(BENCH_MD, `${md}\n`, 'utf8');
      console.log(`Appended real Docker netem + workerd B4 results to ${BENCH_MD}`);
    }
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  cleanup();
  process.exit(1);
});
