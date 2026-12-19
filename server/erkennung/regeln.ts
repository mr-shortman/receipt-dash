// Schritte 2 und 3: Rohantwort umrechnen, Pfand und Rabatte an festen Mustern erkennen.
// Die Art, die das Modell angibt, ist nur ein Vorschlag und wird als artModell aufbewahrt.
import { betragZuCent, datumAusText, kennzeichenNormalisieren, mengeAusText, packungAusText, satzAusText, uhrzeitAusText, zahlartAusText } from "./umrechnen.ts";
import type { Art, Bon, Position, RohBon, RohMwst, Steuerzeile } from "./typen.ts";

const PFANDRUECKGABE = /leergut|pfand\s*-?\s*(r(ü|ue|u)ck|bon|gutschr|zur(ü|ue)ck|retour)|r(ü|ue)cknahme|pfandbon|leerg/i;
const PFAND = /pfand|einweg|mehrweg|(^|\s)pf\.?(\s|$)/i;
const BONRABATT = /auf\s+(den\s+)?(ges(amten|\.)?\s+)?einkauf|bon-?rabatt|warenkorb|gesamtrabatt|auf\s+alles|mitarbeiter|treue|einkaufs?gutschein|bonus\s*-?coupon|\d+\s*%\s*auf\s+(den|ihren)/i;

/** Steuersätze, die auf deutschen Bons vorkommen (auch 5 und 16 aus der Zeit der Senkung 2020, 10,7 für Landwirte) */
const SAETZE = [0, 5, 5.5, 7, 9.5, 10.7, 16, 19];

/** Zeilen, die das Modell manchmal als Position liefert, die aber keine sind: Summenzeilen, MwSt-Tabelle, Zahlung, Kartenbeleg, Fußzeile */
const KEINE_POSITION = new RegExp(
  [
    String.raw`^\s*(posten|summe|zwischensumme|zu zahlen|gesamt(summe|betrag)?|endbetrag|total|bar(zahlung)?|r(ü|ue)ckgeld|wechselgeld|gegeben|ec[- ]?(karte|cash)|kartenzahlung|girocard|mwst|netto|brutt?o?|umsatz|steuer(n|nummer|-?nr)?)\b`,
    // Kartenbeleg und Fußzeile
    String.raw`^\s*(zahlung(sart)?|bezahlung|contactless|kontaktlos|mastercard|visa|maestro|terminal(-?id|nummer)?|ta-?nr|trace|beleg-?nr|belegnummer|kundenbeleg|bon-?id|id:|u?st\.?-?id|uid|tse|signatur|seriennummer|pr(ü|ue)fwert|datum|uhrzeit|kasse|kassierer|pan|emv|aid\d*|vu-?nr|genehmigungs?(-?nr)?|vertragsnummer|kartenfolge\w*|betrag|anz\.?\s*art|gesamtersparnis|bitte|vielen dank|typ|prozent|as-?proc|capt|karte\s*\d|eur\s+\d)\b`,
    // Uhrzeit vom Kartenbeleg („19:19 Uhr“)
    String.raw`^\s*\d{1,2}:\d{2}(:\d{2})?\s*(uhr)?\s*$`,
    // Tara-Zeile einer Waage, MwSt-Spaltenkopf mit Lesefehler („M Must“)
    String.raw`^\s*[ty]ara\b`,
    String.raw`^\s*(ust|transaktions-?nr\.?|promotion|kundenbeleg|tankstellen-?nr)\b`,
    // Adresse aus dem Kopf („Ettaler Str. 3“, „82496 Oberau“) und Zeilen nur aus Zahlen („21,01 1,47“)
    String.raw`(str(\.|a(ß|ss)e)|weg|platz|allee)\s*\d{1,4}\s*[a-z]?\s*$`,
    String.raw`^\s*\d{5}\s+\p{Lu}\p{Ll}+\s*$`,
    String.raw`^[\s\d.,:/%*#+=-]*$`,
    String.raw`^\s*\w?\s*m[wu]st\b`,
    // Zeile der MwSt-Tabelle: Kennzeichen, Satz in Prozent und nur noch Zahlen („1 7,00% 27,06 1,90 28,96“)
    String.raw`^\s*\S{0,3}\s*[:=]?\s*\d{1,2}([,.]\d{1,2})?\s*%[\d.,\s]*$`,
    String.raw`payback|f(ü|ue)r ihren einkauf|punkte erhalten|nicht rabattberechtigt|bondatum entspricht`,
  ].join("|"),
  "iu",
);

