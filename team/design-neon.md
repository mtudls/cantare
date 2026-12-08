# Cantare — Design Proposal (neon)

**Baseline:** `v016` + `docs/REQUIREMENTS_AND_ARCHITECTURE.md` (§4 target) + `team/BRIEF.md` §2.
**Deadline:** Rehearsal build tested by **03:30 UTC** (~4.5h from 23:00 UTC); rehearsal-critical features first, scale/variants immediately after.

## 1. Core Architecture & State Model (Single Kolędowanie)
- **Single persistent event (`data/event-state.json`):** Replace ephemeral 4-char rooms for tomorrow's flow with one active *kolędowanie* (`id: 'main'`), persisted via debounced atomic write (with `writeFileSync` fallback for GCS FUSE) so Cloud Run restarts never strand singers.
- **Event schedule & zero-button singer (§2.1, §2.4):**
  - `data/event-config.json`: `{ startAtIso, endAtIso, lockedMode, leadInMs, syncMode: 'hybrid'|'cue'|'ws' }`.
  - Skip 4-char code inputs and Lobby selection screens. Unauthed visitors on `/i/<token>` or `/q/<token>` see only the Name / „Wejdź anonimowo” gate; `/` without token shows the invite gate + 12-letter transfer key recovery. Once admitted (or reopening PWA), users enter Stage directly.
  - **Singer stage = zero buttons:** No header actions, no audio/chords/leave/invite controls, no tap-to-dismiss on Orszak RGB. Only title/verse/dynamic meta, optional announcement banner, 3-tier expressive lyrics + breath arc + 3-2-1 countdown + 6 dynamic dots, and the 3-column footer (`zainstalowano` | `wersja` | `LED + zsynchronizowano`). Pre-event window shows a calm zero-button waiting canvas that auto-starts when the conductor begins.
- **Conductor hand-off & reclaim (§2.2):**
  - Event state tracks `ownerMemberId` (admin/root), `conductorMemberId`, `conductorEpoch` (monotonic uint), and a single-use `handoffToken` (16B `base64url`, 5-min TTL).
  - Conductor taps **„Przekaż prowadzenie”** → shows offline SVG QR (`${location.origin}/c/<handoffToken>`). Scanning admits/binds the borrower to the **same** *kolędowanie* with the conductor dock (songbook, play/pause, tempo, Dyrygent mode, Kamerton, verse pills) — **excluding** Orszak RGB.
  - Admin/owner taps **„Odbierz prowadzenie”** at any time → increments `conductorEpoch`, revokes borrower immediately back to zero-button singer view.
- **Admin-only Orszak RGB (§2.6):** Remove `🎨 Orszak` from conductor dock. Trigger via `POST /api/admin/color-check` (admin PIN auth only, configurable lead-in `300ms`–`30s`). Singers cannot dismiss.

## 2. Admin Panel (`/admin`, Laptop-First)
- **PIN auth (§2.12):** Load `ADMIN_PIN` from env / `.env` (zero-dep `.env` reader, gitignored), keeping `ADMIN_KEY` as fallback. Compare with `crypto.timingSafeEqual`. **Remove `ADMIN_KEY` stdout logging from `server/index.js:1006`.** `POST /api/admin/login` exchanges PIN for HMAC-SHA256 session token stored in `localStorage` (`x-admin-key` header kept for scripts/tests).
- **Editable UI labels (§2.3):** Central `DEFAULT_LABELS` map (`data/labels.json`, served at `/api/config` with `ETag` + `s-maxage=10`). DOM elements bind via `data-label="<key>"` (e.g. `conductorRole: "Prowadzący kolędowanie"`). Server rejects `/\bpok[oó]j/i` in any UI label (strict rule: only inside carol lyrics).
- **Christmas-tree invite graph (§2.5):**
  - **Layout:** Root star (`✦`) at apex `(W/2, 44)`. Depth `d` maps to row `y = 64 + d * yStep`; nodes center symmetrically within a triangular cone (`tierSpan(d)`) over a subtle evergreen silhouette, keeping gold (link) and dashed emerald (QR) `<path>` edges visible.
  - **Diodes-only toggle:** Switches nodes between full badges and compact status diodes (`r=6`: emerald = online, dim slate = offline, gold star = root) so hundreds/thousands of nodes fit cleanly.
  - **Page Visibility ring (zero PII):** Extend the 1-byte heartbeat: client sends `"1"` (`visible`) or `"0"` (`hidden`) on jittered 30–40s interval + immediate 1B send on `visibilitychange`. Server stores `ws._visible` in memory only (never persisted to `invite-graph.json`). Admin SVG draws a concentric glowing ring (`r = diodeR + 4`) around online+visible diodes.
  - **Legend below:** Move `.legend` directly beneath `#tree-svg`, adding the visibility-ring icon.
