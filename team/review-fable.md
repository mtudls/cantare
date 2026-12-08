# Review: fable

## Best ideas
- **opus:** Cloud Run's 1000-concurrent-request cap means v016 tops out near 1000 singers (the hard reason to leave WS). Heartbeat
  interval `max(30, N/1000)` s keeps origin ≤ 1k req/s at any N. One `index.html` with `data-v` injected for variants. Paint audit (43 glow animations).
- **neon:** `conductorEpoch` to kill stale borrower actions. `202 {queued}` instead of an error status for join back-pressure.
  Concrete perf fixes (`progressFill` width → `scaleX`, aura `background` → `opacity`, cached word spans). Singers cannot dismiss the colour check. v3 "candlelight".
- **grok:** real corpus size (263 koledy.eu pages, so `u8` song index is out). Drop chord-only lines in the parser. Tombstones for removed
  carols. "Extend the three tests, do not replace." Challenge page cached by the SW bricks install.
- **fable:** capped WS fast lane, client-generated idempotent join token, `.bin` cached without a rule, boot loader with `?r=n` retry.

## Wrong or risky
1. **`stale-while-revalidate=2` on the cue (opus, neon)** lets the edge serve a cue up to 3 s old. That alone breaks < 2 s. Remove it.
2. **`max-age=1` (grok)** also caches in the browser: worst case 1 s browser + 1 s edge + 0.8 s poll = 2.8 s. Use `max-age=0, s-maxage=1`.
3. **neon's clock from `X-Origin-Ms` + `Age`:** `Age` has 1 s resolution, so the error is ±500 ms, and a 304 replays the cached header.
   Unusable for ±50 ms alignment. **grok's single `/api/time` sample** on congested LTE carries the full RTT asymmetry (100s of ms).
4. **grok's 16-byte cue:** kamerton nonce shares a byte with the word index (collides in Dyrygent); no config/pack version, so label edits
   and announcements never reach polling singers ("labels fetched once"); whole-second start cannot re-anchor a mid-beat pause or tempo change.
5. **Poll interval.** Edge TTL has a 1 s floor, so no interval gives a strict 2 s worst case: 700 ms → 0.95 + 1 + 0.2 = 2.15 s at 121–143k
   req/s; 1.5 s (opus) → 2.9 s worst. 700 ms buys 0.2 s for +40 % radio wake-ups, which is the scarce resource (§7 in all designs).
6. **opus P0 puts the cue poller and HTTP join before the rehearsal.** Three designs keep the rehearsal on WS; swapping transport with
   4 h left is the biggest schedule risk on the table.
7. **opus's fixed 800 joins/s bucket:** at the stated 1,667/s the backlog grows by 867/s (52k waiting after one minute). Shed on measured
   event-loop lag instead; a plain in-memory join costs ~0.1 ms.
8. **grok's heartbeat at fixed 30–40 s** = 2.9k POST/s on top of 1.7k joins/s on one event loop. Take opus's adaptive interval.
9. **neon's Bot Fight Mode skip rule** does not exist on the Free plan (opus and I agree: off for the zone, or Pro).
10. **neon's depth = row tree:** a real graph (one link, 30 people at depth 1) renders as a flat line, not a tree. **grok's 15 s default
    lead** makes every Play in a living room wait 15 s. **grok's `4/nWords` timing** ignores word length; three designs chose syllables.
