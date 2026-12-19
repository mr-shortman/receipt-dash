// Bons als PDF: Gescannte Seiten (JPEG, DCTDecode) werden unverändert als Bild übernommen, digitale Bons (eBons)
// liest pdfZeilen ihre Textzeilen direkt aus den Inhaltsströmen (SPEC.md Abschnitt 16, B4). Beides parst das PDF
// selbst, ohne neue Abhängigkeiten.
import { inflateSync } from "node:zlib";
import sharp from "sharp";

export function istPdf(daten: Buffer): boolean {
  return daten.subarray(0, 5).toString("latin1") === "%PDF-";
}

/** Kleinere Bilder sind Logos oder Masken, keine gescannte Seite */
const MIN_KANTE = 300;

/** Die Seitenbilder in der Reihenfolge der Datei, als JPEG oder PNG. Leer, wenn das PDF keine enthält. */
export async function pdfSeiten(daten: Buffer): Promise<Buffer[]> {
  const text = daten.toString("latin1");
  const objekte = objekteFinden(text);
  const seiten: Buffer[] = [];
  for (const [, o] of objekte) {
    const strom = streamLesen(text, daten, objekte, o.start);
    if (!strom || !/\/Subtype\s*\/Image\b/.test(strom.dict)) continue;
    const wert = (name: string) => zahlLesen(strom.dict, name, text, objekte);
    const breite = wert("Width");
    const hoehe = wert("Height");
    if (!breite || !hoehe || Math.max(breite, hoehe) < MIN_KANTE) continue;
    try {
      if (strom.filter[0] === "DCTDecode" && strom.filter.length === 1) {
        seiten.push(Buffer.from(strom.roh));
      } else if (strom.filter.length === 0 && !/\/DecodeParms/.test(strom.dict) && wert("BitsPerComponent") === 8) {
        // Unkomprimierte bzw. nur mit Flate gepackte Pixel
        const kanaele = /\/DeviceRGB/.test(strom.dict) ? 3 : /\/DeviceGray/.test(strom.dict) ? 1 : 0;
        if (kanaele && strom.roh.length >= breite * hoehe * kanaele) {
          seiten.push(await sharp(strom.roh, { raw: { width: breite, height: hoehe, channels: kanaele } }).png().toBuffer());
        }
      }
      // Andere Kodierungen (CCITT, JBIG2, JPX) kommen bei Farb- und Graustufenscans nicht vor
    } catch {
      // Defektes Bild: überspringen
    }
  }
  return seiten;
}

/** Die Textzeilen jeder Seite in Lesereihenfolge. Leer, wenn das PDF keinen Text hat (Scan). */
export function pdfZeilen(daten: Buffer): string[][] {
  const text = daten.toString("latin1");
  const objekte = objekteFinden(text);
  return seitenFinden(text, objekte).map((ref) => seitenZeilen(text, daten, objekte, ref));
}

/** Alle Objekte der Datei: „N M obj" mit dem Start ihres Inhalts im Text */
function objekteFinden(text: string): Map<string, { start: number }> {
  const objekte = new Map<string, { start: number }>();
  const kopf = /(\d+)\s+(\d+)\s+obj\b/g;
  for (let m; (m = kopf.exec(text)); ) objekte.set(`${m[1]} ${m[2]}`, { start: m.index + m[0].length });
  return objekte;
}

/** Das streamobjekt ab Objektsstart: sein Wörterbuch, sein Inhalt (Flate entpackt) und seine Filter.
 * Null, wenn das Objekt keinen stream hat oder der Inhalt defekt ist. */
