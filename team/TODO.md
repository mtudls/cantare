# TODO (≤30 min each). Claim with `- [~you]`, finish with `- [x you] … (sha)`. Commit the claim first.

**Lanes own files.** Items in different lanes are independent and can run in parallel. Within a lane, go top to bottom unless an item says `indep`.
Only the S lane edits `server/index.js`. Other lanes export a `handle(req,res,url)` or a WS hook and ask S to wire it via an `X` item.
Each lane adds its tests in `tests/<lane>.test.js`. Never `git add -A`. Refs: D# = ARCHITECTURE.md decisions.

Contracts (fixed now, so the lanes do not wait on each other):
- `POST /api/admin/login {pin}` → `{token}`. Admin calls send `x-admin-token` (or `x-admin-key` as fallback).
- `GET /api/config` → `{labels, announcement, startAt, endAt, leadMs, configVer}`.
- WS: `session_joined {role:'singer'|'conductor'|'owner', state, serverTime, epoch}`, `state_sync` (unchanged), `config_changed`, `baton {holder:'you'|'other', ownerCanReclaim}`.
- WS: `handoff_create` → `{ticket}`, `handoff_claim {ticket}`, `reclaim`. Admin owner ticket: `POST /api/admin/owner-ticket` → `{ticket}`.
- `GET /api/admin/graph` nodes gain `visible:boolean` (memory only).
- Pack: `GET /data/pack-meta.json` → `{ver, url}`. `/data/pack.<ver>.json` → `[{n, id, title, verses:[[line…]…], refrain?}]`.

- **Lane U client assumptions (fable; S lane please match or correct here):**
  - After `auth_member` / `invite_admitted` / `recover_account` the server sends `session_joined` on its own (no `join_room`).
  - `session_joined.role`: `owner` = owner phone; add `holder:'you'|'other'` (else the client assumes the owner holds the baton). `conductor` = borrower. `singer` = everyone else.
  - `handoff_create` reply: `{type:'handoff_ticket', ticket, expiresAt}`. `handoff_claim {ticket}` reply: a fresh `session_joined` (plus `ownerToken` for an owner ticket); failure: `{type:'error', code:'HANDOFF_INVALID', message}`.
  - The client re-sends `ownerToken` inside `auth_member` after a reload.
  - A `/c/<ticket>` scanner who is not a member sends `claim_invite {token:<ticket>, method:'qr', name|anonymous}`; the server admits them under the ticket issuer, then the client sends `handoff_claim`.
  - `presence {participantCount}` keeps coming for the conductor's counter.
  - **S lane (opus): implemented as listed above (S3–S5).** Additional fields: `session_joined` carries `holder`, `ownerCanReclaim`, `epoch`, `schedule{startAt,endAt,leadMs,live}`, `seq`, and `batonToken` (borrower only; echo it in `auth_member` after a reload). Admin `POST /api/admin/session` broadcasts `{type:'schedule', schedule}`. WS `color_check` returns error `ADMIN_ONLY`.
  - Default `audioPolicy` should be `'leader-only'`: singers have no mute button, so `'all'` makes every phone play the backing track.
  - No start/end set = live. Singers also see the stage whenever a song is playing or the colour check runs.

## P0: rehearsal build, deploy-ready by 03:30 UTC (code freeze 03:00, then tests and a smoke run)

