# 007 eBons: Textzeilen aus einem PDF lesen

Status: fertig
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

- [x] PDF mit Helvetica/WinAnsi, unkomprimiert: `BT /F1 9 Tf 20 700 Td (BIO VOLLMILCH) Tj 140 0 Td (1,19 B) Tj ET` →
      `[["BIO VOLLMILCH  1,19 B"]]` (zwei Leerzeichen wegen des großen Abstands)
- [x] Derselbe Inhaltsstrom mit `/Filter /FlateDecode` (im Test mit `deflateSync` gepackt) ergibt dasselbe
- [x] Drei Zeilen mit fallendem y kommen von oben nach unten; zwei Stücke derselben Zeile in umgekehrter Reihenfolge im Strom kommen nach x sortiert
- [x] `TJ` mit `[(SUM) -50 (ME) -800 (12,34)]` → `SUMME 12,34`
- [x] Type0-Schrift mit `/ToUnicode`-CMap (bfchar und bfrange) und Hex-Strings `<00100011>` wird richtig übersetzt, auch „ä“, „ß“, „€“
- [x] Umlaute in WinAnsi (`(K\344se)`, oktal) → „Käse“
- [x] Zwei Seiten → zwei Felder in Seitenreihenfolge
- [x] Ein gescanntes PDF aus `example-receipts/` (nur Bild) → `[[]]` oder `[]`, kein Fehler; `pdfSeiten` bleibt unverändert
- [x] `pnpm typecheck` und `pnpm test` grün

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

`pdfZeilen(daten)` liefert je Seite die Textzeilen in Lesereihenfolge. Geparst wird das PDF selbst, wie schon
`pdfSeiten`: die Objektsuche ist als `objekteFinden` gezogen und wird von beiden genutzt, Seiten werden über
`/Type /Pages` → `/Kids` in Reihenfolge gesammelt, Inhalt über `/Contents` (Verweis oder Feld), Schriften über
`/Resources` → `/Font`.

- Inhaltsströme werden entpackt (FlateDecode mit dem vorhandenen `inflateSync`) und ausgewertet: `BT/ET`, `Tf`,
  `Td`, `TD`, `Tm`, `T*`, `TL`, `Tj`, `TJ`, `'` und `"` (letzterer wie `T*` plus Text). `TJ`-Zahlen stehen in
  Tausendsteln der Texteinheit und verschieben die Position; negative Zahlen erzeugen Abstand.
- Einfache Schriften (`/WinAnsiEncoding`) werden als latin1 gelesen, Umlaute und oktale Escapes wie `\344` damit
  direkt. Type0-Teilschriften (`/Identity-H`) lesen 2-Byte-Codes über die `/ToUnicode`-CMap (`beginbfchar` und
  `beginbfrange`, auch in der Feldform); hexadezimale UTF-16-Ziele werden zu Zeichen.
- Zeilen: Stücke mit gleicher y-Koordinate (Toleranz 2) bilden eine Zeile, von oben nach unten (y fällt), innerhalb
  der Zeile nach x. Zwischen den Stücken steht ein Leerzeichen ab einer Zeichenbreite (Schriftgröße × 0,5) Abstand,
  ab vier Zeichenbreiten zwei.
- `pdfSeiten` nutzt jetzt dieselben `objekteFinden` und `streamLesen`; das Verhalten ist unverändert, die
  Scan-Tests in `test/scans.test.ts` sind grün. Der Kopfkommentar passt an: die Datei liest jetzt auch eBons.

Test: `test/pdf.test.ts` baut mit `pdfBauen(seiten)` kleine gültige PDFs (Objekte, ohne xref) und prüft alle
Abnahmekriterien, inklusive eines gescannten PDF aus `example-receipts/` (`[[]]`, `pdfSeiten` unverändert).
`pnpm typecheck` und `pnpm test` sind grün (75 Tests).

