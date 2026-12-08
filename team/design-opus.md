# design-opus: §2 changes on v016, and the path to doc §4

Time now 23:00 UTC; deploy-ready 03:30. Priority: **rehearsal build (P0) first, scale (P1) second.**

## 0. Facts from reading v016 (they drive the design)
- Shell today is ~200 KB raw / **40 KB gzip** (app.js 51 KB, carols.js 46 KB, styles 35 KB). Moving carols to JSON leaves ~33 KB gz.
- **Every singer holds a WebSocket.** A Cloud Run instance accepts at most **1000 concurrent requests**, and each WS counts as one. With in-memory rooms we must run `max-instances=1`, so **v016 tops out at about 1000 singers.** That is the binding scale bug, so singers move off WS.
- `invite-graph.js` rewrites the whole JSON on each change. At 1,667 joins/s that means full-file GCS FUSE writes of a 15 MB file: impossible. Persistence must be batched.
- `server/index.js:1006` **logs ADMIN_KEY**, and the Dockerfile bakes in `ADMIN_KEY=carmen-admin`. Both go away (§2.12).
- Rooms live only in memory, so a deploy kills the live session (doc pitfall 3). The single kolędowanie must be persisted.
- styles/app use `text-shadow`/`filter`/`box-shadow` animation in 43 places. These are paint-heavy and are a Phase C target: animate the glow as a pre-rendered layer's `opacity` instead.

## 1. Data model: one kolędowanie
`data/live.json` (persisted on every change, loaded at boot):
`{ title, startsAt, endsAt, ownerToken, borrowToken|null, borrowExpires, state{…v016 state…}, seq, cfgVer, carolsVer }`
- No codes and no `rooms` Map for singers. `create_room`/`join_room` stay in code but the UI no longer reaches them (feature kept, hidden).
- `labels.json`: key→text for every UI string (`conductorTitle: "Prowadzący kolędowanie"`, …). Admin edits it, and the client applies it via `data-l="key"` attributes. The defaults live in the shell, so it works offline.
- `carols-custom.json`: admin-added carols plus a `hidden[]` list of ids.

