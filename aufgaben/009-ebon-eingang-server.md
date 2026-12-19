# 009 eBons annehmen, speichern und lesen (Server)

Status: offen
Hängt ab von: 008

## Ziel

Ein eBon-PDF, das hochgeladen, geteilt oder in den Eingangsordner gelegt wird, wird ein Bon. Gelesen wird er in der Warteschlange
mit `ebonErkennen`, auch wenn das Bildmodell nicht läuft. Der Hinweis „eBons liest receipt-dash noch nicht“ entfällt (SPEC.md Abschnitt 16, B4).

## Hintergrund

- Heute: `POST /api/bons/fotos` in `server/api.ts` lehnt ein PDF ohne Seitenbild mit 400 ab, `server/ordner.ts` legt dafür einen
  Hinweis an (`pdfMelden`) und lässt die Datei liegen.
- Speichern: Ein eBon hat kein Foto. Er bekommt trotzdem eine Zeile in `bon_foto`, damit Doppelte (Prüfsumme), Löschen und Sicherung
  wie bisher funktionieren: `datei` = `JJJJ/MM/<bon>-1-<zufall>.pdf` (die PDF unverändert), `breite`/`hoehe` = NULL, `rohantwort` =
  `JSON.stringify({ ebon: { zeilen } })`. Ein eBon ist immer genau ein Bon mit genau einem „Foto“.
- Erkennen ist ein eBon an der Endung `.pdf` von `bon_foto.datei`.
- Alle Stellen, die `rohantwort` als `FotoRoh` lesen, müssen eBons auslassen oder erkennen: `grep -rn rohantwort server eval`.
- Die Produktzuordnung (`offeneZuordnen`) braucht das Modell. Läuft es nicht, bleibt sie offen wie bei Fotos, die aus gespeicherten
  Rohantworten neu ausgewertet werden.

## Dateien

- `server/bons.ts`: neue Methode `ebonAufnehmen(pdf: Buffer, zeilen: string[], optionen: { quelle: "upload" | "ordner"; dateiname?: string })`
  nach dem Vorbild von `fotoAufnehmen` (Prüfsumme, Duplikat-Hinweis, Status `warteschlange`, `wecken()`). Kein neues Feld am Bon:
  Ob es ein eBon ist, zeigt die Endung der Datei
- `server/warteschlange.ts`: in `lesen()` vor der Fotoerkennung: ist das einzige Foto ein eBon, `ebonErkennen(zeilen, …)` aufrufen,
  `ergebnisSpeichern(bonId, ergebnis, "ebon")`, Zuordnung nur wenn das Modell erreichbar ist. Kein `ModellNichtErreichbar` für eBons
- `server/api.ts`: im Upload (bzw. in `dateienAufnehmen` aus 006, falls schon gemergt): PDF ohne Seitenbild → `pdfZeilen`; mit Text →
  `ebonAufnehmen`, ohne Text weiter 400 mit „PDF ohne Bild und ohne Text“. `/fotos/:id` liefert bei `.pdf` die Datei mit
  `Content-Type: application/pdf`; `/fotos/:id/vorschau`, `/bon`, `/ausschnitt` antworten bei `.pdf` mit 404
- `server/ordner.ts`: PDF ohne Seitenbild, aber mit Text → `ebonAufnehmen` und verschieben wie ein Bild. `pdfMelden` nur noch für PDFs
  ohne Bild und ohne Text, Text des Hinweises anpassen
- `test/api.test.ts`, `test/ordner.test.ts`: Fälle unten. Ein eBon-PDF für die Tests mit der Hilfsfunktion `pdfBauen` aus `test/pdf.test.ts`
  (dafür in eine gemeinsame Datei `test/pdf-bauen.ts` verschieben)

## Abnahmekriterien

- [ ] Upload eines eBon-PDFs → 200, ein Bon mit Status `warteschlange`, ein `bon_foto` mit Endung `.pdf` und `rohantwort.ebon.zeilen`
- [ ] Derselbe eBon zweimal → beim zweiten Mal Status `duplikat` und Hinweis, wie bei Fotos
- [ ] Warteschlange mit nicht erreichbarem Testmodell liest den eBon trotzdem: Status danach `fertig` (oder `pruefen`), Positionen gespeichert
- [ ] `GET /api/fotos/<id>` eines eBons → `application/pdf`; `/vorschau` → 404
- [ ] Eingangsordner: eBon-PDF wird übernommen und nach `verarbeitet/` verschoben, kein Hinweis `pdf`
- [ ] PDF ohne Bild und ohne Text: Upload 400, Ordner legt weiter einen Hinweis an
- [ ] „Neu auswerten“ eines eBons (`POST /api/bons/:id/neu-lesen`) läuft ohne Fehler
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
grep -rn rohantwort server eval
```

## Nicht tun

- Keine neue Tabelle für eBons. `bon_foto` mit der PDF reicht.
- Die PDF nicht in ein Bild umwandeln.
- Keine Oberfläche: Das macht 010.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
