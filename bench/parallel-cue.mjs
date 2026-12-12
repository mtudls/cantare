// LEAD (0.18.0 design): what do N parallel kolędowania cost the origin?
//   node bench/parallel-cue.mjs            (about 40 s; prints one table per part)
// Part A, cue plane: one 48-byte cue per kolędowanie at /cue/<id>.bin, built with the real encoder and memoised
//   until its state changes. The load is what a CDN with s-maxage=1 lets through: every edge location asks for
//   every cue once a second (POPS × N req/s), however many singers poll the edge.
// Part B, live plane: 2000 sockets split over N kolędowania; every kolędowanie gets ACTIONS conductor actions a
//   second and the state is written to its own sockets only. Shows that fan-out follows the total number of
//   people, not the number of kolędowania.
// The server runs in a child process, so its CPU is measured apart from the load generator.
import http from 'node:http';
import net from 'node:net';
import { fork } from 'node:child_process';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { encodeCue } from '../server/cue.js';

const POPS = Number(process.env.POPS) || 5; // edge locations that serve one event in Poland (generous)
const SECONDS = Number(process.env.SECONDS) || 4;
const ACTIONS = 2; // conductor actions per second per kolędowanie (Dyrygent taps are the worst case)
const SOCKETS = 2000;
const pct = (a, p) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

