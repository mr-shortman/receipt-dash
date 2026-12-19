import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pruefen, steuerErgaenzen } from "../server/erkennung/pruefen.ts";
import { regelnAnwenden, steuerzeileLesen, umrechnen } from "../server/erkennung/regeln.ts";
import type { RohBon, RohTeil } from "../server/erkennung/typen.ts";
import { betragZuCent, datumAusText, kennzeichenNormalisieren, mengeAusText, packungAusText, uhrzeitAusText } from "../server/erkennung/umrechnen.ts";
import { ueberlappung, zusammenfuehren } from "../server/erkennung/zusammenfuehren.ts";
import { adresseSchluessel, ketteErkennen } from "../server/maerkte.ts";

const heute = new Date("2026-12-19T12:00:00Z");
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as { teile: Array<{ oben: number; unten: number; daten: RohBon }> };
const teile = (name: string): RohTeil[] => fixture(name).teile.map((t) => ({ foto: 0, ...t }));

describe("Schritt 2: umrechnen", () => {
  it("liest Beträge als Cent", () => {
    expect(betragZuCent("1,39")).toBe(139);
    expect(betragZuCent("-0,40")).toBe(-40);
    expect(betragZuCent("0,40-")).toBe(-40);
    expect(betragZuCent("1.234,56")).toBe(123456);
    expect(betragZuCent("0,15*")).toBe(15);
    expect(betragZuCent("EUR 14,85")).toBe(1485);
    expect(betragZuCent("1")).toBeNull();
    expect(betragZuCent("")).toBeNull();
  });

  it("liest Datum und Uhrzeit in vielen Formen", () => {
    expect(datumAusText("18.12.26")).toBe("2026-12-18");
    expect(datumAusText("18.12.2026  17:42")).toBe("2026-12-18");
    expect(datumAusText("2026-12-18T13:42:27.000Z")).toBe("2026-12-18");
    expect(datumAusText("31.02.2026")).toBeNull();
    expect(uhrzeitAusText("18.12.26 14:42 0232322")).toBe("14:42");
    expect(uhrzeitAusText("9:57:12")).toBe("09:57");
    expect(uhrzeitAusText("1,59")).toBeNull();
  });

  it("erkennt Gewicht, Kraftstoff und Stückzahl", () => {
    expect(mengeAusText("1,152 kg x 1,49 EUR/kg")?.menge).toEqual({ menge: 1.152, einheit: "kg", einzelpreis: 149 });
    const benzin = mengeAusText("SUPER E10 42,13 l x 1,789 EUR/l");
    expect(benzin?.menge).toEqual({ menge: 42.13, einheit: "l", einzelpreis: 178.9 });
    expect(benzin?.rest).toBe("SUPER E10");
    const pizza = mengeAusText("Rosenm.Pizzam 1,59 € x 2");
    expect(pizza?.menge).toEqual({ menge: 2, einheit: "stk", einzelpreis: 159 });
    expect(pizza?.rest).toBe("Rosenm.Pizzam");
    expect(mengeAusText("2 x 0,99")?.menge).toEqual({ menge: 2, einheit: "stk", einzelpreis: 99 });
    expect(mengeAusText("BIO VOLLM. 3,8% 1L")).toBeNull();
  });

  it("liest Packungsgrößen, aber keine Prozentangaben", () => {
    expect(packungAusText("BIO VOLLM. 3,8% 1L")).toEqual({ menge: 1, einheit: "l" });
    expect(packungAusText("GOUDA JUNG SCHEIBEN 400G")).toEqual({ menge: 0.4, einheit: "kg" });
    expect(packungAusText("COCA COLA ZERO 1,5L")).toEqual({ menge: 1.5, einheit: "l" });
    expect(packungAusText("WASSER 6X1,5L")).toEqual({ menge: 9, einheit: "l" });
    expect(packungAusText("SPUELI ZITRONE 500ML")).toEqual({ menge: 0.5, einheit: "l" });
    expect(packungAusText("Club-Mate 0,5l")).toEqual({ menge: 0.5, einheit: "l" });
    expect(packungAusText("EIER 10ST")).toEqual({ menge: 10, einheit: "stk" });
    expect(packungAusText("TOMATEN RISPEN")).toBeNull();
  });

  it("bringt Steuerkennzeichen auf den Buchstaben der MwSt-Tabelle", () => {
    expect(kennzeichenNormalisieren("AW", ["A", "B"])).toBe("A");
    expect(kennzeichenNormalisieren("*B", ["A", "B"])).toBe("B");
    expect(kennzeichenNormalisieren("0", ["A"])).toBeNull();
    expect(kennzeichenNormalisieren("b", [])).toBe("B");
  });
});

