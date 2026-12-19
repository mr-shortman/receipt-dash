// Tests für den CSV-Export (server/export.ts) und die Export-Endpunkte der API.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../server/api.ts";
import { Bons } from "../server/bons.ts";
import { Datenbank, jetzt } from "../server/db.ts";
import { bonsCsv, csvFeld, positionenCsv } from "../server/export.ts";
import { ModellNichtErreichbar, type Modell } from "../server/erkennung/modell.ts";
import { Warteschlange } from "../server/warteschlange.ts";
import { zeilenSchluessel } from "../server/zuordnung.ts";

let db: Datenbank;
let app: ReturnType<typeof api>;

beforeEach(() => {
  db = new Datenbank(":memory:");
  const bons = new Bons(db, mkdtempSync(join(tmpdir(), "receipt-dash-export-")));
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
  const warteschlange = new Warteschlange(db, bons, modell, { aufnahmeTimeout: 120_000 });
  app = api({ db, bons, warteschlange, ordner: null });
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

describe("csvFeld", () => {
  it("null wird leer, Semikolon und Anführungszeichen werden gequotet", () => {
    expect(csvFeld(null)).toBe("");
    expect(csvFeld("einfach")).toBe("einfach");
    expect(csvFeld("Milch; 1L")).toBe('"Milch; 1L"');
    expect(csvFeld('Ja! "Bio"')).toBe('"Ja! ""Bio"""');
    expect(csvFeld("zeile\nbreak")).toBe('"zeile\nbreak"');
    expect(csvFeld(42)).toBe("42");
  });
});

describe("positionenCsv", () => {
  it("führt alle Positionen mit Komma als Dezimalzeichen, auch Pfand und Rabatt", () => {
    const bonId = bon("Rewe", "2026-12-05", [
      { text: "MILCH 1L", preis: 139, vp: ["H-Milch 1,5 %", "l"] },
      { text: "PFAND", preis: 25, art: "pfand", bezug: 0 },
      { text: "RABATT", preis: -50, art: "rabatt", bezug: 0 },
    ]);
    const zeilen = positionenCsv(db, "2026-12-01", "2027-01-01").split("\r\n");
    expect(zeilen).toHaveLength(5); // Kopf, drei Positionen, leer hinter dem letzten \r\n
    const daten = zeilen.slice(1, 4).map((z) => z.split(";"));
    expect(daten.map((z) => z[8])).toEqual(["1,39", "0,25", "-0,50"]);
    expect(daten.map((z) => z[7])).toEqual(["artikel", "pfand", "rabatt"]);
    expect(daten.map((z) => z[5])).toEqual([String(bonId), String(bonId), String(bonId)]);
    expect(daten.map((z) => z[16])).toEqual(["ja", "nein", "nein"]);
  });

  it("Menge mit Komma, Steuersatz als ganze Zahl, Kategorie und Artikel dabei", () => {
    bon("Rewe", "2026-12-05", [{ text: "MILCH 1L", preis: 139, menge: 1.152, einheit: "l", vp: ["H-Milch 1,5 %", "l"], packung: [1, "l"] }]);
    const z = positionenCsv(db, "2026-12-01", "2027-01-01").split("\r\n")[1]!.split(";");
    expect(z[10]).toBe("7");
    expect(z[11]).toBe("1,152");
    expect(z[12]).toBe("l");
    expect(z[13]).toBe("Milchprodukte & Eier");
    expect(z[14]).toBe("MILCH 1L");
    expect(z[15]).toBe("H-Milch 1,5 %");
  });

  it("Steuersatz bleibt unverändert: 5,5 ergibt 5,5, 19 ergibt 19", () => {
    bon("Rewe", "2026-12-05", [
      { text: "A", preis: 100, satz: 5.5 },
      { text: "B", preis: 200, satz: 19 },
    ]);
    const z = positionenCsv(db, "2026-12-01", "2027-01-01")
      .split("\r\n")
      .slice(1, -1)
      .map((zeile) => zeile.split(";")[10]);
    expect(z).toEqual(["5,5", "19"]);
  });

  it("beginnt mit BOM, Kopfzeile wie gefordert, Zeilenende \\r\\n", () => {
    bon("Rewe", "2026-12-05", [{ text: "MILCH 1L", preis: 139 }]);
    const csv = positionenCsv(db, "2026-12-01", "2027-01-01");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const zeilen = csv.slice(1).split("\r\n");
    expect(zeilen.at(-1)).toBe("");
    expect(zeilen[0]).toBe("Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Text;Art;Preis;Kennzeichen;Steuersatz;Menge;Einheit;Kategorie;Artikel;Vergleichsprodukt;Bestätigt");
  });

  it("lässt Bons ohne Status fertig/pruefen oder ohne Datum weg", () => {
    bon("Rewe", "2026-12-05", [{ text: "A", preis: 100 }]);
    const wartet = bon("Rewe", "2026-12-06", [{ text: "B", preis: 200 }]);
    db.aendern("bon", wartet, { status: "warteschlange" });
    const ohneDatum = bon("Rewe", "2026-12-07", [{ text: "C", preis: 300 }]);
    db.aendern("bon", ohneDatum, { datum: null });
    const positionen = positionenCsv(db, "2026-12-01", "2027-01-01").split("\r\n");
    expect(positionen.slice(1, -1)).toHaveLength(1);
    const bons = bonsCsv(db, "2026-12-01", "2027-01-01").split("\r\n");
    expect(bons.slice(1, -1)).toHaveLength(1);
  });

  it("von und bis grenzen ein, bis ist ausschließlich", () => {
    bon("Rewe", "2026-11-30", [{ text: "davor", preis: 100 }]);
    bon("Rewe", "2026-12-01", [{ text: "am Anfang", preis: 200 }]);
    bon("Rewe", "2026-12-31", [{ text: "am Ende", preis: 300 }]);
    bon("Rewe", "2027-01-01", [{ text: "danach", preis: 400 }]);
    const texte = positionenCsv(db, "2026-12-01", "2027-01-01")
      .split("\r\n")
      .slice(1, -1)
      .map((z) => z.split(";")[6]);
    expect(texte).toEqual(["am Anfang", "am Ende"]);
  });
});

describe("bonsCsv", () => {
  it("Summe als Dezimalkomma, Status und Positionszählung", () => {
    const bonId = bon("Rewe", "2026-12-05", [
      { text: "MILCH 1L", preis: 139, vp: ["H-Milch 1,5 %", "l"] },
      { text: "PFAND", preis: 25, art: "pfand" },
    ]);
    const z = bonsCsv(db, "2026-12-01", "2027-01-01").split("\r\n")[1]!.split(";");
    expect(z[0]).toBe("2026-12-05");
    expect(z[2]).toBe("Rewe");
    expect(z[4]).toBe("Supermarkt");
    expect(z[5]).toBe(String(bonId));
    expect(z[6]).toBe("1,64");
    expect(z[8]).toBe("fertig");
    expect(z[9]).toBe("2");
  });

  it("beginnt mit BOM und der Kopfzeile der Bons", () => {
    bon("Rewe", "2026-12-05", [{ text: "MILCH 1L", preis: 139 }]);
    const csv = bonsCsv(db, "2026-12-01", "2027-01-01");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1).split("\r\n")[0]).toBe("Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Summe;Zahlart;Status;Positionen");
  });
});

