// Schritt 2: Text vom Bon in Zahlen. Kein Modell, nur feste Muster.
import { betragZuCent } from "../../shared/geld.ts";
import type { Einheit } from "./typen.ts";

export { betragZuCent };

const ZAHL = String.raw`\d+(?:[.,]\d+)?`;
const zahl = (s: string) => Number(s.replace(",", "."));

/**
 * Datum wie gedruckt in ISO. Versteht 18.12.26, 18.12.2026, 18-12-2026, 18/12/26, 2026-12-18 und Datum mit Uhrzeit dahinter.
 * Zweistellige Jahre gelten als 20xx.
 */
export function datumAusText(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  let tag: number, monat: number, jahr: number;
  const iso = /(?<!\d)(20\d{2})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(t);
  const de = /(?<![\d-])(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})(?![\d-])/.exec(t);
  if (de && !(iso && iso.index < de.index)) {
    tag = Number(de[1]);
    monat = Number(de[2]);
    jahr = Number(de[3]);
    if (jahr < 100) jahr += 2000;
  } else if (iso) {
    jahr = Number(iso[1]);
    monat = Number(iso[2]);
    tag = Number(iso[3]);
  } else return null;
  if (monat < 1 || monat > 12 || tag < 1 || tag > 31) return null;
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (d.getUTCMonth() !== monat - 1) return null;
  return `${jahr}-${String(monat).padStart(2, "0")}-${String(tag).padStart(2, "0")}`;
}

/** „14:42“, „14:42:27“ oder „14.42 Uhr“ in „14:42“ */
export function uhrzeitAusText(text: string | null | undefined): string | null {
  if (!text) return null;
  // Doppelpunkt zuerst; ein Punkt nur außerhalb eines Datums („18.12.26 14:42“ ist nicht 12:26)
  const m =
    /(?<![\d.:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d,])/.exec(text) ?? /(?<![\d.:])([01]?\d|2[0-3])\.([0-5]\d)(?![\d.,])/.exec(text);
  if (!m) return null;
  return `${m[1]!.padStart(2, "0")}:${m[2]}`;
}

export function zahlartAusText(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/\bbar\b|bargeld|^bar/.test(t)) return "bar";
  if (/ec|karte|giro|visa|master|kredit|maestro|debit|kontaktlos|v pay|vpay|amex|apple|google pay|nfc/.test(t)) return "karte";
  if (/gutschein|wertbon/.test(t)) return "gutschein";
  return "sonstiges";
}

export interface Menge {
  menge: number;
  einheit: Einheit;
  /** Preis je Einheit in Cent, darf Bruchteile haben (Kraftstoff 1,789 €/l) */
  einzelpreis: number | null;
}

/**
 * Mengenangaben aus Zusatzzeile oder Text:
 * „1,152 kg x 1,49 EUR/kg“, „SUPER E10 42,13 l x 1,789 EUR/l“, „2 x 0,99“, „2 Stk x 0,99“, „1,59 € x 2“.
 * Liefert die Menge und den Text ohne die Mengenangabe.
 */
export function mengeAusText(text: string): { menge: Menge; rest: string; treffer: string } | null {
  // Gewicht oder Volumen mal Grundpreis
  const gewicht = new RegExp(String.raw`(${ZAHL})\s*(kg|l|ltr|liter)\s*[x×*]\s*(${ZAHL})\s*(?:EUR|€)?\s*/\s*(kg|l|ltr|liter)`, "i").exec(text);
  if (gewicht) {
    const einheit: Einheit = /^k/i.test(gewicht[2]!) ? "kg" : "l";
    const einzel = zahl(gewicht[3]!) * 100;
    return { menge: { menge: zahl(gewicht[1]!), einheit, einzelpreis: Math.round(einzel * 1000) / 1000 }, rest: schneide(text, gewicht), treffer: gewicht[0].trim() };
  }
  // „1,59 € x 2“: Stückpreis mal Anzahl
  const preisMalAnzahl = new RegExp(String.raw`(\d+,\d{2})\s*(?:EUR|€)?\s*[x×*]\s*(\d{1,3})(?![\d,.])`, "i").exec(text);
  if (preisMalAnzahl) {
    return {
      menge: { menge: Number(preisMalAnzahl[2]), einheit: "stk", einzelpreis: betragZuCent(preisMalAnzahl[1]!) },
      rest: schneide(text, preisMalAnzahl),
      treffer: preisMalAnzahl[0].trim(),
    };
  }
  // Denns und VollCorner: „3,000 x 1,99 EUR“ (Stück, mit Nachkommastellen gedruckt) und „0,712 x 5,03 EUR“ (Gewicht ohne Einheit)
  const dreiStellen = new RegExp(String.raw`(?:^|\s)(\d{1,3}[,.]\d{3})\s*[x×*]\s*(\d+,\d{2})(?:\s*(?:EUR|€))?(?!\s*/)`, "i").exec(text);
  if (dreiStellen) {
    const menge = zahl(dreiStellen[1]!);
    return {
      menge: { menge, einheit: Number.isInteger(menge) ? "stk" : "kg", einzelpreis: betragZuCent(dreiStellen[2]!) },
      rest: schneide(text, dreiStellen),
      treffer: dreiStellen[0].trim(),
    };
  }
  // „2 x 0,99“ oder „2 Stk x 0,99“
  const anzahlMalPreis = new RegExp(String.raw`(?:^|\s)(\d{1,3})\s*(?:st(?:k|ück)?\.?\s*)?[x×*]\s*(\d+,\d{2})(?:\s*(?:EUR|€))?`, "i").exec(text);
  if (anzahlMalPreis) {
    return {
      menge: { menge: Number(anzahlMalPreis[1]), einheit: "stk", einzelpreis: betragZuCent(anzahlMalPreis[2]!) },
      rest: schneide(text, anzahlMalPreis),
      treffer: anzahlMalPreis[0].trim(),
    };
  }
  return null;
}

