New owner request (09 Dec, 08:51 UTC; his words in Polish: "dodajmy wyszukiwarkę w liście tekstów kolęd, z możliwością wyszukiwania również po tekstach").
Build full-text carol search on the branch tip (claude/project-thread-6ql714). Production is frozen: do not deploy and do not touch the rehearsal-hotfix branch.

What exists now:
- The conductor songbook filters by foldPl(title) in public/js/app.js renderSongbookList (~line 951).
- Admin public/js/admin-carols.js #cp-search filters by title/number with toLowerCase only.

Requirements:
- One shared zero-dependency module, public/js/carol-search.js. Load it on demand: dynamic import on first focus of a search box, never on the path to the first lyric.
- Build the index lazily from the cached pack (260 carols) plus the 5 timed carols.
- Fold Polish diacritics and ignore case ("zlobie" matches "żłobie"). Multi-word input is an AND. Prefix-match the last word as the user types.
- Ranking: title hits, then first-line hits, then lyric hits. Inside each group, rank by number of matched terms and earliest position.
- Each result shows a one-line snippet around the first lyric match, with the matched fragment highlighted. Build it with DOM text nodes plus <mark>, never innerHTML with lyric text.
- Results update as you type (debounce about 80 ms, or none at all if the work is cheap enough). Budget: under 16 ms per keystroke at 6x CPU on the full corpus, including render. Cap the rendered results at about 50 and use one DocumentFragment.
- Wire it into the conductor songbook (owner/borrower) and the admin carol list. Singers have no buttons and get no search.
- Use big touch targets (at least 48 px rows). Add the labels to labels.js (data-l), never use "pokój" as a UI word, and use a placeholder like „Szukaj w tytułach i tekstach…”.
- Tests: node tests for folding, AND, prefix, ranking order, snippet bounds and the HTML-escape safety of snippets.
- Bench: bench/search.mjs at 6x CPU (or 6x node timing): index build time, p95/max per-keystroke time over a scripted typing sequence, and index memory. Results go in BENCH.md and the leaderboard.
- Make granular commits (module, index, songbook wiring, admin wiring, tests, bench).