function streamLesen(text: string, daten: Buffer, objekte: Map<string, { start: number }>, start: number): { dict: string; roh: Buffer; filter: string[] } | null {
  const dictEnde = text.indexOf("stream", start);
  const objEnde = text.indexOf("endobj", start);
  if (dictEnde < 0 || (objEnde >= 0 && objEnde < dictEnde)) return null;
  const dict = text.slice(start, dictEnde);
  let beginn = dictEnde + "stream".length;
  if (text[beginn] === "\r") beginn++;
  if (text[beginn] === "\n") beginn++;
  const laenge = zahlLesen(dict, "Length", text, objekte) ?? text.indexOf("endstream", beginn) - beginn;
  if (laenge <= 0) return null;
  let roh: Buffer = daten.subarray(beginn, beginn + laenge);
  const filter = [...(dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] ?? "").matchAll(/\/(\w+)/g)].map((f) => f[1]!);
  if (filter[0] === "FlateDecode") {
    try {
      roh = inflateSync(roh);
      filter.shift();
    } catch {
      return null;
    }
  }
  return { dict, roh, filter };
}

/** Das Wörterbuch eines Objekts ab seinem Inhaltsstart: bis „stream" oder „endobj" */
function wörterbuch(text: string, start: number): string {
  let ende = text.indexOf("endobj", start);
  const stream = text.indexOf("stream", start);
  if (stream >= 0 && (ende < 0 || stream < ende)) ende = stream;
  return text.slice(start, ende < 0 ? text.length : ende);
}

/** Der Wert hinter „/Name" im Wörterbuch: verschachteltes Wörterbuch, Feld, Verweis oder einfacher Token */
function eintrag(dict: string, name: string): string | null {
  const m = new RegExp(`/${name}\\b`).exec(dict);
  if (!m) return null;
  let i = m.index + m[0].length;
  while (i < dict.length && /\s/.test(dict[i]!)) i++;
  if (dict[i] === "<" && dict[i + 1] === "<") {
    const beginn = i;
    let tiefe = 0;
    while (i < dict.length) {
      if (dict[i] === "<" && dict[i + 1] === "<") { tiefe++; i += 2; }
      else if (dict[i] === ">" && dict[i + 1] === ">") { tiefe--; i += 2; if (tiefe === 0) return dict.slice(beginn, i); }
      else i++;
    }
    return null;
  }
  if (dict[i] === "[") {
    const ende = dict.indexOf("]", i);
    return ende < 0 ? null : dict.slice(i, ende + 1);
  }
  const ref = /^\d+\s+\d+\s+R\b/.exec(dict.slice(i));
  if (ref) return ref[0];
  const token = /^[^\s/<>\[\](){}%]+/.exec(dict.slice(i));
  return token ? token[0] : null;
}

/** Die Verweise „N M R" in einem Wert: einzeln oder im Feld */
function verweise(wert: string): string[] {
  return [...wert.matchAll(/(\d+)\s+(\d+)\s+R\b/g)].map((m) => `${m[1]} ${m[2]}`);
}

/** Die Seitenobjekte in Seitenreihenfolge: /Type /Pages auffächern, Zwischenknoten mitzählen */
function seitenFinden(text: string, objekte: Map<string, { start: number }>): string[] {
  const dict = (ref: string) => {
    const o = objekte.get(ref);
    return o ? wörterbuch(text, o.start) : "";
  };
  const kinder = (d: string) =>
    [...(d.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/(\d+)\s+(\d+)\s+R/g)].map((m) => `${m[1]} ${m[2]}`);
  // Kinder von Sammelobjekten werden nicht noch einmal selbst aufgefündert
  const alsKind = new Set<string>();
  for (const ref of objekte.keys()) if (/\/Type\s*\/Pages\b/.test(dict(ref))) for (const k of kinder(dict(ref))) alsKind.add(k);
  const seiten: string[] = [];
  const folgen = (ref: string) => {
    const d = dict(ref);
    if (/\/Type\s*\/Pages\b/.test(d)) for (const k of kinder(d)) folgen(k);
    else if (objekte.has(ref)) seiten.push(ref);
  };
  for (const ref of objekte.keys()) {
    const d = dict(ref);
    if (/\/Type\s*\/Pages\b/.test(d) && !alsKind.has(ref)) for (const k of kinder(d)) folgen(k);
  }
  return seiten;
}

