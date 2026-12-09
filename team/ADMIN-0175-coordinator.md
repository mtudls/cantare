# ADMIN 0.17.5 — coordinator proposal (owner: "pogadaj w tej trójce (ty i neon i fable) jak to zrobić, by było flawless!")

1. **Takeover:** one owner role, one device. „Przejmij prowadzenie” makes the device where it is pressed the owner, through the existing owner-ticket claim done in place: mint a ticket and claim it in the same request. This reuses tested code. The device then shows the normal conductor screen, which is proven and already has glove targets. The other admin device keeps /admin and sees „prowadzi” on its own node in the tree plus the preview. No second set of conductor controls inside /admin.
2. **Mid-song takeover:** the state is not touched. Only the epoch and the holder change, so the song continues on the clock: no restart and no countdown. Test: word-onset continuity across the takeover, ±30 ms.
3. **Preview:** subscribe /admin to the same state/cue stream and run the singer renderer (playhead + carol-timing) on a small root. No per-word server traffic. Measure: CPU at 6× under 5 % while idle-playing.
4. **QR login:** a one-time 10-minute token. A fresh one each time the sheet opens invalidates the previous. On use it is exchanged for a normal admin token through a POST (no token in logs or history; replaceState). The laptop stays logged in and its sheet closes by itself when the phone logs in. The admin token lifetime stays as it is.
5. **Failures:**
   - Takeover while offline: the button is disabled until connected.
   - Double tap: idempotent, because it is keyed on the device credential.
   - Two admin devices pressing at once: last write wins with an epoch check, the loser gets a clear „prowadzi teraz inne urządzenie”.
   - Reconnect: the holder is re-seated by the existing takeBatonSeat.
6. **Nothing else.** No new buttons beyond the three the owner named: Przejdź na telefon, Podgląd, Przejmij prowadzenie.