describe("MwSt-Tabelle", () => {
  it("repariert vertauschte Spalten (Netto als Brutto gelesen)", () => {
    expect(steuerzeileLesen({ kennzeichen: "A", satz: "7", brutto: "16,31", steuer: "1,14" })).toMatchObject({ netto: 1631, steuer: 114, brutto: 1745 });
    expect(steuerzeileLesen({ kennzeichen: "B", satz: "19", brutto: "2,13", steuer: "0,41" })).toMatchObject({ netto: 213, steuer: 41, brutto: 254 });
    expect(steuerzeileLesen({ kennzeichen: "A", satz: "7", brutto: "44,80", netto: "44,80", steuer: "3,14" })).toMatchObject({ brutto: 4794 });
    expect(steuerzeileLesen({ kennzeichen: "A", satz: "7", netto: "11,36", steuer: "0,80", brutto: "12,16" })).toMatchObject({ brutto: 1216, gelesen: true });
  });

  it("verwirft Zeilen, die keine sein können", () => {
    expect(steuerzeileLesen({ kennzeichen: "A", satz: "0,9", brutto: "0,99" })).toBeNull();
    expect(steuerzeileLesen({ kennzeichen: "DE 812758864", satz: "19,6", brutto: "19,69" })).toBeNull();
    expect(steuerzeileLesen({ kennzeichen: "NETTO", satz: "44,8", brutto: "44,80" })).toBeNull();
  });
});

describe("Schritt 3: Regeln", () => {
  it("erkennt Pfand, Rabatt unter dem Artikel und bonweiten Rabatt", () => {
    const bon = umrechnen(
      {
        positionen: [
          { text: "COCA COLA ZERO 1,5L", preis: "1,49", mwst: "B", art: "artikel" },
          { text: "PFAND 0,25", preis: "0,25", mwst: "B", art: "artikel" },
          { text: "TOMATEN RISPEN 500G", preis: "1,99", mwst: "A", art: "artikel" },
          { text: "RABATT 20%", preis: "-0,40", art: "rabatt" },
          { text: "LEERGUT", preis: "-0,75", mwst: "B", art: "artikel" },
          { text: "10% auf Ihren Einkauf", preis: "-0,30", art: "rabatt" },
        ],
      },
      [],
    );
    expect(bon.positionen.map((p) => p.art)).toEqual(["artikel", "pfand", "artikel", "rabatt", "pfandrueckgabe", "bonrabatt"]);
    expect(bon.positionen[1]!.bezug).toBe(0);
    expect(bon.positionen[3]!.bezug).toBe(2);
    // Rabatt ohne Kennzeichen erbt das seines Artikels
    expect(bon.positionen[3]!.kennzeichen).toBe("A");
  });

  it("hängt eine als Position gelieferte Gewichtszeile an den Artikel davor", () => {
    const bon = umrechnen(
      {
        positionen: [
          { text: "BANANEN CHIQ.", preis: "1,72", mwst: "A", art: "artikel" },
          { text: "1,152 kg x 1,49 EUR/kg", preis: "1,72", mwst: "A", art: "artikel" },
        ],
      },
      [],
    );
    expect(bon.positionen).toHaveLength(1);
    expect(bon.positionen[0]).toMatchObject({ text: "BANANEN CHIQ.", menge: 1.152, einheit: "kg", zusatz: "1,152 kg x 1,49 EUR/kg" });
  });

  it("lässt Regeln auf bereits umgerechnete Positionen laufen", () => {
    expect(regelnAnwenden([])).toEqual([]);
  });
});

