# receipt-dash: Spezifikation

Stand: 19.12.2026 · Status: Alle Funktionen von v1 (Abschnitte 3 bis 8) sind umgesetzt, dazu PWA, Docker mit Simulation des
Zielservers (Abschnitt 14), gescannte Bons (Abschnitt 15) und eine tägliche Sicherung. Gemessen an 19 Bons: 84 % ohne Prüfung,
98,6 % der Positionsbeträge richtig.

**Bis v1 fertig ist, fehlt noch** (Einzelheiten in Abschnitt 11 und 12):

1. Erkennung: „ohne Prüfung“ von 84 % auf mindestens 90 %, Markt richtig von 79 % auf mindestens 95 % (Aufgaben 001 und 003),
   MwSt-Tabelle richtig von 63 % auf mindestens 90 %.
2. Goldset von 19 auf 30 Bons, darunter die Marktarten, die noch fehlen. Die Soll-Dateien der Scans liest ein Mensch gegen.
3. Einrichtung und Messung auf der echten GTX 1060. Vorher klären, warum das letzte Eval 2630 MiB VRAM-Spitze meldet (Ziel: unter 2600 MiB).

Entscheidungen stehen in Abschnitt 13, der Umfang von v2 in Abschnitt 16.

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
Cloud-Modelle. Digitale Bons und CSV-Export kommen mit v2 (Abschnitt 16).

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
- Die Zeiten in der Tabelle gelten für eine Lesung. Mit den weiteren Lesungen aus Abschnitt 15 und den langen Scans liegt der Schnitt bei
  76 s je Bon (RTX 3060).
- **Offen:** Das letzte Eval (`eval/ergebnisse/2026-12-19T16-00-56.json`) meldet eine VRAM-Spitze von 2630 MiB statt 2260 MiB. Zu klären ist,
  ob der Desktop-Anteil der 3060 mitgezählt wurde oder die längeren Scans mehr Speicher brauchen. Auf der 1060 wären 2630 MiB über dem Ziel.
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

## 10. Technik

| Teil | Wahl | Grund |
|---|---|---|
| Sprache, Paketverwaltung | TypeScript, Node ≥ 22.18, pnpm | wie `image-studio` |
| Server | Hono, eine Anwendung für API, Warteschlange und Ordnerüberwachung | ein Prozess, einfacher Betrieb |
| Datenbank | SQLite in einer Datei (`node:sqlite`) | Haushaltsgröße, leicht zu sichern |
| Bilder | Dateien unter `daten/bons/JJJJ/MM/`, Vorverarbeitung mit sharp, PDF-Seiten ohne neue Abhängigkeit (`server/pdf.ts`) | |
| Oberfläche | Vite + React, Diagramme mit Recharts (erst bei Bedarf geladen) | |
| Modell | `llama-server` als eigener Container, die App spricht nur die OpenAI-API | Modell austauschbar |
| Betrieb | Docker Compose, eingerichtet von `setup.sh` (Abschnitt 14). systemd-Dienste unter `deploy/` als Alternative | ein Befehl |

**Datenmodell (Kern)**

| Tabelle | Felder |
|---|---|
| `markt` | Kette, Filiale, Adresse, Marktart, gelesener Name, bestätigt |
| `bon` | Markt, Datum, Uhrzeit, Summe (Cent), Zahlart, Posten, Status, Prüfergebnis, Quelle, Lesung, Modell, Dauer, von Hand geändert |
| `bon_foto` | Bon, Reihenfolge, Bilddatei, Prüfsumme (für Doppelte), Größe, Rohantwort des Modells |
| `bon_steuer` | Bon, Kennzeichen, Satz, Netto, Steuer, Brutto (Cent), gelesen oder berechnet |
| `position` | Bon, Foto, Reihenfolge, Rohtext, Text, Zusatzzeile, Preis (Cent), Steuerkennzeichen, Art (Artikel, Rabatt, Pfand, Pfandrückgabe, Bon-Rabatt), Menge, Einheit, Einzelpreis, Packung, Bezug (Rabatt oder Pfand zum Artikel), Zuordnung |
| `steuerkennzeichen` | Kette, Buchstabe → Satz, zuletzt bestätigt |
| `artikel` | Name, Marke, Bio, Packungsgröße, Einheit, Vergleichsprodukt oder Kategorie |
| `vergleichsprodukt` | Name, Grundeinheit, Kategorie |
| `zuordnung` | Kette + normalisierter Rohtext → Artikel, bestätigt ja/nein, ohne Prüfung, von wem vorgeschlagen, Sicherheit, Begründung |
| `kategorie` | Name, Reihenfolge |
| `hinweis` | Doppelte Bons, Bilder zum Verbinden, eBons im Eingangsordner. Erledigt ja/nein |
| `einstellung` | Schlüssel → Wert (Schwellwert ohne Prüfung, Mindestzahl für den Preisindex) |

