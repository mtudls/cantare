#!/bin/bash
# cantare-box: run a cantare agent inside a bubblewrap sandbox (owner request 2026-12-11).
# Writable: ~/cantare, /tmp, the agents own state (~/.claude, ~/.codex, ~/.gemini),
# caches (~/.npm, ~/.cache, ~/.local/state), and the herdr socket dir.
# Hidden: ~/.ssh, ~/.config/gcloud, ~/.aws, ~/.gnupg, ~/.docker, ~/.kube.
# Everything else is read-only. No new privileges, so sudo does not work inside.
# Known holes: shared network; /var/run/docker.sock (docker = root) is reachable for e2e.
H=$HOME
args=(--ro-bind / / --dev /dev --proc /proc --bind /tmp /tmp)
for d in cantare .claude .claude.json .codex .gemini .npm .cache .local/state .config/herdr; do
  [ -e "$H/$d" ] && args+=(--bind "$H/$d" "$H/$d")
done
for d in .ssh .config/gcloud .aws .gnupg .docker .kube; do
  [ -d "$H/$d" ] && args+=(--tmpfs "$H/$d")
done
exec bwrap "${args[@]}" --setenv CANTARE_BOX 1 --die-with-parent --chdir "$PWD" "$@"