/** Zusatzzeile ohne eigenen Betrag: Rabatt schon im Preis darüber („30,00% Rabatt 4,99 -> 3,49“), Netto- oder Tara-Angabe */
const NUR_ZUSATZ = /^\s*(\d{1,3}[,.]\d{1,2}\s*%\s*rabatt|netto\s+\d|tara\b|preis\s*:)/i;

export function keinePosition(text: string, cent: number): boolean {
  return KEINE_POSITION.test(text ?? "") || (cent === 0 && /posten|summe/i.test(text ?? ""));
}

/** Kennzeichen einer MwSt-Zeile: vorn im Text, ohne Satz („A:19,00%“ → A, „02 = 7.00 %“ → 2). Ein Text, der nur ein Satz ist, hat keins. */
function kennzeichenAusZeile(text: string): string | null {
  const vorn = text.replace(/\d{1,2}(?:[.,]\d{1,2})?\s*%.*$/, "").split(/[:=\s]+/).find((t) => t.trim()) ?? "";
  let k = vorn.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^\d+$/.test(k)) k = String(Number(k));
  return k.length >= 1 && k.length <= 2 ? k[0]! : null;
}

/**
 * Eine Zeile der MwSt-Tabelle lesen und prüfen. Liefert null, wenn sie keine sein kann (Satz unüblich, Kennzeichen zu lang).
 * Vertauschte Spalten werden repariert: Das Modell schreibt bei „NETTO MwSt UMSATZ“ gern Netto als Brutto.
 */
export function steuerzeileLesen(z: RohMwst, ersatzKennzeichen?: string): Steuerzeile | null {
  // Kennzeichen unlesbar (das Modell schrieb die Spaltenüberschrift „MwSt“ oder den Satz hinein): nur mit Ersatz aus den Positionen
  const kennzeichen = kennzeichenAusZeile(z.kennzeichen ?? "") ?? ersatzKennzeichen;
  if (!kennzeichen) return null;
  const b = betragZuCent(z.brutto);
  const n = betragZuCent(z.netto);
  const s = betragZuCent(z.steuer);
  if (b == null || b <= 0) return null;
  // Satz aus der Spalte Satz oder aus dem Kennzeichen („A:19,00%“). Steht dort Unsinn (das Modell rutscht gern in die
  // Netto-Spalte: „37,8“), ergibt er sich aus den Beträgen.
  const prozentImKz = /(\d{1,2}(?:[.,]\d{1,2})?)\s*%/.exec(z.kennzeichen ?? "");
  const gelesen = [satzAusText(z.satz), prozentImKz ? satzAusText(prozentImKz[1]) : null].filter((x): x is number => x != null && SAETZE.includes(x));
  for (const satz of gelesen) {
    const zeile = stimmigeZeile(kennzeichen, satz, n, s, b);
    if (zeile) return zeile;
  }
  // Ohne lesbaren Satz nur die heute üblichen; 5, 16 und 10,7 müssen gedruckt sein
  for (const satz of [7, 19]) {
    const zeile = stimmigeZeile(kennzeichen, satz, n, s, b);
    if (zeile) return zeile;
  }
  const satz = gelesen[0];
  if (satz == null) return null;
  return { kennzeichen, satz, netto: 0, steuer: 0, brutto: b, gelesen: false };
}

