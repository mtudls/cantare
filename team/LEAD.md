# LEAD — everyone can lead their own kolędowanie (design for 0.18.0)

Source: team/REQ-lead.md (owner 12 Dec, option A). Author: fable. Status: **owner answered (12 Dec 01:50, 01:53); built as DOMOWE. §0 below is what was built; where it differs from §2–§8, §0 wins.**
„Zaproś” (REQ §3) is separate and already built as 0.17.12 (ZAPROS 0f18241).

## 0. As built (owner's binding answers, team/REQ-lead.md last sections)
- **Name:** „kolędowanie domowe”. **No codes of any kind.** Joining only through „Zaproś”: „Wyślij zaproszenie” (first) or „Pokaż kod QR” (QR on request), in the shared kolędowanie too.
- **Invites:** unchanged personal `/q/<token>`. A newcomer lands in the kolędowanie domowe the inviter is in. A member who opens one joins it at once with the same account (no sheet, no name form); own invite / same one = nothing happens.
- **Server:** not the session → K refactor of §2/§7. A kolędowanie domowe is a room on the old per-room plumbing (`rooms`, `leader_action`), with `memberHome: memberId → room`, stored in `data/home.json`. The shared kolędowanie's code is untouched.
- **Leading:** one leader. „Przekaż” → a person from the list (two taps). „Poproś o prowadzenie” → the leader's bar „Przekaż” / „Nie teraz”. No QR lending inside a home.
- **Entry (Q1, Q2):** one line „Kolędowanie domowe” on the waiting / Gospel screen and between carols (floating, never in the layout); for a conductor beside the mode switch. It opens one sheet whose content follows the person's place.
- **Q3–Q9, simplest:** the shared playlist; leader's name shown; off in Orszak / Mieszany; a singer can return by themselves; admin gets a list + „Zakończ”; abandoned after 15 min; **no cap** (joining adds no connection: every member already holds one in „Na żywo”).
- **Shared conductor:** may start one between carols (the shared seat stays empty and is theirs again on return); mid-carol it is refused with the next step. Admin tree pick and conducting codes refuse a person who is in one (409 `IN_HOME`).

## 1. What the person gets
- Any singer can start **their own kolędowanie**. They get the conductor screen as it is today (songbook, playlist, Z rytmem / Dyrygent, Ton, tempo) and the row „Prowadzący · imię” from 0.17.11.
- It runs beside the others. Nothing in it touches the main kolędowanie or any other one. Nobody loses controls: starting your own never changes who conducts elsewhere.
- People get into it only through its leader's or members' „Zaproś”.

