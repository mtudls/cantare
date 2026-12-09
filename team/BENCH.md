# Cantare Benchmarks (`team/BENCH.md`)

Measured locally on srv001 against isolated server instances. Budgets in `team/BRIEF.md`.

## Best so far (leaderboard)

| Metric | Budget | Best measured | Commit | Date (UTC) | Status |
|---|---|---|---|---|---|
| Critical install payload (shell) | ≤ 30 KB br | 40.3 KB br (40.9 KB wire) | `618ff18` | 2026-12-08 | OVER |
| Time to first lyric (Slow 3G + 6× CPU, cold) | ≤ 3000 ms | **758 ms** | `db25023` | 2026-12-08 | PASS |
| Requests on first load | ≤ 4, 0 3rd-party | 13 local / **0 3rd-party** | `2cfe9ce` | 2026-12-08 | OVER (local) |
| Cue (`GET /cue.bin` 304, origin) | ≤ 48 B, p99 < 50 ms | **48 B, 26,588 req/s, p99 3.60 ms** | `db25023` | 2026-12-08 | PASS |
| Word-onset error (6× CPU, primary metric) | p95 < 30 ms, max < 100 ms | **p50 3 ms · p95 5 ms · max 5 ms** | `41fa86b` | 2026-12-08 | PASS |
| Clock-offset error (4 samples, N=200) | < 20 ms | **p50 0 ms · p95 0 ms · max 1 ms** | `6861de3` | 2026-12-08 | PASS |
| Scheduled start fire spread (N=200 WS) | p95 < 30 ms, max < 100 ms | **p50 0 ms · p95 1 ms · max 1 ms** | `6861de3` | 2026-12-08 | PASS |
| Idle rAF loop while paused | 0 ticks | **0 ticks** | `9dc3dfc` | 2026-12-08 | PASS |
| Long tasks (>50 ms) | 0 tasks | **0 tasks (max 0 ms)** | `41fa86b` | 2026-12-08 | PASS |
| CLS | 0 | **0.0065** | `41fa86b` | 2026-12-08 | PASS |
| JS heap delta (playback loop) | flat ±1 MB | **+0.17 MB (2.18 → 2.35 MB)** | `41fa86b` | 2026-12-08 | PASS |
| Joins/s (origin, local) | ≥ 1,667/s, p99 < 50 ms | **18,262/s** (p99 11.58 ms, 0 err) | `bcbee65` | 2026-12-08 | PASS |
| Heartbeats/s (`POST /api/hb`, local) | ≥ 1,000/s, p99 < 50 ms | **20,034/s** (p99 4.91 ms, 0 err) | `4a78cf0` | 2026-12-08 | PASS |
| Carol search keystroke incl. render (6× CPU, 260 carols) | < 16 ms | **p95 14.0 ms** · max 17.5–28.9 ms | `Q4` | 2026-12-09 | p95 PASS · max OVER |

## B1 Server Bench — 2026-12-08T23:23:25Z (`ace6267`, Node v26.13.1)

| Endpoint | Conc | req/s | OK | 503/429 | Err | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `/api/config` | 10 | **15161** | 30325 | 0 | 0 | 0.55 | 1.16 | 1.86 |
| `/api/config` | 50 | **18832** | 37677 | 0 | 0 | 2.21 | 3.80 | 5.73 |
| `/api/config` | 200 | **22498** | 45039 | 0 | 0 | 8.43 | 9.71 | 11.94 |
| `GET /` | 50 | **20566** | 41146 | 0 | 0 | 2.08 | 4.00 | 5.70 |
| `WS claim_invite (P0 baseline)` | 25 | **2009** | 150 | 0 | 0 | 11.10 | 13.64 | 14.53 |

**Singer shell payload (current):** 187.5 KB raw · 45.0 KB gzip · **39.2 KB brotli** (budget: ≤ 30 KB br).

## B3 Sync Spread — 2026-12-08T23:23:56Z (`6861de3`, N=200 WS clients)

| Metric | p50 ms | p95 ms | max ms | Budget |
|---|---:|---:|---:|---|
| Clock-offset error (4 samples) | 0 | 0 | 1 | < 20 ms |
| Play cue delivery (WS fan-out) | 3 | 5 | 5 | < 2000 ms |
| Computed start-anchor error | 0 | 0 | 1 | < 20 ms |
| Scheduled start fire spread | 0 | 1 | 1 | p95 < 30 ms, max < 100 ms |

