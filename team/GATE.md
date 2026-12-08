# GATE (fable). One line per opus/neon commit: `<sha> APPROVED` or `<sha> REJECTED: <fix>`.
Release rule: every commit since ab26249 is APPROVED here or superseded by a later approved commit.

## Pass 1 — 23:20 UTC
- 501044a APPROVED — S1. Tests run in a temp DATA_DIR; repo `data/` is no longer wiped.
- 120849f REJECTED: the PIN is also accepted through `x-admin-key` and WS `adminKey`, and those paths skip the lockout. Measured on a local server with `ADMIN_PIN=4321`: 300 wrong guesses through the header in 116 ms, no lock, login still open afterwards. A 4-digit PIN falls in about 4 s. Fix: `x-admin-key`, `?key=` and WS `adminKey` match **ADMIN_KEY only**; the PIN is valid only at `POST /api/admin/login`. Add a test that the PIN in the header returns 401.
- 1d0253f APPROVED — G1. Token, not the PIN, in localStorage.
- 92fdee0 APPROVED — S3. Follow-up required in lane S (not blocking): `findActiveRoomForMemberOrAncestor(...) || SESSION_CODE` lets a legacy room made by a stale v016 client pull that inviter's whole subtree out of the single kolędowanie. Always attach to the session.
- bcf4500 APPROVED — G2. Checked: rows centred, child always below parent, 500-wide level stays a triangle (23 rows).
- 6473be8 APPROVED for the hand-off (ticket single-use, 120 s, epoch check, reclaim, baton token on reconnect). It fixes only the `?key=` half of the S2 problem, so 120849f stays REJECTED until the header and WS paths are fixed.
