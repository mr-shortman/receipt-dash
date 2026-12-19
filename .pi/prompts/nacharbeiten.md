---
description: Befunde der Prüfung einer Aufgabe abarbeiten
argument-hint: "<NNN>"
---
Arbeite die Befunde der Prüfung zu Aufgabe $1 ab. Halte dich an AGENTS.md.

1. `git status --porcelain` muss leer sein. Sonst abbrechen und mir die offenen Änderungen nennen.
2. Branch holen und auf den neuesten develop-Stand bringen:
   ```sh
   git fetch --prune origin
   git switch aufgabe/$1 2>/dev/null || git switch -c aufgabe/$1 origin/aufgabe/$1
   git reset --hard origin/aufgabe/$1
   git merge --no-edit origin/develop
   ```
   `reset --hard` ist gewollt: Der Stand auf origin enthält die Prüfung. Konflikte beim Merge löse zuerst.
3. Lies `aufgaben/$1-*.md` ganz, besonders „## Prüfung“. Offen sind die Befunde mit `- [ ]` in der jüngsten Prüfrunde.
4. Behebe jeden offenen Befund. Halte dich an das, was dort steht. Bist du anderer Meinung, ändere nichts an dieser Stelle und
   begründe es beim Befund.
5. Hake jeden behobenen Befund ab (`- [x]`) und schreibe dahinter in einem Halbsatz, was du geändert hast.
6. Führe alle Befehle unter „## Prüfbefehle“ aus, bis alles grün ist (höchstens drei Versuche je Fehler, sonst `blockiert`).
7. Hänge unter „## Bericht“ einen Absatz „Nacharbeit N“ an: geänderte Dateien, Ergebnis der Prüfbefehle. Status `zur Prüfung`.
8. Committen und pushen:
   ```sh
   git add -A && git commit -m "$1: Nacharbeit" && git push -u origin aufgabe/$1
   ```

Antworte am Ende nur mit einer Zeile: Status und das Wichtigste.
