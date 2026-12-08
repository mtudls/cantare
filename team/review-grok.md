# review-grok

## Best of each
- **opus:** A singer WebSocket holds a Cloud Run slot for life (default concurrency 80, cap 1000), so v016 dies near that, not at 100k. Also the whole-file graph rewrite, `/cdn-cgi/trace` as a zero-origin clock, CGNAT (no per-IP limit on public paths), and Free-plan Bot Fight Mode, which no rule can skip.
- **fable:** Capped WS fast lane for tonight, polling beside it. GCS FUSE cannot append, so flush new `data/journal/<ts>.ndjson` objects. Client-minted `memberToken` (join is idempotent; singing starts first). ≤2 KB loader that retries a failed `import()` with `?r=`. Defer the service-worker reload while a song plays. `/cue.bin` is on Cloudflare's default cached-extension list. Poll and heartbeat hints live in the cue.
- **neon:** Real paint bugs: `progressFill.style.width` each frame, a full-screen `background` transition, `querySelectorAll` per frame. `catalogVer` / `configVer` so the pack and labels refetch only on change. v3 as a candlelight field, if it is opacity only.
- **grok:** One persisted `live` session, a 120 s single-use baton, Orszak only from admin, the pack after the shell, the five timed ids frozen. Drop the 16-byte cue and the 700 ms poll.

## Risks
- **stale-while-revalidate=2 (opus, neon) plus a 2.5 s lead misses the downbeat.** A 1.5 s ±0.25 s poll, a 1 s TTL and ~0.4 s of tower RTT is about 3.2 s, past both the 2 s bound and a 2.5 s anchor.
- **2.5 s as the Orszak default contradicts doc §4A** (10–15 s on LTE, 30–60 s when the sector is saturated). It is only a rehearsal preset.
- **700 ms (grok, neon) is the harsh radio plan.** 100k / 0.7 s ≈ 143k req/s. Across ~40 sectors that is ~3,500 uplink grants/s each. Headers dominate: ~500 B × 143k ≈ 70 MB/s.
- **16 bytes cannot say the thing.** A `u32` epoch is whole seconds, the word index shares a byte with the kamerton nonce, and a `u8` seq wraps every 256 gestures.
- **`X-Origin-Ms` + `Age` (neon) is a ±1 s clock.** `Age` is integer seconds, and a cached custom header may be stripped.
- **“≤1,000 req/s” (opus) copies the concurrency cap.** That cap counts in-flight sockets. A 5 ms POST at 1,000/s is ~5 in flight.
- **Graph I/O.** ~100k pretty-printed nodes are 15–40 MB. Rewriting that per join at 1,667/s will not work on FUSE, and neither will appending to one file.
- **Origin sends raw bytes today.** 1,667/s × ~200 KB ≈ 2.6 Gbit/s. The ~1 Gbit/s figures assume brotli that is not on the wire yet. Tonight is a small room; Orszak is not.
- **Deleting the 4-character code (fable)** drops a function the brief says to keep and hide.
- **A 30 s heartbeat from 100k phones (grok)** is ~2.9k origin posts/s between visibility changes that already carry the bit.
- **The live DNS is grey-cloud** to `ghs.googlehosted.com`. No proxy means no edge cache. Do not flip it in the rehearsal window (domain-mapping SSL backoff).

## Decisions
1. **Cue.** Fable's 32 bytes: `u48` anchor ms, `i32` beat×100, `u16` seq, stable carol number, flags, bpm, tempo %, line, word, colour start, kamerton, poll hint, heartbeat hint, app/pack/config versions. `Cache-Control: public, max-age=0, s-maxage=1`. No stale-while-revalidate. ETag covers seq and body.
2. **Lead.** Presets: 2.5 s this room, 15 s LTE (doc default for a crowd), 45 s saturated (midpoint of 30–60). Tonight uses 2.5 s on the fast lane. Orszak Z rytmem uses 15 s unless admin picks 45 s. Dyrygent taps are not scheduled.
3. **Poll.** Default 1.0 s ±15 % (max gap 1.15 s). Worst case ≈ 1.15 + 1.0 + 0.4 ≈ 2.6 s, inside a 15 s lead and over a strict 2 s tap bound. Say so. A 5 s “tryb oszczędny” is allowed only while a scheduled song is already running. A hidden page stops cue polls.
4. **CDN.** Tonight: grey-cloud, origin, `WS_MAX=300`, everyone else on `/cue.bin`, brotli and gzip precomputed at boot. Orszak: orange-cloud (owner picks Full-strict mapping or an origin rewrite; log it in `QUESTIONS.md`), Bot Fight Mode off, no per-IP limit on cue/join/hb/static, low DDoS sensitivity on the cue, rewrite `/i/*` `/q/*` `/c/*` to `/index.html`, immutable hashed assets, bypass `/admin`, `/api/admin/*`, `/ws`, `/api/join`, `/api/hb`.
5. **Install wait.** Inline loader: „Pobieram śpiewnik… nic nie musisz robić”, backoff 0.5 s → 30 s, full jitter, cache-buster, no button. Join is a background idempotent POST. Shed at event-loop lag >100 ms or >400 in flight with `503` and `Retry-After`. Lyrics are already up; the pill says „Dużo osób dołącza — zapisujemy Cię automatycznie, możesz już śpiewać”. Journal object every 2 s, snapshot every 10 min, `Map` indexes in memory.
6. **Hand-off.** `${location.origin}/c/<ticket>`, single-use, 120 s. The owner token stays in `localStorage`. The borrower gets the dock without Orszak and cannot lend on. The owner keeps one 76 px „Odbierz prowadzenie”, also in `/admin`. Beat, song and seq stay. Only the active conductor socket sends `leader_action`.
7. **Colour check.** Admin session only. The conductor button goes away. Singers cannot dismiss it. 3 s red, 3 s green, 3 s blue, 1 s opacity crossfade. The start rides the cue, using the same lead preset.
8. **Carol JSON.** The five timed carols stay byte-identical. All other text is one immutable `/data/pack.<v>.json`, fetched after the shell into its own cache. The cue's pack byte triggers that fetch. Admin adds live in `data/carols-custom.json`; hides are a list. The shell precache succeeds even if the pack is still in flight.
9. **koledy.eu.** 263 pages, 500 ms apart (~132 s plus the index). Raw HTML in `data/koledy-raw/` (gitignored); the parsed seed is committed. One beat per Polish vowel group, +2 beats of breath per line, `mp`, last line `mf`, refrain `f`, through the existing `w()` shape. A line with no vowels falls back to even word timing. Dyrygent line-tap stays.
10. **Tree and ring.** Star at the top. Rows of 1, 3, 5… centred; a wider level wraps inside the triangle. Gold solid = link, emerald dashed = QR, drawn under the diodes. Legend below. „Tylko diody” hides names. The ring is an in-memory visible bit, never a graph field. SVG up to 2,000 nodes; past that, depth ≤ 3 plus subtree counts. One immediate byte on `visibilitychange` (2 s debounce), then 30 s under 2,000 online and 300 s at 100k (~333 req/s).
11. **Variants.** Shared modules. `/v1` is the spec and the only skin required before 03:30. `/` serves v1 with no redirect. `/v2`: larger type, stronger breath, higher contrast. `/v3`: the candlelight field, opacity layers only, after v1's tests pass. When the frame loop is touched, drive the progress bar with `scaleX`.
