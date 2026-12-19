// Bildvorverarbeitung mit sharp: drehen nach EXIF, verkleinern, Metadaten entfernen, Bon freistellen, in Abschnitte teilen.
import { createHash } from "node:crypto";
import sharp, { type Sharp } from "sharp";

export const MAX_KANTE = 2048;

export interface Bild {
  daten: Buffer;
  breite: number;
  hoehe: number;
}

export function pruefsumme(daten: Buffer | Uint8Array): string {
  return createHash("sha256").update(daten).digest("hex");
}

function istHeic(daten: Buffer): boolean {
  const marke = daten.subarray(4, 12).toString("latin1");
  return marke.startsWith("ftyp") && /heic|heix|hevc|hevx|mif1|msf1|heim|heis/.test(daten.subarray(8, 12).toString("latin1"));
}

/** HEIC dekodieren, wenn sharp es nicht kann (die vorgebauten sharp-Binärdateien lesen nur AVIF). */
async function heicZuSharp(daten: Buffer): Promise<Sharp> {
  const { default: decode } = (await import("heic-decode")) as unknown as {
    default: (o: { buffer: Buffer }) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
  };
  const bild = await decode({ buffer: daten });
  return sharp(Buffer.from(bild.data.buffer), { raw: { width: bild.width, height: bild.height, channels: 4 } });
}