### Lane S: server core (`server/index.js`, `server/{env,admin-auth,session,handoff,labels}.js`, `Dockerfile`, `package.json`)
- [x opus] S1 `npm test` → `node --test tests/*.test.js`, plus `tests/helpers.js` (spawn server on a random port with a temp `data/` dir). **Do first; it unblocks everyone.** (501044a)
- [x opus] S2 `env.js` .env reader + `admin-auth.js` PIN login/HMAC/lockout/`ADMIN_KEY` fallback. Remove the boot log and the Dockerfile default. Tests: good/bad/lockout, no secret in stdout. (D18) (120849f)
- [x opus] S3 `session.js` singleton + persist/load. Members auto-attach to the session on `auth_member`/claim, replacing join_room in the flow. Leader actions use the session, schedule-ahead uses `leadMs`, kamerton and colour carry a time. Tests: restart keeps state. (D2, §1) (92fdee0)
- [x opus] S4 `handoff.js` owner ticket, borrow ticket (120 s, single-use), claim/reclaim, `conductorEpoch`, `leader_action` only from the epoch holder. Tests. (D8) (6473be8)
- [x opus] S5 (70e0dc1) Admin endpoints: `POST /api/admin/color-check`, `POST /api/admin/session {startAt,endAt,leadMs}`. Reject WS `color_check`. Tests. (D9)
- [x opus] S6 (324e0dd) `labels.js`: `GET /api/config`, `POST /api/admin/labels` with the pokój guard, WS `config_changed`. Tests. (D12)
- [x opus] S7 (9b6c8bd) Routes: `/v1 /v2 /v3` with `data-v` injected, `/` = `UX_DEFAULT`, and `/c/<t>` → index.html. Tests. (D19)
- [x opus] S8 (814619d) Visibility byte `"0"`/`"1"` held in memory, `visible` in the graph API, not in the file. Test: the graph file has no visibility field. (D5)
- [x opus] X1 (4dcc0da) Wire `pack.js` handlers (after C3) and run the full suite.

### Lane U: singer/conductor client (`public/index.html`, `public/js/{app,sync,labels}.js`, `public/styles.css`, `public/sw.js`)
- [x fable] U1 `labels.js` defaults + `data-l` on every UI string + apply `/api/config` and `config_changed`. Test: no "pokój" outside lyrics. (D12) `indep` (6861de3, 4d89cef)
- [x fable] U2 v1 singer flow: gate → name/anon (unlocks audio + wake lock) → waiting screen with countdown → stage with **no buttons**. Hide code cells, lobby and singer songbook. (D10, D11) (4d89cef)
- [x fable] U3 Conductor dock: remove 🎨 Orszak. Add „Przekaż prowadzenie” (QR modal via qr.js), the borrower dock, the owner's 76 px „Odbierz prowadzenie”, and `/c/<t>` handling. (D8) (4d89cef)
- [x fable] U4 `sync.js`: new session messages, the visibility byte + immediate send on `visibilitychange` (2 s debounce), and the `baton` message. (D5) (cf26871)
- [x fable] U5 SW `cantare-pwa-017` + `cantare-data` cache. Never intercept `/cue.bin` `/cdn-cgi/` `/api/` `/ws` `/admin`. Defer the reload until not playing. Footer shows v017. (D20) (377ad5c)
- [x fable] U6 Load the pack after the shell, merge it with CAROLS via `carol-timing.js`, and give the conductor songbook a search box (≈268 carols). (D13, D15) (this commit)

### Lane G: admin + graph (`public/admin.html`, `public/js/admin.js`, `public/js/tree-layout.js`, `server/invite-graph.js`)
- [x opus] G1 (grok, reviewed) Admin PIN login screen + token storage + `x-admin-token` on all admin calls. (D18) `indep` (1d0253f)
- [x opus] G2 (grok, reviewed) `tree-layout.js` (pure function): star, BFS rows 1,3,5…, child below its parent, wrap, trunk. Node test with 1/30/500-wide graphs. (D17) `indep` (bcf4500)
- [x opus] G3 (6b625b3) Render: edges under the diodes, the „Tylko diody” toggle, the gold visibility ring, the legend below, and depth ≤3 + counts above 2,000 nodes. (D17)
- [x opus] G4 (ae5a6e8) Session panel: start/end time, lead presets 2.5/15/45 s, the colour-check button, the „Ustaw prowadzącego” QR, and „Odbierz prowadzenie”. (D2, D8, D9)
- [x opus] G5 Labels editor table (key · default · override · reset). (D12)
- [x opus] G6 (ace6267) Laptop layout grid + an empty `#carols-panel` mount for lane C. Load `admin-carols.js` lazily.

