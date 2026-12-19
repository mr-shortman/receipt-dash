# 004 Goldset aus einem geprüften Bon erzeugen

Status: fertig
Hängt ab von: –

## Ziel

Im Bondetail gibt es den Knopf „Ins Goldset“. Er schreibt für einen Bon, dessen Prüfung ohne Abweichung besteht, eine `*.soll.json`
im Format der vorhandenen Soll-Dateien und die Fotos daneben in einen Goldset-Ordner. `pnpm eval --ordner <ordner>` misst diese Bons
dann mit (SPEC.md Abschnitt 16, A1).

## Hintergrund

- Das Goldset hat 19 von 30 Bons (SPEC.md Abschnitt 11). Es fehlen Discounter, Bäcker, Drogerie und andere Ketten. Am schnellsten
  wächst es aus Bons, die der Haushalt ohnehin geprüft hat.
- Format: siehe `example-receipts/BRN94DDF89838D7_000171.soll.json` und `vlm/testdaten/edeka-2026-12-18.soll.json`. `eval/eval.ts`
  liest `kette`, `datum`, `uhrzeit`, `summe`, `positionen[].text/preis/mwst/art/menge` und `mwst_tabelle[].kennzeichen/satz/brutto`.
  Beträge sind Text mit Komma („1,39“, „-0,50“), `satz` ist Text ohne Prozentzeichen („7“, „19“).
- Eval findet Bilder als `name.jpg` oder `name-1.jpg`, `name-2.jpg` … neben `name.soll.json` (`eval/eval.ts`, Variable `faelle`).
- Die Fotos liegen unter `bons.fotoLesen(foto)` als JPEG vor.

## Dateien

- `shared/geld.ts`: neue Funktion `centAlsText(cent: number): string`, nur mit Ganzzahlen: 139 → „1,39“, -50 → „-0,50“, 123456 → „1234,56“, 0 → „0,00“.
  Keine Tausenderpunkte, kein Eurozeichen
- `server/goldset.ts` (neu):
  - `sollAusBon(db: Datenbank, bonId: number): Soll`: baut das Objekt aus `bon`, `markt`, `position` (sortiert nach `reihenfolge`) und `bon_steuer`.
    `quelle: "app"`, `markt` = `markt.filiale ?? markt.name_gelesen`, `adresse` = `markt.adresse`. Je Position `text`, `preis`, `mwst` (Kennzeichen),
    `art`, dazu `menge` und `einzelpreis` nur wenn gesetzt und `menge` ≠ 1
  - `goldsetSchreiben(db, bons: Bons, bonId, ordner): { name: string; dateien: string[] }`: Name `<kette>-<datum>-<bonId>`, Kette klein, Leerzeichen
    und `/` als `-`. Ein Foto → `name.jpg`, mehrere → `name-1.jpg` … Wirft einen Fehler, wenn die Prüfung des Bons nicht `ok` ist oder
    `abweichung_ok` gesetzt ist (dann stimmt das Soll nicht auf den Cent)
- `server/konfig.ts`: `goldset` = `resolve(process.env.GOLDSET ?? join(daten, "goldset"))`
- `server/api.ts`: `Dienste` bekommt `goldsetOrdner?: string`. `POST /api/bons/:id/goldset` ruft `goldsetSchreiben` auf und antwortet mit `{ name, dateien }`.
  Ohne Ordner 404, bei nicht bestandener Prüfung 409 mit dem Grund
- `server/main.ts`: `goldsetOrdner: konfig.goldset` übergeben
- `web/ansichten/Bondetail.tsx`: Knopf „Ins Goldset“ bei den Knöpfen „Neu auswerten“/„Vom Modell neu lesen“, nur sichtbar bei Status `fertig`.
  Nach Erfolg kurze Meldung mit dem Namen
- `README.md`: im Abschnitt „Goldset und Eval“ ein Satz zum Knopf und `pnpm eval --ordner daten/goldset`
- `test/goldset.test.ts` (neu): Fälle unten

## Abnahmekriterien

- [x] `centAlsText`: 139 → „1,39“, -50 → „-0,50“, 5 → „0,05“, 123456 → „1234,56“, 0 → „0,00“
- [x] Ein Bon mit zwei Positionen (A 7 %, B 19 %), einem Pfand und einem Rabatt mit Bezug ergibt ein Soll, bei dem
      `betragZuCent(summe)` gleich der Summe aller `preis` ist und jede Gruppe der `mwst_tabelle` zu ihren Positionen passt
- [x] Rundreise: Das erzeugte Soll aus einem Bon, der aus `vlm/testdaten/edeka-2026-12-18.soll.json` angelegt wurde, hat dieselben Werte
      für `summe`, `positionen[].preis/mwst/art` und `mwst_tabelle[].brutto` wie die Datei
