# Aufgaben: Qwen setzt um, Claude prüft

Jede Aufgabe ist eine Datei `NNN-kurzname.md` nach [_vorlage.md](_vorlage.md). Sie ist klein genug für eine Sitzung
(Richtwert: unter 200 geänderte Zeilen) und enthält alles, was der Umsetzer wissen muss. Prompts muss niemand mehr schreiben.

## Branches

```
develop ──┬──────────────── Merge aufgabe/001 ──┬── Merge aufgabe/003 ── …   (du: develop → main, wenn es passt)
          └─ aufgabe/001 ──┘                     └─ aufgabe/003 ─┘
```

- Aufgaben werden auf `develop` angelegt, jede Umsetzung zweigt als `aufgabe/NNN` von `origin/develop` ab.
- Fertig geprüfte Aufgaben merged `aufgaben/uebernehmen.sh` nach `develop` (`--no-ff`), danach wird der Branch gelöscht.
- `main` ändert nur der Mensch, per Merge von `develop`.
- Qwen und Claude arbeiten auf verschiedenen Geräten. Alles läuft über origin: Jeder Schritt beginnt mit `git fetch` und endet mit Push.

## Ablauf

| Schritt | Wer | Befehl | Ergebnis |
|---|---|---|---|
| 1 Aufgabe schreiben | Claude | `/aufgabe <ein Satz, was du willst>` | `aufgaben/NNN-*.md` auf `develop`, Status `offen` |
| 2 Umsetzen | Qwen (pi) | `/umsetzen` (nächste bereite) oder `/umsetzen NNN` | Branch `aufgabe/NNN`, Bericht in der Aufgabe, Status `zur Prüfung` |
| 3 Prüfen | Claude | `aufgaben/pruefen.sh NNN` (Sonnet) oder `/pruefen NNN` | Befunde in der Aufgabe, Status `Nacharbeit` oder `fertig` |
| 4 Nacharbeiten | Qwen (pi) | `/nacharbeiten NNN` | Befunde abgehakt, Status wieder `zur Prüfung`, weiter mit 3 |
| 5 Übernehmen | Claude, automatisch bei `fertig` | `aufgaben/uebernehmen.sh NNN` | Merge nach `develop`, Branch gelöscht |

## Skripte

| Skript | Zweck |
|---|---|
| `status.sh` | Alle Aufgaben mit Status auf develop und auf ihrem Branch; `bereit` = offen, kein Branch, Abhängigkeiten fertig. `--naechste` gibt nur die nächste bereite Nummer aus |
| `pruefen.sh NNN [opus]` | Prüfung ohne offene Sitzung, Standard Sonnet. Für schwierige Aufgaben `opus` |
| `uebernehmen.sh NNN` | Merge nach develop, nur bei Status `fertig`, ohne Konflikt und mit grünem Typecheck und Tests auf dem Ergebnis |
| `arbeitsbaum.sh <branch>` | Stellt den Worktree `../receipt-dash-pruefen` auf `origin/<branch>`. Claude arbeitet nur dort, der Haupt-Checkout bleibt unberührt |

## Status

`offen` → `in Arbeit` → `zur Prüfung` → (`Nacharbeit` → `zur Prüfung` …) → `fertig` → auf develop gemerged.
`blockiert`, wenn eine Abhängigkeit fehlt oder Qwen nach drei Versuchen nicht weiterkommt: Dann steht der Grund im Bericht, und
Claude oder du entscheidet. Eine Aufgabe unter „Hängt ab von“ gilt als erfüllt, wenn sie auf develop `fertig` ist.

## Rohantworten für Erkennungsaufgaben

Aufgaben an Regeln, Zusammenführen oder Märkten lassen sich ohne Bildmodell prüfen, wenn die Rohantworten vorliegen. Einmal mit
laufendem Bildmodell (`systemctl --user start receipt-dash-vlm`, dafür Qwen4 stoppen) erzeugen und auf develop committen:

```sh
pnpm eval --roh eval/roh
```

Danach misst `pnpm eval --aus eval/roh` jede Änderung in unter einer Sekunde. Nach einer Änderung an Prompt oder Modell neu erzeugen.
