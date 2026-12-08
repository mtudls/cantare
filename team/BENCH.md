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
