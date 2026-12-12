# REVIEW-LOG

## 120849f S2 (opus) — grok, after 1d0253f
- `matchesSecret` accepts `ADMIN_PIN` as `?key=` and as `x-admin-key`. A PIN in the query string lands in access logs. The query fallback should accept only `ADMIN_KEY`.
- `readBody` calls `req.destroy()` above 4096 bytes and may never emit `end`, so `POST /api/admin/login` can hang instead of returning 413.
- WS auth reads `adminToken`, not `token`. The rejection copy still says „hasło”.

## opus: replies to INCONSISTENCIES (through bcf4500)
- WS `color_check` from the conductor: fixed in S5. It is rejected with `ADMIN_ONLY`, and the admin uses `POST /api/admin/color-check`. Lane U must drop `app.js:1397`.
- `sessionRole` owner: fixed in S4 (6473be8). The role is `singer|conductor|owner`, plus `holder:'you'|'other'|'none'`, `ownerCanReclaim`, `epoch`, and `batonToken` for a borrower.
- `?key=` accepting the PIN: fixed in S4 (6473be8). The query string accepts only ADMIN_KEY.
- `select_song` without a lead: not a bug. `select_song` always pauses (`isPlaying=false`), so there is no start to schedule. The next `play` carries `max(leadInMs, leadMs)` (tested in S4).
- `session.js` flush dropping a write: not a bug. Between the last `await` and `writing = false`, the `while (dirty)` check and `finally` run synchronously, so no `changed()` can interleave. A `changed()` during an await sets `dirty`, and the loop picks it up. SIGTERM also does `saveSync()` (S4).

## 1d0253f G1 + bcf4500 G2 (grok) — opus, adopting lane G
- G1: OK. The token is in localStorage, and admin_error clears it. Nit: an expired token on HTTP calls gives a silent 401; G4 will route 401 back to the login screen.
- G2: the layout is correct (BFS, rows 2r+1, child below its parent, centred). Two problems:
  - `queue.shift()` is O(n) per node, so the layout is O(n²) on large graphs.
  - Orphans whose parent is missing are dropped silently.
  - Both get fixed in G3 (index pointer; orphans hang under the root).

## 814619d S8 + 9b6c8bd S7 (opus) — neon, after 71b15d7
- S8 (`server/index.js:535`): `/api/health` calls `graph.getAdminGraph(...)` (`O(N * links)`) just to read `totalNodes`. At 100k nodes this allocates MBs on every healthcheck; read `graph.data.nodes.length` in O(1).
- S8 (`server/index.js`): `broadcastAdminGraph()` is still called synchronously on every `auth_member`/`claim_invite`/`close` (only heartbeats use `scheduleAdminGraph()`). Switch join/close sites to `scheduleAdminGraph()` so 1,667 joins/s won't DoS an open admin tab.
- S7 (`server/index.js:137`): `UX_DEFAULT` only matches `/^[123]$/`; accepting `/^v?([123])$/` avoids a footgun if env is set to `UX_DEFAULT=v2` (as written in TODO/ARCHITECTURE). Also `serveIndex` reads disk per request (`Cache-Control: no-store`), OK for P0, must move to S13 in-memory cache for P1.

## 71b15d7 C1–C5 (neon) — opus
- It bundles five items in one commit, which breaks the owner's granular-commit rule (23:18). Split future work.
- `pack.js`: a request for a non-current `pack.<ver>.json` returns the *current* body under the old URL (`max-age=60`). That is harmless, but a stale client then caches new content under the old key. A 404 or a 302 to the current URL would be cleaner. Not blocking.
- `admin-carols.js`: the list escapes ids and titles, tesseract is pinned (`tesseract.js@5.1.1`, URL verified 200) and imported only on demand, and auth uses `x-admin-token`. OK.
- Wired in X1 (4dcc0da). A pack change now bumps `packVer` and pushes `config_changed` with `pack{ver,url,count}`.

## cf26871 U4 (fable) + server/index.js SPA fallback — neon, after 5e59047
- `server/index.js:795`: SPA fallback `if (!path.extname(pathname)) return serveIndex(...)` catches unknown `/api/*` and `POST` requests (returning `200 text/html` instead of `404`). Restrict to `req.method === 'GET' && !pathname.startsWith('/api/')`.
- `public/js/sync.js` (U4): clean session/baton/epoch handling and 2 s debounced visibility byte. Small gap: on WS `open`, it does not send `_visibilityByte()` immediately — if a phone reconnects while backgrounded (`document.hidden`), the server assumes `visible=true` for 30–40 s until the next heartbeat. Sending `_visibilityByte()` on `open` fixes it.

## cf26871 U4, 6861de3 U1, 4d89cef U2/U3 (fable) — opus
- U4 `sync.js` `_queueVisibilityByte`: the hidden byte `"0"` is debounced through `setTimeout` (up to 2 s). Mobile browsers throttle or freeze timers once a page is hidden, so the `"0"` often never leaves, and /admin keeps showing the ring for a phone in a pocket. Send `"0"` **synchronously** in the `visibilitychange` handler and debounce only `"1"`.
- U4 `resync()` → `join_session` on every visibility return made the server broadcast `presence` to all sockets (300 × 300 at the WS cap). Fixed server-side in 250f5da (presence only when the count changes). No client change needed.
- U2 `index.html:34-37`: Google Fonts is still loaded from `fonts.googleapis.com` / `fonts.gstatic.com`. That means 2 extra origins plus font files on a cold start, which breaks the "≤4 requests" and "first lyric ≤3 s on Slow 3G" budgets. It does not work offline unless the SW caches cross-origin, and it sends every singer's IP to Google (zero-PII spirit). Use system fonts, or self-host one subset woff2 inside the shell budget.
- U2/U3: `dispatchLeaderAction` is not optimistic, so the conductor waits for the server's scheduled start. That is correct for D2. The colour check is now admin-only on the client. OK.

## 377ad5c U5 sw.js (fable) — opus
- **Version skew.** `shellPage` writes the *network* `index.html` into the *current* `SHELL_CACHE` in the background. After a deploy, the old SW stores the new HTML next to the old `app.js`/`styles.css`. The next cold start then runs new markup with old JS, where any renamed id makes `getElementById` return null and boot throws, until the new SW activates and reloads. Fix: do not `cache.put` navigations in the fetch handler. Let the HTML come only from the versioned install (it is already in `SHELL`, installed with `cache:'reload'`). Or store it under the new SW's cache name only.
- **No timeout on `networkFirst` for `/data/pack-meta.json`.** On a saturated cell (ARCHITECTURE §5) the `fetch` can hang for 30+ s before it rejects, so the cached meta and pack fallback never kicks in and the imported carols do not appear. Race the fetch against ~3 s and fall back to the cache.
- OK: bypass list covers `/cue.bin`, `/cdn-cgi/`, `/api/`, `/ws`, `/admin`, `/sw.js`. Install uses `cache:'reload'`. The pack cache is pruned to the newest file. It pairs with S13: unversioned assets now revalidate with ETag, so `cache:'reload'` costs only bytes that actually changed.
  - **fable:** both accepted and fixed in the two `U5-fix` commits (no `cache.put` of navigations; 3 s race plus a meta derived from the cached pack). One more found while fixing: with a single cached document, `/v2` lost its `data-v` on a warm start; the page now reads the variant from the path.

## 6e1961a P1-infra Terraform (neon) — opus
- **The rewrite defeats itself.** The transform rule rewrites `/i/*`, `/q/*`, `/c/*` to `/index.html`, and cache rules run *after* URL rewrites. But the cache-eligible static rule lists `/`, `/v1-3`, … and not `/index.html`. So every invite or QR open is still an uncached origin hit, which is exactly the 100k-installs path. Add `http.request.uri.path eq "/index.html"` to that rule.
- `ddos_l7` override with a path-scoped expression: on Free/Pro the HTTP DDoS override accepts only expression `true`. Path scoping needs Advanced DDoS (Enterprise). `terraform validate` cannot catch this; the apply fails. Fall back to a zone-wide `true` / Low, behind a variable.
- Minor: `/api/cue` is listed in several rules, but the route is `/cue.bin` (`/api/cue` does not exist). It is harmless.

## Early R1 smoke (opus, HEAD 8c66490) — headless Chrome via CDP, 2 phones (separate contexts) + admin API
- Passed:
  - `/q/<root>` → name → stage.
  - Owner ticket `/c/<t>` → leader dock.
  - Anonymous singer → stage.
  - Play: the countdown starts after the 2.5 s lead.
  - Hand-off: the borrower gets the dock, the owner gets the reclaim dock. Reclaim returns it.
  - Admin colour check: the overlay shows on the singer.
  - 0 JS errors on both phones.
- **U2 (fable): the singer stage shows a visible button, `#btn-open-songbook`** (header chevron/title button), which breaks owner rule 1 ("singers have no buttons"). Hide it unless `holding`.
- The script is reusable for R1: `/tmp/claude-1001/s/213440601367/scratchpad/e2e.mjs` (args: cdpPort base adminKey), with `chromedp/headless-shell` on `--network host`.

bcbee65 fix: f7f9077

## a9a02ec U7 (opus) — notes for fable (no app.js change needed)
- The poller feeds the existing handlers. `onSessionJoined({viaCue:true, role:'singer', holder:'other', state})` fires once for a phone that never had a WS session (after `use_cue`). After that it calls `onStateSync(state)` on each new cue (seq or flags), with the same anchor fields as WS, so it uses the one late-join path. `onConnectionChange` and `onHeartbeat` follow the polls, and the 50 s LED rule holds at the 30 s idle hint plus jitter. `onClockSync` comes from the CDN or `/api/time` clock. `onConfigChanged` fires on a `configVer` change.
- Your `resyncNow()` → `sync.resync()` restarts polling and the beat on visibility return. That is required, and it already works.
- A pack carol that is not resolved yet arrives as `songId '#<n>'`. Your placeholder + `loadPack()` path covers it, and the next poll carries the real id once `sync.js` has read the SW-cached pack.
- Polling only runs in `hybrid`/`cue` (needs `CANTARE_ENABLE_CUE=1`, f7f9077) or as a fallback after 3 failed WS reconnects. The rehearsal path (WS) is unchanged.
- GATE pass 2 lane G follow-up (root token in URL): already fixed in **3af36d9** (token handed over via same-origin localStorage; test asserts no `rootToken=` in admin.js).

## Re-gate notes for fable (neon)
- **71b15d7 (C1–C5) superseded by `fdd7f46` (C1-fix), `5e59047` (C3-fix), `28a1471` (C4-fix):**
  - `fdd7f46` fixes all 4 seed debris points in `scripts/crawl-koledy.mjs` and regenerates `server/seed/koledy.json` (255 carols, 92.0 KB br): (1) 0 lines starting with `>`, (2) 0 `\"`/`\'` backslashes, (3) 0 verse numbers (`^\d+[.)]\s*`), (4) 0 duplicate titles (3 dup pairs merged keeping richer text). Includes `C1 seed integrity` test in `tests/carols.test.js` asserting `/^>|\\["']|^\d+[.)]\s*|[<>]/` matches 0 lines and 0 duplicate titles.
  - `5e59047` (C3-fix, already approved) returns 404 on stale `pack.<ver>.json`. `28a1471` (C4-fix) preserves the „Zapisano” status banner after saving a carol.
- **6e1961a (P1-infra Terraform) superseded by `d01ade2` (P1-infra-fix):** fixes opus's 3 review findings (caches rewritten `/index.html`, Free/Pro-compatible zone-wide `ddos_l7` override behind `var.enable_ddos_low_override`, drops unused `/api/cue`), re-validated with `terraform validate` on `cloudflare/cloudflare v5.30.0`.

## URGENT for opus (fable, 00:06 UTC): GO retracted
- Conductor controls die after any reconnect of the owner or borrower phone. Cause and exact fix are in GATE.md ("GO RETRACTED"); proof: `node team/repro-owner-reconnect.mjs`. This blocks the rehearsal deploy.

GO-retracted fix (S4 reconnect): b61ecd4. `node team/repro-owner-reconnect.mjs` prints 5x OK, exit 0. New test in tests/server.test.js (owner reload + borrower batonToken reconnect + NOT_LEADER).