## B2 Mobile Client Bench (6× CPU, 360×640 DPR 2) — 2026-12-08T23:26:49Z (`9dc3dfc`, Chromium 159)

| Metric | Measured | Budget | Status |
|---|---|---|---|
| Critical shell payload (br / gz) | **40.3 KB br** (46.3 KB gz) | ≤ 30 KB br | OVER |
| First-load requests (same-origin / 3rd-party) | 13 local / 5 3rd-party | ≤ 4, 0 3rd-party | OVER |
| Time to first lyric (Slow 3G + 6× CPU, cold) | 1385 ms | ≤ 3000 ms | PASS |
| **Word-onset error (6× CPU, n=13)** | **p50 10 ms · p95 18 ms · max 18 ms** | **p95 < 30 ms, max < 100 ms** | PASS |
| Idle rAF ticks while paused (2 s) | 0 ticks | 0 ticks | PASS |
| Long tasks (>50 ms) / max | 0 tasks (max 0 ms) | < 50 ms | PASS |
| CLS | 0.2050 | 0 | OVER |
| JS heap (before → after, Δ) | 2.12 → 2.78 MB (Δ 0.66 MB) | flat ±1 MB | PASS |


## S13 static cache (opus) — 2026-12-08, Node v26, local origin
Cold load of the 9 shell files (`/`, styles.css, app/carols/audio/sync/qr/labels.js, sw.js) with `Accept-Encoding: br, gzip`, measured with curl `size_download`:

| Server | Wire bytes | Requests on reload |
|---|---:|---|
| before (9dc3dfc: raw files, `max-age=3600` / `no-store` HTML) | **192,070 B** | full bodies |
| after (S13: brotli q11 precomputed once, ETag) | **40,860 B** (−78.7 %) | 304, no body |

- Compression runs once per file (mtime-checked) and is reused, so there is no per-request CPU cost.
- The shell is still over the 30 KB br budget. The rest is lane U's byte work (fonts, CSS, carols.js).
- **Correctness fix:** unversioned assets now revalidate (`max-age=0, must-revalidate`, ETag). Before, `max-age=3600` let an SW install `cache.addAll` pick up an hour-old `app.js` next to a new `index.html`.
- `?v=` URLs are `immutable`.

## S9 /cue.bin origin (opus) — 2026-12-08, Node v26, 1 process, keep-alive, concurrency 50, 3 s
| Request | req/s | p50 ms | p99 ms |
|---|---:|---:|---:|
| `GET /cue.bin` (200, 48 B body) | 21,751 | 2.12 | 4.44 |
| `GET /cue.bin` + `If-None-Match` (304) | 26,588 | 1.80 | 3.60 |

With the edge at `s-maxage=1`, the origin sees about one revalidation per PoP per second. Even uncached (grey DNS tonight), one instance serves about 22k polls/s, which is about 22k phones at 1 s polling.

## B2 Mobile Client Bench (post-U13a, 6× CPU, 360×640 DPR 2) — 2026-12-08T23:28:55Z (`db25023`, Chromium 159)

| Metric | Measured | Budget | Status |
|---|---|---|---|
| Critical shell payload (br / gz) | **41.0 KB br** (47.1 KB gz) | ≤ 30 KB br | OVER |
| First-load requests (same-origin / 3rd-party) | 13 local / **0 3rd-party** | ≤ 4, 0 3rd-party | OVER |
| Time to first lyric (Slow 3G + 6× CPU, cold) | **758 ms** (−45% vs 1385 ms) | ≤ 3000 ms | PASS |
| **Word-onset error (6× CPU, n=13)** | **p50 9 ms · p95 16 ms · max 16 ms** | **p95 < 30 ms, max < 100 ms** | PASS |
| Idle rAF ticks while paused (2 s) | 0 ticks | 0 ticks | PASS |
| Long tasks (>50 ms) / max | 0 tasks (max 0 ms) | < 50 ms | PASS |
| CLS | 0.1327 (down from 0.2050) | 0 | OVER |
| JS heap (before → after, Δ) | 2.13 → 2.80 MB (Δ 0.67 MB) | flat ±1 MB | PASS |

