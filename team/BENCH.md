# Cantare Benchmarks (`team/BENCH.md`)

Measured locally on srv001 against isolated server instances. Budgets in `team/BRIEF.md`.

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
