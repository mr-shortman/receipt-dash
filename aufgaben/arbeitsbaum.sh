#!/bin/bash
# Stellt den Prüf-Worktree ../receipt-dash-pruefen auf origin/<branch> (losgelöst, ohne lokalen Branch) und gibt seinen Pfad aus.
# Der Haupt-Checkout bleibt unberührt, egal welcher Branch dort ausgecheckt ist.
# Aufruf: aufgaben/arbeitsbaum.sh <branch>   z. B. develop oder aufgabe/001
main() {
  set -euo pipefail
  local zweig=${1:?Aufruf: arbeitsbaum.sh <branch>}
  cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
  local w
  w=$(realpath -m ../receipt-dash-pruefen)
  git fetch -q --prune origin
  git rev-parse -q --verify "origin/$zweig" >/dev/null || { echo "origin/$zweig fehlt" >&2; exit 1; }
  [[ -d $w ]] || git worktree add -q --detach "$w" "origin/$zweig"
  if ! git -C "$w" diff --quiet || ! git -C "$w" diff --cached --quiet; then
    echo "$w hat offene Änderungen, bitte erst ansehen" >&2
    exit 1
  fi
  git -C "$w" switch -q --detach "origin/$zweig"
  (cd "$w" && pnpm install --frozen-lockfile --prefer-offline --silent) >&2
  echo "$w"
}
main "$@"
exit
