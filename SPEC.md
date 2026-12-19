# receipt-dash: Spezifikation

Stand: 19.12.2026 · Status: App umgesetzt (M2 bis M5, PWA aus M6), getestet mit zwei echten und einem synthetischen Bon. Entschieden bei der Umsetzung am 19.12.2026:

| Frage | Entscheidung |
|---|---|
| Bon im Foto klein | Vor dem Abschreiben freistellen. Erst damit stimmten auf den echten Fotos alle Positionsbeträge |
| Zeilenkoordinaten vom Modell | Weggelassen. Das Feld verschlechterte die Abschrift (Gewichtszeile doppelt, Pfand als Artikel) |
| Produktzuordnung | Das Modell beschreibt, der Code entscheidet (Abschnitt 5). Mit Kandidatenliste wählte das 2B-Modell fast immer Nummer 1 mit „100 % sicher“ („SL Mandarinen“ → Bananen), Kategorie meist „Brot & Backwaren“ |
| Sicherheit eines Vorschlags | Vom Code berechnet. Die Selbsteinschätzung des Modells war immer „sicher“ |
| Zuordnung je Markt oder je Kette | Je Kette |
| Grundpreis ohne Packungsgröße | Keiner. Der Preisindex nimmt dann den Stückpreis desselben Artikels im selben Markt |
| Preisindex über die Zeit | Verkettet über gleitende 3-Monats-Fenster. Je Kategorie ab 3 Vergleichsprodukten, gesamt ab 15 (einstellbar) |
| Einzelkauf „nur Kategorie“ | Zeilen aus Baumarkt oder „Sonstiges“ und Kategorie Baumarkt & Garten bekommen kein Vergleichsprodukt. Ab dem Schwellwert bleiben sie ohne Prüfung |

Gescannte Bons (PDF) und robustere Erkennung: Abschnitt 15 (84 % der 19 Bons ohne Prüfung, Beträge 98,6 %).
Offen: Goldset mit 30 Bons, Messung auf der echten GTX 1060 (`./setup.sh --eval` auf dem Server). Betrieb in Docker mit
Simulation des Zielservers: Abschnitt 14. Was die Umsetzung gegenüber dem Entwurf geändert hat, steht in Abschnitt 13.

## 1. Ziel

Ein Haushalt fotografiert seine Kassenbons. Ein lokales Modell liest sie, und ein Dashboard zeigt, wofür das Geld ausgegeben wird und welcher
Markt bei welchem Produkt günstiger ist.

1. **Monatliche Ausgaben** auf einen Blick: gesamt, nach Kategorie, nach Markt und Marktart, nach Steuersatz, im Vergleich zum Vormonat.
2. **Märkte vergleichen:** Was kostet dasselbe Produkt (oder ein gleichwertiges) bei Aldi, Rewe, Edeka …, der Liter Super an welcher Tankstelle?
   Wo ist der eigene Warenkorb am günstigsten?
3. **Monatszusammenfassung:** Welche Produkte wurden wie oft und für wie viel gekauft, was ist neu, was ist teurer geworden?
4. **Preisverlauf und persönliche Inflation:** Wie entwickeln sich die Preise der Produkte, die dieser Haushalt wirklich kauft?
5. **Alles bleibt lokal.** Kein Bild und keine Zeile verlässt den Server.
6. Ein Bon braucht im Normalfall **keine Handarbeit**. Geprüft wird nur, was unsicher ist, und jede Bestätigung gilt dauerhaft.

**Nicht enthalten (v1):** digitale Bons (Rewe eBon, Lidl Plus und andere PDFs mit Text statt Scan), Einkäufe ohne Bon, handgeschriebene Einkaufszettel,
Online-Shops und Rechnungen, Konten oder Logins, Budgets und Warnungen, smarte Einkaufsliste, CSV- oder PDF-Export, Anbindung an Banking,
Cloud-Modelle.

## 2. Nutzer und Betrieb

- Ein Haushalt, ein Server mit einer **GTX 1060 3 GB**. Erreichbar nur im LAN oder per VPN, ohne Login.
- Alle im Haushalt sehen dieselben Daten. Ausgaben werden nicht nach Personen getrennt.
- Bedienung vor allem am Handy (Fotografieren, Prüfen), Auswertung gern am großen Bildschirm. Die Oberfläche funktioniert ab 360 px Breite.
- Die App ist als PWA auf dem Homescreen installierbar.

## 3. Bons erfassen

| Weg | Ablauf |
|---|---|
| Upload im Dashboard | Großer Button „Bon fotografieren“ öffnet direkt die Kamera. Mehrere Bons nacheinander gehen ohne Zurückspringen. Nach jedem Foto: „Nächster Bon“ oder „Weiteres Foto zu diesem Bon“. Aus der Galerie geht es auch, mehrere auf einmal |
| Ordner überwachen | Ein Ordner auf dem Server (z. B. per Syncthing oder Nextcloud befüllt, oder direkt vom Scanner). Neue Bilder (JPEG, PNG, HEIC) und gescannte PDFs werden automatisch übernommen und danach in `verarbeitet/` verschoben. Jede PDF-Seite wird ein Bon. PDFs ohne Scan-Bild (eBons) bleiben liegen und erscheinen als Hinweis |

- Der Browser verkleinert Fotos vor dem Hochladen auf höchstens 2048 px an der langen Kante, dreht sie nach EXIF und entfernt die Metadaten.
  Der Server macht dasselbe für Bilder aus dem Ordner.