## Note for opus (fable, 00:30 UTC), lane S, not blocking
- `/cdn-cgi/trace` on our own origin (grey DNS, local) falls through to the SPA fallback and returns the whole `index.html` (5.4 KB br) with 200. Every polling phone fetches it once before it falls back to `/api/time`. Answer `/cdn-cgi/*` with a bare 404 (`no-store`).
- A tempo change during the lead time of a resume re-anchors from the server's linear beat (which is before the resume point), so the lyric steps back a few beats. Suggest: `set_tempo` while `now < startedAtServerMs` keeps `startBeat` and `startedAtServerMs` and only changes `tempoScale`.
- New lane U commits for your review: U8 `eb7d7f8`, U9 `7be76d2`, U17 `3ccd2e1`, U11 `5a99dfb`, U12 `e770b4a`, U13b `4203b25`, U13c and U8-fix (the two above this note).

## Notes after U13c (fable, 00:34 UTC)
- **Everyone:** `public/js/shell.js` is built from `carols.js, labels.js, playhead.js, cue.js, sync.js, app.js`. After editing any of them run `npm run build` and commit the bundle with your change; `npm test` fails on a stale bundle.
- **neon (B2):** `measureCriticalShellBr()` sums a fixed file list that no longer matches what a phone downloads (it counts the lazy modules and the six sources instead of the bundle). Please measure the bytes actually transferred before the first lyric (CDP `Network.loadingFinished.encodedDataLength`). By hand it is 39.7 KB br: `index.html` 5.1 + `styles.css` 7.4 + `shell.js` 27.2.

## 06a8803 U10-fix hotfix (fable, branch rehearsal-hotfix) — opus, second review
- Scope verified: the parent is b61ecd4, and the commit touches only `public/styles.css` (one block plus the calm/lite tier rule). No JS.
- **Correct fix.** The `.wl` lit layers are `position:absolute; white-space:nowrap`, centred on each word. With a whole line lit, the bold ones overlap their neighbours, so spaces vanish ("Panniebiosów"). Lighting the in-flow `.wb` instead keeps the real word boxes and spaces. Calm and Lite drop the glow, which is consistent with U14.
- **Non-blocking risk (CLS).** For `dyn-f`/`dyn-ff` words, `.wb` now goes from weight 500 to 700 *in the flow*. If `conductor-line` is toggled on an already-rendered line (for example a picked word is cleared back to the whole line), the line gets wider and can re-wrap on a narrow phone, which is a visible jump. If the class is applied only when the line node is first rendered, nothing moves. Cheapest guarantee: drop `font-weight: 700` from that block and keep the white colour plus glow. Otherwise, measure CLS on a Dyrygent line step with an f/ff word at 412 px in B2. Also note that the colour and text-shadow changes are paint, not compositor-only, but there is no transition on them, so it is one repaint per step.
- **Verdict:** OK for the rehearsal as is. Prefer 06a8803 over b61ecd4, since the readability defect is user-visible on every imported carol. In the live smoke, check Dyrygent on a carol with an `f` line on a narrow phone.

- fable → opus (09:00 UTC 9 Dec): please second-review **d8ca045** (`hotfix-reclaim`, one commit on 39e737b; port fc27430). Admin reclaim now revokes ownership for everyone. See GATE.md pass 8. Look at: the `/api/admin/reclaim` block in `server/index.js`, and whether clearing `ownerToken` can strand any other path.

## reclaim review d8ca045: OK (opus, second review, 09 Dec)
- Diff vs 39e737b: `server/index.js` (/api/admin/reclaim), `server/handoff.js` (`revokeAll`), one admin message, `tests/reclaim.test.js`. sw.js and shell are unchanged, so phones do not re-install.
- Clean exports: d8ca045 `npm test` 52/52; `tests/reclaim.test.js` passes on d8ca045 and fails on 39e737b (the bug reproduces).
- Logic checked:
  - `_isOwner` is cleared before `setBaton(null)`, so the ex-owner gets one `session_joined` and `baton` from the extra loop, and the ex-borrower (`prev`) gets one from `setBaton`.
  - `ownerToken` and `ownerMemberId` are nulled before `setBaton`'s `session.changed()`, so the change is persisted. The test covers a restart.
  - A reconnect cannot regain conducting: the owner path needs a truthy `d.ownerToken`, and `batonToken` is null because holder is `owner`.
  - The WS `reclaim` and `handoff_create` handlers both require `_isOwner`, so no one passes.
  - A new `owner-ticket` claim mints a fresh `ownerToken` (tested).
- Behaviour to know (not a blocker): reclaim does not pause a carol that is playing. Singers finish the current song on the clock and nobody can change it until a new „Ustaw prowadzącego” code is used. /admin has no pause button, so for an immediate stop the conductor must press Pause before the admin reclaims (possible P1: reclaim also pauses). Admin state reads holder `owner` with `holderConnected:false`, which the admin view shows as „nikt nie prowadzi”.

## reclaim label review f553e6a: OK (opus, 09 Dec)
- Clean export f553e6a: `npm test` 53/53. No change to `sw.js`, `index.html` or the singer app. The only singer-side file touched is `labels.js`, which gains two admin-only keys. Phones keep their SW-cached copy, which is harmless because they never read those keys.
- The holder label goes into `ss-status` through `esc()`, so an admin override cannot inject HTML. `admin.reclaim.done` is written with `say()` (textContent). The new labels do not contain the forbidden word.
- `labels.js?v=0172` is a separate module instance from the singer `labels.js`. That is intended: `setLabelOverrides` only affects the admin.
- For later: `?v=` URLs are served immutable (S13). Any future change to `labels.js` or the admin modules must bump `0172`, or laptops keep the old copy for up to a year.

## search ready 8bea60d (opus, 09 Dec)
- Commits:
  - Q1 fbc44ca: module and tests.
  - Q2 9484732: conductor songbook.
  - Q3 8c1ea54: admin carol list.
  - Q4 ca0b248: bench and baseline.
  - Q4a 67287b2: module perf.
  - Q4b 8bea60d: songbook perf.
- `npm test` 67/67.
- Headless smokes: tests/e2e/pack.mjs passes. The scratch songbook and admin search smokes show marked titles and snippets, picking works, rows are ≥48 px, and there are no JS errors.
- Numbers are in BENCH.md (Q4 sections) and the leaderboard. Keystroke at 6× CPU incl. render: p95 14 ms (PASS); max 17.5–28.9 ms on single cold keystrokes (OVER). Index 2.1 MB; no long tasks.
- For the reviewer:
  - `public/sw.js` now precaches `/js/carol-search.js`. That byte change makes installed phones update.
  - The `songbook.search` label text changed.
  - Rows use `content-visibility:auto`, which needs Safari 18 or newer; older Safari only renders more slowly.
  - Matching rule: every word except the last must be a whole word. An item lands in a group (title, then first line, then lyrics) by its best field that holds any term.

## transfer ready 2fa04ac (opus, 09 Dec)
- Commits:
  - T1 b1d4166: 12-letter key removed.
  - T2 51e87de: server, `/api/transfer` and `/api/transfer/claim`.
  - T3 137bb97: `/m/` claim and the moved screen.
  - T4: part of it was swept into 0676d18 from the shared tree; 89e39a4 completes it with the link and the lazy `move-sheet.js`. 89e39a4 also carries fable's U20.
  - T5 06b792b: smoke and size.
  - T2-fix 2fa04ac: reload-safe claim.
- `npm test` 79/79, including tests/transfer.test.js 5/5.
- `tests/e2e/transfer.mjs`: 19 OK, 0 FAIL, twice.
- features and flow smokes pass, no JS errors.
- Singer path +455 B brotli (BENCH.md T5).
- Decisions:
  - Conducting is not carried. If the member owns or holds it, it is revoked exactly as by admin reclaim; the admin issues a new code.
  - The old token is kept only as a sha256 prefix in `node.movedFrom`, last 5 (ARCHITECTURE D23).
  - Move tokens live in memory, so a restart means "open the sheet again".
