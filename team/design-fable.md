# Design: fable

Baseline read: v016 = one Node process, WS rooms in memory, graph in one JSON file. Shell is 195 KB raw
(index 24, css 35, app 51, carols 46, rest 39), served **uncompressed** by origin; "~80 KB" only holds after brotli.
It is 23:00 UTC; build is due 03:30. So: **rehearsal path changes transport as little as possible; scale path is additive.**

## 1. Core idea: one cue, two transports
Server state shrinks to **one singleton `session`** (replaces `rooms`), persisted to `data/session.json` on change
(fixes doc §3.3: a Cloud Run restart no longer kills the kolędowanie). It is serialised to one **32-byte binary cue**:

| bytes | field |
|---|---|
| 1 | format version |
| 1 | flags: playing, mode(auto/dyrygent), chords, audioPolicy, colorCheck, live(window open) |
| 2 | `seq` (increments on every change; clients ignore older) |
| 2 | carol number `n` (stable numeric id, not array index) |
| 6 | `startedAtServerMs` (u48) |
| 4 | `startBeat` ×100 (i32) |
| 1+1 | bpm, tempoScale % |
| 2+2 | manualLine, manualWord (i16) |
| 4 | colorCheckStart (s) · 1 kamertonNonce · 1 poll hint (×0.5 s) · 1 heartbeat hint (×10 s) |
| 3 | versions: app (u8), pack (u8), config/labels+announcement (u8) |

The doc's 1–8 B example cannot carry Dyrygent taps, tempo and colour check; 32 B is still ≪ 1 packet and headers dominate anyway.
- **Polling (baseline, everyone):** `GET /cue.bin`, `Cache-Control: public, max-age=0, s-maxage=1`, `ETag: seq`. `.bin` is in
  Cloudflare's default cached-extension list, so it caches even before any rule exists (verify `cf-cache-status: HIT`).
- **WS fast lane (v016 behaviour, capped):** the same 32 bytes pushed on change. Server accepts at most `WS_MAX=300` singer
  sockets; upgrade number 301 gets 503 and that client simply stays on polling. Tomorrow's rehearsal therefore feels exactly
  like v016 (~100 ms taps), and Orszak degrades to polling with no code path of its own.
- Conductor and admin always get WS (they are 1–3 sockets). `leader_action` handlers stay as they are.
- Everything not in the cue (labels, announcement text, schedule, carol pack) lives in versioned, immutable JSON:
  `/data/config.<v>.json`, `/data/pack.<v>.json`. A version byte changing in the cue triggers one fetch.

### Numbers
- **Sync < 2 s:** poll 1 s ±15 % jitter + edge TTL 1 s → mean 1.0 s, p95 ≈ 1.8 s, worst ≈ 2.0 s + RTT. To make that
  irrelevant, `play` is **scheduled ahead**: lead-in default 2.5 s (admin knob 2.5 / 10 / 30 s per doc §4A), so every phone holds
  the cue before beat 0 and phones are within clock error (< 50 ms) of each other. Dyrygent taps cannot be scheduled: at 100k they
  lag 1–2 s. Recommend Z rytmem for Orszak, Dyrygent for ≤300 people (fast lane).
- **Edge load:** 100k phones × 1/s = 100k req/s at Cloudflare, ~150 B each way on H3 ≈ 120 Mbit/s for the whole crowd.
  Origin sees one revalidation per edge node per second: budget ≤ 300 req/s, served from a preallocated Buffer.
- **Poll hint byte** lets the admin switch to "tryb oszczędny" (5 s while a song auto-plays) if towers choke. Default stays 1 s.
- Polling stops when `document.hidden`, resumes at once on visible. 4 s abort, backoff ×1.5 to 8 s. LED goes grey after 10 s (v016 rule).

### Clock without WebSocket
`GET /cdn-cgi/trace` is answered by the Cloudflare edge itself and contains `ts=<epoch>.<ms>`: NTP-style offset with **zero
origin load**. 4 samples at start, best-RTT wins (same maths as `sync.js` today), 1 resample per 5 min. Fallback when absent
(local, tests): origin `GET /api/time`, `no-store`. WS clients keep the existing ping/pong.