- Das Originalfoto wird gespeichert. Am Bon ist es immer mit einem Klick zu sehen.
- **Lange Bons** gehen auf zwei Arten, beide in v1:
  - **Ein Foto:** Das System teilt es selbst in überlappende Abschnitte (Abschnitt 4).
  - **Mehrere Fotos:** Jedes Foto wird einzeln abgeschrieben. Die Zeilen werden in Aufnahmereihenfolge zusammengeführt, doppelte Zeilen im
    Überlappungsbereich fallen weg. Kopf (Markt, Datum) kommt aus dem ersten Foto, Summe und MwSt-Tabelle aus dem letzten.
  - Aus dem Ordner kommt jedes Bild zunächst als eigener Bon. Fehlt einem Bild der Kopf oder einem anderen die Summe und liegen sie zeitlich
    nah beieinander, schlägt die Prüfliste vor, sie zu einem Bon zu verbinden. Verbinden und Trennen geht auch von Hand im Bondetail.
- **Doppelte Bons** werden erkannt: gleiche Bilddatei, oder gleicher Markt, gleiches Datum, gleiche Uhrzeit und gleiche Summe. Der Nutzer sieht
  einen Hinweis und entscheidet.
- Nach dem Hochladen erscheint der Bon sofort in der Liste mit Status („in der Warteschlange“, „wird gelesen“, „fertig“, „bitte prüfen“).
  Die Erkennung läuft im Hintergrund nacheinander, denn es gibt nur eine GPU.

## 4. Erkennung

Das Modell schreibt nur ab. Alles, was Rechnen oder Regeln braucht, macht der Code.

| Schritt | Wer | Was |
|---|---|---|
| 0 Freistellen | Code | Den Bon (helles, ungesättigtes Papier) im Foto finden und ausschneiden. Auf den Handyfotos nahm er nur ein Drittel der Breite ein |
| 1 Abschreiben | Qwen3-VL-2B | Markt, Adresse, Datum, Uhrzeit, Zahlart, Summe, „Posten: n“, jede Zeile **oberhalb von SUMME** mit ihrem Steuerkennzeichen (A, B …) und die MwSt-Tabelle, als JSON nach festem Schema. Beträge als Text genau wie gedruckt („1,39“), nicht als Zahl. Fehlt das Datum, fragt der Code die Abschnitte von unten gezielt danach |
| 2 Umrechnen | Code | Beträge in Cent, Datum, Gewichtszeilen („1,152 kg x 1,49 EUR/kg“) in Menge und Grundpreis, Packungsgröße aus dem Text („500G“, „1,5L“) |
| 3 Regeln | Code | Pfand, Pfandrückgabe und Rabatte an festen Mustern erkennen (die Art vom Modell ist nur ein Vorschlag). Ein Rabatt direkt unter einem Artikel mindert dessen Preis |
| 4 Prüfen | Code | Summe der Positionen gleich SUMME? Je Steuerkennzeichen: Summe der Positionen gleich Brutto in der MwSt-Tabelle? Datum plausibel? Markt bekannt? „Posten: n“ gleich gezählte Stück (nur Hinweis) |
| 5 Weitere Lesungen | Qwen3-VL-2B | Nur wenn Schritt 4 scheitert: bis zu drei weitere Lesungen mit anderen Abschnitten (Abschnitt 15), jeweils zusammenführen und prüfen |
| 5b Abgleich | Code | Stimmt keine Lesung allein: Zeilen aus den anderen Lesungen einsetzen, wenn genau eine kleinste Änderung Summe und MwSt-Gruppen trifft |
| 6 Zuordnen | Code + Modell | Jede Zeile einem Produkt zuordnen (Abschnitt 5) |

- **Im Test (Abschnitt 9) hat die Summenprüfung den wichtigsten Fehler sofort gefunden:** Verlangt das Schema JSON-Zahlen, schneidet das
  kleine Modell deutsche Kommabeträge ab („1,39“ wird 1). Deshalb Beträge immer als Text mit Muster `^-?[0-9]{1,4},[0-9]{2}$`.
- Die MwSt-Prüfung zeigt bei einer Abweichung, **in welcher Steuergruppe** der Fehler liegt, und grenzt so die falsche Zeile ein. Im Test
  stimmten Kennzeichen und Brutto je Satz auf den Cent. Netto und Steuer ließ das Modell einmal weg. Fehlen sie, rechnet der Code sie aus
  Brutto und Satz.
- Welcher Buchstabe welcher Satz ist, unterscheidet sich je Kette. Maßgeblich ist die MwSt-Tabelle des Bons. Fehlt sie, gilt die zuletzt
  bestätigte Zuordnung dieser Kette.
- Lange Bons (freigestellt höher als 2,5-mal die Breite) werden gleich in Abschnitte geteilt. Das Modell sieht höchstens 1280 Bildtokens pro Bild,
  bei einem langen Streifen würde die Schrift zu klein.
- **Was der Code an der Abschrift repariert** (alles im Test an echten Bons gesehen):
  - Kennzeichen wie gedruckt („AW“, „0,15*B“) auf den Buchstaben der MwSt-Tabelle bringen.
  - Eine Zeile ohne Kennzeichen („Beleg Frischfleisch“ von der Bedientheke) kommt in die Steuergruppe, deren Lücke genau ihr Betrag ist.
  - MwSt-Spalten vertauscht („NETTO MwSt UMSATZ“, Netto als Brutto gelesen): am Steuerbetrag erkennen und richtigstellen. Zeilen mit
    unüblichem Satz verwerfen, ein unlesbares Kennzeichen („MwSt“) aus den Positionen ergänzen.
  - Abschnitte unter SUMME erfinden Summen („Für Ihren Einkauf von 19,69 Euro“) und Positionen („Bar“, „Rückgeld“). Gezählt wird die Summe,
    die zur MwSt-Tabelle oder zu den Positionen passt. Zeilen aus Abschnitten unter der Summe fallen weg.
  - Eine Gewichtszeile, die das Modell als eigene Position liefert, wird Zusatz der Position darüber. „1,59 € x 2“ in der Zeile wird Menge und Stückpreis.