describe("Export-Endpunkte der API", () => {
  it("liefert CSV mit Typ und Dateinamen mit von und bis", async () => {
    bon("Rewe", "2026-12-05", [{ text: "MILCH 1L", preis: 139 }]);
    const r = await app.request("/api/export/positionen.csv?von=2026-12-01&bis=2027-01-01");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="receipt-dash-positionen-2026-12-01-2027-01-01.csv"');
    // text() verwirft das BOM beim Decodieren; prüfen, ob es als Bytes in der Antwort steht
    expect([...new Uint8Array(await r.arrayBuffer()).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const b = await app.request("/api/export/bons.csv?von=2026-12-01&bis=2027-01-01");
    expect(b.status).toBe(200);
    expect(b.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(b.headers.get("Content-Disposition")).toBe('attachment; filename="receipt-dash-bons-2026-12-01-2027-01-01.csv"');
  });

  it("ohne von und bis gilt alles", async () => {
    bon("Rewe", "2026-12-05", [{ text: "MILCH 1L", preis: 139 }]);
    bon("Edeka", "2020-03-04", [{ text: "BROT", preis: 199 }]);
    const r = await app.request("/api/export/positionen.csv");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="receipt-dash-positionen-0000-01-01-9999-12-31.csv"');
    expect((await r.text()).split("\r\n").slice(1, -1)).toHaveLength(2);
  });

  it("kaputte Datumswerte lehnt der API ab", async () => {
    const r = await app.request("/api/export/positionen.csv?von=05.12.2026");
    expect(r.status).toBe(400);
  });
});