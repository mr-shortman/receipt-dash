// Demo-Daten: füllt eine frische Datenbank mit 12 Monaten plausibler Einkäufe, damit die
// Ansichten „Märkte“ und „Preise & Inflation“ etwas zeigen.
//
//   node --disable-warning=ExperimentalWarning eval/demo-daten.ts --daten demo [--monate 12] [--seed 1] [--neu]
//
// --monate 12 erzeugt den Verlauf „12 Monate zurück plus aktueller Monat“ (bei heutigem Dezember
// also 2025-12 bis 2026-12): der älteste Monat dient als Basis für die Jahresinflation.
// Jeder Bon läuft durch die echten Funktionen (umrechnen, steuerErgaenzen, pruefen, ergebnisSpeichern);
// die Zufallszahlen kommen aus einem gesielten Generator, derselbe Seed ergibt dieselben Daten.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { Datenbank, jetzt, STANDARD_KATEGORIEN } from "../server/db.ts";
import { Bons } from "../server/bons.ts";
import { umrechnen } from "../server/erkennung/regeln.ts";
import { packungAusText } from "../server/erkennung/umrechnen.ts";
import { pruefen, steuerErgaenzen } from "../server/erkennung/pruefen.ts";
import { inflation, maerkte, monat } from "../server/auswertung.ts";
import { ketteErkennen } from "../server/maerkte.ts";
import { vergleichsproduktFinden, zeilenSchluessel } from "../server/zuordnung.ts";
import { datumDe, euro, monatsgrenzen, monatVerschieben, monatsname, prozentMitVorzeichen } from "../shared/geld.ts";
import type { Art, Einheit, RohBon, RohMwst } from "../server/erkennung/typen.ts";

const { values } = parseArgs({
  options: {
    daten: { type: "string", default: "demo" },
    monate: { type: "string", default: "12" },
    seed: { type: "string", default: "1" },
    neu: { type: "boolean", default: false },
  },
});

const datenOrdner = resolve(values.daten!);
const datei = resolve(datenOrdner, "receipt-dash.sqlite");
// --neu löscht nur Ordner, die dieser Generator angelegt hat: ein vertipptes --daten darf nie echte Daten treffen
const marke = resolve(datenOrdner, ".demo-daten");
if (values.neu && existsSync(datenOrdner)) {
  if (!existsSync(marke) && readdirSync(datenOrdner).length > 0) {
    console.error(`${datenOrdner} wurde nicht von diesem Generator angelegt (${marke} fehlt). --neu löscht ihn nicht.`);
    process.exit(1);
  }
  rmSync(datenOrdner, { recursive: true, force: true });
}
if (existsSync(datei)) {
  console.error(`${datei} existiert bereits. Zum Neuanlegen mit --neu starten (löscht den ganzen Ordner).`);
  process.exit(1);
}

const monate = Number(values.monate);
const seed = Number(values.seed);
if (!Number.isInteger(monate) || monate < 2) {
  console.error("--monate muss eine ganze Zahl ab 2 sein (der Basismonat für die Jahresinflation kommt dazu).");
  process.exit(1);
}
if (!Number.isInteger(seed)) {
  console.error("--seed muss eine ganze Zahl sein.");
  process.exit(1);
}