- Bleibt eine Abweichung, kommt der Bon in die Prüfliste. Die Differenz steht dabei („Positionen 14,45 €, Bon 14,85 €: 0,40 € fehlen“).
- Markt wird über Name und Adresse einer Filiale zugeordnet. Eine neue Filiale schlägt das System einmal zur Bestätigung vor, mit
  **Marktart**: Supermarkt, Discounter, Drogerie, Bäcker, Metzger, Wochenmarkt, Tankstelle, Baumarkt, Sonstiges.
- Tankstellen: Die Kraftstoffzeile („SUPER E10 42,13 l x 1,789 EUR/l“) wird wie ein Gewichtsartikel gelesen, mit Grundpreis pro Liter. So
  lassen sich auch Tankstellen vergleichen. Shop-Artikel auf demselben Bon zählen normal.
- Zeilen wie „PFAND 0,25“ stehen auf dem Bon unter dem Artikel, zu dem sie gehören. Sie werden ihm zugeordnet, zählen aber nie als Ausgabe
  (Abschnitt 6).

## 5. Produkte zuordnen

Kassenbons kürzen ab („BIO VOLLM. 3,8% 1L“), und Eigenmarken heißen in jedem Markt anders („Ja!“ bei Rewe, „Milsani“ bei Aldi). Deshalb
gibt es drei Ebenen:

| Ebene | Beispiel | Wofür |
|---|---|---|
| Bonzeile (roh) | `JA! H-MILCH 1,5% 1L` bei Rewe | Wird einmal pro Markt einem Artikel zugeordnet, danach automatisch |
| Artikel | Ja! H-Milch 1,5 %, 1 l | Genaues Produkt mit Marke, Bio ja/nein, Packungsgröße. Preisverlauf in einem Markt |
| Vergleichsprodukt | H-Milch 1,5 %, Preis pro Liter | Marktübergreifender Vergleich. Mehrere Artikel aus verschiedenen Märkten zeigen auf dasselbe Vergleichsprodukt |

Jedes Vergleichsprodukt gehört zu genau einer Kategorie. Markenartikel („Coca-Cola Zero 1,5 l“) lassen sich auch direkt über Märkte vergleichen.

**Ablauf für eine neue Bonzeile**

1. Ist die Zeile in dieser Kette schon zugeordnet, gilt das. Fertig. („Markt“ heißt hier Kette: alle Rewe-Filialen drucken dieselben Texte.)
2. Sonst beschreibt das Modell die Zeile: allgemeine Warenbezeichnung, ausgeschriebener Name, Marke, Kategorie.
3. Der Code entscheidet: Vergleichsprodukt zuerst aus einem Warenverzeichnis häufiger Waren (Stichwort in der Bonzeile, „Goldst.Mozzar“ →
   Mozzarella), sonst aus der Warenbezeichnung des Modells, wenn sie brauchbar ist. Kategorie zuerst aus Stichwörtern, dann aus der Marktart
   (Bäcker, Drogerie …), zuletzt vom Modell. Ein Vergleichsprodukt mit fast gleichem Namen wird wiederverwendet, derselbe Markenartikel
   (Marke, Vergleichsprodukt, Packung) aus einer anderen Kette auch. Die Sicherheit berechnet der Code aus diesen Übereinstimmungen.
   Kandidatenlisten bekommt das Modell nicht mehr: Es wählte im Test fast immer Nummer 1 und übernahm jeden Namen aus dem Prompt (Abschnitt 13).
4. Der Vorschlag gilt sofort für die Monatsausgaben, markiert als „vorgeschlagen“. In Preisvergleiche und Inflation geht er erst nach Bestätigung ein.
5. In der **Prüfliste** bestätigt der Nutzer mit einem Tipp oder korrigiert mit Suche („gleiches Produkt wie …“). Ab dann ist die Zeile in diesem Markt bekannt.

- Die Prüfliste zeigt zuerst, was die meisten Ausgaben betrifft. Sie lässt sich am Handy in Sekunden pro Zeile abarbeiten: Bonzeile, Ausschnitt
  aus dem Foto, Vorschlag, „Stimmt“ oder „Ändern“. Fehlt dem Artikel die Packungsgröße, lässt sie sich dort gleich eintragen.
- Der Ausschnitt ist der freigestellte Bon in einem scrollbaren Kasten, zur geschätzten Zeile gescrollt. Koordinaten vom Modell waren
  unbrauchbar (es zählte 1, 2, 3 hoch), eine Zeilensuche im Bild ohne OCR scheiterte an schräg fotografierten Bons.
- Sichere Vorschläge des Modells bei Zeilen, die nur die Kategorie betreffen (z. B. ein Einzelkauf im Baumarkt), dürfen ohne Prüfung bleiben. Der
  Schwellwert ist einstellbar.
- Kategorien (anpassbar): Obst & Gemüse, Brot & Backwaren, Milchprodukte & Eier, Käse, Fleisch & Wurst, Fisch, Tiefkühl, Vorrat
  (Nudeln, Reis, Konserven, Backzutaten), Frühstück & Aufstriche, Süßes & Snacks, Getränke, Alkohol, Drogerie & Hygiene, Haushalt & Reinigung,
  Tierbedarf, Baby, Kraftstoff, Baumarkt & Garten, Sonstiges.

## 6. Geld richtig zählen