/** Foto für die Ablage: nach EXIF gedreht, höchstens 2048 px an der langen Kante, JPEG ohne Metadaten. */
export async function normalisieren(daten: Buffer): Promise<Bild> {
  let bild: Sharp;
  try {
    bild = sharp(daten, { failOn: "none" });
    await bild.metadata();
    if (istHeic(daten)) {
      // Manche HEIC-Dateien liest sharp zwar als Metadaten, aber nicht die Pixel
      try {
        await sharp(daten).resize(8).raw().toBuffer();
      } catch {
        bild = await heicZuSharp(daten);
      }
    }
  } catch {
    if (!istHeic(daten)) throw new Error("Bildformat nicht lesbar");
    bild = await heicZuSharp(daten);
  }
  const { data, info } = await bild
    .rotate()
    .resize({ width: MAX_KANTE, height: MAX_KANTE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { daten: data, breite: info.width, hoehe: info.height };
}

export interface Rahmen {
  links: number;
  oben: number;
  breite: number;
  hoehe: number;
}

/**
 * Den Bon im Foto finden: das größte zusammenhängende helle, ungesättigte Gebiet. Liefert den Rahmen im Foto oder null,
 * wenn kein klarer Bon zu sehen ist (dann wird das ganze Foto genommen).
 */
export async function bonFinden(daten: Buffer): Promise<Rahmen | null> {
  const meta = await sharp(daten).metadata();
  const B = meta.width!;
  const H = meta.height!;
  const skala = Math.min(1, 320 / Math.max(B, H));
  const { data, info } = await sharp(daten)
    .resize({ width: Math.max(1, Math.round(B * skala)), height: Math.max(1, Math.round(H * skala)), fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const n = w * h;
  const hell = new Float32Array(n);
  const saettigung = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3]!;
    const g = data[i * 3 + 1]!;
    const b = data[i * 3 + 2]!;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    hell[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    saettigung[i] = max === 0 ? 0 : (max - min) / max;
  }
  // Scan auf weißem Grund (Scannerdeckel): Papier und Grund sind gleich hell. Dann zählt, was sich vom Grund abhebt.
  const grund = randHelligkeit(hell, w, h);
  if (grund >= 225) return rahmenAusAnteilen(inhaltFinden(hell, saettigung, w, h, grund), B, H);

  const schwelle = Math.max(otsu(hell), 110);
  const papier = new Uint8Array(n);
  for (let i = 0; i < n; i++) papier[i] = hell[i]! >= schwelle && saettigung[i]! < 0.28 ? 1 : 0;

  // Größtes zusammenhängendes Gebiet (4er-Nachbarschaft)
  const marke = new Int32Array(n);
  let bestes = { flaeche: 0, x0: 0, y0: 0, x1: 0, y1: 0, id: 0 };
  let id = 0;
  const stapel: number[] = [];
  for (let start = 0; start < n; start++) {
    if (!papier[start] || marke[start]) continue;
    id++;
    let flaeche = 0;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    stapel.push(start);
    marke[start] = id;
    while (stapel.length) {
      const p = stapel.pop()!;
      flaeche++;
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && papier[q] && !marke[q]) {
          marke[q] = id;
          stapel.push(q);
        }
      }
    }
    if (flaeche > bestes.flaeche) bestes = { flaeche, x0, y0, x1, y1, id };
  }
  if (bestes.flaeche < n * 0.04) return null;
  const bw = bestes.x1 - bestes.x0 + 1;
  const bh = bestes.y1 - bestes.y0 + 1;
  // Füllt das Papier fast das ganze Bild, gibt es nichts freizustellen
  if (bw > w * 0.92 && bh > h * 0.92) return null;
  return rahmenAusAnteilen({ x0: bestes.x0 / w, y0: bestes.y0 / h, x1: (bestes.x1 + 1) / w, y1: (bestes.y1 + 1) / h }, B, H);
}

/** Rahmen in Anteilen des Bildes (0 bis 1) mit etwas Rand in Pixel des Fotos umrechnen */
function rahmenAusAnteilen(a: { x0: number; y0: number; x1: number; y1: number } | null, B: number, H: number): Rahmen | null {
  if (!a) return null;
  const rand = 0.015;
  const x0 = Math.max(0, a.x0 - rand);
  const y0 = Math.max(0, a.y0 - rand);
  const x1 = Math.min(1, a.x1 + rand);
  const y1 = Math.min(1, a.y1 + rand);
  if (x1 - x0 > 0.95 && y1 - y0 > 0.95) return null;
  return {
    links: Math.round(x0 * B),
    oben: Math.round(y0 * H),
    breite: Math.max(1, Math.min(B - Math.round(x0 * B), Math.round((x1 - x0) * B))),
    hoehe: Math.max(1, Math.min(H - Math.round(y0 * H), Math.round((y1 - y0) * H))),
  };
}

/** Median der Helligkeit in einem Streifen knapp innerhalb des Bildrands (der äußerste Rand hat oft Scannerkanten) */
function randHelligkeit(hell: Float32Array, w: number, h: number): number {
  const werte: number[] = [];
  const dx = Math.max(1, Math.round(w * 0.03));
  const dy = Math.max(1, Math.round(h * 0.03));
  for (let x = dx; x < w - dx; x++) werte.push(hell[dy * w + x]!, hell[(h - 1 - dy) * w + x]!);
  for (let y = dy; y < h - dy; y++) werte.push(hell[y * w + dx]!, hell[y * w + w - 1 - dx]!);
  werte.sort((a, b) => a - b);
  return werte[werte.length >> 1] ?? 0;
}

/**
 * Bon auf hellem Grund: Pixel, die dunkler oder farbiger als der Grund sind (Schrift, getöntes Papier), über Spalten
 * und Zeilen aufsummieren und den zusammenhängenden Bereich mit dem meisten Inhalt nehmen. Kleine Lücken (Leerzeilen
 * im Bon) werden überbrückt, Staub und Scannerkanten fallen als kleine Bereiche weg.
 */
function inhaltFinden(hell: Float32Array, saettigung: Float32Array, w: number, h: number, grund: number) {
  const inhalt = new Uint8Array(w * h);
  const rx = Math.max(1, Math.round(w * 0.01));
  const ry = Math.max(1, Math.round(h * 0.01));
  for (let y = ry; y < h - ry; y++)
    for (let x = rx; x < w - rx; x++) {
      const i = y * w + x;
      inhalt[i] = hell[i]! < grund - 28 || saettigung[i]! > 0.15 ? 1 : 0;
    }
  const spalten = new Array<number>(w).fill(0);
  for (let i = 0; i < w * h; i++) spalten[i % w]! += inhalt[i]!;
  const sx = bereichMitMeistemInhalt(spalten, 2, Math.max(2, Math.round(w * 0.03)));
  if (!sx) return null;
  const zeilen = new Array<number>(h).fill(0);
  for (let y = 0; y < h; y++) for (let x = sx.von; x <= sx.bis; x++) zeilen[y]! += inhalt[y * w + x]!;
  const sy = bereichMitMeistemInhalt(zeilen, 1, Math.max(3, Math.round(h * 0.08)));
  if (!sy) return null;
  // Zu klein für einen Bon: lieber das ganze Bild
  if ((sx.bis - sx.von + 1) < w * 0.08 || (sy.bis - sy.von + 1) < h * 0.1) return null;
  return { x0: sx.von / w, y0: sy.von / h, x1: (sx.bis + 1) / w, y1: (sy.bis + 1) / h };
}

/** Zusammenhängende Läufe mit Wert ≥ mindestens (Lücken bis luecke überbrückt), der Lauf mit der größten Summe */
function bereichMitMeistemInhalt(werte: number[], mindestens: number, luecke: number): { von: number; bis: number } | null {
  let bester: { von: number; bis: number; summe: number } | null = null;
  let lauf: { von: number; bis: number; summe: number } | null = null;
  for (let i = 0; i <= werte.length; i++) {
    const v = werte[i] ?? 0;
    if (i < werte.length && v >= mindestens) {
      if (lauf && i - lauf.bis <= luecke) (lauf.bis = i), (lauf.summe += v);
      else {
        if (lauf && (!bester || lauf.summe > bester.summe)) bester = lauf;
        lauf = { von: i, bis: i, summe: v };
      }
    }
  }
  if (lauf && (!bester || lauf.summe > bester.summe)) bester = lauf;
  return bester;
}

function otsu(werte: Float32Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of werte) hist[Math.min(255, Math.max(0, Math.round(v)))]!++;
  const gesamt = werte.length;
  let summe = 0;
  for (let i = 0; i < 256; i++) summe += i * hist[i]!;
  let sumB = 0, wB = 0, bester = 0, schwelle = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = gesamt - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (summe - sumB) / wF;
    const zwischen = wB * wF * (mB - mF) ** 2;
    if (zwischen > bester) (bester = zwischen), (schwelle = t);
  }
  return schwelle;
}

