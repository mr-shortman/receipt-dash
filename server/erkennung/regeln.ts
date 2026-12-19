// Schritte 2 und 3: Rohantwort umrechnen, Pfand und Rabatte an festen Mustern erkennen.
// Die Art, die das Modell angibt, ist nur ein Vorschlag und wird als artModell aufbewahrt.
import { betragZuCent, datumAusText, kennzeichenNormalisieren, mengeAusText, packungAusText, satzAusText, uhrzeitAusText, zahlartAusText } from "./umrechnen.ts";
import type { Art, Bon, Position, RohBon, RohMwst, Steuerzeile } from "./typen.ts";

const PFANDRUECKGABE = /leergut|pfand\s*-?\s*(r(ü|ue|u)ck|bon|gutschr|zur(ü|ue)ck|retour)|r(ü|ue)cknahme|pfandbon|leerg/i;
const PFAND = /pfand|einweg|mehrweg|(^|\s)pf\.?(\s|$)/i;
const BONRABATT = /auf\s+(den\s+)?(ges(amten|\.)?\s+)?einkauf|bon-?rabatt|warenkorb|gesamtrabatt|auf\s+alles|mitarbeiter|treue|einkaufs?gutschein|bonus\s*-?coupon|\d+\s*%\s*auf\s+(den|ihren)/i;

/** Steuersätze, die auf deutschen Bons vorkommen (auch 5 und 16 aus der Zeit der Senkung 2020, 10,7 für Landwirte) */
const SAETZE = [0, 5, 5.5, 7, 9.5, 10.7, 16, 19];

/** Zeilen, die das Modell manchmal als Position liefert, die aber keine sind */
const KEINE_POSITION =
  /^\s*(posten|summe|zwischensumme|zu zahlen|gesamt(summe)?|total|bar|r(ü|ue)ckgeld|wechselgeld|gegeben|ec[- ]?karte|kartenzahlung|girocard|mwst|netto|brutto|umsatz)\b|payback|f(ü|ue)r ihren einkauf|punkte erhalten|nicht rabattberechtigt/i;

export function keinePosition(text: string, cent: number): boolean {
  return KEINE_POSITION.test(text ?? "") || (cent === 0 && /posten|summe/i.test(text ?? ""));
}

/**
 * Eine Zeile der MwSt-Tabelle lesen und prüfen. Liefert null, wenn sie keine sein kann (Satz unüblich, Kennzeichen zu lang).
 * Vertauschte Spalten werden repariert: Das Modell schreibt bei „NETTO MwSt UMSATZ“ gern Netto als Brutto.
 */