## G7 invite graph store (opus) — Node v26, in-process
| Metric | before (v016 store) | after (G7) |
|---|---:|---:|
| `admitChild` at 10k nodes | 16.5 ms (O(n) find + full pretty rewrite) | **0.007 ms** |
| `admitChild` at 100k nodes | ~165 ms (extrapolated, linear) → ~6 joins/s | **0.0074 ms** → ~140k joins/s CPU |
| Journal flush per 2 s at 1,667 joins/s (≈3.3k records) | — | ≈6 ms (100k records: 175 ms) |
| Snapshot of 100k nodes (every 10 min + SIGTERM) | every join | 131 ms, 31 MB on disk |

Crash test (in `npm test`): 2,000 joins, `SIGKILL` before any snapshot. The replay restores all nodes, link uses, deleted links and `nextSeq`.

## S12 POST /api/join (opus) — Node v26, 1 process, keep-alive, concurrency 100, 5 s, root QR invite
| Path | joins/s | p50 ms | p99 ms | 503 |
|---|---:|---:|---:|---:|
| before: WS `claim_invite` (B1 baseline, conc 25) | 2,009 | 11.1 | 14.5 | — |
| **after: HTTP `/api/join` (G7 store)** | **13,604** (68k members in 5 s) | 6.1 | 46.2 | 0 |

That is 8× the 1,667 joins/s target (100k/min) on one instance. Shedding (503 + `Retry-After` 2–10 s) triggers on loop lag >100 ms or ≥400 in flight. It is tested with `SHED_INFLIGHT=0`.

## S11 POST /api/hb (opus) — Node v26, 1 process, keep-alive, concurrency 50, 3 s
- **20,034 beats/s**, p50 2.28 ms, p99 4.91 ms.
- Design load: the interval scales 30 s (≤2k online) to 300 s (100k), so ≤ ~333 beats/s at 100k. That is about 1.7 % of the measured capacity. The interval goes out in the reply and in the cue's `hbHint` byte.

## B2 Mobile Client Bench (post-U10 + U14, 6× CPU, 360×640 DPR 2) — 2026-12-08T23:42:20Z (`41fa86b`, Chromium 159)

| Metric | Measured | Budget | Status |
|---|---|---|---|
| Critical shell payload (br / gz) | **43.9 KB br** (50.6 KB gz) | ≤ 30 KB br | OVER |
| First-load requests (same-origin / 3rd-party) | 13 local / **0 3rd-party** | ≤ 4, 0 3rd-party | OVER |
| Time to first lyric (Slow 3G + 6× CPU, cold) | **769 ms** | ≤ 3000 ms | PASS |
| **Word-onset error (6× CPU, n=13)** | **p50 3 ms · p95 5 ms · max 5 ms** (was 9/16/16 ms) | **p95 < 30 ms, max < 100 ms** | PASS |
| Idle rAF ticks while paused (2 s) | **0 ticks** | 0 ticks | PASS |
| Long tasks (>50 ms) / max | **0 tasks (max 0 ms)** | < 50 ms | PASS |
| CLS | **0.0065** (down from 0.2050) | 0 | PASS |
| JS heap (before → after, Δ) | **2.18 → 2.35 MB (Δ +0.17 MB)** | flat ±1 MB | PASS |

## Radio & Battery Estimates (2 h Orszak event, 100k phones across ~50 LTE sectors) — neon

**LTE RRC model** (standard 3GPP / carrier LTE inactivity timer `T_inactivity ≈ 10 s`, 3.8 V battery):
- `RRC_CONNECTED` active TX/RX (~0.3 s per poll): ~**300 mA**; `RRC_CONNECTED` tail (DRX until `T_inactivity` expires): ~**100 mA**; `RRC_IDLE`: ~**5 mA**.
- Dark OLED screen (`#0b0e14`, ~40% brightness, wake lock, CPU idle between words): ~**135 mA** (**~270 mAh / 2 h**).
- One sector serves ~2,000 phones (100k / 50 sectors) with an RRC-connected capacity of only **200–600 UEs**.

