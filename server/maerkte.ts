// Kette und Marktart aus dem gelesenen Marktnamen. Unbekannte Namen werden zu einer eigenen Kette.
import { textNormalisieren } from "./erkennung/umrechnen.ts";

export const MARKTARTEN = ["Supermarkt", "Discounter", "Drogerie", "Bäcker", "Metzger", "Wochenmarkt", "Tankstelle", "Baumarkt", "Sonstiges"] as const;
export type Marktart = (typeof MARKTARTEN)[number];

const KETTEN: Array<{ kette: string; art: Marktart; muster: RegExp }> = [
  { kette: "Aldi Süd", art: "Discounter", muster: /aldi\s*s(ue|ü|u)d/ },
  { kette: "Aldi Nord", art: "Discounter", muster: /aldi\s*nord|aldi\s*gmbh\s*&\s*co\.?\s*kg/ },
  { kette: "Aldi", art: "Discounter", muster: /\baldi\b/ },
  { kette: "Lidl", art: "Discounter", muster: /\blidl\b/ },
  { kette: "Penny", art: "Discounter", muster: /\bpenny\b/ },
  { kette: "Netto", art: "Discounter", muster: /\bnetto\b/ },
  { kette: "Norma", art: "Discounter", muster: /\bnorma\b/ },
  { kette: "Rewe", art: "Supermarkt", muster: /\brewe\b/ },
  { kette: "Edeka", art: "Supermarkt", muster: /\bedeka\b|\be\s*center\b|marktkauf/ },
  { kette: "Kaufland", art: "Supermarkt", muster: /kaufland/ },
  { kette: "Globus", art: "Supermarkt", muster: /\bglobus\b/ },
  { kette: "Real", art: "Supermarkt", muster: /\breal\s*,?-?\s*(sb|markt|gmbh)/ },
  { kette: "Tegut", art: "Supermarkt", muster: /\btegut\b/ },
  { kette: "Hit", art: "Supermarkt", muster: /\bhit\s*(markt|handels)/ },
  { kette: "Denns", art: "Supermarkt", muster: /denns|denn'?s/ },
  { kette: "Alnatura", art: "Supermarkt", muster: /alnatura/ },
  { kette: "Bio Company", art: "Supermarkt", muster: /bio\s*company/ },
  { kette: "Basic", art: "Supermarkt", muster: /\bbasic\s*(ag|bio)/ },
  { kette: "Vollcorner", art: "Supermarkt", muster: /vollcorner/ },
  { kette: "Metro", art: "Supermarkt", muster: /\bmetro\b/ },
  { kette: "dm", art: "Drogerie", muster: /\bdm\b|dm-?drogerie/ },
  { kette: "Rossmann", art: "Drogerie", muster: /rossmann/ },
  { kette: "Müller", art: "Drogerie", muster: /\bm(ue|ü)ller\s*(drogerie|handels|ltd)/ },
  { kette: "Budni", art: "Drogerie", muster: /budni/ },
  { kette: "Aral", art: "Tankstelle", muster: /\baral\b/ },
  { kette: "Shell", art: "Tankstelle", muster: /\bshell\b/ },
  { kette: "Esso", art: "Tankstelle", muster: /\besso\b/ },
  { kette: "Jet", art: "Tankstelle", muster: /\bjet\b/ },
  { kette: "TotalEnergies", art: "Tankstelle", muster: /\btotal(energies)?\b/ },
  { kette: "Avia", art: "Tankstelle", muster: /\bavia\b/ },
  { kette: "Agip/Eni", art: "Tankstelle", muster: /\b(agip|eni)\b/ },
  { kette: "Star", art: "Tankstelle", muster: /\bstar\b.*tank|orlen/ },
  { kette: "HEM", art: "Tankstelle", muster: /\bhem\b/ },
  { kette: "Obi", art: "Baumarkt", muster: /\bobi\b/ },
  { kette: "Dehner", art: "Baumarkt", muster: /\bdehner\b/ },
  { kette: "Bauhaus", art: "Baumarkt", muster: /\bbauhaus\b/ },
  { kette: "Hornbach", art: "Baumarkt", muster: /hornbach/ },
  { kette: "Toom", art: "Baumarkt", muster: /\btoom\b/ },
  { kette: "Hagebau", art: "Baumarkt", muster: /hagebau/ },
  { kette: "Globus Baumarkt", art: "Baumarkt", muster: /globus\s*baumarkt/ },
  { kette: "Ikea", art: "Sonstiges", muster: /\bikea\b/ },
];

const ART_AUS_NAME: Array<{ art: Marktart; muster: RegExp }> = [
  { art: "Bäcker", muster: /b(ae|ä)cker|backhaus|backstube|brot|konditorei|backwaren/ },
  { art: "Metzger", muster: /metzger|fleischer|schlachter|wurst|fleischerei/ },
  { art: "Wochenmarkt", muster: /wochenmarkt|hofladen|marktstand|gem(ue|ü)sebau|obsthof/ },
  { art: "Tankstelle", muster: /tankstelle|tank\b|station|kraftstoff/ },
  { art: "Baumarkt", muster: /baumarkt|baustoff|gartencenter|heimwerk/ },
  { art: "Drogerie", muster: /drogerie|parf(ue|ü)merie/ },
  { art: "Discounter", muster: /discount/ },
  { art: "Supermarkt", muster: /supermarkt|frischmarkt|lebensmittel|markt\b|center\b/ },
];

export interface KetteVorschlag {
  kette: string;
  art: Marktart;
  bekannt: boolean;
}

/** Kette aus Marktnamen (und Adresszeile, falls der Name allein nicht reicht). */
export function ketteErkennen(markt: string | null, adresse?: string | null): KetteVorschlag {
  const text = textNormalisieren(`${markt ?? ""} ${adresse ?? ""}`).replace(/ue/g, "ü").replace(/oe/g, "ö").replace(/ae/g, "ä");
  const roh = (markt ?? "").toLowerCase();
  // Bäckerei und Metzgerei im Namen wiegen schwerer als ein Nachname, der auch eine Kette ist („Bäckerei Müller“)
  const handwerk = ART_AUS_NAME.slice(0, 2).find((a) => a.muster.test(roh) || a.muster.test(text));
  if (handwerk) return { kette: schoenerName(markt) || "Unbekannter Markt", art: handwerk.art, bekannt: false };
  for (const k of KETTEN) if (k.muster.test(text) || k.muster.test(roh)) return { kette: k.kette, art: k.art, bekannt: true };
  const name = schoenerName(markt);
  const art = ART_AUS_NAME.find((a) => a.muster.test(roh) || a.muster.test(text))?.art ?? "Sonstiges";
  return { kette: name || "Unbekannter Markt", art, bekannt: false };
}

/** „FRISCHMARKT KRAUSE GMBH“ → „Frischmarkt Krause“ */
export function schoenerName(name: string | null): string {
  if (!name) return "";
  const ohne = name
    .replace(/\b(gmbh|mbh|ohg|kg|e\.?\s*k\.?|ag|co\.?|&|inh\.?.*)$/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const istGross = ohne === ohne.toUpperCase();
  return istGross ? ohne.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : ohne;
}

/** Adresse für den Vergleich: Straße mit Nummer und Postleitzahl */
export function adresseSchluessel(adresse: string | null): string {
  if (!adresse) return "";
  const t = textNormalisieren(adresse).replace(/strasse|str\b/g, "str");
  const plz = /\b(\d{5})\b/.exec(t)?.[1] ?? "";
  const strasse = /([a-z][a-z .-]*?str|[a-z][a-z .-]*?(weg|platz|allee|ring|damm|gasse|ufer|markt))\.?\s*(\d+[a-z]?)/.exec(t);
  return [strasse ? `${strasse[1]!.replace(/\s/g, "")} ${strasse[3]}` : "", plz].filter(Boolean).join(" ");
}