- Die Rohantwort des Modells wird immer gespeichert. So lassen sich Bons mit einem besseren Modell oder Prompt neu auswerten, ohne bestätigte
  Zuordnungen zu verlieren.
- **Sicherung:** `pnpm sicherung --ziel <Ordner>` legt täglich (systemd-Timer unter `deploy/`) eine Kopie an: Datenbank per `VACUUM INTO`,
  geprüft mit `PRAGMA integrity_check`, Fotos als Hardlink auf die vorige Sicherung. 14 Stände bleiben. Wiederherstellen: README.
- **Demo-Daten:** `pnpm demo` füllt `demo/` mit einem Jahr erfundener Einkäufe durch die echte Erkennungskette, damit Märkte und Preisindex
  ohne eigene Bons etwas zeigen. `daten/` bleibt dabei unberührt.

## 11. Qualität

- **Goldset:** 30 echte, von Hand geprüfte Bons aus den genutzten Märkten, darunter lange Bons (als ein Foto und als mehrere), zerknitterte,
  verblasste, mit Gewichtsartikeln, Pfandrückgabe und Coupons, dazu Bäcker, Tankstelle und Baumarkt. Je Bon Bild oder PDF und eine
  `*.soll.json` unter `vlm/testdaten/` oder `example-receipts/`.
- **Stand Goldset (19.12.2026):** 19 Bons. 2 Edeka-Handyfotos, 1 synthetischer, 16 Scans (VollCorner, Denns, Edeka, Esso, Eni, Dehner,
  Alnatura, SWM Bäder). Es fehlen: Discounter (Aldi, Lidl), Rewe, Drogerie, Bäcker, Metzger, Wochenmarkt, ein langer Bon aus mehreren
  Fotos, Coupons, Pfandrückgabe. Die Soll-Dateien der Scans hat Claude am Bild abgeschrieben, ein Mensch hat sie noch nicht gegengelesen.
  Neue Bons kommen am einfachsten aus der App selbst (Abschnitt 16, A1).
- `pnpm eval` misst bei jeder Änderung an Modell, Prompt oder Schema: Anteil Bons mit stimmender Summe, ohne Prüfung, Anteil richtiger
  Positionen (Betrag und Art), Anteil Bons mit stimmender MwSt-Tabelle, Zeichenfehlerrate im Text, Datum und Markt richtig, Zeit und
  VRAM-Spitze. `pnpm eval --aus eval/roh` wertet gespeicherte Rohantworten ohne Modell neu aus.

**Ziele für v1**

| Kennzahl | Ziel | Stand 19.12.2026 |
|---|---|---|
| Summe stimmt ohne Prüfung | ≥ 90 % der Bons | 84 % |
| Betrag einer Position richtig | ≥ 98 % | 98,6 % ✓ |
| MwSt-Tabelle richtig | ≥ 90 % der Bons | 63 % |
| Markt richtig | ≥ 95 % der Bons | 79 % |
| Datum richtig | ≥ 95 % der Bons | 100 % ✓ |
| VRAM-Spitze auf der 1060 | < 2600 MiB | 2630 MiB auf der 3060, ungeklärt (Abschnitt 9) |

