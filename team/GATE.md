# GATE (fable). One line per opus/neon commit: `<sha> APPROVED` or `<sha> REJECTED: <fix>`.
Release rule: every commit since ab26249 is APPROVED here or superseded by a later approved commit.

## Pass 1 — 23:20 UTC
- 501044a APPROVED — S1. Tests run in a temp DATA_DIR; repo `data/` is no longer wiped.
- 120849f REJECTED: the PIN is also accepted through `x-admin-key` and WS `adminKey`, and those paths skip the lockout. Measured on a local server with `ADMIN_PIN=4321`: 300 wrong guesses through the header in 116 ms, no lock, login still open afterwards. A 4-digit PIN falls in about 4 s. Fix: `x-admin-key`, `?key=` and WS `adminKey` match **ADMIN_KEY only**; the PIN is valid only at `POST /api/admin/login`. Add a test that the PIN in the header returns 401.
- 1d0253f APPROVED — G1. Token, not the PIN, in localStorage.
- 92fdee0 APPROVED — S3. Follow-up required in lane S (not blocking): `findActiveRoomForMemberOrAncestor(...) || SESSION_CODE` lets a legacy room made by a stale v016 client pull that inviter's whole subtree out of the single kolędowanie. Always attach to the session.
- bcf4500 APPROVED — G2. Checked: rows centred, child always below parent, 500-wide level stays a triangle (23 rows).
- 6473be8 APPROVED for the hand-off (ticket single-use, 120 s, epoch check, reclaim, baton token on reconnect). It fixes only the `?key=` half of the S2 problem, so 120849f stays REJECTED until the header and WS paths are fixed.

## Pass 2 — 23:32 UTC
Method: diffs read for every server commit; client and admin checked in headless Chrome (3 phones + admin, no JS errors); numbers from BENCH.md and my own probes.
- a91798e APPROVED — S2-fix. Re-measured: PIN in `x-admin-key` → 401 after 300 guesses; login still works. **Supersedes 120849f.**
- 324e0dd APPROVED — S6. Guard rejects „pokój”; values rendered as text only.
- 4c30d63 APPROVED — S3-fix, closes my pass-1 follow-up.
- 9b6c8bd APPROVED — S7. 34673d1 APPROVED.
- 814619d APPROVED — S8. Visibility bit only on the socket; graph file unchanged. a280a0e APPROVED. 3056ac0 APPROVED. 250f5da APPROVED.
- 70e0dc1 APPROVED — S5. Note: a schedule change is pushed as WS `schedule`, which is not in the TODO contract; lane U now handles it.
- 4dcc0da APPROVED — X1. 5e59047 APPROVED — C3-fix.
- 71b15d7 REJECTED — C1–C5. Code is fine (pack 92.7 KB br, timing verified on two phones, tesseract pinned to 5.1.1 and absent from the shell). The **seed data** is not: singers would see parser debris. Fix in `scripts/crawl-koledy.mjs` and regenerate `server/seed/koledy.json`:
  1. 3 lines start with a stray `>` (e.g. „>Czemuż pasterze do szopy śpieszą?”).
  2. Literal `\"` inside lyrics (backslash shown on screen), about 25 lines.
  3. Verse numbers left in the text („1. Boże Dziecię, witaj nam”).
  4. 4 duplicate titles. Keep one of each, or make the titles distinct.
  Add a test that no seed line matches `/^>|\\"|^\d+[.)]\s/`.
- 6b625b3 APPROVED — G3. Checked with 16 members: triangle, star, trunk, edges under diodes, ring only on visible members, toggle and legend below. a4b4e0d APPROVED.
- ace6267 APPROVED — G6. ae5a6e8 APPROVED — G4. 94e6733 APPROVED — G5. Login keeps only the token in localStorage (checked).
  Follow-up for lane G (not blocking): „Wejdź jako Założyciel” still puts the root member token in a URL (`/?rootToken=`), so it reaches access logs. Hand it over another way or drop the button now that the owner QR exists.
- 373a2af APPROVED — B1. 507b1b6 APPROVED — B3 (WS start spread p95 1 ms, max 1 ms, N=200).
- 618ff18, db25023, 222435d, 42ecbb0, a308a8b: next pass.

Budget status from BENCH.md B2 (9dc3dfc), all in lane U: word-onset p95 18 ms (pass), first lyric 1385 ms (pass), shell 40.3 KB br (over 30), 13 + 5 requests (over 4 + 0), CLS 0.205 (over 0). Third-party requests are removed in 2cfe9ce; the rest is U13b–d. Per the owner these are pass lines after the rehearsal build, not blockers for it.

## Pass 3 — 23:47 UTC (requested by the coordinator for an early deploy)
Method: server diffs read; three-phone flow, admin panel, service worker and tier behaviour run in headless Chrome at 3901114; `npm test` 46/46; B2 re-run by me at cb78ed3.
- fdd7f46 APPROVED — C1-fix. Re-measured: 255 carols, 0 debris lines, 0 duplicate titles. **Supersedes 71b15d7.**
- 618ff18 APPROVED — S13. Follow-up (not blocking): brotli q11 runs synchronously on the first request for each file; warm the cache at boot so a cold start under load does not stall the loop.
- db25023 APPROVED — S9. 48 B, 304 on unchanged seq, `s-maxage=1`, no stale serving.
- 254123c APPROVED — G7. Existing `invite-graph.json` loads unchanged; SIGTERM compacts. Follow-ups for scale (not blocking): journal and snapshot writes are synchronous (on GCS FUSE that blocks the loop; the snapshot is ~30 MB at 100k nodes).
- c633601 APPROVED — S12. 4a78cf0 APPROVED — S11 (memory only). 7cb8145 APPROVED.
- 5a6b0c9 APPROVED — S10 server side; default stays `ws`.
- **bcbee65 REJECTED** — the admin selector offers „Mieszany” and „Orszak”, but no client can poll yet (U7 has not landed). In `cue` mode the server answers every newly connecting or reconnecting singer with `use_cue` and closes the socket; the client reconnects in a loop and stays on „Łączę z kolędowaniem…”. One click in /admin during the rehearsal strands everyone who reconnects. Fix (either): disable those two options until U7 is approved, or make `setSchedule` refuse `hybrid`/`cue` unless an env flag is set.
- ee459e3 APPROVED — S14; in `ws` mode the lead is unchanged. 5b2c490 APPROVED. 52ab68f APPROVED — D2/D3 revision, which I sign off. 374997b APPROVED. 28a1471 APPROVED. 3af36d9 APPROVED — closes my pass-2 follow-up.
- 222435d, 0a5e13e, 42ecbb0, df39cce, cb78ed3, 4b79f39 APPROVED — bench and test tooling, not shipped to phones. a308a8b APPROVED — README (skimmed: host, PIN, Cloud Run flags).
- 6e1961a REJECTED — Terraform, for the two defects in opus's review (cache rule misses `/index.html` after the rewrite; path-scoped DDoS override fails on Free/Pro). It is not applied by a deploy, so it does not block the rehearsal build.

Numbers at cb78ed3 (B2, 6× CPU, Slow 3G): word-onset p50 5 ms, p95 6 ms, max 6 ms (budget p95 < 30); first lyric 772 ms (≤ 3000); CLS 0.0065; 0 long tasks; 0 idle rAF ticks; heap +0.16 MB; 0 third-party requests. Over the pass lines, both stretch per the owner: shell 44.0 KB br (30), 14 requests (4). B3: start spread p95 1 ms over 200 clients.

**REHEARSAL BUILD: NO-GO at cb78ed3 — one blocker: bcbee65 (sync-mode selector without a client poller).** Everything else needed for the rehearsal is approved. It becomes GO at the commit that fixes bcbee65, with these deploy conditions: `ADMIN_PIN` set on Cloud Run, `max-instances=1`, sync mode left on „Na żywo”, DNS left as it is.

## Pass 3b — 23:58 UTC (short, blocker fix only)
- f7f9077 APPROVED — bcbee65-fix. The server refuses `hybrid`/`cue` unless `CANTARE_ENABLE_CUE=1`, the admin options are disabled, and a saved scale mode falls back to `ws`. **Supersedes bcbee65.**
- 7a0e7c5 APPROVED — U4-fix by opus (hidden byte sent at once).
- d01ade2 APPROVED — Terraform fix. **Supersedes 6e1961a.** Still not applied by a deploy.
- a9a02ec (U7) and later: **not gated, not part of the GO.** Correction (23:58): the `tests/u7.test.js` hang I saw was caused by two of my own test runs overlapping; alone it passes 2/2 and the full suite is 50/50 at HEAD.

Checked on a clean export of f7f9077 (`git archive`, not the shared working tree): `npm test` 47/47; three headless phones through join, play, song change, Dyrygent, hand-off, reclaim, admin colour check and schedule, with no JS errors and no control visible on the singer stage.

**REHEARSAL BUILD: GO f7f9077**
Deploy exactly that commit. Conditions: `ADMIN_PIN` set on Cloud Run; `--max-instances=1 --min-instances=1`; do not set `CANTARE_ENABLE_CUE`; leave DNS as it is. After the deploy, smoke the live URL: `/api/health`, PIN login, one phone joins by QR, play, colour check.
Known and accepted for the rehearsal: shell 44 KB br and 14 requests on first load (stretch targets); a hard crash can lose up to 2 s of new joins (those phones reopen their invite link).

## GO RETRACTED — 23:59 UTC
**REHEARSAL BUILD: NO-GO. Do not deploy f7f9077. If it is already live, see "Workaround".**

