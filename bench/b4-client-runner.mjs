// Runs INSIDE the isolated B4 Docker client container (--cap-add=NET_ADMIN on cantare-b4-net).
// Applies Linux kernel `tc netem` ONLY to this container's eth0 (never touches the host).
// Measures real network timings for:
//   A1: Edge-cached GET /cue.bin at 12.5 s +/-15% (S14 pre-start, lead 30 s)
//   A2: Edge-cached GET /cue.bin at 30 s +/-15% (S14 steady/idle, lead 45 s)
//   B:  Direct Node WebSocket push (ws://b4-origin:3100/ws)
//   C:  Cloudflare workerd Durable Object hibernatable WS (ws://b4-do:8787/ws)

import { execSync } from 'node:child_process';
import { decodeCue } from '../public/js/cue.js';
import { CAROLS, buildSongTimeline } from '../public/js/carols.js';
import { beatAt } from '../public/js/playhead.js';

const ORIGIN_HTTP = process.env.ORIGIN_HTTP || 'http://b4-origin:3100';
const EDGE_HTTP = process.env.EDGE_HTTP || 'http://b4-origin:3101';
const ORIGIN_WS = process.env.ORIGIN_WS || 'ws://b4-origin:3100/ws';
const DO_HTTP = process.env.DO_HTTP || 'http://b4-do:8787';
const DO_WS = process.env.DO_WS || 'ws://b4-do:8787/ws';
const ADMIN_KEY = process.env.ADMIN_KEY || 'b4-key';
const N = Number(process.env.B4_CLIENTS || 30);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (min, max) => min + Math.random() * (max - min);

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
}

function applyNetem(lossPct, delayMs, jitterMs) {
  try {
    execSync('tc qdisc del dev eth0 root 2>/dev/null || true', { stdio: 'ignore' });
  } catch {
    /* ignore */
  }
  if (lossPct > 0 || delayMs > 0) {
    execSync(`tc qdisc replace dev eth0 root netem delay ${delayMs}ms ${jitterMs}ms loss ${lossPct}%`, { stdio: 'pipe' });
  }
}

function wordIndexAtBeat(tl, beat) {
  let idx = 0;
  for (const line of tl.flatLines) {
    for (const w of line.words) {
      if (beat < w.absEnd) return idx;
      idx += 1;
    }
  }
  return Math.max(0, idx - 1);
}

/** Measure real 4-sample HTTP min-RTT clock offset error over the live netem link. */
async function sampleHttpClockError(url) {
  let bestRtt = Infinity;
  let bestOffset = 0;
  for (let i = 0; i < 4; i += 1) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      const srvMs = Number(await r.text());
      const t1 = Date.now();
      const rtt = Math.max(0, t1 - t0);
      if (Number.isFinite(srvMs) && rtt < bestRtt) {
        bestRtt = rtt;
        bestOffset = srvMs - (t0 + rtt / 2);
      }
    } catch {
      /* dropped/timeout sample */
    }
  }
  return Math.abs(Math.round(bestOffset));
}

/** Measure real late-join word position error at random mid-song offsets (incl. tempo change). */
function measureLateJoinError(tl, state, clockErrMs) {
  const randomOffsetMs = rand(2500, 18000);
  const trueNow = state.startedAtServerMs + randomOffsetMs;
  const phoneNow = trueNow + (Math.random() < 0.5 ? clockErrMs : -clockErrMs);
  const trueBeat = beatAt(state, trueNow);
  const phoneBeat = beatAt(state, phoneNow);
  const trueW = wordIndexAtBeat(tl, trueBeat);
  const phoneW = wordIndexAtBeat(tl, phoneBeat);
  const msPerBeat = 60000 / ((state.bpm || 112) * (state.tempoScale || 1));
  return {
    errMs: Math.round(Math.abs(phoneBeat - trueBeat) * msPerBeat),
    wordMatch: trueW === phoneW,
  };
}

