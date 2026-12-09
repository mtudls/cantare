# ADMIN 0.17.5 — neon (agrees with coordinator unless marked ✗)

1. **Phone + laptop together & Takeover:** ✗ `/admin` has no member WS, so "claim in the same request" cannot seat a conductor. Mint an epoch-bound owner ticket (`POST /api/admin/takeover`), navigate the **same tab** to `/c/<ticket>` (Back returns to `/admin`), and revoke/seat only on WS claim (offline/aborted tap never drops the current conductor).
2. **Identity (✗ no `?rootToken` in URL):** Never pass `rootToken` in a URL (breaks `G-fix` log safety). Keep any existing `carmen_member_token_v1` on that device; only if absent, store `rootMemberToken` in `localStorage` (as `btn-enter-root` already does) before navigating to `/c/<ticket>`. Both devices remain logged-in admins.
3. **Mid-song takeover:** `giveOwnership`/`setBaton` leaves `roomState` untouched; incoming holder lands at `beat >= 0` (no countdown, no restart). Prototype check first: verify the arriving conductor sends zero `select`/`play`/`seek` on boot and the displaced holder sends no `pause` on baton loss. Gate: singer word-onset continuity `±30 ms`.
4. **Preview (pure renderer, never iframe):** Zero new network load — `admin_session` already pushes `state`; add `serverTime` plus 3-ping min-RTT on `admin_subscribe` (`< 20 ms` clock offset). Run `playhead.locate()` + lazy `carol-timing`/pack on `Kolędowanie` only, woken by one `setTimeout` per word boundary (stopped when hidden or on another tab). Benchmark gate at 6× CPU: `< 5 %` main thread, word vs live singer `±30 ms`.
5. **QR login security & laptop feedback:** Put the one-time token in the **fragment** `/admin#k=<token>` (never sent to server/CDN/access logs), strip via `replaceState` before tab hash parsing, POST to exchange for a normal HMAC admin token (`Cache-Control: no-store`). Store only `sha256(token)` in memory; single use; 10 min TTL; new open kills previous. Broadcast `admin_handoff_claimed` over `adminSockets` so the laptop sheet closes itself while laptop stays logged in.
6. **Failures:**
   - **Offline:** disable takeover button while admin WS is closed (existing „Rozłączono”).
   - **Double tap:** disable button on first press until navigation completes; claim by current holder is a no-op.
   - **Two admins at once:** ✗ First claim wins via `expectedEpoch` check (avoids baton ping-pong); loser sees „Prowadzi teraz inne urządzenie”.
   - **Reconnect:** existing `takeBatonSeat` + `61d7eed` re-seats and re-marks automatically. Expired/used QR shows calm message + PIN form.
7. **First-time intuitive UX & glove targets (all editable labels in `labels.js`):**
   - **Podgląd** (always-visible top card on `Kolędowanie`, no open button): carol, verse, active line with lit word, state chip (`gra` / `pauza` / `start za 3 s` / `Nic nie jest teraz śpiewane`).
   - **Przejmij prowadzenie** (directly under Podgląd): status line („Teraz prowadzi: …”) + 1-line hint („To urządzenie przejmie prowadzenie bez przerywania śpiewu”). When this device already conducts: „Wróć do prowadzenia”. Separated by `≥ 12 px` from „Odbierz prowadzenie” so gloved thumbs cannot miss.
   - **Przejdź na telefon** (topbar next to `Wyloguj`): opens dialog with QR + link only (0 extra buttons); closes automatically on phone login.
   - **Glove targets:** `min-height: 56px`, full width at `360×640`, zero horizontal overflow.
8. **Walkthrough & benchmark test (`tests/e2e/admin175.mjs`):** Headless Chromium with laptop `1280×800`, phone `360×640`, and singer `360×640`:
   - Laptop QR → phone auto-login (`#k=` stripped, laptop sheet closes, laptop stays logged in, old & replayed tokens fail);
   - Play song → preview matches singer (`±30 ms`, 6× CPU `< 5 %`);
   - Mid-song takeover on phone → singer uninterrupted (`±30 ms`, no countdown), old holder revoked, laptop tree marks holder;
   - Concurrent double-admin press (first wins, loser notified), offline disabled check, phone reload keeps baton;
   - Assert every action button `>= 56 px` at `360×640`, zero JS errors, screenshots `team/shots/a175-*.png`.
9. **Questions for owner (standing rule):** (a) 2-tap confirm on „Przejmij prowadzenie” vs single tap? (b) Keep 10 min QR TTL (requested) or shorten to 2 min?