describe("Schritt 4: Prüfen", () => {
  it("findet die Steuergruppe einer Zeile ohne Kennzeichen über die Lücke", () => {
    const bon = umrechnen(
      {
        summe: "19,99",
        datum: "18.12.26",
        positionen: [
          { text: "G&G XXL Hamb.Buns", preis: "0,99", mwst: "A", art: "artikel" },
          { text: "Rüg.Veg.Kn.Bleu", preis: "3,29", mwst: "A", art: "artikel" },
          { text: "E.Gen.Herz.Kartof.", preis: "1,39", mwst: "AW", art: "artikel" },
          { text: "Herz.Brioche Bun", preis: "1,69", mwst: "A", art: "artikel" },
          { text: "Beleg Frischfleisch + Geflüg", preis: "6,01", art: "artikel" },
          { text: "G&G Mozzarella", preis: "1,79", mwst: "A", art: "artikel" },
          { text: "Almdudler 0,35l", preis: "1,15", mwst: "B", art: "artikel" },
          { text: "Pfand", preis: "0,15", mwst: "*B", art: "pfand" },
          { text: "Club-Mate 0,5l", preis: "1,09", mwst: "B", art: "artikel" },
          { text: "Pfand", preis: "0,15", mwst: "*B", art: "pfand" },
          { text: "Herz.Rösti Krok.", preis: "2,29", mwst: "A", art: "artikel" },
        ],
        mwst_tabelle: [
          { kennzeichen: "A", satz: "7", netto: "16,31", steuer: "1,14", brutto: "17,45" },
          { kennzeichen: "B", satz: "19", netto: "2,13", steuer: "0,41", brutto: "2,54" },
        ],
        posten: "11",
      },
      [],
    );
    steuerErgaenzen(bon, new Map());
    const p = pruefen(bon, { heute });
    expect(bon.positionen[4]).toMatchObject({ kennzeichen: "A", kennzeichenGedruckt: false, satz: 7 });
    expect(p.ok).toBe(true);
    expect(p.posten).toEqual({ gelesen: 11, gezaehlt: 11, ok: true });
  });

  it("nennt die Differenz und die betroffene Steuergruppe", () => {
    const bon = umrechnen(
      {
        summe: "14,85",
        datum: "18.12.2026",
        positionen: [
          { text: "A", preis: "14,05", mwst: "A", art: "artikel" },
          { text: "B", preis: "0,40", mwst: "B", art: "artikel" },
        ],
        mwst_tabelle: [
          { kennzeichen: "A", satz: "7", brutto: "14,05" },
          { kennzeichen: "B", satz: "19", brutto: "0,80" },
        ],
      },
      [],
    );
    steuerErgaenzen(bon, new Map());
    const p = pruefen(bon, { heute });
    expect(p.ok).toBe(false);
    expect(p.text?.replace(/\u00a0/g, " ")).toContain("Positionen 14,45 €, Bon 14,85 €: 0,40 € fehlen");
    expect(p.steuer.find((s) => !s.ok)?.kennzeichen).toBe("B");
    // Netto und Steuer aus Brutto und Satz berechnet
    expect(bon.steuer[0]).toMatchObject({ steuer: 92, netto: 1313, gelesen: false });
  });

  it("nimmt ohne MwSt-Tabelle die bestätigten Sätze der Kette", () => {
    const bon = umrechnen({ summe: "1,00", datum: "01.12.26", positionen: [{ text: "X", preis: "1,00", mwst: "B", art: "artikel" }] }, []);
    const { ausKette } = steuerErgaenzen(bon, new Map([["B", 19]]));
    expect(ausKette).toBe(true);
    expect(bon.positionen[0]!.satz).toBe(19);
    expect(pruefen(bon, { heute, ausKette }).ok).toBe(true);
  });

  it("findet Datum in der Zukunft unplausibel", () => {
    const bon = umrechnen({ summe: "1,00", datum: "01.12.27", positionen: [{ text: "X", preis: "1,00", art: "artikel" }] }, []);
    expect(pruefen(bon, { heute }).datum.ok).toBe(false);
  });
});

