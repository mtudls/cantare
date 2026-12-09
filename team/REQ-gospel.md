# REQ: Gospel screen while the kolędowanie is not active (owner, 09 Dec 15:22)

His words: "Następnie wydaniu przygotuj taki flow, żebym przygotowywał kolędowanie i w trakcie, jak kolędowanie jeszcze nie jest aktywne, wszystkim wyświetlają się teksty Ewangelii związane z Bożym Narodzeniem, bez żadnych przycisków i tylko się tak przewijają, a dopiero kiedy się kolędowanie aktywuje, no to wtedy zaczynają się wyświetlać teksty."

Target: 0.17.9, together with photo → draft → active verses → playlist. All of it is "preparing the kolędowanie". Start AFTER 0.17.8 is live. Design round first (neon, opus, fable; fable decides in team/GOSPEL.md with OWNER QUESTIONS). No code before the owner's answers.

Scope:
- Two states: „w przygotowaniu” (inactive) and „aktywne”.
  - Admin: „Aktywuj kolędowanie” / „Zakończ kolędowanie”, editable labels, with a second-tap confirm like the takeover.
  - Map this onto the existing schedule state (live, startAt/endAt) rather than adding a parallel one. Decide how.
- While inactive, ALL singers see Christmas Gospel passages that scroll slowly by themselves, with no buttons. The reference is shown (e.g. „Łk 2, 1–14”) and the passages loop.
  - Cheap on old phones: a CSS transform animation with no per-frame JS; the lite tier steps slowly.
  - The status dot and the people count stay.
- On activation, every phone switches to the carol screen at the same clock-scheduled moment, with a smooth crossfade.
- Passages: Łk 2,1–20; Mt 1,18–25; Mt 2,1–12; J 1,1–14.
- Text: copyright matters. Biblia Tysiąclecia is under copyright. A public-domain Polish translation is needed (Wujek 1599/1923 or Gdańska); the owner decides. Prepare with Wujek, modernised spelling only. The text goes in the cached pack: no extra requests.
- Nothing else (standing rules: ask before adding; no voids).

## Owner answer (15:29)
"Niech dzielenie się zostanie": „Podziel się” stays visible on the Gospel screen. „Zainstaluj” is hidden there. The people count and the connection dot stay.
Still open: the translation (default: Wujek, modernised spelling) and whether to add Łk 1,26–38 (default: not added).

## Owner answer (15:29): translation
"Przekład Biblia Wujka." Use the Wujek Bible (public domain), with modernised spelling only. Łk 1,26–38 has not been answered, so it is not added.

## Owner answer (16:18) to GOSPEL question a
"A nie. W ogóle ten komunikat jest mylący. Możemy na razie nie pokazywać tej funkcji."
Hide the „Przenieś moją aplikację na inne urządzenie” UI everywhere: waiting, singer and Gospel screens. Keep the code and endpoints, because the iOS install claim (0.17.8) shares the token mechanism and must keep working. An old move link that is opened still gets a calm next step (no void). This goes in 0.17.9.

## Owner answers (16:19): "B tak / C teraz co jest."
b = YES: „Zakończ kolędowanie” stops a playing song for everyone at the same scheduled instant. c = release now what is ready (0.17.9, without Gospel). Gospel = 0.17.10.

## Owner (17:0x): "go with Original Spelling"
Łk 2,14 keeps „dobrej wolej” (no grammar change). Whether to drop the spelling modernisation altogether (é, Józeph, Bethlehem…) has been asked; until he answers, it stays as built.

## Owner (17:1x), his words: "Tak, cytujemy źródła wiernie, zgodnie z oryginalną pisownią."
The Gospel passages use the EXACT Wikisource text of Wujek 1923 with ORIGINAL spelling (é, Józeph, Nazareth, Bethlehem, mirrhę, Marya, -em/-emi, wolej…). Drop the spelling-change table entirely; the test compares byte-for-byte with the recorded revisions. The reference line stays as is.