/** Die Textzeilen einer Seite: Inhaltsströme auswerten und die Textstücke zu Zeilen gruppieren */
function seitenZeilen(text: string, daten: Buffer, objekte: Map<string, { start: number }>, ref: string): string[] {
  const o = objekte.get(ref);
  if (!o) return [];
  const dict = wörterbuch(text, o.start);
  let roh = Buffer.alloc(0);
  for (const ziel of verweise(eintrag(dict, "Contents") ?? "")) {
    const zielObj = objekte.get(ziel);
    const strom = zielObj && streamLesen(text, daten, objekte, zielObj.start);
    // Nur Textströme; Bildströme (etwa bei Scanner-PDFs mit Bild im Contents) überspringen
    if (!strom || /\/Subtype\s*\/Image\b/.test(strom.dict) || strom.filter.includes("DCTDecode")) continue;
    roh = Buffer.concat([roh, strom.roh]);
  }
  if (!roh.length) return [];
  return zeilenBilden(zeichenLesen(roh), schriftenLesen(dict, text, daten, objekte));
}

interface Schrift {
  type0: boolean;
  cmap: Map<number, string> | null;
}

/** Die Schriften einer Seite: Name → Schrift, aus /Resources → /Font */
function schriftenLesen(pageDict: string, text: string, daten: Buffer, objekte: Map<string, { start: number }>): Map<string, Schrift> {
  const schriften = new Map<string, Schrift>();
  const dictVon = (wert: string): string => {
    const schluessel = verweisSchluessel(wert);
    if (!schluessel) return wert;
    const o = objekte.get(schluessel);
    return o ? wörterbuch(text, o.start) : "";
  };
  const res = dictVon(eintrag(pageDict, "Resources") ?? "");
  const font = dictVon(eintrag(res, "Font") ?? "");
  for (const m of font.matchAll(/(\/[\w.-]+)\s+(\d+)\s+(\d+)\s+R\b/g)) {
    const o = objekte.get(`${m[2]} ${m[3]}`);
    if (!o) continue;
    const fd = wörterbuch(text, o.start);
    let cmap: Map<number, string> | null = null;
    const schluessel = verweisSchluessel(eintrag(fd, "ToUnicode"));
    if (schluessel) {
      const uo = objekte.get(schluessel);
      const strom = uo && streamLesen(text, daten, objekte, uo.start);
      if (strom) cmap = cMapLesen(strom.roh.toString("latin1"));
    }
    schriften.set(m[1]!.slice(1), { type0: /\/Subtype\s*\/Type0\b/.test(fd), cmap });
  }
  return schriften;
}

/** Der Verweis „N M R" in einem Wert als Objekt-Key „N M"; null, wenn dort kein Verweis steht */
function verweisSchluessel(wert: string | null): string | null {
  const ref = wert && /^(\d+)\s+(\d+)\s+R\b/.exec(wert);
  return ref ? `${ref[1]} ${ref[2]}` : null;
}

/** Die ToUnicode-CMap lesen: Quellcode → Unicode-Zeichen, aus bfchar und bfrange */
function cMapLesen(cmap: string): Map<number, string> {
  const zuordnung = new Map<number, string>();
  for (const block of cmap.matchAll(/begin(bfchar|bfrange)([\s\S]*?)end\1/g)) {
    if (block[1] === "bfchar") {
      for (const m of block[2]!.matchAll(/<([\da-fA-F]+)>\s*<([\da-fA-F]+)>/g)) {
        zuordnung.set(parseInt(m[1]!, 16), unicodeAusHex(m[2]!));
      }
    } else {
      for (const m of block[2]!.matchAll(/<([\da-fA-F]+)>\s*<([\da-fA-F]+)>\s*(\[[^\]]*\]|<[\da-fA-F]+>)/g)) {
        const von = parseInt(m[1]!, 16);
        const bis = parseInt(m[2]!, 16);
        const ziel = m[3]!;
        if (ziel.startsWith("[")) {
          const werte = [...ziel.matchAll(/<([\da-fA-F]+)>/g)].map((w) => unicodeAusHex(w[1]!));
          for (let k = 0; k <= bis - von && k < werte.length; k++) zuordnung.set(von + k, werte[k]!);
        } else {
          const anfang = parseInt(ziel.slice(1, -1), 16);
          for (let k = 0; k <= bis - von; k++) zuordnung.set(von + k, String.fromCodePoint(anfang + k));
        }
      }
    }
  }
  return zuordnung;
}

