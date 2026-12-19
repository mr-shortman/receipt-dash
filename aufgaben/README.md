# Aufgaben: Qwen setzt um, Claude prüft

Jede Aufgabe ist eine Datei `NNN-kurzname.md` nach [_vorlage.md](_vorlage.md). Sie ist klein genug für eine Sitzung
(Richtwert: unter 200 geänderte Zeilen) und enthält alles, was der Umsetzer wissen muss. Prompts muss niemand mehr schreiben.

## Ablauf

| Schritt | Wer | Befehl | Ergebnis |
|---|---|---|---|
| 1 Aufgabe schreiben | Claude | `/aufgabe <ein Satz, was du willst>` | `aufgaben/NNN-*.md` auf `main`, Status `offen` |
| 2 Umsetzen | Qwen (pi) | `/umsetzen NNN` | Branch `aufgabe/NNN` mit Commit, Bericht in der Aufgabe, Status `zur Prüfung` |
| 3 Prüfen | Claude | `/pruefen NNN` (oder `aufgaben/pruefen.sh NNN`) | Befunde in der Aufgabe, Status `Nacharbeit` oder `fertig` |
| 4 Nacharbeiten | Qwen (pi) | `/nacharbeiten NNN` | Befunde abgehakt, Status wieder `zur Prüfung`, weiter mit 3 |
| 5 Übernehmen | du | Branch mergen | |

- Qwen und Claude arbeiten auf verschiedenen Geräten. Alles läuft deshalb über Git: Jeder Schritt endet mit Commit und Push
  des Branches `aufgabe/NNN`, jeder beginnt mit `git fetch`/`git pull`.
- Claude prüft in einem eigenen Worktree (`../receipt-dash-pruefen`). Offene Änderungen im Haupt-Checkout bleiben unberührt.
- `aufgaben/pruefen.sh NNN` prüft ohne offene Sitzung mit Sonnet: am günstigsten für Routineprüfungen. Für schwierige Aufgaben
  `/pruefen NNN` in einer Sitzung mit Opus.

## Status

`offen` → `in Arbeit` → `zur Prüfung` → (`Nacharbeit` → `zur Prüfung` …) → `fertig`. `blockiert`, wenn eine Abhängigkeit fehlt
oder Qwen nach drei Versuchen nicht weiterkommt: Dann steht der Grund im Bericht, und Claude oder du entscheidet.

## Rohantworten für Erkennungsaufgaben

Aufgaben an Regeln, Zusammenführen oder Märkten lassen sich ohne Bildmodell prüfen, wenn die Rohantworten vorliegen. Einmal mit
laufendem Bildmodell (`systemctl --user start receipt-dash-vlm`, dafür Qwen4 stoppen) erzeugen und committen:

```sh
pnpm eval --roh eval/roh
```

Danach misst `pnpm eval --aus eval/roh` jede Änderung in unter einer Sekunde. Nach einer Änderung an Prompt oder Modell neu erzeugen.
