# ROLES — design note (fable; owner 16:34 „Niech na każdym ekranie będzie (w intuicyjnym miejscu) imię… A admin ma 3 takie pola… Jak kliknie imię to ma podgląd zwykłego uczestnika…”)
Release 0.17.11. Replaces the planned „Panel admina” back-link and the „Wejdź jako Założyciel” button in /admin (the third field does that job).

## Placement
- **Regular singer:** the name is plain text, small, top-centre, between the people count and „Podziel się”, on the singing screen, the waiting card and the Gospel screen. Not a control. It sits in the header's first row, whose height does not change, so the lyrics do not move (asserted).
- **Conductor and admin devices:** two or three fields do not fit between the buttons at 360 px, so they get one row of fields across the top of the screen, above the header: „Admin” · „Prowadzący” · „<imię>” (admin) or „Prowadzący” · „<imię>” (conductor). 56 px high, equal widths, the active one highlighted. The same row is the top bar of /admin. A regular singer never has this row.
- The row appears when the device becomes conductor and goes when the role is lost. That moves the lyrics once on that one device, at the same moment its controls appear or disappear.

## Who is what
- **Admin device** = this browser holds an admin login (the stored admin token). Three fields, always.
- **Conductor** = this device holds conducting now. The field „Prowadzący” is there while it does.
- **Name** = the name entered at the start („Anonim” for an anonymous entry). An admin browser that never joined uses the founder account, as „Wejdź jako Założyciel” did.

## What a tap does
- **Admin** → /admin (the browser is already logged in; an expired login shows the PIN form).
- **Prowadzący** → on a device that holds conducting: the conductor controls. On an admin device that does not: /admin → Kolędowanie, at „Przejmij prowadzenie”, where the existing two taps take over. A tap on the field never takes over by itself.
- **Name** → the regular participant view: the lyrics (or the Gospel when not active) exactly as a singer gets them, from the server state on the synced clock, with no controls. The device keeps conducting on the server; nothing is sent, the song is not touched. A tap on „Prowadzący” brings the controls back.
- Leaving for /admin closes the conductor page, as today: the song keeps playing on the clock and the admin panel shows „Nikt nie prowadzi” until the device returns.

## Not built (ask first)
- A separate second connection for the participant view. It uses the device's own connection and the singer code path. In Orszak (polling) mode singers poll while this device stays on the live socket; that difference stays.
- Releasing conducting from the role row („unless the admin releases it”: „Odbierz prowadzenie” in /admin already does that).

## Tests
Unit: which fields each kind of device gets; label keys. Walkthrough `tests/e2e/roles.mjs` (own container): admin phone Admin → Prowadzący (two-tap takeover) → name → Prowadzący → Admin; a regular singer (name only, header height unchanged); a non-admin conductor (two fields, the field goes when conducting is lost); the song never stops and the singer's words stay on time while roles are switched; sizes; no JS errors; screenshots `team/shots/roles-*.png`.
