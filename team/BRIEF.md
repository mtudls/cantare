# Cantare: team brief (read fully before doing anything)

You are one of three agents working together in this repo (`~/cantare`):
- **opus**: Claude Opus 5.5
- **fable**: Claude Fable 5.2
- **neon**: Gemini 4 Neon (agy)

A fourth Claude, the **coordinator**, runs outside herdr. It sends you prompts, runs the phases and reports to the owner, Mateusz.
**You do not split the work into private areas.** All three of you design the whole system, review the whole system and build it together.
Coordinate through the files in `team/`, not by chatting. Small items in `team/TODO.md` may be claimed one at a time so that two agents never edit the same file at once (see "Build protocol"), but each of you is responsible for the whole result.

## Hard deadline
Rehearsals start at **06:00 Warsaw = 05:00 UTC, 9 Dec 2026**. Check the time with `date -u`.
- **03:30 UTC**: a working, tested rehearsal build must be served on a public HTTPS URL. This comes first.
- Scale work, polish and variants come after that and must never break the rehearsal build.
- Tomorrow is a single singing session. There is no choosing of sessions and no room codes.

## Owner requirements (his words, condensed; all binding)
1. **Simplify extremely.** The admin/conductor controls the experience for everyone for the session. Singers have **no buttons**: they open the app and follow. The only thing they can do is close it.
2. **Conductor hand-off.** The conductor can pass conducting to another person by showing a QR code, which that person scans to borrow conducting. The conductor can take it back at any time. The borrower conducts the same session.
3. **Admin panel:** every user-visible label/field name is editable (e.g. "Prowadzący kolędowanie").
4. **No session codes.** There is one session only.
5. **Diode graph:** add a toggle that shows status diodes only. Draw a **ring** around a diode when the app is open and visible on that phone's screen. Lay the diodes out as a **Christmas tree**. Keep the paths (the lines between diodes) visible, with the **legend below**.
6. **Only the admin** can run the phone sync test.
7. Keep every functional requirement, but make the app **extremely simple, with flawless UX**.
8. **Admin:** add and remove carols, including **OCR from a photo** with tesseract.js in the browser (Polish `pol` traineddata) and an edit step. The admin uses a laptop, so this screen is designed for a laptop.
9. **All carols with full texts from https://koledy.eu/.** The owner has the site owner's permission. Import every carol with its full lyrics into a static JSON. Use polite crawling (≤2 req/s), and cache the raw pages in `data/koledy-raw/` (gitignored).
10. **Scale.** The architecture must allow **100,000 new installs per minute**. If an install or first load cannot be served at once, the user **waits automatically with a clear on-screen message and never has to retry by hand**. Sync for **100,000 people in one place must happen in under 2 s**.
11. **UI:** extremely simple but elegant and impressive. **Keep the lyrics light effects** ("Dyrygent Światłem": words light up on their beat). It is informative: it shows the **app version** and **time since install / since last update**.
12. Current features stay, but you may simplify them.
13. **Admin PIN:** read it from env `ADMIN_PIN` (set in `~/cantare/.env`, which is gitignored; never commit it and never print it in logs).
14. **Up to 3 UX variants**: v1 = exactly per spec, v2 = improved, v3 = what you jointly judge gives the desired effect best. They share one backend and data and are served at `/v1`, `/v2`, `/v3`. `/` serves the recommended one. v1 comes first. v2 and v3 only after the rehearsal build is live.
15. **Load test** with k6 or Gatling, including Cloudflare tunnel/edge buffering behaviour (WebSocket vs SSE vs polling through the tunnel, response buffering, connection limits). Test our own origin hard. Through Cloudflare, ramp responsibly and stop on errors: no DoS-like volume against Cloudflare's shared edge. Report real numbers.