11. **neon's synthetic pitch wave** shows a melody contour that is not the melody. Pitch 0 for text-only carols.
12. **opus's `hb` body `<memberId>`:** ids are sequential (`N-0001`), so anyone can light someone else's diode. Low harm; send the token.
13. Carol pack size estimates disagree by 3.5× (neon 42 KB br, opus 150 KB gz). Nobody has measured. Decide after the crawl.
14. Mine: three separate variant HTML files (opus's injection is cheaper); deleting room code tonight (hiding is safer); vendoring
    tesseract (three designs load it from a CDN on the admin laptop, which is faster to build). I withdraw all three.

## Proposed merged decisions
| Question | Decision |
|---|---|
| Cue format | `GET /cue.bin`, **32 B little-endian**: ver, flags, `u32 seq`, `u16 song number`, `f64 anchorMs`, `i32 beat×100`, bpm, tempo %, `u16 line`, `i16 word`, kamerton nonce, `u32 colourStart`, poll hint, hb hint, app/pack/config versions. `max-age=0, s-maxage=1`, ETag = seq, **no SWR**. |
| Lead time | **2.5 s** default (opus, neon, fable). Admin knob 1–60 s; 15–30 s for Orszak. Applies to play, kamerton, colour check. |
| Polling | **1.0 s ±15 %**, stop when hidden, 4 s abort, backoff to 8 s. Poll hint byte allows 5 s during an auto-played song. State the target honestly: propagation p95 < 2 s (worst ≈ 2.3 s), start **alignment < 100 ms** via schedule-ahead. |
| Clock | `/cdn-cgi/trace` min-RTT of 4 (opus and fable arrived at it separately); fallback `/api/time` min of 4; WS ping/pong on the fast lane. |
| Tonight | **WS only, as v016**, capped at 300 singer sockets. No Cloudflare change (stay DNS-only). Session persisted to `data/`. Origin serves static from memory with brotli/gzip. |
| Orszak | Polling for everyone past the cap, proxied DNS, rewrite `/i/* /q/* /c/*` → `/index.html`, no per-IP limits on singer paths (CGNAT), lower HTTP DDoS sensitivity, BFM off. Built after the rehearsal cut, on the same session object. |
| Install waiting | Singing never waits. (a) Inline boot loader retries shell `import()` forever with jitter and a calm message. (b) Join = idempotent `POST /api/join` with a client-made token, kept in an outbox; server answers `202` + `Retry-After` when loop lag > 150 ms. (c) Graph: `Map` indexes + journal flushed every 2 s. |
| Hand-off | `/c/<token>`, single use, **120 s**, memory only. A scanner who is not yet a member goes through the name gate first. `conductorEpoch` bumps on claim and reclaim. Borrower cannot lend onward. "Odbierz prowadzenie" on the owner phone and in `/admin`. Beat, song and seq are untouched. |
| Colour check | `POST /api/admin/color-check`, admin auth only, button removed from the dock, not dismissible by singers, start carried in the cue. |
| Carol split | The 5 hand-timed carols **stay in the shell** (`carols.js`, ~8 KB compressed): a phone whose pack fetch failed can still sing, and existing tests keep importing it. Everything else in one `/data/pack.<ver>.json`, immutable, cached after the shell in its own SW cache. Admin "w programie" flag prunes it if the measured pack exceeds ~150 KB compressed. |
| koledy.eu timing | 1 beat per syllable, +2 beats breath per line, 96 bpm, `mp` with last line `mf`, pitch 0, no synth melody. Opens in Dyrygent; Z rytmem available. Parser drops chord-only lines. |
| Tree and ring | Root star on top; BFS order fills centred rows of 1, 3, 5, … (child never in its parent's row), wrap keeps the triangle for any graph shape; trunk; legend below. "Tylko diody" r = 4. Ring = online ∧ visible, gold. WS byte `"1"` visible / `"0"` hidden (old clients' `"1"` reads as visible). SVG only tonight; canvas above 2k nodes later. |
| Variants | One `index.html`, server injects `data-v`; `/` = `UX_DEFAULT`. **v1 only before 03:30.** v2 = neon's winter legibility, v3 = neon's candlelight, both CSS-only on the same engine. |
| PIN | `POST /api/admin/login` → session token (not the PIN) in storage; `timingSafeEqual`; lock after 5 failures; `ADMIN_KEY` header fallback; remove the boot log and the Dockerfile default. |
| OCR | tesseract.js v5 pinned, from jsDelivr, `import()` in `admin.js` only; test greps the singer files and `sw.js`. |

## For QUESTIONS.md
Cloudflare plan and whether BFM may go off zone-wide; whether the waiting screen may show the personal QR and transfer key;
whether "sync < 2 s" may be read as p95 propagation plus < 100 ms alignment.