export interface Abschnitt {
  bild: Buffer;
  /** Lage im Foto als Anteil der Höhe */
  oben: number;
  unten: number;
}

const ZIEL_BREITE = 896;

/**
 * Bild (meist der freigestellte Bon) für das Modell vorbereiten: als Ganzes oder in überlappende Abschnitte geteilt.
 * Ein Abschnitt ist höchstens 1,6-mal so hoch wie breit, damit die Schrift bei 1280 Bildtokens groß genug bleibt.
 * Schmale Abschnitte werden auf rund 900 px Breite hochskaliert.
 */
export async function abschnitte(
  foto: Buffer,
  rahmen: Rahmen | null,
  optionen: { teilen: boolean; ueberlappung?: number; verhaeltnis?: number; versatz?: number },
): Promise<Abschnitt[]> {
  const meta = await sharp(foto).metadata();
  const r = rahmen ?? { links: 0, oben: 0, breite: meta.width!, hoehe: meta.height! };
  const H = meta.height!;
  const ausschnitt = (oben: number, hoehe: number) => {
    let s = sharp(foto).extract({ left: r.links, top: oben, width: r.breite, height: hoehe });
    const skala = Math.min(2, ZIEL_BREITE / r.breite);
    if (skala > 1.1) s = s.resize({ width: Math.round(r.breite * skala), kernel: "lanczos3" });
    return s.jpeg({ quality: 92 }).toBuffer();
  };
  if (!optionen.teilen) {
    return [{ bild: await ausschnitt(r.oben, r.hoehe), oben: r.oben / H, unten: (r.oben + r.hoehe) / H }];
  }
  const hoeheAbschnitt = Math.min(r.hoehe, Math.round(r.breite * (optionen.verhaeltnis ?? 1.6)));
  const ueberlappung = Math.round(hoeheAbschnitt * (optionen.ueberlappung ?? 0.15));
  const schritt = Math.max(1, hoeheAbschnitt - ueberlappung);
  // Mit Versatz liegen die Schnitte an anderen Stellen: Zeilen, die sonst auf einer Schnittkante liegen, sind dann ganz zu sehen
  const starts = [0];
  for (let s = Math.round(schritt * (1 - (optionen.versatz ?? 0))); s < r.hoehe - hoeheAbschnitt; s += schritt) if (s > 0) starts.push(s);
  if (starts.at(-1)! < r.hoehe - hoeheAbschnitt) starts.push(r.hoehe - hoeheAbschnitt);
  const teile: Abschnitt[] = [];
  for (const s of starts) {
    const oben = r.oben + s;
    teile.push({ bild: await ausschnitt(oben, hoeheAbschnitt), oben: oben / H, unten: (oben + hoeheAbschnitt) / H });
  }
  return teile;
}

