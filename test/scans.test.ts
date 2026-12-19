// Regeln, die mit den gescannten Bons unter example-receipts/ dazukamen (SPEC.md Abschnitt 15).
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { bonFinden } from "../server/bilder.ts";
import { mengenReparieren, steuerErgaenzen } from "../server/erkennung/pruefen.ts";
import { keinePosition, steuerzeileLesen, umrechnen } from "../server/erkennung/regeln.ts";
import type { RohPosition } from "../server/erkennung/typen.ts";
import { kennzeichenNormalisieren, mengeAusText } from "../server/erkennung/umrechnen.ts";
import { anschluss } from "../server/erkennung/zusammenfuehren.ts";
import { istPdf, pdfSeiten } from "../server/pdf.ts";

const pos = (text: string, preis: string, mwst = "1"): RohPosition => ({ text, preis, mwst, art: "artikel" });

describe("PDF vom Scanner", () => {
  it("löst das eingebettete JPEG unverändert heraus", async () => {
    const pdf = readFileSync(new URL("../example-receipts/BRN94DDF89838D7_000170.pdf", import.meta.url));
    expect(istPdf(pdf)).toBe(true);
    const seiten = await pdfSeiten(pdf);
    expect(seiten).toHaveLength(1);
    const meta = await sharp(seiten[0]).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1600, 2288]);
  });

  it("findet den Bon auf weißem Scanner-Hintergrund", async () => {
    // Weißes Blatt, darauf ein schmaler „Bon“ aus Textzeilen links oben
    const zeilen = Array.from({ length: 30 }, (_, i) => ({
      input: { create: { width: 300, height: 8, channels: 3 as const, background: "#222" } },
      left: 60,
      top: 60 + i * 30,
    }));
    const bild = await sharp({ create: { width: 1400, height: 2000, channels: 3, background: "#fff" } }).composite(zeilen).jpeg().toBuffer();
    const r = await bonFinden(bild);
    expect(r).not.toBeNull();
    expect(r!.links).toBeLessThan(60);
    expect(r!.links + r!.breite).toBeGreaterThan(360);
    expect(r!.breite).toBeLessThan(500);
    expect(r!.hoehe).toBeLessThan(1100);
  });
});

describe("Zeilen, die keine Positionen sind", () => {
  it("erkennt Kartenbeleg, Fußzeile, MwSt-Zeilen und Adresse", () => {
    for (const t of ["Terminalnummer", "Gesamtbetrag", "Endbetrag in EUR", "Zahlungsart: BAR", "Tara: 28 g", "Yara: 8 g", "M Must", "1 7,00% 27,06 1,90 28,96", "21,01 1,47", "Ettaler Str. 3", "82496 Oberau", "UST", "Brutt"])
      expect(keinePosition(t, 100), t).toBe(true);
    for (const t of ["Beleg Frischfleisch + Geflüg", "Transaktion: M-Bäderkarte 100€", "Skyr 0,2% Mango", "Kartoffeln gepackt 2 kg", "Zartbitter Schokolade 60%"])
      expect(keinePosition(t, 100), t).toBe(false);
  });

  it("hängt Mengen- und Rabattzeilen an den Artikel und schneidet nach erreichter Summe ab", () => {
    const bon = umrechnen(
      {
        summe: "13,94",
        positionen: [
          pos("Bauernlaib", "3,58"),
          pos("0,712 x 5,03 EUR", "5,03"),
          pos("30,00% Rabatt 7,19 -> 5,03", "5,03"),
          pos("Demeter Heumilch Mozzarella", "6,87"),
          pos("3,000 x 2,29 EUR", "2,29"),
          pos("Bruderhahn Eier 10er", "3,49"),
          pos("Kartenzahlung", "13,94"),
          pos("Das Bondatum entspricht dem Lieferdatum", "0,00"),
          pos("Mit der Denns Bio App hättest du 0,21 € Cashback", "0,21"),
        ],
      },
      [],
    );
    expect(bon.positionen.map((p) => [p.text, p.preis])).toEqual([
      ["Bauernlaib", 358],
      ["Demeter Heumilch Mozzarella", 687],
      ["Bruderhahn Eier 10er", 349],
    ]);
    expect(bon.positionen[1]!.menge).toBe(3);
  });

  it("nimmt eine Mengenzeile über dem Artikel (Alnatura) als dessen Zusatz", () => {
    const bon = umrechnen({ summe: "11,47", positionen: [pos("Aceto Balsamico", "5,49", "A"), pos("2 X 2,99 EUR", "5,98", "A"), pos("Kokos Mango vegan", "5,98", "A")] }, []);
    expect(bon.positionen.map((p) => [p.text, p.preis, p.menge])).toEqual([
      ["Aceto Balsamico", 549, null],
      ["Kokos Mango vegan", 598, 2],
    ]);
  });

  it("liest Denns-Mengen mit drei Nachkommastellen", () => {
    expect(mengeAusText("3,000 x 1,99 EUR")?.menge).toEqual({ menge: 3, einheit: "stk", einzelpreis: 199 });
    expect(mengeAusText("0,712 x 5,03 EUR")?.menge).toEqual({ menge: 0.712, einheit: "kg", einzelpreis: 503 });
    expect(mengeAusText("0,440 kg x 3,99 EUR/kg")?.menge).toEqual({ menge: 0.44, einheit: "kg", einzelpreis: 399 });
  });
});

