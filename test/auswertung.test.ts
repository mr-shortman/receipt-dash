import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buchungen, inflation, laspeyres, maerkte, monat, pfand, vorperiode, zusammenfassung } from "../server/auswertung.ts";
import { Bons } from "../server/bons.ts";
import { Datenbank, jetzt } from "../server/db.ts";
import type { Ergebnis } from "../server/erkennung/ablauf.ts";
import { pruefen, steuerErgaenzen } from "../server/erkennung/pruefen.ts";
import { umrechnen } from "../server/erkennung/regeln.ts";
import { zeilenSchluessel } from "../server/zuordnung.ts";

let db: Datenbank;
beforeEach(() => {
  db = new Datenbank(":memory:");
});

function markt(kette: string, marktart = "Supermarkt"): number {
  return db.eine<{ id: number }>("SELECT id FROM markt WHERE kette = ?", kette)?.id ?? db.einfuegen("markt", { kette, marktart, bestaetigt: true, angelegt: jetzt() });
}

function vp(name: string, grundeinheit: string, kategorie = "Milchprodukte & Eier"): number {
  const k = db.wert<number>("SELECT id FROM kategorie WHERE name = ?", kategorie)!;
  return db.eine<{ id: number }>("SELECT id FROM vergleichsprodukt WHERE name = ?", name)?.id ?? db.einfuegen("vergleichsprodukt", { name, grundeinheit, kategorie_id: k });
}

interface Pos {
  text: string;
  preis: number;
  art?: string;
  kz?: string;
  satz?: number;
  vp?: [string, string];
  packung?: [number, string];
  bestaetigt?: boolean;
  bezug?: number;
  menge?: number;
  einheit?: string;
}

function bon(kette: string, datum: string, positionen: Pos[], optionen: { marktart?: string; steuer?: Array<[string, number, number, number]> } = {}): number {
  const m = markt(kette, optionen.marktart);
  const summe = positionen.reduce((a, p) => a + p.preis, 0);
  const bonId = db.einfuegen("bon", { markt_id: m, datum, summe, status: "fertig", angelegt: jetzt() });
  for (const [kz, satz, steuer, brutto] of optionen.steuer ?? []) db.einfuegen("bon_steuer", { bon_id: bonId, kennzeichen: kz, satz, netto: brutto - steuer, steuer, brutto, gelesen: true });
  const ids: number[] = [];
  positionen.forEach((p, i) => {
    let zuordnung: number | null = null;
    if ((p.art ?? "artikel") === "artikel" && p.vp) {
      const schluessel = zeilenSchluessel(p.text);
      zuordnung = db.eine<{ id: number }>("SELECT id FROM zuordnung WHERE kette = ? AND schluessel = ?", kette, schluessel)?.id ?? null;
      if (!zuordnung) {
        const artikel = db.einfuegen("artikel", {
          name: p.text,
          vergleichsprodukt_id: vp(p.vp[0], p.vp[1]),
          packung_menge: p.packung?.[0] ?? null,
          packung_einheit: p.packung?.[1] ?? null,
          angelegt: jetzt(),
        });
        zuordnung = db.einfuegen("zuordnung", { kette, schluessel, beispieltext: p.text, artikel_id: artikel, bestaetigt: p.bestaetigt ?? true, vorgeschlagen_von: "test", geaendert: jetzt() });
      }
    }
    ids.push(
      db.einfuegen("position", {
        bon_id: bonId,
        reihenfolge: i,
        rohtext: p.text,
        text: p.text,
        preis: p.preis,
        art: p.art ?? "artikel",
        kennzeichen: p.kz ?? "A",
        satz: p.satz ?? 7,
        menge: p.menge ?? null,
        einheit: p.einheit ?? null,
        bezug_id: p.bezug != null ? ids[p.bezug]! : null,
        zuordnung_id: zuordnung,
        schluessel: zeilenSchluessel(p.text),
      }),
    );
  });
  return bonId;
}

