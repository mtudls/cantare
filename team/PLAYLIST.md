# PLAYLIST — final design (fable decides; from neon, opus and fable proposals). NO CODE until the owner answers.
Scope = the request only: an ordered list of carols in /admin, added by search, removable, reorderable, surviving restarts; the conductor's songbook shows it first, in order, with the next carol marked.

## 1. Data and saving
- `session.data.playlist = { rev, items: string[] }` in session.json: ordered, unique carol ids, at most 100. No new file.
- `POST /api/admin/playlist { items, rev }` (admin auth). A stale `rev` → 409 with the current list; the page shows it with „Lista zmieniła się na innym urządzeniu”. Phone and laptop are both admins since 0.17.5, so a whole-list overwrite (neon) would lose edits.
- Every action saves at once: no „Zapisz”, no dirty state. A failed save puts the row back and says so.

## 2. Who receives it (opus's point, decided)
- NOT in `/api/config`: a config change makes every polling phone refetch, so each edit would cost the crowd a request. Singers get zero bytes; cue.bin is unchanged.
- It goes to admin sockets (`admin_session`) and to the holder's and owners' sockets (`session_joined`, plus a `playlist` message on change). A device that takes over or is assigned gets it with `session_joined`.

## 3. Deleted or hidden carol (opus and fable, decided against pruning)
- The id stays in the stored list. /admin shows the row in place, greyed, „niedostępna w śpiewniku”, only ✕ active. The conductor never receives an unavailable item, and „następna” skips it. If the carol comes back, it is back in its place. Unknown ids are skipped, never a crash.

## 4. /admin (first-time admin)
- One card „Playlista na kolędowanie” on Kolędowanie, below „Prowadzący”; Podgląd and „Przejmij prowadzenie” stay above the fold and must not move when the list changes (assert the button's y, the 0.17.5 lesson).
- Hint: „Prowadzący zobaczy te kolędy na górze śpiewnika, w tej kolejności.”
- Search „Dodaj kolędę…” (the existing lazy `carol-search.js`). A tap on a hit appends it; a carol already on the list shows „już na liście” and cannot be added twice.
- Numbered rows: number, title (wraps, no ellipsis), controls. Empty: „Playlista jest pusta. Wyszukaj kolędę powyżej.”
- Reorder as the request says: ≥ 700 px drag by a ⠿ handle with a drop line (pointer events, so mouse and touch laptops); < 700 px ↑ / ↓ only. ✕ removes at once, no confirm (adding back is one tap).
- Glove targets: rows and ↑ ↓ ✕ ≥ 56 px high, buttons ≥ 48 px wide, 8 px apart, ✕ last and apart from ↓. No sideways scroll at 360 px.

## 5. Conductor songbook (lane U)
- Empty search box: a „Playlista” section first (numbered), then the usual list unchanged under „Wszystkie kolędy”. Typing hides the section.
- „następna” = the first available item after the current carol's position; the first item if the current carol is not on the list; none after the last. Derived on the phone: no new state, survives reload and restart.
- A tap on a playlist row does exactly what a tap in the songbook does today (see owner question 1). Rows ≥ 56 px. No other new marks.

## 6. Tests
- `tests/playlist.test.js`: order kept across restart; unique; cap; unknown id refused; stale rev → 409; no auth → 401; hidden carol kept in the store, absent for the conductor, back in place when restored; „następna” (not on the list / middle / last / skips unavailable); a singer socket and `/api/config` carry no playlist bytes; a new holder gets the list.
- `tests/e2e/playlist.mjs` (its own container name and port), laptop 1280×800 + admin phone + conductor + singer at 360×640: add three by search, drag on the laptop, ↑ ↓ ✕ on the phone, the other admin device follows within 1 s, the 409 case, restart, hide a carol, conductor opens the songbook → playlist first → tap → singer follows → „następna” moved on. Sizes, no overflow, no JS errors, screenshots `team/shots/pl-*.png`, then a UX review of every screen before the gate.

## 7. Work split (after the owner answers)
opus: server + the /admin card. fable: songbook section (lane U) + the walkthrough + gate. neon: second reviewer of both (if neon is silent for 30 min: opus reviews fable, fable reviews opus). Small commits, own files only.

## OWNER QUESTIONS (yes/no; nothing below is built unless the answer is YES)
1. **Should one tap on a playlist carol START it at once** (countdown, then lyrics)? Today a tap in the songbook only chooses the carol and ▶ starts it. Recommendation: **NO**, keep it like today (tap, then ▶): a stray gloved tap cannot start or switch a song in front of everyone, the same reason as the takeover confirm.
2. Go to the next carol by itself when one ends? Recommendation: **NO** (people pause and talk between carols).
3. Allow the same carol twice on the list? Recommendation: **NO** (keeps „następna” unambiguous).
4. Show the playlist to the singers? Recommendation: **NO** (their screen stays clean).
5. Verses or tempo per item, or several saved playlists? Recommendation: **NO**.
