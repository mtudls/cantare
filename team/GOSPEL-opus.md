# GOSPEL — opus proposal (REQ-gospel, owner 15:22/15:29)
1. **State = the existing schedule.** „aktywne” = `session.isLive()` (startAt ≤ now < endAt); „w przygotowaniu” = not live. No new state.
   - `POST /api/admin/session {action:'activate'}` → `startAt = now + effectiveLead` (3.5 s; 30 s in scale mode), `endAt = null`.
   - `{action:'end'}` → `endAt = now + effectiveLead`, and the song stops at that same instant.
   - The date fields in „Czas kolędowania” stay; the buttons simply overwrite them.
2. **Same-moment switch:** every phone already knows startAt/endAt (config, cue). The client sets a timer to that server time (not the 1 s tick) and swaps views with a 600 ms crossfade. A phone that learns the change late (cue poll) switches at once: no catch-up, the same rule as a late join. Holder and owner see the stage while preparing, as today (`wantStage`), so the conductor can pick carols and the playlist while singers read the Gospel.
3. **Gospel screen = the waiting view's content** while not live:
   - the reference („Łk 2, 1–20”) then the text, looping;
   - the status dot, the people count and „Podziel się” stay; „Zainstaluj”, the invite card and the member name are hidden (owner: no buttons).
4. **Motion with no per-frame JS:** the passages are rendered twice in one column, and `@keyframes` translate it by exactly one copy (seamless loop). The duration is set once from the measured height (~28 px/s at 360 px). Lite tier and `prefers-reduced-motion`: `steps(n)`, one line every ~3.5 s. The animation pauses when the view is hidden. Gate: main thread < 2 % at 6× CPU, no layout per frame (transform only).
5. **Text in the pack, no extra request:** pack entries `{id:'ew-lk-2-1-20', kind:'gospel', ref, paragraphs[]}` with no `verses`, so old clients skip them (`loadPack` needs `verses`). New clients filter `kind` out of the songbook, search, playlist and admin carol counts. Order: Łk 2,1–20 → Mt 1,18–25 → Mt 2,1–12 → J 1,1–14. Seed file `server/seed/ewangelia-wujek.json`, read-only (not editable in Śpiewnik).
6. **Text source:** Wujek 1923 (public domain) from pl.wikisource, modernised spelling only (ę/ą, „iż”/„abowiem” kept); a word diff against the source goes in the commit. No invented or paraphrased verse. A human (owner or coordinator) should read it once before release.
7. **Admin:**
   - In Kolędowanie, under Podgląd: a status line („W przygotowaniu — śpiewający widzą Ewangelię” / „Aktywne”) and ONE button „Aktywuj kolędowanie” / „Zakończ kolędowanie”, editable labels.
   - The same `createConfirmTap` as „Przejmij” (3 s, 300 ms guard), 56 px.
   - Podgląd shows „Ewangelia (Łk 2, 1–14)” while not live.
8. **Tests:**
   - Unit: activate/end set startAt/endAt and stop the song; gospel entries never reach the songbook, search, playlist or counts; old-client filter.
   - e2e at 360×640, three singers plus admin:
     - Gospel visible and moving (transform changes, no buttons but share);
     - Aktywuj via confirm → all phones switch within ±50 ms of startAt with a crossfade, a late joiner goes straight to the stage, Zakończ returns them;
     - lite tier steps; CPU at 6×; screenshots `team/shots/gospel-*`.
9. **OWNER QUESTIONS (yes/no):**
   - (a) The device-move link lives only on the waiting screen (his item 6): keep it, small, on the Gospel screen? Otherwise moving the app is impossible while inactive. Recommend **YES**.
   - (b) „Zakończ” during a song stops it for everyone at the switch? Recommend **YES** (otherwise half the phones stay on lyrics). (c) Scheduled start/end times stay next to the buttons? Recommend **YES** (already built, no new UI).
