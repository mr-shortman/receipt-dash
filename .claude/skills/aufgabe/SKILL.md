---
name: aufgabe
description: Schreibt aus einem kurzen Wunsch eine oder mehrere Aufgabendateien unter aufgaben/, die das lokale Qwen-Modell ohne Rückfrage umsetzen kann. Aufruf /aufgabe <was du willst>.
argument-hint: "<Wunsch in einem Satz>"
---

Wunsch des Nutzers: `$ARGUMENTS`

Mach daraus Aufgabendateien nach `aufgaben/_vorlage.md`. Der Umsetzer ist ein lokales Modell (Qwen4-35B-A3B): gut im Code,
schwach darin, Unklares selbst zu entscheiden. Je genauer Dateien, Funktionen und Abnahmekriterien, desto weniger Nacharbeit.

1. Lies nur, was für den Zuschnitt nötig ist: den passenden SPEC.md-Abschnitt, die betroffenen Dateien, vorhandene Tests dazu.
   Für Erkennungsaufgaben die letzte Datei unter `eval/ergebnisse/` (welche Bons scheitern woran).
2. Zuschneiden: eine Aufgabe ist eine Sitzung, Richtwert unter 200 geänderte Zeilen. Größeres in mehrere Aufgaben mit „Hängt ab von“.
3. Nummer: nächste freie dreistellige Nummer unter `aufgaben/`.
4. Pro Aufgabe:
   - Ziel in ein bis drei Sätzen.
   - Hintergrund nur mit dem, was nicht im Code steht (gemessene Zahlen, Beispiele aus echten Bons, verworfene Wege).
   - Dateien mit Funktion und Auftrag.
   - Abnahmekriterien als prüfbare Aussagen mit konkreten Eingaben und Ausgaben. Am besten so, dass sie direkt Testfälle sind.
   - Prüfbefehle. Für Erkennung `pnpm eval --aus eval/roh` nur, wenn `eval/roh/` existiert, sonst die Abhängigkeit nennen.
   - „Nicht tun“ mit dem naheliegenden falschen Weg.
   - Liegen offene Änderungen anderer im Haupt-Checkout an diesen Dateien (`git status --short`), als Abhängigkeit nennen:
     Qwen arbeitet auf `origin/main` und sieht sie nicht.
5. Nur die neuen Aufgabendateien committen, nichts anderes stagen:
   ```sh
   git add aufgaben/NNN-*.md && git commit -m "Aufgabe NNN: <Titel>"
   ```
   Pushen nur, wenn der Nutzer es für diese Sitzung erlaubt hat. Ohne Push sieht Qwen auf dem anderen Gerät die Aufgabe nicht:
   Sag das dann.

Antworte kurz: Nummern, Titel, Abhängigkeiten.
