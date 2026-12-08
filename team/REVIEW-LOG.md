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