if (process.argv[2] === 'server') {
  const state = (i) => ({ isPlaying: true, mode: 'rhythm', startedAtServerMs: Date.now() - i, startBeat: i % 64, bpm: 96, tempoScale: 1, manualLineIndex: 0, manualWordIndex: -1 });
  const sessions = new Map(); // id -> { state, seq, buf }
  const rooms = new Map(); // id -> Set<socket>
  const cue = (id) => {
    let s = sessions.get(id);
    if (!s) sessions.set(id, (s = { state: state(Number(id) || 0), seq: 1, buf: null }));
    if (!s.buf) s.buf = encodeCue({ state: s.state, seq: s.seq, carolNo: 1, live: true, now: Date.now(), vers: { appVer: 18, packVer: 1, configVer: 1 } });
    return s.buf;
  };
  const loop = monitorEventLoopDelay({ resolution: 1 });
  http
    .createServer((req, res) => {
      const m = /^\/cue\/(\d+)\.bin$/.exec(req.url);
      if (!m) return res.writeHead(404).end();
      const buf = cue(m[1]);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=0, s-maxage=1', 'Content-Length': buf.length });
      res.end(buf);
    })
    .listen(0, '127.0.0.1', function () {
      const tcp = net.createServer((sock) => {
        sock.once('data', (d) => {
          const id = String(d).trim();
          if (!rooms.has(id)) rooms.set(id, new Set());
          rooms.get(id).add(sock);
        });
        sock.on('error', () => {});
      });
      tcp.listen(0, '127.0.0.1', () => process.send({ http: this.address().port, tcp: tcp.address().port }));
    });
  let cpu0 = null;
  process.on('message', (m) => {
    if (m.cmd === 'start') {
      loop.reset();
      loop.enable();
      cpu0 = process.cpuUsage();
    } else if (m.cmd === 'act') {
      // one conductor action in kolędowanie m.id: new state, cue dropped, state written to that room only
      const s = sessions.get(m.id) || (cue(m.id), sessions.get(m.id));
      s.seq += 1;
      s.buf = null;
      const payload = JSON.stringify({ type: 'state_sync', state: s.state, seq: s.seq, serverTime: Date.now(), sentAt: m.t }) + '\n';
      for (const sock of rooms.get(m.id) || []) sock.write(payload);
    } else if (m.cmd === 'stop') {
      const c = process.cpuUsage(cpu0);
      loop.disable();
      process.send({ cpuMs: (c.user + c.system) / 1000, loopP99: loop.percentile(99) / 1e6, loopMax: loop.max / 1e6 });
      for (const set of rooms.values()) for (const sock of set) sock.destroy();
      rooms.clear();
    } else if (m.cmd === 'exit') process.exit(0);
  });
} else {
  const child = fork(new URL(import.meta.url).pathname, ['server']);
  const once = () => new Promise((r) => child.once('message', r));
  const ports = await once();
  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
  const get = (id) =>
    new Promise((resolve) => {
      const t = performance.now();
      http.get({ host: '127.0.0.1', port: ports.http, path: `/cue/${id}.bin`, agent }, (res) => {
        res.resume();
        res.on('end', () => resolve(performance.now() - t));
      }).on('error', () => resolve(NaN));
    });
  const measure = async (run) => {
    child.send({ cmd: 'start' });
    const out = await run();
    child.send({ cmd: 'stop' });
    return { ...out, ...(await once()) };
  };
  const row = (o) => console.log(Object.entries(o).map(([k, v]) => `${k} ${typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : v}`).join(' | '));

  console.log(`A. cue plane: POPS=${POPS} edge locations revalidate every cue once a second, ${SECONDS} s per row`);
  for (const n of [1, 10, 100, 1000, 5000]) {
    const r = await measure(async () => {
      const lat = [];
      const jobs = [];
      const t0 = performance.now();
      for (let s = 0; s < SECONDS; s += 1) {
        for (let i = 0; i < n * POPS; i += 1) jobs.push(get(i % n).then((ms) => lat.push(ms)));
        child.send({ cmd: 'act', id: String(s % n), t: 0 }); // a state change keeps the memo honest
        await new Promise((res) => setTimeout(res, Math.max(0, (s + 1) * 1000 - (performance.now() - t0))));
      }
      await Promise.all(jobs);
      const ok = lat.filter((x) => !Number.isNaN(x));
      return { kolędowania: n, 'req/s': n * POPS, failed: lat.length - ok.length, 'p50 ms': pct(ok, 0.5), 'p99 ms': pct(ok, 0.99) };
    });
    row({ ...r, 'server CPU %': (r.cpuMs / (SECONDS * 1000)) * 100, 'loop p99 ms': r.loopP99, cpuMs: undefined, loopP99: undefined, loopMax: undefined });
  }

  console.log(`\nB. live plane: ${SOCKETS} sockets over N kolędowania, ${ACTIONS} actions/s in each, ${SECONDS} s per row`);
  for (const n of [1, 10, 100, 500]) {
    const socks = [];
    const delays = [];
    await Promise.all(
      Array.from({ length: SOCKETS }, (_, i) =>
        new Promise((resolve) => {
          const s = net.connect(ports.tcp, '127.0.0.1', () => {
            s.write(String(i % n));
            resolve();
          });
          let rest = '';
          s.on('data', (d) => {
            const lines = (rest + d).split('\n');
            rest = lines.pop();
            for (const l of lines) delays.push(Date.now() - JSON.parse(l).sentAt);
          });
          s.on('error', () => {});
          socks.push(s);
        })
      )
    );
    await new Promise((res) => setTimeout(res, 300));
    const r = await measure(async () => {
      const gap = 1000 / (n * ACTIONS);
      const total = n * ACTIONS * SECONDS;
      const t0 = performance.now();
      for (let k = 0; k < total; k += 1) {
        child.send({ cmd: 'act', id: String(k % n), t: Date.now() });
        const wait = (k + 1) * gap - (performance.now() - t0);
        if (wait > 1) await new Promise((res) => setTimeout(res, wait));
      }
      await new Promise((res) => setTimeout(res, 500));
      return { kolędowania: n, 'people each': SOCKETS / n, 'actions/s': n * ACTIONS, 'messages/s': SOCKETS * ACTIONS, delivered: delays.length, 'p50 ms': pct(delays, 0.5), 'p99 ms': pct(delays, 0.99) };
    });
    row({ ...r, 'server CPU %': (r.cpuMs / ((SECONDS + 0.5) * 1000)) * 100, 'loop p99 ms': r.loopP99, cpuMs: undefined, loopP99: undefined, loopMax: undefined });
    for (const s of socks) s.destroy();
    await new Promise((res) => setTimeout(res, 300));
  }
  child.send({ cmd: 'exit' });
  agent.destroy();
}
