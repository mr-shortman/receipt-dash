// Goldset aus geprüften Bons: server/goldset.ts und der Endpunkt POST /api/bons/:id/goldset.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../server/api.ts";
import { Bons } from "../server/bons.ts";
import { Datenbank, jetzt } from "../server/db.ts";
import type { Ergebnis } from "../server/erkennung/ablauf.ts";
import { ModellNichtErreichbar, type Modell } from "../server/erkennung/modell.ts";
import { pruefen, steuerErgaenzen } from "../server/erkennung/pruefen.ts";
import { umrechnen } from "../server/erkennung/regeln.ts";
import type { RohBon } from "../server/erkennung/typen.ts";
import { goldsetSchreiben, PruefungNichtBestanden, sollAusBon } from "../server/goldset.ts";
import { Warteschlange } from "../server/warteschlange.ts";
import { betragZuCent, centAlsText } from "../shared/geld.ts";

let db: Datenbank;
let bons: Bons;
let bilderOrdner: string;
let goldsetOrdner: string;

beforeEach(() => {
  db = new Datenbank(":memory:");
  bilderOrdner = mkdtempSync(join(tmpdir(), "receipt-dash-goldset-bilder-"));
  goldsetOrdner = mkdtempSync(join(tmpdir(), "receipt-dash-goldset-"));
  bons = new Bons(db, bilderOrdner);
});

/** Ein Bon, der ohne Modell entsteht: umrechnen, prüfen, speichern. */
function fertigerBon(roh: RohBon): number {
  const bonId = db.einfuegen("bon", { status: "wird_gelesen", angelegt: jetzt() });
  const bonDaten = umrechnen(roh, []);
  steuerErgaenzen(bonDaten, new Map());
  const ergebnis: Ergebnis = {
    bon: bonDaten,
    pruefung: pruefen(bonDaten, { heute: new Date("2026-12-19T12:00:00Z") }),
    versuch: 1,
    fotos: [],
    modellAufrufe: 0,
    dauerMs: 0,
  };
  bons.ergebnisSpeichern(bonId, ergebnis, "test");
  return bonId;
}

const beispielRoh: RohBon = {
  markt: "Beispiel Markt GmbH",
  adresse: "Beispielstr. 1, 12345 Beispielstadt",
  datum: "2026-12-18",
  uhrzeit: "10:15",
  summe: "2,75",
  positionen: [
    { text: "MILCH", preis: "1,00", mwst: "A" },
    { text: "PFAND FLASCHE", preis: "0,25", mwst: "B" },
    { text: "SEIFE", preis: "2,00", mwst: "B" },
    { text: "RABATT", preis: "-0,50" },
  ],
  mwst_tabelle: [
    { kennzeichen: "A", satz: "7", brutto: "1,00" },
    { kennzeichen: "B", satz: "19", brutto: "1,75" },
  ],
};

function fotoAnlegen(bonId: number, reihenfolge: number): void {
  const datei = `2026/12/${bonId}-${reihenfolge + 1}-test.jpg`;
  mkdirSync(join(bilderOrdner, "2026", "12"), { recursive: true });
  writeFileSync(join(bilderOrdner, datei), Buffer.from(`foto ${reihenfolge}`));
  db.einfuegen("bon_foto", { bon_id: bonId, reihenfolge, datei, pruefsumme: `test${reihenfolge}`, breite: 100, hoehe: 100, aufgenommen: jetzt() });
}

describe("centAlsText", () => {
  it("schreibt Cent als Text mit Komma, ohne Tausenderpunkte und ohne Eurozeichen", () => {
    expect(centAlsText(139)).toBe("1,39");
    expect(centAlsText(-50)).toBe("-0,50");
    expect(centAlsText(5)).toBe("0,05");
    expect(centAlsText(123456)).toBe("1234,56");
    expect(centAlsText(0)).toBe("0,00");
  });
});

describe("sollAusBon", () => {
  it("zwei Positionen, Pfand und Rabatt mit Bezug: Summe und Steuergruppen passen zu den Positionen", () => {
    const bonId = fertigerBon(beispielRoh);
    const soll = sollAusBon(db, bonId);
    expect(betragZuCent(soll.summe!)).toBe(soll.positionen.reduce((a, p) => a + betragZuCent(p.preis)!, 0));
    for (const gruppe of soll.mwst_tabelle) {
      const gruppenSumme = soll.positionen.filter((p) => p.mwst === gruppe.kennzeichen).reduce((a, p) => a + betragZuCent(p.preis)!, 0);
      expect(gruppenSumme).toBe(betragZuCent(gruppe.brutto));
    }
    // Der Rabatt hängt an seinem Artikel und hat dessen Kennzeichen geerbt
    const rabatt = db.eine<{ art: string; bezug_id: number | null; kennzeichen: string | null }>(
      "SELECT art, bezug_id, kennzeichen FROM position WHERE bon_id = ? AND art = 'rabatt'",
      bonId,
    );
    expect(rabatt).toBeDefined();
    expect(rabatt!.bezug_id).not.toBeNull();
    expect(rabatt!.kennzeichen).toBe("B");
    expect(soll.positionen.map((p) => p.art)).toEqual(["artikel", "pfand", "artikel", "rabatt"]);
  });

  it("Rundreise: der Bon aus edeka-2026-12-18.soll.json kommt mit denselben Werten heraus", () => {
    const datei = JSON.parse(readFileSync(new URL("../vlm/testdaten/edeka-2026-12-18.soll.json", import.meta.url), "utf8")) as {
      summe: string;
      positionen: Array<{ text: string; preis: string; mwst: string; art: string }>;
      mwst_tabelle: Array<{ kennzeichen: string; satz: string; netto: string; steuer: string; brutto: string }>;
    };
    const bonId = fertigerBon({
      markt: "EDEKA SB-Warenhausg. Südbayern mbH",
      adresse: "Hanauerstr. 68, 80993 München",
      datum: "2026-12-18",
      uhrzeit: "14:42",
      summe: datei.summe,
      posten: "11",
      positionen: datei.positionen.map((p) => ({ text: p.text, preis: p.preis, mwst: p.mwst })),
      mwst_tabelle: datei.mwst_tabelle.map((m) => ({ kennzeichen: m.kennzeichen, satz: m.satz, netto: m.netto, steuer: m.steuer, brutto: m.brutto })),
    });
    expect(db.eine<{ status: string }>("SELECT status FROM bon WHERE id = ?", bonId)!.status).toBe("fertig");
    const soll = sollAusBon(db, bonId);
    expect(soll.quelle).toBe("app");
    expect(soll.summe).toBe(datei.summe);
    expect(soll.positionen.map((p) => p.preis)).toEqual(datei.positionen.map((p) => p.preis));
    expect(soll.positionen.map((p) => p.mwst)).toEqual(datei.positionen.map((p) => p.mwst));
    expect(soll.positionen.map((p) => p.art)).toEqual(datei.positionen.map((p) => p.art));
    expect(soll.mwst_tabelle.map((m) => m.brutto)).toEqual(datei.mwst_tabelle.map((m) => m.brutto));
  });
});

