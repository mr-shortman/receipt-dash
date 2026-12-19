# 005 CSV-Export von Positionen und Bons

Status: fertig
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

- [x] `csvFeld("Milch; 1L")` → `"Milch; 1L"` in Anführungszeichen, `csvFeld('Ja! "Bio"')` → `"Ja! ""Bio"""`, `csvFeld(null)` → leer
- [x] Ein Bon mit Artikel 1,39 €, Pfand 0,25 € und Rabatt -0,50 € ergibt drei Zeilen mit `1,39`, `0,25`, `-0,50` in der Spalte `Preis`
- [x] Die Datei beginnt mit `\uFEFF`, die Kopfzeile ist genau wie oben, Zeilenende `\r\n`
- [x] Ein Bon mit Status `warteschlange` oder ohne Datum fehlt im Export
- [x] `von`/`bis` grenzen ein: `bis` ist ausschließlich (wie überall in der Auswertung)
- [x] API liefert `Content-Type: text/csv; charset=utf-8` und einen Dateinamen mit `von` und `bis`
- [x] `pnpm typecheck` und `pnpm test` grün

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

**Umgesetzt.** 004 ist auf develop `fertig` gemergt, `centAlsText` liegt in `shared/geld.ts` — die Aufgabe ist nicht mehr
blockiert. Der alte `aufgabe/005`-Branch (Basis `df8c14b`, vor den Merges von 004 und 006) enthielt nur den Blockade-Bericht
ohne Code; der Branch wurde von `origin/develop` neu aufgesetzt und mit `--force-with-lease` gepusht. Der Blockade-Bericht
ist durch diesen Bericht ersetzt, wie die Prüfung es angeordnet hatte.

### Geänderte Dateien

- `server/export.ts` (neu): `csvFeld`, `positionenCsv`, `bonsCsv`. Eigene Abfrage mit den Joins aus `SQL_BUCHUNGEN`, aber
  ohne Art-Filter, damit auch Pfand und Rabatte im Export stehen. BOM, Kopfzeile, `\r\n`, sortiert nach Datum, Uhrzeit,
  Bon, Reihenfolge. Beträge über `centAlsText`, Menge mit Komma, `Steuersatz` als Ganzzahl.
- `server/api.ts`: `GET /api/export/positionen.csv` und `GET /api/export/bons.csv` mit `Content-Type: text/csv; charset=utf-8`
  und Dateinamen `receipt-dash-<positionen|bons>-<von>-<bis>.csv`.
- `web/ansichten/Einstellungen.tsx`: Abschnitt „Export“ mit zwei Datumsfeldern (Standard: 1. Januar des laufenden Jahres
  bis heute) und den zwei Download-Links als `<a href download>`.
- `test/export.test.ts` (neu): 11 Tests für `csvFeld`, beide CSV-Funktionen und die API-Endpunkte; Testdaten wie in
  `test/auswertung.test.ts` mit `bon(...)`.
- `aufgaben/005-csv-export.md`: Status, Abnahmekriterien abgehakt, Bericht.

### Prüfbefehle

- `pnpm typecheck`: grün.
- `pnpm test`: 89 bestanden (8 Dateien).

### Abnahmekriterien

- [x] `csvFeld`: Test „null wird leer, Semikolon und Anführungszeichen werden gequotet“ — alle drei Fälle, dazu `zeile\nbreak` und eine Zahl.
- [x] Drei Zeilen `1,39`, `0,25`, `-0,50`: Test „führt alle Positionen mit Komma als Dezimalzeichen, auch Pfand und Rabatt“.
- [x] BOM, Kopfzeile, `\r\n`: Tests „beginnt mit BOM, Kopfzeile wie gefordert, Zeilenende \r\n“ (Positionen) und „beginnt mit BOM und der Kopfzeile der Bons“.
- [x] `warteschlange` und fehlendes Datum fehlen raus: Test „lässt Bons ohne Status fertig/pruefen oder ohne Datum weg“ (beide CSVs).
- [x] `bis` ausschließlich: Test „von und bis grenzen ein, bis ist ausschließlich“.
- [x] API: Test „liefert CSV mit Typ und Dateinamen mit von und bis“. Das BOM steht als Bytefolge `EF BB BF` in der Antwort
  (geprüft über `arrayBuffer()`; `Response.text()` verwirft es beim Decodieren — für den Download egal, dort zählen die Bytes).
- [x] `pnpm typecheck` und `pnpm test` grün.

### Abweichungen und offene Fragen

