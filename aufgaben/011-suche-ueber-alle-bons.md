# 011 Suche über alle Bons

Status: zur Prüfung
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

`GET /api/bons` wertet den Parameter `q` aus: Trimmt, unter zwei Zeichen ignoriert. Der Suchbegriff wird mit `de-DE`
kleingeschrieben, `%` und `_` mit `\` maskiert und als `%…%` mit `ESCAPE '\'` verglichen. Gefunden wird über
`klein(m.kette)`, `klein(m.filiale)` oder eine EXISTS-Teilsuche über die Positionen des Bons (`p.text`, `p.rohtext`
und über `zuordnung` → `artikel`: `a.name`, `a.marke`). Je Bon liefert die Spalte `treffer` den Text der ersten
passenden Position (`ORDER BY p.reihenfolge LIMIT 1`), `null` wenn nur Kette oder Filiale passten. Die Spalte und ihre
Werte gibt es nur bei aktiver Suche; ihre Platzhalter stehen in der SELECT-Liste, deshalb werden ihre Werte vor den
WHERE-Werten gebunden. Die Suche kombiniert sich mit den vorhandenen Filtern (Monat, Kette, Status, …), da sie nur
eine weitere Bedingung in `bedingungen`/`werte` ist. Ohne `von`/`bis`/`monat` gilt `alleZeit`, suchbar ist also über
alle Zeiträume.

`server/db.ts` registriert im Konstruktor die Funktion `klein` (`deterministic`, `null` bleibt `null`, sonst
`toLocaleLowerCase("de-DE")`). Damit vergleicht SQLite auch Umlaute groß-/kleinschreibungunabhängig.

`web/ansichten/Bons.tsx`: Suchfeld (`type="search"`, Platzhalter „Artikel, Marke oder Markt suchen“) über der Liste.
Das Feld führt eigenen Text, schreibt `q` 300 ms nach der letzten Eingabe in die Adresse (`ersetzen`, also
`replaceState`, kein neuer Verlaufseintrag) und folgt der Adresse, wenn sie von anderer Seite ändert (zum Beispiel
„Alle Bons“ leert das Feld). `FILTERNAMEN.q = "Suche"`, damit das Filterband den Begriff zeigt. In jeder Zeile mit
`treffer` steht der Text klein unter Markt und Datum.

`test/api.test.ts`: `fertigerBon` nimmt jetzt optional `markt` an (für den Dehner-Fall). Sechs neue Fälle decken alle
Abnahmekriterien ab: „KÄSE GOUDA“ bei `?q=käse` mit Treffer, Kette „Dehner“ mit `treffer: null`, Suche über den
Artikelnamen („Gouda jung“ bei Bontext „GOUDA JG“), Maskierung (`?q=50%` findet „RABATT 50%“, nicht „500G“),
eine Ein-Zeichen-Suche wird ignoriert, `monat=2026-12` sucht nur im Dezember. Zusätzlich prüfst ich abseits der Tests,
dass `q` kombiniert mit `kette`, `status` und `monat` die Bindungsreihenfolge nicht durcheinanderbringt.

`pnpm typecheck` und `pnpm test` sind grün (107 Tests).

Anmerkungen für die Prüfung:
- Maskiert sind wie in der Aufgabe beschrieben nur `%` und `_`. Ein BACKSLASH im Suchbegriff wird nicht maskiert;
  SQLite frisst ihn dann als Escape-Zeichen auf (Suche nach „a\b“ findet „a\b“ nicht). Ein Fachbegriff mit
  BACKSLASH kommt in Kassenbons praktisch nicht vor.
- Die `treffer`-Spalte fehlt in der Antwort, wenn keine Suche aktiv ist; das Feld ist deshalb optional.
- Die Suche findet auch Positionen, die kein Artikel sind (Rabatt-, Pfandzeilen): die EXISTS-Bedingung filtert nicht
  nach `art`.
- `GET /api/suche` (Artikelsuche für Zuordnungen) ist unverändert.

### Nacharbeit 1

Beide Befunde aus Runde 1 behoben.

#### Geänderte Dateien

- `server/api.ts`: Der Suchbegriff maskiert jetzt auch den Backslash (`.replace(/[\\%_]/g, "\\$&")`), damit ein
  Suchbegriff mit BACKSLASH (zum Beispiel „a\b“) als Literal gefunden wird statt als Escape-Zeichen aufgezehrt zu werden.
- `test/api.test.ts`: Test „Ignoriert eine Suche mit weniger als zwei Zeichen“ legt jetzt einen zweiten Bon an
  („MILCH“, Markt „ALDI SÜD“; die Kette „Aldi Süd“ und die Filiale „Hauptstr. 1, Musterstadt“ dieses Bons enthalten
  kein „k“, vorher geprüft) und prüft `expect(ohne.bons).toHaveLength(2)`. Gegenprobe mit `>= 1` in `server/api.ts`
  macht den Test rot. Neuer Test „Maskiert auch den Backslash: „a\b“ findet „A\B““: Bon mit Position „A\B“,
  `?q=a%5Cb` findet ihn; ohne die BACKSLASH-Maskierung wird der Test rot (Gegenprobe gemacht).

#### Prüfbefehle

- `pnpm typecheck`: grün.
- `pnpm test`: 108 bestanden (9 Dateien).

## Prüfung

### Runde 1 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 107 bestanden
- [x] `test/api.test.ts` Test „Ignoriert eine Suche mit weniger als zwei Zeichen“: prüft nichts. Der einzige Bon enthält „KÄSE“, `q=k` würde ihn auch ohne Mindestlänge finden. Gegenprobe: mit `qtext.length >= 1` in `server/api.ts` bleibt der Test grün. Erwartet: einen zweiten Bon anlegen, der kein „k“ in Positionstext, Kette oder Filiale hat (z. B. `fertigerBon([{ text: "MILCH", preis: "1,09", mwst: "A", art: "artikel" }], { markt: "ALDI SÜD", datum: "04.12.26" })`; vorher prüfen, dass Kette und Filiale dieses Bons kein „k“ enthalten), dann `expect(ohne.bons).toHaveLength(2)` und die Listen gleich. Gegenprobe mit `>= 1` muss rot werden. — Behoben: zweiter Bon „MILCH“ bei „ALDI SÜD“ angelegt (Kette „Aldi Süd“ und Filiale enthalten kein „k“), `expect(ohne.bons).toHaveLength(2)` ergänzt; Gegenprobe mit `>= 1` wird rot.
- [x] `server/api.ts` `GET /bons`, Maskierung des Suchbegriffs: Der Backslash selbst wird nicht maskiert, obwohl er das `ESCAPE`-Zeichen ist. „a\b“ findet „a\b“ nicht, „50\%“ sucht nach „50%“. Erwartet: `.replace(/[\\%_]/g, "\\$&")` (Backslash mit maskieren). Testfall: Bon mit Position „A\B“, `?q=a%5Cb` findet ihn. — Behoben: Maskierung mit `/[\\%_]/g`, BACKSLASH wird mitmaskiert; neuer Testfall: Position „A\B“, `?q=a%5Cb` findet ihn.

