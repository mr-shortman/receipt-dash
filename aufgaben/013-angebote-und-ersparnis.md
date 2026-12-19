# 013 Angebote und Ersparnis in der Zusammenfassung

Status: offen
Hängt ab von: –

## Ziel

Die Zusammenfassung erkennt Käufe im Angebot und nennt, wie viel der Haushalt damit gespart hat: ein Satz oben („7 Angebote genutzt,
4,20 € gespart.“) und eine Liste der Angebote mit Link zum Bon (SPEC.md Abschnitt 16, B6).

## Hintergrund

- **Angebot** ist ein bestätigter Kauf eines Artikels (`b.art === "artikel"`, `b.nutzerBestaetigt`, `b.artikelId != null`), auf den mindestens eins zutrifft:
  1. Er hat einen direkten Rabatt: `b.rabatt < 0` (Rabatte sind negativ, `b.ausgabe = b.preis + b.rabatt`).
  2. Sein Preis **vor** Rabatt je Einheit liegt mindestens 15 % unter dem üblichen Preis. Einheit: bei `b.einheit` `kg` oder `l` je `b.menge`,
     sonst je Stück (`b.preis / b.anzahl`). Üblicher Preis: Median desselben Werts über die Käufe desselben Artikels **in derselben Kette** mit
     Datum in den 6 Monaten vor `b.datum` (ausschließlich), mindestens 3 Käufe. Sonst gibt es keinen üblichen Preis, und nur 1. zählt.
- **Ersparnis** in Cent, ganzzahlig: `-b.rabatt` plus, wenn 2. zutrifft, `Math.round((üblich − preisJeEinheit) × Menge)` mit Menge = `b.menge`
  bzw. `b.anzahl`. Gerundet wird nur am Ende, je Kauf.
- `zusammenfassung()` in `server/auswertung.ts` hat schon `jetzt` (Käufe im Zeitraum) und `alle` (Käufe bis Ende der Vorperiode). Für die
  6 Monate vor einem Kauf im Zeitraum braucht es auch frühere Käufe im Zeitraum selbst: `buchungen(db, { ...f, bis })` mit Beginn 6 Monate vor `von`.
- Die Sätze werden auf 5 gekürzt (`saetze.slice(0, 5)`). Der Angebotssatz kommt vor den Satz über neue Produkte.

## Dateien

- `server/auswertung.ts`: neue exportierte Funktion `angebote(jetzt: Buchung[], verlauf: Buchung[]): { anzahl: number; ersparnis: number;
  liste: Array<{ positionId, bonId, datum, kette, name, preis, ueblich: number | null, rabatt, ersparnis }> }`, Liste nach Ersparnis absteigend.
  In `zusammenfassung()` aufrufen, Ergebnis als `angebote` zurückgeben, Satz „N Angebot(e) genutzt, X gespart.“ (`euro()`), nur wenn N > 0
- `web/ansichten/Zusammenfassung.tsx`: Karte „Angebote“ unter den Sätzen, höchstens 10 Einträge: Name, Kette, Datum, bezahlt, üblich (wenn bekannt),
  gespart; jeder Eintrag führt zum Bon (`/bons/<id>`). Ohne Angebote keine Karte
- `test/auswertung.test.ts`: neues `describe("Angebote")` mit der vorhandenen Hilfsfunktion `bon(...)`

## Abnahmekriterien

- [ ] Butter bei Rewe: Jan, Feb, Mär je 1,99 €, Apr 1,49 € → im April ein Angebot, `ueblich` 199, Ersparnis 50
- [ ] Dieselbe Butter im April für 1,79 € (−10 %) → kein Angebot
- [ ] Nur zwei frühere Käufe → kein üblicher Preis, kein Angebot ohne Rabatt
- [ ] Frühere Käufe nur bei Edeka, Angebot-Preis bei Rewe → kein Angebot (andere Kette)
- [ ] Artikel 2,49 € mit Rabatt −0,50 € (über `bezug`) ohne Verlauf → Angebot, Ersparnis 50
- [ ] Gewichtsware: 0,5 kg zu 4,00 € (8,00 €/kg) bei üblich 10,00 €/kg → Ersparnis 100
- [ ] Unbestätigte Zuordnung → kein Angebot
- [ ] `zusammenfassung()` enthält den Satz „1 Angebot genutzt, 0,50 € gespart.“ (Schreibweise von `euro()` übernehmen)
- [ ] Alle vorhandenen Tests unverändert grün
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Keinen Durchschnitt statt Median (SPEC.md Abschnitt 6: ein Angebot soll den üblichen Preis nicht verzerren).
- Keine Prospekte oder Angebotsdaten von außen: alles aus den eigenen Bons.
- Bonweite Rabatte (`art = "bonrabatt"`) nicht einzelnen Artikeln zuschlagen.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
