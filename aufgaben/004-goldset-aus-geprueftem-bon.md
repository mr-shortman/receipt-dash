# 004 Goldset aus einem geprüften Bon erzeugen

Status: offen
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

- [ ] `centAlsText`: 139 → „1,39“, -50 → „-0,50“, 5 → „0,05“, 123456 → „1234,56“, 0 → „0,00“
- [ ] Ein Bon mit zwei Positionen (A 7 %, B 19 %), einem Pfand und einem Rabatt mit Bezug ergibt ein Soll, bei dem
      `betragZuCent(summe)` gleich der Summe aller `preis` ist und jede Gruppe der `mwst_tabelle` zu ihren Positionen passt
- [ ] Rundreise: Das erzeugte Soll aus einem Bon, der aus `vlm/testdaten/edeka-2026-12-18.soll.json` angelegt wurde, hat dieselben Werte
      für `summe`, `positionen[].preis/mwst/art` und `mwst_tabelle[].brutto` wie die Datei
- [ ] Bon mit `pruefung.ok = false` → Fehler, keine Datei geschrieben
- [ ] Zwei Fotos → `name-1.jpg` und `name-2.jpg` im Ordner, und `name.soll.json`
- [ ] API: `POST /api/bons/<id>/goldset` → 200 mit `name`; bei Abweichung 409
- [ ] `pnpm typecheck` und `pnpm test` grün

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

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