describe("goldsetSchreiben", () => {
  it("Bon mit nicht bestandener Prüfung: Fehler, keine Datei geschrieben", () => {
    const bonId = fertigerBon({ ...beispielRoh, summe: "3,10" });
    expect(db.eine<{ status: string }>("SELECT status FROM bon WHERE id = ?", bonId)!.status).toBe("pruefen");
    expect(() => goldsetSchreiben(db, bons, bonId, goldsetOrdner)).toThrow(PruefungNichtBestanden);
    expect(readdirSync(goldsetOrdner)).toHaveLength(0);
  });

  it("Abweichung als in Ordnung markiert: Fehler, keine Datei geschrieben", () => {
    const bonId = fertigerBon(beispielRoh);
    db.aendern("bon", bonId, { abweichung_ok: true });
    expect(() => goldsetSchreiben(db, bons, bonId, goldsetOrdner)).toThrow(PruefungNichtBestanden);
    expect(readdirSync(goldsetOrdner)).toHaveLength(0);
  });

  it("Zwei Fotos: name-1.jpg, name-2.jpg und name.soll.json im Ordner", () => {
    const bonId = fertigerBon(beispielRoh);
    fotoAnlegen(bonId, 0);
    fotoAnlegen(bonId, 1);
    const ergebnis = goldsetSchreiben(db, bons, bonId, goldsetOrdner);
    expect(ergebnis.name).toBe(`beispiel-markt-2026-12-18-${bonId}`);
    expect(ergebnis.dateien).toEqual([`${ergebnis.name}-1.jpg`, `${ergebnis.name}-2.jpg`, `${ergebnis.name}.soll.json`]);
    expect(readdirSync(goldsetOrdner).sort()).toEqual([`${ergebnis.name}-1.jpg`, `${ergebnis.name}-2.jpg`, `${ergebnis.name}.soll.json`].sort());
    const inhalt = JSON.parse(readFileSync(join(goldsetOrdner, `${ergebnis.name}.soll.json`), "utf8")) as { quelle: string; kette: string; datum: string };
    expect(inhalt.quelle).toBe("app");
    expect(inhalt.kette).toBe("Beispiel Markt");
    expect(inhalt.datum).toBe("2026-12-18");
    expect(readFileSync(join(goldsetOrdner, `${ergebnis.name}-1.jpg`), "utf8")).toBe("foto 0");
    expect(readFileSync(join(goldsetOrdner, `${ergebnis.name}-2.jpg`), "utf8")).toBe("foto 1");
  });
});

describe("API POST /api/bons/:id/goldset", () => {
  // Testmodell, das nie erreichbar ist; die Warteschlange wird nicht gestartet
  const modell: Modell = {
    name: "test",
    abschreiben: async () => {
      throw new ModellNichtErreichbar("aus");
    },
    datumLesen: async () => ({ datum: "", uhrzeit: "", roh: "" }),
    fragen: async () => {
      throw new ModellNichtErreichbar("aus");
    },
    erreichbar: async () => false,
  };

  it("200 mit name und dateien; bei Abweichung 409; ohne Ordner 404", async () => {
    const warteschlange = new Warteschlange(db, bons, modell, { aufnahmeTimeout: 120_000 });
    const app = api({ db, bons, warteschlange, ordner: null, goldsetOrdner });
    const bonId = fertigerBon(beispielRoh);

    const antwort = await app.request(`/api/bons/${bonId}/goldset`, { method: "POST" });
    expect(antwort.status).toBe(200);
    const json = (await antwort.json()) as { name: string; dateien: string[] };
    expect(json.name).toBe(`beispiel-markt-2026-12-18-${bonId}`);
    expect(json.dateien).toContain(`${json.name}.soll.json`);
    expect(readdirSync(goldsetOrdner)).toContain(`${json.name}.soll.json`);

    db.aendern("bon", bonId, { abweichung_ok: true });
    const abweichung = await app.request(`/api/bons/${bonId}/goldset`, { method: "POST" });
    expect(abweichung.status).toBe(409);
    expect(((await abweichung.json()) as { fehler: string }).fehler).toBeTruthy();

    const appOhneOrdner = api({ db, bons, warteschlange, ordner: null });
    const ohneOrdner = await appOhneOrdner.request(`/api/bons/${bonId}/goldset`, { method: "POST" });
    expect(ohneOrdner.status).toBe(404);
  });
});