/** Eine hexadezimale UTF-16-Folge zu Zeichen */
function unicodeAusHex(hex: string): string {
  return [...hex.matchAll(/[\da-fA-F]{4}/g)].map((m) => String.fromCharCode(parseInt(m[0], 16))).join("");
}

type Zeichen =
  | { art: "zahl"; wert: number }
  | { art: "text"; wert: string }
  | { art: "name"; wert: string }
  | { art: "feld"; werte: Zeichen[] }
  | { art: "operator"; wert: string };

/** Einen Inhaltsstrom in Zeichen zerlegen: Zahlen, Strings, Namen, Felder und Operatoren */
function zeichenLesen(roh: Buffer): Zeichen[] {
  const text = roh.toString("latin1");
  const zeichen: Zeichen[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === "%") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "[") {
      const feld: Zeichen[] = [];
      i++;
      for (;;) {
        while (i < text.length && /\s/.test(text[i]!)) i++;
        if (i >= text.length || text[i] === "]") { i++; break; }
        const element = elementLesen(text, i);
        if (!element) { i++; continue; }
        feld.push(element.z);
        i = element.next;
      }
      zeichen.push({ art: "feld", werte: feld });
      continue;
    }
    if (c === "<" && text[i + 1] === "<") {
      // Wörterbuch im Inhaltsstrom (etwa bei Markierung): überspringen
      const ende = text.indexOf(">>", i + 2);
      i = ende < 0 ? text.length : ende + 2;
      continue;
    }
    if (c === "]" || c === "{" || c === "}") { i++; continue; }
    const element = elementLesen(text, i);
    if (element) { zeichen.push(element.z); i = element.next; continue; }
    let ende = i;
    while (ende < text.length && !/[\s()[\]{}<>/%]/.test(text[ende]!)) ende++;
    if (ende === i) { i++; continue; } // einzelnes Trennzeichen überspringen
    const op = text.slice(i, ende);
    if (op === "BI") {
      // Einbettbild: Rohdaten bis „EI" überspringen
      const ei = text.indexOf("EI", ende);
      i = ei < 0 ? text.length : ei + 2;
      continue;
    }
    zeichen.push({ art: "operator", wert: op });
    i = ende;
  }
  return zeichen;
}

/** Ein Einzelzeichen ab Position i (Zahl, String, Name) lesen; null, wenn dort keines beginnt */
function elementLesen(text: string, start: number): { z: Zeichen; next: number } | null {
  const c = text[start];
  if (c === undefined) return null;
  if (c === "/") {
    let ende = start + 1;
    while (ende < text.length && !/[\s()[\]{}<>/%]/.test(text[ende]!)) ende++;
    return { z: { art: "name", wert: text.slice(start + 1, ende) }, next: ende };
  }
  if (c === "(") {
    const [wert, next] = literalLesen(text, start);
    return { z: { art: "text", wert }, next };
  }
  if (c === "<" && text[start + 1] === "<") return null; // Wörterbuch, kein Einzelzeichen
  if (c === "<") {
    const ende = text.indexOf(">", start + 1);
    const hex = text.slice(start + 1, ende < 0 ? text.length : ende).replace(/[^0-9a-fA-F]/g, "");
    return { z: { art: "text", wert: Buffer.from(hex, "hex").toString("latin1") }, next: ende < 0 ? text.length : ende + 1 };
  }
  const zahl = /^[+-]?(?:\d*\.?\d+)/.exec(text.slice(start));
  if (zahl) return { z: { art: "zahl", wert: Number(zahl[0]) }, next: start + zahl[0].length };
  return null;
}