describe("Geld richtig zählen", () => {
  it("Rabatt mindert seinen Artikel, Pfand ist keine Ausgabe, bonweiter Rabatt zählt extra", () => {
    bon(
      "Rewe",
      "2026-12-05",
      [
        { text: "COLA 1,5L", preis: 149, kz: "B", satz: 19, vp: ["Cola", "l"], packung: [1.5, "l"] },
        { text: "PFAND", preis: 25, art: "pfand", kz: "B", satz: 19, bezug: 0 },
        { text: "TOMATEN 500G", preis: 199, vp: ["Tomaten", "kg"], packung: [0.5, "kg"] },
        { text: "RABATT 20%", preis: -40, art: "rabatt", bezug: 2 },
        { text: "LEERGUT", preis: -75, art: "pfandrueckgabe", kz: "B", satz: 19 },
        { text: "COUPON", preis: -30, art: "bonrabatt" },
      ],
      { steuer: [["A", 7, 8, 129], ["B", 19, 16, 99]] },
    );
    const b = buchungen(db, { von: "2026-12-01", bis: "2027-01-01" });
    expect(b.map((x) => [x.text, x.ausgabe])).toEqual([
      ["COLA 1,5L", 149],
      ["TOMATEN 500G", 159],
      ["COUPON", -30],
    ]);
    // Grundpreis: 1,59 € für 0,5 kg = 3,18 €/kg
    expect(b[1]!.grundpreis).toBeCloseTo(318);
    expect(b[0]!.grundpreis).toBeCloseTo(99.33, 1);
    // Steueranteil aus der MwSt-Tabelle nach Brutto: Tomaten 159 von 129 brutto in A? Gruppe A: 199 - 40 - 30 = 129
    expect(b[1]!.steuer).toBeCloseTo((8 * 159) / 129);
    expect(pfand(db, "2026-12-01", "2027-01-01")).toEqual({ gezahlt: 25, zurueck: 75, offen: -50 });
    const m = monat(db, "2026-12-01", "2027-01-01", {});
    expect(m.gesamt).toBe(149 + 159 - 30);
    expect(m.kategorien.find((k) => k.id === -1)?.cent).toBe(-30);
  });

  it("Filter ohne Marktart und Vorperiode", () => {
    bon("Aral", "2026-12-02", [{ text: "SUPER E10", preis: 7537, menge: 42.13, einheit: "l", vp: ["Super E10", "l"] }], { marktart: "Tankstelle" });
    bon("Rewe", "2026-12-03", [{ text: "MILCH 1L", preis: 99, vp: ["H-Milch 1,5 %", "l"], packung: [1, "l"] }]);
    bon("Rewe", "2026-11-03", [{ text: "MILCH 1L", preis: 95, vp: ["H-Milch 1,5 %", "l"], packung: [1, "l"] }]);
    const m = monat(db, "2026-12-01", "2027-01-01", { ohneMarktart: ["Tankstelle"] });
    expect(m.gesamt).toBe(99);
    expect(m.vorher).toBe(95);
    expect(m.einkaeufe).toBe(1);
    const benzin = buchungen(db, { kette: "Aral" })[0]!;
    expect(benzin.grundpreis).toBeCloseTo(7537 / 42.13);
    expect(vorperiode("2026-12-01", "2027-01-01")).toEqual({ von: "2026-11-01", bis: "2026-12-01" });
    expect(vorperiode("2026-10-01", "2027-01-01")).toEqual({ von: "2026-07-01", bis: "2026-10-01" });
  });

  it("markiert, was auf unbestätigten Zuordnungen beruht", () => {
    bon("Rewe", "2026-12-03", [
      { text: "MILCH 1L", preis: 99, vp: ["H-Milch 1,5 %", "l"], packung: [1, "l"] },
      { text: "KAESE", preis: 279, vp: ["Gouda", "kg"], bestaetigt: false },
    ]);
    const m = monat(db, "2026-12-01", "2027-01-01", {});
    expect(m.unbestaetigt).toBe(279);
    expect(m.kategorien[0]!.unbestaetigt).toBe(279);
  });
});