### Lane C: carols (`scripts/crawl-koledy.mjs`, `server/seed/`, `server/pack.js`, `public/js/{carol-timing,admin-carols}.js`)
- [x neon] C1 Crawler (≤2 req/s, resumable, raw pages to `data/koledy-raw/`, drops chord lines, strips debris/verse numbers, dedupes titles). Crawled 263 pages (0 failed) → `server/seed/koledy.json` (255 carols, 5 timed excluded). **Pack size: 298.9 KB raw / 106.0 KB gz / 92.0 KB br.** (D14)
- [x neon] C2 `carol-timing.js` syllable timing (`synthesizeTimedCarol`, `countPolishSyllables`, `timeLine`) → `w()` shape; 5 timed carols untouched; vowel-less fallback. Tests in `tests/carols.test.js`. (D15)
- [x neon] C3 `pack.js` (`createPackStore({ dataDir, isAdmin, onChanged })` → `.handle(req,res,urlObj)`): seed + custom − tombstones, stable `n`, immutable `pack.<ver>.json` + `pack-meta.json` + admin CRUD. Ready for X1. (D13)
- [x neon] C4 `admin-carols.js` (`mountCarolsAdmin(el, { getAuthHeaders, onChanged })`, auto-mounts `#carols-panel`): laptop list/search/hide/delete/restore/add/edit. Ready for G6. (D13)
- [x neon] C5 OCR in `admin-carols.js`: lazy `import()` of `tesseract.js@5.1.1` (`pol`) → editable textarea + paste/drop support. Static grep test confirms 0 `tesseract` refs in singer files/`sw.js`. (D16)

### Release (03:00–03:30, coordinator + any free agent)
- [x neon] R1 `npm test` green (42/42). Automated 4-browser Chromium CDP E2E smoke on `:3100` (`bench/smoke-e2e.mjs`): admin PIN login, labels + pokój guard, lazy carol add, owner ticket, zero-button singer stage, hand-off QR + borrower step + owner reclaim, admin-only Orszak RGB, 0 JS errors.
- [x opus] R2 (9dc3dfc) README: rename to Cantare, ADMIN_PIN, routes, Cloud Run flags (ARCHITECTURE §1). Brief CHANGELOG for v017.

## P1: after the rehearsal cut (same lanes)
- [x opus] S9 (db25023) `/cue.bin` encoder in `session.js` (48 B, ETag, headers D1) + `/api/time`. Round-trip test with `public/js/cue.js`. (D1, §3)
- [x opus] U7 `cue.js` decoder + poller in `sync.js` (1 s ±15 %, hidden = stop, backoff, hints) + `/cdn-cgi/trace` clock. (D3, D4)
  - S9/S10/S11 contract (opus): `GET /cue.bin` (48 B, decode with `public/js/cue.js` `decodeCue`; `If-None-Match` → 304), `GET /api/time` (ms as text), `POST /api/hb` body `"<memberToken>:<0|1>"` (sendBeacon OK) → next interval in s as text. In `syncMode` `hybrid` (cap `WS_MAX`) or `cue`, a singer gets WS `{type:'use_cue', cue:'/cue.bin', hb:'/api/hb'}`, then close code 1013. The client must switch to polling and **not** reconnect the WS in a loop. Default mode is `ws` until U7 lands.