/** Senkrechter Bereich des Bons (oben/unten als Anteil der Fotohöhe), für Nachfragen an das Modell */
export async function bereich(foto: Buffer, rahmen: Rahmen | null, oben: number, unten: number): Promise<Buffer> {
  const meta = await sharp(foto).metadata();
  const H = meta.height!;
  const r = rahmen ?? { links: 0, oben: 0, breite: meta.width!, hoehe: H };
  const top = Math.max(0, Math.round(oben * H));
  const height = Math.max(1, Math.min(H - top, Math.round((unten - oben) * H)));
  let s = sharp(foto).extract({ left: r.links, top, width: r.breite, height });
  const skala = Math.min(2, ZIEL_BREITE / r.breite);
  if (skala > 1.1) s = s.resize({ width: Math.round(r.breite * skala), kernel: "lanczos3" });
  return s.jpeg({ quality: 92 }).toBuffer();
}

/** Ausschnitt um eine Zeile (y als Anteil der Fotohöhe) für die Prüfliste. */
export async function zeilenausschnitt(foto: Buffer, y: number, rahmen: Rahmen | null, hoeheAnteil = 0.05): Promise<Buffer> {
  const meta = await sharp(foto).metadata();
  const H = meta.height!;
  const r = rahmen ?? { links: 0, oben: 0, breite: meta.width!, hoehe: H };
  const hoehe = Math.max(24, Math.round(H * hoeheAnteil));
  const oben = Math.max(0, Math.min(H - hoehe, Math.round(y * H - hoehe / 2)));
  return sharp(foto)
    .extract({ left: r.links, top: oben, width: r.breite, height: Math.min(hoehe, H - oben) })
    .resize({ width: Math.min(720, r.breite * 2), withoutEnlargement: false })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/** Seitenverhältnis Höhe : Breite */
export function verhaeltnis(r: { breite: number; hoehe: number }): number {
  return r.hoehe / r.breite;
}

export async function vorschau(foto: Buffer, breite = 480): Promise<Buffer> {
  return sharp(foto).resize({ width: breite, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
}


/** Der freigestellte Bon als Bild für die Prüfliste: dort scrollt die Oberfläche zur geschätzten Zeile. */
export async function bonAusschnitt(foto: Buffer, rahmen: Rahmen | null, breite = 560): Promise<Buffer> {
  const meta = await sharp(foto).metadata();
  const r = rahmen ?? { links: 0, oben: 0, breite: meta.width!, hoehe: meta.height! };
  return sharp(foto)
    .extract({ left: r.links, top: r.oben, width: r.breite, height: r.hoehe })
    .resize({ width: Math.min(breite, r.breite * 2) })
    .jpeg({ quality: 80 })
    .toBuffer();
}