- **Ausgabe** einer Position ist ihr Preis abzüglich der direkt zugeordneten Rabatte.
- **Pfand** ist keine Ausgabe. Gezahltes Pfand und Pfandrückgabe werden getrennt geführt und als „Pfand offen“ angezeigt.
- **Bonweite Rabatte** (Coupon auf den ganzen Einkauf) zählen bei den Monatsausgaben, aber nicht in den Produktpreis. Sie erscheinen als eigene Zeile.
- **Grundpreis** (€/kg, €/l, €/Stück) kommt aus Packungsgröße oder Gewichtszeile. Ohne Packungsgröße wird nur innerhalb desselben Artikels verglichen.
- Ein Produktpreis über einen Zeitraum ist der **Median** der Käufe, nicht der Durchschnitt. Ein einzelnes Angebot verzerrt so nicht.
- **Steuer:** Jede Position trägt ihren Steuersatz. Ein Rabatt mindert die Steuergruppe seiner Position. Die Auswertung nach Steuersatz
  (7 %, 19 %) folgt denselben Regeln wie die Ausgaben, Pfand bleibt also außen vor. Der Steueranteil kommt aus der MwSt-Tabelle des Bons,
  aufgeteilt nach Brutto der Positionen.
- Beträge werden durchgehend in Cent als Ganzzahl gespeichert.

## 7. Dashboard

| Ansicht | Inhalt |
|---|---|
| **Monat** (Start) | Ausgaben gesamt und gegenüber Vormonat, nach Kategorie, nach Markt, nach Steuersatz (mit enthaltener Steuer), Anzahl Einkäufe, durchschnittlicher Bon, Pfand offen. Filter nach Marktart, z. B. „ohne Tankstelle“. Monatswechsel per Wischen oder Pfeil |
| **Zusammenfassung** | Alle gekauften Produkte des Monats mit Menge, Ausgabe und Markt, sortierbar. Darüber drei bis fünf Sätze aus festen Vorlagen („Im Dezember 47 Einkäufe für 412 €, 8 % mehr als im November. Größter Preisanstieg: Butter, +0,20 €.“). Neue Produkte und nicht mehr gekaufte Produkte |
| **Märkte** | Nach Marktart gruppiert. Tabelle der Vergleichsprodukte mit dem Grundpreis je Markt, der günstigste Markt markiert. Darüber: „Dein Warenkorb der letzten 3 Monate hätte bei X so viel gekostet“, nur über Produkte, für die es in allen verglichenen Märkten Preise gibt, mit Angabe der Abdeckung |
| **Produkt** | Preisverlauf je Markt als Linien, alle Käufe, Grundpreis, zugeordnete Bonzeilen |
| **Preise & Inflation** | Persönlicher Preisindex über die Zeit, je Kategorie. Liste der stärksten Preisänderungen. Erst ab genug Daten (Abschnitt 8) |
| **Bons** | Liste mit Markt, Datum, Summe, Status. Detail: Foto und erkannte Zeilen nebeneinander, Zeilen direkt korrigierbar |
| **Prüfen** | Prüfliste (Abschnitt 5) und Bons mit Abweichung. Der Zähler steht in der Navigation |

- Jede Zahl ist anklickbar und führt zu den Bons, aus denen sie stammt.
- Unbestätigte Zuordnungen sind in Zahlen erkennbar markiert, solange sie einen Wert beeinflussen.
- Die Ansicht startet beim aktuellen Monat, Zeiträume lassen sich frei wählen.

## 8. Preisverlauf und Inflation

- **Persönlicher Preisindex** nach Laspeyres: Warenkorb sind die bestätigten Vergleichsprodukte, die in Basis- und Vergleichszeitraum gekauft
  wurden, gewichtet mit ihren Ausgaben im Basiszeitraum. Preis je Zeitraum ist der Median-Grundpreis.
- Vergleiche: Monat gegenüber Vormonat und gegenüber dem Vorjahresmonat, dazu eine gleitende Kurve über 3 Monate.
- Angezeigt wird der Index erst, wenn mindestens 15 Vergleichsprodukte in beiden Zeiträumen vorkommen. Sonst steht da, wie viele noch fehlen.
- Marktwechsel sollen den Index nicht verfälschen: Er rechnet je Vergleichsprodukt und Markt und mittelt erst danach.

## 9. Erkennungsmodell

**Modell:** Qwen3-VL-2B-Instruct, offizielle GGUF von Qwen, über `llama-server` (llama.cpp, OpenAI-kompatibel).
Dateien unter `~/models/Qwen3-VL-2B-Instruct-GGUF` (Symlink auf die SATA-SSD), Start mit [`vlm/start-vlm.sh`](vlm/start-vlm.sh),
Prototyp der Abfrage in [`vlm/extract.py`](vlm/extract.py).

Gemessen am 19.12.2026 auf der RTX 3060 (Build `~/llama.cpp` vom 12.12.2026), Kontext 4096, KV-Cache Q8_0, ein Slot, Flash Attention,
höchstens 1280 Bildtokens. VRAM ohne den Desktop-Anteil:

| Profil | VRAM nach Laden | VRAM Spitze | Zeit pro Bon | Abschrift |
|---|---|---|---|---|
| **q8-cpuproj** (Standard): Q8_0, Bild-Encoder auf der CPU | 2208 MiB | **2260 MiB** | 5 bis 8 s | wörtlich |
| q4-gpu: Q4_K_M, alles GPU | 2140 MiB | 2234 MiB | 3 bis 4 s | Preise richtig, Text teils umgeschrieben („Gouda Jung“, „Rispens“) |
| q8-gpu: Q8_0, alles GPU | 2832 MiB | 2924 MiB | 4 bis 5 s | wörtlich, aber für 3 GB zu knapp |
| q8-gpu mit KV-Cache F16 | 3038 MiB | 3130 MiB | | passt nicht |

- Ergebnis am Testbon: alle 11 Positionen, Pfand und Rabatt mit richtigem Betrag, Summe stimmt, Datum richtig. Kleine Lesefehler im Text
  („GOU DA“, „VOLLKORTOAST“), die die Produktzuordnung auffängt. Uhrzeit wurde nicht erkannt.
- **Der Testbon ist synthetisch** ([`vlm/testdaten/`](vlm/testdaten/)): gerendert, leicht gedreht, ohne Knicke, Schatten oder verblasste
  Thermoschrift. Die Zahlen sagen etwas über Speicher und Ablauf, wenig über die Genauigkeit bei echten Fotos.