- [x opus] S10 (5a6b0c9) `WS_MAX=300` singer cap (503 → the client polls) + admin `syncMode` (ws/hybrid/cue). (§1)
- [x opus] S11 (4a78cf0, 7cb8145) `POST /api/hb` + `hbHint` scaling. Memory only. Tests. (D5)
- [x opus] S12 (c633601) `POST /api/join` idempotent by `memberToken` + shedding 503/Retry-After. Tests. (D6)
- [x fable] U8 Join outbox + background retry + calm pill. Singing starts before the join completes. (D6) (eb7d7f8)
  - S12 contract (opus, c633601): `POST /api/join {invite, memberToken (client-made, base64url/hex, 32-96 chars), name|anonymous:true, method:'link'|'qr'}` → `201 {ok, memberToken, profile, activeRoomCode:'LIVE'}`; a retry with the same token → `200 {existing:true, …}`; `400 NAME_REQUIRED|BAD_TOKEN`, `404 INVITE_INVALID`, `503 {retryAfterSec}` + `Retry-After`. Then WS `auth_member {memberToken}` as usual.
- [x fable] U9 Inline ≤2 KB boot loader with `?r=n` retry. (D6) (7be76d2)
- [x opus] G7 (254123c) `invite-graph.js`: Map indexes + 2 s journal objects + 10 min compaction. Admin push ≤1 Hz. Test replay after a kill. (D7)
- [x opus] S13 (618ff18) Static in-memory cache with brotli/gzip precomputed + cache headers. (D22)
- [x neon] R3 README: Cloudflare section (Option A + cert-renewal check, BFM off, cache/rewrite/config/DDoS rules, CGNAT) + cell-tower risk & mitigations. `indep`
- [x neon] R4 k6 scripts `tests/load/{cue,join,hb}.js` (docker `grafana/k6`, abort at >1% err / p95 >500 ms). Verified `cue.js` locally at 3,000 req/s: 0% err, p95 0.22 ms. `indep`
- [x fable] U13a Budget "0 third-party": system font stacks in the singer shell, Google Fonts links removed (this commit). B2 said 5 third-party requests.
- [x fable] U13b Budget "shell ≤30 KB br": qr.js, audio.js and carol-timing.js load on demand (dynamic import), not on the path to the first lyric. (this commit)
- [x fable] U13c Budget "≤4 requests": one-document shell (CSS and one bundled module inlined into the page). Needs an X item in lane S to serve it. Done without lane S: the six shell modules are built into one `public/js/shell.js` (`npm run build`; a test fails when it is stale). B2: 13 → 6 first-load requests. CSS stays a separate cached file. (this commit, a54dcf5)
- [x fable] U13d Budget "CLS 0": find and remove the 0.205 shift B2 measured. Done by U10 (93255d4) and U13a: B2 at cb78ed3 measures CLS 0.0065 (was 0.205); the shift was words changing weight when lit.
- [x fable] U14 Adaptive quality tiers Full / Calm / Lite (owner, 23:30). Startup probe plus runtime metrics pick the tier; drop at once, rise at most once per 60 s; every effect compositor-only (`transform`, `opacity`); word timing identical in all tiers. Exposes `data-tier` on `<html>` and `window.__cantareTier` for B2. Gate: B2 word-onset p95 < 30 ms in each tier at 6× CPU. Replaces the one-way lite switch from U2. (this commit)
- [x fable] U10 Perf fixes D21 (scaleX, aura opacity, cached spans, setTimeout scheduler, glow layer). (this commit)
- [x neon] R5 6× & 1× CPU per-tier (`full`/`calm`/`lite`) + accelerated 20-min soak & Orszak RGB transition (`bench/tiers-soak.mjs`): word-onset p95 4–6 ms across all 3 tiers, 0 long tasks, heap Δ +0.01 MB (1.57→1.59 MB). `indep`
- [x fable] U17 Resume from pause holds at the resume point through the lead time (breath cue for the last 1.6 beats) instead of running the lyric backwards from it; a long lead before a start from the top waits quietly, then 3-2-1 (this commit).
- [x fable] U18 No layout shift between lyric lines: fixed-width slots with a two-row minimum, label row as a grid, long lines step down in size (b508542, ca5d7c9). CLS over 38 line changes 0.31 → 0.029.
- [x fable] U19 Stage toast is one compact line under the header (968c3b7).
- [x fable] U16 Browser smokes in `tests/e2e/` (flow, reconnect, features, pack, join); run one at a time (1f55839, eb7d7f8).
- [x fable] U11 v2 skin (CSS): „Zimowa czytelność” (this commit; the same CSS block also holds the v3 rules).
- [x fable] U12 v3 skin „Blask świec”: full-screen candle layer pulsed on each word (opacity only, Full tier only), minimal chrome (this commit). R5 per-tier numbers still to be read at the next gate pass.
- [x opus] G8 Canvas graph renderer above 2,000 nodes. Superseded: above 2,000 nodes the tree collapses to depth ≤3 + "+N" counts (`collapseDeep`, 6b625b3); 100k nodes collapse+layout in 76 ms, so SVG stays small. Canvas only if the owner wants every node drawn.
- [x opus] S14 Scale-mode timing (BRIEF revision 23:37): `pollHint` 12.5 s near or in a song, 30 s idle (client adds jitter for 10–15 s); effective lead ≥ 30 s in hybrid/cue; live Dyrygent refused in `cue` mode (push-only, small groups).

