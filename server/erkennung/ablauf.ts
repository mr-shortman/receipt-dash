// Erkennung eines Bons aus einem oder mehreren Fotos (Abschnitt 4 der Spezifikation, Schritte 1 bis 5).
import { abschnitte, bereich, bonFinden, type Rahmen } from "../bilder.ts";
import { PROMPT_VERSION, type Modell } from "./modell.ts";
import { abweichung, mengenReparieren, pruefen, steuerErgaenzen } from "./pruefen.ts";
import { regelnAnwenden, umrechnen } from "./regeln.ts";
import { abgleichen } from "./abgleich.ts";
import { betragZuCent, datumAusText, uhrzeitAusText } from "./umrechnen.ts";
import { zusammenfuehren } from "./zusammenfuehren.ts";
import type { Bon, Pruefung, RohBon, RohTeil } from "./typen.ts";

/** Ab diesem Seitenverhältnis (Höhe : Breite des freigestellten Bons) wird gleich in Abschnitte geteilt. */
export const LANG_AB = 2.5;

/**
 * Lesestrategien in der Reihenfolge, in der sie versucht werden. 1 und 2 sind die ursprünglichen Versuche (gespeicherte
 * Rohantworten bleiben gültig). verhaeltnis ist Höhe : Breite eines Abschnitts: kleiner heißt größere Schrift, mehr Aufrufe.
 */
const STRATEGIEN: Record<string, { teilen: "lang" | "immer" | "kurz"; verhaeltnis: number; ueberlappungLang: number; versatz?: number }> = {
  "1": { teilen: "lang", verhaeltnis: 1.6, ueberlappungLang: 0.15 },
  "2": { teilen: "immer", verhaeltnis: 1.6, ueberlappungLang: 0.3 },
  "3": { teilen: "immer", verhaeltnis: 1.1, ueberlappungLang: 0.25 },
  "4": { teilen: "immer", verhaeltnis: 1.6, ueberlappungLang: 0.2, versatz: 0.5 },
};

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
  versuche: Partial<Record<string, { art: "ganz" | "abschnitte"; teile: TeilRoh[] }>>;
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
  versuch: number;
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

  async function versuch(nr: string): Promise<{ bon: Bon; pruefung: Pruefung; vollstaendig: boolean; teile: RohTeil[] }> {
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
        const s = STRATEGIEN[nr]!;
        const teilen = s.teilen === "immer" || (s.teilen === "lang" && lang) || (s.teilen === "kurz" && !lang);
        const bilder = await abschnitte(f.daten, r, { teilen, ueberlappung: lang ? s.ueberlappungLang : 0.15, verhaeltnis: s.verhaeltnis, versatz: s.versatz });
        const art = teilen && bilder.length > 1 ? "abschnitte" : "ganz";
        const ergebnisse: TeilRoh[] = [];
        for (const [j, b] of bilder.entries()) {
          optionen.fortschritt?.(
            `${mehrereFotos ? `Foto ${i + 1} von ${fotos.length}, ` : ""}${bilder.length > 1 ? `Abschnitt ${j + 1} von ${bilder.length}` : "ganzer Bon"}${nr !== "1" ? `, Versuch ${nr}` : ""}`,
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
    mengenReparieren(bon);
    if (!bon.datum) await datumNachfragen(bon, teile);
    const { ausKette } = steuerErgaenzen(bon, optionen.kettenSaetze(bon.markt));
    return { bon, pruefung: pruefen(bon, { heute: optionen.heute, ausKette }), vollstaendig, teile };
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

  // Jede Strategie liest den Bon unabhängig. Die erste, deren Ergebnis alle Prüfungen besteht, gilt; sonst die mit der kleinsten
  // Abweichung. Lesefehler des kleinen Modells sind meist zufällig: an anderen Schnittkanten oder in anderer Größe liest es richtig.
  let bestes = await versuch("1");
  let nr = 1;
  const alle = [bestes];
  for (const weiter of Object.keys(STRATEGIEN).slice(1)) {
    if (bestes.pruefung.ok) break;
    if (!modell && !gespeichert.some((g) => g.versuche[weiter])) continue;
    const neu = await versuch(weiter);
    if (!neu.vollstaendig) continue;
    alle.push(neu);
    if (abweichung(neu.pruefung) < abweichung(bestes.pruefung)) {
      bestes = neu;
      nr = Number(weiter);
    }
  }
  // Keine Lesung stimmt allein: Zeilen aus den anderen Lesungen einsetzen, wenn das eindeutig zur Summe führt
  if (!bestes.pruefung.ok && alle.length > 1) {
    // Auch jeder Abschnitt für sich: Beim Zusammenführen gewinnt im Überlappungsbereich der obere, auch wenn der untere richtig las
    // (bereinigt wie beim Zusammenführen: ohne Kartenbeleg, Fußzeile und Zeilen unter der Summe)
    const abschnitte = alle.flatMap((a) => a.teile.map((t) => umrechnen({ ...zusammenfuehren([t]).roh, summe: undefined }, [])));
    const positionen = abgleichen(bestes.bon, [...alle.filter((a) => a !== bestes).map((a) => a.bon), ...abschnitte]);
    if (positionen) {
      const bon: Bon = { ...bestes.bon, positionen: regelnAnwenden(positionen) };
      const { ausKette } = steuerErgaenzen(bon, optionen.kettenSaetze(bon.markt));
      const pruefung = pruefen(bon, { heute: optionen.heute, ausKette });
      if (abweichung(pruefung) < abweichung(bestes.pruefung)) {
        const geaendert = positionen.filter((p, i) => {
          const vorher = bestes.bon.positionen[i];
          return !vorher || vorher.preis !== p.preis || vorher.kennzeichen !== p.kennzeichen || vorher.text !== p.text;
        }).length;
        pruefung.hinweise.push(`${geaendert === 1 ? "Eine Zeile" : `${geaendert} Zeilen`} aus anderen Lesungen übernommen (Summe und MwSt stimmen damit)`);
        bestes = { ...bestes, bon, pruefung };
      }
    }
  }
  return { bon: bestes.bon, pruefung: bestes.pruefung, versuch: nr, fotos: gespeichert, modellAufrufe: aufrufe, dauerMs: Date.now() - start };
}

function fertigGelesen(teile: TeilRoh[]): boolean {
  const hat = (f: (d: RohBon) => unknown) => teile.some((t) => f(t.daten));
  return hat((d) => betragZuCent(d.summe) != null) && hat((d) => (d.mwst_tabelle?.length ?? 0) > 0) && hat((d) => d.datum && /\d/.test(d.datum));
}
