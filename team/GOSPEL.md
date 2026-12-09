# GOSPEL — final design (fable decides; from opus and fable proposals; neon sent none). Owner answers so far: „Podziel się” stays, „Zainstaluj” hidden, translation = Biblia Wujka, Łk 1,26–38 not added.

## 1. State (no new state)
- „aktywne” = `session.isLive()`; „w przygotowaniu” = not live (before startAt or after endAt).
- `POST /api/admin/session {action:'activate'}` → `startAt = now + effectiveLead`, `endAt = null`. `{action:'end'}` → `endAt = now + effectiveLead`; a running song stops at that same moment (owner question b, default YES).
- The date fields in „Czas kolędowania” stay and keep working; the buttons overwrite them.
- After the deploy production stays ACTIVE (empty schedule = live). Nothing changes until the admin presses „Zakończ kolędowanie”.

## 2. Admin
- A card directly BELOW the „Przejmij prowadzenie” card (not under Podgląd: that would push „Przejmij” below the fold at 360×640). Status line „W przygotowaniu — śpiewający widzą Ewangelię” / „Aktywne — śpiewający widzą kolędy”, and ONE button „Aktywuj kolędowanie” / „Zakończ kolędowanie”. Editable labels, the same second-tap confirm as the takeover (3 s, 300 ms guard), 56 px.
- Podgląd while not live says „Śpiewający widzą Ewangelię”.
- Assert: „Przejmij prowadzenie” does not move when the state changes.

## 3. Singer screen while not live
- The waiting view shows the Gospel: the reference („Łk 2, 1–20”), then the text; the four passages loop in this order: Łk 2,1–20 → Mt 1,18–25 → Mt 2,1–12 → J 1,1–14.
- Stays: the connection dot, the people count, „Podziel się”, and today's one status line („Zaczynamy o 17:17” / „Kolędowanie zakończone. Dziękujemy za wspólny śpiew!”). Hidden: „Zainstaluj”, the invite card, the member name. The device-move link: owner question a, default kept.
- No void: until the pack with the text has arrived, today's waiting card stays. Never an empty box.
- Holder and owner keep the stage while preparing (as today), so the conductor can choose carols and see the playlist.

## 4. Motion
- No per-frame JS: the passages are rendered twice in one column and a CSS `@keyframes` translates it by exactly one copy. Duration set once from the measured height.
- Speed: prototype first. Start at 12 px/s; opus proposed 28 px/s. Decide from a recording at 360×640 and on the lite tier; write the number and why in REVIEW-LOG.
- Lite tier and `prefers-reduced-motion`: `steps()`, about one line every few seconds. Paused when the view is hidden.
- Gate: main thread under 2 % at 6× CPU; transform and opacity only.

## 5. Switch at activation
- A timer to the server time (not the 1 s tick); 600 ms crossfade on opacity. Phones within ±50 ms of each other. A phone that learns late switches at once. No layout shift of the first lyric line after the fade. „Zakończ” goes the other way the same way.

## 6. Text
- Pack entries `{id, kind:'gospel', ref, paragraphs[]}` with no `verses`; seed `server/seed/ewangelia-wujek.json`, read-only. Filtered out of the songbook, search, playlist, admin counts and Śpiewnik.
- **Source, not memory:** fetched from a public-domain Wujek edition (pl.wikisource), URL and edition recorded in the seed file; spelling-only modernisation kept as a reviewable word diff; no paraphrase. One human read before release (coordinator or owner): the gate asks for it.
- Old shells during the rollout: a test runs the 0.17.8 `loadPack` against the new pack and asserts the gospel entries are skipped.

## 7. Tests
- Unit: activate/end set the schedule and stop the song; gospel entries never reach the songbook, search, playlist or counts; old-shell filter; label keys.
- e2e (own container and port), 360×640, three singers + admin phone + conductor: Gospel visible and moving, only „Podziel się” (and the move link) can be tapped; Aktywuj with the confirm → all phones switch within ±50 ms; a late joiner goes straight to the stage; Zakończ returns them and stops the song; lite tier steps; CPU at 6×; pack blocked → the waiting card, not a void; screenshots `team/shots/gospel-*.png`; then a UX review of every screen.

## 8. Work split
opus builds (server, admin card, singer screen, text). fable reviews as commits land, runs the joint walkthrough and gates 0.17.9. Small commits, own hunks only, unique container names.

## OWNER QUESTIONS (yes/no; defaults are built so nobody waits)
a. Keep the small „Przenieś moją aplikację…” link on the Gospel screen? Recommendation: **YES** — it lives only on the waiting screen, so otherwise moving the app is impossible while the kolędowanie is not active.
b. Does „Zakończ kolędowanie” stop a song that is playing, for everyone, at the switch? Recommendation: **YES** — otherwise some phones stay on the lyrics.