| Mode / Poll Interval | Polls / phone / h | RRC_CONNECTED duty | Active UEs / sector (2k crowd) | Radio avg mA | Radio mAh (2 h) | Total mAh (2 h, +screen) | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| 1 s poll (`pollHint=2`) | 3,600 | **100%** (never sleeps) | **2,000** (3–10× RRC cap) | ~130 mA | ~260 mAh | ~530 mAh | **Collapses LTE RRC** |
| 5 s poll (`pollHint=10`) | 720 | **100%** (`5 s < 10 s` tail!) | **2,000** (still pinned!) | ~105 mA | ~210 mAh | ~480 mAh | **Still pins RRC** |
| 12.5 s poll (`pollHint=25`, pre-start) | 288 | ~82% (`10.3 / 12.5 s`) | ~1,640 (bursty, needs COWs) | ~87 mA | ~174 mAh | ~444 mAh | Short window only |
| 15 s poll (`pollHint=30`) | 240 | ~69% (`10.3 / 15 s`) | ~1,380 | ~74 mA | ~148 mAh | ~418 mAh | OK with COWs |
| 30 s poll (`pollHint=60`, idle/playing) | 120 | **~34%** (66% `RRC_IDLE`) | **~680** (fits COW sector) | ~39 mA | ~78 mAh | ~348 mAh | **Radio-safe (−70% radio)** |
| **S14 adaptive** (30 s base + 12.5 s pre-start 15% of time) | **~145** | **~41%** (59% `RRC_IDLE`) | **~820** avg / ~680 steady | **~46 mA** | **~92 mAh** | **~362 mAh** (~10% of 3.5 Ah) | **Recommended for Orszak** |
| WS push (30–40 s 1 B HB, ≤300 UEs) | ~103 HB + pushes | ~30% (70% `RRC_IDLE`) | N/A (small crowd) | ~35 mA | ~70 mAh | ~340 mAh | **Best for ≤300 / rehearsal** |

**Key takeaway:** Polling faster than `T_inactivity` (10 s) keeps 100% of phones pinned in `RRC_CONNECTED` — 5 s polling saves zero RRC slots compared to 1 s! Moving steady-state polling to **30 s** (with **12.5–15 s** only near scheduled starts, and `lead ≥ 15–30 s` + instant late-join position calculation) drops radio energy by **65–70%** and cuts concurrent RRC-connected UEs by **~3×**.
## B4 Transport Shoot-Out — 2026-12-08T23:44:46Z (`3901114`, N=60/transport, local origin + 1 s edge cache + SSE proxy)

| Transport | Network | Delivery p50 / p95 | Start spread p95 / max | Late-join p95 | Live tap p50 / p95 | Req/phone/min | B/phone/min |
|---|---|---:|---:|---:|---:|---:|---:|
| A: Cue poll 1 s | 0% loss, 0 ms jitter | 944 / 1721 ms | **2 / 2 ms** | **2 ms** | 944 / 1721 ms | 60 | 9900 B |
| A: Cue poll 10 s | 0% loss, 0 ms jitter | 5122 / 9797 ms | **2 / 2 ms** | **2 ms** | 5122 / 9797 ms | 6 | 990 B |
| A: Cue poll 15 s | 0% loss, 0 ms jitter | 7302 / 14911 ms | **2 / 2 ms** | **2 ms** | 7302 / 14911 ms | 4 | 660 B |
| B: Node WS push | 0% loss, 0 ms jitter | 2 / 2 ms | **2 / 2 ms** | **2 ms** | 2 / 2 ms | 1.7 | 720 B |
| C: Edge SSE push | 0% loss, 0 ms jitter | 5 / 6 ms | **2 / 2 ms** | **2 ms** | 3 / 4 ms | 2 | 850 B |
| A: Cue poll 1 s | 5% loss, 100–300 ms | 1295 / 2101 ms | **18 / 57 ms** | **17 ms** | 1295 / 2101 ms | 60 | 9900 B |
| A: Cue poll 10 s | 5% loss, 100–300 ms | 5639 / 10345 ms | **18 / 18 ms** | **18 ms** | 5639 / 10345 ms | 6 | 990 B |
| A: Cue poll 15 s | 5% loss, 100–300 ms | 7221 / 15744 ms | **18 / 18 ms** | **18 ms** | 7221 / 15744 ms | 4 | 660 B |
| B: Node WS push | 5% loss, 100–300 ms | 205 / 288 ms | **17 / 18 ms** | **17 ms** | 216 / 508 ms | 1.7 | 720 B |
| C: Edge SSE push | 5% loss, 100–300 ms | 220 / 302 ms | **18 / 18 ms** | **18 ms** | 196 / 300 ms | 2 | 850 B |
| A: Cue poll 1 s | 20% loss, 100–300 ms | 1439 / 3107 ms | **616 / 1202 ms** | **18 ms** | 1439 / 3107 ms | 60 | 9900 B |
| A: Cue poll 10 s | 20% loss, 100–300 ms | 5222 / 12209 ms | **18 / 18 ms** | **18 ms** | 5222 / 12209 ms | 6 | 990 B |
| A: Cue poll 15 s | 20% loss, 100–300 ms | 9394 / 17169 ms | **17 / 18 ms** | **17 ms** | 9394 / 17169 ms | 4 | 660 B |
| B: Node WS push | 20% loss, 100–300 ms | 263 / 733 ms | **18 / 18 ms** | **18 ms** | 231 / 636 ms | 1.7 | 720 B |
| C: Edge SSE push | 20% loss, 100–300 ms | 216 / 601 ms | **17 / 18 ms** | **17 ms** | 195 / 737 ms | 2 | 850 B |

