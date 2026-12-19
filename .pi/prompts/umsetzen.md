---
description: Aufgabe aus aufgaben/ umsetzen und als Branch von develop pushen (ohne Nummer: nächste bereite)
argument-hint: "[NNN]"
---
Setze eine Aufgabe aus `aufgaben/` um. Halte dich an AGENTS.md. Arbeite diese Schritte der Reihe nach ab.

0. Nummer bestimmen: Gewünscht ist `${1:-naechste}`. Steht dort `naechste`, führe `aufgaben/status.sh --naechste` aus und nimm
   diese Nummer. Gibt das Skript nichts aus, zeig mir `aufgaben/status.sh` und hör auf. Im Folgenden ist NNN diese Nummer.
1. Branch von develop anlegen:
   ```sh
   git fetch --prune origin
   git switch -c aufgabe/NNN origin/develop
   ```
   Gibt es `origin/aufgabe/NNN` schon, ist die Aufgabe in Arbeit: hör auf und sag mir, ich soll `/nacharbeiten NNN` nutzen.
   Hat der Checkout offene Änderungen, die nicht zu dieser Aufgabe gehören: abbrechen und mir das sagen.
2. Lies die Aufgabe ganz: `ls aufgaben/NNN-*.md`, dann die Datei.
3. Abhängigkeiten: `aufgaben/status.sh` zeigt sie. Jede Aufgabe unter „Hängt ab von“ muss auf develop `fertig` sein, jede andere
   Bedingung dort (Dateien, Ordner) muss im Checkout erfüllt sein. Sonst: Status `blockiert`, Grund unter „## Bericht“, weiter mit 8.
4. Setze den Status auf `in Arbeit`.
5. Lies die Dateien unter „## Dateien“. Andere Dateien nur, wenn du sie für die Umsetzung brauchst.
6. Setze in kleinen Schritten um. Nach jeder Änderung `pnpm typecheck`. Schreibe die Tests aus den Abnahmekriterien.
7. Führe jeden Befehl unter „## Prüfbefehle“ aus. Ist etwas rot, behebe es. Scheitert derselbe Fehler dreimal: aufhören,
   Status `blockiert`, Fehler und Versuche im Bericht.
8. Ersetze den Platzhalter unter „## Bericht“ durch:
   - geänderte Dateien, je ein Satz
   - Ergebnis jedes Prüfbefehls in einer Zeile (z. B. „pnpm test: 52 bestanden“)
   - jedes Abnahmekriterium: erfüllt oder nicht, warum
   - Abweichungen von der Aufgabe und offene Fragen
   Hake erfüllte Abnahmekriterien ab (`- [x]`). Status `zur Prüfung` (oder `blockiert`).
9. Committen, auf den neuesten develop-Stand bringen, pushen:
   ```sh
   git add -A && git commit -m "NNN: <Titel der Aufgabe>"
   git fetch origin && git merge --no-edit origin/develop
   ```
   Gibt es Konflikte, löse sie und führe die Prüfbefehle noch einmal aus. Dann:
   ```sh
   git push -u origin aufgabe/NNN
   ```

Antworte am Ende nur mit einer Zeile: Nummer, Status und das Wichtigste.