## 2. Sync: a CDN-cached binary cue replaces singer WS (doc §4A, owner §2.10)
**`GET /api/cue`** returns 40 B, little-endian, with `Cache-Control: public, max-age=0, s-maxage=1, stale-while-revalidate=2`, an ETag of `seq`, and `Access-Control` not needed (same origin).
```
0 u8 ver | 1 u8 flags(playing,conductor,chords,leaderOnlyAudio,live,colorCheck)
2 u16 songIdx | 4 u32 seq | 8 f64 anchorMs (server epoch) | 16 f32 anchorBeat
20 u16 bpm×10 (tempo-scaled) | 22 u16 line | 24 i16 word | 26 u16 kamertonNonce
28 u32 cfgVer | 32 f64 colorCheckStartMs
```
- **Schedule-ahead:** `play`/`select_song`/`kamerton`/`color_check` set `anchorMs = now + L`. The default L is **2.5 s** (admin-editable from 1 to 60 s; use 10–30 s at Orszak). Every phone that has the cue before the anchor starts on the same frame. A late phone computes the current beat and joins mid-phrase, as `computeCurrentBeat` already does.
- **Polling:** every **1.5 s ± 0.25 s jitter** while visible and live, every **10 s** outside the live window, and **not at all when hidden**. Use `fetch` with `If-None-Match`, so most replies are a 304 with no body.
- **Propagation latency** = poll wait + edge age + RTT. Median ≈ 0.75 + 0.5 + 0.15 ≈ **1.4 s**, p95 ≈ **2.0 s**. Because of schedule-ahead, starts are *aligned* to ±100 ms (bounded by clock offset, not propagation). Conductor line taps arrive in about 1.4 s median, which the existing next-line preview hides.
- **Clock offset without origin load:** take 3 samples of `GET /cdn-cgi/trace` (Cloudflare's edge clock: `ts=…` in ms, NTP-disciplined) and keep the min-RTT sample. Fall back to `/api/time` when there is no CF (localhost, tests). Cloud Run's clock is Google-NTP, so server and edge agree within a few ms.
- **Load:** 100k / 1.5 s ≈ **67k req/s at the edge.** With Tiered Cache and s-maxage=1, the origin sees about 1 req/s per upper-tier PoP, i.e. **<10 req/s.** Body bandwidth is ~0, and headers are about 300 B, so ≈ 20 MB/s across the whole crowd.
- `sync.js` keeps its API (`onState` callbacks) but is backed by the cue poller, so app.js changes stay small. The footer "zsynchronizowano" shows the time of the last 200/304.
- **WS stays only for admin and the active conductor** (at most a handful of sockets). Its actions go to the server, which stamps the time, bumps `seq` and updates the cue.

## 3. Presence and heartbeat (diodes and the visibility ring), no new PII
- `POST /api/hb` with body `"<memberId>:<v>"` (v = 1 visible / 0 hidden). The reply is the next interval in seconds.
- **Adaptive interval** = `max(30, N/1000)` s + 0–10 s jitter, so the origin sees **≤1,000 req/s at any N** (100 s at 100k). Online means a beat within 2.5× the interval.
- On `visibilitychange`, send one immediate beat via `sendBeacon` (debounced 2 s). That drives the ring.
- Stored in memory only (`Map id→{t,v}`), never persisted, and no IP/UA anywhere. This replaces the WS `"1"` heartbeat; the jitter principle is kept.

## 4. Join and install at 100k/min (§2.10 "waits automatically")
- Static files (shell, `carols.<hash>.json`, icons) are cached at the edge (Cache Rule: Cache Everything, versioned filenames, `immutable`). HTML uses `s-maxage=60`. **The origin sees only misses.**
- The bandwidth figure: 1,667 installs/s × (33 KB shell + ~150 KB gz carols) ≈ 2.4 Gbit/s at the edge. Cloudflare handles that easily. The radio cells are the limit (§7).
- **Singing never waits for registration.** The shell loads, polls the cue and sings at once. Registration happens via `POST /api/join {inviteToken,name}`, which replaces the WS `claim_invite`, and retries in the background.
- The server admits at a token-bucket **800/s**. Above that it answers `429 Retry-After: n`, with n computed from the queue depth.
- The client retries with full-jitter exponential backoff (1→30 s, honouring Retry-After) and never needs a manual retry. A calm pill shows: *„Dużo osób dołącza — zapisujemy Cię automatycznie, możesz już śpiewać”*.
- **Graph persistence:** append NDJSON (`graph.log`) plus a snapshot every 60 s. Do not rewrite 15 MB per join.

## 5. Owner changes 1–9, 11, 12 on v016
1. **No singer buttons.** In the live window the singer view is lyrics + footer, with no ✕ and no menus. Outside the window there is one pre-screen: name / „Wejdź anonimowo”, an install pill, a countdown *„Kolędowanie zaczyna się o 18:00”*, and the transfer key in a fold. Wake Lock stays on.
2. **Hand-off:** "Przekaż prowadzenie" → server mints `borrowToken` (one-time, 120 s TTL) → QR `/c/<token>` (offline `qr.js`) → the borrower scans it, claims it over WS, and becomes the *active* conductor. The owner device keeps a single big **„Odbierz prowadzenie”**, which revokes instantly. The server accepts `leader_action` only from the active socket. The owner token comes from the admin ("Prowadź z tego urządzenia" in /admin, or the owner QR).
3. **Labels:** an /admin table of key | default | current, saved to `labels.json`. Clients fetch `/api/config` (labels + announcement + logo version, `s-maxage=5`) whenever cue `cfgVer` changes. Announcements also move here, because singers no longer receive WS broadcasts.
4. **No codes:** `/` and `/q/<token>` and invite links go straight to the single kolędowanie. Code entry and selection screens are removed from the flow.
5. **Graph:** a "Christmas tree" layout, i.e. a level-order tree with a star at the root. The row width grows linearly with depth (`w_d = w0 + k·d`), and rows with more than ~60 nodes wrap into the next row band, which keeps the triangle silhouette.
   - The edge paths stay, with gold = link and dashed emerald = QR.
   - A toggle switches to "diody" mode (r = 3, no names). A ring marks visible members, and the legend sits under the drawing.
   - Use SVG up to 2k nodes and canvas above that. The admin polls `/api/admin/graph` every 2 s instead of a per-join WS push, which would be a 1.7k msg/s storm.
6. **Orszak RGB** becomes an admin-only button. The server checks admin auth on `color_check`, and the button disappears from the conductor UI.
7. Keep the lyric light effect, the footer, Kamerton and audio, simplified. Do not add features.
8. **Carols CRUD + OCR** (admin, laptop layout): a list with search, hide/delete, and "Dodaj".
   - "Z ekranu" = paste text; "Ze zdjęcia" = `import()` tesseract.js v5 from jsDelivr with `pol` traineddata, **lazy-loaded on /admin only**. The admin is online, so it is not vendored, and the singer bundle stays at 0 bytes of it.
   - An edit step (title, verses separated by a blank line) leads to `POST /api/admin/carols`, which bumps `carolsVer`.
9. **koledy.eu import:** `scripts/crawl-koledy.mjs` (node, ≤2 req/s, User-Agent "Cantare-importer", raw pages cached in `data/koledy-raw/`) parses to `public/data/koledy.json`, which is committed, so the crawl is a one-off.
   - **Auto-timing for text-only carols:** count syllables per word (Polish vowel groups a ą e ę i o ó u y). Give 1 beat per syllable at the carol's bpm (default 96) and 2 beats of breath per line end. Use dyn `mp`, the last line `mf`, pitch 0. That works in "Z rytmem", and Dyrygent per-line taps work unchanged.
   - The 5 hand-timed carols are untouched.
   - The server merges built-in, koledy and custom carols, minus hidden ones, into `/carols.<hash>.json` (`immutable`). The SW caches it after the shell loads, and `songIdx` in the cue indexes into it.
11. **Variants:** the server serves the same `index.html` at `/v1 /v2 /v3`, with `<html data-v="n">` injected. Variant differences are CSS/JS branches, so there is one SW and one shell. `/` serves the recommended one (`UX_DEFAULT` env). **Build v1 only before 03:30**, and v2/v3 only if time remains.
12. **PIN:** `ADMIN_PIN` from env (`.env` loaded by a tiny zero-dep parser), falling back to `ADMIN_KEY`.
   - Compare with `crypto.timingSafeEqual`.
   - Lock out for 10 min after 5 failures (global counter, no IP stored).
   - Never log it. Drop the Dockerfile default and the console.log.
   - The admin's localStorage keeps a server-issued session token, not the PIN.

## 6. Cloudflare settings (to be written into the README; the owner applies them)
- **The DNS record must be proxied (orange)** or there is no edge cache. Today `cantare` is DNS-only to `ghs.googlehosted.com`.
  - Option A: keep the domain mapping, go orange, and set SSL mode = Full (strict). The risk is that the Google cert renewal needs the HTTP challenge to reach Google; it works for Cloud Run but must be verified.
  - Option B: proxy to `carmen-…run.app` with an Origin Rule that rewrites Host and SNI.
  - → **QUESTIONS.md**: the owner picks one. Until then everything works, just uncached. That is fine for the rehearsal (small crowd).
- **Bot Fight Mode (Free) cannot be bypassed by any rule, so turn it OFF.** On Pro+, use Super Bot Fight Mode with "Definitely automated = Allow" for the skip paths. A JS challenge on `fetch`/SW requests can't be solved, which would break install and the cue.
- **A Configuration Rule** for paths `/api/cue /api/hb /api/join /sw.js /carols.* /js/* /icons/* /cdn-cgi/trace` sets Security Level = Essentially Off and Browser Integrity Check off. Never enable "I'm Under Attack".
- **Cache Rules:**
  - `/api/cue`: eligible, Edge TTL = respect origin (s-maxage=1).
  - Static: Cache Everything, respect origin.
  - `/api/admin/*`, `/api/hb`, `/api/join`, `/ws`: bypass.
  - Turn on Tiered Cache (Smart, free) for request collapsing.
- **Rate limits are never per-IP on public paths.** Polish carriers use CGNAT, so thousands of phones share one IPv4. The only limits are `/api/admin/*` (10/min/IP, plus the server lockout) and `/api/join` (per-IP 300/10 s, generous for NAT).
- **DDoS:** in the HTTP DDoS managed ruleset override, set sensitivity to Low or action to Log for `/api/cue`. A legitimate 67k rps spike on one URL looks like a flood.

## 7. Cell-tower risk (the real limit; ISP blocking is not)
- An LTE sector serves roughly **200–600 RRC-connected users** and has a finite random-access (PRACH) and signalling budget. A 100k crowd sits under only ~20–60 sectors (plus any cells on wheels). Bytes are not the problem: the cue is 40 B. The **number of radios that wake at once** is.
- Mitigations:
  - **Pre-install before the event.** QR codes on posters days ahead; at the event, the shell and carols are already in the SW cache.
  - **Schedule-ahead** with a 10–30 s lead at Orszak, so a phone that gets *one* cue sings the whole carol offline.
  - Jittered polling that **stops when hidden**.
  - No WS keep-alives on singers.
  - One fetch per poll (HTTP/2/3 reuses the connection).
  - Organisers should ask carriers for cells on wheels (COWs).
  - Even if cells saturate, phones holding the last cue keep singing, and the next cue gets through on the next successful poll.

## 8. Tests (scripted, frugal)
- **node --test:** cue encode/decode round-trip; hand-off (mint/claim/expire/revoke, non-active socket rejected); PIN (good/bad/lockout, never in logs); labels CRUD; carols add/hide/merged hash; syllable timer; zero-PII on `/api/join`+`/api/hb` (stored keys ⊆ allowed); 429/Retry-After admission; color_check requires admin.
- **k6** (`tests/load/*.js`), run against the local and Cloud Run origin only. It ramps 10→500 rps and **aborts on >1% errors**.
  - `cue` must hold p95 <50 ms at origin; `hb` must hold 1k rps; `join` must hold 800/s with clean 429s above that.
  - Through Cloudflare: at most a brief 1k rps cue check to confirm cache HIT headers, no more.
- **Phase C:** Playwright with 6× CPU throttle and a 2 h heap probe on the singer view and the Orszak transition.

## 9. Build order (≤30 min items; detailed in TODO.md)
P0: live.json + cue endpoint + poller in sync.js · /api/join + backoff · hb + visibility · no-code flow + singer no-buttons · hand-off QR · PIN · admin-only Orszak · labels+config · graph tree/diodes/ring/legend · carols JSON split + koledy crawl + auto-timing · carol CRUD + OCR · tests.
P1: CF README section · k6 scripts · graph NDJSON persistence · v2/v3 · paint-jank fixes.