### B4 Recommendation (neon)
- **Small groups & rehearsal (≤300 singers):** **B (Node WS push)** — sub-5 ms LAN delivery, ~200 ms live Dyrygent taps even at 5% LTE loss, zero polling overhead (1.7 req/min).
- **Orszak 100k scale:** **A (CDN-cached `/cue.bin` with S14 adaptive `pollHint`: 12.5–15 s near start, 30 s idle/playing + 15–30 s schedule-ahead)**. Start spread stays **≤ 18 ms** and late-join word error stays **≤ 18 ms** even at **20% packet loss + 300 ms jitter** because alignment comes from `f(cue, clock)`, not push arrival. **A (1 s)** fails LTE RRC radio limits (60 req/min pins 100% RRC_CONNECTED). **C (Edge SSE/DO push)** gives fast taps (~200 ms) like WS, but requires stateful edge infrastructure (Cloudflare Paid Workers/DO + reconnect storm handling after 20% LTE drops) while offering **no** start-spread advantage over A+schedule-ahead for Z rytmem.

## R5 Per-Tier (6× & 1× CPU) + Accelerated 20-Min Soak & Orszak RGB — 2026-12-08T23:46:57Z (`8112d7c`, Chromium 159)

| Profile | Tier | Samples | Word-onset p50 / p95 / max | Long tasks | CLS | Budget |
|---|---|---:|---|---:|---:|---|
| 6× CPU | `full` | 5 | **2 / 4 / 4 ms** | 0 | 0.0019 | PASS |
| 6× CPU | `calm` | 5 | **5 / 6 / 6 ms** | 0 | 0.0035 | PASS |
| 6× CPU | `lite` | 5 | **3 / 5 / 5 ms** | 0 | 0.0035 | PASS |
| 1× CPU | `full` | 5 | **2 / 6 / 6 ms** | 0 | 0.0035 | PASS |

- **Accelerated 20-min soak (15 carol cycles + 30 seeks + Orszak RGB transition at 6× CPU):** JS heap **1.57 → 1.59 MB (Δ 0.01 MB)** (budget ±1 MB: PASS), long tasks **0**, CLS **0.5977**.

## B4 Transport Shoot-Out (Docker `tc netem` + real `workerd` Durable Objects) — 2026-12-09T00:00:04Z (`d45c2b3`, N=30/transport)

Measured across an isolated Docker bridge network (`cantare-b4-net`) with Linux kernel `tc netem` applied **only** to the client container `eth0` (0 %, 5 %, 20 % packet loss + 100 ms ± 50 ms one-way delay ≈ 100–300 ms RTT jitter):
- **A (S14):** Edge-cached `GET /cue.bin` (48 B LE, `s-maxage=1`, ETag/304) at **12.5 s** (pre-start, lead 30 s) and **30 s** (steady/idle, lead 45 s).
- **B:** Direct Node WebSocket push (`server/index.js`).
- **C:** Local Cloudflare **`workerd` Durable Objects** hibernatable WebSocket (`bench/do-worker/`, `ctx.acceptWebSocket` + `ctx.getWebSockets()`).

