---
name: pruefen
description: Prüft eine von Qwen umgesetzte Aufgabe aus aufgaben/ (Branch aufgabe/NNN) gegen ihre Abnahmekriterien, schreibt die Befunde in die Aufgabendatei und merged sie bei „fertig“ nach develop. Aufruf /pruefen NNN.
argument-hint: "<NNN>"
---

Prüfe die Aufgabe NNN = `$ARGUMENTS`. Ziel: wenig Tokens, klare Befunde, die ein kleineres lokales Modell ohne Rückfrage
umsetzen kann. Du änderst keinen Code. Du schreibst nur in die Aufgabendatei. Die Git-Schritte erledigen Skripte.

## 1. Worktree

Steht das aktuelle Verzeichnis schon auf `origin/aufgabe/NNN` (so startet `aufgaben/pruefen.sh`): weiter mit 2. Sonst:

```sh
aufgaben/arbeitsbaum.sh aufgabe/NNN    # gibt den Pfad W aus
```

Alle weiteren Befehle laufen in W (`cd W && …`). Im Haupt-Checkout nichts umschalten und nichts committen. Fehlt der Branch auf
origin: abbrechen und sagen, dass Qwen noch nicht gepusht hat.

## 2. Lesen, sparsam

1. Die Aufgabendatei `aufgaben/NNN-*.md` ganz (Ziel, Abnahmekriterien, Bericht, frühere Prüfungen).
2. `git diff origin/develop...HEAD --stat`, dann `git diff origin/develop...HEAD -- . ':!aufgaben/'`.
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
git add aufgaben/ && git commit -m "NNN: Prüfung Runde N" && git push origin HEAD:aufgabe/NNN
```

Bei `fertig` danach nach develop übernehmen:

```sh
aufgaben/uebernehmen.sh NNN
```

Das Skript merged nur bei Status `fertig`, ohne Konflikt und mit grünem Typecheck und Tests auf dem Ergebnis, pusht develop und
löscht den Branch. Scheitert es (Exitcode 2: Konflikt, 3: rot nach dem Merge), trag das als Befund in einer neuen Runde ein,
setz den Status auf `Nacharbeit` und pushe wie oben. Selbst nichts zusammenführen oder reparieren.

Antworte dem Nutzer kurz: Status, Zahl der Befunde, bei `fertig` den Merge-Commit auf develop.
