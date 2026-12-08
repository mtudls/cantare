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