- **Echte Bons, mit der App (19.12.2026):** zwei Edeka-Bons als Handyfoto (1500 × 2000 px, Bon schmal in der Mitte) und der synthetische:
  3 von 3 ohne Prüfung richtig, 35 von 35 Positionsbeträgen, MwSt-Tabelle und Datum richtig, im Schnitt 9 s je Bon (lange Bons in 2 bis 3
  Abschnitten). Erst Freistellen, Abschnitte und die Reparaturen aus Abschnitt 4 brachten das; der erste Lauf lag bei 1 von 3.
- Das Testbild mit 560 × 1000 px (rund 550 Bildtokens) und das mit 1150 × 2000 px (Grenze 1280 erreicht) ergaben dieselben Beträge.
  Mehr als 1280 Bildtokens sind nicht getestet und kosten Speicher. llama.cpp rät für Qwen-VL zu mindestens 1024 Tokens, wenn Positionen im Bild
  gebraucht werden. Lange Bons deshalb teilen statt höher auflösen (Abschnitt 4).
- Der Server läuft nicht dauerhaft auf diesem PC, weil die 3060 für Qwen4 gebraucht wird. Starten mit `vlm/start-vlm.sh`, Port 8091.

**Zielgerät GTX 1060 3 GB (Pascal, sm_61)**

- CUDA 13 baut nicht mehr für Pascal. Auf dem Zielgerät llama.cpp mit CUDA 12.x und `-DCMAKE_CUDA_ARCHITECTURES=61` bauen, oder mit dem
  Vulkan-Backend. Treiberzweig vor der Einrichtung prüfen: Pascal wird von neuen Treiberzweigen nicht mehr unterstützt.
- Pascal hat keine Tensor-Kerne. Die Zeiten oben werden dort deutlich länger, für die Hintergrundverarbeitung ist das egal.
- Das Profil q8-cpuproj rechnet den Bild-Encoder auf der CPU. In der Simulation des Zielservers (Abschnitt 14) kostete das rund 100 s je
  Bon, q4-gpu las die echten Bons aber deutlich schlechter. Standard auf 3-GB-Karten ist deshalb q8-cpuproj.
- Auf dem Zielgerät den Speicher erneut messen. Eine 1060 3 GB meldet etwas unter 3072 MiB, Treiber und CUDA-Kontext brauchen auch dort Platz.
  Ziel: Spitze unter 2600 MiB.

## 10. Technik (Vorschlag)

| Teil | Wahl | Grund |
|---|---|---|
| Sprache, Paketverwaltung | TypeScript, Node ≥ 22, pnpm | wie `image-studio` |
| Server | Hono oder Fastify, eine Anwendung für API, Warteschlange und Ordnerüberwachung | ein Prozess, einfacher Betrieb |
| Datenbank | SQLite, eine Datei | Haushaltsgröße, leicht zu sichern |
| Bilder | Dateien unter `daten/bons/JJJJ/MM/`, Vorverarbeitung mit sharp | |
| Oberfläche | Vite + React, Diagramme mit einer kleinen Bibliothek (z. B. Recharts) | |
| Modell | `llama-server` als eigener Container, die App spricht nur die OpenAI-API | Modell austauschbar |
| Betrieb | Docker Compose, eingerichtet von `setup.sh` (Abschnitt 14). systemd-Dienste unter `deploy/` als Alternative | ein Befehl |

**Datenmodell (Kern)**

| Tabelle | Felder |
|---|---|
| `markt` | Kette, Filiale, Adresse, Marktart |
| `bon` | Markt, Zeitpunkt, Summe (Cent), Zahlart, Status, Prüfergebnis |
| `bon_foto` | Bon, Reihenfolge, Bilddatei, Rohantwort des Modells |
| `bon_steuer` | Bon, Kennzeichen, Satz, Netto, Steuer, Brutto (Cent), gelesen oder berechnet |
| `position` | Bon, Foto, Reihenfolge, Rohtext, Zusatzzeile, Preis (Cent), Steuerkennzeichen, Art (Artikel, Rabatt, Pfand, Pfandrückgabe, Bon-Rabatt), Menge, Einheit, Artikel, Status der Zuordnung |
| `steuerkennzeichen` | Kette, Buchstabe → Satz, zuletzt bestätigt |
| `artikel` | Name, Marke, Bio, Packungsgröße, Einheit, Vergleichsprodukt |
| `vergleichsprodukt` | Name, Grundeinheit, Kategorie |
| `zuordnung` | Kette + normalisierter Rohtext → Artikel, bestätigt ja/nein, von wem vorgeschlagen, Sicherheit, Begründung |
| `kategorie` | Name, Reihenfolge |

- Die Rohantwort des Modells wird immer gespeichert. So lassen sich Bons mit einem besseren Modell oder Prompt neu auswerten, ohne bestätigte
  Zuordnungen zu verlieren.
- Sicherung: die SQLite-Datei und der Bilderordner.

## 11. Qualität

- **Stand Goldset (19.12.2026):** 19 Bons, davon 16 Scans unter `example-receipts/` (Abschnitt 15).
- **Goldset:** 30 echte, von Hand geprüfte Bons aus den genutzten Märkten, darunter lange Bons (als ein Foto und als mehrere), zerknitterte,
  verblasste, mit Gewichtsartikeln, Pfandrückgabe und Coupons, dazu Bäcker, Tankstelle und Baumarkt. Liegt mit Soll-JSON unter `vlm/testdaten/`.
- Ein Skript misst bei jeder Änderung an Modell, Prompt oder Schema: Anteil Bons mit stimmender Summe, Anteil richtiger Positionen (Betrag und Art),
  Anteil Bons mit stimmender MwSt-Tabelle, Zeichenfehlerrate im Text, Datum und Markt richtig, Zeit und VRAM-Spitze.