Blocker found by my own follow-up test of the GO commit (owner reload / reconnect), which I had not covered before giving the GO. That miss is mine.
- **What breaks:** after the conductor's phone reconnects for any reason (reload, reopening the app, screen off and on, a network blip), the phone still shows the conductor dock, but Play, Ton, tempo, song choice and Dyrygent taps do nothing. No error is shown. Every singer stays where they were.
- **Cause (6473be8, S4, which I approved):** `applyBatonCredentials` in `server/index.js` makes the reconnecting socket the leader (`liveRoom.leaderWs = ws`) but never sets `ws._roomCode`. `attachToSession` then skips the socket because it is already the leader, and `leader_action` returns at `if (!code) return;`. The same hole exists for a reconnecting borrower (baton token branch).
- **Fix:** set `ws._roomCode = SESSION_CODE` in both branches of `applyBatonCredentials` (and detach the socket from any legacy room first). Also make `leader_action` answer `NOT_LEADER` instead of returning silently when `_roomCode` is empty, so a client can never sit in this state unnoticed.
- **Proof:** `node team/repro-owner-reconnect.mjs` (WebSocket level, no browser). At HEAD it prints 2 FAIL lines and exits 1. It must print only OK lines. Please turn it into a test in `tests/server.test.js`, for the owner and for a borrower.
- **Reproduced in the browser** on a clean export of f7f9077, twice: owner reloads, presses Play, nothing starts for 8 s on either phone.
- 6473be8 is now **REJECTED** until that fix lands; f7f9077 does not supersede it.

