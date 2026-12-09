# Cantare: team brief (read fully before doing anything)

## STANDING OWNER RULE (09 Dec, 15:15 UTC): no voids
His words: "Generalnie użytkownik nie powinien trafiać w jakąś pustkę."

Every entry path shows a clear, friendly next step, never a blank or dead screen. Where possible it offers a recovery action. Fable gates on this rule too.


## STANDING OWNER RULE (09 Dec, 09:16 UTC) — read first
His words: "zasada na przyszłość: żeby coś dodać, musi istnieć potrzeba, efekt pożądany. Pytaj przed dodaniem czegoś kolejny raz."
- Nothing gets added without a real need and a clear desired effect.
- Any UI element, feature or behaviour the owner did not ask for must be asked about first, through the coordinator, and not built until he says yes.
- Removing and simplifying are always welcome.
- Fable gates on this rule: an unrequested addition is a NO-GO until the owner approves it.


## 0. Source of truth
**`docs/REQUIREMENTS_AND_ARCHITECTURE.md` (owner, commit ab26249) is the binding baseline.** Read it first, completely.
Everything it lists as implemented in v016 must keep working unless a change in §2 below simplifies it.
Its §4 (static-first, a CDN-cached binary cue, schedule-ahead, budget phones, stress tests) is the target architecture.
Where this brief and that doc disagree, **the doc wins**, except for the owner's explicit changes in §2.

Strict rules from the doc, repeated here:
- **Never use "pokój" in the UI.** Always write "kolędowanie". The word stays only inside carol lyrics, where it means "peace".
- **Zero PII.** Store only the graph fields listed in the doc. Do not store IP, UA, OS, screen, timezone, language or lastSeenAt.
- Use **zero dependencies** and vanilla ES modules. Keep the shell around 80 KB.
- Use glove-size touch targets.
- Use only compositor-friendly animations (`transform` and `opacity`). There must be no jank on 5-year-old budget Android phones.
- Production runs on **GCP Cloud Run**: europe-west1, project `carmen-mtudls`, service `carmen`, with GCS FUSE at `/app/data`. The production domain is **https://cantare.mtudls.pl**. It is live, and carmen.mtudls.pl is legacy. Always build links from `location.origin` and never hardcode a host. Where a host must be named (README, tests, docs), use cantare.mtudls.pl. **Do not deploy.** The coordinator deploys only with the owner's OK.

## 1. Team and process
- **The team:** opus (Claude Opus 5.5), fable (Claude Fable 5.2), neon (Gemini 4 Neon, agy) and grok (Grok 4.7). All four designed together. **Owner rule (23:15 UTC): grok never writes code.** It only reports inconsistencies, read-only, in team/INCONSISTENCIES.md. Lane G belongs to opus.
- **Budget:** the owner needs his model quotas tomorrow. Be frugal: one design round and one review round, short outputs, scripted tests (k6/node) rather than agent-driven tests, and no swarms.
- **The coordinator:** a fourth Claude outside herdr. It runs the phases, pushes and reports to the owner, Mateusz.
- **No private task areas.** All three of you design, review and build the whole system together. You coordinate through the files in `team/`.
- **Phase A, design (together):**
  - Each of you writes `team/design-<you>.md` (≤150 lines) covering how to implement the §2 changes on top of v016 and how §4 of the doc is reached. Justify the numbers.
  - Each of you then reads all three designs and writes `team/review-<you>.md`.
  - **opus** merges the result into `team/ARCHITECTURE.md`, with a Decisions table, and into `team/TODO.md`.
  - **fable** and **neon** append `AGREE` or `OBJECT: <reason>`. Objections are resolved before any build starts.
- **Phase B, build:**
  - Items in `team/TODO.md` are ≤30 min each: `- [ ] x` → `- [~you] x` → `- [x you] x (sha)`. Commit the claim before you start.
  - You all share one working tree, so `git add` only your own files. Never use `-A` or stash.
  - After each of your commits, review another agent's latest commit and log it in `team/REVIEW-LOG.md`.
  - `npm test` must pass.
  - Questions for the owner go in `team/QUESTIONS.md`.
- **Phase C:**
  - Stress and load tests (doc §4C, plus k6/Gatling).
  - CPU-throttled browser profiles (Playwright, 6× throttle).
  - Then the UX variants.
- **Git:**
  - Work on branch `claude/project-thread-6ql714` in `~/cantare`. **Never push.**
  - Leave `~/.herdr/worktrees/cantare/worktree-great3` alone.
  - Don't touch unrelated processes or containers on srv001.