- Ziele für v1: Summe stimmt bei mindestens 90 % der Bons ohne Prüfung, jeder Betrag einer Position bei mindestens 98 %.
- Reicht das 2B-Modell nicht: zuerst Prompt, Abschnittsteilung und Bildvorverarbeitung verbessern. Dann ein spezialisiertes OCR-Modell für die
  Abschrift (PaddleOCR-VL, GLM-OCR) mit Qwen3-VL nur für die Zuordnung. Erst danach ein größeres Modell mit teilweiser Auslagerung auf die CPU.

## 12. Meilensteine

| | Inhalt |
|---|---|
| M0 ✓ | Modell lokal, Profile gemessen, Prototyp der Abfrage |
| M1 (teils) | Eval-Skript (`pnpm eval`), Prompt und Schema festgelegt. Goldset: 3 von 30 Bons (2 echte Edeka-Bons, 1 synthetischer) |
| M2 ✓ | Server: Upload, Ordnerüberwachung, Warteschlange, Erkennung mit MwSt-Prüfung (Abschnitt 4), mehrere Fotos pro Bon, Datenbank, Bonliste und Bondetail |
| M3 ✓ | Produktzuordnung und Prüfliste |
| M4 ✓ | Ansichten Monat, Zusammenfassung, Märkte, Produkt |
| M5 ✓ | Preisverlauf und Inflation |
| M6 (teils) | PWA ✓, Docker mit `setup.sh` und Simulation ✓ (Abschnitt 14), systemd-Dienste unter `deploy/`. Offen: Messung auf der echten 1060. Entschieden bei der Umsetzung am 19.12.2026:

| Frage | Entscheidung |
|---|---|
| Bon im Foto klein | Vor dem Abschreiben freistellen. Erst damit stimmten auf den echten Fotos alle Positionsbeträge |
| Zeilenkoordinaten vom Modell | Weggelassen. Das Feld verschlechterte die Abschrift (Gewichtszeile doppelt, Pfand als Artikel) |
| Produktzuordnung | Das Modell beschreibt, der Code entscheidet (Abschnitt 5). Mit Kandidatenliste wählte das 2B-Modell fast immer Nummer 1 mit „100 % sicher“ („SL Mandarinen“ → Bananen), Kategorie meist „Brot & Backwaren“ |
| Sicherheit eines Vorschlags | Vom Code berechnet. Die Selbsteinschätzung des Modells war immer „sicher“ |
| Zuordnung je Markt oder je Kette | Je Kette |
| Grundpreis ohne Packungsgröße | Keiner. Der Preisindex nimmt dann den Stückpreis desselben Artikels im selben Markt |
| Preisindex über die Zeit | Verkettet über gleitende 3-Monats-Fenster. Je Kategorie ab 3 Vergleichsprodukten, gesamt ab 15 (einstellbar) |
| Einzelkauf „nur Kategorie“ | Zeilen aus Baumarkt oder „Sonstiges“ und Kategorie Baumarkt & Garten bekommen kein Vergleichsprodukt. Ab dem Schwellwert bleiben sie ohne Prüfung |

Offen: Einrichtung auf dem Server mit der GTX 1060, Messung dort |

## 13. Entscheidungen und offene Fragen

Entschieden am 19.12.2026:

| Frage | Entscheidung |
|---|---|
| Lange Bons | Beides: ein Foto mit automatischer Teilung und mehrere Fotos pro Bon |
| Welche Märkte | Alle mit Bon, auch Bäcker, Metzger, Wochenmarkt, Tankstelle, Baumarkt. Marktart als Filter |
| Digitale Bons (eBon) | Vorerst nicht |
| Mehrwertsteuer | Beides: Prüfung der Erkennung und Auswertung nach Steuersatz |

Entschieden bei der Umsetzung am 19.12.2026:

| Frage | Entscheidung |
|---|---|
| Bon im Foto klein | Vor dem Abschreiben freistellen. Erst damit stimmten auf den echten Fotos alle Positionsbeträge |
| Zeilenkoordinaten vom Modell | Weggelassen. Das Feld verschlechterte die Abschrift (Gewichtszeile doppelt, Pfand als Artikel) |
| Produktzuordnung | Das Modell beschreibt, der Code entscheidet (Abschnitt 5). Mit Kandidatenliste wählte das 2B-Modell fast immer Nummer 1 mit „100 % sicher“ („SL Mandarinen“ → Bananen), Kategorie meist „Brot & Backwaren“ |
| Sicherheit eines Vorschlags | Vom Code berechnet. Die Selbsteinschätzung des Modells war immer „sicher“ |
| Zuordnung je Markt oder je Kette | Je Kette |
| Grundpreis ohne Packungsgröße | Keiner. Der Preisindex nimmt dann den Stückpreis desselben Artikels im selben Markt |
| Preisindex über die Zeit | Verkettet über gleitende 3-Monats-Fenster. Je Kategorie ab 3 Vergleichsprodukten, gesamt ab 15 (einstellbar) |
| Einzelkauf „nur Kategorie“ | Zeilen aus Baumarkt oder „Sonstiges“ und Kategorie Baumarkt & Garten bekommen kein Vergleichsprodukt. Ab dem Schwellwert bleiben sie ohne Prüfung |

Offen:

1. ~~Zielserver~~: i7-3770K, 16 GB, Debian 13 (19.12.2026). Profil q8-cpuproj nach Simulation (Abschnitt 14).
2. Nutzt auf dem Zielserver schon etwas anderes die GPU? Der Treiberzweig dort (Debian 13: 550, CUDA 12.4) bestimmt die CUDA-Version des Images.

## 14. Betrieb in Docker und Simulation des Zielservers

Entschieden am 19.12.2026: Alles läuft in Docker und wird mit `./setup.sh` eingerichtet. HTTPS für die PWA kommt von Tailscale auf dem
Host (`tailscale serve`), die App lauscht dann nur auf 127.0.0.1. Die systemd-Dienste unter `deploy/` bleiben als Alternative.