## Facts about the environment
- srv001: Node v26 (mise), Docker, no reverse proxy, no tesseract binary (OCR runs in the browser).
- The app port is **3100**. Public access goes through a **cloudflared quick tunnel** (`cloudflared` is installed via mise; see `ps aux | grep cloudflared`). Quick tunnels are a stopgap with a limited number of concurrent requests. Measure them and design the 100k path accordingly (e.g. static assets on a CDN with long cache, a tiny state signal that can be edge-cached or broadcast). Document what the 100k production deploy needs. If it needs the owner's Cloudflare account, list it under "Owner actions".
- The existing code (v016) has zero dependencies: plain Node HTTP plus a hand-written WebSocket. Read `README.md`, `server/`, `public/` and `tests/`. Reuse what is good. Rewrite whatever fights simplicity or scale.
- Git: work on branch `claude/project-thread-6ql714` in `~/cantare` (already checked out). Commit small and often, with clear messages. **Do not push.** The coordinator pushes. Do not touch `~/.herdr/worktrees/cantare/worktree-great3`.
- Do not stop, kill or modify unrelated processes or containers on srv001 (mlflow, minio, mysql, ffmpeg, the other cloudflared tunnel on :8601, streamlit, the xbike agents).

## Phases
**A. Design (together).** Each agent writes `team/design-<you>.md`, max ~150 lines, covering: architecture, the data/state model, the sync protocol with a latency budget, the install/waiting-room strategy, caching, how the 100k numbers are met (justify with arithmetic), the rehearsal-tonight deployment vs the 100k deployment, the UX of each screen (singer, conductor, admin, diode tree), and risks.
Then each agent reads all three designs and writes `team/review-<you>.md`: what is best in each, what is wrong, and a proposed merged decision.
Then **opus** writes `team/ARCHITECTURE.md`, merging the strongest ideas, with a "Decisions" table and a `team/TODO.md` build plan.
**fable** and **neon** then append to ARCHITECTURE.md a "Sign-off" line: `AGREE` or `OBJECT: <reason>`. Objections are resolved in the file before building starts.

**B. Build.** Follow the build protocol below until the rehearsal build is live and tested.

**C. Harden and test.** Load tests, the sync-latency measurement, a check on real phones' viewport sizes with Playwright (Chromium at `/opt/pw-browsers/chromium` may not exist here, so check), then the v2/v3 variants.

## Build protocol
- `team/TODO.md` holds small items (≤30 min each): `- [ ] item`, claimed as `- [~opus] item`, done as `- [x opus] item (commit sha)`.
- Before you start an item, claim it (edit the line), then `git add team/TODO.md && git commit`. Re-read the file first. If someone else claimed the item, take another.
- Edit only the files your item needs. Before committing, `git pull`-style care applies: you share one working tree, so `git add` only your own files and never use `git add -A` or `git stash`.
- After each of your commits, review the latest commit of one other agent (`git log`, `git show`). Write problems into `team/REVIEW-LOG.md`, or fix them directly if the fix is small.
- `npm test` must pass, and the server must start, before you mark an item done.
- If you are blocked or need an owner decision, append it to `team/QUESTIONS.md` and carry on with something else.

## Quality bar
- Minimal size and latency. Use no framework unless it is justified by the numbers. Keep the singer bundle tiny (target < 60 KB gzipped, excluding carol data, which loads lazily per carol or as one cached JSON).
- The app is in Polish. Support dark mode, since people sing outdoors at night. Use large type, keep the screen awake with Wake Lock, and work offline after the first load.
- Every waiting/degraded state has a clear Polish message. Nothing silently fails.