- **Deadline:** rehearsal at **06:00 Warsaw = 05:00 UTC, 9 Dec**. A tested build must be ready for the coordinator to deploy by **03:30 UTC**. The rehearsal build comes first and scale work second. Check the time with `date -u`.

## 2. Owner's changes for tomorrow (binding, on top of the doc)
1. **Simplify extremely.** When the admin sets the *kolędowanie* for a fixed time, the admin/conductor controls the experience for every singer for that period. **Singers have no buttons.** All they can do is close the app.
2. **Conductor hand-off.** The conductor passes conducting by showing a QR code, and the other person scans it to borrow conducting. The conductor can pull it back at any time. The borrower leads the same *kolędowanie*.
3. **Admin panel:** every user-visible label/field name is editable (e.g. "Prowadzący kolędowanie").
4. **No codes and no choosing.** Tomorrow is a single *kolędowanie*. Hide or skip the 4-character code entry and the selection screens. Joining by invite link/QR stays, as do name/"Wejdź anonimowo", the transfer key and the zero-PII graph.
5. **Invite-tree graph in `/admin`:**
   - Add a toggle to show **status diodes only**.
   - Draw a **ring** around a diode when the app is open and visible on that member's screen (Page Visibility, carried in the existing minimal heartbeat with no new PII).
   - Lay the tree out as a **Christmas tree**.
   - Keep the **paths** (the invite edges) visible, and put the **legend below**.
