Owner request (09 Dec, 09:11 UTC). His words: "niech aktualizacja aplikacji odbywa się automatycznie."

Goal: the app updates by itself everywhere (singer, conductor, /admin), with no prompt and no manual reload. Build it on the work branch (claude/project-thread-6ql714). Make granular commits, Fable gates it, and do not deploy.

Requirements:
- Update checks: the page calls registration.update() on start, when visibilitychange makes it visible, and periodically every 5–10 min with jitter. A check must be cheap, a 304 for sw.js.
- Activation: the new SW installs, then skipWaiting and clients.claim. No "new version available" prompts anywhere.
- Safe reload moment:
  - singers and the conductor never reload mid-song; they reload once the song ends or the app is idle (reuse the existing deferred reload);
  - /admin never reloads while a form, label edit or OCR edit is dirty; it reloads right after a save, or when the panel is clean.
- No version mixing: every shell asset, admin.html and the admin scripts included, is versioned or content-hashed, so a stale cache can never combine old and new files. Prefer one build stamp generated from content (e.g. a hash written into sw.js and the asset URLs by the existing build/bundle step) over hand-bumped VERSION strings. A deploy must not need anyone to remember to bump anything.
- /admin: keep it out of the SW (it is bypassed today). It should simply check /api/version (or similar) on focus and every few minutes, and reload when clean.
- The footer's "zaktualizowano" time and the version update after the reload.

Test: on a local copy, deploy version N, open singer, conductor and admin clients, play a song, then deploy N+1 (a byte change). Show that:
- all three update by themselves within one check interval (use a short test interval);
- the playing song is not interrupted, and the singer and conductor reload only after it ends;
- a dirty admin form is not lost.
Write it as a headless script under tests/e2e, and add node unit tests where they are possible.

Coordinate with opus, who is building REQ-transfer.md in the same files (app.js, labels.js). Keep commits small and rebase cleanly. Fable gates.

Addendum (owner, 09:12): the footer must show the full release version including the patch, e.g. „v0.17.3” for the next release (the owner reads versions as 0.17.x), with the build stamp available on tap or long-press. Today it shows a hardcoded v017 (APP_VERSION) even on 017.1 and 017.2. Derive it from one source, e.g. package.json version plus the build stamp, never hand-edited in several files.

Owner confirmed (09:19): show the version in full as "0.17.3", with no leading v and no zero padding. Use package.json version as the single source, shown the same way in the footer, the admin and the sw/build stamp. Release tags follow the same numbers (v0.17.3 is fine for git tags).
