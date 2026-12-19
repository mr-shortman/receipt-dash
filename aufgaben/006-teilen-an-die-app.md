# 006 Bilder und PDFs per Teilen-Menü an die App schicken

Status: offen
Hängt ab von: –

## Ziel

Die installierte PWA erscheint unter Android im Teilen-Menü. Geteilte Bilder und PDFs landen wie beim Upload „Aus der Galerie“ als je
ein Bon in der Warteschlange, danach öffnet sich die Bonliste (SPEC.md Abschnitt 16, A3).

## Hintergrund

- Web Share Target: Eintrag `share_target` im Manifest. Chrome und Edge unter Android unterstützen es für installierte PWAs, Safari
  unter iOS nicht. Ein Hinweis in der App ist nicht nötig.
- Mit `"method": "POST"` und `"enctype": "multipart/form-data"` schickt der Browser ein normales Formular an `action`. Der Server
  kann es direkt annehmen und mit `303` auf `/bons` weiterleiten. Der Service Worker muss dafür nichts tun: `public/sw.js` lässt
  Anfragen an `/api/` und alle POST-Anfragen schon heute durch.
- `POST /api/bons/fotos` in `server/api.ts` enthält schon die ganze Logik (PDF je Seite, Duplikate). Sie wird in eine Funktion
  ausgelagert und von beiden Wegen benutzt, damit sie nicht doppelt existiert.
- Android schickt Dateien teils mit leerem oder falschem MIME-Typ. Erkannt wird am Inhalt (`istPdf`, sonst Bild), nicht am Typ.

## Dateien

- `public/manifest.webmanifest`: `share_target` mit `action: "/api/teilen"`, `method: "POST"`, `enctype: "multipart/form-data"`,
  `params.files: [{ name: "datei", accept: ["image/*", "application/pdf", ".heic", ".pdf"] }]`
- `server/api.ts`:
  - Funktion `dateienAufnehmen(dateien: File[], optionen: { bonId?, offen, einBon }): Promise<UploadErgebnis[]>` aus dem Rumpf
    von `POST /bons/fotos` herauslösen; `POST /bons/fotos` ruft sie auf, Verhalten unverändert
  - `POST /api/teilen`: nimmt Feld `datei` (auch mehrfach), jede Datei ein eigener Bon (`einBon` aus), `quelle` wie beim Upload.
    Antwort `303` mit `Location: /bons`. Ohne Datei `303` auf `/erfassen`. Fehler (z. B. PDF ohne Bild) → `303` auf
    `/bons?fehler=<Text, URL-kodiert>`
- `web/ansichten/Bons.tsx`: steht `fehler` in der Adresse, eine Meldung oben anzeigen (Stil wie die vorhandene `meldung`) mit Knopf
  zum Ausblenden, der den Parameter entfernt
- `public/sw.js`: nur `CACHE` auf `receipt-dash-v3` erhöhen, damit das neue Manifest geladen wird
- `test/api.test.ts`: neue Fälle im vorhandenen Stil (`app.request`, `FormData`)

## Abnahmekriterien

- [ ] `POST /api/teilen` mit zwei JPEGs aus `vlm/testdaten/` → Status 303, `Location: /bons`, danach zwei neue Bons in der Datenbank
- [ ] `POST /api/teilen` mit einer Datei mit `type: ""`, aber JPEG-Inhalt, wird angenommen
- [ ] `POST /api/teilen` ohne Datei → 303 auf `/erfassen`
- [ ] Alle vorhandenen Tests zu `/api/bons/fotos` unverändert grün
- [ ] `manifest.webmanifest` ist gültiges JSON und enthält `share_target.action === "/api/teilen"`
- [ ] `pnpm typecheck` und `pnpm test` grün

## Prüfbefehle

```sh
pnpm typecheck
pnpm test
node -e 'JSON.parse(require("fs").readFileSync("public/manifest.webmanifest","utf8")).share_target.action'
```

## Nicht tun

- Keinen eigenen Fetch-Handler im Service Worker für das Teilen: Der Server nimmt das Formular direkt an.
- Die Upload-Logik nicht kopieren, sondern auslagern.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