- **Carol CRUD & browser OCR (§2.8):**
  - `POST /api/admin/carols` & `DELETE /api/admin/carols/:id` persist custom/edited carols in `data/carols-custom.json` (protecting the 5 hand-timed originals from deletion/overwrite).
  - **Lazy OCR:** Load `tesseract.js` + Polish `pol` traineddata **only** when admin opens OCR on `/admin` (never imported in singer JS or `sw.js`). Photo upload/paste → OCR progress → editable verse/line textarea → preview & save.

## 3. Carols Catalog (`koledy.eu`) & Lightweight Shell (§2.9, §4B)
- **Polite crawler (`scripts/crawl-koledy.mjs`):** ≤2 req/s (550ms floor delay), caches raw HTML in `data/koledy-raw/` (gitignored), emits `public/data/carols-extra.json` (text-only carols with full verses).
- **5 hand-timed carols untouched:** Keep exact beats, dynamics, pitch, melody, and chords from v016 (`handTimed: true`).
- **Auto light effect for text-only carols:** Deterministic client-side `synthesizeCarolTiming(carol)` (0 extra bytes on wire): allocates beats per word by Polish vowel-cluster count (clamped `0.5..2.5` beats, default 96 BPM), sets `breathBefore` on phrase starts, and applies a gentle dynamic arc (`p→mp→mf→f→mp`) + subtle pitch wave (`-1..+2`). Works in both auto-tempo and line/word-tap Dyrygent mode.
- **Shell size budget (~80 KB):** Current v016 shell is 195 KB raw (incl. 46 KB `carols.js`, 13 KB `admin.js`). Moving all carol data out into `/api/carols.json` (cached by SW after shell boot, versioned via `catalogVer`) and stripping unused lobby/code UI trims the singer shell to **~85 KB raw (~25 KB Brotli)**. Full `carols.json` (~150–250 carols text-only) ≈ **~150 KB raw (~42 KB Brotli)**.

## 4. Scale: 100k Installs/Min & <2s Sync for 100k Users (§2.10, §4A)
- **Bandwidth math (100,000 installs/min = 1,667/s):**
  - Cold install = ~25 KB (shell) + ~6 KB (192px icon) + ~42 KB (`carols.json`) ≈ **73 KB Brotli**.
  - Edge egress: `1,667/s × 73 KB ≈ 122 MB/s (~975 Mbps)` across ~5 static requests = **8.3k req/s**. Cloudflare Warsaw (WAW) PoP absorbs this at >99.9% cache HIT (`Cache-Control: public, max-age=31536000, immutable` on versioned assets; `s-maxage=60, stale-while-revalidate=300` on HTML).
- **Automatic wait queue (no manual retry):**
  - **Root bottleneck in v016:** `InviteGraphStore._save()` synchronously rewrites the entire JSON on every join (~50 joins/s max on GCS FUSE). **Fix:** In-memory graph + append-only NDJSON journal flushed every 500ms + periodic compacted snapshot.
  - **Admission backpressure:** `POST /api/invite/claim` checks inflight count & event-loop lag (>80ms or >400 inflight → returns `202` `{ queued: true, retryAfterMs }` with `Retry-After`). Client displays calm waiting screen (*„Dużo kolędników dołącza naraz — łączę automatycznie…”*) and retries with jittered exponential backoff (`1s..8s`) — zero manual taps. Static shell + cue still work offline while admission drains.
- **<2s sync via CDN-cached 28-byte Binary Cue (`GET /api/cue`):**
  - Fixed 28B big-endian frame: `u16 seq`, `u16 songIdx`, `u8 flags` (`playing|conductor|chords|audioAll|colorCheck|locked`), `u8 bpm`, `u8 tempoPct`, `u8 catalogVer`, `i32 startBeatX100`, `u48 startedAtMs`, `u16 manualLine`, `i16 manualWord`, `u32 colorCheckStartSec`, `u8 colorCheckStepSec`, `u8 configVer` (triggers `/api/config` refresh for labels/announcements).
  - Headers: `Content-Type: application/octet-stream`, `Cache-Control: public, max-age=0, s-maxage=1, stale-while-revalidate=2`, `ETag: W/"<seq>"`, `X-Origin-Ms: <now>`.
  - **Latency math:** Clients poll with `If-None-Match` every `700ms + rand(0..250ms)` (mean 0.825s, max 0.95s). Mean sync = `0.5s (edge TTL) + 0.41s (poll) = 0.91s`, **worst-case <1.95s (<2s)**; clients only refetch `/api/carols.json` or `/api/config` when `catalogVer`/`configVer` changes.
  - **Origin load:** 100k clients ≈ 121k req/s at edge (`304` ~100B headers over H2/H3) → **~1 req/s per Cloudflare PoP** (<5 req/s to Cloud Run, **99.995% cache hit**).
  - **Clock sync without WS:** Derive `clockOffset = Number(X-Origin-Ms) + Number(Age||0)*1000 + rtt/2 - Date.now()` on cue responses (best of 4 lowest-RTT samples) — zero extra origin hits.
  - **Schedule-ahead lead time:** `2.5s` normal LTE; `15–30s` Orszak mode. Once a phone receives 28B, it sings the entire 3-min carol **100% offline**.
  - **Hybrid mode:** Rehearsal uses WS (instant presence + visibility rings) + `/api/cue` fallback; Orszak toggle switches singers to pure `/api/cue` polling while `/admin` + conductor stay on WS.