Die MwSt-Tabelle zählt, weil die Auswertung nach Steuersatz (Abschnitt 6) auf ihr beruht. Ein Bon kann die Prüfung bestehen und trotzdem
eine falsch gelesene Tabelle haben, wenn der Code Netto und Steuer aus Brutto und Satz ergänzt.

- Reicht das 2B-Modell nicht: zuerst Prompt, Abschnittsteilung und Bildvorverarbeitung verbessern. Dann ein spezialisiertes OCR-Modell für die
  Abschrift (PaddleOCR-VL, GLM-OCR) mit Qwen3-VL nur für die Zuordnung. Ein größeres Qwen3-VL half nicht (Abschnitt 15).

## 12. Meilensteine

| | Inhalt |
|---|---|
| M0 ✓ | Modell lokal, Profile gemessen, Prototyp der Abfrage |
| M1 (teils) | Eval-Skript (`pnpm eval`, auch ohne Modell aus Rohantworten), Prompt und Schema festgelegt. Goldset: 19 von 30 Bons |
| M2 ✓ | Server: Upload, Ordnerüberwachung, Warteschlange, Erkennung mit MwSt-Prüfung (Abschnitt 4), mehrere Fotos pro Bon, Datenbank, Bonliste und Bondetail |
| M3 ✓ | Produktzuordnung und Prüfliste |
| M4 ✓ | Ansichten Monat, Zusammenfassung, Märkte, Produkt |
| M5 ✓ | Preisverlauf und Inflation |
| M6 (teils) | PWA ✓, Docker mit `setup.sh` und Simulation ✓ (Abschnitt 14), systemd-Dienste unter `deploy/` ✓, tägliche Sicherung ✓, gescannte Bons ✓ (Abschnitt 15). Offen: Einrichtung und Messung auf dem Server mit der GTX 1060 |
| M7 (v1 fertig) | Ziele aus Abschnitt 11 erreicht, Goldset mit 30 Bons, gemessen auf der 1060 |
| M8 (v2) | Erweiterungen A und B aus Abschnitt 16, Aufgaben 004 bis 014 |

## 13. Entscheidungen und offene Fragen

**Vor der Umsetzung entschieden (19.12.2026)**

| Frage | Entscheidung |
|---|---|
| Lange Bons | Beides: ein Foto mit automatischer Teilung und mehrere Fotos pro Bon |
| Welche Märkte | Alle mit Bon, auch Bäcker, Metzger, Wochenmarkt, Tankstelle, Baumarkt. Marktart als Filter |
| Digitale Bons (eBon) | In v1 nicht, in v2 ja (Abschnitt 16, B4) |
| Mehrwertsteuer | Beides: Prüfung der Erkennung und Auswertung nach Steuersatz |
| Zielserver | i7-3770K, 16 GB, Debian 13, GTX 1060 3 GB. Profil q8-cpuproj nach Simulation (Abschnitt 14) |

**Bei der Umsetzung entschieden (19.12.2026)**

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
| Größeres Modell | Nein. Qwen3-VL-4B machte dieselben Fehler wie 2B und liefe auf der 1060 großenteils auf der CPU (Abschnitt 15) |
| Zeit je Bon | Egal, solange die Erkennung im Hintergrund läuft. Weitere Lesungen dürfen sie verlängern |
| Ziel „ohne Prüfung“ | Bleibt bei 90 %. Dass Unsicheres in der Prüfliste landet statt still falsch übernommen zu werden, ersetzt das Ziel nicht |
| Umfang v2 | Erweiterungen A und B aus Abschnitt 16. C bleibt für später |

**Offen**

1. Nutzt auf dem Zielserver schon etwas anderes die GPU? Der Treiberzweig dort (Debian 13: 550, CUDA 12.4) bestimmt die CUDA-Version des Images.
2. VRAM-Spitze 2630 MiB im letzten Eval (Abschnitt 9): Messfehler oder echter Mehrbedarf?
3. eBons: Welche Ketten liefern sie dem Haushalt, und als was (PDF per Mail, PDF aus der App)? Ohne echte Beispiele lässt sich B4 nicht abnehmen.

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