describe("MwSt-Tabelle aus Scans", () => {
  it("rechnet den Satz aus den Beträgen, wenn das Modell in die falsche Spalte rutscht", () => {
    expect(steuerzeileLesen({ kennzeichen: "1", satz: "37,8", brutto: "40,44", steuer: "2,64" })).toMatchObject({ kennzeichen: "1", satz: 7, netto: 3780 });
    expect(steuerzeileLesen({ kennzeichen: "A:19,00%", satz: "4,8", netto: "25,29", steuer: "4,81", brutto: "30,10" })).toMatchObject({ kennzeichen: "A", satz: 19 });
    expect(steuerzeileLesen({ kennzeichen: "02 = 7.00 %", satz: "1,4", brutto: "22,48", steuer: "1,47" })).toMatchObject({ kennzeichen: "2", satz: 7 });
  });

  it("verwirft Artikelzeilen, die das Modell in die Tabelle schreibt", () => {
    expect(steuerzeileLesen({ kennzeichen: "1", satz: "1,2", brutto: "1,29", netto: "1,29" })).toBeNull();
    expect(steuerzeileLesen({ kennzeichen: "00", satz: "00,0", brutto: "00,00" })).toBeNull();
  });

  it("behandelt Kennzeichen mit führender Null wie ohne", () => {
    expect(kennzeichenNormalisieren("02", ["2"])).toBe("2");
    expect(kennzeichenNormalisieren("01", [])).toBe("1");
  });

  it("verteilt Zeilen ohne Kennzeichen eindeutig auf zwei Gruppen", () => {
    const bon = umrechnen(
      {
        summe: "21,13",
        positionen: [pos("Käse", "4,16", ""), pos("Wein", "9,49", ""), pos("Brot", "3,49", "1"), pos("Hafer Drink", "2,39", ""), pos("Mozzarella", "1,60", "")],
        mwst_tabelle: [
          { kennzeichen: "1", satz: "7", brutto: "9,25", steuer: "0,61" },
          { kennzeichen: "2", satz: "19", brutto: "11,88", steuer: "1,90" },
        ],
      },
      [],
    );
    steuerErgaenzen(bon, new Map());
    expect(bon.positionen.map((p) => p.kennzeichen)).toEqual(["1", "2", "1", "2", "1"]);
  });
});

describe("Rechenproben", () => {
  it("korrigiert einen als Preis gelesenen Mengenwert, wenn die Summe danach stimmt", () => {
    const bon = umrechnen({ summe: "4,40", positionen: [pos("Dinkelsemmel", "3,00"), pos("3,000 x 1,29 EUR", "1,29"), pos("Zwiebeln rot", "0,13"), pos("0,132 kg x 3,99 EUR/kg", "3,99")] }, []);
    expect(bon.positionen.map((p) => p.preis)).toEqual([300, 13]);
    mengenReparieren(bon);
    expect(bon.positionen.map((p) => p.preis)).toEqual([387, 53]);
  });

  it("ändert nichts, wenn die Korrektur die Summe nicht trifft", () => {
    const bon = umrechnen({ summe: "9,99", positionen: [pos("Dinkelsemmel", "3,00"), pos("3,000 x 1,29 EUR", "1,29")] }, []);
    mengenReparieren(bon);
    expect(bon.positionen[0]!.preis).toBe(300);
  });

  it("schließt einen Abschnitt an, der mitten im Ende des vorigen beginnt", () => {
    const vorher = [pos("A", "1,00"), pos("Banane", "2,00"), pos("Apfel", "3,00"), pos("erfunden", "9,99")];
    const neu = [pos("Banane", "2,00"), pos("Apfel", "3,00"), pos("Birne", "4,00")];
    expect(anschluss(vorher, neu)).toEqual({ vorherBis: 1, neuAb: 0 });
    expect(anschluss([pos("A", "1,00"), pos("Banane", "2,00")], [pos("Banane", "2,00"), pos("C", "3,00")])).toEqual({ vorherBis: 2, neuAb: 1 });
  });
});

describe("Abgleich mehrerer Lesungen", () => {
  const bon = (positionen: RohPosition[], summe: string) =>
    umrechnen({ summe, positionen, mwst_tabelle: [{ kennzeichen: "A", satz: "7", brutto: summe }] }, []);

  it("setzt den richtig gelesenen Preis aus einer anderen Lesung ein", async () => {
    const { abgleichen } = await import("../server/erkennung/abgleich.ts");
    const basis = bon([pos("Vegane Mayo", "3,59", "A"), pos("Walnusskernbruch", "3,49", "A")], "7,48");
    const andere = bon([pos("Vegane Mayo", "3,99", "A"), pos("Walnusskernbruch", "3,49", "A")], "7,48");
    expect(abgleichen(basis, [andere])?.map((p) => p.preis)).toEqual([399, 349]);
  });

  it("fügt eine nur anderswo gelesene Rabattzeile ein", async () => {
    const { abgleichen } = await import("../server/erkennung/abgleich.ts");
    const basis = bon([pos("Tomaten", "5,31", "A"), pos("Paprika rot", "4,57", "A")], "7,82");
    const andere = bon([pos("Tomaten", "5,31", "A"), pos("* Wochenangebot * 7,90 EUR/kg", "-2,06", "A"), pos("Paprika rot", "4,57", "A")], "7,82");
    expect(abgleichen(basis, [andere])?.map((p) => p.preis)).toEqual([531, -206, 457]);
  });

  it("lässt den Bon, wenn zwei Änderungen gleich gut passen", async () => {
    const { abgleichen } = await import("../server/erkennung/abgleich.ts");
    const basis = bon([pos("Brot", "1,00", "A"), pos("Milch", "1,00", "A")], "2,40");
    const a = bon([pos("Brot", "1,40", "A"), pos("Milch", "1,00", "A")], "2,40");
    const b = bon([pos("Brot", "1,00", "A"), pos("Milch", "1,40", "A")], "2,40");
    expect(abgleichen(basis, [a, b])).toBeNull();
  });
});
