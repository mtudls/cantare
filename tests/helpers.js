// Shared test helpers: boot an isolated server (free port, temp data dir) and a WS client with a message queue.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/**
 * Start server/index.js in its own temp DATA_DIR. Never touches the repo's data/.
 * @param {Record<string,string>} [env] extra env (ADMIN_PIN, ADMIN_KEY, ...)
 * @returns {Promise<{base:string, wsUrl:string, dataDir:string, port:number, logs:()=>string, openWs:Function, restart:Function, stop:Function}>}
 */
export async function startServer(env = {}) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cantare-test-'));
  let out = '';
  let proc;

  const boot = () =>
    new Promise((resolve, reject) => {
      proc = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
        cwd: ROOT,
        env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, GRAPH_FLUSH_MS: '50', ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const t = setTimeout(() => reject(new Error(`Server boot timeout\n${out}`)), 5000);
      const onData = (d) => {
        out += d.toString();
        if (out.includes('listening')) {
          clearTimeout(t);
          resolve();
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', (d) => (out += d.toString()));
      proc.on('exit', (c) => {
        clearTimeout(t);
        reject(new Error(`Server exited ${c}\n${out}`));
      });
    });

  const stopProc = () =>
    new Promise((resolve) => {
      if (!proc || proc.exitCode !== null) return resolve();
      proc.removeAllListeners('exit');
      proc.on('exit', () => resolve());
      proc.kill();
    });

  await boot();
  const base = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  return {
    base,
    wsUrl,
    dataDir,
    port,
    logs: () => out,
    openWs: () => openWs(wsUrl),
    /** Restart the process on the same port and data dir (persistence tests). */
    restart: async () => {
      await stopProc();
      await boot();
    },
    stop: async () => {
      await stopProc();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** WS client: ws.nextMsg(pred) resolves with the first queued/incoming message matching pred. Raw "0"/"1" frames arrive as {_raw}. */
export function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const m = ev.data === '0' || ev.data === '1' ? { _raw: ev.data } : JSON.parse(ev.data);
      const idx = waiters.findIndex((w) => !w.pred || w.pred(m));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        clearTimeout(w.t);
        w.res(m);
        return;
      }
      queue.push(m);
    });
    ws.nextMsg = (pred, ms = 4000) =>
      new Promise((res, rej) => {
        const qIdx = queue.findIndex((m) => !pred || pred(m));
        if (qIdx >= 0) return res(queue.splice(qIdx, 1)[0]);
        const w = { pred, res, t: 0 };
        w.t = setTimeout(() => {
          waiters.splice(waiters.indexOf(w), 1); // a timed-out waiter must not swallow a later message
          rej(new Error(`WS message timeout: ${String(pred).slice(0, 140)}`));
        }, ms);
        waiters.push(w);
      });
    ws.sendJson = (o) => ws.send(JSON.stringify(o));
    ws.addEventListener('open', () => resolve(ws));
    ws.addEventListener('error', reject);
  });
}

/**
 * Every persisted graph record (snapshot + journal objects), after the 50 ms test flush interval.
 * @returns {Promise<{nodes:object[], text:string}>}
 */
export async function graphFiles(dataDir) {
  await new Promise((r) => setTimeout(r, 150));
  let text = '';
  const nodes = [];
  const snap = path.join(dataDir, 'invite-graph.json');
  if (fs.existsSync(snap)) {
    const t = fs.readFileSync(snap, 'utf8');
    text += t;
    nodes.push(...JSON.parse(t).nodes);
  }
  const jd = path.join(dataDir, 'graph-journal');
  if (fs.existsSync(jd)) {
    for (const f of fs.readdirSync(jd).sort()) {
      const t = fs.readFileSync(path.join(jd, f), 'utf8');
      text += t;
      for (const line of t.split('\n')) {
        if (!line) continue;
        const r = JSON.parse(line);
        if (r.o === 'n') nodes.push(r.v);
      }
    }
  }
  return { nodes, text };
}

export async function json(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Not JSON (${res.status}): ${text.slice(0, 200)}`);
  }
}