## 16. Erweiterungen (v2)

Entschieden am 19.12.2026: A und B gehören zu v2, C bleibt für später. Jede Erweiterung ist in Aufgaben unter `aufgaben/` zugeschnitten.
Es gelten dieselben Regeln wie in v1: alles bleibt lokal, Beträge in Cent, das Modell schreibt nur ab.

**A. Klein, stützt v1**

| | Erweiterung | Verhalten | Aufgabe |
|---|---|---|---|
| A1 | Goldset aus der App | Im Bondetail „Ins Goldset“, nur wenn die Prüfung ohne Abweichung besteht. Schreibt `<kette>-<datum>-<bon>.soll.json` im Format der vorhandenen Soll-Dateien (`quelle: "app"`) und die Fotos daneben in den Ordner `GOLDSET_ORDNER` (Standard `daten/goldset/`). Wer einen Bon geprüft hat, hat ihn damit gegengelesen. `pnpm eval --ordner daten/goldset` misst ihn mit | 004 |
| A2 | CSV-Export | In den Einstellungen: Positionen und Bons eines Zeitraums als CSV für Excel und LibreOffice (Semikolon, Dezimalkomma, UTF-8 mit BOM). Die Sicherung (Abschnitt 10) gibt es schon | 005 |
| A3 | Teilen an die App | Die installierte PWA erscheint im Teilen-Menü (Web Share Target). Geteilte Bilder und PDFs werden wie beim Upload aus der Galerie je ein Bon. Geht mit Chrome und Edge unter Android. Safari unter iOS kann das nicht, dort bleibt „Aus der Galerie“ | 006 |

**B. Deutlicher Mehrwert**

| | Erweiterung | Verhalten | Aufgabe |
|---|---|---|---|
| B4 | Digitale Bons (eBons) | PDFs mit Text statt Scan (Rewe eBon, Lidl Plus, dm …) liest der Code direkt, ohne Bildmodell: Textzeilen aus dem PDF, daraus Kopf, Positionen, Summe und MwSt-Tabelle, dann dieselben Schritte 2 bis 4 und 6 wie in Abschnitt 4. Die PDF wird statt eines Fotos gespeichert, das Bondetail zeigt ihren Text. Über Upload, Teilen und Eingangsordner. Hinweis „eBon liest receipt-dash noch nicht“ entfällt | 007 bis 010 |
| B5 | Suche und Belegarchiv | Suchfeld in „Bons“: findet Bons über Positionstext, Artikel, Marke, Kette und Filiale („Bohrmaschine“, „Dehner“). Am Bon ein Feld „Garantie bis“ mit Schnellwahl 2 Jahre ab Kaufdatum; unter „Mehr“ eine Liste der Garantien, die bald ablaufen | 011, 012 |
| B6 | Angebote und versteckte Preiserhöhungen | **Angebot:** ein bestätigter Kauf mit direktem Rabatt, oder dessen Preis je Stück (bei Gewichtsware je kg oder l) mindestens 15 % unter dem Median desselben Artikels in derselben Kette in den 6 Monaten davor liegt (ab 3 Käufen). Die Zusammenfassung nennt Anzahl und Ersparnis. **Versteckte Preiserhöhung:** gleiche Kette, Marke und Vergleichsprodukt, die neue Packung ist kleiner, der Preis je Packung aber höchstens 5 % niedriger. „Preise & Inflation“ listet sie mit der Änderung des Grundpreises | 013, 014 |

**C. Später** (nicht in v2): Budgets je Kategorie mit Hinweis im Monatsblick; Abgleich mit Kontoumsätzen (CSV-Import), der
Kartenzahlungen ohne Bon findet, und Einkäufe ohne Bon von Hand nachtragen; persönliche Inflation neben der amtlichen
(Verbraucherpreisindex als Datei eingelesen).
