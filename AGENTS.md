# receipt-dash: Regeln für Agenten

Kassenbons fotografieren oder scannen, von einem lokalen Bildmodell (Qwen3-VL-2B) lesen lassen und auswerten. Ein Node-Prozess
(Hono, `node:sqlite`), Oberfläche Vite + React. Was gebaut wird und warum: [SPEC.md](SPEC.md). Befehle und Aufbau: [README.md](README.md).

## Wo was liegt

| Pfad | Inhalt |
|---|---|
| `server/erkennung/` | Modellaufruf, Umrechnen, Regeln, Prüfen, Zusammenführen, Abgleich mehrerer Lesungen (SPEC 4 und 15) |
| `server/maerkte.ts` | Kette und Marktart aus dem gelesenen Namen |
| `server/zuordnung.ts`, `server/kategorien.ts` | Bonzeilen Produkten zuordnen (SPEC 5) |
| `server/auswertung.ts` | Ausgaben, Steuer, Pfand, Märkte, Preisindex (SPEC 6 bis 8) |
| `server/bons.ts`, `server/api.ts`, `server/db.ts` | Bons speichern, HTTP-API, Datenbank |
| `web/` | Oberfläche |
| `test/*.test.ts` | vitest, ohne Modell |
| `eval/eval.ts` | Erkennung am Goldset (`example-receipts/*.soll.json`, `vlm/testdaten/`) messen |

## Befehle

| Befehl | Wann |
|---|---|
| `pnpm typecheck` | nach jeder Änderung |
| `pnpm test` | vor „fertig“ |
| `pnpm eval --aus eval/roh` | Erkennung ohne Modell neu auswerten (unter 1 s), wenn `eval/roh/` existiert |
| `pnpm eval` | **nicht selbst starten**: braucht das Bildmodell auf der GPU, die sich das Projekt mit dem Sprachmodell teilt |

## Regeln

- Bezeichner, Kommentare, Texte und Commit-Nachrichten auf Deutsch, wie im bestehenden Code.
- Beträge sind Cent als Ganzzahl. Nie mit Gleitkomma-Euro rechnen.
- Das Bildmodell schreibt nur ab. Rechnen, Regeln und Entscheidungen macht der Code.
- Keine neuen Abhängigkeiten in `package.json`, keine Änderung an `pnpm-lock.yaml`.
- Nur die Dateien ändern, die die Aufgabe nennt. Braucht es mehr, im Bericht begründen.
- Bestehende Tests nicht löschen oder abschwächen, um sie grün zu bekommen.
- `daten/`, `.env*`, `modelle/` nicht anfassen.
- Stil der umgebenden Datei übernehmen. Keine Kommentare, die nur die Änderung beschreiben.

## Arbeiten mit Aufgaben

Größere Arbeit läuft über Aufgabendateien in [aufgaben/](aufgaben/README.md): Qwen setzt um (`/umsetzen NNN` in pi), Claude prüft
(`/pruefen NNN`). Die Aufgabendatei ist der einzige Kanal zwischen beiden: Bericht und Befunde stehen dort, nicht im Chat.
Fertig heißt: `pnpm typecheck` und `pnpm test` grün, alle Abnahmekriterien erfüllt, Bericht geschrieben.

Basis ist `develop`: Jede Aufgabe zweigt als `aufgabe/NNN` von `origin/develop` ab und wird nach der Prüfung mit
`aufgaben/uebernehmen.sh NNN` dorthin gemerged. Nie direkt auf `main` oder `develop` committen, außer neuen Aufgabendateien.