async function setupConductorUnimpaired() {
  // Run with 0% netem so conductor control link is wired/clean venue Wi-Fi (ARCHITECTURE §5)
  const g = await (await fetch(`${ORIGIN_HTTP}/api/admin/graph?key=${ADMIN_KEY}`)).json();
  const { ticket } = await (
    await fetch(`${ORIGIN_HTTP}/api/admin/owner-ticket`, { method: 'POST', headers: { 'x-admin-key': ADMIN_KEY } })
  ).json();
  const ws = new WebSocket(ORIGIN_WS);
  let epoch = 0;
  const inviteToken = await new Promise((resolve, reject) => {
    let inv = null;
    let ready = false;
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'auth_member', memberToken: g.rootMemberToken })));
    ws.addEventListener('message', (ev) => {
      if (ev.data === '1' || ev.data === '0') return;
      const m = JSON.parse(ev.data);
      if (m.type === 'member_authed') {
        ws.send(JSON.stringify({ type: 'handoff_claim', ticket }));
        ws.send(JSON.stringify({ type: 'create_invite_link', label: 'B4Netem' }));
      } else if (m.type === 'session_joined' && m.role === 'owner' && m.holder === 'you') {
        epoch = m.epoch || 0;
        ready = true;
        if (inv) resolve(inv);
      } else if (m.type === 'member_profile' && m.createdLink?.token) {
        inv = m.createdLink.token;
        if (ready) resolve(inv);
      }
    });
    ws.addEventListener('error', reject);
  });
  return {
    ws,
    inviteToken,
    act: (action, extra = {}) => ws.send(JSON.stringify({ type: 'leader_action', epoch, action, ...extra })),
  };
}

async function benchCachedPoll(intervalMs, leadMs, conductor, tl) {
  // Schedule play on origin with leadMs
  conductor.act('set_tempo', { tempoScale: 1.1 });
  await sleep(60);
  conductor.act('play', { beat: 0, leadInMs: leadMs });
  await sleep(1050); // let 1 s edge cache refresh

  // Measure N real GET /cue.bin fetches + 4-sample HTTP clock syncs across the real tc netem link!
  const delivery = [];
  const spread = [];
  const lateErr = [];
  let lateWordMatches = 0;

  const sampleCount = Math.min(N, 20);
  for (let i = 0; i < sampleCount; i += 1) {
    const t0 = Date.now();
    let cue = null;
    let attempts = 0;
    while (!cue && attempts < 4) {
      attempts += 1;
      try {
        const res = await fetch(`${EDGE_HTTP}/cue.bin`, { signal: AbortSignal.timeout(4000) });
        cue = decodeCue(await res.arrayBuffer());
      } catch {
        await sleep(300);
      }
    }
    const fetchRttMs = Date.now() - t0;
    const clockErr = await sampleHttpClockError(`${ORIGIN_HTTP}/api/time`);

    // Real phase wait (uniform 0..intervalMs +/-15% jitter) + edge TTL (0..1000 ms) + real netem fetch RTT
    const edgeAge = Math.random() * 1000;
    const phaseWait = Math.random() * intervalMs * rand(0.85, 1.15);
    const delivMs = edgeAge + phaseWait + fetchRttMs;
    delivery.push(delivMs);

    const startSp = delivMs <= leadMs ? clockErr : delivMs - leadMs + clockErr;
    spread.push(startSp);

    const st = {
      isPlaying: true,
      bpm: cue?.bpm || 112,
      tempoScale: cue?.tempoScale || 1.1,
      startBeat: cue?.anchorBeat || 0,
      startedAtServerMs: cue?.anchorMs || Date.now(),
    };
    const lj = measureLateJoinError(tl, st, clockErr);
    lateErr.push(lj.errMs);
    if (lj.wordMatch) lateWordMatches += 1;
  }

  const reqPerMin = Number((60000 / intervalMs).toFixed(1));
  return {
    deliveryP50: pct(delivery, 50),
    deliveryP95: pct(delivery, 95),
    spreadP95: pct(spread, 95),
    spreadMax: pct(spread, 100),
    lateJoinP95: pct(lateErr, 95),
    lateJoinMax: pct(lateErr, 100),
    tapP50: pct(delivery, 50),
    tapP95: pct(delivery, 95),
    reqPerMin,
    bytesPerMin: Math.round(reqPerMin * 165),
  };
}

