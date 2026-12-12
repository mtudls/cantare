# REQ: everyone can lead their own kolędowanie + „Zaproś” (owner, 12 Dec 00:24 and 00:34 UTC)

His words (00:24): "daj każdemu z użytkowników, nawet temu, który jest w tej chwili tylko i wyłącznie odbiorcą, możliwość prowadzenia kolędowania i w tym zadaniu angażuj agentów poza GPT. Niech GPT robi swoją rzecz, bo dałem mu zadanie."
Coordinator restated the request, he confirmed "chyba dobrze rozumiesz", and he chose **A**: every user can start THEIR OWN kolędowanie, separate and parallel, with its own playlist. The people who join it follow it.
The boundary he accepted, i.e. what this does NOT mean: no listener can take conducting away from the current conductor during a running kolędowanie. Nobody loses their controls.

His words (00:34): "przy dzieleniu się [...] niech tam będzie po prostu napis zaproś bo nie wszyscy znają ten symbol a to ma być też dla ludzi starszych [...] niech wyświetli QR kod albo wyślij zaproszenie po prostu. Unikamy żargonu."

## Scope
1. **Lead your own.** Every user (not only the admin or the current conductor) has a plain way to start their own kolędowanie, with the same conductor controls, playlist, verses and sync as today. Several can run at the same time, independently.
2. **Joining.** People get into a given kolędowanie through the leader inviting them (QR / link). Decide in design what a person sees when invited to one while in another, and what happens when the leader ends it. No voids.
3. **„Zaproś”.** Replace the share symbol / „Podziel się” with the plain word „Zaproś”. Tapping it gives two plain choices: show the QR code, or „Wyślij zaproszenie” (native share / copy link). Update every text that says „Podziel się” (e.g. gate.locked.hint). No jargon anywhere in the new UI ("sesja", "link", "pokój" etc. avoided where a plain word exists; never "pokój").
4. **Keep:** everything from 0.17.11 (name + role fields, admin tree pick, Gospel, playlist, photo draft). Admin can still see/pick. Zero PII, zero deps, ~80 KB shell, glove targets, budget phones.

## Not in scope (standing rule: ask before adding)
Anything the owner did not ask for: list it in the design as a question for the coordinator, do not build it.

## Team
GPT (wJ:p5) is NOT part of this task. opus, fable, neon only.
Process: fable writes team/LEAD.md (short design, ≤120 lines, incl. open questions for the owner); opus and neon review it (append to LEAD.md: AGREE / OBJECT); coordinator relays owner questions; fable builds; opus + neon review in REVIEW-LOG; fable gates in GATE.md. Release 0.17.12 only with owner OK.

## Coordinator note (not the owner's words; use as design guidance, flag anything that adds UI)
- Split releases: **„Zaproś” alone as 0.17.12** (independent, small, ship first); **parallel kolędowania as 0.18.0**.
- Admin still sees all kolędowania and can stop any. A leader of their own kolędowanie does NOT become admin (no PIN, OCR, label editing).
- Singer lyric screen stays free of buttons except one discreet entry to "lead my own".
- Followers of a kolędowanie = people the leader invites (personal, tree-rooted invite).
- Sync budgets must still hold with several kolędowania at once, incl. the CDN cue per kolędowanie: benchmark it (bench/), do not argue.
- Tests: e2e incl. old-phone and iPhone (ios-webkit) checks. Granular commits.

## Owner answers (12 Dec 01:50 UTC): BINDING, these replace LEAD.md §8 where they differ
His words (abridged, voice): "na pytania 1, 2 odpowiedzi intuicyjne [...] pozostałe to już chyba są jakieś takie bardziej skomplikowane case'y. [...] chcemy, żeby już teraz dzisiaj można było zacząć z tego korzystać [...] żeby to było proste [...] żeby jakaś obca osoba z zewnątrz [...] nieproszona, żeby łatwo tego nie mogła zrobić [...] przekazanie przez cztero- czy pięcioliterowy kod to jest wystarczające. Albo przez wysłanie uczestnikom zaproszenia [...] niech to nie oznacza instalowanie aplikacji od nowa, tylko znalezienie się na tym samym kolędowaniu. [...] możliwość przekazania w dwóch kliknięciach prowadzenia komuś innemu i możliwość poproszenia o przekazanie prowadzenia na takim kolędowaniu domowym. Niech to się nazywa kolędowanie domowe."

- **Name:** „kolędowanie domowe”, everywhere in the UI.
- **Q1, Q2:** use the proposed defaults:
  - one line of text on the waiting and Gospel screens and between carols;
  - it can be started before the shared kolędowanie.
- **Goal: usable TODAY by people who already installed the app. Simple first.**
  - Q3–Q9: take the simplest safe proposed default.
  - Build nothing beyond what the owner listed, and add no extra screens.
- **Joining, two ways:**
  - (a) A short code of 4–5 letters that the leader shows and others type in. It is valid only while that kolędowanie domowe runs. Avoid letters that are easy to confuse. Rate-limit wrong guesses so an uninvited stranger can't easily get in. This code applies to kolędowanie domowe only; it replaces the old "no session codes" rule there and nowhere else.
  - (b) „Zaproś” / „Wyślij zaproszenie” (the existing invite flow).
  - Joining never means reinstalling: an installed app lands in the same kolędowanie domowe.
- **Handing over leading** to another person in the same kolędowanie domowe takes two taps.
- **„Poproś o prowadzenie”:** a participant asks, and the leader agrees with one tap. Nobody takes the controls without consent.
- **Coordinator suggestion (not the owner's words), for Q9 when it is full:** a clear message and an automatic wait instead of „Spróbuj za chwilę”. Fable picks whichever is simpler and has no void.
- No voids, no jargon. Release only with the owner's word. Include NOLINK.

## Owner correction (12 Dec 01:53 UTC): BINDING
His words: "kodów może nie być, ale generalnie chodzi o to, żeby to było super łatwe do dzielenia się [...] przez ekran [...] czy da się po prostu to zrobić inaczej niż przez kod QR".
- **Do NOT build the 4–5 letter code.** Joining a kolędowanie domowe goes only through „Zaproś”:
  - the QR code on the leader's screen, which others scan;
  - „Wyślij zaproszenie”, the phone's own send sheet (SMS, WhatsApp, …).
- Make this super easy: from a running kolędowanie domowe, „Zaproś” is one tap away for the leader.
- Each participant's „Zaproś” also invites people into the same kolędowanie domowe.

## „Zaproś” sheet layout (coordinator note 01:53, consistent with owner 00:34 "niech wyświetli QR kod albo wyślij zaproszenie")
- The sheet offers two plain buttons:
  - „Wyślij zaproszenie” (primary): the phone's send sheet.
  - „Pokaż kod QR”: tap it to get a big QR code and the line „Zeskanuj aparatem telefonu”.
- The QR code is shown only on request.
- This applies to the shared kolędowanie and to kolędowanie domowe, with the same personal, unguessable, tree-rooted invites. No letter code.