function schneide(text: string, m: RegExpExecArray): string {
  return (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
}

/**
 * Packungsgröße aus dem Artikeltext, umgerechnet in kg, l oder Stück:
 * „500G“ → 0,5 kg, „1,5L“ → 1,5 l, „6X1,5L“ → 9 l, „250ML“ → 0,25 l, „10ST“ → 10 Stück.
 * Prozentangaben („3,8%“) zählen nicht.
 */
export function packungAusText(text: string): { menge: number; einheit: Einheit } | null {
  const re = new RegExp(String.raw`(?:(\d{1,2})\s*[x×]\s*)?(${ZAHL})\s*(kg|g|gr|l|ltr|ml|cl|st|stk|stück|er)(?![a-zäöüß%])`, "gi");
  let treffer: { menge: number; einheit: Einheit } | null = null;
  for (const m of text.matchAll(re)) {
    const faktor = m[1] ? Number(m[1]) : 1;
    const wert = zahl(m[2]!);
    if (!(wert > 0)) continue;
    const e = m[3]!.toLowerCase();
    let menge: number, einheit: Einheit;
    if (e === "kg") (menge = wert), (einheit = "kg");
    else if (e === "g" || e === "gr") (menge = wert / 1000), (einheit = "kg");
    else if (e === "l" || e === "ltr") (menge = wert), (einheit = "l");
    else if (e === "ml") (menge = wert / 1000), (einheit = "l");
    else if (e === "cl") (menge = wert / 100), (einheit = "l");
    else (menge = wert), (einheit = "stk");
    // Ein Liter-Wert über 30 ist eher eine Artikelnummer, ein Gewicht über 25 kg ebenso
    if ((einheit === "l" && menge > 30) || (einheit === "kg" && menge > 25) || (einheit === "stk" && menge > 500)) continue;
    treffer = { menge: Math.round(menge * faktor * 100000) / 100000, einheit };
  }
  return treffer;
}

/**
 * Steuerkennzeichen wie gedruckt („A“, „AW“, „*B“, „B*“, „1“) auf den Buchstaben bringen, der in der MwSt-Tabelle vorkommt.
 * Ohne Tabelle gilt der erste Buchstabe.
 */
export function kennzeichenNormalisieren(roh: string | null | undefined, bekannte: Iterable<string>): string | null {
  if (!roh) return null;
  let zeichen = roh.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!zeichen) return null;
  // Rein numerische Kennzeichen ohne führende Null: „02“ (Dehner) ist dasselbe wie „2“
  if (/^\d+$/.test(zeichen)) zeichen = String(Number(zeichen));
  const menge = new Set(bekannte);
  for (const z of zeichen) if (menge.has(z)) return z;
  return menge.size ? null : zeichen[0]!;
}

/** „7“, „7,0“, „19 %“, „7.00“ in Prozent als Zahl */
export function satzAusText(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /(\d{1,2}(?:[.,]\d{1,2})?)/.exec(text);
  if (!m) return null;
  const s = zahl(m[1]!);
  return s >= 0 && s < 30 ? s : null;
}

/** Text für den Vergleich von Bonzeilen: Kleinbuchstaben, Umlaute vereinfacht, nur Buchstaben, Ziffern und ein Leerzeichen. */
export function textNormalisieren(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9%,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
