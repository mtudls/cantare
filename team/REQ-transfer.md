Owner request (09 Dec, 09:06 UTC). In his words: "zrezygnujmy z przenoszenia na inny telefon. Zamiast tego dodajmy dyskretny przycisk: przenieś moją aplikację na inne urządzenie, i niech tam będzie kod qr i link."

Build this on the work branch (claude/project-thread-6ql714) with granular commits. Fable gates it and opus reviews it. Do not deploy.

Remove:
- The 12-letter transfer key. That covers the gate toggle „Mam klucz konta”, the form, the key display and copy button, the key shown on the wait screen, its labels, `findByTransferCode`, and the transferCode WS path. Remove them cleanly, including tests.
- Members keep their graph node.
- Existing stored transferCode fields may stay in the journal; they are just ignored.

Add:
- One discreet control, „Przenieś moją aplikację na inne urządzenie”, as an editable label in labels.js. It is the only exception to "singers have no buttons". It is small and quiet, e.g. a text link in the footer or info sheet, and it never appears on the stage during a song.
- Tapping it opens a sheet with a QR code (the existing qr.js) and the link. Under the QR there is a copy button, plus navigator.share where available.
- The link is /m/<token>:
  - A one-time token, minted server-side for this member, valid for 10 min.
  - A new token every time the sheet opens, and older ones from that member are invalidated.
- Opening the link on another device:
  - The member's identity (same node, same id, no new node, no PII) moves to the new device, which lands in the normal singer view.
  - The old device's credentials are revoked. On its next contact (WS or HTTP), it shows a calm screen „Aplikacja przeniesiona na inne urządzenie” (editable label), with how to rejoin: scan an invite from someone. No error tone.
  - Invite edges stay as they were.
- An owner or conductor transferring does not carry the conducting role. It stays with the old device until revoked, or is simply dropped; pick the simplest safe option and document it.
- Admin persistence (PIN token) is unaffected.

Tests (node):
- Happy path: same node id, and the new device is admitted.
- Token reuse is rejected.
- An expired token is rejected.
- Opening the sheet a second time invalidates the first token.
- The old device is signed out and sees the moved screen.
- After the transfer, the old credentials cannot reconnect.

Also:
- A headless smoke at 360×640 covering both devices.
- Bundle size must not grow by more than ~1 KB br on the singer path. Load the sheet code lazily if needed.
