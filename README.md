# receipt-dash

Kassenbons fotografieren, von einem lokalen Modell lesen lassen und auswerten: wofür das Geld ausgegeben wird, welcher Markt bei
welchem Produkt günstiger ist und wie sich die Preise der eigenen Einkäufe entwickeln. Kein Bild und keine Zeile verlässt den
Server. Hintergründe stehen in [SPEC.md](SPEC.md).

## Einrichten mit Docker

Ein Befehl richtet alles ein: Backend, Erkennungsmodell und Oberfläche laufen danach in Docker-Containern.

```sh
./setup.sh --nur-pruefen   # zeigt erkannte Hardware und Profil, ändert nichts
./setup.sh                 # einrichten und starten
```

Voraussetzungen: Docker mit Compose v2, NVIDIA-Treiber (CUDA 12.4 oder neuer, unter Debian 13 also das Paket `nvidia-driver`) und
das NVIDIA Container Toolkit. Fehlt etwas, nennt `setup.sh` die Befehle dafür. Das Setup

1. prüft Docker, Treiber und Toolkit,
2. erkennt GPU, CPU und RAM und wählt das Modellprofil (SPEC.md Abschnitt 9),
3. schreibt `.env` (nur fehlende Einträge, eigene Werte bleiben),
4. lädt die Modelle von Hugging Face nach `modelle/` und prüft sie gegen [modelle.sha256](modelle.sha256),
5. baut die Images und startet die Container,
6. liest den synthetischen Testbon und misst dabei die VRAM-Spitze (`--eval`: ganzes Goldset),
7. macht die App per `tailscale serve` im Tailnet per HTTPS erreichbar (nötig für die PWA).

| Container | Inhalt |
|---|---|
| `app` | API, Warteschlange, Ordnerüberwachung und die gebaute Oberfläche in einem Node-Prozess ([docker/app.Dockerfile](docker/app.Dockerfile)). Daten in `daten/` |
| `vlm` | llama-server mit Qwen3-VL-2B ([docker/vlm.Dockerfile](docker/vlm.Dockerfile)): llama.cpp auf dem gemessenen Stand, CUDA 12.4, alle CPU-Varianten |
| `eval` | Bei Bedarf: `docker compose run --rm eval` misst das Goldset |

**Bons scannen:** Den Scanner als PDF in einen Ordner speichern lassen (z. B. per SMB-Freigabe) und diesen Ordner als
`EINGANG_ORDNER` in `.env` eintragen. Jede PDF-Seite wird ein Bon. Fotos und PDFs lassen sich auch in der App unter
„Aus der Galerie“ hochladen.

Danach genügt `docker compose up -d`. `docker compose stop vlm` gibt die GPU frei, der Dienst bleibt dann auch nach einem Neustart aus,
bis `docker compose start vlm`. Ohne laufendes Modell nimmt die App Bons an und liest sie, sobald es wieder läuft.

Das Modell-Image baut llama.cpp mit CUDA. Auf dem Zielserver (4 Kerne) dauert das beim ersten Mal schätzungsweise 15 bis 30 Minuten.
Schneller: auf einem starken Rechner mit `CUDA_ARCHS="61-real"` bauen und übertragen:
`docker save receipt-dash-vlm receipt-dash-app | ssh server docker load`.

### Zielserver simulieren

```sh
./setup.sh --simulieren --eval
```

bildet auf einem stärkeren Rechner den Zielserver nach (i7-3770K, 16 GB, GTX 1060 3 GB): eigene `.env.sim`, Daten in `daten-sim/`,
App auf Port 5191. Ein Ballast-Container belegt die GPU, bis nur noch 2900 MiB frei sind, llama.cpp nimmt die CPU-Variante `ivybridge`
(AVX ohne AVX2), und CPU und RAM sind begrenzt ([compose.sim.yaml](compose.sim.yaml)). Was das aussagt und was nicht, steht in
SPEC.md Abschnitt 14. Aufräumen: `docker compose --env-file .env.sim down`.

## Entwickeln ohne Docker

Voraussetzungen: Node ab 22.18, pnpm und llama.cpp mit Qwen3-VL-2B (SPEC.md Abschnitt 9).

```sh
pnpm install
vlm/start-vlm.sh        # Modell auf Port 8091, in einem eigenen Terminal (oder: docker compose up -d vlm)
pnpm dev                # App mit Vite: http://localhost:5190
```

Betrieb ohne Vite:

```sh
pnpm build && pnpm start
```

Einstellungen stehen in `.env` (Vorlage: [.env.example](.env.example)), alle sind optional. Ohne laufendes Modell nimmt die App
Bons an und liest sie, sobald das Modell erreichbar ist.

| Befehl | Zweck |
|---|---|
| `pnpm test` | Tests für Umrechnen, Regeln, Prüfen, Zusammenführen, Geld, Preisindex (ohne Modell) |
| `pnpm typecheck` | TypeScript prüfen |
| `pnpm eval` | Erkennung am Goldset messen, braucht das laufende Modell (siehe unten) |