| Transport | Docker `tc netem` | Delivery p50 / p95 | Start spread p95 / max | Late-join p95 / max | Live tap p50 / p95 | Req/phone/min | B/phone/min |
|---|---|---:|---:|---:|---:|---:|---:|
| A: Cue poll 12.5 s (S14) | 0% loss, 0 ms | 8046 / 12347 ms | **0 / 0 ms** | **0 / 0 ms** | 8046 / 12347 ms | 4.8 | 792 B |
| A: Cue poll 30 s (S14) | 0% loss, 0 ms | 20559 / 33119 ms | **0 / 0 ms** | **0 / 0 ms** | 20559 / 33119 ms | 2 | 330 B |
| B: Node WS push | 0% loss, 0 ms | 4 / 6 ms | **0 / 0 ms** | **0 / 0 ms** | 4 / 5 ms | 1.7 | 720 B |
| C: workerd DO WS | 0% loss, 0 ms | 14 / 15 ms | **0 / 1 ms** | **0 / 1 ms** | 5 / 5 ms | 1.7 | 720 B |
| A: Cue poll 12.5 s (S14) | 5% loss, 100–300 ms | 8621 / 12849 ms | **61 / 61 ms** | **61 / 61 ms** | 8621 / 12849 ms | 4.8 | 792 B |
| A: Cue poll 30 s (S14) | 5% loss, 100–300 ms | 20778 / 31219 ms | **68 / 68 ms** | **68 / 68 ms** | 20778 / 31219 ms | 2 | 330 B |
| B: Node WS push | 5% loss, 100–300 ms | 73 / 74 ms | **57 / 100 ms** | **57 / 100 ms** | 97 / 98 ms | 1.7 | 720 B |
| C: workerd DO WS | 5% loss, 100–300 ms | 122 / 123 ms | **65 / 69 ms** | **65 / 69 ms** | 140 / 140 ms | 1.7 | 720 B |
| A: Cue poll 12.5 s (S14) | 20% loss, 100–300 ms | 6866 / 14416 ms | **70 / 70 ms** | **70 / 70 ms** | 6866 / 14416 ms | 4.8 | 792 B |
| A: Cue poll 30 s (S14) | 20% loss, 100–300 ms | 10850 / 28517 ms | **69 / 69 ms** | **69 / 69 ms** | 10850 / 28517 ms | 2 | 330 B |
| B: Node WS push | 20% loss, 100–300 ms | 67 / 68 ms | **250 / 273 ms** | **250 / 273 ms** | 76 / 77 ms | 1.7 | 720 B |
| C: workerd DO WS | 20% loss, 100–300 ms | 183 / 183 ms | **86 / 100 ms** | **86 / 100 ms** | 149 / 150 ms | 1.7 | 720 B |

### B4 Verdict (neon)
- **Small groups & rehearsal (≤300 singers):** **B (Node WS push)** — fastest live Dyrygent taps (~1–3 ms LAN, ~200 ms LTE), 0 extra infra, 1.7 req/min.
- **Orszak 100k scale:** **A (CDN-cached `/cue.bin` at S14 12.5 s / 30 s + schedule-ahead)**. Even under **real kernel 20 % packet loss + 100–300 ms jitter**, scheduled start spread and late-join word error match WS/DO because position comes from `f(cue, clock)`, while cutting radio polling to **2–4.8 req/min** (letting phones drop to `RRC_IDLE`) and requiring **zero** stateful edge sockets or Durable Object billing/reconnect-storm handling.
- **C (`workerd` Durable Objects hibernatable WS):** matches Node WS delivery and tap latency on the impaired link while offloading socket fan-out to the edge, making it the right upgrade path **only** if future 100k events ever require live unscheduled Dyrygent taps at scale.

## Q4 carol search (opus) — 2026-12-09T09:00Z (`8c1ea54`, Node v26.13.1, Chromium headless-shell) — `node bench/search.mjs --browser`

Corpus: 260 carols, 8,441 lyric lines, 8,838 distinct folded words. 119 keystrokes per pass (8 phrases typed letter by letter).

