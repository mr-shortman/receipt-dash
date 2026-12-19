// Ein geprüfter Bon als Goldset-Fall: name.soll.json und die Fotos daneben, messbar mit `pnpm eval --ordner`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { centAlsText } from "../shared/geld.ts";
import type { Bons } from "./bons.ts";
import { type Datenbank } from "./db.ts";
import type { Pruefung } from "./erkennung/typen.ts";

/** Eine Bonzeile im Soll-Format: Beträge als Text mit Komma, Kennzeichen als Buchstabe. */
export interface SollPosition {
  text: string;
  preis: string;
  mwst: string | null;
  art: string;
  menge?: number;
  einzelpreis?: string;
}

/** Eine Steuergruppe im Soll-Format, Satz als Text ohne Prozentzeichen. */
export interface SollSteuergruppe {
  kennzeichen: string;
  satz: string;
  netto?: string;
  steuer?: string;
  brutto: string;
}

export interface Soll {
  quelle: "app";
  kette: string | null;
  markt: string | null;
  adresse: string | null;
  datum: string | null;
  uhrzeit: string | null;
  summe: string | null;
  posten: number | null;
  positionen: SollPosition[];
  mwst_tabelle: SollSteuergruppe[];
}

/** Die Prüfung des Bons ist nicht bestanden: das Soll würde nicht auf den Cent stimmen. */
export class PruefungNichtBestanden extends Error {}

/** Steuersatz als Text: 7 → „7“, 7.5 → „7,5“. Ohne Prozentzeichen. */
function satzAlsText(satz: number): string {
  return Number.isInteger(satz) ? String(satz) : String(satz).replace(".", ",");
}

/**
 * Ein Bon in das Soll-Format der Goldset-Dateien. Ohne Prüfung: wer schreibt, hat sie schon bestanden.
 * Menge und Einzelpreis stehen nur bei Positionen mit Menge ungleich 1.
 */
export function sollAusBon(db: Datenbank, bonId: number): Soll {
  const bon = db.eine<{
    kette: string | null;
    filiale: string | null;
    name_gelesen: string | null;
    adresse: string | null;
    datum: string | null;
    uhrzeit: string | null;
    summe: number | null;
    posten: number | null;
  }>(
    `SELECT m.kette, m.filiale, m.name_gelesen, m.adresse, b.datum, b.uhrzeit, b.summe, b.posten
       FROM bon b LEFT JOIN markt m ON m.id = b.markt_id
      WHERE b.id = ?`,
    bonId,
  );
  if (!bon) throw new Error(`Bon ${bonId} gibt es nicht`);
  const positionen = db.alle<{ text: string; preis: number; kennzeichen: string | null; art: string; menge: number | null; einzelpreis: number | null }>(
    "SELECT text, preis, kennzeichen, art, menge, einzelpreis FROM position WHERE bon_id = ? ORDER BY reihenfolge",
    bonId,
  );
  const steuer = db.alle<{ kennzeichen: string; satz: number; netto: number; steuer: number; brutto: number }>(
    "SELECT kennzeichen, satz, netto, steuer, brutto FROM bon_steuer WHERE bon_id = ? ORDER BY kennzeichen",
    bonId,
  );
  return {
    quelle: "app",
    kette: bon.kette,
    markt: bon.filiale ?? bon.name_gelesen,
    adresse: bon.adresse,
    datum: bon.datum,
    uhrzeit: bon.uhrzeit,
    summe: bon.summe == null ? null : centAlsText(bon.summe),
    posten: bon.posten,
    positionen: positionen.map((p) => {
      const zeile: SollPosition = { text: p.text, preis: centAlsText(p.preis), mwst: p.kennzeichen, art: p.art };
      if (p.menge != null && p.menge !== 1) {
        zeile.menge = p.menge;
        if (p.einzelpreis != null) zeile.einzelpreis = centAlsText(Math.round(p.einzelpreis));
      }
      return zeile;
    }),
    mwst_tabelle: steuer.map((s) => ({
      kennzeichen: s.kennzeichen,
      satz: satzAlsText(s.satz),
      netto: centAlsText(s.netto),
      steuer: centAlsText(s.steuer),
      brutto: centAlsText(s.brutto),
    })),
  };
}

/**
 * Geprüften Bon in den Goldset-Ordner schreiben: `name.soll.json` und die Fotos daneben. Name `<kette>-<datum>-<bonId>`,
 * Kette klein, Leerzeichen und `/` als `-`. Ein Foto → `name.jpg`, mehrere → `name-1.jpg`, `name-2.jpg` … wie der Eval sie sucht.
 * Wirft `PruefungNichtBestanden`, wenn die Prüfung nicht ok ist oder die Abweichung als in Ordnung markiert wurde.
 */
export function goldsetSchreiben(db: Datenbank, bons: Bons, bonId: number, ordner: string): { name: string; dateien: string[] } {
  const bon = db.eine<{ pruefung: string | null; pruef_text: string | null; abweichung_ok: number }>(
    "SELECT pruefung, pruef_text, abweichung_ok FROM bon WHERE id = ?",
    bonId,
  );
  if (!bon) throw new Error(`Bon ${bonId} gibt es nicht`);
  const pruefung = bon.pruefung ? (JSON.parse(bon.pruefung) as Pruefung) : null;
  if (!pruefung?.ok) throw new PruefungNichtBestanden(bon.pruef_text ?? "Prüfung nicht bestanden");
  if (bon.abweichung_ok) throw new PruefungNichtBestanden("Abweichung ist als in Ordnung markiert: das Soll stimmt nicht auf den Cent");

  const soll = sollAusBon(db, bonId);
  const kette = (soll.kette ?? "unbekannt").toLowerCase().replace(/\s+/g, "-").replace(/\//g, "-");
  const name = `${kette}-${soll.datum ?? "unbekannt"}-${bonId}`;
  mkdirSync(ordner, { recursive: true });
  const fotos = bons.fotos(bonId);
  const dateien: string[] = [];
  fotos.forEach((f, i) => {
    const datei = fotos.length === 1 ? `${name}.jpg` : `${name}-${i + 1}.jpg`;
    writeFileSync(join(ordner, datei), bons.fotoLesen(f));
    dateien.push(datei);
  });
  writeFileSync(join(ordner, `${name}.soll.json`), `${JSON.stringify(soll, null, 2)}\n`);
  dateien.push(`${name}.soll.json`);
  return { name, dateien };
}