export function steuerzeileLesen(z: RohMwst, ersatzKennzeichen?: string): Steuerzeile | null {
  const kzRoh = (z.kennzeichen ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Kennzeichen unlesbar (das Modell schrieb die Spaltenüberschrift „MwSt“ hinein): nur mit Ersatz aus den Positionen
  const kennzeichen = kzRoh.length >= 1 && kzRoh.length <= 2 ? kzRoh[0]! : ersatzKennzeichen;
  if (!kennzeichen) return null;
  const satz = satzAusText(z.satz);
  if (satz == null || !SAETZE.includes(satz)) return null;
  const b = betragZuCent(z.brutto);
  const n = betragZuCent(z.netto);
  const s = betragZuCent(z.steuer);
  if (b == null) return null;
  const steuerAus = (brutto: number) => Math.round((brutto * satz) / (100 + satz));
  const nah = (a: number, c: number) => Math.abs(a - c) <= 1;
  // Alle drei gelesen: die Zuordnung suchen, bei der Netto + Steuer = Brutto und die Steuer zum Satz passt
  if (n != null && s != null) {
    const werte = [n, s, b];
    for (const [ni, si, bi] of [[0, 1, 2], [2, 1, 0], [0, 2, 1], [1, 0, 2], [2, 0, 1], [1, 2, 0]] as const) {
      const [netto, steuer, brutto] = [werte[ni]!, werte[si]!, werte[bi]!];
      if (netto + steuer === brutto && (satz === 0 || nah(steuerAus(brutto), steuer))) return { kennzeichen, satz, netto, steuer, brutto, gelesen: true };
    }
  }
  if (s != null && satz > 0) {
    if (nah(steuerAus(b), s)) return { kennzeichen, satz, netto: b - s, steuer: s, brutto: b, gelesen: n != null };
    // „Brutto“ ist in Wahrheit Netto
    if (nah(steuerAus(b + s), s)) return { kennzeichen, satz, netto: b, steuer: s, brutto: b + s, gelesen: true };
  }
  return { kennzeichen, satz, netto: 0, steuer: 0, brutto: b, gelesen: false };
}

export interface MitLage {
  foto: number;
  y: number | null;
}

/** Rohantwort (schon aus allen Fotos und Abschnitten zusammengeführt) in einen Bon mit Cent-Beträgen. */
export function umrechnen(roh: RohBon, lagen: MitLage[]): Bon {
  const steuer: Steuerzeile[] = [];
  for (const z of roh.mwst_tabelle ?? []) {
    const zeile = steuerzeileLesen(z);
    if (zeile && !steuer.some((s) => s.kennzeichen === zeile.kennzeichen)) steuer.push(zeile);
  }
  // Zeilen ohne lesbares Kennzeichen: Fehlt genau ein Buchstabe, der bei den Positionen steht, gehört er zu ihnen
  const anPositionen = new Set(roh.positionen.map((p) => (p.mwst ?? "").toUpperCase().replace(/[^A-Z]/g, "")[0]).filter((b): b is string => !!b));
  const fehlend = [...anPositionen].filter((b) => !steuer.some((s) => s.kennzeichen === b));
  if (fehlend.length === 1) {
    for (const z of roh.mwst_tabelle ?? []) {
      if (steuerzeileLesen(z)) continue;
      const zeile = steuerzeileLesen(z, fehlend[0]);
      if (zeile && !steuer.some((s) => s.kennzeichen === zeile.kennzeichen || s.satz === zeile.satz)) steuer.push(zeile);
    }
  }
  const buchstaben = steuer.map((s) => s.kennzeichen);

  const positionen: Position[] = [];
  roh.positionen.forEach((p, i) => {
    const preis = betragZuCent(p.preis);
    if (preis == null) return;
    const lage = lagen[i] ?? { foto: 0, y: null };
    let text = (p.text ?? "").replace(/\s+/g, " ").trim();
    let zusatz = p.zusatz?.trim() || null;
    let menge: Position["menge"] = null;
    let einheit: Position["einheit"] = null;
    let einzelpreis: Position["einzelpreis"] = null;
    // Mengenangabe zuerst in der Zusatzzeile, sonst im Text selbst („Rosenm.Pizzam 1,59 € x 2“)
    const ausZusatz = zusatz ? mengeAusText(zusatz) : null;
    const ausText = ausZusatz ? null : mengeAusText(text);
    const gefunden = ausZusatz ?? ausText;
    if (gefunden) {
      ({ menge, einheit, einzelpreis } = gefunden.menge);
      if (ausText && ausText.rest) {
        zusatz = ausText.treffer;
        text = ausText.rest;
      }
    }
    // Das Modell macht aus der Zusatzzeile („1,152 kg x 1,49 EUR/kg“) manchmal eine eigene Position mit demselben Preis
    const vorige = positionen.at(-1);
    if (ausText && !ausText.rest.replace(/[^a-zA-Zäöü]/g, "") && vorige && !vorige.zusatz && (vorige.preis === preis || vorige.preis === 0)) {
      vorige.zusatz = ausText.treffer;
      ({ menge: vorige.menge, einheit: vorige.einheit, einzelpreis: vorige.einzelpreis } = ausText.menge);
      vorige.preis = preis;
      return;
    }
    const gedruckt = kennzeichenNormalisieren(p.mwst, buchstaben);
    positionen.push({
      reihenfolge: positionen.length,
      foto: lage.foto,
      y: lage.y,
      rohtext: (p.text ?? "").trim(),
      text,
      zusatz,
      preis,
      kennzeichen: gedruckt,
      kennzeichenGedruckt: gedruckt != null,
      satz: null,
      art: "artikel",
      artModell: p.art ?? null,
      menge,
      einheit,
      einzelpreis,
      packung: packungAusText(text),
      bezug: null,
    });
  });

  return {
    markt: roh.markt?.trim() || null,
    adresse: roh.adresse?.trim() || null,
    datum: datumAusText(roh.datum),
    uhrzeit: uhrzeitAusText(roh.uhrzeit) ?? uhrzeitAusText(roh.datum),
    zahlart: zahlartAusText(roh.zahlart),
    summe: betragZuCent(roh.summe),
    posten: roh.posten && /^\d{1,3}$/.test(roh.posten.trim()) ? Number(roh.posten.trim()) : null,
    positionen: regelnAnwenden(positionen),
    steuer,
  };
}

/** Art jeder Position nach festen Mustern; Rabatt und Pfand bekommen ihren Artikel als Bezug. */
export function regelnAnwenden(positionen: Position[]): Position[] {
  let letzterArtikel: number | null = null;
  for (const [i, p] of positionen.entries()) {
    const text = `${p.text} ${p.zusatz ?? ""}`;
    let art: Art;
    if (PFANDRUECKGABE.test(text) || (PFAND.test(text) && p.preis < 0)) art = "pfandrueckgabe";
    else if (PFAND.test(text)) art = "pfand";
    else if (p.preis < 0) art = BONRABATT.test(text) || letzterArtikel == null ? "bonrabatt" : "rabatt";
    else art = "artikel";
    p.art = art;
    p.bezug = art === "rabatt" || art === "pfand" ? letzterArtikel : null;
    if (art === "artikel") letzterArtikel = i;
    // Rabatt und Pfand ohne gedrucktes Kennzeichen gehören in die Steuergruppe ihres Artikels
    if (p.bezug != null && !p.kennzeichen && art === "rabatt") p.kennzeichen = positionen[p.bezug]!.kennzeichen;
  }
  return positionen;
}