## 2. Installs: 100,000 per minute, nobody retries by hand
An install is (a) the shell and (b) a graph registration. Only (b) needs the origin, and **singing needs neither identity nor (b)**.
- **Shell:** all static files from edge cache. Origin gets an in-memory file cache with brotli+gzip precomputed at boot
  (`node:zlib`, still zero deps), `s-maxage=60` on HTML and `sw.js`, `?v=NNN` + `immutable` on the rest.
  100k × ~70 KB br = 7 GB/min ≈ 0.93 Gbit/s: trivial for the edge, not for the cells (see §7).
- **Boot loader:** ≤2 KB inline script in `index.html` renders "Pobieram śpiewnik… nic nie musisz robić" and retries
  `import()` with jittered backoff and a `?r=n` buster (browsers memoise failed module loads). That is the "waits automatically" message.
- **Join becomes HTTP and idempotent:** the client generates its own `memberToken` (24 random bytes) and sends
  `POST /api/join {invite, memberToken, name|anonymous, method}`. A retry with the same token returns the same node, so
  retrying is always safe. The join sits in a `localStorage` outbox and is retried in the background (honours `Retry-After`,
  jitter, cap 30 s). The singer is already on the lyric screen meanwhile; footer shows "zapisuję…" then the node badge.
- **Origin shedding:** if event-loop lag > 150 ms or > 400 joins in flight → `503` + `Retry-After: 2–10` (random).
- **Graph store must change, it is the real bottleneck:** `admitChild` is O(n) `find` plus a pretty-printed whole-file
  rewrite per join. At 100k nodes that is ~40 MB per join onto GCS FUSE. Replace with `Map` indexes (id, memberToken,
  qrToken, transferCode, link token) and an **append-only journal**: joins buffered and flushed every 2 s as a *new* small
  object `data/journal/<ts>.ndjson` (GCS has no append), compacted into `invite-graph.json` at boot and every 10 min.
  Worst-case loss on crash: 2 s of joins, which the idempotent outbox replays. Stored fields unchanged (zero PII).
- 1,667 joins/s × ~0.1 ms CPU ≈ 17 % of one core. Cloud Run: `max-instances=1` (state is in memory), `min-instances=1`,
  2 vCPU, 1 GiB, concurrency 1000, CPU always allocated (the flush timer must run).
- Admin graph broadcast is throttled to 1 Hz (today: full O(n·links) recompute on every join and every socket close).

## 3. Owner changes (§2 of the brief)
1. **Singers have no buttons.** Singer flow: link → name / "Wejdź anonimowo" → waiting screen → lyrics. Removed for
   followers: lobby, code cells, `follower-dock` buttons, invite pill, ✕, songbook, solo demo. The name tap doubles as the
   Web Audio unlock; a later bare tap anywhere re-unlocks silently. Audio and chords follow the conductor's `audioPolicy`/`showChords`.
   Outside the scheduled window the waiting screen shows, as plain content, start time + countdown, personal QR and transfer key.
2. **Fixed time:** admin sets `startAt`/`endAt` in config. `live` flag in the cue. Outside the window: waiting screen.
3. **Hand-off:** `session.ownerId` (root) and `session.conductorId`. Owner taps "Przekaż prowadzenie" → QR
   `/h/<token>` (one-time, 120 s TTL). Scanner joins as usual if new, then `POST /api/handoff`; server sets `conductorId`,
   the borrower gets the leader dock, the owner's dock collapses to one 76 px button "Odbierz prowadzenie" (also in `/admin`).
   Borrower cannot lend onward. Session state is untouched, so the song continues across the switch.
4. **No codes:** `create_room`/`join_room`, `/r/CODE`, share-code modal and the 4-cell input are deleted, not hidden
   (also removes the Gboard workaround code). One session is created at boot.
