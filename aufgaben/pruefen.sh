#!/bin/bash
# Prüft eine Aufgabe ohne offene Claude-Sitzung, standardmäßig mit Sonnet (günstig).
# Aufruf: aufgaben/pruefen.sh NNN [sonnet|opus]
# Bereitet den Worktree ../receipt-dash-pruefen selbst vor, damit Claude dafür keine Tokens braucht.
set -euo pipefail
[[ $# -ge 1 ]] || { echo "Aufruf: $0 NNN [sonnet|opus]" >&2; exit 1; }
NR=$1
cd "$(dirname "$0")/.."
W=$(realpath -m ../receipt-dash-pruefen)

git fetch -q origin
git rev-parse -q --verify "origin/aufgabe/$NR" >/dev/null || { echo "origin/aufgabe/$NR fehlt: Qwen hat noch nicht gepusht." >&2; exit 1; }
[[ -d $W ]] || git worktree add -q --detach "$W" origin/main
cd "$W"
git switch -q -C "aufgabe/$NR" "origin/aufgabe/$NR"
[[ -d node_modules ]] || pnpm install --frozen-lockfile --offline --silent

exec claude -p "/pruefen $NR" --model "${2:-sonnet}" \
  --allowedTools "Read" "Edit" "Grep" "Glob" "Skill" \
  "Bash(git diff:*)" "Bash(git status:*)" "Bash(git log:*)" "Bash(git add aufgaben/:*)" "Bash(git commit:*)" \
  "Bash(git push origin aufgabe/$NR)" "Bash(ls:*)" "Bash(pnpm typecheck)" "Bash(pnpm test:*)" "Bash(pnpm eval --aus:*)"
