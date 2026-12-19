#!/bin/bash
# Merged origin/aufgabe/NNN nach develop: nur wenn die Aufgabe dort „fertig“ ist, der Merge ohne Konflikt geht und Typecheck und
# Tests auf dem Ergebnis grün sind. Pusht develop und löscht danach den Aufgaben-Branch auf origin.
# Aufruf: aufgaben/uebernehmen.sh NNN
# Exitcodes: 1 Voraussetzung fehlt, 2 Konflikt mit develop, 3 Typecheck oder Tests nach dem Merge rot
main() {
  set -euo pipefail
  local nr=${1:?Aufruf: uebernehmen.sh NNN}
  local zweig="origin/aufgabe/$nr"
  cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
  local w
  # Läuft das Skript selbst im Worktree, wechselt der gleich den Stand: Darum steht alles in main(), das Bash vorher ganz einliest.
  w=$(aufgaben/arbeitsbaum.sh develop)
  cd "$w"
  git rev-parse -q --verify "$zweig" >/dev/null || { echo "$zweig fehlt" >&2; exit 1; }

  local datei titel status
  datei=$(git ls-tree --name-only "$zweig" aufgaben/ | grep -E "^aufgaben/$nr-" | head -1)
  [[ -n $datei ]] || { echo "Keine Aufgabendatei aufgaben/$nr-* auf $zweig" >&2; exit 1; }
  titel=$(git show "$zweig:$datei" | sed -n '1s/^# *//p')
  status=$(git show "$zweig:$datei" | sed -n 's/^Status: *//p' | head -1)
  [[ $status == fertig ]] || { echo "Aufgabe $nr hat Status „$status“, nicht „fertig“" >&2; exit 1; }

  if ! git merge -q --no-ff "$zweig" -m "Merge aufgabe/$nr: ${titel#"$nr "}"; then
    git merge --abort
    echo "Konflikt zwischen aufgabe/$nr und develop. Qwen: git merge origin/develop im Branch, Konflikte lösen, pushen." >&2
    exit 2
  fi
  if ! { pnpm typecheck && pnpm test; } >&2; then
    git reset -q --hard "origin/develop"
    echo "Nach dem Merge mit develop sind Typecheck oder Tests rot. Nichts gepusht." >&2
    exit 3
  fi
  git push -q origin HEAD:develop
  git push -q origin --delete "aufgabe/$nr"
  echo "aufgabe/$nr ist in develop ($(git rev-parse --short HEAD)), Branch gelöscht."
}
main "$@"
exit