6. **Only the admin** can run the phone sync test (the Orszak RGB color check).
7. Keep every function, but make it **extremely simple, with flawless UX**. It must be elegant and impressive: keep the lyrics light effect. It must also be informative: keep the footer with install time, version and last sync. Current functions stay, and you may simplify them.
8. **Admin: add and remove carols**, including **OCR from a photo** with tesseract.js in the browser (Polish `pol` data) and an edit step. The admin uses a laptop, so this screen is designed for a laptop. Load tesseract lazily, on the admin page only. It must never enter the singer bundle.
9. **All carols with full texts from https://koledy.eu/.** The owner has the site owner's permission. Crawl politely (≤2 req/s) and cache raw pages in `data/koledy-raw/` (gitignored). Imported carols have text only: give them a sensible light effect (e.g. even word timing at the conductor's tempo, or tapping lines in Dyrygent mode). Leave the 5 hand-timed carols untouched. Carol data must stay offline-cached, but the singer shell must stay small: split it out into one cached JSON loaded after the shell.
10. **Scale** (the owner's words): allow **100,000 new installs per minute**. If an install cannot be served at once, the user **waits automatically with a clear message and never has to retry by hand**. **Sync must take under 2 s for 100,000 people in one place.** The owner prefers polling a CDN-cached cue to holding 100k connections, which matches doc §4A. Also cover:
    - Cloudflare's security layer: Bot Fight Mode must not challenge the PWA or cue endpoints, and no challenge page may break install or the SW.
    - Cache rules, WAF/rate limits and DDoS heuristics.
    - Document the required settings in the README.
    - Explain the cell-tower risk. ISP blocking is not the issue.
11. **Up to 3 UX variants**, all sharing one backend:
    - v1 = exactly per spec
    - v2 = improved
    - v3 = what you jointly judge gives the desired effect best

    Serve them at `/v1`, `/v2`, `/v3`, with `/` serving the recommended one. v1 comes first.
12. **Admin login uses PIN** from env `ADMIN_PIN` (in `~/cantare/.env`, gitignored). This replaces `ADMIN_KEY`, keeping it as a fallback. Never commit or log the PIN.
13. **Load testing** with k6 or Gatling, run against our own origin. Ramp responsibly through Cloudflare and stop on errors: no DoS-like volume at the shared edge.

## 3. Environment
srv001 has Node v26 (mise) and Docker. It has no gcloud and no tesseract binary. Run the local test server on port 3100.

## Owner decision (23:08 UTC): Cloudflare
Option **A**: proxy the existing cantare.mtudls.pl record (orange) with SSL **Full (strict)**, but only after verifying that the Google-managed certificate still renews behind the proxy. **Do not switch it tonight.** Design for it. Write exact step-by-step README instructions plus that verification check, including Bot Fight Mode OFF on the free plan, cache rules and Tiered Cache.

## Owner request (23:08 UTC): Terraform for Cloudflare (P1)
Add `infra/cloudflare/` Terraform using the official cloudflare provider. Cover: the cantare DNS record (proxied, behind a variable so it can stay grey until verified), SSL Full (strict), Bot Fight Mode off, Tiered Cache, the cache rules, the configuration rules (security level, BIC off on the app paths), and the DDoS override for /api/cue. Take the API token from `CLOUDFLARE_API_TOKEN` env, never committed. Add a README with the plan/apply steps and the cert-renewal check. **Nobody applies it tonight.** It must pass `terraform validate` if terraform is available (do not install it system-wide; a local binary in `~/.local/bin` is fine).
Terraform details: use the current major version of the cloudflare provider (check its docs). zone_id and account_id are variables, and the proxied toggle variable defaults to false. Gitignore `*.tfstate*`, `.terraform/` and `*.tfvars`. The README must list the minimal token permissions.

## Roles (23:16 UTC, from the coordinator)
- **fable is the gatekeeper and has the final say.** It must be demanding and rigorous.
  - fable reviews every commit from opus and neon against: docs/REQUIREMENTS_AND_ARCHITECTURE.md, this brief, ARCHITECTURE.md, UX quality, the performance budgets and correctness.
  - fable records the verdict in `team/GATE.md`, one line per commit: `<sha> APPROVED` or `<sha> REJECTED: <what to fix>`.
  - If a commit is rejected, its author fixes it in a new commit, which fable then reviews.
  - fable settles any disagreement, including grok's findings in INCONSISTENCIES.md, by writing `ACCEPT` or `DISMISS` next to each finding.
- **Release rule:** the coordinator deploys only a tree where every commit since `ab26249` is APPROVED in GATE.md, or where a later approved commit supersedes it.
- **Builders:** opus (lanes S + G) and neon (lane C) write code. fable keeps building lane U, and its own commits are reviewed by opus.
- **grok** is read-only and reports to fable.
- **Review checkpoints for fable:** ~00:15, ~01:15, ~02:15 and a final pass at 03:00–03:20 UTC. At each checkpoint, review all commits not yet gated. Keep reviews short and concrete.

## Measure, don't debate (owner, 23:16 UTC: "some benchmarking can mean more than many discussions")
When agents disagree, or fable doubts a choice, settle it with a quick scripted benchmark instead of another discussion round. fable's gate decisions cite the numbers from `team/BENCH.md`.
Scripts go in `bench/`, use zero dependencies (node built-ins; docker images are allowed as runners), and each runs in a few minutes against a **local** instance on srv001.

**Lane B, owned by neon.** Order: C1 → C2 → B1 → C3… → B2/B3. B1 is short.
- **B1 `bench/server.mjs`:** node `http` client with keep-alive agents. Measures joins/s, `/cue.bin` (or the current state endpoint) req/s, and p50/p95/p99 latency at fixed concurrency steps. Output is a table appended to `team/BENCH.md`. Optional cross-check: `docker run --rm --network host grafana/k6`.
- **B2 `bench/client.mjs`:** Playwright via `docker run --rm --network host mcr.microsoft.com/playwright:<pinned>`. Low-end mobile profile (360×640, DPR 2), CDP `Emulation.setCPUThrottlingRate 6`. Measures cold start (FCP/TTI), long tasks and dropped frames during word illumination, JS heap after a 20-min simulated song loop (time is accelerated where possible), and the gzipped bundle size of the singer shell.
- **B3 `bench/sync-spread.mjs`:** N (e.g. 200) headless node clients follow the session. Schedule a start, then record each client's computed start instant against the true anchor. Report spread p50/p95/max. Run it for the WS path now and for the cue path when P1 lands.

## TOP PRIORITY (owner, 23:17 UTC): SYNC beats SMOOTHNESS
Mateusz: "Sync is more important than smooth (especially on old phones)."
- On a slow or old phone, **staying on the right word at the right moment** comes before animation quality. Under load, degrade visuals first: drop glow, aura and transitions, and switch words instantly. Never let timing drift.
- Word changes are computed from the synced clock (`now + offset`) at each boundary, never by accumulating timer or rAF deltas. A late timer must **skip ahead** to the correct word, not play every missed word in sequence.
- Detect a slow device (long tasks, timer lateness > ~50 ms) and switch automatically to a "lite" rendering path, keeping the same timing.
- The benchmarks measure **timing error per word boundary at 6× CPU throttle** (target p95 < 50 ms, max < 150 ms) as the primary client metric. Frame smoothness is secondary. fable gates on this.
- When the app becomes visible again, or after a timer-throttling gap, **resync at once** (fresh clock sample plus state) and jump to the correct word.

## Commits (owner, 23:18 UTC): granular
Make one commit per logical change (one endpoint, one UI piece, one fix, one test set). Do not bundle several TODO items or unrelated files into one commit. Use clear messages that start with the item id (e.g. `S4: reclaim ends borrow epoch`). Small commits also make fable's gate reviews faster.
Never squash, and put tests and benchmark updates in the same commit as the change they cover.

## Performance bar (owner, 23:20 UTC): world-coding-competition level
Mateusz: treat single-phone performance and the networking (install and sync) "as world-coding-competition. It needs an outstanding performance indeed."
- Every hot path (word scheduler, cue decode, poller, join, static serving, graph store) must be optimal in algorithmic complexity and in constant factors. Use O(1) per beat, no allocation in the playback loop, typed arrays/DataView for binary data, and precomputed timelines.
- Bytes on the wire are minimal: brotli, immutable hashed assets, 304s, the smallest viable install payload, no redundant requests, HTTP/2 reuse.
- Every claim is **measured** in `team/BENCH.md` against a stated target, and before/after numbers are given for every optimization. No unmeasured "should be fast".
- fable gates on these numbers. "Good enough" is rejected when a clearly better, measurable solution fits before the freeze. **Correctness and the 03:30 rehearsal build still come first. Sync accuracy beats smoothness.**

## Competition budgets (hard numbers; fable gates on them via bench/)
These replace any looser target written earlier in this brief. Tighten them when the bench shows headroom, and record every result in team/BENCH.md.
| Metric | Budget |
|---|---|
| Critical install payload (shell needed to show lyrics) | ≤ 30 KB brotli. The carol library loads lazily, content-hashed and immutable. |
| Time to first lyric, Slow 3G + 6× CPU | ≤ 3 s cold, ≤ 300 ms warm (SW) |
| Requests on first load | ≤ 4, with zero render-blocking third-party code |
| Cue | ≤ 48 B, 304 when unchanged, binary decode (no JSON on the hot path) |
| Word-onset error vs shared clock, 6× CPU | p95 < 30 ms, max < 100 ms (**primary client metric**) |
| Clock-offset error after 4 samples | < 20 ms |
| Idle | no rAF loop when paused, main thread idle between words |
| JS heap over 20 min | flat, ±1 MB |
| Server, one Cloud Run-sized instance, local | target join and cue rates sustained, p99 < 50 ms |
Order of priority: correctness and the rehearsal build, then sync accuracy, then smoothness.

**Owner (23:27 UTC):** the budgets above are the pass line, and higher budgets are acceptable. Beyond them, push for **max performance just for fun**: once an item passes, try the next measurable win when it is cheap and safe, and record it in BENCH.md. Never let this risk the rehearsal build.
Keep a **"Best so far" leaderboard** in team/BENCH.md: one row per budget metric with the best measured value, its commit sha and the date. Stretch optimisation starts only after the rehearsal build passes the gate.

## UX smoothness: adaptive quality (owner, 23:29 UTC; decided by the coordinator)
Mateusz loves the UX and wants it smoother, "smoothness only when the device has capacity. You decide." **Decision: adaptive quality tiers.** Timing is identical in every tier; only the visuals change.
- **Make smooth cheap first.** Every effect uses only `transform` and `opacity` on pre-rendered layers: the glow layer's opacity, the aura gradient's opacity, scale and lift via transform. A well-built effect is smooth even on modest phones.
- **Tiers:**
  - **Full:** glow layer, aura, lift, breath arc, crossfades.
  - **Calm:** no aura, glow without blur, shorter crossfades.
  - **Lite:** instant class toggles, no transitions.
- **Selecting a tier:**
  - At startup, pick from a ~50 ms micro-probe (rAF cadence plus a tiny JS loop) and `navigator.deviceMemory`/`hardwareConcurrency` where present. These values are read only and never sent or stored.
  - At runtime, watch long tasks, frame-time p95 and timer lateness at word boundaries. **Drop a tier at once** when timing error or jank rises. **Rise one tier at most once per 60 s** of healthy metrics.
  - Honour `prefers-reduced-motion` by capping the tier at Lite.
- **The B2 bench reports per tier:** word-onset error (primary), dropped frames and long tasks. A budget phone at 6× must hold the timing budget in whatever tier it settles on.
- **Ownership:** lane U (fable) builds this. It is part of the UX that fable owns, so smoothness work never trades away sync.
- Tier details: drive effects with CSS transitions or Web Animations, never JS per-frame work, and use will-change sparingly. Run the probe during the countdown or lobby. Never change tier mid-word, and make the change with no visible jump. Bench every tier on both the 6x and the normal profile. fable gates on UX polish as well as the numbers.

## B4 (P1, only after the rehearsal build passes): transport shoot-out. The numbers decide.
The owner asked whether HTTP is the best way to sync. Current answer: CDN-cached HTTP polling (HTTP/3 at the edge) for big events, plus WebSocket for small groups, the conductor and the admin. **Prove it on one harness (extend B3):**
- **A:** cached cue polling, 1 s ± 15 % jitter, ETag/304.
- **B:** WebSocket push from our Node server (current path).
- **C:** Cloudflare Durable Objects hibernatable WebSocket or SSE push. Run it **locally only** (workerd/`wrangler dev` in Docker). Nothing is deployed to Cloudflare, and no account is needed.

Measure cue delivery p50/p95, start-time spread, conductor live-tap latency, and behaviour under 0/5/20 % packet loss plus 100–300 ms jitter (`tc netem` inside a Docker network namespace, never on the host interface). Record the results in BENCH.md with a recommendation. fable decides.

## Poll interval at 100k (owner asked 23:36 UTC: "isn't 1 s pull too often?")
Answer: for 100k phones in one place, a **fixed 1 s is too aggressive for the radio network**. Bytes are fine (~600 B × 100k/s ≈ 0.5 Gbit/s spread over ~50 sectors ≈ 10 Mbit/s per sector). The problems are the per-sector scheduling and signalling load (~2k req/s per sector), and the radios that never sleep, which costs battery over 2 h.
**Decision: a server-controlled poll interval (the `pollHint` byte), sized to the crowd and the mode:**
- Small groups and rehearsal: WS push (no polling).
- Big event, **Z rytmem with schedule-ahead**: poll **5 s** while idle or waiting, and **10 s during a playing song** (the timeline is already known, so there is nothing to fetch). The lead must be ≥ 2 × interval + margin, giving the defaults **15 s (LTE) / 45 s (saturated)**. Start spread stays < 100 ms because it comes from the clock, not from the poll.
- Big event, **Dyrygent live taps**: the only case that needs ~1–2 s polling. It is not recommended above ~5k phones. The admin UI says so and suggests Z rytmem.
- Hidden or background: no polling.
- Load at 100k: 10 s gives 10k req/s at the edge, 5 s gives 20k req/s, and the origin stays < 10 req/s in both.
B4 adds **requests per phone per minute and bytes per phone** to the measurements, plus start spread at 5 s and 10 s intervals under packet loss.
**Revision (23:37 UTC), supersedes the numbers just above.** LTE radios fall back to idle only after an RRC inactivity timer of ~10 s. Polling every 5–10 s therefore keeps every phone RRC-connected for good, and a cell holds only a few hundred connected UEs at once. Scale mode becomes:
- Poll every **10–15 s with random jitter**, so radios can drop to idle between polls. Back off further (e.g. 30 s) when the next scheduled start is far away.
- Lead ≥ 2 × interval + margin: **30 s normal, 45–60 s saturated**.
- Z rytmem songs play offline. Polls during a song only catch stop or change.
- Live Dyrygent taps run **only on push and in small groups**. In scale mode the conductor uses scheduled mode.
- P1 items:
  - opus updates D2/D3 in ARCHITECTURE.md.
  - neon adds radio and battery estimates to BENCH.md: RRC states, polls per phone per hour, and estimated mAh over a 2 h event, given as reasoning plus numbers. B4 tests 10 s and 15 s.
  - fable signs off.
  - **None of this touches the rehearsal build.**

**Owner design confirmation (23:40 UTC):** the clocks are synced, the admin schedules a start at T, and a phone that only learns about it at T+5 s computes its position from (now − T) and joins mid-song on exactly the right word. This is a hard requirement in every mode: late join = instant correct position, no catch-up animation. A long lead only protects the *first* words. Late phones are still correct from the moment they hear. B3/B4 measure late-join position error (target: same as the word-onset budget).
Implementation rule for this: position = f(cue, clock) is the **single code path** for push and pull, and for app reopen, screen-on and reconnect. Tempo changes are timeline segments (the server re-anchors startBeat/startedAtServerMs; this already exists). A late joiner gets **no countdown**, just a soft fade-in on the correct word. Scale-mode lead is **~10–15 s (one poll interval)**, so most phones see the countdown and late ones slot in. **Test:** join at random offsets (incl. after tempo changes) and assert the word index matches the reference within the onset budget.

## Production safety (00:00 UTC)
The coordinator deploys v017 after fable's GO. Any later deploy needs a new fable GO, a passing smoke test, and an automatic rollback on failure. **Production is frozen from 04:30 UTC** until the owner says the rehearsal is over. Keep working on P1 on the branch.
