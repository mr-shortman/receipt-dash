# 003 Kette erkennen, wenn das Modell die Adresse als Marktnamen liefert

Status: offen
Hängt ab von: 001 gemergt; `eval/roh/` mit Rohantworten aller 19 Bons auf `origin/main` (einmal von Hand mit laufendem
Bildmodell: `pnpm eval --roh eval/roh`, siehe `aufgaben/README.md`)

## Ziel

Bei `BRN94DDF89838D7_000168` und `…182` (beides Denns, gescannt, Kopf mit Logo) kam als Kette `Verdistr. 130 81247 München`
heraus: Das Modell hat die Adresszeile als Marktnamen gelesen. Danach soll `pnpm eval --aus eval/roh` bei „Markt richtig“
19 von 19 zeigen.

## Hintergrund

- Erwartete Werte stehen in `example-receipts/BRN94DDF89838D7_000168.soll.json` und `…182.soll.json` (`markt`, `adresse`, `kette`).
- Es gibt schon eine Rückfallregel für Denns über die Fußzeile („Mit der Denns Bio App …“) in `server/erkennung/zusammenfuehren.ts`
  (Kommentar „Kopf abgeschnitten“). Sie greift hier offenbar nicht, weil der Marktname nicht leer ist, sondern die Adresse enthält.
- Schau zuerst in `eval/roh/BRN94DDF89838D7_000168.json` nach, was das Modell in `markt`, `adresse` und den Zeilen geliefert hat,
  und schreib die Ursache in den Bericht, bevor du etwas änderst.

## Dateien

- `server/erkennung/zusammenfuehren.ts`: Ein Marktname, der wie eine Adresse aussieht (Straße mit Hausnummer und/oder fünfstellige
  Postleitzahl, kein Kettenname), gilt als fehlend. Dann greift die vorhandene Rückfallregel. Ist `adresse` leer, wandert der Text dorthin.
- `test/scans.test.ts`: Testfall mit dem gekürzten Ausschnitt aus der Rohantwort, die das Problem zeigt

## Abnahmekriterien

- [ ] Ursache im Bericht, mit dem Ausschnitt aus `eval/roh/…168.json`
- [ ] `pnpm eval --aus eval/roh`: „Markt richtig“ 100,0 %
- [ ] `pnpm eval --aus eval/roh`: keine andere Kennzahl schlechter als vorher (Vorher-Ausgabe in den Bericht kopieren)
- [ ] Neuer Test in `test/scans.test.ts` scheitert ohne die Änderung und besteht mit ihr
- [ ] Ein echter Marktname mit Adresse dahinter („EDEKA Hauptstr. 5“) wird nicht verworfen
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
pnpm eval --aus eval/roh
```

## Nicht tun

- Keine Zuordnung „Verdistr. 130 → Denns“ im Code: Die Filiale ist zufällig, die Regel muss für jede Adresse gelten.
- Den Prompt in `server/erkennung/modell.ts` nicht ändern: Das würde neue Rohantworten erfordern.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
