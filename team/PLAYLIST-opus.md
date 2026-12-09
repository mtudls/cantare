# PLAYLIST — opus (agrees with neon except where marked ✗)
1. **Data:** `session.data.playlist = { ver, items: string[] }` (unique carol ids, ≤ 200) in session.json, persisted by the existing `session.changed()`/`saveSync()`. Survives restarts, no new file.
2. **✗ Versioned edits:** `POST /api/admin/playlist {items, ver}` → 409 `PLAYLIST_CHANGED` + the current list when `ver` moved, so phone and laptop (as in 0.17.5) never overwrite each other silently. The losing admin sees the list replaced with „Lista zmieniła się na innym urządzeniu”. Each action saves at once: no Save button, no dirty state.
3. **✗ Not in /api/config:** singers never see it, and `configChanged()` makes every cue poller refetch /api/config, so each edit would cost the crowd a request. It goes in `admin_session` and to the holder's and owners' sockets (`session_joined`, plus a `playlist` message on change). Zero bytes for singers; cue.bin unchanged.
4. **✗ Deleted or hidden carol: keep, do not prune.**
   - /admin shows the row greyed with „niedostępna w śpiewniku” and its ✕; the songbook and „Następna” skip it.
   - A pack re-upload that brings it back restores it; pruning would silently lose the admin's order.
   - Unknown ids go through `findCarol(id) || skip`, never a crash.
5. **Admin UX:**
   - A card „Playlista na kolędowanie” on Kolędowanie below „Prowadzący”, so Podgląd and Przejmij stay above the fold at 360×640.
   - Hint: „Prowadzący zobaczy te kolędy na górze śpiewnika, w tej kolejności.”
   - Search „Dodaj kolędę…” (lazy `carol-search.js`); a hit is added at the end, or shows „już na liście”.
   - Numbered rows, ✕ removes, neon's empty-state text.
6. **Reorder:** ≥ 700 px: pointer-event drag on a ⠿ handle (mouse and touch laptops) with a drop line. < 700 px: ↑ / ↓ only, so no scroll fights. Every move saves.
7. **Songbook:** „Playlista” first (numbered), then „Wszystkie kolędy”, hidden while searching. The current row says „teraz”. „Następna” = the first available item after the current carol, else the first item; none after the last.
8. **Glove targets:** rows and ↑ / ↓ / ✕ ≥ 56 px high, buttons ≥ 48 px wide, 8 px apart; titles wrap, no ellipsis.
9. **Tests:**
   - `tests/playlist.test.js`: restart, validation/dedup, 409 on a stale ver, hidden kept and skipped, „Następna” (middle / last / not on the list / skip), no playlist bytes to a singer.
   - `tests/e2e/playlist.mjs` (laptop 1280×800 + admin phone, conductor, singer at 360×640): add 3, drag (laptop), ↑ / ↓ / ✕ (phone), two-device 409, restart, hide a carol, songbook playlist first with „Następna”, one tap → singer follows. Sizes, no overflow, no JS errors, `team/shots/pl-*`.
10. **OWNER QUESTIONS (yes/no):**
   - (a) **Does one tap on a playlist carol also START it** (countdown and lyrics at once)? Today a songbook tap only selects, then ▶. Recommend **NO**: same as today, and a stray gloved tap cannot start a song in front of everyone (the same reason he wanted the takeover confirm).
   - (b) Auto-advance to the next carol? **NO**. (c) The same carol twice? **NO**.
   - (d) Show the playlist to singers? **NO**. (e) Verses or tempo per item, several playlists? **NO**.