/** Passen Netto, Steuer und Brutto zum Satz? Vertauschte Spalten werden dabei richtiggestellt. */
function stimmigeZeile(kennzeichen: string, satz: number, n: number | null, s: number | null, b: number): Steuerzeile | null {
  const steuerAus = (brutto: number) => Math.round((brutto * satz) / (100 + satz));
  const nah = (a: number, c: number) => Math.abs(a - c) <= 1;
  // Alle drei gelesen: die Zuordnung suchen, bei der Netto + Steuer = Brutto und die Steuer zum Satz passt
  if (n != null && s != null) {
    const werte = [n, s, b];
    for (const [ni, si, bi] of [[0, 1, 2], [2, 1, 0], [0, 2, 1], [1, 0, 2], [2, 0, 1], [1, 2, 0]] as const) {
      const [netto, steuer, brutto] = [werte[ni]!, werte[si]!, werte[bi]!];
      if (netto + steuer === brutto && (satz === 0 ? steuer === 0 : nah(steuerAus(brutto), steuer))) return { kennzeichen, satz, netto, steuer, brutto, gelesen: true };
    }
  }
  if (s != null && satz > 0) {
    if (nah(steuerAus(b), s)) return { kennzeichen, satz, netto: b - s, steuer: s, brutto: b, gelesen: n != null };
    // „Brutto“ ist in Wahrheit Netto
    if (nah(steuerAus(b + s), s)) return { kennzeichen, satz, netto: b, steuer: s, brutto: b + s, gelesen: true };
  }
  // Nur Netto und Brutto
  if (n != null && s == null && n < b && nah(steuerAus(b), b - n)) return { kennzeichen, satz, netto: n, steuer: b - n, brutto: b, gelesen: true };
  return null;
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
  let zusatzFuerNaechste: string | null = null;
  roh.positionen.forEach((p, i) => {
    const preis = betragZuCent(p.preis);
    if (preis == null) return;
    // Zusatzzeile ohne eigenen Betrag: an den Artikel darüber hängen, keine Position
    if (NUR_ZUSATZ.test(p.text ?? "") && preis >= 0 && positionen.length) {
      const vorige = positionen.at(-1)!;
      vorige.zusatz = vorige.zusatz ? `${vorige.zusatz}; ${p.text.trim()}` : p.text.trim();
      return;
    }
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
    // Das Modell macht aus der Zusatzzeile („1,152 kg x 1,49 EUR/kg“) manchmal eine eigene Position
    const vorige = positionen.at(-1);
    const nurMenge = ausText && !ausText.rest.replace(/[^a-zA-Zäöü]/g, "");
    if (nurMenge) {
      const gesamt = ausText.menge.einzelpreis != null ? Math.round(ausText.menge.menge * ausText.menge.einzelpreis) : null;
      // Mit demselben Preis wie der Artikel darüber (oder der hatte keinen): gehört zu ihm
      if (vorige && !vorige.zusatz && (vorige.preis === preis || vorige.preis === 0 || vorige.preis === gesamt)) {
        vorige.zusatz = ausText.treffer;
        ({ menge: vorige.menge, einheit: vorige.einheit, einzelpreis: vorige.einzelpreis } = ausText.menge);
        if (vorige.preis === 0) vorige.preis = preis;
        return;
      }
      const naechste = roh.positionen[i + 1];
      // Mengenzeile über dem Artikel (Alnatura: „2 X 2,99 EUR“, darunter „Kokos Mango 5,98“)
      if (gesamt != null && naechste && betragZuCent(naechste.preis) === gesamt && !mengeAusText(naechste.text ?? "")) {
        zusatzFuerNaechste = ausText.treffer;
        return;
      }
      // Als Preis steht nur der Grundpreis oder die Menge da („0,712 x 5,03 EUR“ mit 5,03): eine Angabe zum Artikel darüber
      if (vorige && gesamt != null && preis !== gesamt) {
        vorige.zusatz ??= ausText.treffer;
        if (vorige.menge == null) ({ menge: vorige.menge, einheit: vorige.einheit, einzelpreis: vorige.einzelpreis } = ausText.menge);
        return;
      }
    }
    if (zusatzFuerNaechste && !zusatz) {
      zusatz = zusatzFuerNaechste;
      const z = mengeAusText(zusatz);
      if (z) ({ menge, einheit, einzelpreis } = z.menge);
    }
    zusatzFuerNaechste = null;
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

  // Zeilen ohne Betrag (Überschriften, Leerzeilen der Abschrift) zählen nicht
  const mitBetrag = positionen.filter((p) => p.preis !== 0);
  // Ist die Summe nach k Zeilen schon erreicht, liegt der Rest unter SUMME (Zahlung, MwSt-Tabelle, Fußzeile)
  const summe = betragZuCent(roh.summe);
  let bis = mitBetrag.length;
  if (summe != null && summe > 0) {
    let laufend = 0;
    for (let k = 0; k < mitBetrag.length - 1; k++) {
      laufend += mitBetrag[k]!.preis;
      if (laufend === summe) {
        bis = k + 1;
        break;
      }
    }
  }
  const behalten = mitBetrag.slice(0, bis);
  behalten.forEach((p, i) => (p.reihenfolge = i));

  return {
    markt: roh.markt?.trim() || null,
    adresse: roh.adresse?.trim() || null,
    datum: datumAusText(roh.datum),
    uhrzeit: uhrzeitAusText(roh.uhrzeit) ?? uhrzeitAusText(roh.datum),
    zahlart: zahlartAusText(roh.zahlart),
    summe: betragZuCent(roh.summe),
    posten: roh.posten && /^\d{1,3}$/.test(roh.posten.trim()) ? Number(roh.posten.trim()) : null,
    positionen: regelnAnwenden(behalten),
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