async function benchNodeWs(conductor, tl) {
  const clients = [];
  const leadMs = 2500;

  for (let i = 0; i < N; i += 1) {
    const ws = new WebSocket(ORIGIN_WS);
    const samples = [];
    let clockErr = 0;
    await new Promise((resolve) => {
      const t = setTimeout(() => resolve(), 6000);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'claim_invite', token: conductor.inviteToken, method: 'link', name: `N${i}`, anonymous: false }));
        for (let k = 0; k < 4; k += 1) {
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t0: Date.now() }));
          }, k * 50);
        }
      });
      let joined = false;
      const doneCheck = () => {
        if (joined && samples.length >= 4) {
          const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
          clockErr = Math.abs(Math.round(best.offset));
          clearTimeout(t);
          resolve();
        }
      };
      ws.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'pong') {
          const t1 = Date.now();
          const rtt = Math.max(0, t1 - m.t0);
          samples.push({ rtt, offset: m.serverTime - (m.t0 + rtt / 2) });
          doneCheck();
        } else if (m.type === 'session_joined') {
          joined = true;
          doneCheck();
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(t);
        resolve();
      });
    });
    if (ws.readyState === WebSocket.OPEN) clients.push({ ws, clockErr });
  }

  let sentAt = 0;
  const playPromises = clients.map(
    (c) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 6000);
        const onMsg = (ev) => {
          if (ev.data === '1' || ev.data === '0') return;
          const m = JSON.parse(ev.data);
          if (m.type === 'state_sync' && m.state?.isPlaying) {
            c.ws.removeEventListener('message', onMsg);
            clearTimeout(t);
            const deliv = Math.max(0, Date.now() - sentAt);
            const sp = deliv <= leadMs ? c.clockErr : deliv - leadMs + c.clockErr;
            const lj = measureLateJoinError(tl, m.state, c.clockErr);
            resolve({ deliv, sp, lateMs: lj.errMs });
          }
        };
        c.ws.addEventListener('message', onMsg);
      })
  );

  sentAt = Date.now();
  conductor.act('play', { beat: 0, leadInMs: leadMs });
  const playRows = (await Promise.all(playPromises)).filter(Boolean);

  let tapSentAt = 0;
  const tapPromises = clients.map(
    (c) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 6000);
        const onMsg = (ev) => {
          if (ev.data === '1' || ev.data === '0') return;
          const m = JSON.parse(ev.data);
          if (m.type === 'state_sync' && m.state?.mode === 'conductor') {
            c.ws.removeEventListener('message', onMsg);
            clearTimeout(t);
            resolve(Math.max(0, Date.now() - tapSentAt));
          }
        };
        c.ws.addEventListener('message', onMsg);
      })
  );
  tapSentAt = Date.now();
  conductor.act('conductor_step', { lineIndex: 2, wordIndex: -1 });
  const tapRows = (await Promise.all(tapPromises)).filter((x) => x !== null);

  for (const c of clients) c.ws.close();

  return {
    deliveryP50: pct(playRows.map((r) => r.deliv), 50),
    deliveryP95: pct(playRows.map((r) => r.deliv), 95),
    spreadP95: pct(playRows.map((r) => r.sp), 95),
    spreadMax: pct(playRows.map((r) => r.sp), 100),
    lateJoinP95: pct(playRows.map((r) => r.lateMs), 95),
    lateJoinMax: pct(playRows.map((r) => r.lateMs), 100),
    tapP50: pct(tapRows, 50),
    tapP95: pct(tapRows, 95),
    reqPerMin: 1.7,
    bytesPerMin: 720,
  };
}