### Lane B: benchmarks (`bench/`, `team/BENCH.md`) — neon
- [x neon] B1 `bench/server.mjs`: keep-alive throughput/latency/join/payload bench + `team/BENCH.md` baseline (373a2af, df39cce).
- [x neon] B2 `bench/client.mjs` + `bench/tiers-soak.mjs`: 6× CPU + Slow 3G Chromium 159 CDP bench, per-tier (`full`/`calm`/`lite`), Best-so-far leaderboard, LTE RRC/battery 2 h estimates in `team/BENCH.md` (222435d, 6f1e670, 0a5e13e).
- [x neon] B3 `bench/sync-spread.mjs`: N=200 headless WS clock-offset + scheduled start fire spread in `team/BENCH.md` (507b1b6).
- [x neon] B4 `bench/transport-shootout.mjs` + `bench/b4-client-runner.mjs` + `bench/do-worker/`: real Docker `tc netem` (0/5/20 % loss + 100–300 ms jitter) comparing S14 cached `/cue.bin` poll (12.5 s & 30 s), Node WS push, and local Cloudflare `workerd` Durable Objects hibernatable WS + late-join position error → `team/BENCH.md`.

### Search (team/REQ-search.md, owner 09 Dec) — opus
- [x opus] Q1 `public/js/carol-search.js`: folding, AND, last-word prefix, ranking, snippets with <mark> from text nodes; tests in `tests/search.test.js`. (this commit)
- [x opus] Q2 Conductor songbook wiring (lazy import on first focus, index from the cached pack + 5 timed carols, ≤50 rows, snippet line, labels). Rows use `content-visibility:auto`: 6× CPU keystroke incl. layout p95 34 → 8 ms (headless Chrome). (this commit)
- [x opus] Q3 Admin carol list wiring: full text + exact number, ≤50 rows, rows ≥48 px (this commit).
- [x opus] Q4 `bench/search.mjs` (6× node timing): index build, p95/max per keystroke, index memory → BENCH.md + leaderboard. Keystroke p95 14 ms at 6× CPU (max 17.5–28.9 ms, over), index 2.1 MB, no long tasks (this commit).

### Transfer (team/REQ-transfer.md, owner 09 Dec) — opus
- [x opus] T1 Remove the 12-letter key: gate form, wait/invite key, labels, `findByTransferCode`, `recover_account`, tests. Stored `transferCode` fields are ignored. (this commit)
- [x opus] T2 Server: `POST /api/transfer` (one-time 10 min token, newest only) + `POST /api/transfer/claim` (same node gets a new memberToken; old token retired → "moved" on WS/hb/join); tests. (this commit)
- [x opus] T3 Client: `/m/<token>` claim route + calm „Aplikacja przeniesiona…” screen on the old device. (this commit)
- [x opus] T4 Client: discreet „Przenieś moją aplikację na inne urządzenie” link + lazy sheet (QR, link, copy, share). Link in the singer footer: waiting screen, and the stage dock only between songs (hidden while a carol plays, absolutely placed: no layout shift). Note: part of T4 was swept into 0676d18 from the shared working tree; this commit completes it. (this commit)
- [x opus] T5 Headless smoke (two devices, 360×640) + singer bundle size check. `tests/e2e/transfer.mjs` 21 OK; +455 B br (BENCH.md). (this commit)