describe("Preisindex", () => {
  it("Laspeyres je Produkt und Markt, gewichtet mit der Ausgabe im Basiszeitraum", () => {
    bon("Rewe", "2026-11-03", [
      { text: "MILCH 1L", preis: 100, vp: ["Milch", "l"], packung: [1, "l"] },
      { text: "BUTTER 250G", preis: 200, vp: ["Butter", "kg"], packung: [0.25, "kg"] },
    ]);
    bon("Rewe", "2026-12-03", [
      { text: "MILCH 1L", preis: 110, vp: ["Milch", "l"], packung: [1, "l"] },
      { text: "BUTTER 250G", preis: 200, vp: ["Butter", "kg"], packung: [0.25, "kg"] },
    ]);
    // Marktwechsel: im Basismonat bei Aldi, im Vergleichsmonat bei Rewe. Zählt nicht.
    bon("Aldi", "2026-11-04", [{ text: "QUARK", preis: 50, vp: ["Quark", "kg"], packung: [0.5, "kg"] }], { marktart: "Discounter" });
    bon("Rewe", "2026-12-04", [{ text: "QUARK", preis: 90, vp: ["Quark", "kg"], packung: [0.5, "kg"] }]);
    const kaeufe = buchungen(db, {});
    const l = laspeyres(kaeufe, { von: "2026-11-01", bis: "2026-12-01" }, { von: "2026-12-01", bis: "2027-01-01" })!;
    // (100 * 1.1 + 200 * 1.0) / 300 = 103,33
    expect(l.index).toBeCloseTo(103.333, 2);
    expect(l.n).toBe(2);
    const i = inflation(db, "2026-12");
    expect(i.mom).toBeNull(); // weniger als 15 Vergleichsprodukte
    expect(i.momN).toBe(2);
  });

  it("unbestätigte Zuordnungen zählen nicht", () => {
    bon("Rewe", "2026-11-03", [{ text: "MILCH 1L", preis: 100, vp: ["Milch", "l"], packung: [1, "l"], bestaetigt: false }]);
    bon("Rewe", "2026-12-03", [{ text: "MILCH 1L", preis: 110, vp: ["Milch", "l"], packung: [1, "l"] }]);
    const l = laspeyres(
      buchungen(db, {}).filter((b) => b.nutzerBestaetigt),
      { von: "2026-11-01", bis: "2026-12-01" },
      { von: "2026-12-01", bis: "2027-01-01" },
    );
    expect(l?.n).toBe(0);
  });
});

describe("Märkte und Zusammenfassung", () => {
  it("vergleicht Grundpreise und rechnet den Warenkorb nur über Produkte mit Preis überall", () => {
    bon("Rewe", "2026-12-03", [
      { text: "MILCH 1L", preis: 119, vp: ["H-Milch", "l"], packung: [1, "l"] },
      { text: "BUTTER", preis: 239, vp: ["Butter", "kg"], packung: [0.25, "kg"] },
    ]);
    bon("Edeka", "2026-12-04", [{ text: "H-MILCH 1L", preis: 99, vp: ["H-Milch", "l"], packung: [1, "l"] }]);
    const m = maerkte(db, { bis: "2026-12" });
    const g = m.gruppen.find((x) => x.marktart === "Supermarkt")!;
    const milch = g.produkte.find((p) => p.name === "H-Milch")!;
    expect(milch.guenstigste).toBe("Edeka");
    expect(g.warenkorb.produkte).toBe(1);
    expect(g.warenkorb.kosten).toEqual([
      { kette: "Edeka", kosten: 198 },
      { kette: "Rewe", kosten: 238 },
    ]);
    expect(g.warenkorb.abdeckung).toBeCloseTo((119 + 99) / (119 + 99 + 239));
  });

  it("schreibt Sätze, findet Neues und Preisanstiege", () => {
    bon("Rewe", "2026-11-03", [{ text: "BUTTER", preis: 199, vp: ["Butter", "kg"], packung: [0.25, "kg"] }]);
    bon("Rewe", "2026-12-03", [
      { text: "BUTTER", preis: 219, vp: ["Butter", "kg"], packung: [0.25, "kg"] },
      { text: "KAFFEE", preis: 599, vp: ["Kaffee", "kg"], packung: [0.5, "kg"] },
    ]);
    const z = zusammenfassung(db, "2026-12-01", "2027-01-01", {});
    expect(z.saetze[0]).toMatch(/^Im Dezember 1 Einkauf für 8,18\s€, 311 % mehr als im November\.$/);
    expect(z.saetze.join(" ")).toMatch(/Größter Preisanstieg: BUTTER, \+0,20\s€/);
    expect(z.neu.map((p) => p.name)).toEqual(["KAFFEE"]);
  });
});

