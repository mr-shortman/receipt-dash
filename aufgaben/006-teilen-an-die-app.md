# 006 Bilder und PDFs per Teilen-Menü an die App schicken

Status: fertig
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

- [x] `POST /api/teilen` mit zwei JPEGs aus `vlm/testdaten/` → Status 303, `Location: /bons`, danach zwei neue Bons in der Datenbank
- [x] `POST /api/teilen` mit einer Datei mit `type: ""`, aber JPEG-Inhalt, wird angenommen
- [x] `POST /api/teilen` ohne Datei → 303 auf `/erfassen`
- [x] Alle vorhandenen Tests zu `/api/bons/fotos` unverändert grün
- [x] `manifest.webmanifest` ist gültiges JSON und enthält `share_target.action === "/api/teilen"`
- [x] `pnpm typecheck` und `pnpm test` grün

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

Umgesetzt am 20.12.2026 auf `aufgabe/006` (von `origin/develop`). `pnpm typecheck` und `pnpm test` grün (71 Tests, 4 neue).

**Was gemacht wurde**

- `server/api.ts`: Der Rumpf von `POST /bons/fotos` ist jetzt `dateienAufnehmen(dateien, { bonId, offen, einBon })` (PDF je Seite,
  `einBon`-Verkettung, `abschliessen`); der Route-Rumpf liest nur noch die Felder und ruft die Funktion auf, Verhalten unverändert.
  `UploadErgebnis` als Modul-Interface neu definiert. `POST /api/teilen` nimmt Feld `datei` (auch mehrfach), je Datei ein eigener
  Bon (`einBon` aus, `quelle: "upload"` über dieselbe Funktion), `303` auf `/bons`; ohne Datei `303` auf `/erfassen`.
- `public/manifest.webmanifest`: `share_target` wie in der Aufgabe (`action: "/api/teilen"`, POST, multipart, Feld `datei`).
- `public/sw.js`: nur `CACHE` auf `receipt-dash-v3`.
- `web/ansichten/Bons.tsx`: `fehler` aus der Adresse wird als `meldung kritisch` (wie die vorhandene `meldung`, mit Warnungs-Symbol)
  oben angezeigt; der Knopf „Ausblenden“ entfernt den Parameter per `setzen({ fehler: null })`. `fehler` zählt nicht als Filter-Chip.
- `test/api.test.ts`: vier neue Fälle — zwei JPEGs → 303 `/bons` und zwei Bons in der Warteschlange; Datei mit `type: ""` und
  JPEG-Inhalt wird angenommen; PDF ohne Seitenbild → 303 `/bons?fehler=…`; ohne Datei → 303 `/erfassen`.

**Entscheidungen**

- `/api/teilen` fängt alle Fehler und leitet mit der Meldung weiter (JSON-500 nach dem Teilen wäre für den Nutzer sinnlos);
  unerwartete Fehler werden per `console.error` festgehalten, wie im `onError`-Handler.
- `fehler` steht in der Adresse auch bei der `/api/bons`-Abfrage der Ansicht dran; die API ignoriert unbekannte Parameter.

**Abnahmekriterien**

- [x] `POST /api/teilen` mit zwei JPEGs → 303, `Location: /bons`, zwei neue Bons (Test)
- [x] Datei mit `type: ""`, aber JPEG-Inhalt, wird angenommen (Test)
- [x] ohne Datei → 303 auf `/erfassen` (Test)
- [x] vorhandene Tests zu `/api/bons/fotos` unverändert grün
- [x] `manifest.webmanifest` gültiges JSON, `share_target.action === "/api/teilen"` (Prüfbefehl ausgeführt)
- [x] `pnpm typecheck` und `pnpm test` grün

## Prüfung

### Runde 1 (Claude, 2026-12-19)
Prüfbefehle: typecheck grün, test 71 bestanden, Manifest gültig (`share_target.action` = `/api/teilen`)
- Keine Befunde. `dateienAufnehmen` ausgelagert statt kopiert, `/api/bons/fotos` unverändert, Tests zu `/api/bons/fotos` nicht geändert.