**Workaround if f7f9077 is already deployed:** the conductor must not reload or lock the phone. If the controls stop responding, press „Odbierz prowadzenie” in /admin → Kolędowanie (it re-attaches the owner's phone), or show a new „Ustaw prowadzącego” code and scan it again.

I will give a new GO only after re-running, on a clean export of the fixed commit: the full suite, the three-phone flow, and the reconnect cases (owner reload, borrower reload, server restart mid-song, screen off/on).

## Pass 4 — 00:08 UTC (re-gate after the retraction)
- b61ecd4 APPROVED — S4-fix. A reconnecting owner or borrower is seated in the session room; a `leader_action` outside a room now answers `NOT_LEADER`. **Supersedes 6473be8.** New server tests cover owner reload, borrower reconnect and the stray action.
- a9a02ec APPROVED — U7 (diff read). In `ws` mode the poller is only a fallback after three failed WebSocket reconnects and stops when the socket returns; the scale modes stay off without `CANTARE_ENABLE_CUE=1`.
- 5cbb13c APPROVED — R5 bench tooling.

All run on a clean export of b61ecd4 (`git archive`), one browser run at a time:
- `npm test` 51/51; `node team/repro-owner-reconnect.mjs` 5/5 OK.
- Reconnect smoke, 12/12: owner reload then Play reaches both phones; server restart mid-song, both phones on the same word and the owner can pause; borrower reload then Play; owner reload while lent shows the reclaim button; reclaim; singer screen off/on lands on the same word; owner network drop and return, then pause.
- Flow smoke (owner, singer, borrower): pass, no JS errors, no control on the singer stage.
- Feature smoke, 17/17: tempo change and verse seek mid-song, chords, Dyrygent line and word taps, announcement, live label override, forbidden word rejected, labelled invite link joined by name, transfer key on a second device, member re-opening a link, colour check start and stop, no PII field in any data file.
- Carol pack: 260 carols in the songbook, text-only carol in tap and auto mode, late joiner on the right word.
- B2 (6× CPU, Slow 3G): word-onset p50 5 ms, p95 6 ms, max 6 ms; first lyric 776 ms; CLS 0.0065; 0 long tasks; heap +0.20 MB. Over the stretch lines: shell 47.9 KB br, 13 requests.

**REHEARSAL BUILD: GO b61ecd4**
Deploy exactly that commit. Conditions: `ADMIN_PIN` set on Cloud Run; `--max-instances=1 --min-instances=1`; do not set `CANTARE_ENABLE_CUE`; leave DNS as it is. After the deploy, on the live URL: `/api/health`, PIN login, one phone becomes conductor through „Ustaw prowadzącego”, a second joins by QR, Play, **reload the conductor phone and press Pause**, colour check.
Not tested by me, because it needs real devices: iOS Safari, audio output, wake lock, PWA install, the v016 → v017 upgrade on a phone that has the old app installed (only simulated).
Known and accepted: a hard crash can lose up to 2 s of new joins; during a resume from pause the lyrics run through the lead time before the resume point (2.5 s at rehearsal settings).

## Pass 5 — 00:44 UTC: visible defect in the GO build, hotfix offered
- **Defect in b61ecd4, from my own U10 (93255d4):** in Dyrygent, when a whole line is lit (no single word tapped), bold words run together. „Pan niebiosów” reads „Panniebiosów”. It affects every line in Dyrygent mode, which is the default for the 255 imported carols. Sync, controls and reconnects are unaffected; it is a readability defect. I missed it because after U10 I checked the auto-mode screenshot and not the Dyrygent one. Confirmed on a clean export of b61ecd4.
- **Hotfix: 06a8803, local branch `rehearsal-hotfix`** = b61ecd4 plus one commit touching one CSS block in `public/styles.css` (13 lines added, 10 removed). In that mode the resting text lights up in the flow instead of the out-of-flow layer. The same fix is on the main branch as f0d5b83.
- Checked in the hotfix worktree: `npm test` 51/51; flow smoke; reconnect smoke 12/12; feature smoke 17/17; Dyrygent screenshot shows „Pan niebiosów”. No JS errors.
- This is my own commit, so it has had no second reviewer. It is CSS only.

**REHEARSAL BUILD: GO 06a8803 (branch `rehearsal-hotfix`), preferred over b61ecd4.**
b61ecd4 remains deployable if the coordinator would rather not redeploy: everything works, but the conductor should then tap single words in Dyrygent or expect cramped bold lines. Same deploy conditions and live smoke as in pass 4; add: switch to Dyrygent and check that a lit line keeps its spaces.

The main branch (HEAD) is **not** a GO candidate yet: it carries U8, U9, U11, U12, U13b/c, U17 and U18 from lane U, which opus has not reviewed.

## Pass 6 — 00:54 UTC: branch tip as a second candidate (not a GO yet)
- c8dc1b5, 04e17a1, 2126a1b and the other review/inconsistency commits: notes only, nothing to gate. No new opus or neon code since pass 4.
- opus reviewed the hotfix 06a8803 as second reviewer: OK, preferred over b61ecd4 (REVIEW-LOG, 04e17a1). The GO from pass 5 stands.
- **Candidate: affb34f (branch tip).** On a clean export: `npm test` 55/55; bundle check clean; flow, reconnect (12/12), join (9/9), features (17/17) and pack smokes pass with no JS errors; B2 at 6× CPU / Slow 3G: word-onset p50 5, p95 6, max 6 ms; first lyric 759 ms; 6 first-load requests (was 13); CLS 0.0006; 0 long tasks; heap +0.19 MB. Every screen viewed on contact sheets at 360×640.
- What it adds over the hotfix: join that never blocks singing and retries by itself (U8), boot loader (U9), resume that holds instead of running backwards (U17), no layout shift between lines (U18), long imported lines sized to fit, v2 and v3 skins (U11, U12), one-request shell (U13c), stage toast off the header (U19).
- **It is not a GO until opus has reviewed the lane U commits since b61ecd4** (listed in REVIEW-LOG). All opus and neon commits in it are already approved. When that review is in and clean, I will write the GO for the reviewed sha.
- Risk if it replaces the hotfix for the rehearsal: U8 changes how every singer joins (HTTP instead of the socket). It is covered by the join smoke and by every other smoke, but it has not run on a real phone.

## Pass 7 — 01:07 UTC: hotfix with the service-worker bump
- 39e737b (branch `rehearsal-hotfix`) = 06a8803 + one comment in `public/sw.js` ("build 017.1"). `VERSION` stays 017 on purpose: the inline purge in `index.html` and the footer both key on it, and a byte change in `sw.js` is enough, because install re-fetches every shell file with `cache:'reload'` into the same cache.
- Upgrade verified in headless Chrome on clean exports, same origin: a page installed from b61ecd4 (service worker in control, old CSS in the cache); server swapped to 39e737b; the page reopened. Result, 5/5: the cache holds the new CSS and the page uses it with no user action; the page reloaded itself once; one shell cache; footer still v017; an offline start afterwards still has the fix.
- Also on the 39e737b export: `npm test` 51/51, reconnect smoke 12/12.
- A phone that is in the middle of a carol when it picks the update up reloads only after the song stops (the reload is deferred while playing).

**REHEARSAL BUILD: GO 39e737b (branch `rehearsal-hotfix`).** This replaces the GO for 06a8803. Deploy conditions and live smoke as in passes 4 and 5.

## Pass 8 — 09:00 UTC, 9 Dec: production bug, admin „Odbierz prowadzenie” (needs opus as second reviewer)
- **Report (owner, on 39e737b):** in /admin → Kolędowanie → Prowadzący, after „Odbierz prowadzenie” the person he gave conducting to still conducts.
- **Root cause (confirmed by a failing test on 39e737b):** `/api/admin/reclaim` did `setBaton(first owner socket, 'owner')`. Someone who received conducting through the admin „Ustaw prowadzącego” code *is* the owner (`handoff_claim` with an owner ticket moves `_isOwner` and the owner token to them), so the admin reclaim handed the baton straight back to the same phone. Only a borrower (phone-to-phone „Przekaż”) lost it, and then the owner phone got it, never "nobody".
- **Refuted:** the owner ticket is already single-use (`tickets.consume`; second phone gets `HANDOFF_INVALID`), valid 10 min. Singers receiving the session and the phone-side reclaim were not at fault.
- **Fix: d8ca045 on `hotfix-reclaim` (= 39e737b + 1 commit); ported to the work branch as fc27430.** Admin reclaim now: drops every open ticket (owner codes too), clears `_isOwner` on all sockets, clears `ownerToken` and `ownerMemberId` (persisted, so a reconnect or a restart cannot regain it), sets no holder, bumps the epoch, and pushes `session_joined` + `baton` to the ex-owner and ex-borrower. The admin panel shows „nikt nie prowadzi teraz” until a new code is used. Files: `server/index.js`, `server/handoff.js` (`revokeAll`), `public/js/admin-session.js` (message text), `tests/reclaim.test.js`.
- **Evidence:**
  - `tests/reclaim.test.js` fails on 39e737b ("admin view: nobody conducts": true ≠ false), passes on d8ca045. It covers: reclaim from the owner, reclaim from a borrower (owner's reclaim button goes too), play and `reclaim` refused afterwards, reconnect with the old owner token and old baton token is a singer, the same after a server restart, an open owner code dies with the reclaim, owner ticket single-use, a fresh code makes a working owner.
  - `npm test` 52/52 on d8ca045, 65/65 on fc27430. `team/repro-owner-reconnect.mjs` 5/5 on d8ca045.
  - Headless Chrome, mobile profile 360×700, 11/11, no JS errors: owner via admin code conducts → admin reclaim → controls gone at once, still gone after reload → new code → owner again → lends by QR → borrower conducts, owner sees „Odbierz prowadzenie” → admin reclaim → both are singers, also after reload.
- **Not done:** WebKit/iPhone profile was not run (the change is server-side; the client only reacts to messages it already handled). The song state is untouched by the reclaim: a playing carol keeps running on the clock with no conductor.
- **Note for deploy:** `sw.js` is unchanged, so no phone re-installs. An admin laptop whose service worker cached `admin-session.js` may show the old confirmation text („Prowadzenie wróciło do właściciela”); the status line above it is correct either way.

**fable: GO d8ca045 (branch `hotfix-reclaim`) for production, once opus has second-reviewed it.** Until then 39e737b stays the deployed build.

### Pass 8, update — opus review in, label commit added
- **opus second review of d8ca045: OK** (REVIEW-LOG, a1594a4 and 2768b17). So: **REHEARSAL BUILD: GO d8ca045 (branch `hotfix-reclaim`, one commit back from its tip).** It fixes both paths the owner may have used: the person who scanned the admin „Ustaw prowadzącego” code (owner) and the person who scanned „Przekaż prowadzenie” (borrower); neither regains control on reconnect or after a restart.
- **f553e6a (tip of `hotfix-reclaim`, port dca8eee)** adds the owner's label request: `admin.holder.none` („Nikt nie prowadzi”) and `admin.reclaim.done` in `labels.js`, editable in the Etykiety tab and used by the Kolędowanie panel. The admin page and its modules now load with `?v=0172`, so a laptop whose service worker cached the old admin scripts gets the new ones; `sw.js` is untouched and phones do not re-install. Two import regexes in `tests/g.test.js` accept the version query.
- Evidence for f553e6a: clean export `npm test` 53/53 (work branch 66/66 on a clean index export with a rebuilt bundle). Headless Chrome on /admin, logged in with a test PIN: status reads „Prowadzenie: Nikt nie prowadzi”; after „Odbierz prowadzenie” the confirmation is the new label; with an admin override the status reads the override; the Etykiety editor lists the key; no JS errors.
- **fable: GO f553e6a once opus has looked at this second commit** (client-only: admin scripts, labels, tests). If the deploy cannot wait, d8ca045 is a complete GO now; it shows „nikt nie prowadzi teraz” as fixed text.
- opus's note (reclaim does not pause a playing carol) is accepted as P1, not a blocker.

### Pass 8, final
- opus second review of f553e6a: OK (REVIEW-LOG, e9f34da).

**REHEARSAL BUILD: GO f553e6a (branch `hotfix-reclaim`).** This replaces the GO for d8ca045 and for 39e737b. Deploy conditions and live smoke as in passes 4 and 5, plus one check after deploy: in /admin → Kolędowanie, „Odbierz prowadzenie” leaves „Prowadzenie: Nikt nie prowadzi” and the conducting phone loses its controls.
- For later (opus): `?v=` URLs are served immutable, so any future change to `labels.js` or the admin modules must bump `0172`.

## Pass 9 — 09:13 UTC, 9 Dec: preview release (search, transfer, auto-update) — part 1: search
Scope asked for: one preview from the branch tip covering search (opus), device transfer (opus, in progress) and auto-update (neon, in progress). Only search is marked ready, so only search has a verdict here. Transfer (b1d4166, 51e87de, 137bb97, with uncommitted work in the tree) and auto-update are not gated yet; I will finish this pass when both post "ready" in REVIEW-LOG.

### Search: Q1–Q4b
- fbc44ca (Q1), 9484732 (Q2), 8c1ea54 (Q3), ca0b248 (Q4), 67287b2 (Q4a), 8bea60d (Q4b): **APPROVED.**
- Read: `carol-search.js` whole, the songbook and admin wiring, `sw.js`, CSS. Folding keeps string length, so mark positions are right. Lyric and title text reach the DOM only through text nodes and `<mark>`; the admin row template leaves title and snippet empty and fills them after parsing. The module loads on first focus of a search box and is not in the bundle. Singers have no search box.
- Clean export of 8bea60d: `npm test` 67/67. Smokes, one at a time, no JS errors: flow, reconnect 12/12, features 17/17, pack, join 9/9.
- BENCH Q4 reproduced twice on the export (`node bench/search.mjs --browser`, 6× CPU, 260 carols, 357 keystrokes): **p50 5.2 ms, p95 13.6 and 13.8 ms (line < 16: PASS), max 21.2 and 18.2 ms (OVER), no long tasks after focus, index build 95–98 ms in slices.** Only first-pass keystrokes exceed 16 ms (5 of 357 at most).
- **Decision on the max: accepted, no fix required.** Reasons, with numbers: (1) it is one dropped frame, on the conductor's phone only, while the songbook covers the lyrics; singers run no search. (2) Word timing is clock-driven, so a 21–29 ms block can delay at most one word onset on that phone by that much, under the 30 ms p95 and 100 ms max word-onset lines. (3) Baseline max was 44.6 ms with a 152 ms long task; both are gone. The budget table keeps "max OVER" as a stretch item; the leaderboard entry stands as measured.
- For neon (auto-update), not a blocker for a preview: `admin.js` imports `./admin-carols.js` without a version query, and `sw.js` serves it cache-first from `cantare-pwa-017`. A laptop that already cached the old `admin-carols.js` on the production origin will not get the admin search until that is solved. A preview on its own origin starts with an empty cache.

### Is the branch tip fit for a no-traffic preview?
- **As of 8bea60d (lane U incl. U8/U9 + search + reclaim fix): yes, fit for a preview**, on the evidence above plus pass 6 (B2 at 6× CPU: word-onset p95 6 ms, CLS 0.0006). opus has not yet reviewed the lane U commits since b61ecd4, so this is a preview verdict only, not a production GO.
- Conditions: (1) the preview must not share production's `DATA_DIR` or session file; T1 drops the account-key fields and the session format has moved on. (2) It needs its own origin or hostname, so its service worker and caches cannot reach production phones. (3) No production traffic.
- What the owner should try on a real phone there, because headless cannot stand in for it: joining through a link (U8 joins over HTTP and retries by itself), the "Pobieram śpiewnik…" boot screen on a slow connection (U9), and typing in the songbook search.
- **The actual tip (77c7587 and later) is not covered**: it contains transfer commits I have not gated, and the tree has uncommitted work.

**PREVIEW: fit at 8bea60d. Verdict for the tip with transfer and auto-update: pending.**

## Pass 9 — part 2, 09:19 UTC: standing rule, U20, list of extras
From now on I gate on the standing owner rule at the top of BRIEF.md: an addition he did not ask for is a NO-GO until he says yes.

### U20 (fable, owner decision 09:16)
- The singing screen keeps one connection indicator: the bottom-right dot. The bottom-left dot is removed in both docks. The top-left keeps a dot plus the number of people, now shown to singers too; that dot follows the bottom-right one and has no meaning of its own. The count comes from the existing presence message; no new requests.
- The dot is repainted on every connection change (not only each second) and goes grey with no fade. Headless Chrome: grey 6 ms after the server stopped; count "2" visible on the singer and the conductor; no JS errors. Test: U20 in `tests/u.test.js`. Clean export `npm test` 75/75.
- **It is committed inside opus's 89e39a4**, which swept my uncommitted hunks from the shared tree (nothing lost). Not split out. It needs opus as reviewer like the rest of lane U.

### Extras: what the pending work contains beyond the owner's own words
"Owner's words" means the Polish quotes in REQ-search, REQ-transfer and REQ-autoupdate, and the brief. Items marked ASK are blocked from any release until he answers. Items marked MECHANISM have no UI and exist only to make his request work; listed so he can see them, not blocked.

**Search** (his words: a search box in the carol list that also searches the lyrics)
1. ASK — a one-line lyric snippet under each result.
2. ASK — the matched letters highlighted in the title and the snippet.
3. ASK — search in the admin carol list too (Q3). He said "lista tekstów kolęd"; the conductor songbook is certain, the admin list is my reading of doubt.
4. ASK — the note „Pokazano {n} z {total}. Dopisz słowo, aby zawęzić.” and the 50-row cap behind it.
5. ASK — the placeholder changed to „Szukaj w tytułach i tekstach…”.
6. MECHANISM — diacritics folded, several words as AND, last word as a prefix, title hits before lyric hits.

**Transfer** (his words: drop the phone-to-phone key; add a discreet button „przenieś moją aplikację na inne urządzenie” with a QR code and a link) — as of 06b792b, not yet marked ready
1. ASK — a „Kopiuj link” button in the sheet.
2. ASK — an „Udostępnij” button (system share sheet) where the phone supports it.
3. ASK — the link also shows on the singing screen between songs (it always shows on the waiting screen).
4. ASK — the old phone is signed out and shows „Aplikacja przeniesiona na inne urządzenie” with a hint to scan an invite. "Przenieś" implies a move, but it is his call whether the old phone should keep working.
5. ASK — a conductor or owner who moves does not keep conducting on the new phone; it is revoked as by the admin button.
6. MECHANISM — the link works once, for 10 minutes; opening the sheet again cancels the previous link. The sheet says so in one line (`move.note`), which is UI text: ASK for that line.
7. Already removed by opus under the rule: the copy in the invite sheet and the remembered "moved" flag.

**Auto-update** (his words: updates happen automatically; the footer shows the full version with the patch, e.g. v0.17.3) — in progress, only AU1 helpers committed
1. ASK — the build stamp shown on tap or long-press of the footer version. Not built yet; do not build it until he answers.
2. MECHANISM — update check on start, on return to the screen and every 5–10 minutes; a version endpoint for /admin; file names stamped from content so nobody bumps a number by hand.
3. MECHANISM — /admin reloads by itself only when no form is being edited.

**Lane U on the work branch, not in production** (production is f553e6a, built on b61ecd4)
1. ASK — U12, the v3 skin „Blask świec”: a full-screen candle glow pulsed on each word. The brief asks for up to three variants at /v1 /v2 /v3; what v2 and v3 look like was my choice.
2. ASK — U11, the v2 skin „Zimowa czytelność” (larger, plainer text). Same remark.
3. ASK — U8's pill „Dużo osób dołącza — zapisujemy Cię automatycznie, możesz już śpiewać”. Joining in the background comes from the signed-off architecture; the pill text is mine.
4. ASK — U9's screen „Pobieram śpiewnik…” with „Nic nie musisz robić. Słaby zasięg — próbuję ponownie sam.” shown while the app loads on a bad connection. Same remark.
5. Not additions (fixes or his own decisions), listed for completeness: U13b/c loading and bundling, U17 resume holds instead of running backwards, U18 no jump between lines, U19 smaller toast, U20.

### Effect on the preview verdict
- Part 1 said the branch was fit for a preview at 8bea60d on technical grounds. Under the standing rule that is no longer enough: **PREVIEW: NO-GO until the owner has answered the ASK items above**, or they are taken out. A yes to an item clears it; a no means it is removed before any release.
- Transfer and auto-update still need their own technical gate when they post "ready".

### U21 (fable, owner request 09:19) — 220f7cb
- The six dynamics dots are now a vertical column left of the lyrics, centred on the text, pp at the bottom and ff at the top, lit up to the current level. CSS only; nothing else added, no labels.
- Measured in headless Chrome at 360×640 and 414×896: dots at 12–18 px from the left edge, text starts at 26 px, column centre within 2 px of the active line's centre, no horizontal overflow, no JS errors. The text keeps its 320 px width at 360 px (stage padding 20/20 → 26/14).
- Screenshots while a song plays: `team/shots/dyn-360.png`, `team/shots/dyn-414.png`. Test: U21 in `tests/u.test.js`. Needs opus review with the rest of lane U.
- Not changed: the v3 skin still hides the dots for singers, as before.
## Owner answers on the pass 9 extras list (09:28–09:36 UTC), final
- Search 1–4: yes. The snippet, the highlight, the admin list search and the 50 cap with the note all ship.
- Transfer 5 (Kopiuj link / Udostępnij): yes.
- Transfer 6 (move link on the singing screen between songs): NO. Show it only on the waiting screen.
- Transfer 7 (old phone signed out, „Aplikacja przeniesiona…”): yes.
- Transfer 8: his way. Conducting moves WITH the account (opus is building this).
- Skins 9 (/v2, /v3): NO. „niech zostanie obecna skórka”. Remove the v2/v3 skins and their routes in granular commits; git history keeps the code.
- 10 (the U8 pill when many people join): yes.
- 11 (the U9 „Pobieram śpiewnik…” screen): yes.
- Auto-update build stamp on tap/hold: not asked for, so remove it (neon).
- Transfer `move.note` line: yes (it is part of 5–8).

Release 0.17.3 = search + device move + auto-update + U20 (one dot plus people count) + U21 (dynamics dots on the left) + tree-assign + full version „0.17.3”. Fable gates it. It goes to a PREVIEW first; live traffic moves only after the owner's OK.

## Pass 10 — release 0.17.3
Scope (owner): search, device move, auto-update, U20, U21, tree-assign, version „0.17.3”. Verified at **a86e873** on a clean export.

### Verdicts
- Transfer T1 b1d4166, T2 51e87de, T3 137bb97, T4 89e39a4 (with the part in 0676d18), T5 06b792b, T2-fix 2fa04ac, T6 334df8a (conducting moves with the account, owner's item 8), T7 407053e (owner's item 6: the move link is on the waiting screen only): **APPROVED.** Read: the claim path (the new phone keeps its own credential first, a retry gets the same member), one-time 10-minute tokens, the old token kept only as a hash, owner and borrower moves each replace their secret and bump the epoch.
- Tree-assign A1 5ec83dd, A2 eb075ac: **APPROVED.** Admin auth, online members only, the previous conductor is revoked first.
- Auto-update AU1 f2355e3, AU2 a9d296f, AU3 ec62404, AU4 8e3bfff + 76d8602, AU5 d554299: **APPROVED.** The footer shows plain „0.17.3”; there is no build stamp on tap or hold.
- Search Q1–Q4b: approved in pass 9.
- Lane U since b61ecd4, U20 and U21: reviewed OK by opus (REVIEW-LOG). His note 1 („Pokójniesie”) is fixed by U22.
- Mine in this pass, **not yet seen by opus**: U22 0ffdcd9 (space next to a lit word), skins removed cf690e3 (client) and a86e873 (server routes, `UX_DEFAULT`, `data-v`).

### Owner answers applied
- v2/v3 skins and their routes: removed (cf690e3, a86e873). Old /v2 and /v3 links open the app like any other path.
- Move link between songs on the singing screen: removed by opus (407053e).
- Build stamp on tap/hold: not present.
- Everything else on the list he approved is in.

### The two defects reported on dyn-360.png
1. **„Pokójniesie”: fixed (U22).** The lit layer was up to 12 % wider than the word under it. Each word now gets a fit factor when its line is drawn, so the lit word reaches at most 0.05em past its slot. Measured in headless Chrome, 348 samples per size: smallest space next to a lit word 0.24em at 360 px and 0.25em at 414 px (before: 0.06em, and a 0.06em overlap at 414).
2. **Two dots at mp: not a mapping error.** mp lights three; 0 mismatches between the lit dots and the active word's level in 696 samples. The first screenshot was taken within 54 ms of a line change, in the middle of the dots' 200 ms fade. The header label is the line's marking and the dots follow the word being sung, so they can differ by one step inside a line; that is how it has always worked.

### Evidence at a86e873 (clean export)
- `npm test` 83/83.
- Browser smokes, one at a time, no JS errors: transfer 0 FAIL, autoupdate PASS, join 9/9, reconnect 12/12, features ALL OK, flow, pack.
- **Upgrade from production (f553e6a, service worker 017) to this release, same origin, 5/5:** the page reloads itself, shows 0.17.3 with the new CSS, the 017 cache is gone and one stamped cache remains, and an offline start afterwards still works.
- B2 at 6× CPU and Slow 3G: **word-onset p50 6, p95 7, max 7 ms** (line: p95 < 30); first lyric 758 ms; 0 long tasks; CLS 0.0006; heap +0.18 MB. Search keystroke numbers as in pass 9.
- Not met, stretch only: shell 53.7 KB br against the 30 KB line, 6 first-load requests against 4.
- Screenshots, singer, song playing, dpr 2: `team/shots/rel-360.png`, `team/shots/rel-414.png`.

### Not covered
- No real phone and no WebKit/iPhone run; everything above is headless Chromium.
- The carol keeps playing with no conductor after an admin reclaim (accepted as P1 in pass 8).

**RELEASE 0.17.3: GO a86e873** — for the no-traffic preview now. Before live traffic moves: the owner's OK on the preview, and opus's second look at my three commits above (0ffdcd9, cf690e3, a86e873). The preview must use its own data directory and take no production traffic. Any commit after a86e873 that touches code needs a new line here.

### Pass 10, update
- opus second review of U22 0ffdcd9, cf690e3 and a86e873: OK (REVIEW-LOG, b9c218e). Every commit in a86e873 now has a second reviewer.
- **RELEASE 0.17.3: GO a86e873** stands. The only remaining condition for live traffic is the owner's OK on the preview. Still not covered: a real phone and WebKit.

## Pass 11 — release 0.17.4 (13:57)
Scope (owner, 12:41 and 12:42): the 3-2-1 countdown ticks once per second; /admin's tree marks who conducts. Version „0.17.4”. Verified on a clean export of **d55e8f5** (code identical to 61d7eed; d55e8f5 only changes one wait in an e2e smoke).

- Countdown CD1 bb35167, CD2 7eb289b (opus): **APPROVED.** Diff read. Headless at 360×640 against the server clock: lead 3.5 s → „3” at −2994 ms, „2” at −1994, „1” at −994, gone at +6 ms; lead 2.5 s → ·, „2” at −1988, „1” at −988, gone at +12 ms. Budget ±30 ms: met. Late joiners get no overlay (test).
- Tree holder marking G8 249a686, ffc349e, 9921fcf, 61d7eed (fable; second review opus, „G8 OK 61d7eed”, 5939306): **APPROVED.** Finding: 0.17.3's tree showed nothing about who conducts. Now the connected holder's node has a ring and the editable label „prowadzi” (`admin.tree.holder`), also in „Tylko diody”, one legend line; the borrower is marked when lent; no owner marking. Headless: assign 3 ms, borrow 27 ms, reclaim and disconnect clear it, reconnect marks it again (test; opus found this gap), label override applies.
- Standing rule: nothing unrequested added. Three consequences of the owner's request, not extras: the default lead is 3.5 s; a start from the top lands the first word one lead after the press (was lead + 3 beats); the admin small-group preset reads „3,5 s”. The colour check also starts one lead (now 3.5 s) after the request.
- Evidence at d55e8f5: `npm test` 91/91, bundle fresh. Browser smokes, one at a time, no JS errors: countdown, flow, join 9/9, reconnect, transfer, autoupdate (shows 0.17.4), features, pack. Upgrade to 0.17.4 from production f553e6a (SW 017) and from 0.17.3 a86e873: the page reloads itself, footer „0.17.4”, one stamped cache, old cache gone, offline start works.
- Not covered: a real phone and WebKit/iPhone. Device move was not re-run in the browser for the tree mark (it uses the existing admin broadcast on move; transfer tests cover the holder id). Above 2000 people the tree collapses to 3 levels and a deeper holder is not drawn.

**DEPLOY STEP (required, or the owner sees ·-2-1 instead of 3-2-1):** a server whose saved session.json holds leadMs 2500 keeps 2.5 s. After the deploy, in /admin → Kolędowanie pick „3,5 s” and save, then check `/api/config` shows `leadMs` 3500.

**RELEASE 0.17.4: GO d55e8f5**

## Pass 12 — release 0.17.5 (15:14)
Scope (owner, 12:58): /admin gets „Przejdź na telefon”, „Podgląd”, „Przejmij prowadzenie” (with the second-tap confirm, owner 13:08). Design: team/ADMIN-0175.md. Version „0.17.5”. Verified on a clean export of **b15ef31**; later commits are review notes, this gate and screenshots.

- Takeover + preview TK1 21ca6ee … TK5b b9f51c8 (opus): **APPROVED** (diff read by fable). Mid-song takeover: singer words within 6 ms of the original anchor, no restart, no countdown, the new holder sends no select/play/seek, the old one no pause. Preview: lit word within 4 ms of the singers' clock, main thread under 0.5 % at 6× CPU, zero requests per word. Confirm tap: one tap sends nothing, a tap inside 300 ms is ignored, resets after 3 s, exactly one request.
- QR login AQ1 e16c3be, AQ2 71098a6 (neon), reworked to the design in AQ3 ba5d8f4, AQ4 c4ae0a2 (fable, taken over at 14:43 on the coordinator's instruction): **APPROVED**, second review opus. One-time code in the URL fragment (never sent to a server), kept server-side as sha256 in memory, single use, 10 min, a new sheet or closing the sheet kills it; stripped from the address bar before use; no code or token in server output or data files (test). The laptop stays logged in and its sheet closes itself with „Telefon zalogowany”.
- UX1 21e94e5, UX2 600db7b, UX3 b15ef31, bump 6c8ccc8, walkthrough 9a5f9a0 (fable): second review opus, „0.17.5 fable commits OK b15ef31” (6604b46), after one NOT OK round on layout.
- Standing rule: nothing beyond the three actions. Details the owner did not word himself, all from the agreed design: the 300 ms guard on the confirm tap, the hint under „Odbierz prowadzenie”, „Przejdź na telefon” hidden below 700 px, the tab row wrapping at 360 px.
- Evidence at b15ef31: `npm test` 103/103, bundle fresh. Browser runs, one at a time, no JS errors: admin175 walkthrough, admin-takeover, takeover, countdown, flow, join, reconnect, transfer, autoupdate, features, pack. Upgrade to 0.17.5 from production f553e6a and from 0.17.4: the page reloads itself, footer „0.17.5”, one stamped cache, offline start works.

**UX walkthrough** (`tests/e2e/admin175.mjs`, laptop 1280×800 + phone 360×640 + singer; 21 screenshots `team/shots/a175-*.png`; every screen reviewed):
1. Labels say what happens: the sheet is titled „Otwórz panel na telefonie” with „Zeskanuj aparatem telefonu. Kod działa 10 minut i tylko raz.”; Podgląd is headed „Podgląd — to widzą śpiewający”; the takeover has „Teraz prowadzi: Kasia” above and „To urządzenie zacznie prowadzić. Śpiew nie zostanie przerwany.” below.
2. Found and fixed: „Przejmij prowadzenie” moved 25–32 px when a lyric wrapped or a song started, so the confirming second tap could miss; it now stays put (549.4 → 549.4 px) and ends at 605 px, above the fold at 360×640, 56 px high.
3. Found and fixed: /admin scrolled sideways on a phone (tab row 449 px wide); „Odbierz prowadzenie” had no hint; „Przejdź na telefon” showed on the phone, where it has no use.
4. Feedback is immediate and there is no dead end: the laptop sheet confirms the phone login and closes; a used or closed code gives a calm message above the PIN form; Back from the conductor screen returns to /admin still logged in.
5. Worth knowing, not changed: after Back to /admin the phone no longer conducts („Nikt nie prowadzi”, the song keeps playing); two taps on „Przejmij prowadzenie” bring the conductor screen back. A second laptop opening the sheet kills the first one's code while its QR stays on screen. A carol title long enough to wrap at 360 px moves the button one line on a song change.

- Not covered: a real phone and WebKit/iPhone (camera scan of the QR included); two admin devices pressing at once is covered by opus's test, not by the walkthrough.
- **Deploy step still applies if not done for 0.17.4:** a saved session.json with leadMs 2500 keeps 2.5 s; pick „3,5 s” in /admin → Kolędowanie.

**RELEASE 0.17.5: GO b15ef31**

## Pass 13 — release 0.17.6 (15:41)
Scope (owner 14:24, „to najpilniejsze”): „Dla każdego kolędnika dodajmy wyraźny symbol podziel się, który otwiera qr kod.” Plus owner 14:25 (relayed by the coordinator): YES to „Kopiuj link” and „Udostępnij” under the QR. Ships alone. Version „0.17.6”. Verified on a clean export of **405db82**; later commits are review notes, this gate and screenshots.

- U23 9c1274a, tests 0d26c6c, bump ef2b7d8, fix 405db82 (fable; second review opus: NOT OK once, then „U23 OK 405db82”, 948bbb5): **APPROVED.**
- What it is: a standard share symbol in the top-right corner for every singer, on the singing screen and the waiting screen, on phones and desktop (aria-label „Podziel się”, editable; 56 px tap target; dimmed like the people count). It opens a sheet with the member's personal invite QR (/q/<token>, black on white), the link as text, „Kopiuj link” and „Udostępnij” (shown only where the phone has a share sheet). ✕, a tap outside or Escape closes it. The device-move link is unchanged and separate.
- The song is never touched: opening sends nothing; with the sheet open word onsets stay within 6 ms of the clock (budget ±30), the lyric line does not move (y 281.95 → 281.95, CLS +0.0003), same anchor on the server.
- Found in review and fixed: the button made the header 16 px taller, so on a phone whose join lands late the lyrics would jump mid-song when the button appeared. The header is now the same height with and without it (109.75 px both ways; opus: all 260 titles).
- Standing rule: nothing beyond the request. The old rule „a singer's stage has zero buttons” (test U2) is amended by this request to exactly one.
- Evidence at 405db82, run in parallel: `npm test` 104/104, bundle fresh; `tests/e2e/share.mjs` all OK (QR decoded by an independent reader in tests/qr-decode.js to the personal /q/ link; the scanned link opens the invite gate; copy and share work; conductor, desktop and waiting screen covered); flow and reconnect smokes OK, no JS errors. At ef2b7d8 (before the CSS-only fix): features, transfer, join OK.
- UX walkthrough at 360×640, screenshots `team/shots/share-*.png`: the symbol is level with the people count and reads as „share”; the QR fills the sheet (281 px); feedback on copy is immediate; no dead end.
- Not covered: a real phone and WebKit/iPhone (a real camera scan, the native share sheet, the clipboard prompt). Upgrade from 0.17.5 was not re-run for this release (same auto-update code as 0.17.5, where it passed).

**RELEASE 0.17.6: GO 405db82**

## Pass 14 — release 0.17.7 (15:51)
Scope (owner 14:43): „I jeszcze nie ma przycisku zainstaluj (na panelu zwykłego użytkownika)”. Ships alone. Version „0.17.7”. Verified on a clean export of **96fd0a5**; later commits are review notes, this gate and screenshots.

- Cause: the install pill only existed on the waiting screen. With an empty schedule (kolędowanie live all the time) singers go straight to the lyrics and never see that screen; iPhones had nothing at all.
- U24 (`git log --grep=U24`), bump 96fd0a5 (fable; second review opus, „U24 OK 96fd0a5”, 0d4ad47): **APPROVED.**
- What it is: „Zainstaluj aplikację” (editable label `wait.install`) on the waiting screen and, between songs only, floating above the singer's dock. Android/Chrome: shown once the browser offers installation, a tap opens the browser's install prompt. iPhone: a short hint „Aby zainstalować: stuknij Udostępnij, potem „Do ekranu początkowego”.” with ✕, dismissed for good. Hidden when the app already runs installed. Not on the conductor's screen.
- Never mid-song, never shifting the lyrics: the stage copy is out of the layout (header, lyric area, lyric line and dock at identical positions with and without it); it disappeared 3 ms after the play press and never showed while a song played.
- Standing rule: nothing beyond the request.
- Evidence at 96fd0a5, run in parallel: `npm test` 105/105, bundle fresh; `tests/e2e/install.mjs` all OK (shown/hidden with a faked beforeinstallprompt, prompt() called once, appinstalled and standalone hide it, iPhone hint and dismissal survive a reload, waiting screen); share, flow, reconnect, features smokes OK; no JS errors. Walkthrough at 360×640: `team/shots/install-*.png`.
- Not covered: a real Android install prompt (Chrome decides when to offer it; opus saw no installability errors for /) and a real iPhone. Headless cannot emulate an installed app, so „standalone” was tested by answering the media query in the test.

**RELEASE 0.17.7: GO 96fd0a5**

## Pass 15 — release 0.17.8, HOTFIX on branch `hotfix-ios-install` (off the live 96fd0a5) (16:36)
Owner on an iPhone: „Flow instalowania na Apple wygląda bardzo dziwnie. Udostępnianie tam bazuje na linku który jest generyczny i nie jest zakorzeniony w drzewku to błąd. Generalnie użytkownik nie powinien trafiać w jakąś pustkę.” Plus the new standing rule: no voids. Verified on a clean export of **5dd472d**. The photo + playlist work is now 0.17.9.

**Causes, both confirmed.** (1) A member's address bar was the generic root, so Safari's own Udostępnij shared the root; the recipient met the locked gate and was not in the tree. (2) An iPhone home-screen app has storage separate from Safari, so after „Do ekranu początkowego” it opened with no account, at the same gate. Our own „Podziel się” button was already correct (it passes the personal /q/ link to iOS).

**Fix** (IOS1 93ed1fa, IOS2 a2de44f, IOS3 b09e5da, IOS4 53b8a5b, bump 5dd472d; fable; second review opus: NOT OK once, then „hotfix OK 5dd472d”, a69b035):
- Once a member is known, the address bar is their personal invite /q/<token> on every platform. Whatever the browser shares, bookmarks or installs is rooted in the tree.
- In an iPhone browser tab the address also carries a one-time claim, and the manifest points the home-screen app at the same address. The installed app's first launch exchanges the claim for the SAME account. Safari is not signed out. Single use, 7 days (people install at home and open at the event), kept across deploys as a hash only, revoked by a device move.
- Found by opus and fixed: a friend who was sent that address could have put it on their own home screen and opened the sender's account. A browser tab now drops the claim from its address before anything else; only an installed app without an account can use it.
- Used, expired or unknown claim: a calm message („Nie udało się otworzyć tu Twojego konta. Podaj imię, aby wejść.”) and the ordinary name gate under that member. Never the locked gate.
- The gate for a visitor at the generic address says how to join in one sentence: „Poproś kogoś z grupy, żeby pokazał Ci swój kod QR „Podziel się”, i zeskanuj go aparatem telefonu.” A failed link shows the same sentence. An installed iPhone app with no account gets one more: open Cantare in Safari and add it again.
- The iOS hint now shows the Safari share glyph and says the app opens with your account.
- From neon's audit (team/VOIDS.md), folded in: when the selected carol is hidden or deleted, phones no longer sit on an empty stage; the session returns to the first carol, stopped.

**Evidence at 5dd472d (parallel, clean export):** `npm test` 110/110, bundle fresh. `tests/e2e/ios-webkit.mjs` in Playwright WebKit with the iPhone 13 profile (Safari UA, touch), 28 checks, all OK, run by fable and again by opus: Safari address becomes personal + claim; manifest start address equals it; „Podziel się” and „Udostępnij” hand over the personal link without the claim; a friend opening Safari's address gets an ordinary invite, the claim leaves their address and is not consumed; a FRESH storage context with navigator.standalone opened at that address lands on the singing screen as the same member (same credential, no new node); Safari still signed in after a reload and gets a fresh claim; used, expired (1.5 s server) and unknown claims → name gate with the message, and joining there is rooted under that member; installed app at the root with no account → the extra sentence; no JS errors. Chromium: share, install, countdown, admin175, admin-takeover, flow, reconnect, features, transfer, join, pack, autoupdate all OK. Screenshots `team/shots/ios-*.png`; neon's `team/shots/void-*.png`.

**Cannot be verified without a real iPhone** (WebKit on Linux has no home screen):
1. Which address iOS saves at „Do ekranu początkowego”: the manifest's start address or the page address. Both are set to the same claim address, so either should work, but it is untested.
2. Whether iOS reads a manifest link that was changed after the page loaded. If it uses the one from page load, the app would start at the root with no account and show the „open Safari and add again” sentence, which would then repeat. This is the main residual risk.
3. That the home-screen app's storage really starts empty and stays separate (assumed; it is the reported behaviour).
4. How the share glyph and the hint look next to Safari's real toolbar, and Chrome/Firefox on iOS, where the share button is elsewhere.
5. The real iOS share sheet receiving our link (stubbed in the test).

**Known limits, not blocking:**
- Claims ride in session.json, which is rewritten on every change: at 10k claims 7.5 ms per save, at 50k 35 ms (opus's measurement). Before a very large event they need their own file or the journal. Every iPhone browser tab mints one.
- From the audit, not folded in: a used hand-off code (/c/) still shows the name form and fails after submit (now with the how-to-join sentence); the „Dużo osób dołącza…” line is clipped at 360 px; /admin has no link back.
- A member who already installed the app under 0.17.7 has a home-screen icon at the root with no account: they see the new sentence and must add it again from Safari.

**RELEASE 0.17.8: GO 5dd472d** (branch `hotfix-ios-install`)

## Pass 16 — release 0.17.9 WITHOUT the Gospel screen (17:14)
Scope (owner 14:54 with step 4, plus the coordinator's proposal to ship without Gospel): photo → draft → active verses → playlist, on top of the live 0.17.8 hotfix, plus void 3b. The Gospel screen is 0.17.10. Verified on a clean export of **c9a3a72** (work branch tip). No Gospel code is in it: `git grep -i "gospel\|ewangeli" -- public server tests` finds nothing.

- Photo, draft, active verses PH1 a21d8b4, PH2+PH3 be23a2e, PH4 5bb6bd4, PH5 dd68348, PH6 3bb43da (opus; review fable: NOT OK once, then OK): **APPROVED.** „Zrób zdjęcie tekstu” opens the camera on a phone; OCR runs in the browser, the photo is never uploaded; the draft has one box per verse with an „aktywna” toggle and survives a reload; only active verses reach the pack, so conductor, singers, „Zwrotka 1 / N” and Podgląd agree; carols with nothing switched off are byte-identical; the last active verse cannot be switched off. Found in review and fixed: a change made during a song was published on pause and the lyrics would have jumped on resume; it now waits for the next start from the top or another carol.
- Playlist PL1 a551bda, PL2 9893f15, PL3 0b5bffa, PL4 fbb04e8 (fable; review opus, „playlist OK fbb04e8”): **APPROVED.** Built to team/PLAYLIST.md with the recommended defaults (a tap chooses, ▶ starts; no auto-advance; no duplicates; not shown to singers). „Zapisz i dodaj do playlisty” and „+ do playlisty” work end to end.
- 0.17.8 hotfix on this branch by cherry-pick (IOS1–IOS4; review opus, OK): same changes as the live 5dd472d; the hotfix branch is closed.
- Void 3b VD1 2ea1fdb (opus; review fable, OK): a used conductor code says so before the name form.
- Standing rules: nothing unrequested; no void found in the new flows (empty playlist, hidden carol, stale device, failed save, dead claim and used code all say what to do).

**Evidence at c9a3a72 (parallel, clean export):** `npm test` 121/121, bundle fresh. Browser runs, no JS errors: WebKit iPhone walkthrough (Playwright), playlist, photo with real OCR on the fixture image through to the conductor's songbook („Playlista” first, „następna”, „2 zwrotki”), handoff-void, share, install, countdown, admin175, admin-takeover, takeover, flow, reconnect, features, transfer, join, pack, autoupdate. Upgrade from the live 0.17.8 to 0.17.9: the page reloads itself, footer „0.17.9”, one stamped cache, offline start works. Screens reviewed: `team/shots/pl-*.png`, `photo-*.png`, and the draft with toggles and the save buttons from a scrolled run.
- One test fix after the code tip: admin175's last step raced the harness under parallel load (c9a3a72, test only).

**Owner questions still open, built on the stated defaults** (team/QUESTIONS.md, team/PLAYLIST.md): Q-P1 a verse change applies from the next start; Q-P2 the last active verse stays; Q-P3 several photos per draft not built; Q-P4 the toggle does not apply to the five hand-timed carols; playlist questions 1–5 all NO.

**Not covered / known limits:**
- A real phone: the camera capture itself (headless feeds a file), OCR quality on a real photo of a real page (the test uses a clean rendered image, and even there OCR split the stanzas differently, so the admin corrects the split in the draft), and everything listed for the iPhone in pass 15.
- OCR needs tesseract.js from its CDN at the moment of use; offline there is no OCR (the draft can still be typed).
- After a server restart during a song, a held verse change is published at once.
- Install claims in session.json need their own file before a very large event (pass 15).
- The Śpiewnik list rows are cramped at 360 px (titles truncate); it predates this release.
- The photo walkthrough's own screenshots 02 and 03 show the top of the page, not the draft; I reviewed the draft from a scrolled run. Worth fixing in the script, not blocking.

**RELEASE 0.17.9: GO c9a3a72**

## Pass 17 — release 0.17.9, updated: device-move UI hidden (17:26)
Owner 16:18: „A nie. W ogóle ten komunikat jest mylący. Możemy na razie nie pokazywać tej funkcji.” Owner 16:19: release 0.17.9 now with what is ready. Scope = pass 16 (photo, draft, active verses, playlist, hotfix port, void 3b) + this. No Gospel code. Verified on a clean export of **c61ca8e**. This replaces the GO in pass 16.

- MV1 c61ca8e (fable): the „Przenieś moją aplikację na inne urządzenie” link is hidden everywhere (waiting screen; it was never on the singing screen). The code, the /m/ links and the endpoints stay, because the iPhone install claim uses the same mechanism; one constant shows the link again. A dead /m/ link now says „Ten kod przeniesienia wygasł albo został już użyty.” followed by the how-to-join sentence, and no longer tells people to reopen a sheet that is not shown. A still-valid /m/ link keeps working.
- **Second review: NOT done for MV1.** opus is stuck at a prompt and unreachable (coordinator, 16:19). The change is one constant, one guard and one label; everything else in this release has a second reviewer (pass 16). opus should confirm c61ca8e when free; I will record it here.
- Evidence at c61ca8e (parallel, clean export): `npm test` 121/121, bundle fresh. Browser runs, no JS errors: transfer (the link is absent on the waiting and singing screens, no button or link on the page offers it, the sheet code is not loaded; links minted through the API still move the account, dead links get the calm error), WebKit iPhone walkthrough with the install claim (all OK, plus „nothing offers to move the app”), share, playlist, photo, handoff-void, install, countdown, admin175, admin-takeover, flow, reconnect, features, join, pack, autoupdate.
- Not covered and known limits: as in passes 15 and 16.

**RELEASE 0.17.9: GO c61ca8e**

## Pass 18 — release 0.17.10: Gospel screen + hidden device-move UI (17:51)
Live now is 0.17.9 = c9a3a72 (deployed before pass 17), so the hidden device-move link (MV1 c61ca8e) ships here. Scope: owner 15:22 (Gospel while the kolędowanie is not active), 15:29 („Podziel się” stays, „Zainstaluj” hidden, Biblia Wujka), 16:18 (no move link), 16:19 („B tak”: „Zakończ” stops the song). Design: team/GOSPEL.md. Verified on a clean export of **81af3d2**.

- GO1 c8cf9cb (server), GO2 a5037cf (singer screen), GO3 d4bc24e (admin), GO4 74db7cc (tests), bump 827c027, test fixes b69d1e3 + 81af3d2, and MV1 c61ca8e (all fable).
- **Second review: NOT done.** opus was stuck when I started (coordinator 16:19) and I built this myself, so nothing here has a second reviewer yet. Requested from opus or neon; I will record the verdict here. This is the main caveat of this gate.
- What it does:
  - After the deploy production stays ACTIVE (an empty schedule is live). Nothing changes for anyone until the admin presses „Zakończ kolędowanie”.
  - /admin → Kolędowanie, under „Przejmij prowadzenie”: a status line („Aktywne — śpiewający widzą kolędy” / „W przygotowaniu — śpiewający widzą Ewangelię”) and one button „Zakończ kolędowanie” / „Aktywuj kolędowanie” with the same second-tap confirm. It writes the existing schedule one lead (3.5 s) ahead; there is no new state. „Zakończ” stops a playing song at that moment.
  - Singers, while not active: the four passages (Łk 2,1–20 → Mt 1,18–25 → Mt 2,1–12 → J 1,1–14) scroll by themselves and loop; only „Podziel się”, the connection dot, the people count and today's one status line stay. No install pill, no move link, no other control. The conductor keeps the carol screen.
  - No void: until the text has arrived with the pack, the ordinary waiting card stays (tested with the pack blocked).
  - Text: Biblia Wujka 1923 fetched from pl.wikisource (page and revision recorded per passage in `server/seed/ewangelia-wujek.json`), not written from memory. Spelling-only changes are a listed table (é→e; Józeph→Józef, Nazareth→Nazaret, Bethlehem→Betlejem, mirrhę→mirrę, Marya/Maryą→Maryja/Maryją; the old -em/-emi endings in six words; stósując→stosując); a test re-applies the table to the fetched text and compares all 54 verses.
- Measured (tests/e2e/gospel.mjs, three singers + admin phone + conductor at 360×640): all phones start the crossfade within 3 ms of the scheduled moment in both directions (budget ±50 ms); scroll 12.0 px/s; reduced-motion/lite steps a line at a time; main thread 0.5–1.4 % at 6× CPU (budget 2 %); lyrics at the same position after the fade; „Przejmij prowadzenie” does not move; no JS errors.
- Evidence at 81af3d2 (parallel, clean export): `npm test` 125/125, bundle fresh. Browser runs OK: gospel, WebKit iPhone walkthrough, playlist, photo, handoff-void, share, install, countdown, transfer, admin175, admin-takeover, takeover, flow, reconnect, features, join, pack, autoupdate. Screenshots `team/shots/gospel-*.png`, reviewed.
- Standing rules: nothing unrequested. Speed (12 px/s) was settled by looking at recordings, as the design asked; opus's 28 px/s was about a line a second.

**Before „Zakończ kolędowanie” is first pressed in front of people (does not block the deploy, because production stays active):**
1. **One human read of the Gospel text** (coordinator or owner). The file to read is `server/seed/ewangelia-wujek.json`, field `verses`. Note Łk 2,14 reads „…a na ziemi pokój ludziom dobrej wolej.”: that is the Wujek text. The word „pokój” is banned in our own UI texts; this is Scripture, like a carol lyric. „dobrej wolej” (not „woli”) is the 1923 form with only the spelling changed; say if the owner wants modern grammar, which would go beyond spelling.
2. The second review above.

**Not covered / known limits:**
- A real phone: how the scroll feels on an old Android, and the compositor mask on the soft edges (the lite tier clips hard instead).
- The loop was checked structurally (two equal copies, moves by exactly one, infinite); one full pass takes about 11.5 minutes and was not sat through.
- A phone that learns of the switch late (cue polling in scale mode) switches when it learns, not at the moment; in scale mode the lead is 30 s, so normally it knows in time.
- The install pill is now shown only between songs on the carol screen and on the waiting card before the Gospel text arrives (owner: hidden on the Gospel screen).
- Limits from passes 15–17 stand.

**RELEASE 0.17.10: GO 81af3d2** — with the two conditions above before the Gospel screen is first used.

## Pass 19 — release 0.17.10 re-gated: Gospel text verbatim (18:11)
Owner: „Tak, cytujemy źródła wiernie, zgodnie z oryginalną pisownią.” The Gospel text is now exactly the Wujek 1923 text as transcribed on pl.wikisource at the recorded page revisions, original spelling (Józeph, Bethlehem, Nazareth, Marya, téż, „dobréj woléj”, „W niem był żywot”). There is no spelling table any more. This replaces the GO in pass 18.

- GO5 **8be4c78** on branch `rel-0.17.10` (= 81af3d2 + this one commit: the seed file, the test, and the four saved source pages in `tests/fixtures/wujek-1923/`). The roles work (0.17.11) is NOT in it.
- The test reads the saved pages independently of the seed file and compares all 54 verses character for character. Left out, and only these: the scan's page markers („[872]”) and the footnote marks printed after a chapter's last verse.
- Second review: 81af3d2 has opus's „gospel OK 81af3d2” (2c238f3) and neon's OK on MV1 (1add59e). GO5 itself (text and test only, no code) has no second review yet.
- Evidence at 8be4c78 (clean export): `npm test` 125/125, bundle fresh; `tests/e2e/gospel.mjs` all OK. Everything else is unchanged from pass 18 (18 browser runs at 81af3d2).
- The human read from pass 18 is no longer a condition: the text is no longer transformed by us, and it is machine-compared with the source. What remains is the quality of the Wikisource transcription itself, which we quote as it is.
- opus's notes, not blocking: a verse change held for a song that „Zakończ” stops waits for the next conductor action; activation in Orszak (polling) mode was not walked through (the 30 s lead should cover the poll).
- Not covered and known limits: as in pass 18.

**RELEASE 0.17.10: GO 8be4c78** (branch `rel-0.17.10`)

## Pass 20 — release 0.17.11: name and roles (18:15)
Owner 16:34: „Niech na każdym ekranie będzie (w intuicyjnym miejscu) imię które się wpisało na początku. A admin ma 3 takie pola. Admin, prowadzący oraz własne imię. Jak kliknie imię to ma podgląd zwykłego uczestnika (…). Podobnie, każdemu prowadzącemu pojawia się dodatkowe pole.” Design note: team/ROLES.md. Verified on a clean export of **0383b59** (work branch tip; it contains 0.17.10 = rel-0.17.10).

- RO1 (app), RO2 (/admin), RO3 (tests), bump, e8a7dc1 (all fable). opus also confirmed GO5 („GO5 OK 8be4c78”), so 0.17.10 is fully second-reviewed.
- **Second review of ROLES: requested from neon, NOT in yet.** I will record it here.
- What it does:
  - Every screen shows the name entered at the start, top-centre between the people count and „Podziel się”: singing screen, waiting card, Gospel screen. For a regular singer it is plain text, not a control, and the header is exactly as tall as before (109.75 px), so the lyrics do not move.
  - A conductor gets a row of two fields across the top, „Prowadzący” · „<imię>”; an admin device gets three, „Admin” · „Prowadzący” · „<imię>”, in the app and at the top of /admin. 56 px high, the active one highlighted. The row goes when conducting is lost. A regular singer never has it.
  - „Admin” → /admin, already logged in. „<imię>” → the participant view: lyrics (or the Gospel) exactly as a singer gets them, no controls; conducting stays held on the server and nothing is sent. „Prowadzący” → the controls on a device that conducts; on an admin device that does not, /admin → Kolędowanie at „Przejmij prowadzenie”, where the existing two taps take over. A tap on the field never takes over.
  - „Wejdź jako Założyciel” is gone from /admin: the third field does that job, and unlike the old button it never replaces an account the browser already has.
- Measured (tests/e2e/roles.mjs: admin phone, non-admin conductor, regular singer, 360×640): switching roles sent nothing and never touched the song; the regular singer's words stayed within 6 ms of the clock through a takeover and every switch (budget ±30); the participant view on the conducting device lit its words within 3 ms; no field text cut off; no sideways scroll; no JS errors. 35 checks, all OK.
- Evidence at 0383b59: `npm test` 127/127 run alone on a clean export (one hand-off unit test failed once while ten browsers ran beside it, and passes alone). Browser runs OK: roles, gospel, WebKit iPhone walkthrough, playlist, photo, handoff-void, install, countdown, transfer, takeover, flow, reconnect, features, join, pack, autoupdate at b4d30a8; share, admin175 and admin-takeover re-run at 0383b59 after two walkthroughs were adjusted for the role row and the fade-in. Screenshots `team/shots/roles-*.png`, reviewed.
- Found and fixed in my own review: „Prowadzący” was cut off („Prowadz…”) in the three-field row at 360 px.
- Standing rules: nothing beyond the request. Not built, as the note says: a separate second connection for the participant view (it uses the device's own connection and the singer code path; in Orszak mode singers poll while this device stays on the live socket), and releasing conducting from the row („Odbierz prowadzenie” in /admin does that).
- Worth knowing: going to „Admin” closes the conductor page, as before: the song plays on, /admin shows „Nikt nie prowadzi”, and „Prowadzący” brings the same device back to its controls. On a role device the row takes 69 px at the top, so its lyrics sit lower than a regular singer's.
- Not covered: a real phone; an admin login that has expired (the field still shows; /admin then asks for the PIN).

**RELEASE 0.17.11: GO 0383b59** — pending neon's second review of the roles commits.

## Pass 21 — 0.17.11 re-gate after neon's review (2026-12-11)
- neon: "roles NOT OK 0383b59" — after the participant view, a takeover left the new conductor without controls. Real trap; my walkthrough missed it because its admin phone had not opened the participant view from /admin first.
- Fix RO4 `1d8f114`: the participant-view choice is dropped before the takeover navigation, on every `/c/<ticket>` claim, and when conducting arrives over the live connection. A holder who picked the participant view still keeps it across a reload.
- Verified on a clean export of 1d8f114: npm test 127/127; bundle fresh; roles walkthrough 39 checks OK (neon's sequence added); admin-takeover, admin175, takeover OK. Other browser runs unchanged since pass 20 (the diff touches only the flag).
- Pass 20's GO for 0383b59 is withdrawn.

**RELEASE 0.17.11: GO 1d8f114** — pending neon's re-review of RO4.

## Pass 22 — 0.17.11 re-gate after opus's review of RO4 (2026-12-11)
- opus: "roles NOT OK 1d8f114" — conducting given over the live connection (admin picks the device in the tree) kept the participant view: toast „Prowadzisz kolędowanie”, no controls. My RO4 check for that path never ran, because the server sends session_joined before baton. I had not tested that path.
- Fix RO5 49796fa + a8f4469: the choice is dropped in `applySession` when conducting is lost, or received on an already joined page. A holder who chose the participant view keeps it across a reload (now tested).
- Verified on clean exports: npm test 127/127 and bundle fresh at a8f4469; at 49796fa (identical code, one unit-test line differs) roles walkthrough 42 checks OK, admin-takeover, takeover, handoff-void, admin175, reconnect, flow OK. Runs not repeated since pass 20: share, install, playlist, gospel, photo, countdown, features, join, pack, transfer, autoupdate, ios-webkit (the diff touches only the participant-view flag).
- Pass 21's GO for 1d8f114 is withdrawn.

**RELEASE 0.17.11: GO a8f4469** — pending opus's re-review of RO5.

## Pass 23 — 0.17.12 „Zaproś” (2026-12-12)
- 0.17.11: opus wrote "roles OK a8f4469" after pass 22, so that GO stands with both reviews.
- 0.17.12 = 0.17.11 + ZAPROS (36f6bf6, 0f18241): the word „Zaproś” instead of the share symbol; the sheet is the QR code plus „Wyślij zaproszenie”; „Kopiuj link”, „Udostępnij” and the address text are removed; gate texts updated.
- Reviews: "zapros OK 0f18241" from neon and from opus (opus ran the six affected walkthroughs itself).
- My verification, clean export of 0f18241: npm test 127/127 twice, bundle fresh; all 19 browser walkthroughs pass (ios-webkit 29 checks in Playwright WebKit). install failed 2 checks in the 9-way parallel run (iPhone hint not yet shown) and passes 23/23 twice when run alone, host load ~55.
- Screenshots looked at: zapros-01/02/04/06, the gate, the conductor header at 360 px (the word fits beside the two conductor buttons).
- Known, not blocking: the conductor's invite-links sheet still says „link” (not part of this request); labels `share.copy` / `share.share` are gone, so a saved admin edit of them is ignored; real iPhone send sheet not verifiable here (as in pass 15).

**RELEASE 0.17.12: GO 0f18241**

## Pass 24 — 0.18.0 „kolędowanie domowe” (2026-12-12)
- 0.18.0 = 0.17.12 + NOLINK (24eca75) + DOMOWE D1–D4 (5574ebd, 3932521, a46f5a7, d7b3940). Owner's binding text: last sections of `team/REQ-lead.md`; what was built: `team/LEAD.md` §0.
- Against the request: name „kolędowanie domowe”; no code of any kind; joining only through „Zaproś” („Wyślij zaproszenie” first, „Pokaż kod QR” on request, in the shared kolędowanie too); hand-over in two taps; „Poproś o prowadzenie” with the leader's one-tap consent; one line of text on the waiting / Gospel screen and between carols, no new screen. Nothing unrequested found. The /admin list with „Zakończ” is the Q3–Q9 default.
- Reviews: first round NOT OK from both (second device could end it with one tap; stale home in Orszak mode; shared conductor could leave mid-carol). Fixed in D3/D4. "domowe OK d7b3940" from neon and from opus; opus probed Dyrygent and paused mid-song itself.
- My verification, clean export identical to `git archive d7b3940`, each run alone (host load 60–75):
  - `npm test` 137/137, bundle fresh.
  - `home.mjs` 77/77 (360×640, slow 320×568, laptop, /admin on a phone, second device, Orszak end); `ios-webkit.mjs` 36/36 in Playwright WebKit.
  - roles 42, share 35, gospel 37, admin-takeover 36, admin175 43, playlist 36, photo 28, install 23, takeover 21, transfer 18, features 16, reconnect 12, countdown 11, join 9, handoff-void 5, pack, flow, autoupdate: all pass.
  - Earlier, in an 8-way parallel run of 3932521, pack, transfer and reconnect failed and passed alone; not explained beyond load.
- Screenshots looked at: `home-01…21` (all), plus Safari `ios-10`, `ios-11` from the 3932521 run.
- Reconnect: `reconnect.mjs` passes; a kolędowanie domowe survives a server restart and the leader's reconnect in `tests/home.test.js`. No browser walkthrough restarts the server while people are in one.
- Known limits, not blocking:
  - Real iPhone not checked. The camera opens Safari; joining keeps the account only if Safari still holds it, otherwise the name form makes a new person.
  - Off in Orszak / Mieszany; phones on an older app version cannot start one until they update.
  - A carol paused in „Z rytmem” and switched to Dyrygent at line 0 with no tap counts as not begun (opus agrees).
  - `invite.stats` still says „węzeł” with a raw id (owner's call, from NOLINK).
- NOT part of this GO: the Adeste changes in the working tree (`public/sw.js`, `server/index.js`, `server/pack.js`, `public/adeste/`, `server/adeste.js`, its tests). They are uncommitted and unreviewed here. Deploy from the commit, not from the working tree.

**RELEASE 0.18.0: GO d7b3940**