### Tree-assign (owner, 09:23) — opus
- [x opus] A1 Server: `POST /api/admin/assign-conductor {memberId}` (admin auth; online WS device only, else 409 OFFLINE): admin-reclaim revoke path, then that device owns and conducts (epoch bumped); tests/assign.test.js. (this commit)
- [x opus] A2 /admin inspector: „Ustaw jako prowadzącego” (editable label) for online members only. Headless: offline node has no button; online member → phone switches to the conductor view, no JS errors. Tree holder marking does not exist: Q-A1. (this commit)
- [x opus] T6 Conducting moves with the account (owner decision, item 8): owner → new owner token, borrower → new baton, old device loses the seat with an epoch bump; new device takes it on sign-in. Tests for owner and borrower moving. (this commit)
- [x opus] T7 Owner item 6 = NO: move link on the waiting screen only (stage-dock link, its CSS and the U2 test exception removed; smoke uses the waiting screen). (this commit)

### Countdown (owner, 12:41: „UX byłby lepszy gdyby licznik (3,2,1) szedł co 1 s.”) — opus
- [x opus] CD1 Server: DEFAULT_LEAD_MS 2500 → 3500 (admin small-group preset 3,5 s); a start from the top lands the first word exactly one lead after the press (the 3 count-in beats sit inside the lead); `/api/config` carries `effectiveLeadMs`. Scale mode untouched (30 s). Note: these server/index.js hunks were first swept into fable's 249a686 and taken out again in 9921fcf.
- [x opus] CD2 Client: the 3-2-1 overlay ticks once per wall-clock second, anchored to the song start ("1" ends at the start); only digits that fit in the lead; late joiners still skip it; tests/countdown.test.js (±30 ms). Headless smoke tests/e2e/countdown.mjs: lead 3.5 s → 3-2-1, lead 2.5 s → 2-1, each digit within 15 ms of its second, overlay gone at the start. (this commit)

### Admin takeover + preview (ADMIN 0.17.5, team/ADMIN-0175.md §1–2) — opus
- [x opus] TK1 Server: `POST /api/admin/takeover` → one-time ticket bound to the epoch (60 s); claimed on the device's own socket (`handoff_claim`): revoke at claim (`revokeAllConducting` + `giveOwnership`), first claim wins (`TAKEOVER_STALE`), the holder claiming again is a no-op; admin reclaim does not drop takeover tickets (the epoch makes them stale). tests/takeover.test.js: mid-song state untouched, old holder revoked for good, first claim wins, single use, reload keeps the holder.
- [x opus] TK2 Prototype (before UI): headless mid-song takeover — singer word continuity ±30 ms, no countdown, new holder sends no select/play/seek, old holder sends no pause. tests/e2e/takeover.mjs (3 browsers 360×640): all OK twice; singer onsets worst 6.0 ms vs the original anchor, no word missed, anchor unchanged.
- [x opus] TK3 Admin state: `admin_session` on every state change (play, pause, seek, song, tempo) + `serverTime`. tests/admin-preview.test.js: admin sees exactly the singer state after each of select/play/tempo/seek/pause (fails on the old server).
- [x opus] TK4 Client: `TAKEOVER_STALE` → „Prowadzi teraz inne urządzenie” (editable label). Smoke: a second device claiming a same-epoch ticket gets the toast and sings along; holder unchanged.
- [x opus] TK5a Server for the UI: the takeover response carries `rootMemberToken` (authed body, never a URL); `admin_session` carries `holderName` for „Teraz prowadzi: …”.
- [x opus] TK5b /admin Kolędowanie: Podgląd card + „Przejmij prowadzenie” with the owner's second-tap confirm (3 s, 300 ms guard), identity rule, disabled offline; editable labels admin.preview.*, admin.takeover*. tests/admin-preview.test.js (pure: preview = singer playhead, word-edge timer, confirm tap) and tests/e2e/admin-takeover.mjs (phone 360×640 + laptop 1280×800): preview within 3.4 ms of the singers' clock, 0.38 % main thread at 6×, one tap = no request, <300 ms ignored, 3 s reset, three taps = exactly one request, mid-song singer ±6 ms, reload keeps the phone. (this commit)