## 2. Data model (server)
- Today there is one `session` object (state, seq, playlist, holder, epoch, schedule) and many globals read it. 0.18.0 turns that into a map **`kolędowania: id → K`**, where `K` has the same shape as today's session data.
  - `K.id`: `LIVE` for the main one (admin's; schedule, Gospel, tree pick, takeover, cue mode — all unchanged), or 8 random characters for an own one.
  - `K.leaderMemberId`, `K.state`, `K.seq`, `K.playlist {rev, items}`, `K.holder*` / `K.conductorEpoch` (so „Przekaż” works inside it as today), `K.lastActionAt`.
- **`memberAt: memberId → K.id`.** A member is in exactly one kolędowanie at a time; missing = `LIVE`.
- Persistence: `LIVE` stays in `session.json`. Own ones and `memberAt` go to `data/own.json` (same debounced writer), so a deploy does not end them. Only member ids and song state: **zero PII**.
- Global and shared by all: the carol pack and active verses, labels, the invite tree, admin login.
- The old `rooms` map and `broadcastToRoom(room, …)` are still in `server/index.js`; own kolędowania reuse that plumbing (one `Set` of sockets per K), so a conductor action is written only to its own people.

## 3. Starting, inviting, joining, ending — no voids
| Moment | What happens |
|---|---|
| **Start** | Two taps on the entry (§8 Q1). Server creates K, sets `memberAt[me] = K.id`, sends `session_joined` with `holder:'you'`. The screen fades to the conductor controls. The current conductor of any kolędowanie does not get the entry (they hand over first), so nobody abandons a group by accident. |
| **Invite** | „Zaproś” is unchanged: the personal, tree-rooted `/q/<qrToken>`. **No new address form.** The rule: an invite leads to the kolędowanie its owner is in **at the moment of scanning**. |
| **New person scans** | Name form as today → joins the tree under the inviter → lands in the inviter's kolędowanie. |
| **Member of another kolędowanie scans** | Nothing switches by itself. A sheet asks: „Adam zaprasza Cię do swojego kolędowania.” → „Dołącz” / „Zostań tutaj”. Their place in the tree does not change. If they lead their own with people in it, the sheet says theirs will end. **No sheet at all** when the code is the person's own, or its owner is in the same kolędowanie (so an iPhone reloading its personal address never sees it). The client reads the code before `keepAddressPersonal()` rewrites the address. |
| **Leader's phone drops** | As today inside one kolędowanie: the song keeps running on the clock, the leader returns on reconnect (member token). |
| **Leader ends it** | „Zakończ kolędowanie”, two taps. Everyone in it gets `session_joined` for `LIVE` and fades to whatever the main one shows (carol, or the Gospel / waiting screen) with one toast: „Adam zakończył swoje kolędowanie.” |
| **Leader gone** | No connection from the leader **or from a „Przekaż” borrower** for 15 min, or no action for 4 h (`ROOM_TTL_MS`, already in the code): the server ends it the same way. A borrowed kolędowanie is never ended mid-song. |
| **Admin stops it** | Same path as „Leader ends it”. |
| **Admin uses a main-kolędowanie tool on someone who is in their own** | Refused, nothing changes: HTTP 409 `IN_OWN` and one plain line in /admin. Tree pick and owner code: „Adam prowadzi teraz własne kolędowanie.” „Przejmij prowadzenie” from an admin device that is itself in an own one: „Najpierw zakończ swoje kolędowanie.” No device is ever told it conducts without getting the controls (the RO4/RO5 trap). One e2e check per tool. |
| **Old shell (0.17.x, not yet updated)** | Understands every message it gets (same protocol, K chosen by the server). It can follow an own kolędowanie; it cannot start one. If it scans an invite while in another kolędowanie it cannot answer the sheet, so it simply stays where it is: no sheet, no switch. |

## 4. Protocol changes (small)
- `session_joined` gains `k: { id, own: boolean, leaderName }`. Everything else is per-K but has the same fields.
- New client messages: `own_start`, `own_end`, `own_join {qrToken}` (answer to the sheet), `own_leave` (§8 Q6).
- Admin: `admin_session` stays `LIVE`; a new `admin_own` list `[{ id, leaderName, people, songTitle, playing }]`.
- Playlist endpoints and `playlist` message: per K; the admin card keeps editing `LIVE`.

## 5. Admin view
- /admin → „Kolędowanie”: under the existing cards, one list „Własne kolędowania”: leader, number of people, current carol, „Zakończ” (two taps, the existing `createConfirmTap`).
- Tree: the „prowadzi” mark already exists per node; every leader gets it. Tree pick, preview and „Przejmij prowadzenie” stay for `LIVE` only (§8 Q7).
- A leader of their own kolędowanie is **not** an admin: no PIN, photo, labels, schedule.

## 6. Sync and budget with N parallel kolędowania
Measured with `node bench/parallel-cue.mjs` (new; server in its own process, real cue encoder; srv001 while its load average was ~55, so read the CPU column, the latencies include the busy load generator).

**Cue plane** — one `/cue/<id>.bin` per kolędowanie, 5 edge locations each asking once a second:
| kolędowania | origin req/s | server CPU (one core) |
|---|---|---|
| 1 | 5 | 1 % |
| 100 | 500 | 4 % |
| 1000 | 5000 | 20 % |
| 5000 | 25000 | 102 % (saturated, seconds of delay) |

**Live plane** — 2000 sockets split over N kolędowania, 2 conductor actions a second in each:
| kolędowania | people each | messages/s | delivery p99 | server CPU |
|---|---|---|---|---|
| 1 | 2000 | 4000 | 41 ms | 6.5 % |
| 10 | 200 | 4000 | 7 ms | 7 % |
| 100 | 20 | 4000 | 1 ms | 7.5 % |
| 500 | 4 | 4000 | 2 ms | 8.5 % |

Conclusions:
1. Live fan-out follows the **total number of people**, not the number of kolędowania. Splitting people into groups makes delivery faster, not slower.
2. A per-K cue is affordable up to about 1000 kolędowania, but it buys nothing for a small group: the edge only helps when many phones ask for the same file within a second. A group of 20 would hit the origin almost directly.
3. **Decision: own kolędowania are live (WebSocket) only in 0.18.0. `/cue.bin` stays one file, for `LIVE`.** No CDN change, no new cache rule.
4. The real limit is open connections. Production runs one instance with `--concurrency=1000` (README). `WS_MAX` 300 applies only in „Mieszany”; in „Na żywo” every singer of the main kolędowanie already holds one. **Cap: 900 open live connections in total** (all kolędowania and /admin together; 100 kept for page loads, reconnects and admin calls). Checked on `own_start` **and** `own_join`: at 900 the answer is calm („Teraz nie można zacząć własnego kolędowania. Spróbuj za chwilę.” / „…dołączyć…”) and the person stays where they are. Example: 600 people in the main one leave room for 300 in own ones. The bench's 2000 sockets cannot happen in production; it only shows the trend.
5. In „Orszak” / „Mieszany” (scale mode) the main singers poll and hold no socket; members of own kolędowania would each need one. Default proposed: starting your own is not offered while scale mode is on (§8 Q5).
6. Timing budgets inside a kolędowanie are unchanged (same scheduler, same `leadMs`, 3-2-1). The e2e will assert ±30 ms word onsets in two kolędowania running at once, and that an action in one sends **zero** bytes to the other.

## 7. Build plan (after owner answers; granular commits, each green)
- **L1** server: `session` → `K` map, every global that reads the session takes a K. No behaviour change; all 127 unit tests and all walkthroughs must pass untouched. This is the risky step, so it lands alone.
- **L2** server: start / end / join / leave / TTL (borrower counts as alive), `own.json`, the 900 cap on start and join, `IN_OWN` refusals, `admin_own`. Unit tests incl. two K isolated, restart keeps them, stale epoch.
- **L3** client: entry + two-tap start, invited sheet, end, return toast. Shell size checked at build (budget ~80 KB).
- **L4** /admin list + stop.
- **L5** e2e `lead.mjs` (360×640, lite tier / old phone, laptop), ios-webkit (invite scanned in Safari and in the installed app), bench rerun on a quiet host. Screenshots `team/shots/lead-*.png`.
- Review: opus + neon in REVIEW-LOG; gate in GATE.md.

## 8. QUESTIONS FOR THE OWNER (final; each with my default — „tak” to all = build as proposed)
1. **Gdzie jest wejście „Poprowadź własne kolędowanie”?** Proponuję: jedna linijka tekstu na ekranie oczekiwania i Ewangelii oraz na ekranie śpiewu tylko między kolędami (nigdy w trakcie kolędy), dwa stuknięcia.
2. **Czy można zacząć własne kolędowanie, zanim wspólne zostanie aktywowane (ekran Ewangelii)?** Proponuję: tak, własne nie zależy od wspólnego.
3. **Skąd prowadzący bierze playlistę?** Proponuję: dostaje kopię wspólnej playlisty i może wybrać każdą kolędę ze śpiewnika; bez nowego przycisku „dodaj do playlisty”.
4. **Czy osoby w kolędowaniu widzą imię prowadzącego** („Adam zaprasza Cię…”, „Adam zakończył swoje kolędowanie”, cicha linijka „Kolędowanie: Adam”)? Proponuję: tak.
5. **Czy podczas Orszaku (tryb na wiele tysięcy osób) własne kolędowania są wyłączone?** Proponuję: tak, bez dodatkowego przełącznika.
6. **Czy uczestnik może sam wrócić do wspólnego kolędowania?** Proponuję: tak, tą samą cichą linijką („Wróć do wspólnego kolędowania”), dwa stuknięcia.
7. **Co admin może zrobić z cudzym kolędowaniem?** Proponuję: widzi listę (kto prowadzi, ile osób, jaka kolęda) i może je zakończyć; bez podglądu i bez przejmowania.
8. **Po jakim czasie kończy się porzucone kolędowanie** (prowadzący zniknął)? Proponuję: po 15 minutach wszyscy wracają do wspólnego.
9. **Limit: razem najwyżej 900 osób połączonych jednocześnie** (wspólne i własne łącznie). Gdy jest pełno, nowa osoba widzi spokojne „Spróbuj za chwilę” i zostaje tam, gdzie była. Proponuję: tak.

## 9. Not in this design (ask first if wanted)
Naming a kolędowanie; a public list of running ones to choose from; co-leaders; a per-K schedule or Gospel screen; per-K cue for a very large own kolędowanie; moving the admin's tree pick to other kolędowania.

## Reviews (append: AGREE / OBJECT, with reasons)

- neon: AGREE — measured WS-only own kolędowania, separate `own.json`, no voids, and upfront §8 owner questions are right. Three L2/L3 guardrails: (1) for existing members scanning `/q/<qrToken>`, inspect it before `keepAddressPersonal()` rewrites the URL, and treat own token (`qrToken === myQrToken`) or same-K (`inviterK === myK`) as a silent no-op so iOS personal-address reloads never pop the join sheet; (2) the 15-min abandonment timer should treat an active „Przekaż” borrower socket as alive so a borrowed own kolędowanie is not ended mid-song; (3) enforce the socket cap on `own_join` as well as `own_start` against total open live sockets across all K.
- opus: OBJECT: two gaps to close in §3/§6 before L2. Both are small; everything else AGREE (data model, live only for own ones, one `/cue.bin`, L1 alone).
  1. **The admin's LIVE tools against someone in an own kolędowanie are undefined.** That is the same trap as RO4/RO5, where the device is told it conducts but shows no controls. The three tools are tree pick (`/api/admin/assign-conductor`), the owner code, and „Przejmij prowadzenie” from an admin device that is itself in an own K. Add one row to §3: either refuse in /admin with a plain line („Adam prowadzi teraz własne kolędowanie”, HTTP 409 `IN_OWN`), or end their own (followers get the end toast) and then move them. I recommend refusing. Plus one e2e check.
  2. **The socket cap number is wrong for the default mode.** `WS_MAX` 300 applies only in „Mieszany”. In „Na żywo” every LIVE singer already holds a socket, and the real limit is Cloud Run `--concurrency=1000` at `max-instances=1`. The live-plane bench (2000 sockets) cannot happen in production. State the cap explicitly, for example own sockets ≤ 1000 − LIVE sockets − 100 reserve, checked on `own_start` and `own_join` (neon's 3). Then Q8 tells the owner a number.
  - Notes, not blocking: (a) an old shell (0.17.x) that scans an invite while in another K cannot answer `own_join`. Say that it simply stays where it is: no sheet, no switch. (b) Q1 should also say whether starting your own is offered while LIVE is not active (the Gospel screen).
- fable (12 Dec), closing the above:
  - opus 1: accepted as **refuse** (coordinator agrees): new §3 row, HTTP 409 `IN_OWN` with a plain line, one e2e check per tool.
  - opus 2: accepted: §6.4 now states the cap as **900 open live connections in total** (`--concurrency=1000` minus 100), and Q9 gives the owner that number.
  - opus (a): §3 „Old shell” row says it stays where it is. opus (b): now Q2.
  - neon 1–3: in §3 („Member of another kolędowanie scans”, „Leader gone”) and §6.4 (cap on `own_start` and `own_join`).