**Zielserver:** Intel i7-3770K (Ivy Bridge, 4 Kerne, 8 Threads, AVX und F16C, **kein AVX2, kein FMA**), 16 GB RAM, Debian 13, GTX 1060 3 GB.

| Teil | Entscheidung | Grund |
|---|---|---|
| CUDA im Image | 12.4.1 | CUDA 13 baut nicht für Pascal. Debian 13 bringt den Treiber 550, der höchstens CUDA 12.4 kann. Neuere Treiber führen 12.4 auch aus |
| llama.cpp | Fest auf `65c49a2` (12.12.2026), mit dem Abschnitt 9 gemessen wurde | Messungen bleiben gültig |
| CPU-Code | `GGML_NATIVE=OFF`, `GGML_BACKEND_DL`, `GGML_CPU_ALL_VARIANTS` | Ein auf dem Ryzen nativ gebautes Programm stürzt auf dem i7-3770K ab. So wählt llama.cpp beim Start die passende Variante |
| GPU-Architekturen | Die erkannte Karte (`CUDA_ARCHS`), in der Simulation zusätzlich 61 | Kürzerer Build auf dem Server |
| Oberfläche | Im App-Image gebaut und vom Node-Prozess ausgeliefert | Ein Ursprung, kein eigener Webserver |
| Modelldateien | Von Hugging Face geladen, gegen `modelle.sha256` geprüft, als Volume eingebunden | Image klein, Profilwechsel ohne Neubau |
| Profil | Ab 4 GB VRAM q8-gpu, darunter q8-cpuproj | Ergebnis der Simulation unten |

**Simulation** (`./setup.sh --simulieren`, [compose.sim.yaml](compose.sim.yaml)) auf dem Entwicklungs-PC (Ryzen 9 9900X, RTX 3060):

| Ressource | Abgebildet | Wie |
|---|---|---|
| VRAM 3 GB | ja | `vram-ballast` belegt die Karte, bis 2900 MiB frei sind (geschätzt für eine 1060 ohne Desktop), und belegt später frei werdenden Speicher nach. Zu viel geladen: `cudaMalloc failed: out of memory` wie auf der 1060 |
| Befehlssatz | ja | `VLM_CPU_VARIANTE=ivybridge`: nur diese CPU-Variante wird geladen |
| Kerne, RAM | ja | `cpuset` 4 Kerne mit ihren SMT-Geschwistern, `mem_limit` |
| CPU-Tempo | grob | `cpus: 1.6`: ein Kern des 9900X ist rund 2,5-mal so schnell wie einer des i7-3770K (geschätzt aus Benchmarks). Langsamerer DDR3-Speicher fehlt |
| GPU-Tempo, Pascal-Kernel | nein | llama.cpp wählt die Kernel nach der echten Karte. Die Zeiten sind für den GPU-Teil eine Untergrenze |

Gemessen am 19.12.2026 mit `./setup.sh --simulieren --eval` (3 Bons des Goldsets):

| Profil | VRAM-Spitze | Summe ohne Prüfung | Beträge richtig | MwSt-Tabelle | Zeichenfehler | Zeit je Bon |
|---|---|---|---|---|---|---|
| q4-gpu | 2235 MiB | 2 von 3 | 97,1 % | 1 von 3 | 25,3 % | 15 s |
| **q8-cpuproj** | 2309 MiB | 3 von 3 | 100 % | 2 von 3 | 0,4 % | 104 s (51 bis 156) |

- Beide passen in 3 GB. q4-gpu verfehlt die Ziele aus Abschnitt 11 schon an zwei echten Bons, q8-cpuproj erreicht sie. Rund 100 s je Bon
  sind für die Hintergrundverarbeitung vertretbar, zehn Bons nacheinander dauern so etwa eine Viertelstunde.
- Die MwSt-Tabelle eines Edeka-Bons wich mit der ivybridge-Variante ab (auf dem Ryzen mit AVX-512: richtig). Andere CPU-Varianten rechnen
  den Bild-Encoder minimal anders. Summe und Positionen stimmten trotzdem.
- Belastbar sind die Zahlen erst auf der echten 1060: `./setup.sh --eval` misst dort am Ende Zeit und VRAM-Spitze.

## 15. Gescannte Bons und robustere Erkennung

Stand 19.12.2026. Der Haushalt scannt Bons mit einem Brother MFC-L3760CDW in PDFs, je Seite ein JPEG mit 200 dpi auf weißem
Grund. 16 solche Scans liegen unter `example-receipts/`: VollCorner, Denns, Edeka, Esso, Eni, Dehner, Alnatura, SWM Bäder.
Zu jedem gibt es eine von Hand abgeschriebene `*.soll.json`. Bei allen gehen Positionen, Summe und MwSt-Gruppen auf den Cent auf.
Abgeschrieben hat Claude am Bild. Ein Mensch hat sie noch nicht gegengelesen. Unsicherheiten stehen im Feld `hinweis`, etwa die
zwei blassen Preise auf `…177`.

**Eingang:** `server/pdf.ts` löst die Seitenbilder ohne neue Abhängigkeit aus dem PDF. Sie werden byte-gleich übernommen
(geprüft gegen `pdfimages`). Das gilt im Eingangsordner, beim Upload und in `pnpm eval`.

**Freistellen:** Auf dem weißen Scannerdeckel sind Papier und Grund gleich hell. Ist der Bildrand hell (Median ≥ 225), zählt,
was sich vom Grund abhebt: Schrift und getöntes Papier. Spalten und Zeilen werden aufsummiert, der Bereich mit dem meisten
Inhalt gilt, Lücken wie Leerzeilen werden überbrückt. Handyfotos auf dunklem Grund laufen wie bisher.

