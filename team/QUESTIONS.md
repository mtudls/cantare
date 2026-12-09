# Questions for the owner (Mateusz)

## Q1 (blocks Orszak scale, not the rehearsal): proxied Cloudflare DNS, option A or B?
Today `cantare.mtudls.pl` is a DNS-only (grey) CNAME to `ghs.googlehosted.com`. That means **no edge cache at all**, so none of the 100k numbers hold until it is proxied (orange).
- **A. Keep the Cloud Run domain mapping and switch the record to proxied.** Set SSL/TLS = Full (strict) and do not force an HTTPS redirect on `/.well-known/*`.
  - Simplest.
  - Risk: renewal of Google's managed certificate behind the proxy is **unverified**. If it fails, the origin cert expires in ≤90 days.
- **B. Proxied CNAME to `carmen-508498646114.europe-west1.run.app`, with an Origin Rule that overrides the Host header and SNI to the run.app host.**
  - There is no dependence on the domain mapping cert.
  - Needs the Origin Rule host override; check that your plan includes it.
- **Our recommendation:** B if the plan allows Host override, otherwise A plus a calendar check of the cert.
- **Either way, not before the 06:00 rehearsal:** a DNS change during the window risks the SSL backoff described in doc pitfall 4.

## Q2: Cloudflare plan, and may Bot Fight Mode go off for the whole `mtudls.pl` zone?
On Free, BFM cannot be skipped by any rule. It would challenge cue polls and break SW install. The alternative is Pro with Super Bot Fight Mode and a skip rule.

## Q3: May "sync < 2 s for 100k" be read as: start alignment < 100 ms (schedule-ahead) + cue propagation p95 < 2 s (worst ≈ 2.6 s)?
A strict 2 s worst case is impossible with Cloudflare's 1 s minimum edge TTL plus tower RTT. Dyrygent line taps at 100k arrive 1–2 s late, so we recommend Z rytmem for Orszak.

## Q4: May the singer waiting screen (before the start time) show the personal QR and transfer key as plain content (no buttons)?

## Q-T1 (opus, transfer): placement and two small options left out (BRIEF rule)
- **Built (please confirm):** the link sits in the singer footer. On the waiting screen it is always there. On the stage it appears in the singer dock only between songs and is hidden while a carol plays. Reason: during a live kolędowanie singers stay on the stage and never see the waiting screen.
- **Not built, ask first:**
  1. A copy of the link in the conductor's „Udostępnij zaproszenie” sheet. Today a conductor sees the link only on the waiting screen.
  2. Keep the „Aplikacja przeniesiona…” screen after the old phone reloads. Today a reload shows the normal invite gate („Wstęp przez link zaproszenia…”), which says the same thing: scan an invite.

## Q-A1 (opus, tree-assign): the tree has no "holder marking" yet
The request says "the tree's existing holder marking shows it", but the tree has no such marking today. The conductor is shown in /admin → Kolędowanie („Prowadzenie: …”, live via `admin_session`), and the inspector confirms the pick („Prowadzi teraz ta osoba.”). Under the standing rule I did not add a marker to the tree. Do you want one (for example a small baton ring on the conducting node)?

**Answered 09 Dec (GATE.md, owner, final):** item 6 = NO. The link is on the waiting screen only (407053e). The two extras stay unbuilt.

## Q-P1 (fable, photo/active verses, 09 Dec): when does switching a verse off take effect if that carol is being sung right now?
Recommendation: **from the next start of that carol, never mid-song.** Applying it at once would make the lyrics jump for everyone in the middle of a verse. Built this way unless the owner says „od razu”.

## Q-P2 (fable, photo/active verses): may ALL verses of a carol be switched off?
Recommendation: **NO, the last active verse cannot be switched off** (a carol with nothing to sing would only confuse the conductor). To remove a carol there is already „w programie” / delete. Built this way unless the owner says otherwise.

## Q-P3 (fable, photo): one photo per draft, or several photos added to the same draft (a carol printed on two pages)?
Recommendation: **one photo per draft for now**; a second page can be typed or pasted into the draft. Several photos are NOT built unless the owner says yes.

## Q-P4 (opus, photo/active verses): should „aktywna” also work for the 5 hand-timed carols (Cicha noc, Wśród nocnej ciszy, Bóg się rodzi, Przybieżeli do Betlejem, Lulajże, Jezuniu)?
They ship inside the app with hand-made word timing, not in the carol pack, so switching one of their verses off means re-timing the carol on every phone. Recommendation: **NO for 0.17.8.** Their toggles are not built; in the Śpiewnik list they stay „Chroniona” (they can still be added to the playlist). If the owner wants it, it is a separate change.
Note on Q-P3: a second photo taken into the same draft adds its verses at the end, as the laptop OCR already did before; nothing new was built for it.
