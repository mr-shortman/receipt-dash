# receipt-dash

Kassenbons fotografieren, von einem lokalen Modell lesen lassen und auswerten: wofür das Geld ausgegeben wird, welcher Markt bei
welchem Produkt günstiger ist und wie sich die Preise der eigenen Einkäufe entwickeln. Kein Bild und keine Zeile verlässt den
Server. Hintergründe stehen in [SPEC.md](SPEC.md).

## Ausprobieren

Voraussetzungen: Node ab 22.18, pnpm und llama.cpp mit Qwen3-VL-2B (SPEC.md Abschnitt 9).

```sh
pnpm install
vlm/start-vlm.sh        # Modell auf Port 8091, in einem eigenen Terminal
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
| `eval/eval.ts` | Kennzahlen aus SPEC.md Abschnitt 11, Ergebnisse unter `eval/ergebnisse/` |

Jede Rohantwort des Modells wird je Foto gespeichert. „Neu auswerten“ (Bondetail oder Einstellungen) rechnet alle Bons mit dem
aktuellen Code neu, ohne das Modell. „Vom Modell neu lesen“ fragt es erneut. Bestätigte Zuordnungen bleiben dabei erhalten,
weil sie an Kette und Bonzeile hängen, nicht am Bon.

## Goldset und Eval

Unter `vlm/testdaten/` liegt je Bon das Bild (bei mehreren Fotos `name-1.jpg`, `name-2.jpg` …) und daneben `name.soll.json`, von
Hand geprüft. Bisher: zwei echte Edeka-Bons und der synthetische Testbon. `pnpm eval` liest alle und misst Summe, Positionen,
MwSt-Tabelle, Zeichenfehlerrate, Datum, Markt, Zeit und VRAM-Spitze.

Stand 19.12.2026 (RTX 3060, Profil q8-cpuproj): 3 von 3 Bons ohne Prüfung richtig, alle 35 Positionsbeträge richtig, im Schnitt
9 s je Bon. Für die Ziele in Abschnitt 11 braucht es die 30 Bons des Goldsets.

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

1. llama.cpp für die GTX 1060 bauen: CUDA 12.x mit `-DCMAKE_CUDA_ARCHITECTURES=61` oder das Vulkan-Backend. Treiberzweig vorher prüfen.
2. Repo nach `/opt/receipt-dash`, `pnpm install && pnpm build`, `.env` anlegen.
3. Die Dienste in [deploy/](deploy/) anpassen und aktivieren: `receipt-dash-vlm.service` (Modell) und `receipt-dash.service` (App).
4. Im Browser des Handys öffnen und „Zum Startbildschirm hinzufügen“: Die App ist eine PWA.
5. `pnpm eval` dort laufen lassen: Zeit und VRAM-Spitze auf der 1060 messen. Ziel: Spitze unter 2600 MiB.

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