## Demo-Daten

Ohne eigene Bons bleiben „Märkte“ und „Preise & Inflation“ leer. `pnpm demo` legt einen frischen Ordner `demo/` an und füllt
ihn mit einem Jahr plausibler Einkäufe: sechs Ketten (Rewe, Aldi Süd, Edeka, dm, Aral, Bäckerei), Vergleichsprodukte über
mehrere Ketten, Angebote mit Rabatten, Pfandzeilen und Ware nach Gewicht, dazu Preise, die über das Jahr steigen. Jeder Bon
läuft durch die echte Erkennungskette und ist sofort „fertig“. Die Zahlen sind deterministisch (`--seed`), die Dauer
einstellbar (`--monate`), `--neu` legt den Ordner neu an. `daten/` bleibt unberührt.

```sh
pnpm demo                       # demo/ neu anlegen (12 Monate zurück plus aktueller Monat)
DATEN=demo PORT=5191 pnpm dev   # App mit den Demo-Daten: http://localhost:5191
```

## Aufbau

Ein Node-Prozess (Hono) für API, Warteschlange und Ordnerüberwachung, SQLite in einer Datei (`node:sqlite`), Fotos unter
`daten/bons/JJJJ/MM/`. Die Oberfläche ist Vite + React, die Diagramme kommen von Recharts und werden erst bei Bedarf geladen.

| Pfad | Inhalt |
|---|---|
| `server/erkennung/` | Abschnitt 4: Modellaufruf (`modell.ts`), Umrechnen und Regeln (`umrechnen.ts`, `regeln.ts`), Prüfen (`pruefen.ts`), Abschnitte und Fotos zusammenführen (`zusammenfuehren.ts`), Ablauf mit zweitem Versuch (`ablauf.ts`) |
| `server/bilder.ts` | Drehen, Verkleinern, Metadaten entfernen, HEIC, Bon freistellen, Abschnitte |
| `server/zuordnung.ts`, `server/kategorien.ts` | Abschnitt 5: Bonzeilen Artikeln und Vergleichsprodukten zuordnen, Warenverzeichnis und Stichwörter |
| `server/auswertung.ts` | Abschnitte 6 bis 8: Ausgaben, Steuer, Pfand, Monat, Zusammenfassung, Märkte, Produkt, Laspeyres-Index |
| `server/bons.ts` | Bons anlegen, Ergebnis speichern, Märkte zuordnen, Doppelte und Zusammengehörige erkennen |
| `server/warteschlange.ts`, `server/ordner.ts` | Erkennung nacheinander im Hintergrund, Eingangsordner |
| `web/` | Oberfläche: Monat, Zusammenfassung, Märkte, Produkt, Preise & Inflation, Bons, Bondetail, Prüfen, Erfassen, Einstellungen |
| `server/pdf.ts` | Seitenbilder aus gescannten PDFs |
| `server/erkennung/abgleich.ts` | Zeilen aus mehreren Lesungen abgleichen, bis Summe und MwSt stimmen (SPEC.md Abschnitt 15) |
| `eval/eval.ts` | Kennzahlen aus SPEC.md Abschnitt 11, Ergebnisse unter `eval/ergebnisse/` |
| `setup.sh`, `compose.yaml`, `compose.sim.yaml`, `docker/` | Einrichtung und Betrieb in Docker, Simulation des Zielservers |
| `deploy/` | Alternative ohne Docker: systemd-Dienste |

Jede Rohantwort des Modells wird je Foto gespeichert. „Neu auswerten“ (Bondetail oder Einstellungen) rechnet alle Bons mit dem
aktuellen Code neu, ohne das Modell. „Vom Modell neu lesen“ fragt es erneut. Bestätigte Zuordnungen bleiben dabei erhalten,
weil sie an Kette und Bonzeile hängen, nicht am Bon.

## Goldset und Eval

Unter `vlm/testdaten/` und `example-receipts/` liegt je Bon das Bild oder PDF (bei mehreren Fotos `name-1.jpg`, `name-2.jpg` …)
und daneben `name.soll.json`. Das sind zwei Edeka-Handyfotos, ein synthetischer Testbon und 16 gescannte PDFs. `pnpm eval` liest
alle und misst Summe, Positionen, MwSt-Tabelle, Zeichenfehlerrate, Datum, Markt, Zeit und VRAM-Spitze.

Der Knopf „Ins Goldset“ im Bondetail (nur bei Status „fertig“) schreibt einen geprüften Bon als `name.soll.json` und seine Fotos in den Goldset-Ordner (Standard `daten/goldset`, per `GOLDSET` setzbar); gemessen wird mit `pnpm eval --ordner daten/goldset`.