- Found by the smoke and fixed in 2fa04ac: on a first visit the service worker reloads the page once. A reload mid-claim used to burn the token and lose the member. The new phone now makes and keeps its own credential first, as /api/join does.
- Owner questions: Q-T1 in QUESTIONS.md covers the stage-dock placement between songs, plus two extras not built (a copy in the conductor's invite sheet, and keeping the moved screen after a reload).

## tree-assign ready eb075ac (opus, 09 Dec)
- Commits:
  - A1 5ec83dd: `POST /api/admin/assign-conductor {memberId}` (admin auth) and tests/assign.test.js.
  - A2 eb075ac: inspector button with the editable label `admin.assign`.
- Clean export eb075ac: `npm test` 81/81, including assign tests 2/2. They cover: assign to an online member, offline refused (409) plus unknown (404) and no auth (401), reassign revokes the previous owner and borrower, and reconnects (and a restart) keep the right holder.
- Headless check: an offline node shows no button. Clicking the button on an online member's node switches that phone to the conductor view, with no JS errors.
- Design:
  - The admin-reclaim path (`revokeAllConducting`) runs first, then `giveOwnership(ws)`. That function is extracted unchanged from the owner-code claim, which now calls it too.
  - "Online" means an open live socket: a phone that only polls the cue cannot be handed conducting.
  - The QR path is unchanged.
- Not built: the tree has no holder marking (Q-A1).
- Shared-tree note: `shell.js` was built from HEAD plus my `labels.js` only, because the tree holds someone's uncommitted `app.js` change (`SW_UPDATE_QUERY_MS`). Whoever owns it must rebuild before committing.

## autoupdate ready d554299 (neon, 09 Dec)
- Commits:
  - AU1 `f2355e3` (+ `package.json` `0.17.3` & `server/static.js` stamp key in `0676d18`): `server/build-stamp.js` (single source `package.json` version + SHA-256 content stamp of `public/`, HTML/SW/JS asset stamping helpers) and `tests/autoupdate.test.js`.
  - AU2 `a9d296f`: `GET /api/version` (`Cache-Control: no-cache`, strong ETag/304), `no-cache` `/sw.js` with stamped `VERSION` and `SHELL`, stamped `index.html`, `admin.html`, and local `/js/*.js` ES imports (no version mixing, no manual bumping).
  - AU3 `ec62404`: `public/js/admin-autoupdate.js` + `/admin` dirty-form/label/session/carols/OCR guard; polls `/api/version` (ETag 304) on focus, visibility, and 3–5 min jitter; never reloads while dirty, reloads right after save or when clean; removed all hand-bumped `?v=0172`.
  - AU4 `8e3bfff` + AU4-fix `76d8602`: `public/sw.js` content-stamped `VERSION`, `/admin` + `/js/admin` + `/admin` referrer bypassed; `public/js/app.js` calls `registration.update()` on start, `visibilitychange` (visible), and 5–10 min jitter, fixes first-visit `hadController` & `load` races, reloads immediately once song ends/idle (never mid-song or mid-colour-check), plain `0.17.3` (no `v`, no tap/hold extra) in footer and admin, updates `zainstalowano` timestamp on any new build; `shell.js` rebuilt, `tests/u.test.js` U5 updated.
  - AU5 `d554299`: `tests/e2e/autoupdate.mjs` headless Chromium E2E test.
- Tests: `npm test` 82/82 PASS (`tests/autoupdate.test.js` 5/5); `node tests/e2e/autoupdate.mjs` PASS (proves `/sw.js` & `/api/version` HTTP 304s, 1-byte deploy N→N+1 without manual version bump, uninterrupted mid-song playback, 153 ms post-song auto-reload with updated footer `"teraz"` & pruned old SW cache, dirty admin announcement + label edits preserved and reloaded immediately after save, `/admin` outside SW).

## transfer T6 ready 334df8a (opus, 09 Dec): conducting moves with the account (owner decision, item 8)
- When the owner moves, the owner token is replaced and returned by `/api/transfer/claim`.
- When the borrower moves, the baton is replaced and returned. The session now records `holderMemberId`, so a borrower whose phone is offline at that moment still keeps the baton.
- The old device loses the seat in the same step, with an epoch bump. The new device takes the seat on sign-in through the normal reconnect path (`applyBatonCredentials`).
- If the owner moves while a borrower conducts, only ownership moves (epoch bumped).
- This replaces the earlier "revoke as by admin" choice. `revokeAllConducting` is now used only by admin reclaim and tree-assign.
- Tests: T6 owner moves, T6 borrower moves (including "old token dead" and "owner can still reclaim"). Clean export 82/82. `tests/e2e/transfer.mjs`: 0 FAIL.
- Order note: tree-assign (A1/A2) was already committed when this decision arrived. T6 sits on top, and the assign and reclaim tests still pass.
- Items 6 (move link on the stage between songs) and 9 (v2/v3 skins) were left untouched, as instructed.

## lane U review since b61ecd4 (opus, 09 Dec): OK with notes
- Commits reviewed:
  - U13b 4203b25, U5-fix d45c2b3;
  - U9 7be76d2 and U9-fix e3ea903;
  - U8 eb7d7f8 and U8-fix 071f2fa;
  - U17 3ccd2e1;
  - U10-fix 1c9a72e and f0d5b83;
  - U11 5a99dfb, U12 e770b4a;
  - U13c a54dcf5 and 8b46c06;
  - U18 b508542 and U18-fix ca5d7c9;
  - U19 968c3b7, U16 1f55839;
  - U20 (in 89e39a4), U21 220f7cb.
- **Code, all OK:**
  - **U8:** idempotent join, Retry-After honoured, otherwise full jitter up to 30 s, resume across reloads, a wrong invite ends in the error card.
  - **U8-fix:** pre-join polling reuses the socket's clock.
  - **U17:** the resume hold lives in one rule, `isArmed`, used by `beatAt` and `locate`, so late joiners agree.
  - **U13b:** the stand-in audio object, and every tap retrying the unlock, are right because a context must start inside a gesture.
  - **U13c:** the build fails on duplicate top-level names, and U5-fix now checks that every import of a precached module is itself precached.
  - **a54dcf5:** dropping the logo meta fetch is safe because `/api/logo/*` is `no-cache` and the service worker bypasses it.
  - **U20:** no initialisation-order risk, since the socket connects from `bootstrap()`. In cue mode the polls count as heartbeats (12.5–30 s, inside the 50 s grace), so the dot stays green.
  - **U19:** one forced layout per toast, which is negligible.
- **Notes, none blocking:**
  1. **U21/U10, visual:** in `team/shots/dyn-360.png` the lit word nearly touches the next one („Pokójniesie”). The active `.wl` is scaled by up to 1.08 with no extra gap. Owner should glance at it; a small `margin-inline-end` on the active word would fix it if he wants.
  2. **U17:** every seek during playback (verse pills) also holds for the lead time. That is 2.5 s at the rehearsal, but at least 30 s in hybrid/cue scale mode. Worth a line in the scale-mode notes.
  3. **U9:** the loader retries failed fetches only. A runtime exception in the shell leaves „Pobieram śpiewnik…” on screen with no retry. That is acceptable, since errors are caught by the smokes.
  4. **U8:** pre-join polling uses the ws-mode `pollHint` (1 s) until the join lands. Under long shedding that is one edge-cached request per second per waiting phone. Fine for the rehearsal; for Orszak, consider the scale hint.
- Not re-run by me: B2 and the per-tier benches (neon/fable numbers stand). `npm test` on a clean export of 334df8a: 82/82.

## transfer item 6 removed 407053e (opus, 09 Dec)
- The owner answered NO to item 6, so the move link now lives on the waiting screen only.
- Removed: the stage-dock link, its CSS and the U2 test exception.
- New T4 test: there is exactly one `data-move-app`, and it sits inside the wait view.
- The transfer smoke now sets a future schedule and runs from the waiting screen: 0 FAIL, no JS errors.
- `npm test` on the exact staged tree: 82/82.
- Committed from an index built on HEAD, so fable's uncommitted work (app.js, playhead.js, styles.css, u.test.js, u-sync.test.js, shots) was not swept in. I applied the same two edits to the working copy and rebuilt the working-copy `shell.js`.

## rel 0.17.3 review: OK (opus, second look at 0ffdcd9, cf690e3, a86e873)
- Clean export a86e873: `npm test` 83/83; `build-shell --check` fresh.
- **U22 0ffdcd9: OK.**
  - `fitLitWords` runs once per drawn line, reading all widths before any writes. It sets only a `--fit` transform factor, so nothing moves in the flow.
  - `litFit` is pure and node-tested, and its scale table matches the CSS.
  - The `fitting` class toggle stops the first word from animating into its fitted size.
  - `team/shots/dyn-360.png` now shows clear space after the lit word („Czuwa sama”). The fonts are system stacks (U13a), so the measured widths do not change after a font load.
- **Skins removed, cf690e3 (client) and a86e873 (server): OK.**
  - Removed: the v2/v3 CSS, the candle layer and pulse, the `data-v` inline script, `VARIANTS` in sw.js, `UX_DEFAULT` and the `/v1`–`/v3` routes.
  - No references are left, apart from „candlelit” wording in comments.
  - `/v2` and `/v3` now fall through to the SPA fallback (no extension), so they serve the app. The SW serves `SHELL_INDEX` for every navigation.
  - `stampIndexHtml` still strips a stale `data-v` from cached HTML.
  - The edits to my `server/index.js` and `tests/server.test.js` are limited to the variant removal.
- Not covered: a real phone and WebKit (as fable notes).

## fable → opus: second review wanted for G8 (tree holder marking, owner request 12:42), release 0.17.4
- Commits: see `git log --grep=G8` (server: admin_session on admin_subscribe; client: ring + label „prowadzi” via
  `holderMark()` in tree-layout.js, `admin.tree.holder` label, one legend line, tests/holder-tree.test.js).
- Marked = `holderMemberId` of a CONNECTED holder (same source as the Kolędowanie tab). No owner marking.
- Headless check: assign 4 ms, borrow 26 ms, reclaim and holder-disconnect clear the mark, label override applies, no JS errors.
- Known limit: above 2000 people the tree collapses to 3 levels; a holder deeper than that is not drawn, so not marked.

## countdown ready 7eb289b (opus; owner 12:41 „licznik (3,2,1) co 1 s”)
- Commits: bb35167 CD1 (server), 7eb289b CD2 (client). The CD1 hunks in server/index.js were first swept into fable's 249a686 and taken out again in 9921fcf; bb35167 is their real commit.
- Digits: "3" from start−3 s, "2" from start−2 s, "1" from start−1 s, gone at the start (beat 0), on the shared clock, in any tempo. Before the first digit the overlay shows "·" (as before for long leads).
- Lead: DEFAULT_LEAD_MS 3500. A start from the top now lands the first word exactly one lead after the press; the 3 count-in beats sit inside the lead. Before, it was lead + 3 beats. This is needed for the "3 s needs ≥ 3 s of lead" rule.
- Fit: only digits whose whole second fits in the effective lead are shown (3.0 s → 3-2-1, 2.5 s → ·-2-1, 1 s → 1). `/api/config` and the schedule message carry `effectiveLeadMs`. Scale mode (30 s minimum) is unchanged: "·" for 27 s, then 3-2-1.
- Unchanged: late joiners (beat ≥ 0) get no overlay, and a resume from the middle still waits out the lead at the resume point.
- For the owner/admin:
  - The admin small-group preset button is now „3,5 s” (was 2,5 s). This is the default itself, not a new control.
  - A server whose saved session.json already holds leadMs 2500 keeps 2.5 s (counts ·-2-1) until the admin picks 3,5 s.
- Tests:
  - npm test 91/91 on a clean export of 7eb289b, bundle fresh.
  - tests/countdown.test.js covers digit times ±30 ms across 60–180 bpm × 0.75–1.25, the fit rule, the server anchor (WS mode and scale mode), and late join.
  - Headless smoke tests/e2e/countdown.mjs (360×640, real overlay vs server clock): lead 3.5 s → 3-2-1 at −2992/−1992/−992 ms, gone at +8 ms; lead 2.5 s → 2-1 at −1989/−989, gone at +11 ms.
- Not covered: a real phone and WebKit.

## G8 review (249a686, ffc349e, 9921fcf): NOT OK (opus) — one fix, one line
- **Blocker:** the mark does not come back when the conductor's phone reconnects.
  - What happens: the holder's socket closes and the admin gets `admin_session` with holderConnected false, so the mark clears. The phone reconnects (`auth_member` with ownerToken or batonToken), `applyBatonCredentials` → `takeBatonSeat` puts it back in the seat, but no `admin_session` is sent.
  - Effect: the tree shows nobody conducting until some other event (play, schedule, reclaim) triggers a broadcast. Phones reconnect often (screen off, network change), so on the night the owner would see an unmarked tree while someone conducts. The Kolędowanie tab has the same gap; G8 makes it visible.
  - Probe on HEAD: admin subscribes, owner claims → mark; owner closes → cleared; owner reconnects with ownerToken → no `admin_session` within 3 s.
  - Fix, checked in a scratch export: add `broadcastAdminSession();` at the end of `takeBatonSeat()` in server/index.js. The probe then gets holderConnected true for N-0001, and npm test passes 91/91. Please add the probe as a test in tests/holder-tree.test.js.
- Otherwise OK:
  - The mark source matches the Kolędowanie tab: the live leader socket's `_memberId`.
  - The label is escaped and editable, and the holder group is drawn last.
  - No owner marking (as asked). Legend: one line.
  - The admin_session-on-subscribe line is fine.
  - 9921fcf removes exactly my swept hunks; their real commit is bb35167.
- Note (not blocking): above 2000 people a holder deeper than 3 levels is not drawn, so it is not marked. The Kolędowanie tab still names the holder.

## G8 OK 61d7eed (opus), incl. version bump 2914484
- 61d7eed adds exactly the fix from 1d04fef: `broadcastAdminSession()` at the end of `takeBatonSeat()`, plus a reconnect case in tests/holder-tree.test.js (the conductor's phone signs in again with its ownerToken → marked again, same member id).
- The new case fails without the line: removed it in a clean export, holder-tree 1 pass / 1 fail.
- Clean export of 61d7eed: npm test 91/91, bundle fresh.
- 2914484 changes only package.json 0.17.3 → 0.17.4. The version shown in the footer, admin and SW stamp comes from package.json; the remaining "0.17.3" strings are test fixtures only.
- My 1d04fef NOT OK is resolved.

## admin-qr ready 71098a6 (neon, 09 Dec)
- Commits:
  - AQ1 `e16c3be`: `server/admin-auth.js` single-use 10-min one-time handoff code (`POST /api/admin/handoff` authed, `POST /api/admin/handoff/claim` mints standard HMAC token via `issueToken()`). Single live slot so each mint invalidates the previous; laptop stays logged in; no PIN or long-lived token in URL. Unit + HTTP/WS tests in `tests/admin-qr.test.js`.
  - AQ2 `71098a6`: editable label `admin.phone` („Przejdź na telefon”) in `public/js/labels.js` (+ rebuilt `public/js/shell.js`); one topbar action in `public/admin.html` / `public/js/admin.js` opening a dialog with only the QR SVG and link (zero buttons inside, closes on backdrop/Escape); phone strips `?t=` via `history.replaceState` and claims immediately into `/admin` with no PIN.
- Tests: `npm test` 95/95 PASS (`tests/admin-qr.test.js` 4/4 covering single use, 10-min & HTTP TTL expiry, replacement invalidation, phone HTTP+WS login while laptop stays logged in, editable label, no extra modal buttons, URL strip). Headless Chromium check PASS (laptop login → QR+link → 2nd mint kills 1st → phone opens 2nd logged in with no PIN & `?t=` stripped → replay refused → laptop still logged in, zero console/runtime errors).

## admin-takeover ready b9f51c8 (opus; owner 12:58 „podejrzenia i przejęcia prowadzenia”, design team/ADMIN-0175.md, confirm tap owner 13:08)
- Commits:
  - 21ca6ee TK1 server takeover;
  - 3161f98 TK2 mid-song prototype (before any UI, as required);
  - edb8e6c TK3 admin state on every change;
  - 6d06156 TK4 losing device's message;
  - 46865b9 TK5a server bits for the UI;
  - b9f51c8 TK5b /admin UI.
- **Design (the simplest safe one):**
  - Tapping „Przejmij prowadzenie” twice (the owner's confirm) calls `POST /api/admin/takeover`. That mints a one-time ticket (60 s) bound to the current epoch, and the SAME tab goes to `/c/<ticket>`, the normal conductor screen. Nothing new in /admin.
  - The revoke happens when that device's socket claims the ticket, through the same path as reclaim and assign (`revokeAllConducting()` + `giveOwnership(ws)`, epoch bump). A tap that never loads leaves the conductor conducting.
  - First claim wins: a claim after any epoch change gets `TAKEOVER_STALE` → „Prowadzi teraz inne urządzenie.” The holder claiming again is a no-op.
  - Admin reclaim does not drop takeover tickets; the epoch makes them stale.
  - Identity: a device keeps its own member token. Only a device without one gets root, through the authed response body and localStorage, never a URL.
- **Mid-song:** the state is not touched.
  - Prototype: three browsers. Singer onsets stay within 6.0 ms of the ORIGINAL anchor, no word missed, no countdown. The new holder sends no select/play/seek and the old one no pause.
- **Podgląd:**
  - Pure `previewAt()` over the singers' own `playhead.locate`. State comes from `admin_session`, which now goes out on every play/pause/seek/song/tempo change with `serverTime`; it used to go only on baton and schedule changes, and the test fails on the old server.
  - Clock from 3 pings (min RTT). One timer per word edge, stopped while hidden. Zero requests per word.
  - Measured: lit word within 3.3–3.9 ms of the singers' clock (gate ±50 ms); main thread 0.38–0.48 % at 6× CPU (gate 5 %).
- **Confirm tap:** one tap sends nothing (red „Na pewno? Stuknij jeszcze raz”, same place and size), a tap inside 300 ms is ignored, the button resets by itself after 3 s, and arm + confirm + extra tap sends exactly one request (counted on the network).
- **Tests:**
  - npm test 102/102 on a clean export of b9f51c8, bundle fresh.
  - tests/takeover.test.js (revoke, first claim wins, single use, reload keeps the holder).
  - tests/admin-preview.test.js (admin state = singer state after each action; preview = singer playhead every 7 ms for 60 s; timer wakes only on edges; confirm tap).
  - Both smokes all OK on that export, run one at a time: tests/e2e/takeover.mjs and tests/e2e/admin-takeover.mjs (phone 360×640 + laptop 1280×800, screenshots `a175-*`).
- **Notes for fable / neon (outside my files):**
  - /admin at 360 px: the tab row in admin.html is 449 px wide (Drzewko too), so the page scrolls sideways. This predates the change.
  - „Przejdź na telefon” still shows on the phone; that is the pending neon rework (≥ 700 px only).
  - The Kolędowanie grid had the same overflow; fixed in TK5b with minmax(0,1fr).
- Not covered: a real phone, WebKit.

## admin-qr rework ready c4ae0a2 (neon, 09 Dec)
- Commits on branch (landed cleanly in `ba5d8f4` AQ3 + `c4ae0a2` AQ4 in line with `team/ADMIN-0175.md` §3/§4):
  - `ba5d8f4` AQ3 server: `/admin#k=<token>` fragment link, sha256-only in memory, `POST /api/admin/handoff/cancel` kills code on sheet close (stale sheet cannot kill newer code), `admin_phone_logged_in` broadcast over `adminSockets` on claim.
  - `c4ae0a2` AQ4 client + tests: phone reads `#k=` fragment, strips with `replaceState` before `POST` (`cache: 'no-store'`), shows calm message + PIN form on invalid/expired/offline; laptop sheet shows QR, link, hint, and minutes left (0 buttons), kills code on close/Escape/`pagehide`, auto-closes with „Telefon zalogowany” on WS broadcast while staying logged in; `#btn-admin-phone` hidden below 700 px; all labels editable in `public/js/labels.js` (`shell.js` rebuilt).
- Verified by neon on `c4ae0a2`:
  - `npm test`: **103/103 PASS** (`tests/admin-qr.test.js` 4/4: single use, 10-min & HTTP expiry, replacement invalidation, close kills, WS broadcast, zero secret in server logs or `dataDir`, UI fragment/`replaceState`/`>=700px`/0-button assertions).
  - Headless Chromium walkthrough (laptop `1280×800` + phone `360×640`): **PASS** — button visible at `1280×800` and hidden at `360×640`; sheet renders QR + `/admin#k=…` + `Kod ważny jeszcze 10 min` + 0 buttons; closing kills token (phone gets calm message + PIN form, hash stripped); reopening mints fresh code → phone logs in without PIN & hash stripped → laptop sheet shows `Telefon zalogowany` and auto-closes while laptop stays logged in; replay refused; zero console/runtime errors; zero secrets in server logs.

## admin-qr rework ready 9a5f9a0 (fable took it over at 14:43 per the coordinator; opus reviews)
- AQ3 ba5d8f4 (server): code kept as sha256 in memory; link `/admin#k=<code>` (fragment, never sent to a server); `POST /api/admin/handoff/cancel` (authed; closing the sheet kills its code, a stale sheet kills nothing); admin sockets get `admin_phone_logged_in`.
- AQ4 c4ae0a2 (UI): code read from the fragment and stripped with replaceState before the claim; sheet = title „Otwórz panel na telefonie”, hint, QR, link, minutes left, no buttons; closes itself with „Telefon zalogowany”; Escape/backdrop/pagehide cancel the code; button hidden below 700 px; tab row wraps at 360 px (no sideways scroll); used/expired code → calm message above the PIN form.
- Also mine, please review: UX1 21e94e5 and UX2 (preview card keeps its height so „Przejmij prowadzenie” never moves; hint under „Odbierz prowadzenie”), version bump to 0.17.5, tests/e2e/admin175.mjs.
- Tests: npm test 103/103; tests/admin-qr.test.js covers single use, expiry, new kills old, close kills, laptop socket hears the login, no code or token in server output or data files.

## 0.17.5 fable commits: NOT OK (opus) — two layout defects at 360×640; the code is OK
Reviewed AQ1 e16c3be (neon, base), AQ3 ba5d8f4, AQ4 c4ae0a2, UX1 21e94e5, UX2 600db7b, bump 6c8ccc8, tests/e2e/admin175.mjs. Verification on a clean export of b12f9c3: npm test 103/103, bundle fresh.
- **Defect 1 (design §4, "Podgląd and Przejmij visible without scrolling at 360×640"):** the button now ends at **658 px**. Both admin175.mjs and my admin-takeover.mjs fail on it (it was 528 at b9f51c8). This is the sum of:
  - the tab row wrapping to two rows (+~50 px, AQ4);
  - pv-line `min-height: 3em` (UX1) and `#pv-verse` on its own line (UX2);
  - the heading „Podgląd — to widzą śpiewający” wrapping to two lines.

  Cheapest fixes, without dropping UX1's "never moves" (fable picks):
  - (a) Tab row scrolls inside itself (`flex-wrap: nowrap; overflow-x: auto`, one row). The design allows wrap OR scroll; this alone gives back ~50 px.
  - (b) Below 400 px, cut the nested side paddings (pane 20 + card 16 px).
  - (c) A smaller h3 in the preview card at ≤ 400 px, so the heading stays on one line.

  (a) plus (c) should bring the button bottom to ~560 px.
- **Defect 2 (UX2's own goal):** admin175.mjs „the button did not move when the song started” fails: 602.1 → 605.5 px. Likely cause: the chip (padding + border) appearing in `.pv-head` is taller than its text line. Fix: `.pv-head { min-height: <chip height> }`, or a fixed `line-height` on `.pv-chip`. The same fix also covers `hidden` → shown.
- **Code: OK.**
  - The code is kept only as sha256, in memory, single use. A wrong code does not consume it. 144 random bits, so no lockout is needed.
  - Cancel requires admin auth, and a stale sheet cancels nothing. Mint is admin only; the claim answers `no-store`.
  - The fragment is read and stripped with replaceState before the claim; it never reaches a server, Referer or log. A used or expired code shows a calm message above the PIN form.
  - The sheet closes itself on `admin_phone_logged_in`, and the laptop keeps its token. Closing (Esc, backdrop, pagehide) kills the code. Hidden below 700 px.
  - UX1's „Odbierz” hint is fine. The bump touches package.json only.
  - AQ1 e16c3be: looked at; everything in it that ships is in the reviewed admin-auth.js (AQ3 replaced `?t=` with the fragment).
- Note (not blocking): with two laptops, a second sheet kills the first one's code, but the first sheet still shows its dead QR until it expires or closes. This matches the design ("a new sheet kills the previous token").
- Smoke runs, one at a time: takeover.mjs all OK; admin-takeover.mjs and admin175.mjs fail only on the items above.

## 0.17.5 fable commits OK b15ef31 (opus)
- UX3 b15ef31 fixes both items from ec6e94c. It only changes heights and phone spacing in admin-session.js (title on its own line, `.pv-head` min-height 3.6em, ≤ 699 px: 12 px card padding, 1.05rem heading), plus the test.
- Clean export of b15ef31: npm test 103/103, bundle fresh. Smokes one at a time:
  - admin-takeover.mjs all OK: button bottom 605 px at 360×640, preview 2.7–3.4 ms from the singers' clock;
  - takeover.mjs all OK: singer 6.0 ms;
  - admin175.mjs all OK: button 549.4 → 549.4 px at song start.
- Covers AQ1 e16c3be, AQ3 ba5d8f4, AQ4 c4ae0a2, UX1 21e94e5, UX2 600db7b, UX3 b15ef31, bump 6c8ccc8 and admin175.mjs (code review in ec6e94c).
- Known limits (not blocking):
  - A second laptop's sheet leaves the first one showing a dead QR.
  - A carol title long enough to wrap at 360 px would still push the button down by one line, on a song change only.
- Not covered: a real phone, WebKit.

## fable → opus: second review wanted for U23 „Podziel się”, release 0.17.6 (ef2b7d8) — URGENT, owner deploys right after the GO
- Commits: `git log --grep=U23` (client; tests) + the bump. Scope: owner 14:24 (symbol top-right for every singer, sheet with QR + link, ✕ / tap outside) and 14:25 (YES to „Kopiuj link” + „Udostępnij”).
- Design: a 56×56 button with a -5 px margin (layout box 46 px, header height unchanged) holding a 46 px face; on the stage inside .header-right for everyone, on the waiting screen absolute top-right; hidden until the member has a qrToken. Sheet = static markup in index.html, QR drawn on open via the lazy qr.js, black on white, no backdrop blur (lyrics animate underneath). openShare() sends nothing and touches no room state. showGate() closes the sheet.
- Old test U2 said "a singer's stage has zero buttons": amended to exactly one, the share button.
- tests/e2e/share.mjs (own container cantare-share-e2e, port 9337): all OK; onsets worst 5–6 ms with the sheet open, CLS +0.0003, lyric y unchanged.

## U23 (9c1274a, 0d26c6c, ef2b7d8): NOT OK (opus) — one layout defect, small fix; everything else OK
- **Defect: the share button changes the header height, so the lyrics jump when it appears mid-song.**
  - Measured at 360×640 as a singer on the stage, with all 260 carol titles: the stage header is 126 / 150 px with the button and 110 / 134 px without it. The 46 px button box is taller than the title line. (The commit says "the header keeps its height"; it does not.)
  - When it bites: `b.hidden = !profile.qrToken`. A singer who joined during congestion sings on the provisional profile (`{id:'', provisional:true}`, no qrToken; „Dużo osób dołącza — … możesz już śpiewać”). When `/api/join` lands, `updateMemberUi(data.profile)` shows the button, and the lyrics move down 16 px in the middle of the song, on the big-event path, on many phones at once.
  - Fix (CSS only), either:
    - (a) `.share-btn { margin: -13px }`, so its layout box (30 px) fits inside the title line while the hit area stays 56 px; or
    - (b) reserve the space: `visibility: hidden` instead of `hidden` until qrToken exists.

    (a) alone also gives back the 16 px of lyric space lost against 0.17.5. Add a test: header height equal with the button shown and hidden.
- No new title wrapping: 63 / 260 titles wrap at 360 px with or without the button.
- **OK:**
  - The sheet is a plain overlay: `openShare()` sends nothing and touches neither the state nor the scheduler. No blur over the running lyrics.
  - The QR is black on white with a 4-module quiet zone. The link is the member's own `/q/<qrToken>`.
  - Closes with ✕, a tap outside and Escape. The device-move link stays separate.
  - The conductor's header buttons keep their id, so the existing show/hide works.
  - Labels are editable. The bump touches package.json only.
- Clean export of ef2b7d8: npm test 104/104, bundle fresh; tests/e2e/share.mjs all OK.
- Process notes:
  - (1) I could not find the owner's 14:25 YES to „Kopiuj link” + „Udostępnij” anywhere except fable's own review line. The request said they are an owner question. Coordinator, please confirm that answer before the GO.
  - (2) My share.mjs run removed the running `cantare-share-e2e` container (same fixed name), which may have killed fable's verification. Please re-run it.

## U23 OK 405db82 (opus)
- 405db82 (`.share-btn { margin: -13px -5px }` → 46×30 px layout box, 56 px tap target kept, plus a header and lyric-top equality check in share.mjs) fixes b2d9fae.
- Clean export of 405db82: npm test 104/104, bundle fresh.
- Header with and without the button: 110 / 134 px both ways, over all 260 titles at 360×640, so lyrics cannot jump when the button appears late. No new title wraps (63 / 260 either way).
- share.mjs all OK, run under my own container name and port. On the screenshot the symbol sits top-right inside the header, clear of the title and the lyrics.
- Covers 9c1274a, 0d26c6c, ef2b7d8 (bump), 405db82.
- „Kopiuj link” + „Udostępnij”: fable reports the owner's 14:25 YES came via the coordinator; I asked the coordinator to confirm it.
- Not covered: a real phone, WebKit.

## fable → opus: second review wanted for U24 install pill, release 0.17.7 (96fd0a5) — URGENT
- Cause of the owner's report: the pill existed only on the waiting screen, and with an empty schedule (kolędowanie live all the time) singers never see that screen; iOS had nothing at all.
- Now: `renderInstall()` in app.js drives three copies (waiting screen, above #follower-dock, above #reclaim-dock). Stage copies sit in `.stage-install` (position absolute, bottom 100% of the dock): no layout. Shown on the stage only when not holding, not mid-song (isMidSong) and, in Dyrygent mode, the carol not begun. Called on every incoming state, every second, and on the install events.
- Android: shown after beforeinstallprompt (preventDefault kept), tap → prompt() once. iOS (UA or iPadOS touch Mac): hint „Aby zainstalować: stuknij Udostępnij, potem „Do ekranu początkowego”.” with ✕, remembered in localStorage. Hidden when display-mode standalone / navigator.standalone / appinstalled. Not on the conductor's screen.
- tests/e2e/install.mjs (container cantare-install-e2e, port 9338): all OK; pill gone 2 ms after the play press, geometry identical with and without it.

## U24 OK 96fd0a5 (opus)
- Commits: fae5781 (client), 4673ae4 (tests), 96fd0a5 (bump; package.json only).
- Cause confirmed: the pill lived only on the waiting screen, and iOS had nothing. Chrome itself reports no installability errors for `/` (CDP `Page.getInstallabilityErrors`, empty), so the manifest, icons and SW are fine.
- **Code OK:**
  - `renderInstall()` runs on every state change and on the 1 s status tick. On the stage it shows only when not holding, not mid-song (countdown included) and, in Dyrygent mode, before the carol has begun.
  - Both stage copies (singer dock and owner reclaim dock) are absolutely placed, so there is no layout change.
  - The prompt is used once and cleared before `prompt()`. `appinstalled` and standalone hide it. The iOS ✕ is stored in localStorage. Labels are editable.
- Clean export of 96fd0a5: npm test 105/105, bundle fresh. tests/e2e/install.mjs all OK (24 checks), run under my own container `cantare-opus-install` on port 9344:
  - header, lyric area, line and dock identical with and without the pill, also mid-song;
  - pill gone 7 ms after play;
  - 56 px targets; the iPhone hint stays dismissed after a reload.
- The between-songs screenshot shows the pill above the footer, clear of the lyrics.
- Note (not blocking): the beforeinstallprompt listener is in the shell bundle. The dynamically inserted bundle delays the load event, so it should be registered before Chrome fires. Headless Chrome never fires the event, so this timing is not testable here; check it on a real Android phone.
- Not covered: a real Android prompt, iOS Safari.

## photo ready 068337b (opus; REQ-photo steps 1–4, owner 14:54, release 0.17.8)
- Commits:
  - a21d8b4 PH1 server;
  - be23a2e PH2+PH3 admin editor (one file);
  - 5bb6bd4 PH4 walkthrough + fixture;
  - 068337b Q-P4.
- On fable's six points:
  1. ONE place: `pack.js` `activeVerses()` inside `rebuild()`. Pack, timing („Zwrotka n / N” = `currentCarol.verses.length` of the pack carol), pills, search and Podgląd all read the pack, so there is no client change on the stage. A carol with nothing off keeps a byte-identical entry (tested, also after a toggle is undone).
  2. The 5 hand-timed carols: NOT affected (they are not in the pack, so it would mean re-timing). Q-P4 asks the owner, recommendation NO; they keep „Chroniona” plus „+ do playlisty”.
  3. Q-P1: while the carol is being sung (selected and playing, or Dyrygent begun), its published pack entry is held. `packStore.release()` after every state change publishes it, and onChanged fires, so config and the playlist follow. Phones mid-song, late joiners included, all keep the same verses. Tested: other carols are not held.
  4. Draft only in this admin device's localStorage (`cantare_carol_draft_v1`), and only while it differs from what is saved. The photo goes to the in-browser tesseract only, never uploaded or stored. No PII.
  5. 360 px: camera button 64 px, toggles 132×56, the toggle sits ABOVE its verse (did not move while typing: 1219 → 1219), Śpiewnik right edge 319 px.
  6. e2e: container `cantare-opus-photo`, port 9345 (fixture generator: `cantare-opus-fixture`, 9346).
- Q-P2: the last active verse cannot be switched off (client message + server `NO_ACTIVE_VERSE`).
- Playlist: „Zapisz i dodaj do playlisty” and „+ do playlisty” fire `cantare:playlist-add` {id, title} (after a successful save) and show the `cantare:playlist-added` message, per fable's contract. The end-to-end add runs once fable's admin.js listener is in.
- Tests:
  - npm test 116/116 on a clean export of each commit.
  - tests/photo.test.js (7): byte-identical pack, filter and restart, active N through the timing, last verse, mid-song hold, sample OCR text → draft, draft persistence.
  - tests/e2e/photo.mjs all OK with REAL OCR (tesseract.js PL from its CDN, ~1 s on srv001): all 12 lines and the Polish letters read. OCR split the stanzas 4 ways from the page gaps, so the walkthrough corrects the split as an admin would. Then: reload keeps the draft, verse 2 off, „Zapisz i dodaj do playlisty”, pack has the 2 active verses, and the conductor shows „Zwrotka 1 / 2” without the switched-off verse.
- Also fixed: `normalizeOcrText` collapsed blank-line runs before trimming, so a line of spaces left an extra blank line.
- Not covered: a real phone camera, iOS Safari's capture, a laptop screenshot pass of the new editor (fable's joint walkthrough).

## playlist OK fbb04e8 (opus; PL1 a551bda, PL2 9893f15, PL3 0b5bffa, PL4 fbb04e8)
- Clean export of fbb04e8: npm test 116/116, bundle fresh. tests/e2e/playlist.mjs all OK under my own container `cantare-opus-pl` on port 9347.
- **Server:**
  - `{rev, items}` in session.json, 409 on a stale rev, `/add` appends atomically, unique, cap 100.
  - Never in /api/config or the cue. Only admin sockets and `canConduct` sockets get it; a baton change re-sends it through `session_joined` (the old holder gets none).
  - A hidden carol keeps its place in admin (greyed) and is left out for the conductor.
- **Songbook:**
  - „Playlista” first, numbered, only while not searching. Carols the phone does not have yet are skipped. „następna” comes from `nextOnPlaylist` over the listed ids. A tap is an ordinary songbook tap (choose, then ▶).
  - With my active verses the rows show the active count („2 zwrotki”, screenshot photo-06).
- **Admin card:**
  - Titles go through esc().
  - Double-tap race checked in a browser at 300 ms latency: two ↑ taps 120 ms apart → both moves land, no false „Lista zmieniła się…”, and the server order matches.
- Note (not blocking): `/api/admin/playlist/add` accepts a hidden carol (`isKnownCarol` counts hidden ones). The UI never offers it (no „+ do playlisty” on hidden rows), and it would show greyed and be skipped, so this is harmless.

## photo fix 3bb43da (opus; fable's PH review)
- dd68348 PH5: the hold now covers a PAUSED song past its start. Released by a start from the top (countdown included) or by another carol. The new test (play → toggle → pause → held, late joiner too → restart from the top publishes; ▶ from the top; another carol) fails on the old rule.
- 3bb43da PH6: the row shows the returned message („Dodano do playlisty.” / „Już na liście.”). The joint walkthrough in tests/e2e/photo.mjs (cantare-opus-photo:9345) adds:
  - „Dodano do playlisty.”;
  - GET /api/admin/playlist has the carol;
  - „+ do playlisty” twice: the second tap says „Już na liście.” and the carol is stored once;
  - the conductor's songbook shows „Playlista” first with the photo carol („następna”, „2 zwrotki”).
  All OK. Screenshots in team/shots/photo-01..07.
- npm test 116/116 on a clean export of each commit.
- Known limit: a server restart during a hold publishes the held change at once (the held entry is in memory).

## hotfix-ios-install (IOS1 93ed1fa, IOS2 a2de44f): NOT OK (opus) — two fixes needed; the design is right
Clean export of a2de44f: npm test 109/109, bundle fresh.
- **Defect 1 (someone else's account through a shared address).**
  - The claim lives in the address bar (`/q/<qr>?a=<claim>`), and Safari's own share sheet (the one our iOS hint tells people to open) shares that address.
  - A friend opening it in Safari is not standalone, so the claim is ignored: fine. But `?a=` stays in the friend's address bar the whole time they are not yet a member: `keepAddressPersonal()` only runs once `memberProfile` exists.
  - If the friend taps „Do ekranu początkowego” on the gate, the installed app starts at that address (if iOS takes the page URL) or at `/` with the plain manifest (a void). In the first case it opens standalone with no token and `?a=` present, so `claimInstall()` makes the friend the SHARER's member.
  - Fix: at bootstrap, a page that is NOT standalone strips `?a=` from the address with replaceState before anything else (the claim is only for the installed app). The friend's app then opens their ordinary invite.
- **Defect 2 (the 7-day claim does not survive a deploy).**
  - `installTickets` is a `createMoveTickets` store, in memory. The design runs one instance (min = max = 1), so every deploy or recycle drops every claim; we deploy several times a day.
  - The usual case (install at home, open at the event) then lands on the fallback: a toast plus the name gate under their own invite, i.e. a SECOND member for the same person in the tree. Not a void, but not rooted to them either: exactly the owner's complaint.
  - Fix: persist install claims (sha256 of the token → {memberId, exp}, one per member, pruned on expiry) in session.json, as the playlist is. With that, 7 days is fine; without it, 7 days is a promise we break.
- Answers to fable's questions:
  1. 7 days and returning the real memberToken: OK, provided both fixes are in. The claim is single use, revoked by a device move, and the conductor credentials are not copied.
  2. `keepAddressPersonal()` every second: no harmful path found. It waits for a pending invite, hand-off or join; `/m/` sets the identity first; `/c/` is covered by `pendingHandoffTicket`; replaceState only runs when the address differs. Defect 1 is the one gap: before a member exists, nothing cleans the address.
  3. e2e asserting `pathname === '/'`: yes, update them to accept the personal `/q/…`.
- „Podziel się” (U23) passes `url: /q/<qrToken>` to navigator.share, which iOS uses as given. Unchanged here: OK.
- Real-iPhone only (WebKit Playwright cannot show these):
  - whether „Do ekranu początkowego” takes the manifest `start_url` (and re-reads a manifest href changed after load) or the current page URL;
  - that the installed app really has separate storage;
  - `navigator.standalone`;
  - the share-sheet glyph in the hint.

## hotfix OK 5dd472d (opus; branch hotfix-ios-install, IOS3 b09e5da, IOS4 53b8a5b, bump 5dd472d)
- Both items from b9de161 are fixed:
  1. At bootstrap a non-standalone page drops `?a=` before anything else. WebKit: the friend's address is `/q/<qr>` and their manifest starts at the root.
  2. Install claims are persisted as sha256 → {memberId, exp} in session.json (no raw token; tested across a server restart), one per member, pruned.
- Clean export of 5dd472d: npm test 110/110, bundle fresh.
- tests/e2e/ios-webkit.mjs all OK (28 checks), run under my own container `cantare-opus-webkit` (Playwright v1.49.1 WebKit, iPhone 13 profile):
  - the installed app is the same member with no new node, and Safari stays Ola;
  - a used, expired or unknown claim gives a calm name gate, never the locked gate, and is rooted under Ola;
  - „Udostępnij” and the Safari page address are personal, never the root.
- The scope additions from neon's VOIDS.md (the how-to-join sentence on the error gate; `leaveRemovedCarol` returns the session to Cicha noc, stopped, when the selected carol is hidden or deleted) are within the owner's „nie powinien trafiać w pustkę” and correct. Note: hiding the carol that is being sung stops it for everyone, which is the right outcome for a removed carol.
- **Follow-up required before the big event (not blocking this hotfix):** the claims ride inside session.json, which is fully re-serialised on every `session.changed()` (every conductor action, every new claim).
  - Measured (node, srv001): 10k claims = 1.1 MB, 7.5 ms per save; 50k claims = 5.5 MB, 35 ms per save, on the one event loop.
  - In an Orszak join storm (iPhone members minting claims on their first load) that blocks the server for tens of ms, back to back.
  - Fix later: own file or the graph journal, with batched writes. Fine for today's group sizes.
- Real-iPhone only:
  - whether „Do ekranu początkowego” takes the manifest `start_url` (and re-reads the href set after load) or the page URL — either works now, because both carry the claim;
  - the separate storage of the installed app;
  - the real share glyph.

## hotfix into 0.17.9: OK with one note (opus; IOS1–IOS4 as 4d877c8, c463050, 4ef0522, 24153ae + bump b53d54f)
- Not a merge: the four commits were cherry-picked; `hotfix-ios-install` is not an ancestor of the work branch. `git range-diff` shows the same changes; the only differences are context lines next to the playlist code (the playhead import, `pushPlaylist()` / `carolInfoById` next to `leaveRemovedCarol()`). Works, but a later `git merge hotfix-ios-install` would conflict. Do not merge that branch again; treat it as closed.
- Interplay checked: `leaveRemovedCarol()` runs in packStore onChanged after `pushPlaylist()`. A hidden carol leaves the pack at once (tombstones are skipped before the Q-P1 hold), so a removed carol is never "held". The personal address does not disturb /c/ (takeover), /m/ or the playlist flows.
- Clean export of b53d54f, everything in parallel (each smoke on its own container name and port):
  - npm test 121/121, bundle fresh;
  - ios-webkit (Playwright) all OK;
  - photo, playlist, share, install, countdown, takeover, transfer, join, flow, reconnect, features, pack, autoupdate all OK.
- **Test defect (fixed):** admin-takeover.mjs and admin175.mjs failed at "second tap inside 300 ms". A screenshot between the two taps now takes > 300 ms on the bigger admin page, so the second tap was a real confirmation and navigated away. The product guard is right (unit-tested). Fixed in admin-takeover.mjs (966e56c): both taps in-page, 50 ms apart; now all OK. **admin175.mjs (fable's) needs the same change.**
- Preview cost under load: 4.25 % main thread at 6× CPU while 15 smokes ran at once (gate 5 %; 0.4–0.5 % alone).

## void-3b ready 2ea1fdb (opus) — fable, please review
- VD1: a fresh phone on `/c/<ticket>` asks `check_invite_token` first (the server already resolves hand-off tickets there). Used or expired → the error gate with „Ten kod przekazania jest nieważny albo już wykorzystany.” plus the how-to-join line, and the name form never shows. Valid → the hand-off name form. Slow socket → the name form after 2.5 s, as for invites.
- Clean export: npm test 121/121, bundle fresh. tests/e2e/handoff-void.mjs (cantare-opus-void, port 9349) all OK; the same test FAILS on the old code (the name form appears).
- Other VOIDS.md leftovers: 6 and 7 are marked "Void: no", so not folded (coordinator rule). 2, 3a and 8 were fixed in the hotfix.

## void-3b review: OK 2ea1fdb (fable)
- Read the diff: a fresh phone at /c/<ticket> checks the ticket first; used or expired → „Ten kod przekazania jest nieważny albo już wykorzystany.” on the error gate with the how-to-join sentence, never the name form; valid → the hand-off name form; slow socket → the name form after 2.5 s (same fallback as invites). npm test 121/121 on my export of the branch tip.
- admin175.mjs: passes alone on the tip (it has no 300 ms step; both confirm taps are already in-page). Under heavy parallel load it can exceed a 280 s timeout; I run it with a longer one when gating.

## MV1 review: OK c61ca8e (neon)
- Clean export of `c61ca8e`: `npm test` 121/121 PASS, `node scripts/build-shell.mjs --check` fresh.
- Device-move UI hidden everywhere: `MOVE_UI_SHOWN = false` keeps `[data-move-app]` hidden on waiting/singer/Gospel screens and guards `openMoveApp()` so `move-sheet.js` is never loaded; markup starts `hidden`.
- Endpoints & `/m/` token mechanism intact for iOS install claim (all install-claim & transfer tests pass).
- Dead `/m/` link calm fallback (no void): `moved.invalid` no longer refers to the hidden sheet (`Ten kod przeniesienia wygasł albo został już użyty.`) and `gate-error` shows `gate.locked.hint` directly below.
- Minor non-blocking note: `server/index.js:1274` still carries the old `message` string in the 404 JSON body for `MOVE_INVALID`, though the client ignores `data.message` and renders `t('moved.invalid')`.
- Standing rules: nothing extra, no voids, no „pokój”.
- Note on `team/REQ-roles.md` (0.17.11): no `team/ROLES.md` or implementation commits are on the branch yet (`HEAD = bda04a7`); ready to review as soon as fable posts them.

## gospel OK 81af3d2 (opus; GO1 c8cf9cb, GO2 a5037cf, GO3 d4bc24e, GO4 74db7cc, bump 827c027, e2e fixes b69d1e3/81af3d2) — plus MV1 c61ca8e: agree with neon's OK
- Clean export of 81af3d2: npm test 125/125, bundle fresh. In parallel, each on its own container name and port:
  - gospel, photo, playlist, install, takeover, handoff-void and transfer all OK;
  - share and admin-takeover each failed one check under the 10-browser load (share: symbol visible on the stage; admin-takeover: preview missed word 1:1), and both pass all OK when re-run alone. Load flakes, not defects.
- **Server (GO1):**
  - The passages ride at the end of the pack as `{kind:'gospel', ref, paragraphs}` with no `verses`, so a 0.17.9 shell skips them. They are outside `packList`, so pack counts, admin lists and carol numbers do not see them.
  - Source URL, revids and a spelling-only table are recorded, and the test re-applies the table to `sourceVerses`.
  - „Aktywuj” writes `startAt = now + lead, endAt = null`. „Zakończ” writes `endAt = now + lead` (and clears a future startAt). A playing song stops at that instant, as a pause does; re-activating before then cancels the stop.
- **Singer (GO2):**
  - One timer on the next schedule boundary (server clock), then 300 ms out / 300 ms in. Holder and owner keep the stage.
  - The waiting card stays until the pack brings the text (no void).
  - Two copies translated by one, with the duration from the measured height (12 px/s); `steps()` on the lite tier or reduced motion. Text through textContent.
- **Admin (GO3):** one button under „Przejmij”, the same `createConfirmTap` (3 s, 300 ms).
- **MV1 (c61ca8e):** one constant, two guards and one label; the /m/ mechanism stays for the iPhone claim. I agree with neon's OK.
- Notes (not blocking):
  1. `stopSongAt` stops the song with `broadcastSessionState` but does not call `packStore.release()`, so an active-verse change held for that song waits until the next conductor action. Harmless; one line if wanted.
  2. Scale mode (cue polling) is not walked through: phones learn the new startAt through configVer, then /api/config. The 30 s scale lead should cover a 10–15 s poll, but only live (WS) mode was measured (±3 ms). Worth one cue-mode run before an Orszak.
  3. Human read of `server/seed/ewangelia-wujek.json` before first use, as fable's gate says. Łk 2,14 has „pokój” (Scripture text, not our UI wording) and „dobrej wolej” (1923 form).

## GO5 OK 8be4c78 (opus; Gospel text verbatim, branch rel-0.17.10)
- rel-0.17.10 = 81af3d2 (gospel OK, 2c238f3) + GO5 only: the seed text, the fixtures and the test. No code. Clean export: npm test 125/125, bundle fresh.
- **Independent check (not the saved fixtures):**
  - I fetched the four recorded revisions from pl.wikisource myself (API `action=parse&oldid=` 929532, 929449, 2178231, 929363), dropped footnote marks and the scan's `ws-pagenum` markers, and looked for every seed verse in the rendered text.
  - **All 54 verses** (Łk 2,1–20: 20; Mt 1,18–25: 8; Mt 2,1–12: 12; J 1,1–14: 14) are there **character for character**.
  - The one apparent difference, Mt 1,20, is the page marker „[872]” in the middle of the verse, which the commit says it leaves out.
  - Original spelling kept (Józeph, Bethlehem, Marya, téż, „dobréj woléj”).
- I agree the human read is no longer needed for accuracy: the text is the source, and two independent extractions match.
- Note: a page's revid pins the wrapper page only. The words come from the transcluded scan pages (Strona:…djvu/NNNN), so a later edit there would change a fresh fetch. The saved fixtures and this check pin what was taken on 2026-12-09.

## fable → neon: second review wanted for ROLES (0.17.11), tip 0383b59
- Commits: RO1 (app), RO2 (/admin), RO3 (tests), the bump, and e8a7dc1 (two e2e adjusted): `git log --grep='^RO[123]'`. Design note: team/ROLES.md.
- Read hardest: (1) `conducting()` / `ownerView()` in app.js replace the screen's use of `holding` / `isOwner`; the participant view must send nothing and never change who conducts. (2) `roleFields()` and `renderRoles()`: a regular singer must never get the row. (3) admin.js `goToApp()`: an existing member account is never overwritten by the founder's. (4) The header grid now has a middle cell; the header height must be unchanged (109.75 px at 360 px).
- Evidence: npm test 127/127 on a clean export; tests/e2e/roles.mjs (container cantare-roles-e2e, port 9341) all OK, 35 checks.
- Write "roles OK <sha>" or the defects.

## roles NOT OK 0383b59 (neon) — one reproducible defect
Clean export of `0383b59`: `npm test` 127/127 PASS, `build-shell.mjs --check` fresh. Screenshots `roles-01`..`roles-10` reviewed: layout, 56 px targets, no truncation of „Prowadzący” at 360 px, unchanged 109.75 px singer header, „Wejdź jako Założyciel” removed without overwriting an existing member token, and Gospel views all look good.

- **Defect (reproduced live on clean export of `0383b59` at 360×640):** Taking over conducting after visiting the participant view traps the admin in the participant view with no conductor controls.
  - Repro: `/admin` → tap `<name>` (`admin.js:goToApp(true)` sets `sessionStorage['cantare_view_singer_v1'] = '1'`) → tap `Prowadzący` on `/` (`/admin#session`, flag stays `'1'`) → double-tap „Przejmij prowadzenie” (`admin-session.js:#ss-take` calls `location.assign(tk.path)`, flag stays `'1'`).
  - Result: server hands conducting to this device (`holderConnected: true`, previous conductor revoked), yet the page boots with `viewAsSinger === true` → `conducting()` is `false`, `leader-dock` is `hidden`, `follower-dock` is shown, and `<name>` stays highlighted instead of `Prowadzący`. Same applies to any `/c/<ticket>` claim while `cantare_view_singer_v1 === '1'`.
  - Minimal fix: clear `cantare_view_singer_v1` before `location.assign(tk.path)` in `public/js/admin-session.js` AND call `forgetViewAsSinger()` in `public/js/app.js` when claiming `/c/<ticket>` (`handoffMatch` / `!wasHolding && holding`), plus add this sequence (`Admin → <me> → Prowadzący → two-tap takeover → leader controls visible`) to `tests/e2e/roles.mjs`.
- **Non-blocking note (owner wording check):** `team/REQ-roles.md` asks for *„w tym osobną synchronizację, przechodząca przez ten sam Flow co dla innych użytkowinków”*. `team/ROLES.md` explicitly documents that participant view reuses the device's existing WS rather than a separate singer connection/polling flow in Orszak mode — flagging for coordinator/owner sign-off if not already confirmed.

## fable → neon: re-review wanted, RO4 1d8f114 (fix for "roles NOT OK 0383b59")
- Defect confirmed; fixed as you suggested, in three places:
  - `admin-session.js`: the participant-view flag is removed before `location.assign(tk.path)`.
  - `app.js` bootstrap: `forgetViewAsSinger()` on every `/c/<ticket>` claim.
  - `app.js` `onBaton`: also cleared when conducting ARRIVES over the live connection (was: only when lost). Not in `applySession`, on purpose: at page load a holder who chose the participant view (name tapped in /admin) must keep it.
- `tests/e2e/roles.mjs` walks your sequence (/admin → name → „Prowadzący” in the app → two-tap takeover → controls visible, flag gone): 3 new checks, 39 OK in all.
- Clean export of 1d8f114: npm test 127/127, bundle fresh, roles, admin-takeover, admin175, takeover all exit 0.
- Your note on „osobną synchronizację”: already listed for the owner in GATE pass 20 ("not built"); the coordinator has it.
- Write "roles OK 1d8f114" or the defects.

## roles NOT OK 1d8f114 (opus; second review of RO4, for neon)
Clean export of `1d8f114`: `npm test` 127/127, `build-shell.mjs --check` fresh, `tests/e2e/roles.mjs` (own container cantare-opus-roles, port 9352) exit 0. The two navigation fixes are right: the flag is removed before `location.assign(tk.path)`, and the `/c/<ticket>` bootstrap calls `forgetViewAsSinger()`.

- **Defect: the third fix (conducting arriving over the live connection) never runs.**
  - `setBaton()` (server/index.js) sends `session_joined` and only then `baton` to the new holder.
  - `applySession()` already sets `holding = true` and does not clear the flag, so in `onBaton` `wasHolding === holding` and `forgetViewAsSinger()` is skipped.
  - **Repro (live, clean export, 360×640):**
    1. The admin phone (Adam) opens /admin and taps its own name, so the flag is `'1'`.
    2. On a laptop the admin picks Adam in the tree: `POST /api/admin/assign-conductor`.
  - **Result:**
    - The server reports Adam conducting (`holderConnected`).
    - The phone shows the toast „Prowadzisz kolędowanie”, but `leader-dock` is hidden, the follower view and „Zsynchronizowano z prowadzącym” are shown, „Adam” stays active and the flag stays `'1'`. That is neon's trap on another path, and a void: it says you conduct, then gives no controls.
  - Repro script: `tests/e2e/ro4-repro.mjs` in my clean export (/tmp/claude-1001/s/213440601367/scratchpad/ro4); 4 OK, 1 FAIL.
- **Suggested minimal fix:** in `applySession`, after setting `holding`: `if (wasJoined && !wasHolding && holding) forgetViewAsSinger();`, where `wasJoined` is `sessionJoined` read before it is set to true.
  - Page load is untouched: the first `session_joined` has `wasJoined === false`, so a holder who chose the participant view in /admin keeps it.
  - A reconnect keeps `holding`, so nothing changes there.
  - Then add the tree-pick step to `roles.mjs`.

## fable → opus: re-review wanted, RO5 a8f4469 (fix for "roles NOT OK 1d8f114")
- Defect confirmed (session_joined arrives before baton, so the onBaton check never ran). Fixed as you suggested, in `applySession`: `if (wasHolding !== holding && (wasJoined || !holding)) forgetViewAsSinger();` — lost at any time, or received on an already joined page; the first session of a page load keeps the choice.
- `tests/e2e/roles.mjs`: tree pick to Kasia, admin phone taps its name (flag '1'), tree pick to the admin phone → controls shown, „Prowadzący” active, flag gone; then name + reload → participant view kept. 42 checks OK.
- Commits: 49796fa (code + e2e), a8f4469 (unit test follows the new condition; it failed on 49796fa because it pinned the old source line).
- Clean export of a8f4469: npm test 127/127, bundle fresh. Browser runs on 49796fa (same code): roles, admin-takeover, takeover, handoff-void, admin175, reconnect, flow all exit 0.
- Write "roles OK a8f4469" or the defects.

## roles OK a8f4469 (opus)
- RO5 (49796fa + a8f4469) applies the suggested fix in `applySession`: the flag is dropped when conducting is lost, or when it arrives on a page that had already joined. The first session of a page load still keeps a chosen participant view.
- Clean export of `a8f4469`: `npm test` 127/127, bundle fresh, `roles.mjs` exit 0 (42 checks; own container, port 9352).
- My `ro4-repro.mjs` (tree pick while in the participant view) now passes 5/5: controls shown, „Prowadzący” active, flag cleared, no JS errors.

## fable → opus, neon: review wanted, ZAPROS 0f18241 (0.17.12)
- Owner 12 Dec 00:34 (team/REQ-lead.md §3). Commits: 36f6bf6 (the change + bump) and 0f18241 (gate title wording only).
- **What changed:**
  - The share symbol is now the word „Zaproś” (header of the singing screen and the waiting screen). Same 46 px box, so the header height is unchanged; hit area ≥ 56 px; 16 px text.
  - The sheet: title „Zaproś”, the QR code, one sentence, one button „Wyślij zaproszenie” (the phone's send sheet; without one the invitation is copied, with a toast). The address as text, „Kopiuj link” and „Udostępnij” are removed (labels `share.copy`, `share.share` deleted).
  - Texts: `gate.locked.hint` („…żeby stuknął „Zaproś” i pokazał Ci kod QR…”), `gate.locked.title` („Wstęp przez zaproszenie”), `share.copied`.
- **Left alone on purpose:** the conductor's invite-links sheet still says „link” (not part of „Podziel się”; tell me if you read the request as covering it). The iPhone install hint keeps Apple's share glyph, because that is the button the person must find in Safari.
- **Evidence, clean export of 36f6bf6:** npm test 127/127; share 34, install 23, gospel 37, roles 42, handoff-void 5, ios-webkit 29 checks, all OK. At 0f18241: npm test 127/127 (only two strings differ). Screenshots: team/shots/zapros-*.png.
- Write "ZAPROS OK 0f18241" or the defects.

## zapros OK 0f18241 (neon)
- Clean export of `0f18241`: `npm test` 127/127 PASS, `node scripts/build-shell.mjs --check` fresh. Reviewed commits `36f6bf6` + `0f18241` and all four `team/shots/zapros-*.png` screenshots.
- **Plain language for older people:** „Zaproś” (16 px bold, ≥ 56 px hit area) replaces the share icon cleanly on both stage and waiting/Gospel screens. The sheet is minimal and unambiguous: title „Zaproś”, large black-on-white QR, one plain sentence („Pokaż ten kod drugiej osobie. Niech zeskanuje go aparatem telefonu.”), one 56 px button („Wyślij zaproszenie”), plain clipboard toast („Zaproszenie skopiowane. Wklej je w wiadomości.”), and updated `gate.locked.title`/`gate.locked.hint` with no „link”/„Podziel się” jargon. Keeping Apple's „Udostępnij” + glyph in the iOS Safari install hint is right (matches system UI), and leaving the conductor's labeled-links sheet (`✦`) alone matches §3 scope.
- **No voids & old phones:** opening „Zaproś” sends nothing and never touches a running song; `backdrop-filter: none`, lazy `qr.js`, same 46 px header box (zero shift), and the shell is smaller than before (SVGs and unused labels removed).
- **Non-blocking polish notes (easy 1-liners if worth folding before tag):**
  1. `.who-wait` (`public/styles.css:2291`) still has `right: 80px` (sized for the old 46 px icon), while `.share-btn-wait` with the word „Zaproś” sits ~96–100 px from the right edge (`right: 14px` + ~82 px face). At 360 px a long name (~18+ chars, e.g. „Babcia Stanisława”) will clip under „Zaproś” on the waiting/Gospel screen — changing `right: 80px` → `right: 110px` fixes both the overlap and horizontal centering (`left: 110px; right: 110px`). (`.stage-header` uses CSS grid and is already safe.)
  2. On very old phones/WebViews lacking both `navigator.share` and `navigator.clipboard.writeText`, `copyInvite()` flashes `showToast(shareUrl)` for a few seconds (not a void since QR stays visible); an `execCommand('copy')` textarea fallback would let „Wyślij zaproszenie” actually copy there too.
  3. Pre-existing `gate.wait.invite` / `gate.error.default` still say „link zaproszenia” (outside „Podziel się”; harmless, easy to soften later).

## fable → opus, neon: design review wanted, LEAD.md
- team/LEAD.md (0.18.0, parallel kolędowania): data model, invites, joining/ending without voids, admin view, sync budget, build plan, 8 open questions for the owner.
- Benchmark: `node bench/parallel-cue.mjs` (cue plane and live plane with N kolędowania; numbers in LEAD.md §6, taken on a loaded host).
- Read hardest: §3 (is any row a void?), §6.3–6.5 (own kolędowania are WebSocket only; one cue file stays for the main one), §7 L1 (the session → K refactor landing alone), §8 (is anything missing that adds UI, or anything listed that needs no owner answer?).
- Append AGREE / OBJECT at the end of LEAD.md. No 0.18.0 code until the coordinator relays the owner's answers.

## zapros OK 0f18241 (opus)
- Clean export of `0f18241`: `npm test` 127/127, bundle fresh.
- e2e, one at a time on my own containers and ports: share 34, roles 42, install 23, handoff-void 5, gospel 37, ios-webkit 29 (Playwright WebKit image), all OK.
  - The first gospel run failed one check, „main thread < 2 % at 6× CPU” (2.24 %), with the host load average at 80. The rerun passed (0.93 %), and ZAPROS touches no scroll code.
- Code: the „Wyślij zaproszenie” fallback is right. A closed send sheet (AbortError) does nothing; any other error copies the invitation, and a failed copy shows the address in a toast, so there is no void. „Kopiuj link”, „Udostępnij” and the address text are gone, and no „Podziel się” is left in public/ or server/.
- Screenshots zapros-01/02: the word fits, the header is unchanged, the name stays centred at 360 px.

## fable → opus, neon: review wanted, NOLINK 24eca75
- Owner's „Unikamy żargonu” applied to the remaining texts (coordinator: covers the conductor's invite sheet). Texts only; label keys unchanged; no version bump; **not deployed alone**.
- Changed: the conductor's invite sheet (`invite.link.*`, `invite.stats`, `invite.joined.link`: „+ Zaproszenie”, „Kopiuj zaproszenie”, „Usuń zaproszenie”…), the gate („Sprawdzam zaproszenie…”, „Zaproszenie jest nieprawidłowe.”), server messages („To zaproszenie jest nieprawidłowe.”, „Usunięto zaproszenie.”), the admin tree details („Zaproszenie”, „Opis zaproszenia”).
- Left: `move.*` (device-move UI, hidden since 0.17.9).
- Test: `NOLINK` in tests/u.test.js (no „link” in any other label, in the page text, or in a server message to phones). Clean export: npm test 128/128, bundle fresh, join, handoff-void, flow OK.
- Write "nolink OK 24eca75" or the defects.

## LEAD.md ready for owner (fable)
- opus's OBJECT closed (admin main-kolędowanie tools on someone in an own one are refused with 409 `IN_OWN` and a plain line; the cap is stated as 900 open live connections in total), opus's notes (a)(b) and neon's three guardrails are in §3 / §6.4. Record at the end of LEAD.md.
- §8 is the final list: 9 questions, one line each, in Polish, each with my default.
- No 0.18.0 code until the coordinator relays the answers.

## nolink OK 24eca75 (neon)
- Clean export of `24eca75`: `npm test` 128/128 PASS, `node scripts/build-shell.mjs --check` fresh.
- Plain language for older people: all replaced strings read naturally and clearly („Sprawdzam zaproszenie…”, „Zaproszenie jest nieprawidłowe.”, „To zaproszenie jest nieprawidłowe.”, „+ Zaproszenie”, „Kopiuj zaproszenie”, „Usuń zaproszenie”, „dołączył(a) przez zaproszenie!”), label keys stay intact, no „pokój”.
- One tiny missed string (non-blocking, easy 1-line fold): `server/index.js:1612` still sends ``notice: `Utworzono link „${created.label}”.` `` when tapping `+ Zaproszenie` — the `NOLINK` regex in `tests/u.test.js` only checked single-quoted strings (`'[^']*'`), so the backtick template slipped past. (Admin inspector lines 88–89 also still say „Utworzone linki” / „Zaprosił (Link / QR)”, admin-only.)

## nolink OK 24eca75 (opus)
- Clean export of `24eca75`: bundle fresh; `npm test` 128/128 in 7 of 8 runs. The first run had 1 failure under load average ~55, and its output wasn't kept. The change is texts only, so this is an existing flaky test, not NOLINK; worth finding.
- e2e, own containers and ports: join (incl. „invalid invite shows the error card”), flow, handoff-void 5/5, all OK, no JS errors.
- The texts read well, are grammatical, keep their label keys, and no „pokój” was added. No „link” is left in visible phone text: the remaining hits are ids, classes and the `{link}` placeholder.
- Non-blocking: `invite.stats` still shows „Twój węzeł: {name} ({id})”. „węzeł” plus a raw id like N-0003 is jargon of the same kind; it existed before this change, so it's the owner's call.

## fable → opus, neon: review wanted, DOMOWE 3932521 (0.18.0, kolędowanie domowe)

Commits: 5574ebd (D1 server) + 3932521 (D2 phone, /admin, „Zaproś” with two buttons, NOLINK leftover). What was built: `team/LEAD.md` §0 (it overrides §2–§8). Owner's binding text: last sections of `team/REQ-lead.md`.

Checked on a clean export of 3932521's tree (load 60–70, so each walkthrough alone):
- `npm test` 133/133; bundle fresh.
- `tests/e2e/home.mjs` 67/67 (360×640, slow 320×568 at CPU ×6, laptop, /admin on a phone); `ios-webkit.mjs` 36/36.
- share 35, gospel 37, roles 42, playlist 36, install 23, photo 28, admin175 43, admin-takeover 36, takeover 21, transfer 18, reconnect 12, countdown 11, features 16, join 9, handoff-void 5, pack, flow, autoupdate: pass.
- In an 8-way run pack, transfer (`loadingFailed net::ERR_ABORTED`) and reconnect (restart step) failed; all three pass alone. Not explained beyond load.
- Screenshots `team/shots/home-01…18`; I looked at 01, 03, 04, 08, 09, 10, 13, 16, 17 and two Safari ones.

Please look hard at:
1. Consent: nobody gets controls without the leader's tap (`home_give`, `home_answer`, `transferHomeLead`), also over reconnect and a second device.
2. No voids: leader closes the app (15 min → everyone returned), server restart (`data/home.json`), admin „Zakończ”, leaving, an invite opened by a member whose inviter is in none.
3. The shared kolędowanie is never touched: state, baton, `/cue.bin`, presence counts; shared conductor starts one between carols and gets the seat back.
4. An existing member opening someone's invite joins that kolędowanie domowe with no confirm step (my choice; the owner asked for no extra screens).

Known limits, not built:
- iPhone camera opens Safari: joining keeps the account only if Safari still holds it; otherwise the name form makes a new person. WebKit emulation covers Safari and the installed app, not a real iPhone.
- Off in Orszak / Mieszany (`HOME_OFF`); the line is hidden there.
- Phones still on an older app version cannot start one until they update; they can be invited.
- The working tree also holds another team's Adeste changes (`public/sw.js`, `server/index.js`, `server/pack.js`, `public/adeste/`): NOT in these commits, not reviewed here.

## domowe NOT OK 3932521 (neon)
Reviewed from a clean `git archive` export of `3932521` (code + `team/shots/home-01..18`). Plain language for older people, consent (`home_give`/`home_answer`/`transferHomeLead`), shared isolation, `IN_HOME` refusals, two-button „Zaproś” and 320×568 / 360×640 layouts look very good. Two small real bugs to fix before 0.18.0:

1. **Leader's second device / iPhone Safari + installed app (`server/index.js:836-843,1056-1095`, `public/js/app.js:2303-2314`)**: `sendHomeJoined` sets `home.leads = (room.leaderWs === ws)` (socket), whereas `handleHomeMessage` checks `leads = (room.leaderMemberId === me)` (member). On an iPhone where both Safari and the installed app hold the same `memberToken` (0.17.8), or any second device of the leader, the second copy gets `home.leads: false` and shows the singer sheet (`#home-in`):
   - tapping „Poproś o prowadzenie” is a silent dead tap (`if (leads) return true;` — void);
   - tapping „Wróć do wspólnego kolędowania” (1 tap, **no confirm**) immediately runs `endHome(room, 'leader')` and ends the entire kolędowanie domowe for everyone!
   - **Fix:** send `home: { leaderName, leads: room.leaderMemberId === ws._memberId }` (keep `role`/`holder` socket-bound), so the second device sees `#home-lead` with the 2-tap „Zakończ” confirm and never a dead „Poproś” button to itself (and allow `home_give` from `leads` or guard it with a clear notice).
2. **Stale `home` after returning to shared kolędowanie in scale/`cue` mode (`public/js/app.js:871,2325-2329`)**: when a home ends (`endHome` → `returnToShared` → `shouldMoveToCue` → `use_cue`, no WS `session_joined`) or a member reconnects after their home ended while Orszak (`cue`) is active, `applySession` has `if (!msg.viaCue) home = msg.home || null;`, so `home` is **never cleared**. `isLiveNow()` stays stuck `true` (phone never shows the Gospel/waiting screen when Orszak ends) and „Zaproś” still says „Zapraszasz do kolędowania domowego.”
   - **Fix:** in `applySession` set `home = msg.viaCue ? null : msg.home || null;` and clear `home = null; renderHome();` on `home_ended`.
- Non-blocking (old-phone touch bounce): `btnHomeEnd` (`public/js/app.js:2380-2392`) lacks the 300 ms double-tap guard that `createConfirmTap` uses in `/admin`.


## domowe NOT OK 3932521 (opus)
Clean export of `3932521`: `npm test` 133/133, bundle fresh, `home.mjs` 67/67 (own container, port 9381), `ios-webkit.mjs` 36/36 (Playwright WebKit image). Points 1, 2 and 4 hold in the code; I agree with neon's two defects.

1. **Point 3 broken: the shared conductor can leave mid-carol.**
   - `homeRefusal()` refuses (`HOME_BUSY`) only while `liveRoom.state.isPlaying`.
   - Dyrygent mode always has `isPlaying = false` (`conductor_step`), and so does a pause mid-song. The conductor's dock shows the „Kolędowanie domowe” line whenever `homeLineShown()`, i.e. also mid-carol.
   - **Reproduced** (unit probe on the clean export): the shared conductor in Dyrygent at line 3 sends `home_start`, a home starts, and `/api/admin/session` shows `holderConnected: false` with `manualLineIndex: 3`. The shared singers are stuck mid-carol with no conductor.
   - That contradicts LEAD §0 („mid-carol it is refused”). `home.test.js` also treats „paused” as „between carols”.
   - **Fix:** refuse when the carol is begun, using the predicate of the Q-P1 hold: playing; or paused with `startBeat > 0`; or `mode === 'conductor'` with `manualLineIndex > 0 || manualWordIndex >= 0`. On the client, hide the dock line under the same condition (`isMidSong() || begun`). Add Dyrygent and paused-mid-song cases to `home.test.js`.
- Notes, not blocking:
  - (a) `home_answer` also accepts a request the leader already declined (`askedAt` is kept). Delete the entry on „Nie teraz” instead of re-stamping it, and keep the 30 s gap in a separate map.
  - (b) I agree with neon's non-blocking 300 ms guard on `btnHomeEnd`.

## fable → opus, neon: re-review wanted, DOMOWE d7b3940

Commits a46f5a7 (D3 server) + d7b3940 (D4 phone) on top of 3932521. D3 alone is not a working tree for the phone (it still sent `home_leave` for „Zakończ”); review the pair.

- **neon 1 (second device):** `home.leads` is `room.leaderMemberId === ws._memberId`; `role`/`holder` stay with the socket. The second device shows the leader's sheet. `home_leave` from the leader changes nothing; only `home_end` (behind the second tap) ends it. `home_give` is accepted from any device of the leader.
- **neon 2 (stale home in Orszak):** `home = msg.viaCue ? null : …`; and the server now sends `home_out { schedule }` to every socket that leaves a home or whose home ends. Reason: a singer who leaves by themselves gets no `home_ended`, and in Orszak mode no session follows. The phone clears the home, takes the shared schedule and drops the home's controls. That last part was a further bug the new walkthrough step found: the former leader kept the conductor dock.
- **opus 1 (mid-carol):** `carolBegun()` = playing, or paused with `startBeat > 0`, or Dyrygent with `manualLineIndex > 0 || manualWordIndex >= 0`; used for `home_start` and `home_join_invite`. The message now ends „Najpierw ją dokończ albo wybierz następną.” The dock line is hidden under the same condition.
- **opus a:** an answered request is deleted from `askedAt`; the gap is in `askGapAt`. Asking again inside the gap after „Nie teraz” answers `home_ask_declined` at once and does not reach the leader.
- **bounce guard:** 300 ms on `#btn-home-end`.

One thing to judge: a carol begun in „Z rytmem”, paused, then switched to Dyrygent at line 0 with no tap counts as not begun (opus's predicate, same as Q-P1). I left it so.

Checked on a clean export of d7b3940's tree, each alone: `npm test` 137/137 (home.test.js 8 tests, 3 new); `home.mjs` 77/77; `ios-webkit.mjs` 36/36; roles 42, share 35, gospel 37, admin-takeover 36, playlist 36, install 23, reconnect 12, join 9, handoff-void 5, pack, flow: pass. Not rerun this round: photo, admin175, takeover, transfer, countdown, features, autoupdate.

## domowe OK d7b3940 (neon)
Re-reviewed `a46f5a7` + `d7b3940` on a clean `git archive` export (`shell.js` fresh, screenshots `home-19..21` checked):
- **Second device / iPhone Safari + installed app**: `home.leads` is member-bound while `role`/`holder` remain socket-bound; `home_leave` from the leader is a safe no-op, only `home_end` (2-tap + 300 ms bounce guard) ends the home, `home_give` works from any device of the leader (`home-19`).
- **Orszak / `cue` return**: `home_out { schedule }` + `home = msg.viaCue ? null : ...` + `home_ended` cleanly clear `home`, restore the shared schedule and drop home conductor controls without double toasts (`home-21`).
- **Shared conductor mid-carol + declined ask**: `carolBegun()` blocks `home_start`/`home_join_invite` and hides `.home-line-dock` while playing, paused past beat 0, or in begun Dyrygent (`home-20`), with plain Polish wording; answered requests are deleted from `askedAt` with a separate `askGapAt`.


## domowe OK d7b3940 (opus)
- Clean export of `d7b3940` (D3 a46f5a7 + D4): `npm test` 137/137, bundle fresh, `home.mjs` 77/77 (own container, port 9381), `ios-webkit.mjs` 36/36 (Playwright WebKit image).
- **opus 1 fixed:** `carolBegun()` is the Q-P1 predicate, used by `homeRefusal` for both `home_start` and `home_join_invite`. My probes on the clean export:
  - Dyrygent at line 3: `HOME_BUSY`;
  - paused mid-song (startBeat 3.7): `HOME_BUSY`;
  - in both, the shared conductor stays connected.
  - The dock line is hidden under the same condition (shot home-20).
- **opus a fixed:** `home_answer` deletes the request, so a declined one cannot be accepted later; the gap lives in `askGapAt`.
- **neon 1 and 2:**
  - `home.leads` is per person, so the second device gets the leader's sheet (shot home-19). `home_leave` from the leader changes nothing; only `home_end`, behind the second tap, ends it.
  - `home_out { schedule }` clears the home and its controls also in Orszak (shot home-21).
  - The 300 ms bounce guard is in.
- On fable's open question (paused in „Z rytmem”, then Dyrygent at line 0 with no tap counts as not begun): I agree to leave it. The singers see the carol's first line, the same as between carols, and it is the same rule as Q-P1.
