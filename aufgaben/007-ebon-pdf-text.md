# 007 eBons: Textzeilen aus einem PDF lesen

Status: offen
Hängt ab von: –

## Ziel

`pdfZeilen(daten)` in `server/pdf.ts` liefert für ein PDF mit Text (eBon) die Textzeilen jeder Seite in Lesereihenfolge, ohne neue
Abhängigkeit. Das ist der erste von vier Schritten für digitale Bons (SPEC.md Abschnitt 16, B4; danach 008, 009, 010).

## Hintergrund

- `server/pdf.ts` löst heute nur Seitenbilder heraus und parst das PDF dafür selbst (Objekte per Regex, `inflateSync` für
  FlateDecode). Dieselbe Technik reicht für Text: Inhaltsströme der Seiten entpacken und die Textoperatoren auswerten.
- Relevante Operatoren im Inhaltsstrom: `BT`/`ET` (Textblock), `Tf` (Schrift), `Td`, `TD`, `Tm`, `T*` (Position), `Tj`, `TJ`, `'`, `"`
  (Text). In `TJ`-Feldern bedeuten Zahlen unter -200 einen sichtbaren Abstand, also ein Leerzeichen.
- Kodierung: Einfache Schriften (`/Encoding /WinAnsiEncoding`) haben Bytes = Zeichen (latin1 reicht für Umlaute). Eingebettete
  Teilschriften (`/Subtype /Type0`, `/Encoding /Identity-H`) haben 2-Byte-Codes, deren Bedeutung nur im `/ToUnicode`-CMap der Schrift steht
  (`beginbfchar` … `<0003> <0020>` und `beginbfrange` … `<0010> <0012> <0041>`). Die meisten eBon-Erzeuger nutzen Teilschriften.
- Zeilen: Textstücke mit gleicher y-Koordinate (Toleranz 2 Einheiten) bilden eine Zeile, von oben nach unten (y fällt), innerhalb der
  Zeile nach x. Zwischen zwei Stücken mit mehr als einer Zeichenbreite Abstand (Schriftgröße × 0,5) steht ein Leerzeichen,
  ab vier Zeichenbreiten zwei Leerzeichen. Die zwei Leerzeichen braucht 008, um Text und Betrag zu trennen.
- Echte eBons gibt es im Repo noch nicht (SPEC.md Abschnitt 13, „Offen“ 3). Diese Aufgabe testet deshalb mit selbst gebauten PDFs.

## Dateien

- `server/pdf.ts`: neue Funktion `pdfZeilen(daten: Buffer): string[][]`, je Seite ein Feld mit Zeilen. Leer, wenn das PDF keinen Text hat.
  Die vorhandene Objektsuche (`objekte`) wiederverwenden, nicht neu schreiben. Seitenreihenfolge über `/Type /Pages` → `/Kids`,
  Inhalt über `/Contents` (ein Verweis oder ein Feld von Verweisen), Schriften über `/Resources` → `/Font`.
  Den Kopfkommentar der Datei anpassen (eBons liest die Datei jetzt)
- `test/pdf.test.ts` (neu): baut im Test mit einer Hilfsfunktion `pdfBauen(seiten)` kleine gültige PDFs (Objekte, `xref` darf fehlen,
  der Parser braucht sie nicht) und prüft die Fälle unten

## Abnahmekriterien

- [ ] PDF mit Helvetica/WinAnsi, unkomprimiert: `BT /F1 9 Tf 20 700 Td (BIO VOLLMILCH) Tj 140 0 Td (1,19 B) Tj ET` →
      `[["BIO VOLLMILCH  1,19 B"]]` (zwei Leerzeichen wegen des großen Abstands)
- [ ] Derselbe Inhaltsstrom mit `/Filter /FlateDecode` (im Test mit `deflateSync` gepackt) ergibt dasselbe
- [ ] Drei Zeilen mit fallendem y kommen von oben nach unten; zwei Stücke derselben Zeile in umgekehrter Reihenfolge im Strom kommen nach x sortiert
- [ ] `TJ` mit `[(SUM) -50 (ME) -800 (12,34)]` → `SUMME 12,34`
- [ ] Type0-Schrift mit `/ToUnicode`-CMap (bfchar und bfrange) und Hex-Strings `<00100011>` wird richtig übersetzt, auch „ä“, „ß“, „€“
- [ ] Umlaute in WinAnsi (`(K\344se)`, oktal) → „Käse“
- [ ] Zwei Seiten → zwei Felder in Seitenreihenfolge
- [ ] Ein gescanntes PDF aus `example-receipts/` (nur Bild) → `[[]]` oder `[]`, kein Fehler; `pdfSeiten` bleibt unverändert
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Kein `pdfjs-dist` oder andere Bibliothek (Regel: keine neuen Abhängigkeiten).
- Kein Rendern der Seite zu einem Bild, um es dem Bildmodell zu geben: Der Text liegt exakt vor.
- Keine Erkennung von Positionen hier: Das macht 008.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
