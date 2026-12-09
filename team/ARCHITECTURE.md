# Cantare tonight: merged architecture (opus; from design-* and review-* of opus, fable, neon, grok)

The baseline is v016 plus `docs/REQUIREMENTS_AND_ARCHITECTURE.md`, with the owner changes from BRIEF §2 on top.
**Rehearsal first:** P0 keeps v016's WS transport and ships by 03:30 UTC. The scale path (P1) is additive and uses the same session object.

## 1. Shape
- **One `session` singleton** replaces the `rooms` Map in the user flow. It is persisted to `data/session.json` on every change (tmp + rename, `writeFileSync` fallback) and loaded at boot, so a Cloud Run restart keeps the song (doc pitfall 3).
  - Fields: v016 `state` + `seq`, `startAt`, `endAt`, `leadMs`, `ownerToken`, `conductorEpoch`, `appVer`/`packVer`/`configVer`.
  - `create_room`/`join_room`/codes stay **dormant** on the server and leave the v1 UI. That keeps the function, but it is hidden.
- **Transports.**
  - P0: WS for everyone, as in v016. That is fine at rehearsal scale.
  - P1: `/cue.bin` polling for singers, with a WS fast lane capped at `WS_MAX=300` singer sockets. The 301st upgrade gets a 503 and that client polls.
  - Admin and conductor always use WS (1–3 sockets).
  - Reason: Cloud Run allows ≤1000 concurrent requests per instance, a WS holds one for life, and in-memory state forces `max-instances=1`. So v016 tops out near 1000 singers.
- **New server code goes in modules.** `index.js` only wires them. The modules are `server/env.js`, `admin-auth.js`, `session.js`, `handoff.js`, `labels.js` and `pack.js`. Each exports `handle(req,res,url)` and returns true when it handled the request.
- **Cloud Run:** `max-instances=1`, `min-instances=1`, concurrency 1000, 2 vCPU, 1 GiB, CPU always allocated (journal and flush timers), `ADMIN_PIN` set as an env var or secret. The coordinator deploys.

