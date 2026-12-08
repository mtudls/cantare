# design-grok — Phase A

Author: grok. Baseline is v016 as named in `docs/REQUIREMENTS_AND_ARCHITECTURE.md`: `server/index.js`, `public/js/*`, `tests/regression.test.js`. Doc §4 is the target. Rehearsal is 05:00 UTC on 9 Dec, so the singer experience lands first and the 100k path uses the same state object. No new npm dependency. tesseract.js loads only inside `/admin`, from a CDN, and is absent from `public/sw.js` `APP_SHELL` and from every singer import.

## 1. One kolędowanie, buttonless singers

Collapse the in-memory `rooms` Map to one session id `live`, stored in `data/session.json` on GCS FUSE (write tmp, `renameSync`, `writeFileSync` fallback). A Cloud Run revision then restores the song instead of forcing `ROOM_NOT_FOUND`. v1 HTML drops the 4-character cells, create/join/solo lobby, and singer songbook. Admit is unchanged: `/i/<token>`, `/q/<token>`, name or „Wejdź anonimowo”, the 12-letter transfer key, and the zero-PII graph. Bare `/` stays an invitation gate: „Wejście tylko z zaproszenia.”

After admit, the phone joins `live` and shows the stage. Inside the admin's fixed window the singer screen is lyrics, breath arc, countdown, dynamics, and the three-column footer (`zainstalowano`, version, sync LED). There is no control. The name-submit tap is the only gesture: it takes the wake lock and resumes `AudioContext`, so later audio is already unlocked. A reopen with a blocked audio context stays silent and still shows light. Transfer stays on the gate, in the existing disclosure, not on the stage.

Only the baton holder's phone renders the leader dock (play, tempo 75–125%, Dyrygent tap, kamerton, chords, audio policy).

## 2. Baton

`conductorToken` stays in the owner's `localStorage`, the same idea as today's `leaderToken`. „Przekaż prowadzenie” asks for a single-use 120s ticket and shows `${location.origin}/c/<ticket>` via the existing SVG QR. The scanner must already be admitted. The claim moves the baton and does not reset beat, song, or seq. The previous holder loses the dock and keeps one control, „Odbierz prowadzenie”, which works at any time. The borrower leads the same `live` session. Tickets are memory-only.

## 3. Cue plane (doc §4A)

Conductor gestures stay on one WebSocket and update `session.json`. Singers do not hold sockets at Orszak scale: 100k sockets × ~20 KB is about 2 GB, and one Node loop will not fan that out on time. They poll `GET /cue/live.bin`.

The doc's 6-byte sketch does not fit this corpus. koledy.eu's index lists 263 lyric pages, so a `u8` song index dies at 256, and every current `leader_action` still has to fit. The cue is 16 bytes:

| off | type | meaning |
|---|---|---|
| 0 | u8 | version = 1 |
| 1 | u8 | flags: play, conductor, chords, audio-all, color, kamerton |
| 2 | u16 | song index |
| 4 | u32 | start epoch seconds (schedule-ahead) |
| 8 | u8 | bpm 40–200 |
| 9 | u8 | tempo percent 75–125 |
| 10 | u16 | auto: beat×10; conductor: line |
| 12 | u8 | word index or kamerton nonce |
| 13 | u8 | seq |
| 14 | u16 | color-check start, seconds after the epoch |

ETag is the hex of all 16 bytes. `Cache-Control: public, max-age=1`. Poll every 700ms ±100ms, with the phase randomized at start.

Worst age ≈ 1.0s edge TTL + 0.8s longest gap + ~0.2s tower RTT ≈ 2.0s. 700ms is the interval that sits on that line; if a measured p99 exceeds 2s, shorten to 600ms. 100k / 0.7s ≈ 143k edge req/s. The body is nothing next to ~500 B of headers: about 70 MB/s for the whole venue, about 1 Mbps for a 200-phone sector. Origin sees about one revalidation per second per PoP.