- **Cloudflare settings (documented in `README.md`):**
  - **Bot Fight Mode / WAF:** Skip Rule on `/sw.js`, `/manifest.webmanifest`, `/api/cue`, `/api/carols.json`, `/api/config`, `/js/*`, `/icons/*`, `/data/*` so JS challenges never break SW registration or binary polling.
  - **Cache Rules:** Cache Everything + strip cookies/query strings on static assets & `/api/cue`; Bypass Cache on `/admin`, `/api/admin/*`, `/ws`.
  - **Rate limits & DDoS:** Exempt `/api/cue` from IP rate-limiting & lower HTTP DDoS sensitivity — 10k phones behind one Polish MNO CGNAT IP polling 1/s = 10k req/s from 1 IP. Rate-limit only `/api/admin/*` (20 req/min/IP).
- **Cell-tower risk (not ISP blocking):** At 100k people in one Warsaw plaza, 4G/5G sectors saturate on **RRC setup & PRACH signaling** (~1–3k active RRC/sector), not ISP blocks. Mitigations: pre-install PWA before arriving, 28B H3/QUIC cues (minimal radio wakeups), adaptive poll backoff on packet loss, and 15–30s schedule-ahead so playback survives total mid-song radio blackouts.

## 5. Budget Phone Performance (§4B) & UX Variants (§2.11)
- **v016 perf fixes (all compositor-only):**
  1. Stop idle `requestAnimationFrame`: run rAF **only** while `isPlaying` or `colorCheck` is active; in paused/Dyrygent mode, render once on state change (0% idle CPU/battery).
  2. Replace `progressFill.style.width` (layout thrash every frame) with `transform: scaleX(...)` (`transform-origin: left`).
  3. Replace `.ambient-aura` `transition: background` (full-screen repaint) with static radial gradient + `opacity` transition.
  4. Cache active line's `.word` span array on line change (no `querySelectorAll` per frame).
- **3 UX Variants (`/v1`, `/v2`, `/v3`, `/` → recommended):** Shared backend & JS engine, variant selected by URL path + lightweight CSS/view skin:
  - **`/v1` (Spec-exact, default for rehearsal):** Exact §2.1–2.7 simplification of v016.
  - **`/v2` (Winter Legibility):** Larger fluid typography (`clamp`), higher night-glare contrast, auto-dimming header during singing, gentler verse crossfades (`opacity`/`transform`).
  - **`/v3` (Candlelight Choir):** Full-bleed luminous choir canvas turning 100k screens into a synchronized warm-gold candlelight wave synchronized with dynamics, with phrasing-timed next-line preview and floating minimal footer.

## 6. Verification Plan (§2.13, §4C)
1. **Regression (`npm test`):** Cover PIN auth, zero-PII DB + `"0"`/`"1"` visibility heartbeat, single-event auto-join, conductor QR hand-off & reclaim, label editing + `"pokój"` guard, admin-only Orszak check, 28B `/api/cue` codec, carol CRUD + timing synth, and `/v1`–`/v3` routes.
2. **Load tests (`tests/load/` — k6 or Node):** Run against local origin (`:3100`) & local cache proxy: (a) 100k-equiv cue polling + ETag 304, (b) 1,667/s join burst verifying auto-wait `202` recovery & bounded heap. Through Cloudflare: cautious ramp (10→50→200 VUs, abort immediately on any 403/429/5xx) checking `cf-cache-status: HIT`.
3. **Budget-phone profile (Playwright, 6× CPU throttle + Slow 3G):** Assert CLS = 0, heap <30 MB with no leak over soak, long tasks <50ms, 60fps word & Orszak transitions.