## 2. Decisions
| # | Topic | Decision | Numbers / why |
|---|---|---|---|
| D1 | Cue | `GET /cue.bin`, **48 B little-endian**, layout in §3. `Cache-Control: public, max-age=0, s-maxage=1`, **no stale-while-revalidate**. `ETag: W/"<seq>"`; seq bumps on every change, version bytes included. | 48 B ≪ ~300–500 B of headers. SWR would add up to 2 s of staleness (fable/grok). `.bin` is on CF's default cached-extension list. |
| D2 | Lead (schedule-ahead) | *Revised 23:40 (BRIEF revision 23:37).* Presets **2.5 s** (rehearsal, WS push), **30 s** (Orszak, normal LTE), **45 s / 60 s** (crowded / saturated). In scale mode (`syncMode` hybrid or cue) the server enforces **effective lead ≥ 30 s** (`session.effectiveLeadMs()`, also in `schedule.effectiveLeadMs`). Applies to play, kamerton and colour check. **Live Dyrygent taps are push-only, small groups (WS)**: the server refuses them in `cue` mode (`DYRYGENT_SMALL_ONLY`); at scale the conductor uses Z rytmem. | Lead ≥ 2 × poll interval + margin: at 12.5 s typical (15 s max) polling, a phone gets ≥ 2 chances before the start. Start spread is set by the clock (D4, < 100 ms), not by the poll. Implemented in S14 (ee459e3). |
| D3 | Poll (P1) | *Revised 23:40 (BRIEF revision 23:37; replaces the fixed 1 s).* Interval is **server-driven by the cue's `pollHint` byte**. WS mode: 1 s (fallback pollers only). Scale mode: **12.5 s** while a song plays or a start / colour check / kamerton is due within 60 s, **30 s** otherwise. The **client adds ±2.5 s random jitter** (so 10–15 s) and a random phase at start. **No polling while `document.hidden`.** Abort at 4 s, back off ×1.5 to the hint. The LED goes grey after 2 × interval without a good reply. | LTE radios drop to idle only after an RRC inactivity timer of ~10 s, so ≥ 10 s gaps let phones idle between polls. At 100k: 12.5 s → **8k req/s at the edge**, 30 s → 3.3k req/s. The origin stays < 10 req/s (s-maxage=1). Z rytmem songs play offline, and polls during a song only catch stop or change (≤ 15 s late, acceptable). Radio and battery numbers: neon, BENCH.md. |
| D4 | Clock | Fast lane: v016 WS ping/pong. Pollers: `/cdn-cgi/trace` (`ts=` from the CF edge, ms), **min-RTT of 4 samples**, resampled every 5 min. Fallback (no CF / local): `/api/time` (no-store), min of 4. | The `Age`-header approach has ±1 s error, and a single sample carries RTT/2 ≈ up to 1 s on congested LTE. Crystal drift of 50 ppm ≈ 360 ms per 2 h, so resampling every 5 min is enough. |
| D5 | Heartbeat and ring | WS byte `"1"` = visible, `"0"` = hidden. v016 clients send `"1"`, which reads as visible. An immediate byte goes on `visibilitychange` (2 s debounce). Pollers (P1) use `POST /api/hb {memberToken,v}` at the interval from `hbHint`: 30 s at ≤2k online, rising linearly to 300 s at 100k. Held **in memory only**, never in the graph file. Ring = online ∧ visible. | ≤333 req/s at 100k, versus 2.9k req/s with a fixed 30–40 s. The token is used rather than the id because ids are sequential and could be spoofed. |
| D6 | Install waiting (P1) | ≤2 KB inline loader retries the shell `import()` with `?r=n`, full jitter 0.5 s→30 s, no button: *„Pobieram śpiewnik… nic nie musisz robić”*. Join = **idempotent** `POST /api/join {invite, memberToken (client-made, 24 B), name/anon, method}` from a localStorage outbox, retried in the background, honouring `Retry-After`. Shed at event-loop lag >100 ms or >400 in flight: **503 + `Retry-After: 2–10`** (random). Singing never waits for registration. Pill: *„Dużo osób dołącza — zapisujemy Cię automatycznie, możesz już śpiewać”*. | 100k/min = **1,667 joins/s** × ~0.1 ms CPU ≈ 17 % of one core. A fixed 800/s bucket was rejected: its backlog would grow by 867/s. |
| D7 | Graph store (P1) | `Map` indexes (id, memberToken, qrToken, moved-token hash, link token) + joins flushed every 2 s as **new objects** `data/journal/<ts>.ndjson` (GCS has no append), compacted to `invite-graph.json` at boot and every 10 min. Admin graph push ≤1 Hz. | Today each join rewrites 15–40 MB on FUSE. Worst-case loss is 2 s, which the idempotent outbox replays. The stored fields are unchanged (zero PII). |
| D8 | Hand-off | `/admin` → "Ustaw prowadzącego": QR `/c/<ticket>` with the owner flag → that phone stores `ownerToken`. Owner → **„Przekaż prowadzenie”**: QR `${location.origin}/c/<ticket>`, single-use, **120 s**, memory-only. A scanner who isn't a member yet passes the name gate first, then claims. The claim bumps `conductorEpoch` and keeps song, beat and seq. The borrower cannot lend onward and has no colour button. The owner keeps one **76 px „Odbierz prowadzenie”** (also in /admin). The server accepts `leader_action` only from the socket holding the current epoch. | — |
| D9 | Colour check | Admin only: `POST /api/admin/color-check`. The WS `color_check` from a non-admin is rejected, the button leaves the dock, and singers cannot dismiss it. 3 s R / 3 s G / 3 s B, 1 s opacity crossfade, start = now + lead. | — |
| D10 | Singer UX | Link → name / „Wejdź anonimowo” (this tap also unlocks AudioContext and takes the wake lock) → waiting screen (start time + countdown, plain content) → stage. **No buttons on the stage.** The footer is kept. The SW update reload is **deferred until not playing**. | — |
| D11 | No codes | `/`, `/i/<t>`, `/q/<t>` and `/c/<t>` go to the single session. The code cells, lobby and singer songbook are gone from v1. The server handlers stay. | — |
| D12 | Labels | `public/js/labels.js` holds the default PL dictionary, and the DOM uses `data-l="key"`. Overrides live in `data/labels.json` and are edited in an /admin table (key, default, override, reset). `GET /api/config` = labels + announcement + schedule. WS `config_changed` (P0), `configVer` in the cue (P1). The server **rejects `/pok[oó]j/i`**, and a test scans UI strings with lyrics excluded. | — |
| D13 | Carols | The **5 hand-timed carols stay byte-identical in `carols.js`** (≈7 KB gz). That way a phone with a failed pack can still sing and the tests keep working. Everything else goes in one immutable `/data/pack.<ver>.json`, fetched after the shell into the `cantare-data` SW cache. Stable numbers: timed 1–5, koledy 100+, custom 1000+. Admin adds go to `data/carols-custom.json`, removals are a tombstone list. If the measured pack is over ~150 KB compressed, an admin "w programie" flag prunes it. | 263 koledy.eu pages, so the id is `u16`. Pack size estimates range 42–150 KB; **measure after the crawl**. |
| D14 | koledy.eu import | `scripts/crawl-koledy.mjs`: zero dependencies, 500 ms spacing (2 req/s, ~132 s + index), resumable, raw HTML in `data/koledy-raw/`, drops chord-only lines. The parsed seed `server/seed/koledy.json` is committed. | — |
| D15 | Text-only timing | Client-side `public/js/carol-timing.js` produces the existing `w()` shape: **1 beat per Polish vowel group** (`i`+vowel = one), +2 beats of breath per line, 96 bpm, dyn `mp`, last line of a stanza `mf`, refrain `f`, **pitch 0**, no synth melody. A line with no vowels falls back to even timing. Imported carols open in Dyrygent; Z rytmem is available. | Even per-word timing makes "Bóg" as long as "Betlejem". A made-up pitch contour would fight the real tune. |
| D16 | OCR | tesseract.js@5 (pinned) + `pol` via dynamic `import()` from jsDelivr, **in `admin-carols.js` only**. The result goes to an edit textarea, then save. A test greps the singer files and `sw.js` for "tesseract". | 0 B in the repo, the SW and the singer shell. Vendoring was withdrawn. |
| D17 | Tree | Root = star, then BFS rows with capacity 1, 3, 5, … (a child is never on its parent's row; wide levels wrap inside the triangle), then a trunk. Edges stay under the diodes (gold = link, dashed emerald = QR). **Legend below.** The „Tylko diody” toggle uses r = 4 and hides names. The ring is gold. SVG ≤2,000 nodes; above that, depth ≤3 + subtree counts (canvas is P1). | Depth-as-row layouts flatten to a line when 500 people are invited at depth 1. |
| D18 | PIN | `ADMIN_PIN` from env / `.env` (zero-dep reader). `POST /api/admin/login {pin}` → `timingSafeEqual` → HMAC token (12 h) in localStorage (doc: admin persists). 5 failures → 10 min lock (global counter, no IP). The `x-admin-key: ADMIN_KEY` fallback stays. **Remove** the `'carmen-admin'` default, the Dockerfile `ENV ADMIN_KEY` and the boot log at `index.js:1006`. With neither variable set, admin is disabled. | — |
| D19 | Variants | One `index.html`. The server injects `<html data-v="n">` at `/v1 /v2 /v3`, and `/` serves `UX_DEFAULT` (v1) with no redirect, so `start_url` and SW scope stay stable. **Only v1 before 03:30.** v2 = larger type, next-line preview, higher contrast. v3 = candlelight field (opacity layers only), and only if it passes the 6× throttle test. | — |
| D20 | SW | `cantare-pwa-017`. Never intercept `/cue.bin`, `/cdn-cgi/`, `/api/`, `/ws`, `/admin*`. `/data/pack.*` is cache-first in `cantare-data`, which survives shell updates. The precache succeeds even while the pack is in flight. | — |
| D21 | Perf (§4B) | `progressFill` width → `transform: scaleX`. Aura `background` transition → `opacity` on a static gradient. Cache the active line's word spans. rAF only during the 3-2-1, the breath arc and the colour check; word changes via `setTimeout` to the next boundary. Glow = `opacity` of a pre-rendered layer, not animated `text-shadow` (43 sites). | Target: CLS 0, long tasks <50 ms, heap <30 MB, flat over a 20 min loop at 6× throttle. |
| D22 | Static (P1) | Origin keeps an in-memory file cache with brotli and gzip precomputed at boot (`node:zlib`). HTML and `sw.js` get `s-maxage=60`. Other assets get `?v=NNN` + `immutable`. | Today it serves raw bytes: 1,667/s × ~200 KB ≈ 2.6 Gbit/s; with brotli ≈ 0.9 Gbit/s. |
| D23 | Device move (REQ-transfer, 09 Dec) | Replaces the 12-letter key. `POST /api/transfer {memberToken}` mints a one-time `/m/<token>` (10 min, memory only, newest per member). `POST /api/transfer/claim` gives the **same node** a new `memberToken`; the old token is kept only as a sha256 prefix in `node.movedFrom` (last 5) so WS/`/api/hb`/`/api/join` answer "moved" (old phone shows a calm screen, never re-admitted). Conducting moves with the account (owner, item 8): an owner's owner token is replaced and handed to the new device, a borrower's baton likewise (`session.holderMemberId`); the old device loses the seat at once (epoch bump) and the new one takes it on sign-in. | No PII added; edges unchanged. |

## 3. Cue layout (48 B, LE, DataView)
`0 u8 ver=1 · 1 u8 flags(b0 playing, b1 dyrygent, b2 chords, b3 audioAll, b4 colour, b5 live) · 2 u16 carolNo · 4 u32 seq ·
8 f64 anchorMs · 16 i32 anchorBeat×100 · 20 u8 bpm · 21 u8 tempo% · 22 u16 line · 24 i16 word · 26 u8 kamertonNonce ·
27 u8 pollHint(×0.5 s) · 28 u8 hbHint(×10 s) · 29 u8 appVer · 30 u8 packVer · 31 u8 configVer · 32 f64 colourStartMs ·
40 f64 kamertonAtMs`. One encoder in `server/session.js` and one decoder in `public/js/cue.js`, with a round-trip test.

## 4. Cloudflare settings (copy to README; the owner applies them)
- **Proxied (orange) DNS is required for any edge caching.** Today `cantare` is DNS-only → `ghs.googlehosted.com`. Option A or B is in QUESTIONS.md. **Do not flip it during the rehearsal window**, because of the domain-mapping SSL backoff (doc pitfall 4).
- **Bot Fight Mode:** on Free it is zone-wide (`mtudls.pl`) and **no rule can skip it**. It challenges `fetch()` polls, and a challenge page cached by the SW bricks the install. So turn it **off**, or go Pro and use Super BFM with a skip rule for the paths below. Never turn on "I'm Under Attack". Rocket Loader, email obfuscation and Always Online stay off.
- **Configuration Rule** for `/`, `/v1-3`, `/i/*`, `/q/*`, `/c/*`, `/sw.js`, `/manifest.webmanifest`, `/js/*`, `/icons/*`, `/data/*`, `/cue.bin`, `/api/join`, `/api/hb`, `/api/config`, `/api/logo/*`: Security Level = Essentially Off, Browser Integrity Check off.
- **Transform (rewrite) rule:** `/i/*`, `/q/*`, `/c/*` → `/index.html`. Otherwise every personal QR is its own cache key and hits the origin.
- **Cache Rules:**
  - `/cue.bin`: eligible, Edge TTL = respect origin (s-maxage=1), cache key ignores cookies and query.
  - Static + `/data/pack.*`: Cache Everything, respect origin.
  - Bypass: `/admin*`, `/api/admin/*`, `/api/join`, `/api/hb`, `/ws`.
  - **Tiered Cache (Smart)** on, for request collapsing.
- **Rate limits:** **never per-IP on public paths.** Polish carriers use CGNAT, so ~10k phones can sit behind one IPv4 and look like one client doing 10k req/s. The only rate-limit rule: `/api/admin/*` 10 req/min/IP (on top of the server lockout).
- **DDoS:** HTTP DDoS managed ruleset override, sensitivity **Low** (or action Log) for `/cue.bin`. A legitimate 100k req/s on one URL looks like a flood.
- **Verify:** `curl -sI https://cantare.mtudls.pl/cue.bin | grep -i cf-cache-status` shows HIT on the second request. `/cdn-cgi/trace` contains `ts=`.

## 5. Cell-tower risk (the real limit; ISP blocking is not)
- An LTE sector schedules only a few hundred **active (RRC-connected)** users; plan for 200–600. A 100k crowd in one square sits under ~20–60 sectors, plus any cells on wheels. Bytes don't saturate it: the cue is 48 B and the whole crowd's headers come to ~50 MB/s. **Random-access (PRACH), uplink grants and signalling** saturate first, at ~1,700–5,000 polls/s per sector at 1 s polling. Polls then time out in bursts.
- 100k installs/min on site is feasible at the edge and **not feasible on the radio** (≈1,667 × ~70 KB/s).
- **Mitigations:**
  - (1) **Install at home** from the invite link days before; posters carry the QR.
  - (2) Schedule-ahead with a 15–45 s lead, so one received cue plays the whole carol offline.
  - (3) Random poll phase plus jitter, and no polling while hidden.
  - (4) „Tryb oszczędny” at 5 s via `pollHint`.
  - (5) No singer WS keep-alives at Orszak.
  - (6) One small request per poll over H2/H3.
  - (7) The conductor and admin use a non-cellular uplink (venue Wi-Fi or a wired router).
  - (8) Organisers ask the carriers for cells on wheels (COWs).
- **Phones that never got a cue wait calmly on the lyric screen, with no "try again" prompt.**

## 6. Process
- Tests: extend `tests/regression.test.js` and do not replace it. Each lane adds `tests/<lane>.test.js`, and `npm test` runs `node --test tests/*.test.js`.
- Load: k6 via `docker run grafana/k6` against `:3100`. Cue 5k req/s; joins ramping to 1,700/s for 60 s. Abort at >1 % errors or p95 >500 ms. Through CF only a ≤200 req/s, 60 s smoke to read the HIT ratio.
- Perf: Playwright via `npx` (not a dependency), CDP 6× throttle (doc §4C).
- **Version:** v017 (app footer + SW cache name).

## Sign-off
- fable: AGREE
- neon: AGREE
- grok: AGREE