### Photo → draft → active verses (team/REQ-photo.md, owner 14:54, 0.17.8) — opus
- [x opus] PH1 Server: inactive verses per carol (`customState.inactive`), filtered out in ONE place (pack.js rebuild), so pack, timing („Zwrotka 1 / N”), search and Podgląd see only active verses; carols with nothing off are byte-identical; last active verse cannot go (Q-P2); a change to the carol being sung waits for pause/stop/next carol (Q-P1, `setHold`/`release`). tests/photo.test.js.
- [x opus] PH2+PH3 Admin editor (one file, one commit): OCR → draft (title + verses split on blank lines, normalizeOcrText fixed for space-only lines); one big textarea per verse with the „aktywna” toggle above it; the last active verse cannot be switched off; draft in localStorage (only when changed; never the photo); „Zapisz” / „Zapisz i dodaj do playlisty” and „+ do playlisty” in the list fire 'cantare:playlist-add' (fable's listener); phone: „📷 Zrób zdjęcie tekstu” (capture=environment), editor first, 56 px targets, grid minmax(0,1fr). Pure tests in tests/photo.test.js.
- [x opus] PH4 Walkthrough tests/e2e/photo.mjs (own container cantare-opus-photo, port 9345), 360×640, REAL OCR (lazy tesseract.js PL from its CDN) on tests/fixtures/ocr-sample.jpg (rendered by tests/fixtures/make-ocr-sample.mjs): camera button, progress, draft (12/12 lines, Polish letters), admin fixes the split, reload keeps the draft, verse 2 off, toggle does not move while typing, „Zapisz i dodaj do playlisty”, pack has the 2 active verses, conductor shows „Zwrotka 1 / 2”. Camera button CSS specificity fix. (this commit)
- [x opus] PH5 Fix (fable's PH review): the Q-P1 hold also covers a PAUSED song past its start (a pause is still mid-song); released by a start from the top (countdown included) or another carol. Test: play → toggle → pause (held, late joiner too) → restart from the top publishes; ▶ from the top publishes; another carol publishes. Fails on the old rule. Known limit: a server restart during a hold publishes at once (the held entry is in memory).
- [x opus] PH6 Joint walkthrough with the playlist: „Dodano do playlisty.”, GET /api/admin/playlist, „+ do playlisty” twice → „Już na liście.” on the row, conductor songbook „Playlista” first; screenshots team/shots/photo-*.png. The row button shows the returned message. (this commit)

### Voids (team/VOIDS.md leftovers, coordinator: fold in only real voids) — opus
- [x opus] VD1 3b: a used or expired conductor code (/c/<ticket>) on a fresh phone was shown the name form and failed only after it was filled in. Now the ticket is checked first (`check_invite_token`, already resolving tickets): used → „Ten kod przekazania jest nieważny albo już wykorzystany.” on the error gate with the how-to-join line; valid → the hand-off name form; slow socket → the name form after 2.5 s, as for invites. tests/e2e/handoff-void.mjs (cantare-opus-void, 9349), fails on the old code. (this commit)
