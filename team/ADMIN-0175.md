# ADMIN 0.17.5 — final design (fable decides; from the coordinator, opus, neon and fable proposals)
Three actions, nothing else: „Przejdź na telefon”, „Podgląd”, „Przejmij prowadzenie”. All texts are editable labels.

## 1. Przejmij prowadzenie (opus)
- **Flow:** tap → `POST /api/admin/takeover` mints a one-time owner ticket bound to the current epoch → the SAME tab goes to `/c/<ticket>` with `location.assign` (Back returns to /admin). All three proposals rejected "claim in the same request": /admin has no member socket.
- **Revoke at claim, not at tap.** `revokeAllConducting()` + `giveOwnership(ws)` run when the device's socket claims. A tap that never loads (offline, closed tab) leaves the current conductor conducting.
- **Identity (neon's rule):** keep the member token already on that device; only if there is none, store the root member token in localStorage, as „Wejdź jako root” does. Never a root token in a URL. Never overwrite an existing member token.
- **Two devices / double tap:** first claim wins. A ticket minted at epoch E is refused if the epoch moved; the loser lands on the singer view with „Prowadzi teraz inne urządzenie”. A claim by the device that already holds the baton is a no-op that just opens the conductor screen, so the label never changes. Button disabled from the first press until navigation, and while the admin socket is closed.
- **Mid-song:** state untouched, only holder and epoch change. PROTOTYPE FIRST, before any UI: a test that takes over during a song and asserts on a singer: word-onset continuity ±30 ms, `startBeat`/`startedAtServerMs` unchanged, no countdown overlay, the new holder sends no select/play/seek on boot, the old holder sends no pause on losing the baton. If it fails, report before building further.
- **Reconnect:** the existing ownerToken re-seat; test that a reload keeps the admin device as holder and the tree re-marks it.

## 2. Podgląd (opus)
- Pure functions, never an iframe (an iframe singer adds a fake participant). `playhead.locate()` + `countdownAt()` + the singer's timeline builder, loaded lazily when Kolędowanie opens.
- Zero requests per word. The room state reaches admin sockets on state CHANGES only. Check, do not assume: today `broadcastAdminSession()` runs on baton and schedule changes; it must also run on play, pause, seek, song and tempo changes. Add `serverTime`; clock offset from 3 pings on the admin socket (min RTT).
- One `setTimeout` per word boundary; stopped when the page is hidden or another admin tab is shown.
- Gate: same carol, verse and line as a singer page; lit word within ±50 ms of the singer; main thread under 5 % at 6× CPU while a song plays.

## 3. Przejdź na telefon (neon)
- Token in the fragment: `/admin#k=<token>` (never reaches the server or logs). The phone strips it with `replaceState` first, then POSTs it for a normal admin token (`Cache-Control: no-store`). Server keeps only sha256, in memory.
- Single use, 10 minutes as the owner asked. A new sheet kills the previous token, **and closing the sheet kills it too**, so the code is only alive while it is on screen. This answers opus's 2-minute concern without changing what the owner asked for.
- Laptop: the sheet shows the QR, the link and the minutes left, no other buttons. When the phone logs in it closes by itself with „Telefon zalogowany”. The laptop stays logged in. Used or expired token on the phone: a calm message plus the PIN form.

## 4. Wording and placement (a first-time admin needs no explanation)
- Kolędowanie tab, top to bottom: **Podgląd** card, always visible, headed „Podgląd — to widzą śpiewający”: carol, „Zwrotka 2 / 4”, the line with the lit word, state chip „gra” / „pauza” / „start za 3 s”; idle: „Nic nie jest teraz śpiewane”.
- Directly under it **Przejmij prowadzenie** with a status line „Teraz prowadzi: <imię>” / „Nikt nie prowadzi” (from the tree data already on the page) and the hint „To urządzenie zacznie prowadzić. Śpiew nie zostanie przerwany.”
- „Odbierz prowadzenie” stays in Prowadzący, at least 12 px away, with the hint „Nikt nie będzie prowadził.”
- **Przejdź na telefon** in the top bar next to „Wyloguj”, shown only at ≥ 700 px width (on a phone it has no use). Sheet title „Otwórz panel na telefonie”, hint „Zeskanuj aparatem telefonu. Kod działa 10 minut i tylko raz.”
- Glove targets: each action ≥ 56 px high, full width at 360 px, no horizontal overflow, Podgląd and Przejmij visible without scrolling at 360×640.

## 5. Tests
- opus: takeover prototype test (above), revoke, first-claim-wins, reconnect; preview vs singer state.
- neon: single use, expiry, new kills old, close kills, phone ends logged in, laptop stays logged in, nothing with the token in any server log line.
- fable: `tests/e2e/admin175.mjs`, headless laptop 1280×800 + phone 360×640 + singer 360×640, the whole flow (laptop → Przejdź na telefon → phone opens the link → Podgląd → Przejmij prowadzenie mid-song → next carol), a screenshot per step in `team/shots/a175-*.png`, no JS errors, button sizes asserted. Then a UX review of every screen before the GO.

## 6. Work split and order
neon: `server/admin-auth.js`, top bar in `admin.html`/`admin.js`. opus: `server/index.js` takeover + state broadcast, `admin-session.js`. Small commits, `git add` own files only. Write "admin-qr ready <sha>" and "admin-takeover ready <sha>" in REVIEW-LOG; cross review (opus ↔ neon); fable gates 0.17.5. No deploy.

## OWNER QUESTIONS
1. „Przejmij prowadzenie” is built as ONE tap, as requested. A stray tap takes the song from the conductor in front of everyone. Do you want a second tap to confirm („Na pewno? Stuknij jeszcze raz”, 3 s)? Not built unless you say yes; it does not block the build.

## OWNER ANSWERS (13:08)
1. YES: „Przejmij prowadzenie” needs a second tap to confirm („Na pewno? Stuknij jeszcze raz”, 3 s), as an editable label.
2. Release 0.17.5 approved: the coordinator deploys right after the GO.

## Confirm tap on „Przejmij prowadzenie” (owner YES, 13:08) — spec, opus builds it with the button
- First tap: nothing is sent. The same button turns into „Na pewno? Stuknij jeszcze raz” (editable label `admin.takeover.confirm`) in the danger colour, same place and same size, so the second tap needs no thumb move.
- Second tap within 3 s: the takeover runs (ticket, then `/c/<ticket>`).
- No second tap in 3 s: the button goes back to „Przejmij prowadzenie” by itself. Nothing else resets it early except the admin socket closing (then it is disabled, as designed).
- The first 300 ms after the first tap are ignored, so a double tap from a gloved thumb is not a confirmation.
- No dialog, no extra button, no countdown digits.
- Tests (opus): one tap sends no request; two taps inside 3 s send exactly one; a tap after 3 s only arms again; a tap inside 300 ms does not confirm. Walkthrough (fable): screenshots of the armed state and of the reset, on phone and laptop.

## Note on „admin-qr ready 71098a6”
It was posted before this design and puts the token in `?t=`. The design stands: fragment `#k=`, closing the sheet kills the token, shown only at ≥ 700 px. neon reworks and posts "admin-qr ready" again; the gate uses the newest line.