| Befehl | Zweck |
|---|---|
| `pnpm eval` | Alle Bons mit dem Modell lesen, Ergebnis unter `eval/ergebnisse/` |
| `pnpm eval --nur 000170` | Nur Bons, deren Name das enthält |
| `pnpm eval --roh ordner` | Zusätzlich jede Rohantwort des Modells je Bon ablegen |
| `pnpm eval --aus ordner` | Abgelegte Rohantworten ohne Modell neu auswerten (unter einer Sekunde), zum Arbeiten an Regeln |
| `docker compose run --rm eval` | Dasselbe im Container gegen den `vlm`-Container |

Stand 19.12.2026 (RTX 3060, 2b-q8-cpuproj, 19 Bons): 16 von 19 Bons ohne Prüfung richtig (84 %), 98,6 % der Positionsbeträge, Datum bei allen, im Schnitt 76 s je Bon (`eval/ergebnisse/2026-12-19T16-00-56.json`). Einzelheiten in SPEC.md Abschnitt 15.

## Betrieb auf diesem PC (Tailscale)

Die App läuft als Benutzerdienst und ist nur im Tailnet erreichbar, per HTTPS (nötig für die PWA):
**https://cachylinus.tail6865a7.ts.net:8443**

| Teil | Wie |
|---|---|
| App | `~/.config/systemd/user/receipt-dash.service`, startet mit dem Rechner, lauscht nur auf `127.0.0.1:5190`. Daten in `daten/` |
| Tailnet | `sudo tailscale serve --bg --https=8443 http://127.0.0.1:5190`, abschalten mit `sudo tailscale serve --https=8443 off` |
| Modell | `~/.config/systemd/user/receipt-dash-vlm.service`, startet nicht von selbst (die 3060 wird auch für Qwen4 gebraucht): `systemctl --user start receipt-dash-vlm` bzw. `stop` |

Nach Änderungen am Code: `pnpm build && systemctl --user restart receipt-dash`. Ohne Modell nimmt die App Bons an und liest sie,
sobald das Modell läuft.

## Einrichtung auf dem Server

1. Docker, NVIDIA-Treiber, Container Toolkit und Tailscale installieren (`./setup.sh --nur-pruefen` sagt, was fehlt).
2. Repo klonen, `./setup.sh --eval` ausführen. Das misst am Ende Zeit und VRAM-Spitze auf der 1060. Ziel: Spitze unter 2600 MiB.
3. Im Browser des Handys die Tailscale-Adresse öffnen und „Zum Startbildschirm hinzufügen“: Die App ist eine PWA.

**Ohne Docker** (Alternative): llama.cpp für die GTX 1060 bauen (CUDA 12.x mit `-DCMAKE_CUDA_ARCHITECTURES=61` oder Vulkan, dabei
`-DGGML_NATIVE=OFF`, weil der i7-3770K kein AVX2 kann), Repo nach `/opt/receipt-dash`, `pnpm install && pnpm build`, `.env` anlegen,
die Dienste in [deploy/](deploy/) anpassen und aktivieren.

Sicherung: der Ordner `daten/` (Datenbank und Fotos). Die App hat keinen Login und gehört nur ins LAN oder VPN.

## Sicherung und Wiederherstellung

`daten/` ist der einzige Wert: `receipt-dash.sqlite` und die Fotos unter `bons/JJJJ/MM/`. `pnpm sicherung --ziel <Ordner>`
(Quelle per `--daten`, Standard `DATEN` oder `daten`) legt `receipt-dash-JJJJ-MM-TT-HHMM` im Ziel an. Die Datenbank kommt
per `VACUUM INTO` aus der laufenden App als einzelne, stimmige Datei; Fotos, die in einer früheren Sicherung mit gleicher
Größe liegen, werden per Hardlink verlinkt statt kopiert. Vor dem Aufräumen besteht jede Kopie `PRAGMA integrity_check`;
schlägt sie fehl, wird der ganze Ordner wieder gelöscht. Es bleiben standardmäßig 14 Ordner (`--behalten`), andere
Dateien im Ziel werden nie angefasst.

Täglich 03:30 über [deploy/receipt-dash-sicherung.timer](deploy/receipt-dash-sicherung.timer) (Benutzerdienst,
`Persistent=true`: verpasste Läufe werden nachgeholt). Ziel in der Service-Datei einsetzen und aktivieren:

```sh
mkdir -p ~/.config/systemd/user
cp deploy/receipt-dash-sicherung.service deploy/receipt-dash-sicherung.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now receipt-dash-sicherung.timer
```

Wiederherstellen: Dienst stoppen (`systemctl --user stop receipt-dash`), `receipt-dash.sqlite` und `bons/` aus der
Sicherung nach `daten/` kopieren, die alten `receipt-dash.sqlite-wal` und `receipt-dash.sqlite-shm` löschen (sie
gehören zur alten Datenbank, die Sicherung ist eine einzige Datei) und den Dienst starten
(`systemctl --user start receipt-dash`).