Schedule-ahead is what survives a dead sector. Default lead is 15s (ordinary LTE, about eight missed polls). Admin sets 45s for a saturated Warsaw sector (the doc's 30–60s band). After one good fetch the phone computes the beat from `startEpoch` and its clock. A missed poll keeps the old cue. The LED greys only when the last good response is more than 10s late, the same grace as today's heartbeat.

Clock: one uncached `GET /api/time` at admit, then free-run. A 50 ppm crystal drifts about 360ms over 2 hours, inside one sung syllable. No per-beat origin calls.

Installs: 100k/min is 1,667 shells per second. `public/` is 210 KB today, of which `carols.js` is 46 KB; the singer precache must not grow, and the catalog leaves it (§5). Gzip of the hot JS and CSS is already ~30 KB, so plan on ~40 KB gzipped × 1,667/s ≈ 67 MB/s. Only an edge cache can serve that. On 503, 429, or a network error the shell shows „Czekamy na śpiewnik…” and retries forever: 0.5s, 1s, 2s, 4s, cap 8s, plus 0–500ms jitter. No button. The same loop must not surface on a missed cue poll; that only moves the footer LED.

The cell tower is the risk, not the ISP. 100k phones in one square share a few sectors. The bytes are small. The failure is many radios waking in the same instant, or a sector that delivers nothing for half a minute. A randomized poll phase avoids the storm. A stored `startEpoch` lets a phone that caught the cue sing through the blackout. A phone that never caught it waits on the lyric screen. It does not ask the user to retry.

The admin ring is not the sync path. The v016 timer stays 30s plus 0..10s, so a 100k crowd is about 2.9k one-byte posts per second (3.3k if they cluster on the 30s floor). `"1"` means hidden, `"2"` means `document.visibilityState === 'visible'`. A visibility change sends that byte at once. The bit lives in memory only and is never written to `invite-graph.json`: no `lastSeenAt`, no IP, no UA. Admin snapshots at 1 Hz. This handler must not touch GCS, or the headroom on one vCPU disappears.

## 4. Admin

PIN: `ADMIN_PIN` from `~/cantare/.env`, compared with `crypto.timingSafeEqual`, header `x-admin-pin`. `ADMIN_KEY` still accepted. Delete the boot log that prints the key. Never log either secret.

Labels: `data/labels.json`, id → Polish string, rendered with `t(id)`. Seed it from today's UI copy, including „Prowadzący kolędowanie”. Reject a value matching `\bpok[oó]j\b`. Lyrics are not labels. Fetched once with the shell.

Tree: the root sits at the top as the star. Depth *d* is a tier whose width grows with *d*, so the silhouette is a triangle. Edges stay underneath (gold solid = link, emerald dashed = QR). The legend sits below the figure. „Tylko diody” hides name and id. A gold ring is the visibility bit. Under 400 nodes, keep SVG. Above that, one canvas: 100k DOM circles will stall a laptop. A click still opens the inspector.

Orszak RGB (3s / 3s / 3s, 1s opacity crossfade) is accepted only from an admin socket. The leader dock loses that button. The cue flag carries the start, so phones without a socket still flash together.

Carols: `scripts/crawl-koledy.mjs`, zero dependencies, 500ms between requests (2 req/s). 263 pages take about 132s plus the index. Raw HTML goes to `data/koledy-raw/` (already gitignored). The parser keeps lyric lines and drops chord-only lines (`A`, `E7`, `fis`). Output is one versioned `public/carols/<ver>.json`, loaded after first paint, then cache-first. The five timed ids are matched by title and never overwritten: `cicha-noc`, `wsrod-nocnej-ciszy`, `bog-sie-rodzi`, `przybiezeli-do-betlejem`, `lulajze-jezuniu`. Untimed songs use 4/4, one bar per line, `dur = 4/nWords`, `dyn = mf`, `pitch = 0`, and a breath at each line. Dyrygent still steps a line. No melody, so the synth stays quiet. OCR and hand-added songs append to `data/carols-extra.json` at the next index. A removed id is a tombstone. Singers refetch an immutable file only when the cue names an index they do not have.

OCR is a laptop pane on `/admin`: `import()` of tesseract.js with `pol`, then a textarea, then save. The dynamic import sits in `admin.js` only.

## 5. Variants, render budget, tests

`/v1`, `/v2`, and `/v3` are thin HTML/CSS shells on the same modules and the same cue. `/` serves v1 until the merged architecture names a winner. v1 is the screen in §1. v2 is the same engine with larger lyric type and a stronger breath filament. v3 stays a copy of v1 until review. Copying `app.js` three times would blow the shell.

Doc §4B: toggle classes and CSS variables on the active word. Run `requestAnimationFrame` only while a timed song is playing. Orszak is three full-screen layers moved with `opacity`. The cue poll is a timer, not a render loop. `applyIncomingState` stays; the poller and the conductor socket both feed it.

Extend the current three tests. Do not replace them. Add: v1 HTML has no code entry and no singer buttons; UI strings have no „pokój”; the cue is 16 bytes and returns an ETag and a 304; PIN and key fallback both work; the boot log has no secret; the graph file gains no visibility field; `color_check` from a non-admin socket is rejected; borrow is single-use and reclaim keeps seq; an imported fixture gets even durations; the five timed timelines stay stable.

Load tool is k6 (one binary, no JVM on srv001). Ramp 10 → 100 → 1k against our own origin and abort above 1% errors. Do not aim 100k through the shared Cloudflare edge. README records the zone settings: Bot Fight Mode and managed challenges off for `/`, `/v1`–`/v3`, `/js/*`, `/carols/*`, `/cue/*`, `/sw.js`, the manifest, icons, and `/api/logo/*`, because a challenge HTML page cached by the service worker bricks install. `/cue/live.bin` gets an edge TTL of 1s and a cache key that ignores cookies. Hashed assets stay immutable for a month. `sw.js` and HTML stay short-lived. Rate-limit admin routes only. Leave "I'm Under Attack" and email obfuscation off.

## 6. Order

Rehearsal cut: buttonless v1, one session file, baton, PIN, Orszak only from admin, labels, tree ring, carol split, crawl, OCR. Then the cue poller on the state object the stage already applies. Then the v2/v3 shells, the README, and the k6 script.
