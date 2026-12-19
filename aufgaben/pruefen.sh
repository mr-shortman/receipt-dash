#!/bin/bash
# Prüft eine Aufgabe ohne offene Claude-Sitzung, standardmäßig mit Sonnet (günstig). Bei „fertig“ merged Claude sie per
# aufgaben/uebernehmen.sh nach develop.
# Aufruf: aufgaben/pruefen.sh NNN [sonnet|opus]
# Den Worktree bereitet das Skript selbst vor, damit Claude dafür keine Tokens braucht.
main() {
  set -euo pipefail
  [[ $# -ge 1 ]] || { echo "Aufruf: pruefen.sh NNN [sonnet|opus]" >&2; exit 1; }
  local nr=$1 w
  cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
  w=$(aufgaben/arbeitsbaum.sh "aufgabe/$nr") || { echo "origin/aufgabe/$nr fehlt: Qwen hat noch nicht gepusht." >&2; exit 1; }
  cd "$w"
  claude -p "/pruefen $nr" --model "${2:-sonnet}" \
    --allowedTools "Read" "Edit" "Grep" "Glob" "Skill" \
    "Bash(git diff:*)" "Bash(git status:*)" "Bash(git log:*)" "Bash(git show:*)" "Bash(git add aufgaben/:*)" "Bash(git commit:*)" \
    "Bash(git push origin HEAD:aufgabe/$nr)" "Bash(aufgaben/uebernehmen.sh $nr)" \
    "Bash(ls:*)" "Bash(pnpm typecheck)" "Bash(pnpm test:*)" "Bash(pnpm eval --aus:*)"
}
main "$@"
exit
