# Cantare — Project Summary, Requirements, Discoveries & Future Architecture

**Project:** Cantare (*śpiewniki na żywo*) — Live Synchronized Carol-Singing PWA  
**Repository:** `git@github.com:mtudls/cantare.git` *(renamed from `carmen`)*  
**Current Version:** `v016` (commit `cf1bd65` on `main`)  
**Live Deployment:** GCP Cloud Run (`europe-west1`, project `carmen-mtudls`)  
- Active URL: `https://carmen.mtudls.pl` (`https://carmen-508498646114.europe-west1.run.app`)  
- Target Branded Subdomain: `https://cantare.mtudls.pl` *(Cloud Run mapping created; awaiting Cloudflare `CNAME cantare -> ghs.googlehosted.com` DNS only)*  
- Admin Panel: `/admin` (authenticated via `ADMIN_KEY` env var on Cloud Run; persistent in `localStorage`)  
- Persistence: Private GCS bucket `gs://carmen-mtudls-data` mounted via Gen2 GCS FUSE at `/app/data` (with `Public Access Prevention` enforced)

---

## 1. Product Vision & Real-World Context

- **Primary Use Cases:**
  1. Family / community gatherings (e.g., Christmas Eve, *śpiewanki Zakonu Maltańskiego*).
  2. Massive public outdoor singing events — specifically **Orszak Trzech Króli** (January 6th across hundreds of Polish cities and worldwide), scaling up to **100,000–300,000 simultaneous participants** in a single location (e.g., Warsaw) on congested 4G/5G cell towers, in winter weather while wearing **gloves**.
- **Language:** Polish UI and classic Polish carols (*Cicha noc*, *Wśród nocnej ciszy*, *Bóg się rodzi*, *Przybieżeli do Betlejem*, *Lulajże, Jezuniu*).
- **Terminology Rule (Strict):** Never use the word **"pokój"** (*room*) anywhere in user-facing UI or error messages — always use **"kolędowanie"**. *(Only keep "Pokój" inside actual carol lyrics where it means "peace".)*

---

## 2. Implemented Requirements (Current State — `v016`)

### A. Expressive "Anti-Cringe" Singing UX („Dyrygent Światłem”)
- **No left-to-right karaoke sweep bar.** Instead, **whole-word illumination** right on the beat.
- **Musical dynamics (`pp`, `p`, `mp`, `mf`, `f`, `ff`)** drive each active word's scale, weight, warmth, glow, and ambient candlelight aura — plus 6 subtle golden dynamic dots below the lyrics.
- **Melodic pitch contour** gently shifts active words vertically; a **"weź oddech" (breath arc)** filament and **3-2-1 countdown** align group breathing.
- **Two Leader Modes:**
  - **Z rytmem (Auto-Tempo):** NTP-style clock-offset sync across all phones, verse jump pills, `75%–125%` live tempo control.
  - **Dyrygent (Manual Tap):** One-thumb tap-to-advance per line or click any word (for *a cappella* / live guitar).
- **Optional Audio & Kamerton:** Zero-dependency polyphonic Web Audio synthesizer (authentic melodies + chords) + **`♪ Ton` (Kamerton)** starting chord/pitch chime + optional guitar chords toggle.
- **Orszak Trzech Króli Visual Sync Check (`🎨 Orszak`):** Leader triggers full-screen synchronized color cycle across all participant phones (**3s Red → 3s Green → 3s Blue**, with smooth **1-second** color transition) so stage organizers can visually verify crowd synchronization.
- **Winter Glove Usability & Quiet Follower Mode:**
  - Large touch targets for leader (`76px` Play, `56px` transport, `72px` Conductor tap, `46px` header controls), 2-row non-wrapping stage header, 2-tap leave confirmation (`✕`) for leaders.
  - Whisper-quiet, minimal chrome for followers; leader modals (songbook, QR, invites) never interrupt live singing.

### B. Access, Privacy & Trust-Chain Graph
- **Open Invite-Link Access (No Approval Gate):**
  - Direct visit to `/` without a link shows an invitation gate.
  - Any admitted member can create **unlimited invite links**, each with a custom string label (e.g., `"Rodzina"`, `"Orszak Warszawa"`), plus has an always-active personal QR code (`/q/<qrToken>`).
  - Opening any link or QR requires **only entering a name** OR clicking **„Wejdź anonimowo”** (`Anonim`).
