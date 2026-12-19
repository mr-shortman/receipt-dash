# 010 eBons in der Oberfläche anzeigen

Status: offen
Hängt ab von: 009

## Ziel

Bonliste, Bondetail und Prüfliste zeigen eBons ohne kaputte Bilder: In der Liste ein Symbol statt des Vorschaubilds, im Detail die
Textzeilen des eBons statt des Fotos, mit einem Link „PDF öffnen“ (SPEC.md Abschnitt 16, B4).

## Hintergrund

- Nach 009 hat ein eBon ein `bon_foto` mit Endung `.pdf`. `/api/fotos/:id` liefert dann die PDF, `/vorschau`, `/bon` und `/ausschnitt`
  liefern 404.
- `GET /api/bons/:id` gibt je Foto `roh` zurück, bei eBons `{ ebon: { zeilen } }`.
- Die Liste (`web/ansichten/Bons.tsx`) zeigt `foto_id` als Vorschaubild, das Detail (`web/ansichten/Bondetail.tsx`, um Zeile 156) Fotos
  mit Link aufs Original und Knöpfe „Foto hinzufügen“, „Trennen“, „Verbinden“. Die Prüfliste (`web/ansichten/Pruefen.tsx`,
  `web/zuordnung.tsx`) zeigt einen Ausschnitt des Fotos zur Zeile.

## Dateien

- `server/api.ts`: In `GET /bons` je Bon das Feld `ebon` (1, wenn das erste Foto auf `.pdf` endet), in `GET /bons/:id` je Foto `ebon: true/false`,
  in `GET /pruefen` je Eintrag `ebon`
- `web/ansichten/Bons.tsx`: bei `ebon` statt `<img>` ein Platzhalter mit Dokument-Symbol (vorhandenes `Icon`, z. B. `bons`) und Aufschrift „eBon“
- `web/ansichten/Bondetail.tsx`: bei einem eBon statt Fotos ein Kasten mit den Zeilen in Monospace (`<pre>`, scrollbar, gleiche Höhe wie
  das Foto) und Link „PDF öffnen“ auf `/api/fotos/<id>` (`target="_blank"`). „Foto hinzufügen“ und „Trennen“ bei eBons ausblenden.
  „Vom Modell neu lesen“ bei eBons ausblenden (es gibt kein Modell dafür), „Neu auswerten“ bleibt
- `web/zuordnung.tsx` bzw. `web/ansichten/Pruefen.tsx`: bei eBons statt des Bildausschnitts die Zeile des Bons als Text
  (die Position hat `rohtext`)

## Abnahmekriterien

- [ ] Mit `pnpm dev` und einem hochgeladenen eBon (`example-receipts/ebon/…`): Liste ohne kaputtes Bild, Detail zeigt die Zeilen und
      „PDF öffnen“ öffnet die PDF; im Bericht als Beschreibung oder Screenshot-Pfad festhalten
- [ ] Ein Foto-Bon sieht in Liste, Detail und Prüfliste genauso aus wie vorher
- [ ] Bei eBons fehlen „Foto hinzufügen“, „Trennen“ und „Vom Modell neu lesen“
- [ ] `test/api.test.ts`: `GET /api/bons` liefert `ebon: 1` für einen eBon und `ebon: 0` für einen Foto-Bon
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
```

## Nicht tun

- Kein PDF-Viewer in der Seite (kein `<iframe>`, keine Bibliothek): Der Browser öffnet die PDF selbst.
- Keine neue Ansicht oder Route.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
