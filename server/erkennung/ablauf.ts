// Erkennung eines Bons aus einem oder mehreren Fotos (Abschnitt 4 der Spezifikation, Schritte 1 bis 5).
import { abschnitte, bereich, bonFinden, type Rahmen } from "../bilder.ts";
import { PROMPT_VERSION, type Modell } from "./modell.ts";
import { abweichung, pruefen, steuerErgaenzen } from "./pruefen.ts";
import { umrechnen } from "./regeln.ts";
import { betragZuCent, datumAusText, uhrzeitAusText } from "./umrechnen.ts";
import { zusammenfuehren } from "./zusammenfuehren.ts";
import type { Bon, Pruefung, RohBon, RohTeil } from "./typen.ts";

/** Ab diesem Seitenverhältnis (Höhe : Breite des freigestellten Bons) wird gleich in Abschnitte geteilt. */
export const LANG_AB = 2.5;

export interface TeilRoh {
  oben: number;
  unten: number;
  roh: string;
  daten: RohBon;
  dauerMs: number;
  tokens: { prompt: number; ausgabe: number };
}

/** Was je Foto gespeichert wird: alle Rohantworten des Modells, je Versuch. */
export interface FotoRoh {
  promptVersion: string;
  modell: string;
  rahmen: Rahmen | null;
  versuche: Partial<Record<"1" | "2", { art: "ganz" | "abschnitte"; teile: TeilRoh[] }>>;
  /** Gezielte Nachfragen nach dem Datum, je Bereich */
  nachfragen?: Array<{ oben: number; unten: number; roh: string; datum: string; uhrzeit: string }>;
}

export interface FotoEingabe {
  daten: Buffer;
  roh?: FotoRoh | null;
}

export interface Ergebnis {
  bon: Bon;
  pruefung: Pruefung;
  versuch: 1 | 2;
  fotos: FotoRoh[];
  modellAufrufe: number;
  dauerMs: number;
}

export interface Optionen {
  heute: Date;
  /** Zuletzt bestätigte Zuordnung Buchstabe → Satz der Kette, zu der der gelesene Marktname gehört */
  kettenSaetze: (markt: string | null) => Map<string, number>;
  /** Vorhandene Rohantworten nutzen, statt das Modell erneut zu fragen */
  rohNutzen?: boolean;
  /** Ohne Modell nur aus gespeicherten Rohantworten auswerten */
  nurRoh?: boolean;
  /** Fortschritt, z. B. „Foto 1, Abschnitt 2 von 3“ */
  fortschritt?: (text: string) => void;
}

