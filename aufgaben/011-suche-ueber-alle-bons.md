# 011 Suche über alle Bons

Status: offen
Hängt ab von: –

## Ziel

Oben in „Bons“ gibt es ein Suchfeld. Es findet Bons über den Text ihrer Positionen, den zugeordneten Artikel, die Marke, die Kette und die
Filiale, über alle Zeiträume. Gefunden wird unabhängig von Groß- und Kleinschreibung, auch bei Umlauten („käse“ findet „KÄSE“)
(SPEC.md Abschnitt 16, B5).

## Hintergrund

- Anwendungsfall: „Wann habe ich die Bohrmaschine gekauft?“, „Alle Bons von Dehner“, „Wo gab es Hafermilch?“.
- Kassenbons drucken oft in Großbuchstaben. SQLite-`LIKE` ignoriert Groß/klein nur bei ASCII: `'KÄSE' LIKE '%käse%'` ist falsch.
  Deshalb eine eigene SQL-Funktion: `node:sqlite` kann JavaScript-Funktionen registrieren (`DatabaseSync#function(name, fn)`).
- `GET /api/bons` in `server/api.ts` baut seine Bedingungen schon als Liste (`bedingungen`, `werte`); die Suche kommt als eine weitere dazu.
  Ohne `von`/`bis`/`monat` sucht sie über alle Zeit (`alleZeit`).
- Die Liste kennt Filter aus der Adresse (`useParameter`, `FILTERNAMEN` in `web/ansichten/Bons.tsx`).

## Dateien

- `server/db.ts`: im Konstruktor `this.db.function("klein", { deterministic: true }, (x) => x == null ? null : String(x).toLocaleLowerCase("de-DE"))`
- `server/api.ts`, `GET /bons`: Parameter `q` (mindestens 2 Zeichen, sonst ignoriert). Bedingung: `klein(m.kette) LIKE ?` oder
  `klein(m.filiale) LIKE ?` oder es gibt eine Position des Bons mit `klein(p.text)`, `klein(p.rohtext)`, `klein(a.name)` oder `klein(a.marke) LIKE ?`
  (über `zuordnung` → `artikel`). Wert `%<q klein>%`, `%` und `_` in `q` mit `\` maskieren (`ESCAPE '\'`). Je Bon zusätzlich `treffer`:
  der Text der ersten passenden Position oder `null`, wenn nur Kette/Filiale passten
- `web/ansichten/Bons.tsx`: Suchfeld (`<input type="search">`, Platzhalter „Artikel, Marke oder Markt suchen“) über der Liste. Schreibt `q` in die
  Adresse, 300 ms nach der letzten Eingabe, ohne neuen Verlaufseintrag. `FILTERNAMEN.q = "Suche"`. In jeder Zeile mit `treffer` steht er
  klein unter Markt und Datum
- `test/api.test.ts`: Fälle unten

## Abnahmekriterien

- [ ] Bon mit Position „KÄSE GOUDA“: `GET /api/bons?q=käse` findet ihn, `treffer` = „KÄSE GOUDA“
- [ ] Bon bei Kette „Dehner“: `?q=dehner` findet ihn, `treffer` = `null`
- [ ] Suche über den Artikelnamen der Zuordnung („Gouda jung“) findet den Bon, auch wenn der Bontext „GOUDA JG“ ist
- [ ] `?q=50%` findet „Rabatt 50%“, aber nicht „500G“ (Maskierung)
- [ ] `?q=k` (ein Zeichen) liefert dieselbe Liste wie ohne `q`
- [ ] `?q=…&monat=2026-12` sucht nur im Dezember
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Kein FTS5-Index: Bei Haushaltsgröße (einige tausend Positionen) reicht `LIKE`.
- Die vorhandene Artikelsuche `GET /api/suche` (für Zuordnungen) nicht umbauen.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