- **Auto-Join Carol Session:** Joining via someone's link/QR — and reopening the PWA later — automatically joins the inviter's (or ancestor's) active *kolędowanie* without typing a 4-character code.
- **Device-Based Persistent Account + 12-Letter Transfer Key:**
  - No passwords or emails; session persists in `localStorage` across PWA restarts (including Admin).
  - Multi-device transfer uses strictly **12-letter uppercase keys** (`XXXX-XXXX-XXXX`, unambiguous alphabet).
- **Zero Device/PII Tracking (Strict):**
  - Store **only** the connection graph (`nodes` with `id`, `name`/`Anonim`, `parentId`, `depth`, `method`, `linkLabel`, `joinedAt`, `stats`, and `links`).
  - **Do NOT collect** IP addresses, User-Agent, OS, browser, screen size, timezone, language, or `lastSeenAt`.

### C. Admin Panel (`/admin`)
- Live SVG tree visualization of the invite graph updated over WebSocket (gold edges = link, emerald dashed = QR, green dot = online, calm pulsing without flicker — `Rozłączono` only after >6s disconnect).
- **In-App Announcements („Komunikat dla kolędników”):** Calm, festive, italic gold banner inside Lobby & Stage (no popups!), persisted in `/app/data/announcement.json`.
- **Dynamic PWA Logo Switcher:** Upload any image in `/admin` (resized client-side to `512×512` & `192×192` PNG, persisted on GCS) — dynamically updates `/manifest.webmanifest`, `/api/logo/:size.png`, and brand headers (for *Zakon Maltański*, *Orszak Trzech Króli*, etc.).

### D. PWA, Status Footer & Minimal Heartbeat
- **Installable PWA** with all 10 standard PNG icon sizes (`48`–`512px`, separate `any` and `maskable` entries), monochrome status-bar notification badge (`badge-monochrome.png`), Screen Wake Lock, and automatic reload on Service Worker activation (`controllerchange`) so updates roll out to all users by default.
- **3-Column Equal Footer (`1/3` each, mobile + desktop + stage):**
  - Left: time since app version installed (`zainstalowano`)
  - Center: 3-digit version (`v016` / `wersja`)
  - Right (slightly brighter): steady green LED + last **real state sync** time (`zsynchronizowano`)
  - Single-unit friendly phrasing with smooth fade: `<10s` → `teraz`, `10–59s` → `przed chwilą`, then `1m+`, `1h+`, `1d+`.
- **1-Byte Jittered Heartbeat:** Client sends `"1"` → server replies `"1"` every `30s + random(0..10s)` to spread load evenly across 100k+ devices. Empty heartbeats are completely silent; the green LED stays steady and turns grey only if a heartbeat is **>10s late**.
- **Desktop vs Mobile:** Desktop shows a scannable QR card to open on a phone; mobile shows the PWA install pill.

---

## 3. Key Discoveries & Pitfalls Learned

1. **Zero External Dependencies Wins for Reliability & Size:** Pure Node.js HTTP + RFC 6455 WebSocket (`server/ws-lite.js`) and vanilla ES modules keep the entire PWA shell under **~80 KB** and make Docker builds + tests (`npm test`, 3/3 in ~335ms) instant and immune to registry failures.
2. **Android / Pixel 10a (Gboard) Input Pitfalls:** `maxlength="1"` on 4-cell code inputs blocks overwriting pre-filled values, breaks Gboard clipboard suggestions, and `keydown` Backspace fires `Unidentified` (`229`). Removing `maxlength="1"`, selecting on focus, distributing multi-char `input`, and handling `beforeinput` (`deleteContentBackward`) fixed it.
3. **Cloud Run Revision Restarts vs `localStorage`:** Because carol sessions (`rooms`) are currently in-memory, a Cloud Run revision deploy wipes them. Stale `carmen_session_v1` in `localStorage` must be cleared immediately on `ROOM_NOT_FOUND` (and exit any zombie Stage cleanly) so it never blocks ancestor `activeRoomCode` auto-join.
4. **Cloud Run Domain Mapping SSL Backoff:** Creating a domain mapping before the Cloudflare `CNAME` (`DNS only`, grey cloud) is live triggers exponential retry backoff (up to 5 hours). Deleting and recreating the mapping after DNS propagates resets backoff and issues SSL in ~5–10 min.
5. **Android Status Bar Chrome Icon:** Standard Chrome PWAs can still show Chrome's icon on browser-level notifications; `badge-monochrome.png` + `purpose: monochrome` covers Service Worker notifications, while full OS-level branding requires a **TWA (Trusted Web Activity)** wrapper.
6. **GCS FUSE Atomic Writes:** Direct `fs.renameSync` on GCS FUSE should always have a `fs.writeFileSync` fallback.

---

## 4. Core Technical Challenges, Syncing Architecture & Next-Phase Requirements

### A. Minimizing In-Time Network Load by Maximizing Installed Static Content
The central architectural principle of Cantare is **static-first execution**: push as much of the experience as possible into the pre-installed PWA shell so that real-time ("in-time") network traffic during a live event approaches zero.
- **100% Local Static Payload (~80 KB total):** All carol lyrics, word-level dynamics, pitch contours, guitar chords, Web Audio synthesizer, offline SVG QR generator, icons, and UI logic are pre-cached locally by the Service Worker (`public/sw.js`). Nothing about the song itself is ever streamed or fetched during singing.
- **Silent, Minimal Control Plane:**
  - Current baseline: 1-byte jittered WebSocket heartbeats (`"1"` → `"1"` every `30s + random(0..10s)`) that trigger zero DOM updates or layout shifts. Footer sync timers (`zainstalowano`, `zsynchronizowano`) are computed locally without polling.
  - **Target Orszak Scale (100,000–300,000 concurrent users on congested 4G/5G):**
    - Replace 200k stateful WebSockets with a **CDN-cached binary cue** (1–8 bytes, e.g., `[1B songId][4B startEpochSec][1B tempoBpm]` or a 1-byte sequence index) fetched with `ETag` / `304 Not Modified` from edge PoPs (e.g., Cloudflare Warsaw PoP, ~99.9% cache hit).
    - **Schedule-Ahead Conductor Lead Time:** Broadcast start cues **10–15s upfront** on normal LTE and **30–60s upfront** on saturated Warsaw 4G/5G towers. Once a phone receives the tiny cue + calibrated clock offset, it plays and illuminates the entire carol **100% offline** even if cell towers drop completely mid-song.
- **Mass Download CDN & <10s Static Deploys:**
  - Serve `public/` (~80 KB → ~8 GB for 100k downloads in 10 min ≈ 167 req/s) via **Cloudflare Pages / Edge CDN**.
  - Decouple static frontend deploys (`wrangler pages deploy public/` or `gcloud storage rsync`, ~3–6s) from Cloud Run container rebuilds (~65s), paired with a tiny version-bump signal so open PWAs trigger `registration.update()`.
- **Multi-Group Scaling:** Support hundreds of independent *kolędowania* running asynchronously; move room state out of single-instance memory (e.g., Redis, Firestore, or Cloudflare Durable Objects) when scaling beyond `--max-instances=1`.

### B. Ultra-Lightweight Client Performance (5-Year-Old Budget Smartphones)
Cantare must perform **flawlessly on old, cheap, cluttered ("messy") 5-year-old budget smartphones** with low RAM, dozens of background apps, throttled CPUs, degraded batteries, and cold winter conditions:
- **Zero Framework Bloat:** Pure vanilla ES modules + minimal CSS — no React/hydration overhead, no heavy third-party bundles, instant cold start.
- **Strict Memory & Rendering Discipline:**
  - Minimal DOM tree; avoid recreating nodes during playback (toggle classes/CSS custom properties instead).
  - Use only compositor-friendly CSS properties (`transform`, `opacity`) — **zero layout shifts, zero jank** during word illumination, footer timer transitions, and Orszak color checks.
  - Keep the main thread idle between beats; never run unnecessary `requestAnimationFrame` loops or re-renders when paused or on silent heartbeats.
  - Preserve battery and RAM over a 2+ hour outdoor event.

### C. Testing & Stress-Testing Requirements
1. **Automated Regression & API Smoke Tests:**
   - Keep `npm test` (`tests/regression.test.js`) covering invite graph, 12-letter transfer keys, zero-PII invariants, room lifecycle, announcements, and dynamic logo/manifest endpoints.
   - Maintain simple `curl`-testable HTTP endpoints for fast post-deploy live verification.
2. **Mandatory Stress Testing on 5-Year-Old Budget Devices:**
   - Formally benchmark and stress-test Cantare on **5-year-old low-end Android smartphones** (and automated 6× CPU throttle + low-memory browser profiles) before major releases.
   - Verify strict budgets for: JS heap memory usage (no leaks over 2h sessions), 60fps/jank-free lyric & Orszak transitions, cold-start time over congested 3G/4G, battery drain, and graceful recovery after repeated network blackouts or OS backgrounding.
3. **Scale & Thundering-Herd Load Testing:**
   - Simulate 100k–300k concurrent clients (jittered heartbeats, CDN-cached binary cue polling, simultaneous QR joins) to validate zero origin collapse and predictable edge cache hit rates.

### D. Remaining Product & Infra Items
- **Generative Festive QR Code (TODO):** Stylish Christmas-themed generative QR code maintaining top scanning reliability.
- **Domain Cutover:** Finish Cloudflare `CNAME cantare -> ghs.googlehosted.com` (DNS only) and optionally remove `carmen.mtudls.pl`.

---

## 5. Key Repository Files

- `server/index.js` — HTTP server, dynamic manifest/logo/announcements, WebSocket room sync & invite graph routing
- `server/invite-graph.js` — Zero-tracking invite tree & unlimited labeled links store (`/app/data/invite-graph.json`)
- `server/ws-lite.js` — Zero-dependency RFC 6455 WebSocket server
- `public/index.html`, `public/styles.css`, `public/js/app.js` — Expressive lyric engine, glove-friendly UI, footer clocks, Orszak sync check
- `public/js/carols.js`, `public/js/audio.js` — 5 Polish carols with word-level dynamics/melody + Web Audio synth & Kamerton
- `public/js/sync.js`, `public/js/qr.js` — Clock-calibrated WS client, 1-byte jittered heartbeat, offline SVG QR generator
- `public/admin.html`, `public/js/admin.js` — Live SVG invite tree, announcement composer, dynamic PWA logo uploader
- `public/sw.js` — Offline app-shell cache, auto-update, monochrome notification badge
- `tests/regression.test.js` — Automated regression suite (`npm test`)