export async function erkennen(fotos: FotoEingabe[], modell: Modell | null, optionen: Optionen): Promise<Ergebnis> {
  const start = Date.now();
  let aufrufe = 0;
  const mehrereFotos = fotos.length > 1;
  const gespeichert: FotoRoh[] = [];

  for (const f of fotos) {
    const passt = f.roh && f.roh.promptVersion === PROMPT_VERSION && (optionen.rohNutzen || optionen.nurRoh);
    gespeichert.push(
      passt ? f.roh! : { promptVersion: PROMPT_VERSION, modell: modell?.name ?? "", rahmen: f.roh?.rahmen ?? (await bonFinden(f.daten)), versuche: {} },
    );
  }

  async function versuch(nr: "1" | "2"): Promise<{ bon: Bon; pruefung: Pruefung; vollstaendig: boolean }> {
    const teile: RohTeil[] = [];
    let vollstaendig = true;
    for (const [i, f] of fotos.entries()) {
      const g = gespeichert[i]!;
      let v = g.versuche[nr];
      if (!v) {
        if (optionen.nurRoh || !modell) {
          vollstaendig = false;
          continue;
        }
        const r = g.rahmen;
        const lang = r != null && r.hoehe / r.breite > LANG_AB;
        // Versuch 1: lange Bons gleich in Abschnitten, sonst als Ganzes. Versuch 2: Abschnitte, bei schon geteilten Bons kleiner.
        const teilen = nr === "2" || lang;
        const bilder = await abschnitte(f.daten, r, { teilen, ueberlappung: nr === "2" && lang ? 0.3 : 0.15 });
        const art = teilen && bilder.length > 1 ? "abschnitte" : "ganz";
        const ergebnisse: TeilRoh[] = [];
        for (const [j, b] of bilder.entries()) {
          optionen.fortschritt?.(
            `${mehrereFotos ? `Foto ${i + 1} von ${fotos.length}, ` : ""}${bilder.length > 1 ? `Abschnitt ${j + 1} von ${bilder.length}` : "ganzer Bon"}${nr === "2" ? ", zweiter Versuch" : ""}`,
          );
          const a = await modell.abschreiben(b.bild, art === "abschnitte" || mehrereFotos ? { i: j, n: bilder.length } : undefined);
          aufrufe++;
          ergebnisse.push({ oben: b.oben, unten: b.unten, roh: a.roh, daten: a.daten, dauerMs: a.dauerMs, tokens: a.tokens });
          // Stehen Summe, MwSt-Tabelle und Datum schon da, bringt der Rest des Bons (TSE-Daten, Werbung) nichts mehr
          if (j < bilder.length - 1 && fertigGelesen(ergebnisse)) break;
        }
        v = { art, teile: ergebnisse };
        g.versuche[nr] = v;
        g.modell = modell.name;
      }
      for (const t of v.teile) teile.push({ foto: i, oben: t.oben, unten: t.unten, daten: t.daten });
    }
    const { roh, lagen } = zusammenfuehren(teile);
    const bon = umrechnen(roh, lagen);
    if (!bon.datum) await datumNachfragen(bon, teile);
    const { ausKette } = steuerErgaenzen(bon, optionen.kettenSaetze(bon.markt));
    return { bon, pruefung: pruefen(bon, { heute: optionen.heute, ausKette }), vollstaendig };
  }

  /** Datum fehlt: die Abschnitte von unten nach oben gezielt nach dem Datum fragen (höchstens drei). */
  async function datumNachfragen(bon: Bon, teile: RohTeil[]) {
    const bereiche = [...teile].reverse().slice(0, 3);
    for (const t of bereiche) {
      const g = gespeichert[t.foto]!;
      g.nachfragen ??= [];
      let n = g.nachfragen.find((x) => Math.abs(x.oben - t.oben) < 0.001 && Math.abs(x.unten - t.unten) < 0.001);
      if (!n) {
        if (!modell || optionen.nurRoh) continue;
        optionen.fortschritt?.("Datum suchen");
        const a = await modell.datumLesen(await bereich(fotos[t.foto]!.daten, g.rahmen, t.oben, t.unten));
        aufrufe++;
        n = { oben: t.oben, unten: t.unten, ...a };
        g.nachfragen.push(n);
      }
      const datum = datumAusText(n.datum);
      if (datum) {
        bon.datum = datum;
        bon.uhrzeit ??= uhrzeitAusText(n.uhrzeit) ?? uhrzeitAusText(n.datum);
        return;
      }
    }
  }

  let bestes = await versuch("1");
  let nr: 1 | 2 = 1;
  const zweiterVorhanden = gespeichert.some((g) => g.versuche["2"]);
  if (!bestes.pruefung.ok && (modell || zweiterVorhanden)) {
    const zweiter = await versuch("2");
    if (zweiter.vollstaendig && abweichung(zweiter.pruefung) < abweichung(bestes.pruefung)) {
      bestes = zweiter;
      nr = 2;
    }
  }
  return { bon: bestes.bon, pruefung: bestes.pruefung, versuch: nr, fotos: gespeichert, modellAufrufe: aufrufe, dauerMs: Date.now() - start };
}

function fertigGelesen(teile: TeilRoh[]): boolean {
  const hat = (f: (d: RohBon) => unknown) => teile.some((t) => f(t.daten));
  return hat((d) => betragZuCent(d.summe) != null) && hat((d) => (d.mwst_tabelle?.length ?? 0) > 0) && hat((d) => d.datum && /\d/.test(d.datum));
}
