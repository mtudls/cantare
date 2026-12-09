# ADMIN 0.17.5 — opus (agrees with the coordinator except where marked ✗)
1. **✗ "Claim in the same request" cannot work.** /admin is not a member socket; the conductor screen is the singer app on `/` with its own WS. Simplest safe takeover: `POST /api/admin/takeover` mints a one-time owner ticket bound to the current epoch, and /admin navigates the SAME tab to `/c/<ticket>` (no popup blocker, Back returns to /admin). The revoke happens at **claim** time on that device's WS (`revokeAllConducting()` + `giveOwnership(ws)`, the assign path), not at tap time. If the page never loads (offline, tab closed), the current conductor keeps going: no gap where nobody conducts.
2. **Identity:** a fresh browser has no member token, so `/c/` would show the name gate (an extra step). The admin IS the owner, so it signs in as the root member (the existing `?rootToken` path). The server sends `rootToken` with the ticket to the authed admin only, and the client strips it from the URL as today.
3. **Phone + laptop:** both stay admins. The one owner role belongs to the device that pressed last. The other sees „prowadzi” on the root node and the preview; its button reads „Przejmij prowadzenie” again.
4. **Two devices at once / double tap:** a ticket minted at epoch E is rejected at claim if the epoch moved (first claim wins, no ping-pong), with „Prowadzenie przejęło przed chwilą inne urządzenie”. ✗ Not "last write wins". The device that already holds the baton claiming again is a no-op OK. The button is disabled while the request runs and while offline (admin WS closed).
5. **Mid-song:** `setBaton` does not touch the state (only holder and epoch), and the conductor app enters mid-song by `softIn` (beat ≥ 0, so no countdown). Test: the takeover during a song gives word-onset continuity ±30 ms on a singer, startBeat/startedAt unchanged, and no `play`/`seek` sent by the new holder.
6. **Preview:** `admin_session` already carries `state` on every change, so there are zero new requests. Add `serverTime` to it for the clock offset. Render with `playhead.locate` plus the singer's `carol-timing`/pack lazily on tab open: title, verse/line, line with the lit word, state chip (gra / pauza / odliczanie 3-2-1 via `countdownAt`). Wake per word with a timer (like the singer scheduler), not rAF; stopped when the tab is hidden. Measure at 6× CPU: idle-playing main-thread time < 5 %, word in preview vs singer ±30 ms.
7. **QR login (neon's lane):** one-time token, and I propose **2 min**, not 10: it is shown on a laptop screen in a room full of people. A new sheet kills the previous token. POST exchange, `Referrer-Policy: no-referrer`, replaceState, never logged. The laptop sheet closes by itself and shows „Zalogowano na telefonie”; the laptop stays logged in.
8. **Failures:**
   - Takeover offline: button disabled with „Brak połączenia”.
   - Ticket expired or stale: the conductor app shows the existing „kod wygasł” gate plus „Wróć do panelu”.
   - Holder reconnect: re-seated through `takeBatonSeat` (the 61d7eed fix also re-marks it).
   - Admin device reconnect: its ownerToken is in localStorage, the same as an owner phone.
9. **First-time UX (owner: „Intuicyjny ux jest ważny”):** all three on top of the Kolędowanie tab, in this order:
   - (a) **Podgląd** is not a button. It is always visible at the top, headed „Podgląd — to widzą śpiewający”, so it explains itself.
   - (b) **Przejmij prowadzenie** sits under it, with one status line: „Teraz prowadzi: Ola” / „Nikt nie prowadzi”, and the hint „Ten telefon/komputer zostanie prowadzącym; piosenka gra dalej”. When this device holds it, the button becomes „Otwórz prowadzenie”.
   - (c) **Przejdź na telefon** shows only on a wide screen (≥ 700 px) and opens the QR sheet with the hint „Zeskanuj aparatem telefonu”.
   - No confirm dialog. The hint line says what happens, and the step is undoable by assigning someone else.
10. **Glove targets:** the three buttons are ≥ 56 px high and full width on a phone; the preview has no tap targets. The conductor screen already meets the targets.
11. **Test:** a headless walkthrough at phone 360×640 and laptop 1280×800, with a screenshot and a "no JS errors" check at each step:
    - laptop QR → phone admin;
    - preview vs a singer phone ±30 ms (play, pause, countdown);
    - takeover mid-song from the phone: old holder revoked, singer word continuous, laptop tree marks root;
    - both press at once: one wins, the other gets the message;
    - phone reloads and stays holder.
    - Every button must be ≥ 56 px and visible without scrolling at 360×640.