5. **Labels:** `public/js/labels.js` = default Polish dictionary; DOM uses `data-l="key"`. Overrides in `data/labels.json`,
   edited in an `/admin` table (key · default · override · reset). Server **rejects any value matching `/pok[oó]j/i`**, and a
   test scans defaults, HTML and JS strings (lyrics excluded) for the same.
6. **Graph:** "Tylko diody" toggle hides names/labels. Visibility: heartbeat byte `"1"` = visible, `"0"` = hidden (WS), or
   `POST /api/hb {memberToken, v}` for polling clients; period comes from the cue hint (30 s up to 2k online, 300 s at 100k
   = 333 req/s). Held in a memory `Map` only, never written, so still no `lastSeenAt`. Ring = online ∧ visible.
   **Christmas tree:** root is the star; BFS order fills rows of capacity 1, 3, 5, … (a child never shares a row with its
   parent), rows centred, trunk rect below, legend under the SVG. Edges stay: gold = link, emerald dashed = QR.
   Above 2,000 nodes draw depth ≤ 3 plus per-subtree counts (SVG cannot hold 100k).
7. **Colour check is admin-only:** button moves from the leader dock to `/admin` (`POST /api/admin/act`).
8. **Carol admin (laptop layout):** list, add, edit, remove, reorder, "w programie" checkbox. OCR: tesseract.js + wasm core +
   `pol` traineddata **vendored** under `public/admin-vendor/` (pinned version, same-origin, excluded from SW and from the
   singer HTML), dynamically imported on first use; result lands in a textarea for the edit step. A test greps the singer
   bundle and `sw.js` for `tesseract`.
9. **koledy.eu:** `scripts/import-koledy.mjs` (plain `fetch`, 500 ms spacing, raw pages in `data/koledy-raw/`, resumable)
   → committed `server/seed/koledy.json` (text only) → copied to `data/carols.json` on first boot; admin edits mutate that.
   Singers get `/data/pack.<v>.json` (carols marked "w programie"; default all), fetched after the shell into a separate
   `cantare-data` cache that survives shell updates. The 5 hand-timed carols stay in `carols.js` untouched.
   **Light effect for text-only carols:** one beat per **syllable** (Polish vowel groups, `i`+vowel not counted), a word lasts
   its syllables, +2 beats breath per line; dynamics mp, last line of a stanza mf, refrain f. Carols are mostly syllabic, so
   this beats even word timing. Emitted through the existing `w()` shape, so `buildSongTimeline` and the renderer are reused.
   Imported carols open in Dyrygent (tap per line) by default; Z rytmem available with the 75–125 % tempo control.
10. **PIN:** `POST /api/admin/login {pin}` → `timingSafeEqual` → HMAC-signed 12 h token kept in `sessionStorage`; the PIN
    itself is never stored client-side. 5 attempts/min, then exponential lock. `ADMIN_KEY` header still accepted as fallback.
    Remove: the `'carmen-admin'` default, `ENV ADMIN_KEY` in the Dockerfile, and the startup `console.log` that **prints the key**.
    With neither variable set, admin is disabled.
11. **Variants:** `public/v1|v2|v3/index.html` + one skin CSS each, all importing the same `/js/*`. `/` serves the file named
    by `RECOMMENDED_VARIANT` (no redirect, so `start_url` and SW scope are stable). v1 = spec. v2 = larger next-line preview +
    pre-start countdown. v3 decided in review. v2/v3 only after the v1 build has passed its tests.
12. **Footer** stays (installed · version · synced); "zsynchronizowano" = last cue applied, from either transport.

## 4. Service worker
Shell cache `cantare-pwa-017`; never intercept `/cue.bin`, `/cdn-cgi/`, `/api/`, `/admin*`, `/data/*` handled cache-first
in `cantare-data`. App-version byte in the cue ≠ own → `registration.update()`; **reload is deferred until not playing**
(today `controllerchange` reloads mid-song).

