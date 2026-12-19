---
description: Aufgabe aus aufgaben/ umsetzen, prüfen und als Branch pushen
argument-hint: "<NNN>"
---
Setze die Aufgabe $1 aus `aufgaben/` um. Halte dich an AGENTS.md. Arbeite diese Schritte der Reihe nach ab:

1. Branch vorbereiten:
   ```sh
   git fetch origin
   git switch aufgabe/$1 2>/dev/null && git pull --ff-only || git switch -c aufgabe/$1 origin/main
   ```
   Hat der Checkout offene Änderungen, die nicht zu dieser Aufgabe gehören: abbrechen und mir das sagen.
2. Lies die Aufgabe ganz: `ls aufgaben/$1-*.md`, dann die Datei.
3. Prüfe „Hängt ab von“. Ist eine Abhängigkeit nicht erfüllt: Status `blockiert`, Grund unter „## Bericht“, weiter mit Schritt 8.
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
9. Committen und pushen:
   ```sh
   git add -A && git commit -m "$1: <Titel der Aufgabe>" && git push -u origin aufgabe/$1
   ```

Antworte am Ende nur mit einer Zeile: Status und das Wichtigste.
