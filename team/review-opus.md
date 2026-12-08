# review-opus: all four designs

## Best ideas (keep)
- **fable:**
  - A WS fast lane capped at `WS_MAX=300`, with overflow to polling. That gives v016 feel (~100 ms taps) at the rehearsal, and Orszak scale needs no separate code path.
  - Name it `/cue.bin`, which Cloudflare caches by default.
  - An idempotent `POST /api/join` with a client-generated `memberToken` and an outbox, so retries are always safe.
  - A ≤2 KB inline boot loader that retries `import()` with `?r=n`, because browsers memoise failed module loads. That is the real "waits automatically".
  - The SW reload is deferred until not playing; today `controllerchange` reloads mid-song.
  - A rewrite rule for `/q/* /i/* /h/*` → index.html, without which every personal QR is a cache miss.
  - Precompute brotli at boot.
  - The Christmas-tree rows have capacities 1, 3, 5, …
- **neon:**
  - Concrete jank fixes: `progressFill.style.width` → `scaleX`, the aura's `transition: background` → `opacity`, cache the word spans, and no rAF while paused.
  - A `syncMode: hybrid|cue|ws` switch for the admin.
  - A `/pok[oó]j/i` guard on labels (fable and grok have it too).
- **grok:**
  - Counted 263 koledy.eu pages, so a `u8` song index is out.
  - The drift maths: 50 ppm ≈ 360 ms over 2 h, so a single offset is enough.
  - The warning not to copy `app.js` per variant.
  - The heartbeat handler must never touch GCS.
  - A randomised poll phase at start.
- **opus:**
  - The 1000-concurrent-requests-per-instance Cloud Run cap means the v016 WS design stops at ~1000 singers.
  - Use `/cdn-cgi/trace` for the clock (fable has it too).
  - Scale the heartbeat interval with N.

## Wrong or risky (numbers)
- **Clock, neon:** the offset comes from `X-Origin-Ms + Age`. `Age` is whole seconds and the body is up to 1 s old at the edge, so the **error is up to ±1 s**, which defeats the <2 s goal. Reject it.
- **Clock, grok:** one `/api/time` sample at admit. On a congested cell RTT is 0.3–2 s, so the error is up to **RTT/2 ≈ 1 s**. It needs best-of-4 by minimum RTT.
- **Bot Fight Mode, neon and grok:** they propose "skip rules for Bot Fight Mode on paths". On the Free plan **BFM cannot be skipped or scoped to paths**. It is zone-wide on/off, and only Super BFM (Pro+) allows skips. The README must say this plainly.
- **Polling at 700 ms (neon, grok):** this is **143k req/s** at the edge versus 100k at 1 s, plus 43% more radio wake-ups per sector. It gains only ~0.3 s median when schedule-ahead already aligns starts. My 1.5 s gives p95 ≈ 2.0 s, which is too close to the limit.
- **grok's cue:**
  - `u32` epoch **seconds**: the anchor must be rounded to a whole second, which adds up to 1 s of hidden lead. Seek and tempo changes need ms.
  - A `u8` seq is fine only because the ETag hashes all bytes.
  - The default lead of **15 s** is too long for a conductor at a 20-person rehearsal.
- **grok's heartbeat:** a fixed 30–40 s is **≈2.9k req/s** at 100k. Use fable's cue hint, which gives 300 s at 100k ≈ 333 req/s.
- **grok's timing:** even per-word `dur = 4/nWords` puts "Bóg" and "Betlejem" on the same length. Syllable timing (fable/opus/neon) is clearly better.
- **neon's timing:** it adds an invented pitch wave (−1..+2). Text-only carols have no melody, so a fake contour moves words against the real tune. Use pitch 0.
- **neon's capacity figure:** 1–3k active RRC users per sector is optimistic. Plan for 200–600.
- **fable:**
  - Deletes the code and room paths outright. The brief says "hide or skip" and "keep every function", so drop them from the v1 UI and leave the server handlers dormant. That is also the smaller diff tonight.
  - Vendoring ~10 MB of tesseract enlarges the Cloud Run image and the repo. Use the CDN tonight; vendoring is an owner question.
- **Everyone:** Cloudflare must be **proxied (orange)** for any edge caching, and today it is grey. Nothing in our Orszak numbers holds until the owner flips it. The cert renewal behind the proxy is unverified (QUESTIONS.md).
- **Tonight's risk:** swapping singer transport to polling before 03:30 is the biggest risk. fable's order (rehearsal on WS, then the cue) is right.

