# 008 eBons: aus Textzeilen einen Bon machen

Status: offen
Hängt ab von: 007; mindestens zwei echte eBons als PDF mit `*.soll.json` unter `example-receipts/ebon/` (legt der Mensch ab, z. B. Rewe
und Lidl). Fehlen sie: `blockiert`.

## Ziel

`ebonErkennen(zeilen, optionen)` macht aus den Textzeilen eines eBons (007) ein `Ergebnis` wie die Bilderkennung, ohne Bildmodell:
Kopf, Positionen, Summe, MwSt-Tabelle, dann Umrechnen, Regeln und Prüfen wie in SPEC.md Abschnitt 4, Schritte 2 bis 4.
`pnpm eval` misst die eBons mit (SPEC.md Abschnitt 16, B4).

## Hintergrund

- Der Text eines eBons ist exakt. Fehler entstehen nur noch beim Zuschneiden der Zeilen. Ziel ist deshalb 100 %: Jeder eBon im Goldset
  besteht die Prüfung ohne Abweichung.
- Das Modell liefert heute ein `RohBon` (`server/erkennung/typen.ts`). `ebonLesen` baut dasselbe aus den Zeilen. Danach laufen dieselben
  Funktionen wie am Ende von `versuch()` in `server/erkennung/ablauf.ts`: `umrechnen(roh, [])`, `mengenReparieren`, `steuerErgaenzen`,
  `pruefen`. Die Muster in `server/erkennung/regeln.ts` (Pfand, Rabatt, keine Position) gelten so automatisch auch für eBons.
- Zeilenformen (vor dem Schreiben an den echten Beispielen prüfen und im Bericht nennen, welche vorkamen):
  - Position: Text, mindestens zwei Leerzeichen, Betrag, optional Kennzeichen: `BIO VOLLMILCH  1,19 B`, `PFAND  0,25 A *`
  - Zusatzzeile ohne Kennzeichen unter dem Artikel: `2 Stk x 1,19`, `0,746 kg x 2,99 EUR/kg` → `zusatz` der Position darüber
  - Summe: Zeile beginnt mit `SUMME`, `Summe`, `Gesamt`, `Zu zahlen` und endet mit einem Betrag. Positionen nur oberhalb davon
  - MwSt-Tabelle: Zeilen wie `A= 7,0%  10,00  0,70  10,70` oder `A 19,00 %  …` unterhalb der Summe
  - Kopf: erste nichtleere Zeile = `markt`, erste Zeile mit fünfstelliger Postleitzahl = `adresse`, Datum `TT.MM.JJ(JJ)`, Uhrzeit `HH:MM`
  - Zahlart: `bar` bei „BAR“, sonst `karte` bei „EC“, „Girocard“, „Visa“, „Mastercard“, „Kartenzahlung“
- `Ergebnis.fotos` bleibt `[]`, `versuch` ist 1, `modellAufrufe` 0.

## Dateien

- `server/erkennung/ebon.ts` (neu): `ebonLesen(zeilen: string[]): RohBon` und
  `ebonErkennen(zeilen: string[], optionen: Pick<Optionen, "heute" | "kettenSaetze">): Ergebnis`
- `eval/eval.ts`: In `faelle` ein PDF ohne Seitenbilder, aber mit Text (`pdfZeilen`) als eBon behandeln: `ebonErkennen` statt `erkennen`.
  eBons brauchen keine Rohantwort: Mit `--aus` werden sie trotzdem direkt aus der PDF gelesen, mit `--roh` wird für sie nichts abgelegt.
  Ordner `example-receipts/ebon` in die Standardordner aufnehmen
- `test/ebon.test.ts` (neu): je echtem Beispiel ein Test über `pdfZeilen` + `ebonErkennen` gegen die Soll-Datei, dazu Einzelfälle unten

## Abnahmekriterien

- [ ] `ebonLesen(["BIO VOLLMILCH  1,19 B", "SUMME EUR  1,19"])` → eine Position `{ text: "BIO VOLLMILCH", preis: "1,19", mwst: "B" }`, `summe: "1,19"`
- [ ] Eine Zeile `2 Stk x 1,19` unter einem Artikel wird dessen `zusatz`, keine eigene Position
- [ ] Zeilen unter `SUMME` (Kartenbeleg, TSE, Werbung) werden keine Positionen
- [ ] Jeder Bon unter `example-receipts/ebon/`: Prüfung `ok`, alle Positionsbeträge und die MwSt-Tabelle wie im Soll
- [ ] `mkdir -p /tmp/leer && pnpm eval --ordner example-receipts/ebon --aus /tmp/leer` läuft ohne Bildmodell und zeigt 100 % „ohne Prüfung“
- [ ] Mit `--aus eval/roh` (falls vorhanden) sind die Kennzahlen der Foto- und Scan-Bons unverändert
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Keine Regeln für eine bestimmte Kette fest einbauen (`if (kette === "Rewe")`), solange ein allgemeines Muster reicht.
- Die Zeilen nicht ans Bildmodell geben.
- Nichts an der Bilderkennung (`ablauf.ts`) ändern.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