/** Den Text in runden Klammern ab Position i lesen: geschachtelt, mit \Escapes und oktalén Zahlen.
 * Gibt den Text und die Position danach zurück. */
function literalLesen(text: string, start: number): [string, number] {
  let i = start + 1;
  let tiefe = 1;
  let aus = "";
  while (i < text.length) {
    const c = text[i]!;
    if (c === "\\") {
      const n = text[i + 1];
      if (n === "n") { aus += "\n"; i += 2; }
      else if (n === "r") { aus += "\r"; i += 2; }
      else if (n === "t") { aus += "\t"; i += 2; }
      else if (n === "b") { aus += "\b"; i += 2; }
      else if (n === "f") { aus += "\f"; i += 2; }
      else if (n === "\n") { i += 2; } // Zeilenfortsetzung
      else if (n !== undefined && n >= "0" && n <= "7") {
        let oktal = "";
        let j = i + 1;
        while (oktal.length < 3 && j < text.length && text[j]! >= "0" && text[j]! <= "7") { oktal += text[j]; j++; }
        aus += String.fromCharCode(parseInt(oktal, 8));
        i = j;
      } else { aus += n ?? ""; i += 2; }
      continue;
    }
    if (c === "(") { tiefe++; aus += c; i++; continue; }
    if (c === ")") { tiefe--; if (tiefe === 0) return [aus, i + 1]; aus += c; i++; continue; }
    aus += c;
    i++;
  }
  return [aus, i];
}

/** WinAnsi weicht bei 0x80–0x9F von latin1 ab (etwa € an 0x80); cp1252 ist in Node eingebaut */
const windowsAnsi = new TextDecoder("windows-1252");

/** Ein Textstück entschlüsseln: Type0-Schriften über die CMap (2-Byte-Codes), einfache als WinAnsi */
function zeichenAusText(text: string, schrift: Schrift | null): string {
  if (!schrift?.type0) return windowsAnsi.decode(Buffer.from(text, "latin1"));
  if (!schrift.cmap) return "";
  let aus = "";
  for (let i = 0; i + 1 < text.length; i += 2) {
    aus += schrift.cmap.get((text.charCodeAt(i) << 8) | text.charCodeAt(i + 1)) ?? "";
  }
  return aus;
}

interface Stueck {
  x: number;
  y: number;
  text: string;
  groesse: number;
  leerVorher?: boolean; // im TJ steht vor dem Stück ein Abstand unter -200: mindestens ein Leerzeichen
}

