---
name: aufgabe
description: Schreibt aus einem kurzen Wunsch eine oder mehrere Aufgabendateien unter aufgaben/ auf develop, die das lokale Qwen-Modell ohne Rückfrage umsetzen kann. Aufruf /aufgabe <was du willst>.
argument-hint: "<Wunsch in einem Satz>"
---

Wunsch des Nutzers: `$ARGUMENTS`

Mach daraus Aufgabendateien nach `aufgaben/_vorlage.md`. Der Umsetzer ist ein lokales Modell (Qwen4-35B-A3B): gut im Code,
schwach darin, Unklares selbst zu entscheiden. Je genauer Dateien, Funktionen und Abnahmekriterien, desto weniger Nacharbeit.

Aufgaben leben auf `develop`. Qwen zweigt dort ab, fertige Aufgaben werden dorthin gemerged.

1. Worktree auf develop holen: `aufgaben/arbeitsbaum.sh develop` gibt den Pfad W aus. Lesen und Schreiben in W (`cd W && …`),
   nicht im Haupt-Checkout: Der kann auf einem anderen Branch stehen oder fremde Änderungen haben.
2. `aufgaben/status.sh` zeigt vorhandene Aufgaben und ihren Stand. Nichts doppelt anlegen.
3. Lies nur, was für den Zuschnitt nötig ist: den passenden SPEC.md-Abschnitt, die betroffenen Dateien, vorhandene Tests dazu.
   Für Erkennungsaufgaben die letzte Datei unter `eval/ergebnisse/` (welche Bons scheitern woran).
4. Zuschneiden: eine Aufgabe ist eine Sitzung, Richtwert unter 200 geänderte Zeilen. Größeres in mehrere Aufgaben mit „Hängt ab von“.
   Aufgaben, die dieselben Dateien ändern, voneinander abhängig machen, sonst gibt es Konflikte beim Merge nach develop.
5. Nummer: nächste freie dreistellige Nummer unter `aufgaben/`.
6. Pro Aufgabe:
   - Ziel in ein bis drei Sätzen.
   - Hintergrund nur mit dem, was nicht im Code steht (gemessene Zahlen, Beispiele aus echten Bons, verworfene Wege).
   - Dateien mit Funktion und Auftrag.
   - Abnahmekriterien als prüfbare Aussagen mit konkreten Eingaben und Ausgaben. Am besten so, dass sie direkt Testfälle sind.
   - Prüfbefehle. Für Erkennung `pnpm eval --aus eval/roh` nur, wenn `eval/roh/` existiert, sonst die Abhängigkeit nennen.
   - „Nicht tun“ mit dem naheliegenden falschen Weg.
   - „Hängt ab von“: Aufgabennummern (gelten als erfüllt, wenn sie auf develop `fertig` sind), andere Bedingungen ausgeschrieben.
     `aufgaben/status.sh` liest die Nummern daraus, Erklärungen in Klammern stören dabei nicht.
7. Committen und auf develop pushen, nur die neuen Aufgabendateien:
   ```sh
   cd W && git add aufgaben/NNN-*.md && git commit -m "Aufgabe NNN: <Titel>" && git push origin HEAD:develop
   ```
   Wird der Push abgewiesen (develop ist weiter), `git pull --rebase origin develop` und erneut pushen.

Antworte kurz: Nummern, Titel, Abhängigkeiten.