describe("Bons speichern", () => {
  it("verknüpft vorhandene Zuordnungen, merkt Steuerkennzeichen und prüft nach Korrektur neu", () => {
    const bons = new Bons(db, mkdtempSync(join(tmpdir(), "receipt-dash-")));
    const bonId = db.einfuegen("bon", { status: "wird_gelesen", angelegt: jetzt() });
    const roh = {
      markt: "REWE Markt GmbH",
      adresse: "Hauptstr. 1, 12345 Musterstadt",
      datum: "03.12.26",
      summe: "3,38",
      positionen: [
        { text: "JA! H-MILCH 1,5% 1L", preis: "0,99", mwst: "A", art: "artikel" },
        { text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" },
      ],
      mwst_tabelle: [{ kennzeichen: "A", satz: "7", netto: "3,16", steuer: "0,22", brutto: "3,38" }],
    };
    const bonDaten = umrechnen(roh, []);
    steuerErgaenzen(bonDaten, new Map());
    // Zuordnung aus einem früheren Bon
    const artikel = db.einfuegen("artikel", { name: "Ja! H-Milch 1,5 %", angelegt: jetzt() });
    db.einfuegen("zuordnung", { kette: "Rewe", schluessel: zeilenSchluessel("JA! H-MILCH 1,5% 1L"), beispieltext: "x", artikel_id: artikel, bestaetigt: true, vorgeschlagen_von: "nutzer", geaendert: jetzt() });
    const ergebnis: Ergebnis = { bon: bonDaten, pruefung: pruefen(bonDaten, { heute: new Date("2026-12-04") }), versuch: 1, fotos: [], modellAufrufe: 1, dauerMs: 1 };
    bons.ergebnisSpeichern(bonId, ergebnis, "test");

    const b = db.eine<{ status: string; markt_id: number }>("SELECT * FROM bon WHERE id = ?", bonId)!;
    expect(b.status).toBe("fertig");
    expect(db.wert("SELECT kette FROM markt WHERE id = ?", b.markt_id)).toBe("Rewe");
    expect(db.alle("SELECT zuordnung_id FROM position WHERE bon_id = ? ORDER BY reihenfolge", bonId).map((p) => p.zuordnung_id)).toEqual([1, null]);
    expect(bons.kettenSaetze("Rewe")).toEqual(new Map([["A", 7]]));

    // Betrag von Hand falsch korrigiert: Bon muss geprüft werden
    const pid = db.wert<number>("SELECT id FROM position WHERE bon_id = ? AND reihenfolge = 1", bonId)!;
    db.aendern("position", pid, { preis: 249 });
    const p = bons.neuPruefen(bonId, { manuell: true });
    expect(p.ok).toBe(false);
    expect(db.wert("SELECT status FROM bon WHERE id = ?", bonId)).toBe("pruefen");

    // Gleiche Filiale beim nächsten Bon wiedererkannt, auch mit anders geschriebener Adresse
    expect(bons.marktZuordnen("REWE", "Hauptstraße 1 12345 Musterstadt")).toBe(b.markt_id);
    expect(bons.marktZuordnen("REWE", "Bahnhofstr. 9, 12345 Musterstadt")).not.toBe(b.markt_id);
  });
});

describe("Preisindex ohne Packungsgröße", () => {
  it("vergleicht dann den Stückpreis desselben Artikels", () => {
    bon("Edeka", "2026-11-03", [{ text: "BIO EIER", preis: 329, vp: ["Eier", "stk"] }]);
    bon("Edeka", "2026-12-03", [{ text: "BIO EIER", preis: 349, vp: ["Eier", "stk"] }]);
    const kaeufe = buchungen(db, {});
    expect(kaeufe[0]!.grundpreis).toBeNull();
    const l = laspeyres(kaeufe, { von: "2026-11-01", bis: "2026-12-01" }, { von: "2026-12-01", bis: "2027-01-01" })!;
    expect(l.n).toBe(1);
    expect(l.index).toBeCloseTo((349 / 329) * 100);
    // Im Marktvergleich zählen nur Käufe mit Grundpreis
    expect(maerkte(db, { bis: "2026-12" }).gruppen[0]!.produkte).toHaveLength(0);
  });
});