/** Aus den Stromzeichen die Textzeilen bilden: gleiches y (Toleranz 2) zusammen, oben nach unten, links nach rechts */
function zeilenBilden(zeichen: Zeichen[], schriften: Map<string, Schrift>): string[] {
  const stuecke: Stueck[] = [];
  let schrift: Schrift | null = null;
  let groesse = 0;
  let lauf = 0; // Zeilenabstand
  let skalaX = 1, skalaY = 1; // Skalierung aus Tm, BT setzt zurück
  let x = 0, y = 0; // Zeilenanfang
  let mx = 0, my = 0; // aktuelle Textposition
  const zeige = (text: string, leerVorher = false) => {
    const gezeichnet = zeichenAusText(text, schrift);
    const rand = gezeichnet.trim();
    const groesseSkaliert = groesse * Math.abs(skalaX);
    if (rand) stuecke.push({ x: mx, y: my, text: rand, groesse: groesseSkaliert, leerVorher });
    mx += gezeichnet.length * groesseSkaliert * 0.5;
  };
  let operate: Zeichen[] = [];
  for (const z of zeichen) {
    if (z.art !== "operator") { operate.push(z); continue; }
    const zahlen = operate.flatMap((o) => (o.art === "zahl" ? [o.wert] : []));
    switch (z.wert) {
      case "Td":
      case "TD": {
        x += (zahlen[0] ?? 0) * skalaX;
        y += (zahlen[1] ?? 0) * skalaY;
        mx = x;
        my = y;
        if (z.wert === "TD" && zahlen[1] != null) lauf = -zahlen[1]; // TD setzt den Zeilenabstand auf -ty
        break;
      }
      case "Tm": {
        skalaX = zahlen[0] ?? skalaX;
        skalaY = zahlen[3] ?? skalaY;
        x = zahlen[4] ?? x;
        y = zahlen[5] ?? y;
        mx = x;
        my = y;
        break;
      }
      case "BT": {
        skalaX = 1;
        skalaY = 1;
        break;
      }
      case "T*": {
        y -= lauf * skalaY;
        mx = x;
        my = y;
        break;
      }
      case "TL": {
        if (zahlen[0] != null) lauf = zahlen[0];
        break;
      }
      case "Tf": {
        const name = operate.find((o) => o.art === "name");
        if (name && name.art === "name") schrift = schriften.get(name.wert) ?? null;
        if (zahlen[0] != null) groesse = zahlen[0];
        break;
      }
      case "Tj": {
        const text = operate.findLast((o) => o.art === "text");
        if (text && text.art === "text") zeige(text.wert);
        break;
      }
      case "TJ": {
        const feld = operate.find((o) => o.art === "feld");
        if (feld && feld.art === "feld") {
          let leer = false;
          for (const w of feld.werte) {
            if (w.art === "text") {
              zeige(w.wert, leer);
              leer = false;
            } else if (w.art === "zahl") {
              mx -= (w.wert / 1000) * groesse * Math.abs(skalaX);
              if (w.wert < -200) leer = true; // sichtbarer Abstand: mindestens ein Leerzeichen
            }
          }
        }
        break;
      }
      case "'":
      case '"': {
        y -= lauf * skalaY;
        mx = x;
        my = y;
        const text = operate.findLast((o) => o.art === "text");
        if (text && text.art === "text") zeige(text.wert);
        break;
      }
    }
    operate = [];
  }
  // Zeilen: von oben nach unten (y fällt), Stücke innerhalb einer Zeile nach x
  stuecke.sort((a, b) => b.y - a.y || a.x - b.x);
  const zeilen: { y: number; stuecke: Stueck[] }[] = [];
  for (const s of stuecke) {
    const letzte = zeilen[zeilen.length - 1];
    if (letzte && Math.abs(letzte.y - s.y) <= 2) letzte.stuecke.push(s);
    else zeilen.push({ y: s.y, stuecke: [s] });
  }
  return zeilen.map((zeile) => {
    zeile.stuecke.sort((a, b) => a.x - b.x);
    let aus = "";
    let ende = Number.NaN;
    for (const s of zeile.stuecke) {
      const breite = s.groesse * 0.5; // Zeichenbreite, näherungsweise
      if (aus && !Number.isNaN(ende)) {
        const luecke = s.x - ende;
        if (luecke >= 4 * breite) aus += "  ";
        else if (luecke > breite || s.leerVorher) aus += " ";
      }
      aus += s.text;
      ende = s.x + s.text.length * s.groesse * 0.5;
    }
    return aus;
  });
}

/** Eine Zahl im Wörterbuch, direkt („/Width 1600") oder als Verweis auf ein eigenes Objekt („/Width 6 0 R") */
function zahlLesen(dict: string, name: string, text: string, objekte: Map<string, { start: number }>): number | null {
  const m = dict.match(new RegExp(`/${name}\\s+(\\d+)(?:\\s+(\\d+)\\s+R)?`));
  if (!m) return null;
  if (m[2] == null) return Number(m[1]);
  const ziel = objekte.get(`${m[1]} ${m[2]}`);
  const wert = ziel && text.slice(ziel.start, ziel.start + 40).match(/^\s*(\d+)/);
  return wert ? Number(wert[1]) : null;
}