// Zeilenweiser Abgleich mehrerer Lesungen desselben Bons (SPEC.md Abschnitt 15).
// Das kleine Modell verliest einzelne Zeilen, aber meist nicht in jeder Lesung dieselben: „Vegane Mayo 3,59“ in drei
// Strategien, „3,99“ in der vierten. Ausgehend von der besten Lesung werden Preise aus anderen Lesungen eingesetzt oder dort
// zusätzlich gelesene Zeilen eingefügt, bis Summe und MwSt-Gruppen auf den Cent stimmen. Übernommen wird nur eine eindeutige
// kleinste Änderung: Erreichen zwei verschiedene Änderungen gleicher Größe die Summe, bleibt der Bon wie er ist (Prüfliste).
import type { Bon, Position } from "./typen.ts";
import { textNormalisieren } from "./umrechnen.ts";
import { aehnlichkeit } from "./zusammenfuehren.ts";

type Aenderung =
  | { art: "preis"; index: number; preis: number }
  | { art: "kennzeichen"; index: number; kennzeichen: string }
  | { art: "einfuegen"; nach: number; position: Position };

const MAX_AENDERUNGEN = 4;

function gleicherText(a: Position, b: Position): boolean {
  const ta = textNormalisieren(a.text);
  const tb = textNormalisieren(b.text);
  if (ta === tb) return true;
  if (Math.min(ta.length, tb.length) >= 5 && (ta.startsWith(tb) || tb.startsWith(ta))) return true;
  return aehnlichkeit(ta, tb) >= 0.6;
}

/**
 * Stimmen Summe und, falls gelesen, jede MwSt-Gruppe? Zeilen ohne Kennzeichen verteilt steuerErgaenzen() danach; hier darf
 * eine Gruppe dann nur nicht überlaufen.
 */
export function stimmt(bon: Bon, positionen = bon.positionen): boolean {
  if (bon.summe == null) return false;
  if (positionen.reduce((a, p) => a + p.preis, 0) !== bon.summe) return false;
  const bekannt = new Set(bon.steuer.map((s) => s.kennzeichen));
  const offen = positionen.some((p) => !p.kennzeichen || !bekannt.has(p.kennzeichen));
  for (const s of bon.steuer) {
    const gruppe = positionen.filter((p) => p.kennzeichen === s.kennzeichen).reduce((a, p) => a + p.preis, 0);
    if (offen ? gruppe > s.brutto : gruppe !== s.brutto) return false;
  }
  return true;
}

/** Die beste Lesung mit Zeilen aus den anderen reparieren. Liefert die geänderten Positionen oder null. */
export function abgleichen(basis: Bon, andere: Bon[]): Position[] | null {
  if (basis.summe == null || stimmt(basis)) return null;
  const aenderungen: Aenderung[] = [];
  const gesehen = new Set<string>();
  // Rechenprobe der Zeile selbst: „3,000 x 2,29 EUR“ ergibt 6,87, gelesen war 6,67
  basis.positionen.forEach((q, index) => {
    if (q.menge == null || q.einzelpreis == null) return;
    const preis = Math.round(q.menge * q.einzelpreis);
    if (preis > 0 && preis !== q.preis) {
      gesehen.add(`p${index}:${preis}`);
      aenderungen.push({ art: "preis", index, preis });
    }
  });
  for (const bon of andere) {
    let letzteZuordnung = -1;
    for (const p of bon.positionen) {
      // Zur Zeile in der Basis mit ähnlichem Text, in Leserichtung nach der zuletzt zugeordneten
      const index = basis.positionen.findIndex((q, i) => i > letzteZuordnung && gleicherText(p, q));
      if (index >= 0) {
        letzteZuordnung = index;
        const q = basis.positionen[index]!;
        const schluessel = `p${index}:${p.preis}`;
        if (p.preis !== q.preis && !gesehen.has(schluessel)) {
          gesehen.add(schluessel);
          aenderungen.push({ art: "preis", index, preis: p.preis });
        }
        // Anderes Steuerkennzeichen gelesen (nur eines, das in der Tabelle steht)
        const kz = `k${index}:${p.kennzeichen}`;
        if (p.kennzeichen && p.kennzeichen !== q.kennzeichen && basis.steuer.some((t) => t.kennzeichen === p.kennzeichen) && !gesehen.has(kz)) {
          gesehen.add(kz);
          aenderungen.push({ art: "kennzeichen", index, kennzeichen: p.kennzeichen });
        }
      } else if (!basis.positionen.some((q) => q.preis === p.preis && gleicherText(p, q))) {
        // Nur in dieser Lesung vorhanden (nicht bloß in anderer Reihenfolge): als Einfügung nach der zuletzt zugeordneten Zeile
        const schluessel = `e${letzteZuordnung}:${textNormalisieren(p.text)}:${p.preis}`;
        if (!gesehen.has(schluessel)) {
          gesehen.add(schluessel);
          aenderungen.push({ art: "einfuegen", nach: letzteZuordnung, position: { ...p } });
        }
      }
    }
  }
  if (!aenderungen.length || aenderungen.length > 80) return null;

  const anwenden = (auswahl: Aenderung[]): Position[] => {
    const positionen = basis.positionen.map((p) => ({ ...p }));
    for (const a of auswahl) {
      if (a.art === "preis") positionen[a.index]!.preis = a.preis;
      if (a.art === "kennzeichen") positionen[a.index]!.kennzeichen = a.kennzeichen;
    }
    // Einfügungen von hinten, damit die Indizes stimmen
    const einfuegen = auswahl.filter((a): a is Extract<Aenderung, { art: "einfuegen" }> => a.art === "einfuegen").sort((a, b) => b.nach - a.nach);
    for (const e of einfuegen) positionen.splice(e.nach + 1, 0, { ...e.position });
    positionen.forEach((p, i) => (p.reihenfolge = i));
    return positionen;
  };

  // Kleinste Änderung zuerst; bei gleicher Größe zählen Einfügungen schwerer als Korrekturen einer gelesenen Zeile
  for (let groesse = 1; groesse <= MAX_AENDERUNGEN; groesse++) {
    const loesungen: Array<{ positionen: Position[]; einfuegungen: number }> = [];
    for (const auswahl of kombinationen(aenderungen, groesse)) {
      // Höchstens eine Änderung je Zeile und Art
      const zeilen = auswahl.filter((a) => a.art !== "einfuegen").map((a) => `${a.art}${(a as { index: number }).index}`);
      if (new Set(zeilen).size !== zeilen.length) continue;
      const positionen = anwenden(auswahl);
      if (stimmt(basis, positionen)) loesungen.push({ positionen, einfuegungen: auswahl.filter((a) => a.art === "einfuegen").length });
      if (loesungen.length > 20) return null;
    }
    if (!loesungen.length) continue;
    const wenigste = Math.min(...loesungen.map((l) => l.einfuegungen));
    const beste = loesungen.filter((l) => l.einfuegungen === wenigste);
    return beste.length === 1 ? beste[0]!.positionen : null;
  }
  return null;
}

function* kombinationen<T>(liste: T[], k: number, start = 0, bisher: T[] = []): Generator<T[]> {
  if (bisher.length === k) {
    yield bisher;
    return;
  }
  for (let i = start; i <= liste.length - (k - bisher.length); i++) yield* kombinationen(liste, k, i + 1, [...bisher, liste[i]!]);
}