describe("Zusammenführen echter Modellantworten", () => {
  it("Edeka in drei Abschnitten: halluzinierte Summe, Tabelle und Zahlungszeilen fallen weg", () => {
    const { roh, lagen } = zusammenfuehren(teile("edeka-18-abschnitte.json"));
    const bon = umrechnen(roh, lagen);
    steuerErgaenzen(bon, new Map());
    expect(bon.summe).toBe(1999);
    expect(bon.positionen).toHaveLength(11);
    expect(bon.positionen.map((p) => p.art).filter((a) => a === "pfand")).toHaveLength(2);
    expect(bon.steuer.map((s) => [s.kennzeichen, s.satz, s.brutto])).toEqual([
      ["A", 7, 1745],
      ["B", 19, 254],
    ]);
    bon.datum = "2026-12-18";
    expect(pruefen(bon, { heute }).ok).toBe(true);
    expect(lagen.every((l) => l.y != null && l.y > 0 && l.y < 1)).toBe(true);
  });

  it("Edeka in zwei Abschnitten mit Mengenzeilen", () => {
    const { roh, lagen } = zusammenfuehren(teile("edeka-17-abschnitte.json"));
    const bon = umrechnen(roh, lagen);
    steuerErgaenzen(bon, new Map());
    expect(bon.summe).toBe(4794);
    expect(bon.positionen.reduce((a, p) => a + p.preis, 0)).toBe(4794);
    expect(bon.positionen.find((p) => p.text.startsWith("Goldst"))).toMatchObject({ menge: 3, einzelpreis: 179, preis: 537 });
    expect(bon.steuer).toHaveLength(1);
    expect(bon.posten).toBe(16);
  });

  it("synthetischer Bon: doppelte Gewichtszeile wird zum Zusatz", () => {
    const { roh, lagen } = zusammenfuehren(teile("synthetisch-ganz.json"));
    const bon = umrechnen(roh, lagen);
    steuerErgaenzen(bon, new Map());
    const p = pruefen(bon, { heute });
    expect(bon.positionen.find((x) => x.text.startsWith("BANANEN"))).toMatchObject({ menge: 1.152, einheit: "kg" });
    expect(bon.positionen.find((x) => x.text.startsWith("PFAND"))?.art).toBe("pfand");
    expect(p.ok).toBe(true);
  });

  it("entfernt doppelte Zeilen im Überlappungsbereich", () => {
    const a = [
      { text: "MILCH", preis: "0,99", art: "artikel" },
      { text: "BUTTER 250G", preis: "2,39", art: "artikel" },
      { text: "KAESE", preis: "2,79", art: "artikel" },
    ];
    const b = [
      { text: "BUTTER 25OG", preis: "2,39", art: "artikel" },
      { text: "KAESE", preis: "2,79", art: "artikel" },
      { text: "BROT", preis: "1,29", art: "artikel" },
    ];
    expect(ueberlappung(a, b)).toBe(2);
    const { roh } = zusammenfuehren([
      { foto: 0, oben: 0, unten: 0.5, daten: { markt: "REWE", positionen: a } },
      { foto: 1, oben: 0, unten: 1, daten: { positionen: b, summe: "7,46" } },
    ]);
    expect(roh.positionen.map((p) => p.text)).toEqual(["MILCH", "BUTTER 250G", "KAESE", "BROT"]);
    expect(roh.markt).toBe("REWE");
    expect(roh.summe).toBe("7,46");
  });
});

