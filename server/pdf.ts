// Gescannte Bons als PDF (z. B. vom Scanner in den Eingangsordner): die eingebetteten Seitenbilder herauslösen.
// Scanner legen jede Seite als ein JPEG (DCTDecode) ab. Das wird unverändert übernommen, ohne neu zu rendern.
// PDFs ohne Seitenbild (eBons mit Text) liest receipt-dash nicht (SPEC.md Abschnitt 1).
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
  const objekte = new Map<string, { start: number }>();
  const kopf = /(\d+)\s+(\d+)\s+obj\b/g;
  for (let m; (m = kopf.exec(text)); ) objekte.set(`${m[1]} ${m[2]}`, { start: m.index + m[0].length });

  const seiten: Buffer[] = [];
  for (const [, o] of objekte) {
    const dictEnde = text.indexOf("stream", o.start);
    const objEnde = text.indexOf("endobj", o.start);
    if (dictEnde < 0 || (objEnde >= 0 && objEnde < dictEnde)) continue;
    const dict = text.slice(o.start, dictEnde);
    if (!/\/Subtype\s*\/Image\b/.test(dict)) continue;
    const wert = (name: string) => zahlLesen(dict, name, text, objekte);
    const breite = wert("Width");
    const hoehe = wert("Height");
    if (!breite || !hoehe || Math.max(breite, hoehe) < MIN_KANTE) continue;

    let start = dictEnde + "stream".length;
    if (text[start] === "\r") start++;
    if (text[start] === "\n") start++;
    const laenge = wert("Length") ?? text.indexOf("endstream", start) - start;
    if (laenge <= 0) continue;
    let roh: Buffer = daten.subarray(start, start + laenge);

    const filter = [...(dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] ?? "").matchAll(/\/(\w+)/g)].map((f) => f[1]);
    try {
      if (filter[0] === "FlateDecode") {
        roh = inflateSync(roh);
        filter.shift();
      }
      if (filter[0] === "DCTDecode" && filter.length === 1) {
        seiten.push(Buffer.from(roh));
      } else if (filter.length === 0 && !/\/DecodeParms/.test(dict) && wert("BitsPerComponent") === 8) {
        // Unkomprimierte bzw. nur mit Flate gepackte Pixel
        const kanaele = /\/DeviceRGB/.test(dict) ? 3 : /\/DeviceGray/.test(dict) ? 1 : 0;
        if (kanaele && roh.length >= breite * hoehe * kanaele) {
          seiten.push(await sharp(roh, { raw: { width: breite, height: hoehe, channels: kanaele } }).png().toBuffer());
        }
      }
      // Andere Kodierungen (CCITT, JBIG2, JPX) kommen bei Farb- und Graustufenscans nicht vor
    } catch {
      // Defektes Bild: überspringen
    }
  }
  return seiten;
}

/** Eine Zahl im Wörterbuch, direkt („/Width 1600“) oder als Verweis auf ein eigenes Objekt („/Width 6 0 R“) */
function zahlLesen(dict: string, name: string, text: string, objekte: Map<string, { start: number }>): number | null {
  const m = dict.match(new RegExp(`/${name}\\s+(\\d+)(?:\\s+(\\d+)\\s+R)?`));
  if (!m) return null;
  if (m[2] == null) return Number(m[1]);
  const ziel = objekte.get(`${m[1]} ${m[2]}`);
  const wert = ziel && text.slice(ziel.start, ziel.start + 40).match(/^\s*(\d+)/);
  return wert ? Number(wert[1]) : null;
}