## Owner concern added at 22:45 UTC: persistent connections and ISPs
Mateusz: "keeping 100000 connections might be heavy. Wouldn't other form be better?" He also asked whether ISPs would block a huge sync burst.
**Evaluate this direction first** (accept it or reject it with numbers in your design):
- **Singers use no WebSocket.** Phones poll a tiny state JSON (~1/s, with jitter), and Cloudflare edge-caches it for about 1 s. Set origin `Cache-Control: public, s-maxage=1, max-age=0`. Check how Cloudflare honours sub-minute origin TTLs on the free plan versus the Cache Rules edge-TTL minimums. Use a clean cache key (no query noise) and collapsed forwarding, so the origin sees about 1 req/s per PoP rather than per phone.
- The state holds the song, line/position, server timestamp and tempo. Clients render from a **synced clock**, not from when a message arrives. A conductor move is scheduled with a small lead time ("line N starts at T+1.5 s"), so every phone flips at the same instant despite polling delay. The end-to-end time must stay under 2 s.
- Only the conductor and admin use a write path.
- The clock offset comes from Date headers or a cached `/time` endpoint.
- **Cloudflare security layer:** Bot Fight Mode and Super Bot Fight Mode must not challenge the PWA or sync endpoints, and a JS challenge or interstitial must never break install or the Service Worker. Also cover WAF and rate-limit rules, DDoS heuristics, the WebSocket limits of the plan, and cache rules. Document the required Cloudflare settings in the README.
- **The real 100k risk is the local cell network, not the ISP.** All carol texts are downloaded at install, sync payloads are a few bytes, and phones keep in time on their own clock even after missing polls.

## CORRECTION (23:50 UTC): the existing app is the baseline. Read this before the sections above.
No separate requirements document exists anywhere: not in the repo, not on GitHub (no issues, PRs or wiki), not in the worktree, not in transcripts. **The requirements are the behaviour of v016 itself plus the owner's numbered changes.** Where the sections above conflict with this list, this list wins.
Features in v016 (`public/`, `server/`, `tests/regression.test.js`):
- **Invite tree (the "graph").** Access is by invite link only. The admin creates the root; each member can create unlimited invite links. People join by link or QR, giving a name or joining anonymously ("Anonim"). `server/invite-graph.js` stores who invited whom, with depth, in `data/invite-graph.json`. The **admin graph (`/admin`, tree-svg)** shows this invite tree with online status. **Requirement 5 applies to THIS graph:** the diodes are members, the paths are the invite edges, and the Christmas-tree layout, visibility ring and legend-below all apply here.
- **Account transfer** to another phone with a 12-letter code (XXXX-XXXX-XXXX).
- **Zero tracking.** A 1-byte heartbeat gives online presence.
- **Rooms with 4-letter codes, a leader who creates the room, and followers.** Requirement 4 removes codes and choosing: there is one fixed session. Requirement 1 makes the admin's conductor the leader, and singers get no buttons.
- **Two leading modes:** "Z rytmem" (beat clock with NTP-style ping/pong sync, tempo 75–125%, play/pause/seek/restart) and "Dyrygent" (manual step line by line, or tap a word). Verse pills select verses.
- **Lyrics light effect "Dyrygent Światłem".** Each word lights on its beat, with glow, scale and lift following the dynamics (pp…ff) and the melody contour. There is a breath bar and a 3-2-1 countdown, and an optional chord display.
- **Audio:** a Web Audio synth backing track with real melodies and chords, plus "Kamerton" (the starting pitch).
- **Color check (`color_check`)** is the phone sync test. Requirement 6: only the admin can run it.
- **Admin panel:** login with key (now `ADMIN_PIN`), stats (total, online, depth, link/QR/anon counts), the invite-tree graph with an inspector, **announcement** broadcast, and **logo** upload/reset. Requirement 3 adds editable labels everywhere.
- **PWA:** manifest, service worker, offline use, Wake Lock, install button, and an offline QR generator (`public/js/qr.js`).
- **Five carols with hand-made beat timelines** (`public/js/carols.js`: words with start/dur/dyn/pitch). Carols imported from koledy.eu (requirement 9) have text only. They must still look good, for example with even timing per syllable or word, or the conductor tapping lines. They must not break the existing timed five.
- Dockerfile and Cloud Run setup. No dependencies.
**The rebuild must keep all of the above unless a numbered owner requirement simplifies it.** Requirement 1 (no buttons for singers) means the follower dock's audio/chords toggles go, or become admin-controlled.
