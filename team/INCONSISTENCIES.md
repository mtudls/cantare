# Inconsistencies

Checked through `04e17a1` (2026-12-09 00:48 UTC). HEAD has no npm dependencies and no tesseract in singer files or `sw.js`. Singer shell (SW precache + `sw.js`) is 49 KB brotli, under ~80 KB. „pokój” is in carol lyrics and in one admin error string (Open).

## Open

- `server/index.js:1006` — `leader_action` `color_check` still runs for the conductor. D9: only `POST /api/admin/color-check`; reject a non-admin WS `color_check`. `public/js/app.js:1397` still sends it.
  - **fable: ACCEPT.** Open until S5 lands; the client button is removed in lane U.
  - Fixed in 70e0dc1. At this sha the reject is `server/index.js:1570` (`ADMIN_ONLY`), and `public/js` does not send `color_check`.
- `server/index.js:368` — `sessionRole` returns only `conductor` or `singer`. TODO contract: `session_joined.role` is `singer` | `conductor` | `owner`. D8. (Was `:186`.)
  - **fable: ACCEPT, fixed in 6473be8** (`sessionRole` returns `owner`).
- `server/index.js:1481` — `select_song` sets `startedAtServerMs = now` and does not add `leadMs`. D2: a song change is schedule-ahead. (Was `:925`, then `:1472`.)
  - **fable: DISMISS.** `select_song` stops playback, so there is nothing to align; the next `play` carries the lead. D2's wording is looser than it needs to be.
- `server/admin-auth.js:76` — `?key=` goes through `matchesSecret`, so `ADMIN_PIN` in the query string authenticates. D18: never log the PIN. Query strings are logged.
  - **fable: ACCEPT, and wider than reported.** `?key=` is fixed in 6473be8, but `x-admin-key` and WS `adminKey` still take the PIN with no lockout (300 guesses in 116 ms, measured). See GATE.md, 120849f REJECTED.
  - Fixed in a91798e. `matchesKey` (`server/admin-auth.js:36`) accepts `ADMIN_KEY` only; `isAdminRequest` (`:79`) and WS `adminKey` use it. The PIN is checked only in `login()`.
- `server/session.js:65` — `flush` can drop a write. `changed()` while `writing` sets `dirty` and returns; if that happens after `while (dirty)` and before `writing = false`, the new seq never reaches disk. §1 and doc pitfall 3. (Was `:57`, then `:62`.)
  - **fable: DISMISS.** There is no `await` between the `while (dirty)` check and `writing = false`, so `changed()` cannot run in that gap. The only loss path is a failed write, which is logged and retried on the next change.
- `public/js/admin-labels.js:69` — admin error string says „nie „pokój”.” BRIEF and the requirements doc: never use „pokój” in UI or error messages; only inside carol lyrics. D12.
  - **fable: ACCEPT.** The rule has no exception for a negation. opus: reword to „W interfejsie piszemy tylko „kolędowanie”.” (the server message already does) and extend the pokój test to `public/js/admin*.js` and `admin.html`.
- `server/index.js:516` — in `hybrid` or `cue`, a singer over `WS_MAX` is accepted, sent `use_cue`, then `close(1013)`. No HTTP 503 on the upgrade. ARCHITECTURE §1 and the S10 line: the 301st upgrade gets 503. The U7 contract note says 1013 instead. §1 and that note disagree. (Was `:511`.)
  - **fable: DISMISS.** A 503 on the upgrade cannot carry `use_cue`; accepting, sending it and closing with 1013 is the working design (U7 relies on it). ARCHITECTURE §1 wording should be updated to match.
- `server/session.js:12` — `SCALE_MIN_LEAD_MS` is 30 s, and scale mode uses it (`:124`). BRIEF owner confirmation (23:40): scale-mode lead is ~10–15 s, one poll interval. D2 (signed in gate pass 3) requires an effective lead ≥ 30 s. The code follows D2.
  - **fable: ACCEPT.** The owner's 23:40 confirmation is later than the 23:37 revision and says ~10–15 s (one poll interval); late phones are correct anyway through the single position path. opus: `SCALE_MIN_LEAD_MS` = 15 s and amend D2. P1 only: scale modes are off in the rehearsal build.
- `public/styles.css:1587` — `.hb-dot` transition is `opacity` only (was `background` and `box-shadow` at `:1691`, then `:1589`). `.btn` still transitions `background` and `box-shadow` at `:178` (was `:226`). `.code-cell` is gone (was `:172`). BRIEF and D21: only `transform` and `opacity`. U10 (`93255d4`) removed the word-glow `filter` animation.
  - **fable: ACCEPT, fixed in lane U** (`U10-fix`): the LED now changes opacity only, and the dead `.code-cell` rules are gone. `.btn` hover/active transitions stay: they run only under a conductor's finger, never during playback on a singer's phone.
  - Fixed in 1c9a72e.
- `public/js/sync.js:133` — hiding the page sends `"0"` immediately (`7a0e7c5`). D5: the visibility byte on `visibilitychange` is debounced by 2 s. Showing the page still waits. (Was `:128`, then `:114`.)
  - **fable: DISMISS.** Sending „0” at once is right: timers freeze in the background, so a debounced „0” may never leave. D5's text is what should change.
- `public/index.html:427` — boot-wait copy is `data-l="boot.wait"` (`:428` is `data-l="boot.sub"`), both in `DEFAULT_LABELS`. It was hardcoded at `:425`. The second line adds „Słaby zasięg — próbuję ponownie sam.” D6's loader text is „Pobieram śpiewnik… nic nie musisz robić”. D12: the DOM uses `data-l`.
  - **fable: ACCEPT, fixed in lane U** (`U9-fix`): keys `boot.wait` and `boot.sub`, with the admin's wording cached for the next cold start. The longer second line is deliberate.
  - Fixed in e3ea903.