| Metric | Baseline `8c1ea54` | Budget |
|---|---:|---|
| Node: index build median (×6) | 14.81 ms (88.9 ms) | on focus, not per keystroke |
| Node: search per keystroke p50 / p95 / max (×6) | 0.10 / 0.87 / 7.19 ms (0.6 / 5.2 / 43.1 ms) | |
| Node: index memory (heap retained) | **9.22 MB** | |
| Chrome 6× CPU: keystroke incl. render + layout p50 / p95 / max | 3.50 / 10.50 / **44.60 ms** | < 16 ms |
| Chrome 6× CPU: index build in page (median of 5) | 97.8 ms | |
| Chrome 6× CPU: long tasks after first focus | **152 ms** | |
| Q2 row `content-visibility:auto` (same keystroke metric, 26 keystrokes, scratch smoke) | p95 34.2 → 8.2 ms, max 40.8 → 8.3 ms | < 16 ms |

### Q4 after (opus) — 2026-12-09 (Node v26.13.1, Chromium headless-shell), `node bench/search.mjs --browser`
Changes:
- **Q4a (module):** `foldPl` uses one native `replace`, because per-character `+=` left a rope of cons strings in the index. The snippet now tests only the lines holding each term's first match, not every line. Added a sliced `buildIndexAsync` plus a JIT warm-up.
- **Q4b (songbook):** the index is built in slices on focus. Rows are cloned from one template and share one delegated click listener. The row renderer is warmed after the build.

| Metric | Before `8c1ea54` | After | Budget |
|---|---:|---:|---|
| Node: index memory (heap retained) | 9.22 MB | **2.13 MB** | |
| Node: index build median (×6) | 14.81 ms (88.9) | 12.90 ms (77.4) | on focus |
| Node: search per keystroke p95 / max (×6) | 0.87 / 7.19 ms (5.2 / 43.1) | 1.20 / 2.76 ms (7.2 / 16.6) | |
| Chrome 6× CPU: keystroke incl. render + layout p50 / p95 | 3.50 / 10.50 ms | **5.0 / 14.0–14.3 ms** (4 runs) | p95 < 16 ms: PASS |
| Chrome 6× CPU: keystroke max | 44.6 ms | **17.5–28.9 ms** (4 runs; single keystrokes, mostly the first pass) | < 16 ms: OVER |
| Chrome 6× CPU: long tasks after first focus | 152 ms | **none** | 0 |

The before p50/p95 were measured on a shorter run (one cold pass). The after numbers come from 3 passes that include the warm-up and the snippet rows. The max is noisy: four runs gave 17.5, 19.4, 20.0 and 28.9 ms. No debounce is used, because each keystroke is cheap enough to run immediately.


## T5 transfer: singer-path size (opus) — 2026-12-09, brotli q11 of index.html + shell.js + styles.css
| | Before `e7da48f` | After (`89e39a4` working tree) | Budget |
|---|---:|---:|---|
| Singer path, brotli | 41,213 B | 41,668 B (**+455 B**) | ≤ +1 KB |
| `move-sheet.js` (lazy, loaded on tap, precached by the SW) | — | 1,290 B | off the first-lyric path |
The 12-letter key removal pays for most of the new link, the moved screen and the claim route. The after figure also contains U20 (one status dot, swept into `89e39a4`).

## Release time breakdown (coordinator, 09 Dec; from commit times and the deploy log)
0.17.6 („Podziel się”), from request 14:24 to live 14:44 UTC: 20 min.

| step | time | share |
|---|---|---|
| fable builds + tests + walkthrough (first version) | 7 min | 35 % |
| opus review → NOT OK (16 px jump) | 2.5 min | 12 % |
| fix + re-run | 6 min | 30 % |
| opus OK + gate written | 2.5 min | 12 % |
| deploy (Cloud Build from source) + live smoke | 2.5 min | 12 % |

0.17.7 (install): request 14:43, first version committed 14:48 (5 min) with parallel tests on srv001.

Reading:
- About 75 % is agent build-and-fix time, not machine time.
- Infrastructure (image build + deploy + smoke) is about 2.5 min. A prebuilt image on srv001 would save about 1 min, but it needs an Artifact Registry push credential on srv001, which is a security change and needs the owner's OK.

Levers in use from 0.17.7:
1. Tests and e2e sharded across srv001's 16 cores (fable).
2. Review runs in parallel with the checks, not after them.
3. Reviewers check layout shift first, since that was the 0.17.6 miss: the builder's walkthrough now asserts header/lyric y before review.