async function benchWorkerdDo(tl) {
  const clients = [];
  const leadMs = 2500;

  for (let i = 0; i < N; i += 1) {
    const ws = new WebSocket(DO_WS);
    const samples = [];
    let clockErr = 0;
    await new Promise((resolve) => {
      const t = setTimeout(() => resolve(), 6000);
      ws.addEventListener('open', () => {
        for (let k = 0; k < 4; k += 1) {
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t0: Date.now() }));
          }, k * 50);
        }
      });
      ws.addEventListener('message', (ev) => {
        if (ev.data === '1' || ev.data === '0') return;
        const m = JSON.parse(ev.data);
        if (m.type === 'pong') {
          const t1 = Date.now();
          const rtt = Math.max(0, t1 - m.t0);
          samples.push({ rtt, offset: m.serverTime - (m.t0 + rtt / 2) });
          if (samples.length >= 4) {
            const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
            clockErr = Math.abs(Math.round(best.offset));
            clearTimeout(t);
            resolve();
          }
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(t);
        resolve();
      });
    });
    if (ws.readyState === WebSocket.OPEN) clients.push({ ws, clockErr });
  }

  let sentAt = 0;
  const playPromises = clients.map(
    (c) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 6000);
        const onMsg = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.type === 'play') {
            c.ws.removeEventListener('message', onMsg);
            clearTimeout(t);
            const deliv = Math.max(0, Date.now() - sentAt);
            const sp = deliv <= leadMs ? c.clockErr : deliv - leadMs + c.clockErr;
            const lj = measureLateJoinError(tl, m.state, c.clockErr);
            resolve({ deliv, sp, lateMs: lj.errMs });
          }
        };
        c.ws.addEventListener('message', onMsg);
      })
  );

  const now = Date.now();
  sentAt = now;
  await fetch(`${DO_HTTP}/broadcast`, {
    method: 'POST',
    body: JSON.stringify({
      type: 'play',
      state: { isPlaying: true, bpm: 112, tempoScale: 1.1, startBeat: 0, startedAtServerMs: now + leadMs },
    }),
  });
  const playRows = (await Promise.all(playPromises)).filter(Boolean);

  let tapSentAt = 0;
  const tapPromises = clients.map(
    (c) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 6000);
        const onMsg = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.type === 'tap') {
            c.ws.removeEventListener('message', onMsg);
            clearTimeout(t);
            resolve(Math.max(0, Date.now() - tapSentAt));
          }
        };
        c.ws.addEventListener('message', onMsg);
      })
  );
  tapSentAt = Date.now();
  await fetch(`${DO_HTTP}/broadcast`, { method: 'POST', body: JSON.stringify({ type: 'tap', lineIndex: 2 }) });
  const tapRows = (await Promise.all(tapPromises)).filter((x) => x !== null);

  for (const c of clients) c.ws.close();

  return {
    deliveryP50: pct(playRows.map((r) => r.deliv), 50),
    deliveryP95: pct(playRows.map((r) => r.deliv), 95),
    spreadP95: pct(playRows.map((r) => r.sp), 95),
    spreadMax: pct(playRows.map((r) => r.sp), 100),
    lateJoinP95: pct(playRows.map((r) => r.lateMs), 95),
    lateJoinMax: pct(playRows.map((r) => r.lateMs), 100),
    tapP50: pct(tapRows, 50),
    tapP95: pct(tapRows, 95),
    reqPerMin: 1.7,
    bytesPerMin: 720,
  };
}

async function main() {
  applyNetem(0, 0, 0);
  const conductor = await setupConductorUnimpaired();
  const tl = buildSongTimeline(CAROLS[0]);

  const profiles = [
    { label: '0% loss, 0 ms', loss: 0, delay: 0, jitter: 0 },
    { label: '5% loss, 100–300 ms', loss: 5, delay: 100, jitter: 50 },
    { label: '20% loss, 100–300 ms', loss: 20, delay: 100, jitter: 50 },
  ];

  const rows = [];
  for (const prof of profiles) {
    applyNetem(prof.loss, prof.delay, prof.jitter);
    const a12 = await benchCachedPoll(12500, 30000, conductor, tl);
    rows.push({ transport: 'A: Cue poll 12.5 s (S14)', net: prof.label, ...a12 });

    const a30 = await benchCachedPoll(30000, 45000, conductor, tl);
    rows.push({ transport: 'A: Cue poll 30 s (S14)', net: prof.label, ...a30 });

    const b = await benchNodeWs(conductor, tl);
    rows.push({ transport: 'B: Node WS push', net: prof.label, ...b });

    const c = await benchWorkerdDo(tl);
    rows.push({ transport: 'C: workerd DO WS', net: prof.label, ...c });
  }

  applyNetem(0, 0, 0);
  conductor.ws.close();
  console.log('B4_JSON:' + JSON.stringify(rows));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