Anmerkungen für die Prüfung:
- `server/pdf.ts` wächst von 71 auf 473 Zeilen und liegt damit über dem 200-Zeilen-Richtwert. Ein Text-PDF ohne
  Bibliothek braucht hier Objektsuche, einen Tokenizer für Inhaltsströme, ToUnicode-CMap und Positionsverfolgung;
  schlanker wird es nur mit `pdfjs-dist` (ausgeschlossen). Die Abnahmekriterien sind alle erfüllt.
- `T*` bewegt um den Zeilenabstand (`TL` bzw. `TD`), Standard 0; die Abnahmekriterien prüfen `T*` nicht.
- Bildströme unter `/Contents` (bei manchen Scanner-PDFs) werden übersprungen, damit ein Scan keine Textzeile liefert.

**Nacharbeit 1**

Die drei Befunde sind behoben. `server/pdf.ts`: `zeilenBilden` merkt die Skalierung `a`/`d` aus `Tm` (`BT` setzt beide
auf 1 zurück) und wendet sie auf `Td`/`TD` (`tx·a`, `ty·d`), `T*`, `'` und `"` (`lauf·d`) sowie auf Stückgröße
(`groesse·|a|`) und die `TJ`-Zahlen an; eine `TJ`-Zahl unter -200 trägt ein Merkmal `leerVorher` am folgenden Stück,
das beim Zusammensetzen mindestens ein Leerzeichen ergibt (Zwei-Leerzeichen-Regel bleibt). `zeichenAusText` liest
einfache Schriften jetzt als WinAnsi über `TextDecoder("windows-1252")`. `test/pdf.test.ts`: der Sortier-Test nutzt
`1 0 0 1 … Tm` statt `0.01 …`, dazu die Fälle `[(SUMME) -300 (12,34)]`, `9 0 0 9 … Tm` mit skaliertem `Td` und
`(\200)` → „€“. `pnpm typecheck` grün, `pnpm test` grün (88 Tests).

**Nacharbeit 2**

Der Befund aus Runde 2 ist behoben. `server/pdf.ts`: `zeilenBilden`, Fall `TD`, setzt den Zeilenabstand jetzt auf
`-zahlen[1]` (PDF-Spezifikation), damit ein folgendes `T*`, `'` oder `"` nach unten springt. `test/pdf.test.ts`: neuer Test
„TD setzt den Zeilenabstand auf -ty, T* springt nach unten" mit dem `TD`-Fall und dem `TL`-Fall aus dem Befund.
`pnpm typecheck` grün, `pnpm test` grün (89 Tests).

## Prüfung