// Deterministischer Zufall (mulberry32): derselbe Seed ergibt immer dieselben Daten.
function mulberry32(start: number): () => number {
  let a = start >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(seed);
const rngInt = (von: number, bis: number) => von + Math.floor(rng() * (bis - von + 1));
function mische<T>(liste: T[]): T[] {
  const k = [...liste];
  for (let i = k.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = k[i]!;
    const b = k[j]!;
    k[i] = b;
    k[j] = a;
  }
  return k;
}

// Die Ketten, wie sie auf dem Bon gedruckt sind; die Erkennung liefert die canonical-Namen.
type KetteId = "rewe" | "aldi" | "edeka" | "dm" | "aral" | "baeckerei";
const KETTEN_DEMO: Record<KetteId, { name: string; adresse: string }> = {
  rewe: { name: "REWE Markt GmbH", adresse: "Hauptstraße 12, 50667 Köln" },
  aldi: { name: "ALDI SÜD", adresse: "Bahnhofstraße 3, 50667 Köln" },
  edeka: { name: "EDEKA Südbayern", adresse: "Sendlinger Str. 45, 80331 München" },
  dm: { name: "dm-drogerie markt", adresse: "Theatinerstr. 11, 80333 München" },
  aral: { name: "Aral Tankstelle", adresse: "Tegener Landstraße 88, 85521 Ottobrunn" },
  baeckerei: { name: "Bäckerei Schmidt", adresse: "Rosenstraße 9, 80331 München" },
};

interface Produkt {
  /** Eindeutiger Name des Vergleichsprodukts; null = kein Vergleich (Bäckerei) */
  vp: string | null;
  kategorie: string;
  einheit: Einheit;
  mwst: "A" | "B";
  /** Preis je Grundpreis-Einheit in Cent bei Index 0 (Bäckerei: Preis der Packung) */
  basis: number;
  /** Jährliche Preissteigerung als Anteil, z. B. 0,04 = +4 % im Jahr */
  steigung: number;
  /** Gewichtsware oder Kraftstoff: Zeile mit „1,234 kg x 1,49 EUR/kg“ */
  gewichtet?: boolean;
  /** Steht auf jedem Einkauf (Grundnahrungsmittel) */
  stapel?: boolean;
  /** Deutlicher Preissprung ab einem Monatsindex, in Cent je Grundpreis-Einheit */
  sprung?: { ab: number; cent: number };
  /** Pfand in Cent, das auf dem Bon abgefordert wird */
  pfand?: number;
  /** Drucktext je Kette; der Artikelname ist der Drucktext */
  texte: Partial<Record<KetteId, string>>;
}

const PRODUKTE: Produkt[] = [
  // Milchprodukte und Eier
  { vp: "H-Milch 1,5%", kategorie: "Milchprodukte & Eier", einheit: "l", mwst: "A", basis: 94, steigung: 0.04, stapel: true, texte: { rewe: "JA! H-MILCH 1,5% 1L", aldi: "MILSANI H-MILCH 1,5% 1L", edeka: "EDEKA H-MILCH 1,5% 1L" } },
  { vp: "Butter", kategorie: "Milchprodukte & Eier", einheit: "kg", mwst: "A", basis: 880, steigung: 0.05, stapel: true, sprung: { ab: 8, cent: 80 }, texte: { rewe: "JA! BUTTER 250G", aldi: "MILSANI BUTTER 250G", edeka: "EDEKA BUTTER 250G" } },
  { vp: "Eier", kategorie: "Milchprodukte & Eier", einheit: "stk", mwst: "A", basis: 30, steigung: 0.03, stapel: true, sprung: { ab: 10, cent: 2 }, texte: { rewe: "JA! EIER 10ST", aldi: "MILSANI EIER 10ST", edeka: "EDEKA EIER 10ST" } },
  { vp: "Joghurt", kategorie: "Milchprodukte & Eier", einheit: "kg", mwst: "A", basis: 365, steigung: 0.03, texte: { rewe: "JA! JOGHURT NATUR 4X150G", aldi: "MILSANI JOGHURT 4X150G", edeka: "EDEKA JOGHURT 4X150G" } },
  { vp: "Frischkäse", kategorie: "Milchprodukte & Eier", einheit: "kg", mwst: "A", basis: 895, steigung: 0.04, texte: { rewe: "JA! FRISCHKAESE 200G", aldi: "MILSANI FRISCHKAESE 200G", edeka: "EDEKA FRISCHKAESE 200G" } },
  { vp: "Sahne", kategorie: "Milchprodukte & Eier", einheit: "l", mwst: "A", basis: 350, steigung: 0.05, texte: { rewe: "JA! SAHNE 500ML", aldi: "MILSANI SAHNE 500ML", edeka: "EDEKA SAHNE 500ML" } },
  // Fleisch, Wurst, Käse
  { vp: "Rinderhack", kategorie: "Fleisch & Wurst", einheit: "kg", mwst: "A", basis: 900, steigung: 0.04, stapel: true, texte: { rewe: "JA! RINDERHACK 500G", aldi: "MILSANI RINDERHACK 500G", edeka: "EDEKA RINDERHACK 500G" } },
  { vp: "Hähnchenbrust", kategorie: "Fleisch & Wurst", einheit: "kg", mwst: "A", basis: 1250, steigung: 0.04, texte: { rewe: "JA! HAEHNCHENBRUST 400G", aldi: "MILSANI HAEHNCHENBRUST 400G", edeka: "EDEKA HAEHNCHENBRUST 400G" } },
  { vp: "Schinken", kategorie: "Fleisch & Wurst", einheit: "kg", mwst: "A", basis: 1000, steigung: 0.03, texte: { rewe: "JA! SCHINKEN 200G", aldi: "MILSANI SCHINKEN 200G", edeka: "EDEKA SCHINKEN 200G" } },
  { vp: "Gouda", kategorie: "Käse", einheit: "kg", mwst: "A", basis: 1200, steigung: 0.03, texte: { rewe: "JA! GOUDA 200G", aldi: "MILSANI GOUDA 200G", edeka: "EDEKA GOUDA 200G" } },
  { vp: "Emmentaler", kategorie: "Käse", einheit: "kg", mwst: "A", basis: 1400, steigung: 0.03, texte: { rewe: "JA! EMMENTALER 200G", aldi: "MILSANI EMMENTALER 200G", edeka: "EDEKA EMMENTALER 200G" } },
  // Obst und Gemüse (Gewichtsware)
  { vp: "Bananen", kategorie: "Obst & Gemüse", einheit: "kg", mwst: "A", basis: 149, steigung: 0.05, stapel: true, gewichtet: true, texte: { rewe: "BANANEN", aldi: "BANANEN", edeka: "BANANEN" } },
  { vp: "Äpfel", kategorie: "Obst & Gemüse", einheit: "kg", mwst: "A", basis: 199, steigung: 0.04, gewichtet: true, texte: { rewe: "AEPFEL", aldi: "AEPFEL", edeka: "AEPFEL" } },
  { vp: "Kartoffeln", kategorie: "Obst & Gemüse", einheit: "kg", mwst: "A", basis: 99, steigung: 0.05, stapel: true, gewichtet: true, texte: { rewe: "KARTOFFELN", aldi: "KARTOFFELN", edeka: "KARTOFFELN" } },
  { vp: "Tomaten", kategorie: "Obst & Gemüse", einheit: "kg", mwst: "A", basis: 249, steigung: 0.05, gewichtet: true, texte: { rewe: "TOMATEN", aldi: "TOMATEN", edeka: "TOMATEN" } },
  // Vorrat
  { vp: "Penne", kategorie: "Vorrat", einheit: "kg", mwst: "A", basis: 140, steigung: 0.03, stapel: true, texte: { rewe: "JA! PENNE 500G", aldi: "ALDI PENNE 500G", edeka: "EDEKA PENNE 500G" } },
  { vp: "Spaghetti", kategorie: "Vorrat", einheit: "kg", mwst: "A", basis: 160, steigung: 0.03, texte: { rewe: "JA! SPAGHETTI 500G", aldi: "ALDI SPAGHETTI 500G", edeka: "EDEKA SPAGHETTI 500G" } },
  { vp: "Reis", kategorie: "Vorrat", einheit: "kg", mwst: "A", basis: 200, steigung: 0.04, texte: { rewe: "JA! REIS 500G", aldi: "ALDI REIS 500G", edeka: "EDEKA REIS 500G" } },
  { vp: "Mehl", kategorie: "Vorrat", einheit: "kg", mwst: "A", basis: 120, steigung: 0.05, texte: { rewe: "JA! MEHL 500G", aldi: "ALDI MEHL 500G", edeka: "EDEKA MEHL 500G" } },
  { vp: "Ketchup", kategorie: "Vorrat", einheit: "l", mwst: "A", basis: 430, steigung: 0.04, texte: { rewe: "JA! KETCHUP 350ML", aldi: "ALDI KETCHUP 350ML", edeka: "EDEKA KETCHUP 350ML" } },
  { vp: "Marmelade", kategorie: "Frühstück & Aufstriche", einheit: "kg", mwst: "A", basis: 340, steigung: 0.04, texte: { rewe: "JA! MARMELADE 350G", aldi: "ALDI MARMELADE 350G", edeka: "EDEKA MARMELADE 350G" } },
  { vp: "Honig", kategorie: "Frühstück & Aufstriche", einheit: "kg", mwst: "A", basis: 800, steigung: 0.05, texte: { rewe: "JA! HONIG 250G", aldi: "ALDI HONIG 250G", edeka: "EDEKA HONIG 250G" } },
  { vp: "Apfelmus", kategorie: "Frühstück & Aufstriche", einheit: "kg", mwst: "A", basis: 250, steigung: 0.04, texte: { rewe: "JA! APFELMUS 350G", aldi: "ALDI APFELMUS 350G", edeka: "EDEKA APFELMUS 350G" } },
  { vp: "Kaffee", kategorie: "Vorrat", einheit: "kg", mwst: "A", basis: 1000, steigung: 0.04, texte: { rewe: "JA! KAFFEE 500G", aldi: "ALDI KAFFEE 500G", edeka: "EDEKA KAFFEE 500G" } },
  { vp: "Tee", kategorie: "Vorrat", einheit: "stk", mwst: "A", basis: 13, steigung: 0.03, texte: { rewe: "JA! TEE 20ST", aldi: "ALDI TEE 20ST", edeka: "EDEKA TEE 20ST" } },
  // Süßes und Snacks
  { vp: "Schokolade", kategorie: "Süßes & Snacks", einheit: "kg", mwst: "A", basis: 1200, steigung: 0.04, texte: { rewe: "JA! SCHOKOLADE 100G", aldi: "ALDI SCHOKOLADE 100G", edeka: "EDEKA SCHOKOLADE 100G" } },
  { vp: "Chips", kategorie: "Süßes & Snacks", einheit: "kg", mwst: "A", basis: 1000, steigung: 0.05, texte: { rewe: "JA! CHIPS 150G", aldi: "ALDI CHIPS 150G", edeka: "EDEKA CHIPS 150G" } },
  // Tiefkühl und Fisch
  { vp: "Frostpizza", kategorie: "Tiefkühl", einheit: "stk", mwst: "A", basis: 250, steigung: 0.04, texte: { rewe: "JA! FROSTPIZZA", aldi: "ALDI FROSTPIZZA", edeka: "EDEKA FROSTPIZZA" } },
  { vp: "Pommes", kategorie: "Tiefkühl", einheit: "kg", mwst: "A", basis: 240, steigung: 0.04, texte: { rewe: "JA! POMMES 750G", aldi: "ALDI POMMES 750G", edeka: "EDEKA POMMES 750G" } },
  { vp: "Fischstäbchen", kategorie: "Fisch", einheit: "kg", mwst: "A", basis: 830, steigung: 0.04, texte: { rewe: "JA! FISCHSTAEBCHEN 300G", aldi: "MILSANI FISCHSTAEBCHEN 300G", edeka: "EDEKA FISCHSTAEBCHEN 300G" } },
  // Getränke (19 % MwSt, abgabepflichtige Packungen mit Pfand)
  { vp: "Cola", kategorie: "Getränke", einheit: "l", mwst: "B", basis: 100, steigung: 0.05, pfand: 25, texte: { rewe: "JA! COLA 2L", aldi: "ALDI COLA 2L", edeka: "EDEKA COLA 2L" } },
  { vp: "Weizenbier", kategorie: "Alkohol", einheit: "l", mwst: "B", basis: 240, steigung: 0.04, pfand: 25, texte: { rewe: "JA! WEIZENBIER 0,5L", aldi: "ALDI WEIZENBIER 0,5L", edeka: "EDEKA WEIZENBIER 0,5L" } },
  { vp: "Pilsner", kategorie: "Alkohol", einheit: "l", mwst: "B", basis: 200, steigung: 0.04, pfand: 25, texte: { rewe: "JA! PILSNER 0,5L", aldi: "ALDI PILSNER 0,5L", edeka: "EDEKA PILSNER 0,5L" } },
  { vp: "Mineralwasser", kategorie: "Getränke", einheit: "l", mwst: "B", basis: 50, steigung: 0.04, stapel: true, pfand: 25, texte: { rewe: "JA! MINERALWASSER 1,5L", aldi: "ALDI MINERALWASSER 1,5L", edeka: "EDEKA MINERALWASSER 1,5L" } },
  { vp: "Apfelschorle", kategorie: "Getränke", einheit: "l", mwst: "B", basis: 140, steigung: 0.04, pfand: 25, texte: { rewe: "JA! APFELSCHORLE 0,5L", aldi: "ALDI APFELSCHORLE 0,5L", edeka: "EDEKA APFELSCHORLE 0,5L" } },
  { vp: "Orangensaft", kategorie: "Getränke", einheit: "l", mwst: "B", basis: 250, steigung: 0.05, texte: { rewe: "JA! ORANGENSAFT 1L", aldi: "ALDI ORANGENSAFT 1L", edeka: "EDEKA ORANGENSAFT 1L" } },
  // Haushalt und Brot
  { vp: "Spülmittel", kategorie: "Haushalt & Reinigung", einheit: "l", mwst: "B", basis: 180, steigung: 0.04, texte: { rewe: "JA! SPUELMITTEL 500ML", aldi: "ALDI SPUELMITTEL 500ML", edeka: "EDEKA SPUELMITTEL 500ML" } },
  { vp: "Toastbrot", kategorie: "Brot & Backwaren", einheit: "kg", mwst: "A", basis: 200, steigung: 0.03, stapel: true, texte: { rewe: "JA! TOASTBROT 500G", aldi: "ALDI TOASTBROT 500G", edeka: "EDEKA TOASTBROT 500G" } },
  // dm (Drogerie, 19 % MwSt; Tierfutter und Babybrei sind Lebensmittel mit 7 %)
  { vp: "Zahnpasta", kategorie: "Drogerie & Hygiene", einheit: "l", mwst: "B", basis: 2000, steigung: 0.04, texte: { dm: "DENTUR ZAHNPASTA 75ML" } },
  { vp: "Duschgel", kategorie: "Drogerie & Hygiene", einheit: "l", mwst: "B", basis: 800, steigung: 0.04, texte: { dm: "BALEA DUSCHGEL 250ML" } },
  { vp: "Deo", kategorie: "Drogerie & Hygiene", einheit: "l", mwst: "B", basis: 1200, steigung: 0.04, texte: { dm: "FAA DEO 150ML" } },
  { vp: "Rasiergel", kategorie: "Drogerie & Hygiene", einheit: "l", mwst: "B", basis: 760, steigung: 0.03, texte: { dm: "BALEA RASIERGEL 300ML" } },
  { vp: "Katzenfutter", kategorie: "Tierbedarf", einheit: "kg", mwst: "A", basis: 140, steigung: 0.04, texte: { dm: "GRANATA CAT 850G" } },
  { vp: "Hundekeks", kategorie: "Tierbedarf", einheit: "kg", mwst: "A", basis: 370, steigung: 0.04, texte: { dm: "PEDIGREE KEKSE 400G" } },
  { vp: "Babybrei", kategorie: "Baby", einheit: "kg", mwst: "A", basis: 180, steigung: 0.04, texte: { dm: "Beba BABYBREI 500G" } },
  { vp: "Waschmittel", kategorie: "Haushalt & Reinigung", einheit: "l", mwst: "B", basis: 300, steigung: 0.04, texte: { dm: "FIT WASCHMITTEL 1L" } },
  { vp: "Seife", kategorie: "Drogerie & Hygiene", einheit: "stk", mwst: "B", basis: 43, steigung: 0.03, texte: { dm: "FAA SEIFE 3ST" } },
  // Tankstelle (Kraftstoff, 19 % MwSt, Gewichtszeile mit drei Nachkommastellen)
  { vp: "Super E10", kategorie: "Kraftstoff", einheit: "l", mwst: "B", basis: 185, steigung: 0.03, gewichtet: true, texte: { aral: "SUPER E10" } },
  { vp: "Diesel", kategorie: "Kraftstoff", einheit: "l", mwst: "B", basis: 175, steigung: 0.03, gewichtet: true, texte: { aral: "DIESEL" } },
  // Bäckerei (ohne Vergleichsprodukt, nur ein Markt)
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 249, steigung: 0.03, texte: { baeckerei: "BROETCHEN 6ST" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 169, steigung: 0.03, texte: { baeckerei: "WEIZENBROT 500G" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 199, steigung: 0.03, texte: { baeckerei: "VOLLKORNBROT 750G" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 159, steigung: 0.03, texte: { baeckerei: "BREZEL 4ST" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 99, steigung: 0.03, texte: { baeckerei: "SCHNECKE 2ST" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 179, steigung: 0.03, texte: { baeckerei: "SEMMEL 6ST" } },
  { vp: null, kategorie: "Brot & Backwaren", einheit: "stk", mwst: "A", basis: 149, steigung: 0.03, texte: { baeckerei: "BRIOCHE 500G" } },
];

// Kleiner monatlicher Schwankungsfaktor (±0,5 %), damit die Preise „kleine Sprünge“ machen.
const monatsFaktor: number[] = [];
for (let i = 0; i <= monate; i++) monatsFaktor.push(1 + (rng() - 0.5) * 0.01);

/** Cent je gedruckter Position: Grundpreis × Trend × Packungsgröße, ggf. mit Preissprung.
 *  Bei Produkten ohne Vergleichsprodukt (Bäckerei) ist der Grundpreis der Packungspreis. */
function verpackterPreis(p: Produkt, text: string, monatsIndex: number): number {
  const trend = (1 + p.steigung * (monatsIndex / monate)) * monatsFaktor[monatsIndex]!;
  const menge = packungAusText(text)?.menge ?? 1;
  const cent = p.vp ? p.basis * trend * menge : p.basis * trend;
  const sprung = p.sprung && monatsIndex >= p.sprung.ab ? p.sprung.cent * menge : 0;
  return Math.round(cent + sprung);
}

/** Gewichtswaren- oder Kraftstoffzeile: Menge und Grundpreis konsistent zum gedruckten Text. */
function gewichtZeile(p: Produkt, monatsIndex: number): { zusatz: string; cent: number } {
  const kraftstoff = p.kategorie === "Kraftstoff";
  const einzelpreisCent = p.basis * (1 + p.steigung * (monatsIndex / monate)) * monatsFaktor[monatsIndex]!;
  const menge = kraftstoff ? 30 + rng() * 25 : 0.6 + rng() * 0.9;
  const mengeText = menge.toFixed(kraftstoff ? 2 : 3);
  const einzelpreisText = (einzelpreisCent / 100).toFixed(kraftstoff ? 3 : 2);
  const cent = Math.round(Number(mengeText) * Number(einzelpreisText) * 100);
  return {
    zusatz: `${mengeText.replace(".", ",")} ${p.einheit} x ${einzelpreisText.replace(".", ",")} EUR/${p.einheit}`,
    cent,
  };
}

interface GeplanteZeile {
  text: string;
  zusatz: string | null;
  cent: number;
  mwst: "A" | "B";
  art: Art;
  bezug: number | null;
}

/** Einkaufszeilen mit Angeboten (~10 % Rabatt) und Pfand; rabatt/pfand bekommen den Artikel als Bezug. */
function einkaufZeilen(gewaehlt: Produkt[], ketteId: KetteId, monatsIndex: number): GeplanteZeile[] {
  const zeilen: GeplanteZeile[] = [];
  let letzterArtikel: number | null = null;
  for (const p of gewaehlt) {
    const text = p.texte[ketteId]!;
    let cent: number;
    let zusatz: string | null = null;
    if (p.gewichtet) {
      const g = gewichtZeile(p, monatsIndex);
      cent = g.cent;
      zusatz = g.zusatz;
    } else {
      cent = verpackterPreis(p, text, monatsIndex);
    }
    zeilen.push({ text, zusatz, cent, mwst: p.mwst, art: "artikel", bezug: null });
    letzterArtikel = zeilen.length - 1;
    // Etwa 10 % der Artikel stehen im Angebot: Rabatzeile direkt darunter
    if (rng() < 0.1) {
      const prozent = 10 + rngInt(0, 10);
      zeilen.push({ text: `RABATT ${prozent}%`, zusatz: null, cent: -Math.round(zeilen[letzterArtikel]!.cent * prozent / 100), mwst: p.mwst, art: "rabatt", bezug: letzterArtikel });
    }
    // Pfand unter abgabepflichtigen Packungen, gelegentlich eine Rückgabe
    if (p.pfand != null && rng() < 0.85) {
      zeilen.push({ text: `PFAND ${(p.pfand / 100).toFixed(2).replace(".", ",")}`, zusatz: null, cent: p.pfand, mwst: "B", art: "pfand", bezug: letzterArtikel });
      if (rng() < 0.15) zeilen.push({ text: "PFANDRUECKGABE 0,50", zusatz: null, cent: -50, mwst: "B", art: "pfandrueckgabe", bezug: null });
    }
  }
  return zeilen;
}

function supermarktZeilen(ketteId: KetteId, monatsIndex: number): GeplanteZeile[] {
  const verfuegbar = PRODUKTE.filter((p) => p.texte[ketteId] !== undefined);
  const staples = verfuegbar.filter((p) => p.stapel);
  const rest = mische(verfuegbar.filter((p) => !p.stapel));
  const ziel = (ketteId === "rewe" ? 12 : ketteId === "aldi" ? 10 : 11) + rngInt(0, 3);
  return einkaufZeilen([...staples, ...rest].slice(0, Math.min(ziel, verfuegbar.length)), ketteId, monatsIndex);
}

function dmZeilen(monatsIndex: number): GeplanteZeile[] {
  const verfuegbar = PRODUKTE.filter((p) => p.texte.dm !== undefined);
  return einkaufZeilen(mische(verfuegbar).slice(0, 5 + rngInt(0, 4)), "dm", monatsIndex);
}

function baeckereiZeilen(monatsIndex: number): GeplanteZeile[] {
  const verfuegbar = PRODUKTE.filter((p) => p.texte.baeckerei !== undefined);
  return einkaufZeilen(mische(verfuegbar).slice(0, 4 + rngInt(0, 4)), "baeckerei", monatsIndex);
}

function tankZeilen(monatsIndex: number): GeplanteZeile[] {
  const p = rng() < 0.75
    ? PRODUKTE.find((x) => x.texte.aral === "SUPER E10")!
    : PRODUKTE.find((x) => x.texte.aral === "DIESEL")!;
  const g = gewichtZeile(p, monatsIndex);
  return [{ text: p.texte.aral!, zusatz: g.zusatz, cent: g.cent, mwst: p.mwst, art: "artikel", bezug: null }];
}

const centText = (cent: number) => (cent / 100).toFixed(2).replace(".", ",");

interface Einkauf {
  ketteId: KetteId;
  datum: string;
  uhrzeit: string;
  zeilen: GeplanteZeile[];
}

const einkaeufe: Einkauf[] = [];
function plan(ketteId: KetteId, datum: string, monatsIndex: number) {
  const uhrzeit = `${String(8 + rngInt(0, 12)).padStart(2, "0")}:${String(rngInt(0, 59)).padStart(2, "0")}`;
  const zeilen =
    ketteId === "baeckerei" ? baeckereiZeilen(monatsIndex)
    : ketteId === "aral" ? tankZeilen(monatsIndex)
    : ketteId === "dm" ? dmZeilen(monatsIndex)
    : supermarktZeilen(ketteId, monatsIndex);
  einkaeufe.push({ ketteId, datum, uhrzeit, zeilen });
}

// Zeitplan: samstags Rewe, dienstags Aldi, sonntags Bäckerei und alle zwei Wochen Edeka,
// Tankstelle alle zwei Wochen, dm zweimal im Monat.
const heute = new Date();
const heuteISO = `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, "0")}-${String(heute.getDate()).padStart(2, "0")}`;
const aktuellerMonat = heuteISO.slice(0, 7);
const vonMonat = monatVerschieben(aktuellerMonat, -monate);

let counter = 0;
let sonntagZaehler = 0;
for (let i = 0; i <= monate; i++) {
  const m = monatVerschieben(vonMonat, i);
  const [jahr, mNum] = m.split("-").map(Number);
  const letzteTag = new Date(jahr!, mNum!, 0).getDate();
  for (let tag = 1; tag <= letzteTag; tag++) {
    const datum = `${m}-${String(tag).padStart(2, "0")}`;
    if (datum > heuteISO) break;
    const wt = new Date(`${datum}T12:00:00Z`).getUTCDay();
    if (wt === 6) plan("rewe", datum, i);
    if (wt === 2) plan("aldi", datum, i);
    if (wt === 0) {
      plan("baeckerei", datum, i);
      sonntagZaehler++;
      if (sonntagZaehler % 2 === 0) plan("edeka", datum, i);
    }
    if (counter % 14 === 0) plan("aral", datum, i);
    if (tag === 8 || tag === 22) plan("dm", datum, i);
    counter++;
  }
}

mkdirSync(resolve(datenOrdner, "bons"), { recursive: true });
writeFileSync(marke, "Von eval/demo-daten.ts angelegt. pnpm demo darf diesen Ordner löschen.\n");
const db = new Datenbank(datei);
const bons = new Bons(db, resolve(datenOrdner, "bons"));

// Kategorien und Vergleichsprodukte anlegen, dazu je Produkt und Kette eine Zuordnung.
// Etwa 10 % der Zuordnungen bleiben unbestätigt, damit die Prüfliste etwas zu tun hat.
const kategorien = new Map<string, number>();
for (const name of STANDARD_KATEGORIEN) {
  const id = db.wert<number>("SELECT id FROM kategorie WHERE name = ?", name);
  if (id == null) throw new Error(`Kategorie fehlt: ${name}`);
  kategorien.set(name, id);
}

let zuordnungen = 0;
let unbestaetigt = 0;
const schluesselProKette = new Map<string, Set<string>>();
for (const p of PRODUKTE) {
  for (const [ketteId, text] of Object.entries(p.texte)) {
    const kette = KETTEN_DEMO[ketteId as KetteId];
    // Durchlauf durch die echte Erkennung, damit Schlüssel, Packung und Name exakt zum Bon passen.
    const roh: RohBon = { markt: kette.name, adresse: kette.adresse, positionen: [{ text, preis: "1,00", mwst: p.mwst }] };
    const pos = umrechnen(roh, []).positionen[0]!;
    if (pos.art !== "artikel") throw new Error(`Zeile „${text}“ wurde nicht als Artikel erkannt`);
    const schluessel = zeilenSchluessel(pos.text);
    const seen = schluesselProKette.get(ketteId) ?? new Set<string>();
    if (seen.has(schluessel)) throw new Error(`Doppelter Zeilenschlüssel in ${kette.name}: ${schluessel}`);
    seen.add(schluessel);
    schluesselProKette.set(ketteId, seen);

    const vpId = p.vp ? vergleichsproduktFinden(db, p.vp, p.einheit, kategorien.get(p.kategorie)!) : null;
    const artikelId = db.einfuegen("artikel", {
      name: pos.text,
      marke: null,
      bio: 0,
      packung_menge: pos.packung?.menge ?? null,
      packung_einheit: pos.packung?.einheit ?? null,
      vergleichsprodukt_id: vpId,
      kategorie_id: kategorien.get(p.kategorie)!,
      angelegt: jetzt(),
    });
    const bestaetigt = rng() < 0.1 ? 0 : 1;
    if (!bestaetigt) unbestaetigt++;
    db.einfuegen("zuordnung", {
      kette: ketteErkennen(kette.name, kette.adresse).kette,
      schluessel,
      beispieltext: pos.text,
      artikel_id: artikelId,
      bestaetigt,
      ohne_pruefung: 0,
      vorgeschlagen_von: "demo",
      sicherheit: null,
      begruendung: null,
      geaendert: jetzt(),
    });
    zuordnungen++;
  }
}

// Jeden Einkauf durch die echte Erkennungskette schicken und speichern.
let gespeichert = 0;
for (const einkauf of einkaeufe) {
  const kette = KETTEN_DEMO[einkauf.ketteId];
  const summe = einkauf.zeilen.reduce((a, z) => a + z.cent, 0);
  const gruppen = new Map<"A" | "B", number>();
  for (const z of einkauf.zeilen) gruppen.set(z.mwst, (gruppen.get(z.mwst) ?? 0) + z.cent);
  const tabelle: RohMwst[] = [];
  for (const [kennzeichen, brutto] of gruppen) {
    const satz = kennzeichen === "A" ? 7 : 19;
    const steuer = Math.round((brutto * satz) / (100 + satz));
    tabelle.push({ kennzeichen, satz: String(satz), netto: centText(brutto - steuer), steuer: centText(steuer), brutto: centText(brutto) });
  }
  const posten = einkauf.zeilen.filter((z) => z.art === "artikel" || z.art === "pfand").length;
  const roh: RohBon = {
    markt: kette.name,
    adresse: kette.adresse,
    datum: datumDe(einkauf.datum),
    uhrzeit: einkauf.uhrzeit,
    zahlart: rng() < 0.7 ? "EC-Karte" : "bar",
    summe: centText(summe),
    posten: String(posten),
    positionen: einkauf.zeilen.map((z) => ({ text: z.text, zusatz: z.zusatz ?? undefined, preis: centText(z.cent), mwst: z.mwst })),
    mwst_tabelle: tabelle,
  };
  const bon = umrechnen(roh, []);
  if (bon.positionen.length !== einkauf.zeilen.length) throw new Error(`Bon vom ${einkauf.datum}: Positionen fehlen`);
  einkauf.zeilen.forEach((z, i) => {
    const p = bon.positionen[i]!;
    if (p.art !== z.art) throw new Error(`Bon vom ${einkauf.datum}: Zeile „${z.text}“ wurde als „${p.art}“ statt „${z.art}“ erkannt`);
    if (p.kennzeichen !== z.mwst) throw new Error(`Bon vom ${einkauf.datum}: Zeile „${z.text}“ hat Kennzeichen „${p.kennzeichen}“ statt „${z.mwst}“`);
  });
  steuerErgaenzen(bon, new Map());
  const pruefung = pruefen(bon, { heute });
  if (!pruefung.ok) throw new Error(`Bon vom ${einkauf.datum} (${kette.name}) scheitert die Prüfung: ${pruefung.text ?? "unbekannt"}`);
  const bonId = db.einfuegen("bon", { status: "wird_gelesen", quelle: "upload", angelegt: new Date(`${einkauf.datum}T${einkauf.uhrzeit}:00`).toISOString() });
  bons.ergebnisSpeichern(bonId, { bon, pruefung, versuch: 1, fotos: [], modellAufrufe: 0, dauerMs: 0 }, "demo");
  gespeichert++;
}

// Zum Schluss alle Märkte bestätigen, damit die Auswertung keine „neu“-Markierungen zeigt.
db.ausfuehren("UPDATE markt SET bestaetigt = 1");

// Abnahme: alles fertig, Inflation mit mom und yoy, Warenkorb mit mindestens zwei Ketten, Monat mit Pfand.
const statusZeilen = db.alle<{ status: string; anzahl: number }>("SELECT status, COUNT(*) AS anzahl FROM bon GROUP BY status");
const anzahlFertig = statusZeilen.find((s) => s.status === "fertig")?.anzahl ?? 0;
const anzahlPruefen = statusZeilen.find((s) => s.status === "pruefen")?.anzahl ?? 0;
if (anzahlPruefen > 0) throw new Error(`${anzahlPruefen} Bons sind „pruefen“ — Generator korrigieren, nicht die Prüfung.`);

const inflationDaten = inflation(db, aktuellerMonat);
if (!inflationDaten.mom || !inflationDaten.yoy) throw new Error(`Inflation unvollständig: mom n=${inflationDaten.momN}, yoy n=${inflationDaten.yoyN} (mindestens ${inflationDaten.mindestens})`);

const maerkteDaten = maerkte(db, { bis: aktuellerMonat });
const supermarkt = maerkteDaten.gruppen.find((g) => g.marktart === "Supermarkt");
if (!supermarkt || supermarkt.warenkorb.kosten.length < 2) throw new Error("Märkte: Supermarkt hat keinen Warenkorb mit mindestens zwei Ketten");

const grenzen = monatsgrenzen(aktuellerMonat);
const monatsDaten = monat(db, grenzen.von, grenzen.bis, {});
if (monatsDaten.gesamt <= 0) throw new Error(`Monat ${aktuellerMonat} hat keine Ausgabe`);
if (monatsDaten.pfand.offen === 0) throw new Error(`Monat ${aktuellerMonat} hat kein offenes Pfand`);

console.log(`Demo-Daten geschrieben: ${datenOrdner}`);
console.log(`Zeitraum: ${monatsname(vonMonat)} bis ${monatsname(aktuellerMonat)} (Seed ${seed}, ${einkaeufe.length} Einkäufe)`);
console.log(`Bons: ${gespeichert} gespeichert (fertig: ${anzahlFertig}, pruefen: ${anzahlPruefen})`);
console.log(`Zuordnungen: ${zuordnungen}, davon unbestätigt: ${unbestaetigt}`);
console.log(`Vergleichsprodukte: ${inflationDaten.vergleichsprodukte}`);
console.log(`Inflation ${monatsname(aktuellerMonat)}: mom ${prozentMitVorzeichen(inflationDaten.mom.index / 100 - 1, 1)} (n ${inflationDaten.momN}), yoy ${prozentMitVorzeichen(inflationDaten.yoy.index / 100 - 1, 1)} (n ${inflationDaten.yoyN})`);
console.log(`Märkte → Supermarkt-Warenkorb (${supermarkt.warenkorb.produkte} von ${supermarkt.warenkorb.produkteGesamt} Produkte): ${supermarkt.warenkorb.kosten.map((k) => `${k.kette} ${euro(k.kosten)}`).join(" / ")}`);
console.log(`Monat ${monatsname(aktuellerMonat)}: gesamt ${euro(monatsDaten.gesamt)}, Pfand offen ${euro(monatsDaten.pfand.offen)}`);

db.schliessen();