## 5. Budget phones (doc §4B)
Audit `animationLoop`: word changes are discrete, so drive them with one `setTimeout` to the next word boundary and let CSS
transitions animate; rAF only during the 3-2-1 and breath arc; nothing runs while paused or hidden. Three recycled line nodes,
no node creation during playback. Colour check = one opacity/transform layer, not `background-color` on `body`.

## 6. Cloudflare (README section)
- `cantare` must be **proxied** (today the doc says DNS-only: with a grey cloud there is no CDN at all). Risk: the Cloud Run
  domain-mapping certificate renewing behind the proxy; SSL mode Full, no forced HTTPS redirect on `/.well-known/*`. Must be verified.
- Rewrite rule `/i/*`, `/q/*`, `/h/*` → `/index.html`, otherwise every personal QR is a unique cache key and hits origin.
- Cache rule: respect origin TTL for `/cue.bin`; Always Online off; no HTML rewriting features (Rocket Loader, email obfuscation).
- **CGNAT is the trap:** thousands of phones share one carrier IP, so 100k polls/s from a few dozen IPs looks like an L7
  flood. No per-IP rate limit on `/cue.bin`, `/api/join`, `/api/hb`, static; HTTP DDoS ruleset sensitivity lowered for this
  host; Security Level low and Browser Integrity Check off for those paths; never "Under Attack". The one free rate-limit rule
  goes on `/api/admin/*`.
- Bot Fight Mode on Free cannot be skipped by rule and is zone-wide (`mtudls.pl`). It challenges `fetch()` polls, and a
  challenge page breaks SW install. Either off for the zone or Pro (Super BFM + skip rule). Owner decision.

## 7. Cell-tower risk (not ISP blocking)
An LTE sector schedules a few hundred *active* users. 100k people stand under a few dozen sectors, so 1 s polling keeps
thousands of phones per sector in RRC-connected state: uplink scheduling requests and signalling saturate long before
bandwidth does. Polls then time out in bursts. Hence: schedule-ahead (a phone that got the cue once plays offline), poll
hint to 5 s, install at home from the invite link before the event, H3/0-RTT, single-packet payloads, and for the conductor
a non-cellular uplink. 100k installs/min on site is edge-feasible and radio-infeasible; the loader makes it queue gracefully.

## 8. Tests
- `npm test`: session singleton + cue encode/decode round-trip, idempotent join, shed → 503 + `Retry-After`, journal
  replay after kill, hand-off + pull-back, PIN login/lockout and that no log line contains the PIN, label override + "pokój"
  guard, zero-PII scan of every file in `data/`, visibility ring, pack endpoint, carol CRUD, no-tesseract-in-singer.
- `tests/load/` with k6 via Docker (`grafana/k6`, not installed on srv001) against `:3100`: cue 5k req/s (≫ what the edge
  passes through), joins ramping to 1,700/s for 60 s, thresholds abort at 1 % errors or p95 > 500 ms. Through Cloudflare
  only a ≤200 req/s, 60 s smoke to read the HIT ratio.
- `tests/perf/`: Playwright via `npx` (not a dependency), CDP 6× CPU throttle: long tasks during a full carol and the
  colour check, heap after 20 min of looped playback.

## 9. Order (rehearsal first)
1. Session singleton, no codes, singer screen without buttons, schedule window. 2. PIN. 3. Hand-off. 4. Labels.
5. Graph tree/diodes/ring + admin colour check. 6. Importer, pack, syllable timing, carol admin. — **rehearsal-ready, WS only.**
7. `cue.bin` + polling + edge clock. 8. HTTP join/outbox, Map indexes, journal, shedding. 9. Static cache + brotli, loader, SW.
10. OCR. 11. Load/perf tests, README. 12. v2/v3.

## 10. Questions for the owner
- Cloudflare plan, and may Bot Fight Mode be turned off for the whole `mtudls.pl` zone?
- May singers still see their personal QR and transfer key on the waiting screen (as content, no buttons)?
- OK to vendor ~10 MB of tesseract assets into the repo/image (admin only), instead of loading them from a public CDN?
