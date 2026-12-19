#!/bin/bash
# Übersicht aller Aufgaben: Status auf develop, Status auf dem Aufgaben-Branch, und was als Nächstes umgesetzt werden kann.
# „bereit“: offen, noch kein Branch, alle Aufgaben unter „Hängt ab von“ sind auf develop fertig.
# „bereit?“: wie bereit, aber „Hängt ab von“ nennt zusätzlich eine Bedingung, die nur ein Mensch oder Agent prüfen kann.
# Aufruf: aufgaben/status.sh [--naechste]   (--naechste: nur die Nummer der ersten bereiten Aufgabe)
main() {
  set -euo pipefail
  cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
  git fetch -q --prune origin
  local basis=origin/develop f nr titel st_dev st_zweig haengt deps rest bereit dep dst
  declare -A status_dev=()
  local dateien
  dateien=$(git ls-tree --name-only "$basis" aufgaben/ | grep -E '^aufgaben/[0-9]{3}-' || true)
  for f in $dateien; do
    nr=${f#aufgaben/}; nr=${nr:0:3}
    status_dev[$nr]=$(git show "$basis:$f" | sed -n 's/^Status: *//p' | head -1)
  done

  [[ ${1:-} == --naechste ]] || printf '%-4s %-12s %-12s %-9s %s\n' Nr develop Branch "" Titel
  for f in $dateien; do
    nr=${f#aufgaben/}; nr=${nr:0:3}
    titel=$(git show "$basis:$f" | sed -n '1s/^# *[0-9]* *//p')
    st_dev=${status_dev[$nr]}
    st_zweig=–
    if git rev-parse -q --verify "origin/aufgabe/$nr" >/dev/null; then
      st_zweig=$(git show "origin/aufgabe/$nr:$f" 2>/dev/null | sed -n 's/^Status: *//p' | head -1)
      st_zweig=${st_zweig:-?}
    fi
    haengt=$(git show "$basis:$f" | sed -n 's/^Hängt ab von: *//p' | head -1)
    deps=$(grep -oE '\b[0-9]{3}\b' <<<"$haengt" || true)
    rest=$(sed -E 's/\([^)]*\)//g; s/\b[0-9]{3}\b//g; s/[–,;:]|gemergt|und| //g' <<<"$haengt")
    bereit=""
    if [[ $st_dev == offen && $st_zweig == – ]]; then
      bereit=bereit
      for dep in $deps; do
        dst=${status_dev[$dep]:-fehlt}
        [[ $dst == fertig ]] || { bereit="wartet:$dep"; break; }
      done
      [[ $bereit == bereit && -n $rest ]] && bereit="bereit?"
    fi
    if [[ ${1:-} == --naechste ]]; then
      [[ $bereit == bereit ]] && { echo "$nr"; return; }
    else
      printf '%-4s %-12s %-12s %-9s %s\n' "$nr" "$st_dev" "$st_zweig" "$bereit" "$titel"
    fi
  done
}
main "$@"
exit