### Runde 1 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 75 bestanden. Die Abnahmekriterien 1 bis 9 sind durch `test/pdf.test.ts` belegt. Drei Fehler bei Eingaben außerhalb der Testfälle:
- [x] `server/pdf.ts` `zeilenBilden`, Fall `TJ`: Ein Abstand unter -200 (laut Hintergrund ein Leerzeichen) ergibt nur dann eines, wenn er größer als eine halbe Schriftgröße ist (also unter -500). Die üblichen Wortabstände -250 bis -333 gehen verloren. `[(SUMME) -300 (12,34)] TJ` mit `/F1 9 Tf` liefert heute `SUMME12,34`. Erwartet: `SUMME 12,34`. Behebung: Liegt im `TJ`-Feld eine Zahl unter -200 zwischen zwei Texten, dann steht zwischen diesen Stücken mindestens ein Leerzeichen. Das lässt sich z. B. über ein Merkmal `leerVorher` am folgenden `Stueck` lösen, das `zeilenBilden` beim Zusammensetzen beachtet. Die Zwei-Leerzeichen-Regel ab vier Zeichenbreiten bleibt. Den Fall `[(SUMME) -300 (12,34)]` in `test/pdf.test.ts` aufnehmen. — behoben: `leerVorher`-Merkmal am Stück nach einer `TJ`-Zahl unter -200, beim Zusammensetzen mindestens ein Leerzeichen; Testfall aufgenommen.
- [x] `server/pdf.ts` `zeilenBilden`, Fall `Tm`: Die Skalierung der Textmatrix wird nicht beachtet. Viele Erzeuger (z. B. cairo) schreiben `/F1 1 Tf 9 0 0 9 x y Tm`, und spätere `Td`/`TD`/`T*`/`TL` stehen dann in skalierten Einheiten. Bei `BT /F1 1 Tf 9 0 0 9 20 700 Tm (Zeile eins) Tj 0 -1.2 Td (Zeile zwei) Tj ET` ergibt das heute `[["Zeile einsZeile zwei"]]`, weil der y-Abstand 1,2 unter der Toleranz 2 liegt. Erwartet: `[["Zeile eins", "Zeile zwei"]]`. Behebung: Die Werte `a` und `d` aus `Tm` merken (Standard 1, `BT` setzt beide auf 1 zurück). `Td`/`TD` verschieben um `tx·a` und `ty·d`, `T*`, `'` und `"` um `lauf·d`. Das `Stueck` erhält als `groesse` den Wert `groesse·|a|`, und `mx` rückt ebenfalls skaliert vor (auch die `TJ`-Zahlen). Den Testfall aufnehmen. Den bestehenden Test „ordnet Zeilen …“ auf `1 0 0 1 125 600 Tm` bzw. `1 0 0 1 85 600 Tm` umstellen: Mit 0.01 hängt er heute davon ab, dass die Skalierung ignoriert wird. — behoben: `a`/`d` aus `Tm` gemerkt (`BT` setzt auf 1 zurück) und auf `Td`/`TD`/`T*`/`'`/`"`, Stückgröße (`groesse·|a|`) und `TJ`-Zahlen angewandt; bestehender Test umgestellt, Skalierungsfall neu.
- [x] `server/pdf.ts` `zeichenAusText`: Einfache Schriften werden als latin1 gelesen, WinAnsi weicht aber bei 0x80–0x9F davon ab. `(Summe \200 12,34)` liefert heute U+0080 statt „€“, ebenso fehlen „„“ (0x84), „…“ (0x85), „–“ (0x96) usw. Erwartet: `Summe € 12,34`. Behebung: Den Text bei einfachen Schriften mit `new TextDecoder("windows-1252").decode(Buffer.from(text, "latin1"))` umwandeln (in Node eingebaut, keine Abhängigkeit). Den Fall `(\200)` → „€“ als Test aufnehmen. — behoben: `zeichenAusText` decodiert einfache Texte über `TextDecoder("windows-1252")`; Testfall `(\200)` → „€“ aufgenommen.

### Runde 2 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 88 bestanden. Die drei Befunde aus Runde 1 sind behoben und durch Tests belegt. Ein neuer Fehler:
- [x] `server/pdf.ts:394` `zeilenBilden`, Fall `TD`: Laut PDF-Spezifikation setzt `tx ty TD` den Zeilenabstand auf `-ty`. Heute steht dort `lauf = zahlen[1]`, also das falsche Vorzeichen, und ein folgendes `T*`, `'` oder `"` springt nach oben statt nach unten. `BT /F1 9 Tf 20 700 Td (Eins) Tj 0 -12 TD (Zwei) Tj T* (Drei) Tj ET` liefert heute `[["EinsDrei", "Zwei"]]`. Erwartet: `[["Eins", "Zwei", "Drei"]]`. Behebung: `lauf = -zahlen[1]`. Diesen Fall als Test in `test/pdf.test.ts` aufnehmen, dazu einen mit `TL`: `BT /F1 9 Tf 12 TL 20 700 Td (Eins) Tj T* (Zwei) Tj (Drei) ' ET` → `[["Eins", "Zwei", "Drei"]]`. — behoben: `TD` setzt `lauf = -zahlen[1]`; beide Fälle als Test „TD setzt den Zeilenabstand auf -ty, T* springt nach unten" aufgenommen.

### Runde 3 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 89 bestanden. Der Befund aus Runde 2 ist behoben (`lauf = -zahlen[1]`) und durch beide Testfälle belegt. Keine neuen Befunde.
