# Agent sandbox (bubblewrap), 2026-12-11

The owner asked for it at 22:37 UTC: „zrób sandboxa, i umieść tam wszystkich agentów … konfigurację w miarę ostrożną, ale taką, która nie blokuje takiej pracy, która już do tej pory była wykonywana”.

All four agents (opus, fable, neon, gpt) run inside `~/bin/cantare-box`, a bubblewrap wrapper (a copy is in `scripts/cantare-box.sh`). It wraps the whole agent process, so it covers every tool, not only shell commands.

| | Inside the sandbox |
|-|-|
| Writable | `~/cantare`, `/tmp`, the agents' own state (`~/.claude`, `~/.claude.json`, `~/.codex`, `~/.gemini`), `~/.npm`, `~/.cache`, `~/.local/state`, `~/.config/herdr` (herdr socket) |
| Hidden (empty) | `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.docker`, `~/.config/gcloud` and `~/.kube` if present |
| Read-only | everything else, including `~/.local/bin` (PATH), `~/.bashrc`, other projects |
| sudo | does not work (no_new_privs) |
| Network | open (as before) |
| docker | works (e2e needs it) |

Verified inside the sandbox: `npm test` 127/127; `tests/e2e/install.mjs` (docker chromedp) all OK; `tests/e2e/ios-webkit.mjs` in the Playwright docker image all OK; herdr messaging, git status and commit, npm registry, node 26. Blocked: writing to `~`, reading `~/.ssh`, `sudo`.

**Known holes (deliberate, to keep the existing work running):**
- `/var/run/docker.sock` is reachable. docker can mount any host path, so an agent that wants out can get out through docker.
- An agent can edit its own state dir (settings, hooks) and so change its own behaviour after a restart.
- The network is not filtered.
- Claude Code self-updates cannot write `~/.local/share/claude`, so updates are applied from outside.

Real isolation needs a separate user without the docker group and sudo; not done (owner: „bez tworzenia konta na razie”).

**Start an agent in the sandbox:** `~/bin/cantare-box claude --resume <id> --model … --permission-mode auto` (likewise `codex resume --last`, `agy --mode auto --conversation=<id>`), then `herdr agent rename <pane> <name>`.