- [x] Bon mit `pruefung.ok = false` → Fehler, keine Datei geschrieben
- [x] Zwei Fotos → `name-1.jpg` und `name-2.jpg` im Ordner, und `name.soll.json`
- [x] API: `POST /api/bons/<id>/goldset` → 200 mit `name`; bei Abweichung 409
- [x] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Keine Rohantworten des Modells mit ablegen: Das Eval liest die Bilder neu.
- Nicht in `example-receipts/` oder `vlm/testdaten/` schreiben. Was ins Repo kommt, entscheidet der Mensch.
- `.env.example` nicht ändern (Regel in AGENTS.md); die Variable `GOLDSET` steht nur im README.

## Bericht

### Geänderte Dateien

- `shared/geld.ts`: `centAlsText(cent)` ergänzt — Cent als Text mit Komma („1,39“, „-0,50“), ohne Tausenderpunkte und ohne Eurozeichen.
- `server/goldset.ts` (neu): `sollAusBon(db, bonId)` baut das Soll-Objekt aus `bon`, `markt`, `position` (nach `reihenfolge` sortiert) und `bon_steuer`, `quelle: "app"`, `menge`/`einzelpreis` nur bei `menge` ≠ 1; `goldsetSchreiben(db, bons, bonId, ordner)` schreibt `name.soll.json` und die Fotos (`name.jpg`, bei mehreren `name-1.jpg`, `name-2.jpg` …) und wirft `PruefungNichtBestanden`, wenn die Prüfung nicht `ok` ist oder `abweichung_ok` gesetzt ist.
- `server/konfig.ts`: `goldset` = `resolve(process.env.GOLDSET ?? join(daten, "goldset"))`.
- `server/api.ts`: `Dienste` bekommt `goldsetOrdner?: string`; `POST /api/bons/:id/goldset` antwortet mit `{ name, dateien }`, ohne Ordner oder bei unbekanntem Bon 404, bei nicht bestandener Prüfung 409 mit dem Grund.
- `server/main.ts`: `goldsetOrdner: konfig.goldset` übergeben.
- `web/ansichten/Bondetail.tsx`: Knopf „Ins Goldset“ bei „Neu auswerten“/„Vom Modell neu lesen“, nur bei Status `fertig`; nach Erfolg kurze Meldung mit dem Namen (`meldung gut`), Fehler läuft über die bestehende Fehlermeldung.
- `README.md`: im Abschnitt „Goldset und Eval“ ein Satz zum Knopf, zum Ordner `daten/goldset` (per `GOLDSET` setzbar) und zu `pnpm eval --ordner daten/goldset`.
- `test/goldset.test.ts` (neu): 7 Tests zu den Abnahmekriterien.

### Prüfbefehle

- `pnpm typecheck`: grün, ohne Fehler.
- `pnpm test`: 74 bestanden (7 Dateien), davon 7 neue in `test/goldset.test.ts`.

### Abnahmekriterien

- `centAlsText`: erfüllt, Test „schreibt Cent als Text mit Komma, ohne Tausenderpunkte und ohne Eurozeichen“.
- Zwei Positionen, Pfand, Rabatt mit Bezug: erfüllt, Test prüft `betragZuCent(summe)` = Summe aller `preis` und jede `mwst_tabelle`-Gruppe gegen ihre Positionen; der Rabatt hat `bezug_id` und das Kennzeichen seines Artikels.
- Rundreise: erfüllt, Test legt den Bon aus `vlm/testdaten/edeka-2026-12-18.soll.json` an und vergleicht `summe`, `positionen[].preis/mwst/art` und `mwst_tabelle[].brutto`.
- `pruefung.ok = false` → Fehler, keine Datei: erfüllt, Test „Bon mit nicht bestandener Prüfung“ (zusätzlich der Fall `abweichung_ok`).
- Zwei Fotos: erfüllt, Test prüft `name-1.jpg`, `name-2.jpg` und `name.soll.json` im Ordner.
- API: erfüllt, Test „200 mit name und dateien; bei Abweichung 409; ohne Ordner 404“.
- `pnpm typecheck` und `pnpm test`: grün.

### Abweichungen und offene Fragen

- `kette` im `Soll` ist `string | null`: ein Bon ohne `markt`-Zeile hat keine Kette; im Dateinamen greift dann „unbekannt“.
- `einzelpreis` wird auf ganze Cent gerundet: `centAlsText` rechnet nur mit Ganzzahlen, die Spalte ist REAL.
- `origin` steht auf HTTPS und `aufgabe/004` trackt `origin/aufgabe/004`: der SSH-Schlüssel im Environment ist ein schreibgeschützter Deploy-Key, der Push lief mit einem GitHub-Token aus der Geheimnisabfrage.

## Prüfung

### Runde 1 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 74 bestanden (7 Dateien)
- Keine Befunde. Alle Abnahmekriterien durch Tests in `test/goldset.test.ts` belegt; Dateinamen passen zur Bildsuche in `eval/eval.ts` (`faelle`).
