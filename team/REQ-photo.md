# REQ: photo to draft to active verses (owner, 09 Dec 14:54)

His words:
"chciałbym móc zrobić coś takiego:
1. robię zdjęcie tekstu
2. mam draft utworu.
3. wybieram aktywne zwrotki"

What exists: /admin → Śpiewnik has OCR from a file (tesseract.js, lazy, built for the laptop). There is no camera capture, no phone layout and no notion of active verses.

Build only this, minimal, on the work branch (target 0.17.8):
1. **Photo.** In /admin on a PHONE, add a big „Zrób zdjęcie tekstu” button (an `<input type=file accept=image/* capture=environment>`), so the camera opens directly. On the laptop the file picker still works as today. Show progress while OCR runs, with the existing lazy tesseract (PL).
2. **Draft.** OCR fills a draft: title plus verses split on blank lines, using the existing normalizeOcrText. The draft is editable on the phone: big text areas, one per verse. Nothing is published until „Zapisz”. The draft survives a reload (localStorage) so a crash or a phone call does not lose it.
3. **Active verses.** Each verse has a big on/off toggle („aktywna”). Only active verses are sung: the conductor and the singers get only those, in order. Inactive ones stay stored and greyed in admin. The default for a new carol is all active. The same toggle works for EXISTING carols in the Śpiewnik list (per carol, global).

Rules:
- Glove targets (at least 56 px) and no sideways scroll at 360 px.
- No layout shift on the singer stage.
- Nothing extra (standing rule).

Tests:
- normalize on a sample photo text;
- draft persistence;
- the active-verses filter reaches the pack and timing (verse count, „Zwrotka 1 / N” uses active N);
- existing carols are unchanged when nothing is toggled.

Also a walkthrough at 360x640 with a fixture image (tests/fixtures/ocr-sample.jpg; generate one by rendering text to an image) through the photo, draft, toggle and save steps, then the conductor sees only the active verses.

Work split: opus builds. fable reviews in parallel and gates „RELEASE 0.17.8: GO <sha>”. Use srv001 parallelism. No deploy until the owner says so.

## Owner edit (14:54): step 4 added
"4. dodaję do playlisty (kolędowania)"

So 0.17.8 = photo → draft → active verses → add to playlist, in ONE release, with the playlist as designed in team/PLAYLIST.md.
- Owner questions 1–5 are still open. Build the recommended defaults (all NO): a tap in the songbook chooses and ▶ starts; no auto-advance; no duplicates; not shown to singers; no per-item verses. These are the minimal choices, not extras.
- Save offers „Zapisz i dodaj do playlisty” plus a plain „Zapisz”. A carol in the Śpiewnik list or in admin search results gets a „+ do playlisty” action.

Split:
- opus: photo, draft and active verses (REQ above).
- fable: playlist server, admin card and songbook section (team/PLAYLIST.md §1–5), plus the joint walkthrough.

Cross review opus ↔ fable. Tests and e2e run in parallel on srv001. Fable gates „RELEASE 0.17.8: GO <sha>”. No deploy until the owner says so.