- `Bestätigt` ist in der Aufgabe nicht näher definiert: „ja“, wenn die Zuordnung vom Nutzer bestätigt ist
  (`zuordnung.bestaetigt`, wie das „bestätigt“-Abzeichen im Bondetail). Positionen ohne Zuordnung (Pfand, Rabatt) sind „nein“.
- Kette, Filiale und Marktart kommen unverändert aus der Datenbank, `null` wird leer — ohne die Anzeige-Defaults
  „Unbekannter Markt“/„Sonstiges“ aus `buchungen()`.
- Die API lehnt `von`/`bis` mit fremdem Format (nicht `JJJJ-MM-TT`) mit 400 ab; fehlt das Feld oder ist es leer, gilt alles.
  In der Aufgabe stand nur „Ohne von/bis: alles“.
- Das „Bis“-Feld der Oberfläche geht unverändert in die Abfrage (also ausschließlich); ein Hinweistext nennt das. Der
  Standard „bis heute“ heißt damit: Bons vom heutigen Tag fallen ohne `bis` = morgen aus dem Export heraus.
- `Steuersatz` wird gerundet ausgegeben (`String(Math.round(satz))`), damit nichts wie „7,0“ im CSV steht.

### Nacharbeit 1

Beide Befunde aus Runde 1 behoben.

#### Geänderte Dateien

- `web/ansichten/Einstellungen.tsx`: Das Bis-Feld heißt jetzt „Bis einschließlich“ wie im Zeitraum-Formular. Beide
  Download-Links senden `bis` = Folgetag von `exportBis`, berechnet wie in `zeitraum.tsx` (`new Date(Date.parse(exportBis) + 86400000).toISOString().slice(0, 10)`);
  ist das Feld leer, fällt der `bis`-Parameter weg. Der Satz „der Bis-Tag ist nicht inklusive“ ist aus dem Hinweistext gestrichen.
  Damit sind mit dem Standard „bis heute“ auch die Bons von heute enthalten (Feld 2026-12-19 → Link `bis=2026-12-20`).
- `server/export.ts`: `Steuersatz` wird nicht mehr gerundet, sondern wie `mengeFeld` ausgegeben:
  `String(z.satz).replace(".", ",")`. 5,5 ergibt „5,5“, 19 ergibt „19“.
- `test/export.test.ts`: Neuer Test „Steuersatz bleibt unverändert: 5,5 ergibt 5,5, 19 ergibt 19“.

#### Prüfbefehle

- `pnpm typecheck`: grün.
- `pnpm test`: 90 bestanden (8 Dateien).

## Prüfung

### Runde 1 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 89 bestanden
- [x] `web/ansichten/Einstellungen.tsx` Abschnitt „Export": Das Bis-Feld geht unverändert als ausschließliches `bis` an die API. Mit dem Standard „bis heute“ fehlen so die Bons von heute, und das widerspricht dem Zeitraum-Formular in `web/zeitraum.tsx:98-110`. Dort heißt das Feld „Bis einschließlich“, und zum Senden wird ein Tag addiert. Erwartet: Das Feld heißt „Bis einschließlich“. Beide Links senden `bis` = Folgetag von `exportBis`, berechnet wie in `zeitraum.tsx:98` (`new Date(Date.parse(bis) + 86400000).toISOString().slice(0, 10)`). Ist `exportBis` leer, fällt `bis` weg. Den Satz „der Bis-Tag ist nicht inklusive“ im Hinweistext streichen. Beispiel: Ist das Feld auf 2026-12-19 gesetzt, zeigt der Link `bis=2026-12-20`. — Behoben: Feld umbenannt, Links senden den Folgetag, leerendes Feld lässt `bis` weg, Hinweistext-Satz gestrichen.
- [x] `server/export.ts` `positionenCsv`, Spalte `Steuersatz`: `String(Math.round(z.satz))` verfälscht Sätze, die keine ganzen Zahlen sind (5,5 wird zu „6“). Bei ganzen Zahlen ist das Runden überflüssig, denn `String(7)` ergibt schon „7“. Erwartet: Ausgabe wie bei `mengeFeld`, also `String(z.satz).replace(".", ",")`. Testfall in `test/export.test.ts`: eine Position mit `satz: 5.5` ergibt `5,5` in Spalte 10, eine mit `satz: 19` ergibt `19`. — Behoben: Runden entfernt, Ausgabe wie `mengeFeld`; neuer Testfall 5,5 → „5,5“ und 19 → „19“.

### Runde 2 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 90 bestanden

Beide Befunde aus Runde 1 behoben, keine neuen Befunde.