## Merged decisions (proposal for ARCHITECTURE.md)
| Topic | Decision |
|---|---|
| State | One `session` singleton persisted to `data/session.json` (tmp+rename, write fallback). Rooms and code handlers stay dormant, not in the v1 UI. |
| Cue format | fable's **32 B LE `/cue.bin`**. Use stable numeric carol id (u16), `u48` ms anchor, poll and heartbeat hint bytes, and app/pack/config version bytes. ETag = seq. `s-maxage=1, max-age=0, stale-while-revalidate=2`. |
| Lead time | Default **2.5 s**; admin presets 2.5 / 10 / 30 s (Orszak 30). Applies to play, song change, kamerton and colour check. Dyrygent taps are immediate: ≤300 singers via WS (~0.1 s), otherwise 1–2 s. Recommend Z rytmem for Orszak. |
| Polling | **1 s ±15%** with a random phase. Stop when `document.hidden`. The hint byte allows "tryb oszczędny" at 5 s. Fetch abort at 4 s, backoff ×1.5 to 8 s. LED grey after 10 s. |
| Clock | `/cdn-cgi/trace` best-of-4 by RTT plus a resample every 5 min. Fallback `/api/time` (no-store). WS clients keep ping/pong. |
| Transport tonight | WS for everyone (cap 300) + cue polling for the overflow. Admin `syncMode` can force cue-only. Grey cloud works uncached for the rehearsal. |
| Orszak | Proxied DNS, cue-only for singers, WS for admin and conductor only. Static is `immutable` with versioned names. Tiered Cache, BFM off (Free) or SBFM skip (Pro). No per-IP limits except `/api/admin/*` (CGNAT). DDoS sensitivity low on `/cue.bin`. Never "Under Attack". |
| Heartbeat and ring | WS byte `"1"` = visible, `"0"` = hidden; pollers use `POST /api/hb {memberToken,v}`. Interval from the cue hint: 30 s ≤2k online, up to 300 s at 100k (≤333 req/s). Sent at once on visibilitychange. Memory only. Ring = online ∧ visible. |
| Install waiting | fable's boot loader (*„Pobieram śpiewnik… nic nie musisz robić”*) + idempotent join outbox. Shedding at loop lag >150 ms or >400 in flight → 503 + `Retry-After: 2–10`. Graph uses Map indexes + NDJSON journal objects every 2 s, compacted every 10 min. Admin graph push ≤1 Hz. |
| Hand-off | `/c/<ticket>`: single-use, 120 s, memory-only. A new scanner is admitted first. The claim keeps song, beat and seq. No onward lending. The owner keeps one 76 px **„Odbierz prowadzenie”** (also in /admin). The server accepts `leader_action` only from the active baton socket. |
| Colour check | Admin-only: `POST /api/admin/act`, and the server rejects `color_check` from any non-admin. The button leaves the conductor dock. The start travels in the cue/state. |
| Carol split | The 5 hand-timed carols stay in `carols.js` tonight (7 KB gz, zero risk). The rest goes to `/data/pack.<v>.json` in a `cantare-data` cache, fetched after the shell, cache-first. Admin CRUD goes to `data/carols.json` with tombstones. |
| OCR | tesseract.js v5 + `pol` via dynamic `import()` from jsDelivr, in `admin.js` only. A test greps the singer files and `sw.js` for "tesseract". |
| koledy.eu | Crawl once at 500 ms spacing with a resumable cache; commit the parsed seed. **One beat per syllable** + 2 beats of breath per line; dyn mp, last line mf, refrain f; pitch 0. Imported carols default to Dyrygent. |
| Tree | Star root, BFS rows with capacity 1, 3, 5, … (a child is never on its parent's row), a trunk, edges kept (gold link, dashed emerald QR), legend below. A "Tylko diody" toggle. SVG ≤2k nodes, above that canvas (or depth ≤3 + counts). Admin refresh ≤1 Hz. |
| PIN | `ADMIN_PIN` from `.env` (zero-dep reader), `timingSafeEqual`, `POST /api/admin/login` → HMAC 12 h token in localStorage (per doc). Lock 5 tries per minute. `ADMIN_KEY` fallback. Remove the Dockerfile default and the boot log. |
| Variants | One `/js` engine. `public/v1|v2|v3/index.html` + a skin CSS each. `/` is served by `RECOMMENDED_VARIANT` without a redirect. Only v1 before 03:30. v2 = larger type + next-line preview + countdown. v3 = neon's "candlelight" only if it passes the 6× throttle test. |
| SW | `cantare-pwa-017`. Never intercept `/cue.bin`, `/cdn-cgi/` or `/api/`. Defer the update reload until not playing. |
| Perf | neon's 4 fixes plus fable's `setTimeout`-to-next-word instead of a constant rAF. |
