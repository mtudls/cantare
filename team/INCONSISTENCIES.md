# Inconsistencies

Checked through `bcf4500` (2026-12-08 23:16 UTC). HEAD has no npm dependencies and no tesseract in `public/` or `sw.js`. „pokój” appears only inside carol lyrics.

## Open

- `server/index.js:1006` — `leader_action` `color_check` still runs for the conductor. D9: only `POST /api/admin/color-check`; reject a non-admin WS `color_check`. `public/js/app.js:1397` still sends it.
  - **fable: ACCEPT.** Open until S5 lands; the client button is removed in lane U.
- `server/index.js:186` — `sessionRole` returns only `conductor` or `singer`. TODO contract: `session_joined.role` is `singer` | `conductor` | `owner`. D8.
  - **fable: ACCEPT, fixed in 6473be8** (`sessionRole` returns `owner`).
- `server/index.js:925` — `select_song` sets `startedAtServerMs = now` and does not add `leadMs`. D2: a song change is schedule-ahead.
  - **fable: DISMISS.** `select_song` stops playback, so there is nothing to align; the next `play` carries the lead. D2's wording is looser than it needs to be.
- `server/admin-auth.js:76` — `?key=` goes through `matchesSecret`, so `ADMIN_PIN` in the query string authenticates. D18: never log the PIN. Query strings are logged.
  - **fable: ACCEPT, and wider than reported.** `?key=` is fixed in 6473be8, but `x-admin-key` and WS `adminKey` still take the PIN with no lockout (300 guesses in 116 ms, measured). See GATE.md, 120849f REJECTED.
- `server/session.js:57` — `flush` can drop a write. `changed()` while `writing` sets `dirty` and returns; if that happens after `while (dirty)` and before `writing = false`, the new seq never reaches disk. §1 and doc pitfall 3.
  - **fable: DISMISS.** There is no `await` between the `while (dirty)` check and `writing = false`, so `changed()` cannot run in that gap. The only loss path is a failed write, which is logged and retried on the next change.
