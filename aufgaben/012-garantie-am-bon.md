# 012 Garantie am Bon

Status: offen
Hängt ab von: 011 (Suchfeld und Filter in `Bons.tsx`, damit sich die Änderungen nicht überschneiden)

## Ziel

Ein Bon kann ein Datum „Garantie bis“ tragen, mit Schnellwahl „2 Jahre“ ab Kaufdatum. Unter „Mehr“ führt „Garantien“ zu einer Liste der Bons
mit Garantie, die zuerst ablaufende oben (SPEC.md Abschnitt 16, B5).

## Hintergrund

- Bons sind auch Kaufbelege für Gewährleistung und Garantie (Baumarkt, Elektronik). Die gesetzliche Gewährleistung beträgt 2 Jahre.
- Die Datenbank kennt noch keine Migrationen: `server/db.ts` legt Tabellen nur mit `CREATE TABLE IF NOT EXISTS` an. Bestehende Datenbanken
  (`daten/`, Sicherungen) bekommen eine neue Spalte nur per `ALTER TABLE`. Dafür kommt eine kleine, allgemeine Hilfsfunktion dazu.
- `PATCH /api/bons/:id` in `server/api.ts` setzt heute `markt_id`, `datum`, `uhrzeit`, `summe`, `abweichung_ok`.

## Dateien

- `server/db.ts`: neue Methode `spalteErgaenzen(tabelle: string, spalte: string, definition: string)`: prüft mit `PRAGMA table_info`, ob die
  Spalte fehlt, und ergänzt sie dann mit `ALTER TABLE`. Im Konstruktor nach `exec(SCHEMA)`: `spalteErgaenzen("bon", "garantie_bis", "TEXT")`.
  Die Spalte zusätzlich in `CREATE TABLE bon` aufnehmen, damit neue Datenbanken sie gleich haben
- `server/api.ts`:
  - `PATCH /bons/:id` nimmt `garantie_bis` (`JJJJ-MM-TT` oder `null` zum Löschen); ungültiges Datum → 400
  - `GET /bons` mit `garantie=1`: nur Bons mit `garantie_bis`, über alle Zeit, sortiert nach `garantie_bis` aufsteigend; `garantie_bis` in jeder Zeile
- `web/ansichten/Bondetail.tsx`: Zeile „Garantie bis“ bei Datum/Markt: Datumsfeld, Knopf „2 Jahre“ (Kaufdatum + 2 Jahre, ohne Kaufdatum
  ausgegraut), Knopf „Entfernen“
- `web/ansichten/Bons.tsx`: `FILTERNAMEN.garantie = "Garantie"`. Bei `garantie=1` je Zeile „Garantie bis TT.MM.JJJJ“, rot (vorhandene Klasse
  für Warnungen) wenn abgelaufen, hervorgehoben wenn in den nächsten 60 Tagen
- `web/ansichten/Mehr.tsx`: Eintrag „Garantien“ → `/bons?garantie=1`, Text „Kaufbelege mit Garantie, bald ablaufende zuerst“
- `test/api.test.ts`, `test/db.test.ts` (neu): Fälle unten

## Abnahmekriterien

- [ ] `spalteErgaenzen` auf einer Datenbank, deren `bon`-Tabelle ohne `garantie_bis` angelegt wurde, ergänzt die Spalte; ein zweiter Aufruf tut nichts
- [ ] `new Datenbank(datei)` auf einer alten Datei (im Test: Tabelle `bon` ohne die Spalte vorher anlegen) wirft nicht und hat danach die Spalte
- [ ] `PATCH /api/bons/<id>` mit `{ "garantie_bis": "2028-12-19" }` speichert das Datum, mit `null` wird es gelöscht, mit `"19.12.2028"` → 400
- [ ] `GET /api/bons?garantie=1` liefert nur Bons mit Garantie, früheste zuerst, auch aus Vorjahren
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Keine Garantie je Position: Ein Datum am Bon reicht.
- Keine Benachrichtigungen oder Push.
- Kein allgemeines Migrationssystem mit Versionsnummern: `spalteErgaenzen` genügt.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
