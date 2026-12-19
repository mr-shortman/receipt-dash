# 001 Kette trotz Lesefehlern erkennen

Status: offen
Hängt ab von: – (im Haupt-Checkout liegt noch eine uncommittete Zeile für Dehner in `KETTEN`, beim Mergen auf einen trivialen Konflikt achten)

## Ziel

`ketteErkennen` erkennt zwei Ketten, die das Bildmodell im Goldset falsch abgeschrieben hat. Im letzten Eval
(`eval/ergebnisse/2026-12-19T16-00-56.json`) lag „Markt richtig“ bei 78,9 % (15 von 19). Diese Aufgabe behebt zwei der vier Fehler.

## Hintergrund

| Bon | gelesen als Marktname | richtig |
|---|---|---|
| `BRN94DDF89838D7_000177` | `Bens BiöMarkt` (blasser Druck, eigentlich „denns BioMarkt“) | Denns |
| `BRN94DDF89838D7_000178` | `Sw/m` (Logo der Stadtwerke) | Stadtwerke München, Marktart Sonstiges |

Die beiden anderen Fehler (…168, …182: Adresse statt Name gelesen) behandelt Aufgabe 003. Der Text geht vor dem Vergleich durch
`textNormalisieren` (aus `server/erkennung/umrechnen.ts`). Prüfe, was daraus wird, bevor du ein Muster schreibst.

## Dateien

- `server/maerkte.ts`: in `KETTEN` das Denns-Muster toleranter machen, einen Eintrag für Stadtwerke München ergänzen
- `test/erkennung.test.ts`: im `describe("Märkte")` einen neuen `it(...)` mit den Fällen unten

## Abnahmekriterien

- [ ] `ketteErkennen("Bens BiöMarkt")` → `{ kette: "Denns", art: "Supermarkt", bekannt: true }`
- [ ] `ketteErkennen("denns BioMarkt")` und `ketteErkennen("denn's Biomarkt GmbH")` → `kette: "Denns"`
- [ ] `ketteErkennen("Sw/m")` und `ketteErkennen("Stadtwerke München GmbH Bäder")` → `{ kette: "Stadtwerke München", art: "Sonstiges", bekannt: true }`
- [ ] Keine Fehltreffer: `ketteErkennen("Bens Burger")` und `ketteErkennen("Bens Bäckerei")` sind nicht Denns, `ketteErkennen("SW Elektro")` ist nicht Stadtwerke München
- [ ] Alle bisherigen Fälle in `describe("Märkte")` unverändert grün
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Kein unscharfer Abgleich (Levenshtein o. Ä.) für alle Ketten: Das erzeugt Fehltreffer bei kurzen Namen wie „dm“ oder „Jet“.
- „Bens“ allein nicht als Denns werten: Erst zusammen mit „Bio…markt“ ist es eindeutig.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
