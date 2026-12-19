---
description: Befunde der Prüfung einer Aufgabe abarbeiten
argument-hint: "<NNN>"
---
Arbeite die Befunde der Prüfung zu Aufgabe $1 ab. Halte dich an AGENTS.md.

1. Branch holen:
   ```sh
   git fetch origin && git switch aufgabe/$1 && git pull --ff-only
   ```
2. Lies `aufgaben/$1-*.md` ganz, besonders „## Prüfung“. Offen sind die Befunde mit `- [ ]` in der jüngsten Prüfrunde.
3. Behebe jeden offenen Befund. Halte dich an das, was dort steht. Bist du anderer Meinung, ändere nichts an dieser Stelle und
   begründe es beim Befund.
4. Hake jeden behobenen Befund ab (`- [x]`) und schreibe dahinter in einem Halbsatz, was du geändert hast.
5. Führe alle Befehle unter „## Prüfbefehle“ aus, bis alles grün ist (höchstens drei Versuche je Fehler, sonst `blockiert`).
6. Hänge unter „## Bericht“ einen Absatz „Nacharbeit N“ an: geänderte Dateien, Ergebnis der Prüfbefehle. Status `zur Prüfung`.
7. Committen und pushen:
   ```sh
   git add -A && git commit -m "$1: Nacharbeit" && git push
   ```

Antworte am Ende nur mit einer Zeile: Status und das Wichtigste.
