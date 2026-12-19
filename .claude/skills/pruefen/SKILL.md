---
name: pruefen
description: Prüft eine von Qwen umgesetzte Aufgabe aus aufgaben/ (Branch aufgabe/NNN) gegen ihre Abnahmekriterien und schreibt die Befunde in die Aufgabendatei. Aufruf /pruefen NNN.
argument-hint: "<NNN>"
---

Prüfe die Aufgabe NNN = `$ARGUMENTS`. Ziel: wenig Tokens, klare Befunde, die ein kleineres lokales Modell ohne Rückfrage
umsetzen kann. Du änderst keinen Code. Du schreibst nur in die Aufgabendatei.

## 1. Worktree vorbereiten

Steht das aktuelle Verzeichnis schon auf Branch `aufgabe/NNN` (so startet `aufgaben/pruefen.sh`): weiter mit 2.

Der Haupt-Checkout kann fremde offene Änderungen haben: dort nichts umschalten, nichts committen.

```sh
git fetch origin
W=../receipt-dash-pruefen
[ -d "$W" ] || git worktree add --detach "$W" origin/main
cd "$W" && git switch -C aufgabe/NNN origin/aufgabe/NNN
[ -d node_modules ] || pnpm install --frozen-lockfile --offline
```

Gibt es `origin/aufgabe/NNN` nicht: abbrechen und sagen, dass Qwen noch nicht gepusht hat.

## 2. Lesen, sparsam

1. Die Aufgabendatei `aufgaben/NNN-*.md` ganz (Ziel, Abnahmekriterien, Bericht, frühere Prüfungen).
2. `git diff origin/main...HEAD --stat`, dann `git diff origin/main...HEAD` (ohne die Aufgabendatei selbst).
3. Weiteren Code nur lesen, wo der Diff ohne ihn nicht zu beurteilen ist. Nicht das ganze Repo erkunden.

## 3. Selbst nachprüfen

Führe die Befehle unter „## Prüfbefehle“ selbst aus, mindestens `pnpm typecheck` und `pnpm test`. Dem Bericht nicht glauben,
nur der Ausgabe. `pnpm eval` ohne `--aus` nie starten.

## 4. Beurteilen

Für jedes Abnahmekriterium: erfüllt, belegt durch Test oder Ausgabe? Dann der Diff auf:

- Fehler: falsche Logik, Randfälle (leer, null, negative Beträge, Umlaute, mehrere Treffer), Cent-Rechnung
- Tests, die nichts prüfen (nur `toBeDefined`, Erwartung aus dem Code abgeschrieben, Testfall passt nicht zum Kriterium)
- Abgeschwächte oder gelöschte bestehende Tests
- Änderungen außerhalb der genannten Dateien, neue Abhängigkeiten, Verstöße gegen AGENTS.md
- Widersprüche zu SPEC.md

Keine Geschmacksfragen. Ein Befund muss etwas ändern, das falsch ist oder ein Kriterium verfehlt.

## 5. Befunde schreiben

Unter „## Prüfung“ den Platzhalter ersetzen oder eine neue Runde anhängen:

```markdown
### Runde N (Claude, JJJJ-MM-TT)
Prüfbefehle: typecheck grün, test 52 bestanden
- [ ] `server/maerkte.ts:41` `ketteErkennen`: <was falsch ist>. Erwartet: <genaues Verhalten oder Testfall>. <Wie beheben, wenn nicht offensichtlich>.
```

Jeder Befund nennt Datei, Zeile oder Funktion, das erwartete Verhalten und möglichst einen konkreten Testfall. Abgehakte Befunde
früherer Runden prüfen: wirklich behoben? Sonst als neuen Befund aufnehmen.

Status setzen: `fertig`, wenn keine Befunde bleiben, sonst `Nacharbeit`. Bei `fertig` die Abnahmekriterien abhaken.

## 6. Übergeben

```sh
git add aufgaben/ && git commit -m "NNN: Prüfung Runde N" && git push origin aufgabe/NNN
```

Antworte dem Nutzer kurz: Status, Zahl der Befunde, bei `fertig` ein Vorschlag für den Merge (`git merge --ff-only` oder PR).
Mergen nur, wenn der Nutzer es sagt.
