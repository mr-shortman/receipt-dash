# 005 CSV-Export von Positionen und Bons

Status: offen
Hängt ab von: 004 (nutzt `centAlsText` aus `shared/geld.ts`)

## Ziel

In den Einstellungen lassen sich die Positionen und die Bons eines Zeitraums als CSV herunterladen, die sich in Excel und LibreOffice
ohne Importdialog richtig öffnen (SPEC.md Abschnitt 16, A2).

## Hintergrund

- Deutsche Tabellenprogramme erwarten Semikolon als Trenner und Komma als Dezimalzeichen. Ohne BOM (`\uFEFF` am Anfang) zeigt Excel
  Umlaute falsch an. Zeilenende `\r\n`.
- Beträge sind Cent als Ganzzahl. Im CSV als „1,39“ über `centAlsText`, nie über `cent / 100`.
- Exportiert werden **alle** Positionen, auch Pfand und Rabatte. `buchungen()` aus `server/auswertung.ts` lässt Pfand weg und taugt
  deshalb nicht. Eigene Abfrage über `position`, `bon`, `markt`, `zuordnung`, `artikel`, `vergleichsprodukt`, `kategorie` (Joins wie
  in `SQL_BUCHUNGEN` in `server/auswertung.ts`).
- Nur Bons mit Status `fertig` oder `pruefen` und gesetztem Datum.

## Dateien

- `server/export.ts` (neu):
  - `csvFeld(wert: string | number | null): string`: `null` → leer; enthält der Text `;`, `"`, `\r` oder `\n`, in Anführungszeichen
    mit verdoppelten `"`
  - `positionenCsv(db, von, bis): string`: Spalten `Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Text;Art;Preis;Kennzeichen;Steuersatz;Menge;Einheit;Kategorie;Artikel;Vergleichsprodukt;Bestätigt`.
    `Bestätigt` ist „ja“ oder „nein“, `Steuersatz` als „7“ oder „19“, `Menge` mit Komma („1,152“)
  - `bonsCsv(db, von, bis): string`: Spalten `Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Summe;Zahlart;Status;Positionen`
  - beide beginnen mit BOM und Kopfzeile, sortiert nach Datum, Uhrzeit, Bon, Reihenfolge
- `server/api.ts`: `GET /api/export/positionen.csv?von=JJJJ-MM-TT&bis=JJJJ-MM-TT` und `GET /api/export/bons.csv?…` mit
  `Content-Type: text/csv; charset=utf-8` und `Content-Disposition: attachment; filename="receipt-dash-positionen-<von>-<bis>.csv"`.
  Ohne `von`/`bis`: alles
- `web/ansichten/Einstellungen.tsx`: Abschnitt „Export“ mit zwei Datumsfeldern (Standard: 1. Januar des laufenden Jahres bis heute)
  und zwei Links „Positionen als CSV“, „Bons als CSV“ (normale `<a href download>`, kein `fetch`)
- `test/export.test.ts` (neu): Fälle unten. Testdaten wie in `test/auswertung.test.ts` mit der Hilfsfunktion `bon(...)` anlegen

## Abnahmekriterien

- [ ] `csvFeld("Milch; 1L")` → `"Milch; 1L"` in Anführungszeichen, `csvFeld('Ja! "Bio"')` → `"Ja! ""Bio"""`, `csvFeld(null)` → leer
- [ ] Ein Bon mit Artikel 1,39 €, Pfand 0,25 € und Rabatt -0,50 € ergibt drei Zeilen mit `1,39`, `0,25`, `-0,50` in der Spalte `Preis`
- [ ] Die Datei beginnt mit `\uFEFF`, die Kopfzeile ist genau wie oben, Zeilenende `\r\n`
- [ ] Ein Bon mit Status `warteschlange` oder ohne Datum fehlt im Export
- [ ] `von`/`bis` grenzen ein: `bis` ist ausschließlich (wie überall in der Auswertung)
- [ ] API liefert `Content-Type: text/csv; charset=utf-8` und einen Dateinamen mit `von` und `bis`
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Keine CSV-Bibliothek hinzufügen.
- Keine Beträge über Gleitkomma formatieren (`toFixed`, `toLocaleString` auf Euro).
- Keinen PDF-Export: steht nicht in SPEC.md.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
