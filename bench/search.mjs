#!/usr/bin/env node
// Q4: full-text carol search bench (public/js/carol-search.js) on the full corpus (5 timed + seed pack).
//   node bench/search.mjs            Node timing, also shown ×6 (the "6× CPU" phone estimate)
//   node bench/search.mjs --browser  plus headless Chrome at 6× CPU throttle: the conductor songbook,
//                                    per keystroke including DOM render and layout (needs docker image
//                                    chromedp/headless-shell:stable; run alone, like tests/e2e)
// Prints a Markdown block for team/BENCH.md.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildIndex, search } from '../public/js/carol-search.js';
import { CAROLS } from '../public/js/carols.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SLOW = 6;
// Typed one character at a time; each prefix is one keystroke.
const PHRASES = ['bog sie rodzi moc truchleje', 'w zlobie lezy', 'cicha noc swieta noc', 'lulajze jezuniu', 'gdy sie chrystus rodzi', 'pasterze mili', 'a', 'zzzz qqq'];

export function corpus() {
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/seed/koledy.json'), 'utf8'));
  const list = Array.isArray(seed) ? seed : seed.carols;
  const timed = new Set(CAROLS.map((c) => c.id));
  return CAROLS.concat(list.filter((c) => !timed.has(c.id)));
}

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const f1 = (x) => x.toFixed(2);

if (process.argv.includes('--mem-child')) {
  const docs = corpus();
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const idx = buildIndex(docs);
  global.gc();
  const after = process.memoryUsage().heapUsed;
  console.log(JSON.stringify({ bytes: after - before, words: idx.words.length, keep: !!idx }));
  process.exit(0);
}

function nodeBench() {
  const docs = corpus();
  const t0 = performance.now();
  const first = buildIndex(docs);
  const cold = performance.now() - t0;
  const builds = [];
  for (let i = 0; i < 20; i += 1) {
    const t = performance.now();
    buildIndex(docs);
    builds.push(performance.now() - t);
  }
  const keys = [];
  let firstPass = null;
  for (let rep = 0; rep < 5; rep += 1) {
    const pass = [];
    for (const phrase of PHRASES) {
      for (let k = 1; k <= phrase.length; k += 1) {
        const t = performance.now();
        search(first, phrase.slice(0, k), { limit: 50 });
        pass.push(performance.now() - t);
      }
    }
    if (rep === 0) firstPass = pass;
    keys.push(...pass);
  }
  const mem = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--mem-child'], { encoding: 'utf8' });
  const m = JSON.parse(mem.stdout);
  const lines = first.docs.reduce((s, d) => s + d.lines.length, 0);
  return {
    docs: docs.length,
    lines,
    words: m.words,
    memMB: m.bytes / 1048576,
    cold,
    build: pct(builds, 0.5),
    keystrokes: keys.length / 5,
    cold95: pct(firstPass, 0.95),
    coldMax: Math.max(...firstPass),
    p50: pct(keys, 0.5),
    p95: pct(keys, 0.95),
    max: Math.max(...keys),
  };
}

