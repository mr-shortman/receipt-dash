# 014 Versteckte Preiserhöhungen erkennen

Status: offen
Hängt ab von: –

## Ziel

„Preise & Inflation“ listet Produkte, deren Packung kleiner wurde, während der Preis je Packung gleich blieb oder kaum sank: „Milka Alpenmilch
bei Rewe: 100 g → 90 g, 1,29 € → 1,29 €, Grundpreis +11,1 %, seit März 2026“ (SPEC.md Abschnitt 16, B6).

## Hintergrund

- Ändert ein Hersteller die Packung, ändert sich meist auch der Bontext („MILKA ALPENM. 100G“ → „MILKA ALPENM. 90G“). Die Zuordnung je Kette
  legt dann einen zweiten Artikel an, mit gleicher Marke und gleichem Vergleichsprodukt, aber anderer Packungsgröße. Der Preisindex sieht
  das als Grundpreis, die Liste der Preisänderungen je Artikel (`preisaenderungenArtikel`) aber nicht, weil es zwei Artikel sind.
- **Regel:** In einer Gruppe aus gleicher Kette, gleicher Marke (nicht leer) und gleichem Vergleichsprodukt, nur bestätigte Käufe mit Packungsgröße
  in derselben Einheit: Artikel nach ihrem ersten Kauf sortieren. Für jedes aufeinanderfolgende Paar alt → neu gilt eine versteckte Erhöhung, wenn
  - `neu.packung < alt.packung`,
  - der erste Kauf von `neu` nach dem letzten Kauf von `alt` liegt oder höchstens 31 Tage davor (Abverkauf),
  - Median-Stückpreis von `neu` (Käufe in den ersten 90 Tagen) ≥ 0,95 × Median-Stückpreis von `alt` (Käufe in den letzten 90 Tagen).
- Änderung des Grundpreises = (Stückpreis neu / Packung neu) / (Stückpreis alt / Packung alt) − 1.
- `Buchung` in `server/auswertung.ts` trägt die Packungsgröße heute nicht weiter, obwohl `BuchungRoh` sie hat (`packung_menge`, `packung_einheit`).
- `inflation()` in `server/auswertung.ts` liefert die Daten für „Preise & Inflation“.

## Dateien

- `server/auswertung.ts`:
  - `Buchung` um `packung: number | null` und `packungEinheit: string | null` erweitern, in `buchungen()` aus `BuchungRoh` füllen
  - neue exportierte Funktion `versteckteErhoehungen(kaeufe: Buchung[]): Array<{ kette, marke, vp, vpId, alt: { artikelId, name, packung, einheit, stueckpreis },
    neu: { artikelId, name, packung, einheit, stueckpreis }, grundpreisAenderung: number, seit: string }>`, nach `grundpreisAenderung` absteigend
  - `inflation()` ruft sie mit den Käufen der letzten 24 Monate bis `bisMonat` auf und gibt `versteckt` zurück
- `web/ansichten/Inflation.tsx`: Karte „Versteckte Preiserhöhungen“ unter der Liste der Preisänderungen, nur wenn `versteckt` nicht leer:
  Name, Kette, Packung alt → neu, Preis alt → neu, Grundpreis in Prozent (`prozentMitVorzeichen`, eine Nachkommastelle), seit (Monat).
  Der Name führt zu `/produkt/vp/<vpId>`
- `test/auswertung.test.ts`: Die Hilfsfunktion `bon(...)` bekommt ein optionales Feld `marke` in `Pos` (wird beim Anlegen des Artikels gesetzt).
  Neues `describe("Versteckte Preiserhöhungen")`

## Abnahmekriterien

- [ ] Rewe, Marke „Milka“, Vergleichsprodukt „Schokolade“ (kg): „MILKA 100G“ (0,1 kg) Jan–Mär zu 1,29 €, ab April „MILKA 90G“ (0,09 kg) zu 1,29 € →
      ein Eintrag, `grundpreisAenderung` ≈ 0,111 (auf 3 Stellen), `seit` im April
- [ ] Dasselbe, aber neu zu 1,09 € (Grundpreis −6,1 %, Preis je Packung −15,5 %) → kein Eintrag
- [ ] Neue Packung größer (100 g → 125 g) → kein Eintrag
- [ ] Gleiche Packungen, aber verschiedene Marken oder verschiedene Ketten → kein Eintrag
- [ ] Beide Artikel parallel im Sortiment (neu ab Januar, alt bis Juni) → kein Eintrag
- [ ] Unbestätigte Käufe zählen nicht
- [ ] Alle vorhandenen Tests unverändert grün
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Die Zuordnung nicht ändern, um alt und neu zu einem Artikel zu machen: Es sind verschiedene Artikel.
- Keine Erkennung über Text-Ähnlichkeit der Bonzeilen: Marke und Vergleichsprodukt reichen und sind bestätigt.
- Den Preisindex (`laspeyres`) nicht anfassen.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