**Was die Scans zeigten:** Das Modell las die echten Artikel schon zu 93 % richtig. Gescheitert sind die Bons an Zeilen, die
keine Artikel sind. Die Scans sind lang, und unter der Summe steht viel: Kartenbeleg, TSE-Daten, Werbung, MwSt-Tabelle.

| Fehlerbild (Beispiel) | Behandlung im Code |
|---|---|
| Kartenbeleg und Fußzeile als Position („Terminalnummer 7403,43“, „Bitte Beleg aufbewahren 30,10“) | Muster in `regeln.ts`, dazu Adressen und reine Zahlenzeilen |
| Endbetrag als Artikel („Gesamtbetrag“, „Endbetrag in EUR“, „Zahlungsart: BAR“) | Muster |
| Zeilen der MwSt-Tabelle als Artikel („1 7,00% 27,06 1,90 28,96“, „M Must“) | Muster |
| Zusatzzeilen als eigene Position („3,000 x 2,29 EUR“, „30,00% Rabatt 4,99 -> 3,49“, „Tara: 22 g“ als 22,00) | An den Artikel darüber hängen. Bei Alnatura steht die Mengenzeile über dem Artikel |
| Nach der Summe geht es weiter | Ist die Summe nach k Zeilen erreicht, fällt der Rest weg |
| MwSt-Satz in der falschen Spalte („37,8“ statt 7) | Satz aus Netto, Steuer und Brutto berechnet (nur 7 und 19 %, andere müssen gedruckt sein) |
| Kennzeichen „02“, „A:19,00%“, „M“ aus der Spaltenüberschrift | Vereinheitlicht; ein unbenutztes Tabellen-Kennzeichen wird dem fehlenden der Positionen zugeordnet |
| Kennzeichen fehlen in einem ganzen Abschnitt | Eindeutige Aufteilung auf zwei Gruppen über die Gruppensummen |
| Menge als Preis gelesen („Dinkelsemmel 3,00“ bei „3,000 x 1,29“) | Menge × Einzelpreis, wenn die Summe danach stimmt |
| Kopf abgeschnitten (Denns-Logo fehlt) | Kette aus der Fußzeile („Mit der Denns Bio App …“), ohne Spaltenköpfe wie „Netto“ |

**Lesungen und Abgleich:** Lesefehler des 2B-Modells sind meist zufällig. Mit anderen Abschnitten liest es dieselbe Zeile oft
richtig. Deshalb gibt es vier Strategien, die nacheinander laufen, bis eine Lesung alle Prüfungen besteht:

| Lesung | Abschnitte |
|---|---|
| 1 | Lange Bons in Abschnitten 1 : 1,6 mit 15 % Überlappung, kurze als Ganzes (wie bisher) |
| 2 | Immer Abschnitte 1 : 1,6, bei langen Bons 30 % Überlappung (wie bisher) |
| 3 | Kleinere Abschnitte 1 : 1,1 (größere Schrift), 25 % Überlappung |
| 4 | Abschnitte 1 : 1,6, um einen halben Schritt versetzt: andere Schnittkanten |

Besteht keine Lesung die Prüfung, setzt `server/erkennung/abgleich.ts` Zeilen aus den anderen Lesungen und ihren einzelnen
Abschnitten ein: einen anderen Preis, ein anderes Kennzeichen oder eine dort zusätzlich gelesene Zeile. Übernommen wird nur die
kleinste Änderung, die Summe und MwSt-Gruppen trifft, und nur, wenn sie eindeutig ist. Bei gleicher Größe gilt die mit weniger
eingefügten Zeilen. Gibt es zwei gleich gute, bleibt der Bon in der Prüfliste. Wird abgeglichen, steht das als Hinweis am Bon.

**Gemessen** mit `pnpm eval` (RTX 3060, 2b-q8-cpuproj, 19 Bons: 16 Scans, 2 Handyfotos, 1 synthetischer):

| Stand | Summe stimmt | ohne Prüfung | Beträge richtig | MwSt-Tabelle | Zeichenfehler | Zeit je Bon |
|---|---|---|---|---|---|---|
| Vorher (Pipeline aus Abschnitt 4, Freistellen für Scans schon neu) | 21 % | 16 % | 92,9 % | 42 % | 12,9 % | 85 s |
| Dasselbe mit Qwen3-VL-4B Q8_0 statt 2B | 26 % | 16 % | 91,5 % | 32 % | 14,3 % | 58 s |
| Neue Regeln, vier Lesungen, Abgleich | 89 % | **84 %** | **98,6 %** | 63 % | 5,5 % | 76 s |

- Ziel aus Abschnitt 11 für Beträge (≥ 98 %) erreicht, für „ohne Prüfung“ (≥ 90 %) noch nicht.
- Was bleibt, landet in der Prüfliste und wird nicht still falsch übernommen: zwei fast unleserlich blasse Bons, bei denen
  keine Lesung die Zeilen richtig hat (…177, …180), und ein Denns-Bon mit durchgängig falsch gelesenen Kennzeichen (…169).
- Ein größeres Modell half nicht: Qwen3-VL-4B machte dieselben Fehler. Auf dem Zielserver liefe es zudem großenteils auf der
  langsamen CPU. Weitere Modelle sind deshalb nicht im Setup. `vlm/start-vlm.sh` kennt aber 4B- und 8B-Profile für spätere Versuche.
- Die Zeit je Bon steigt bei schwierigen Bons durch die weiteren Lesungen. Laut Nutzer ist das egal: Die Erkennung läuft im Hintergrund.
- Schnell prüfen ohne Modell: `pnpm eval --roh ordner` speichert alle Rohantworten, `pnpm eval --aus ordner` wertet sie mit dem
  aktuellen Code neu aus. Ein Durchlauf dauert unter einer Sekunde. So sind alle Regeln oben entstanden.