describe("Märkte", () => {
  it("erkennt Ketten und Marktarten", () => {
    expect(ketteErkennen("EDEKA SB-Warenhausg. Südbayern mbH")).toMatchObject({ kette: "Edeka", art: "Supermarkt", bekannt: true });
    expect(ketteErkennen("ALDI SÜD")).toMatchObject({ kette: "Aldi Süd", art: "Discounter" });
    expect(ketteErkennen("Aral Tankstelle")).toMatchObject({ kette: "Aral", art: "Tankstelle" });
    expect(ketteErkennen("FRISCHMARKT KRAUSE")).toMatchObject({ kette: "Frischmarkt Krause", art: "Supermarkt", bekannt: false });
    expect(ketteErkennen("Bäckerei Müller GmbH")).toMatchObject({ art: "Bäcker", bekannt: false });
  });

  it("vergleicht Adressen über Straße, Nummer und Postleitzahl", () => {
    expect(adresseSchluessel("Hanauerstr. 68, 80993 München")).toBe(adresseSchluessel("Hanauer Straße 68 80993 München"));
    expect(adresseSchluessel("Hauptstr. 12, 04109 Leipzig")).not.toBe(adresseSchluessel("Hauptstr. 14, 04109 Leipzig"));
  });
});

describe("Warenverzeichnis und Stichwörter", async () => {
  const { kategorieAusText, produktAusText } = await import("../server/kategorien.ts");
  it("findet Grundwörter am Wortanfang und am Wortende", () => {
    expect(produktAusText("VOLLKORNTOAST 500G")?.name).toBe("Toastbrot");
    expect(produktAusText("Goldst.Mozzar")?.name).toBe("Mozzarella");
    expect(produktAusText("Beleg Frischfleisch + Geflüg")?.name).toBe("Geflügel");
    expect(produktAusText("SPUELI ZITRONE 500ML")?.name).toBe("Spülmittel");
    expect(produktAusText("Rosenm.Pizzam")?.name).toBe("Mehl");
    expect(produktAusText("Gust.Pizza")?.name).toBe("Tiefkühlpizza");
    expect(produktAusText("SUPER E10 42,13 l")?.name).toBe("Super E10");
    expect(produktAusText("TOMATEN RISPEN 500G")?.name).toBe("Tomaten");
    expect(kategorieAusText("TOMATEN RISPEN 500G")).toBe("Obst & Gemüse");
    expect(kategorieAusText("Club-Mate 0,5l")).toBe("Getränke");
    expect(kategorieAusText("Preisvorteil")).toBeNull();
  });
});

describe("MwSt-Zeile mit Spaltenüberschrift statt Kennzeichen", () => {
  it("übernimmt den einzigen Buchstaben der Positionen", () => {
    const bon = umrechnen(
      {
        summe: "47,94",
        positionen: [
          { text: "Gust.Pizza", preis: "4,99", mwst: "A", art: "artikel" },
          { text: "Rana Ravioli", preis: "42,95", mwst: "A", art: "artikel" },
        ],
        // So am 19.12.2026 vom Modell gelesen (Edeka, „MwSt / NETTO / MwSt / UMSATZ“)
        mwst_tabelle: [
          { kennzeichen: "MwSt", satz: "7", brutto: "44,80", netto: "44,80", steuer: "3,14" },
          { kennzeichen: "MwSt", satz: "7", brutto: "47,94", netto: "47,94", steuer: "3,14" },
        ],
      },
      [],
    );
    expect(bon.steuer).toEqual([{ kennzeichen: "A", satz: 7, netto: 4480, steuer: 314, brutto: 4794, gelesen: true }]);
  });
});
