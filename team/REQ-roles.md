# REQ: name and role switcher on every screen (owner, 09 Dec 16:34; "Super, goł!" 16:34:55)

His words: "Niech na każdym ekranie będzie (w intuicyjnym miejscu) imię które się wpisało na początku. A admin ma 3 takie pola. Admin, prowadzący oraz własne imię. Jak kliknie imię to ma podgląd zwykłego uczestnika (w tym osobną synchronizację, przechodząca przez ten sam Flow co dla innych użytkowinków). Podobnie, każdemu prowadzącemu pojawia się dodatkowe pole."
This replaces the planned "Panel admina" back-link (his 16:28 question: from the singer view on the phone there is no way back to /admin).

Scope:
- **Name on every screen.** Every screen (singer, conductor, Gospel, admin) shows the name entered at the start, small and in an intuitive place: suggested top-centre between the people count and „Podziel się”. It never shifts the lyrics.
- **Who sees which fields.** An admin device shows 3 fields: „Admin” · „Prowadzący” · „<own name>”. The current conductor shows 2: „Prowadzący” · „<own name>” (the field appears when they become conductor and disappears when the role is lost). A regular singer sees only the name, which is not a control.
- **What a tap does.**
  - Admin → /admin, already logged in.
  - Prowadzący → the conductor controls. Shown only when this device holds conducting; for admin, through the existing two-tap takeover. Never a silent takeover.
  - Own name → the regular participant view, with its OWN sync through exactly the same flow as any other user (same WS/cue path, clock sync, late join). No shortcut from admin or conductor state.
- **Rules.** The active role is clearly highlighted. Switching never stops the song for others. Conducting stays held while viewing as a participant unless the admin releases it. Labels are editable in Etykiety. Glove targets.
- **Tests.** A walkthrough with the admin phone going Admin → Prowadzący → name → back, and a regular singer, a conductor and a singer that are not admin. Also standing rules: nothing extra, no voids.

Release: 0.17.11 after the 0.17.10 Gospel gate (or together, if the gate is not done yet). Fable decides the placement in a short design note (team/ROLES.md) and builds. Opus is stuck at a selection prompt, so neon does the second review.
