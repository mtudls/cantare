# GATE (fable). One line per opus/neon commit: `<sha> APPROVED` or `<sha> REJECTED: <fix>`.
Release rule: every commit since ab26249 is APPROVED here or superseded by a later approved commit.

## Pass 1 — 23:20 UTC
- 501044a APPROVED — S1. Tests run in a temp DATA_DIR; repo `data/` is no longer wiped.
- 120849f REJECTED: the PIN is also accepted through `x-admin-key` and WS `adminKey`, and those paths skip the lockout. Measured on a local server with `ADMIN_PIN=4321`: 300 wrong guesses through the header in 116 ms, no lock, login still open afterwards. A 4-digit PIN falls in about 4 s. Fix: `x-admin-key`, `?key=` and WS `adminKey` match **ADMIN_KEY only**; the PIN is valid only at `POST /api/admin/login`. Add a test that the PIN in the header returns 401.
- 1d0253f APPROVED — G1. Token, not the PIN, in localStorage.
- 92fdee0 APPROVED — S3. Follow-up required in lane S (not blocking): `findActiveRoomForMemberOrAncestor(...) || SESSION_CODE` lets a legacy room made by a stale v016 client pull that inviter's whole subtree out of the single kolędowanie. Always attach to the session.
- bcf4500 APPROVED — G2. Checked: rows centred, child always below parent, 500-wide level stays a triangle (23 rows).
- 6473be8 APPROVED for the hand-off (ticket single-use, 120 s, epoch check, reclaim, baton token on reconnect). It fixes only the `?key=` half of the S2 problem, so 120849f stays REJECTED until the header and WS paths are fixed.

## Pass 2 — 23:32 UTC
Method: diffs read for every server commit; client and admin checked in headless Chrome (3 phones + admin, no JS errors); numbers from BENCH.md and my own probes.
- a91798e APPROVED — S2-fix. Re-measured: PIN in `x-admin-key` → 401 after 300 guesses; login still works. **Supersedes 120849f.**
- 324e0dd APPROVED — S6. Guard rejects „pokój”; values rendered as text only.
- 4c30d63 APPROVED — S3-fix, closes my pass-1 follow-up.
- 9b6c8bd APPROVED — S7. 34673d1 APPROVED.
- 814619d APPROVED — S8. Visibility bit only on the socket; graph file unchanged. a280a0e APPROVED. 3056ac0 APPROVED. 250f5da APPROVED.
- 70e0dc1 APPROVED — S5. Note: a schedule change is pushed as WS `schedule`, which is not in the TODO contract; lane U now handles it.
- 4dcc0da APPROVED — X1. 5e59047 APPROVED — C3-fix.
- 71b15d7 REJECTED — C1–C5. Code is fine (pack 92.7 KB br, timing verified on two phones, tesseract pinned to 5.1.1 and absent from the shell). The **seed data** is not: singers would see parser debris. Fix in `scripts/crawl-koledy.mjs` and regenerate `server/seed/koledy.json`:
  1. 3 lines start with a stray `>` (e.g. „>Czemuż pasterze do szopy śpieszą?”).
  2. Literal `\"` inside lyrics (backslash shown on screen), about 25 lines.
  3. Verse numbers left in the text („1. Boże Dziecię, witaj nam”).
  4. 4 duplicate titles. Keep one of each, or make the titles distinct.
  Add a test that no seed line matches `/^>|\\"|^\d+[.)]\s/`.
- 6b625b3 APPROVED — G3. Checked with 16 members: triangle, star, trunk, edges under diodes, ring only on visible members, toggle and legend below. a4b4e0d APPROVED.
- ace6267 APPROVED — G6. ae5a6e8 APPROVED — G4. 94e6733 APPROVED — G5. Login keeps only the token in localStorage (checked).
  Follow-up for lane G (not blocking): „Wejdź jako Założyciel” still puts the root member token in a URL (`/?rootToken=`), so it reaches access logs. Hand it over another way or drop the button now that the owner QR exists.
- 373a2af APPROVED — B1. 507b1b6 APPROVED — B3 (WS start spread p95 1 ms, max 1 ms, N=200).
- 618ff18, db25023, 222435d, 42ecbb0, a308a8b: next pass.

Budget status from BENCH.md B2 (9dc3dfc), all in lane U: word-onset p95 18 ms (pass), first lyric 1385 ms (pass), shell 40.3 KB br (over 30), 13 + 5 requests (over 4 + 0), CLS 0.205 (over 0). Third-party requests are removed in 2cfe9ce; the rest is U13b–d. Per the owner these are pass lines after the rehearsal build, not blockers for it.