async function browserBench() {
  const { startServer } = await import('../tests/helpers.js');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const srv = await startServer({ ADMIN_KEY: 'bench-key' });
  try {
    execSync('docker rm -f cantare-search-bench 2>/dev/null');
  } catch {}
  spawn('docker', ['run', '--rm', '--name', 'cantare-search-bench', '--network', 'host', 'chromedp/headless-shell:stable', '--remote-debugging-port=9334'], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 60 && !ver; i += 1) {
    try {
      ver = await (await fetch('http://127.0.0.1:9334/json/version')).json();
    } catch {
      await sleep(250);
    }
  }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params, sessionId }));
    });
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
    const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)).result.value;
    const go = async (url) => {
      await send('Page.navigate', { url: srv.base + url }, sessionId);
      await sleep(1500);
    };
    const adm = await (await fetch(srv.base + '/api/admin/graph', { headers: { 'x-admin-key': 'bench-key' } })).json();
    const ot = await (await fetch(srv.base + '/api/admin/owner-ticket', { method: 'POST', headers: { 'x-admin-key': 'bench-key' } })).json();
    await go('/?rootToken=' + adm.rootMemberToken);
    await go(ot.path);
    await sleep(2000); // pack loads 1.5 s after the shell settles
    await ev(`document.getElementById('btn-open-songbook').click()`);
    const rows = await ev(`document.querySelectorAll('#song-list .song-item').length`);
    await send('Emulation.setCPUThrottlingRate', { rate: SLOW }, sessionId);
    // First focus: module import + index build (the build runs in a 0 ms timeout after the import).
    const focus = await ev(`(async()=>{const i=document.getElementById('song-search'); const t=performance.now(); i.focus(); while(!performance.getEntriesByType('resource').some(r=>r.name.includes('carol-search'))) await new Promise(r=>setTimeout(r,5)); const lt=[]; new PerformanceObserver(l=>lt.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'}); await new Promise(r=>setTimeout(r,800)); return {importMs: performance.getEntriesByType('resource').find(r=>r.name.includes('carol-search')).responseEnd - t, longTasks: lt};})()`);
    const typed = await ev(`(()=>{const i=document.getElementById('song-search'); const ts=[]; const phrases=${JSON.stringify(PHRASES)}; for (let rep=0; rep<3; rep++) for (const p of phrases) for (let k=1;k<=p.length;k++){ i.value=p.slice(0,k); const t=performance.now(); i.dispatchEvent(new Event('input')); document.body.offsetHeight; ts.push(performance.now()-t); window.__q=(window.__q||[]); window.__q.push([rep,i.value,performance.now()-t]);} return ts;})()`);
    const slowest = await ev(`window.__q.sort((a,b)=>b[2]-a[2]).slice(0,5).map(([r,q,ms])=>'pass '+(r+1)+' "'+q+'" '+ms.toFixed(1)+' ms').join('; ')`);
    const build = await ev(`(async()=>{const m=await import('/js/carol-search.js'); const meta=await (await fetch('/data/pack-meta.json')).json(); const pk=await (await fetch(meta.url)).json(); const ts=[]; for(let i=0;i<5;i++){const t=performance.now(); m.buildIndex(pk); ts.push(performance.now()-t);} return ts;})()`);
    await send('Emulation.setCPUThrottlingRate', { rate: 1 }, sessionId);
    return { rows, focus, slowest, build: pct(build, 0.5), p50: pct(typed, 0.5), p95: pct(typed, 0.95), max: Math.max(...typed), n: typed.length / 3 };
  } finally {
    ws.close();
    try {
      execSync('docker rm -f cantare-search-bench 2>/dev/null');
    } catch {}
    await srv.stop();
  }
}

const n = nodeBench();
const sha = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  } catch {
    return '?';
  }
})();
console.log(`## Q4 carol search (opus) — ${new Date().toISOString().slice(0, 19)}Z (\`${sha}\`, Node ${process.version})\n`);
console.log(`Corpus: ${n.docs} carols, ${n.lines} lyric lines, ${n.words} distinct folded words. ${n.keystrokes} keystrokes per pass (${PHRASES.length} phrases typed letter by letter), 5 passes.\n`);
console.log('| Metric | Node 1× | ×6 (phone estimate) | Budget |');
console.log('|---|---:|---:|---|');
console.log(`| Index build (first, cold JIT) | ${f1(n.cold)} ms | ${f1(n.cold * SLOW)} ms | off the keystroke path (built on focus) |`);
console.log(`| Index build (median of 20) | ${f1(n.build)} ms | ${f1(n.build * SLOW)} ms | |`);
console.log(`| Search per keystroke, first pass p95 / max | ${f1(n.cold95)} / ${f1(n.coldMax)} ms | ${f1(n.cold95 * SLOW)} / ${f1(n.coldMax * SLOW)} ms | < 16 ms incl. render |`);
console.log(`| Search per keystroke, all passes p50 / p95 / max | ${f1(n.p50)} / ${f1(n.p95)} / ${f1(n.max)} ms | ${f1(n.p50 * SLOW)} / ${f1(n.p95 * SLOW)} / ${f1(n.max * SLOW)} ms | < 16 ms incl. render |`);
console.log(`| Index memory (heap retained) | ${n.memMB.toFixed(2)} MB | | |`);
if (process.argv.includes('--browser')) {
  const b = await browserBench();
  console.log(`\nHeadless Chrome, 360×640, **6× CPU throttle**, conductor songbook (${b.rows} carols), ${b.n} keystrokes × 3, each timed from the input event through DOM render and a forced layout:\n`);
  console.log('| Metric | 6× CPU | Budget |');
  console.log('|---|---:|---|');
  console.log(`| Keystroke incl. render + layout p50 / p95 / max | ${f1(b.p50)} / ${f1(b.p95)} / ${f1(b.max)} ms | < 16 ms |`);
  console.log(`| Slowest keystrokes | ${b.slowest} | |`);
  console.log(`| Index build in page (median of 5) | ${f1(b.build)} ms | on focus, not per keystroke |`);
  console.log(`| First focus: carol-search.js fetched after | ${f1(b.focus.importMs)} ms | |`);
  console.log(`| Long tasks (>50 ms) in the 800 ms after first focus | ${b.focus.longTasks.length ? b.focus.longTasks.map((d) => Math.round(d)).join(', ') + ' ms' : 'none'} | |`);
}
