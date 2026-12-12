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
