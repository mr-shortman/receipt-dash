// eBons: Textzeilen aus PDFs lesen (SPEC.md Abschnitt 16, B4, Aufgabe 007). Echte eBons gibt es im Repo noch nicht,
// deshalb baut der Test kleine PDFs selbst; der Parser braucht kein xref.
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pdfSeiten, pdfZeilen } from "../server/pdf.ts";

/** Eine Seite zum Bauen: der Inhaltsstrom, optional Flate gepackt, optional eine Type0-Teilschrift mit CMap */
interface Seite {
  inhalt: string;
  packen?: boolean;
  typ0?: string; // CMap-Text für eine Type0-Schrift statt Helvetica
}

/** Baut ein kleines PDF: Katalog, Seitenobjekte, je Seite Inhaltsstrom und Schrift */
function pdfBauen(seiten: Seite[]): Buffer {
  const teile: string[] = [];
  const kids: string[] = [];
  let nr = 3;
  for (const seite of seiten) {
    const seiteNr = nr++;
    const stromNr = nr++;
    const schriftNr = nr++;
    const cmapNr = seite.typ0 ? nr++ : 0;
    kids.push(`${seiteNr} 0 R`);
    teile.push(`${seiteNr} 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 ${schriftNr} 0 R >> >> /Contents ${stromNr} 0 R /MediaBox [0 0 595 842] >>\nendobj`);
    const roh = Buffer.from(seite.inhalt, "latin1");
    const strom = seite.packen ? deflateSync(roh) : roh;
    const filter = seite.packen ? "/Filter /FlateDecode " : "";
    teile.push(`${stromNr} 0 obj\n<< ${filter}/Length ${strom.length} >>\nstream\n${strom.toString("latin1")}\nendstream\nendobj`);
    if (seite.typ0) {
      teile.push(`${schriftNr} 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEE+Test /Encoding /Identity-H /ToUnicode ${cmapNr} 0 R >>\nendobj`);
      const cmap = Buffer.from(seite.typ0, "latin1");
      teile.push(`${cmapNr} 0 obj\n<< /Length ${cmap.length} >>\nstream\n${cmap.toString("latin1")}\nendstream\nendobj`);
    } else {
      teile.push(`${schriftNr} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`);
    }
  }
  const objekte = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj",
    `2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${seiten.length} >>\nendobj`,
    ...teile,
  ];
  return Buffer.from(`%PDF-1.4\n${objekte.join("\n")}\n%%EOF`, "latin1");
}

const CMAP = [
  "/CMapType 2 def",
  "1 beginbfchar",
  "<00E4> <00E4>", // ä
  "<00DF> <00DF>", // ß
  "<00AC> <20AC>", // €
  "endbfchar",
  "1 beginbfrange",
  "<0010> <0012> <0041>", // A B C
  "endbfrange",
  "endcmap",
].join("\n");

describe("eBon-Textzeilen aus PDFs", () => {
  it("liest unkomprimierte Zeilen mit WinAnsi-Schrift", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td (BIO VOLLMILCH) Tj 140 0 Td (1,19 B) Tj ET" }]);
    expect(pdfZeilen(pdf)).toEqual([["BIO VOLLMILCH  1,19 B"]]);
  });

  it("ergibt derselbe Strom mit FlateDecode dasselbe", () => {
    const inhalt = "BT /F1 9 Tf 20 700 Td (BIO VOLLMILCH) Tj 140 0 Td (1,19 B) Tj ET";
    expect(pdfZeilen(pdfBauen([{ inhalt, packen: true }]))).toEqual([["BIO VOLLMILCH  1,19 B"]]);
  });

  it("ordnet Zeilen von oben nach unten und Stücke innerhalb einer Zeile nach x", () => {
    const inhalt =
      "BT /F1 9 Tf 20 700 Td (Zeile eins) Tj 0 -20 Td (Zeile zwei) Tj 0 -20 Td (Zeile drei) Tj ET" +
      "BT /F1 9 Tf 1 0 0 1 125 600 Tm (Spaeter) Tj 1 0 0 1 85 600 Tm (Frueher) Tj ET";
    expect(pdfZeilen(pdfBauen([{ inhalt }]))).toEqual([["Zeile eins", "Zeile zwei", "Zeile drei", "Frueher Spaeter"]]);
  });

  it("beachtet die Skalierung der Textmatrix", () => {
    const inhalt = "BT /F1 1 Tf 9 0 0 9 20 700 Tm (Zeile eins) Tj 0 -1.2 Td (Zeile zwei) Tj ET";
    expect(pdfZeilen(pdfBauen([{ inhalt }]))).toEqual([["Zeile eins", "Zeile zwei"]]);
  });

  it("TD setzt den Zeilenabstand auf -ty, T* springt nach unten", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td (Eins) Tj 0 -12 TD (Zwei) Tj T* (Drei) Tj ET" }]);
    expect(pdfZeilen(pdf)).toEqual([["Eins", "Zwei", "Drei"]]);
    const pdf2 = pdfBauen([{ inhalt: "BT /F1 9 Tf 12 TL 20 700 Td (Eins) Tj T* (Zwei) Tj (Drei) ' ET" }]);
    expect(pdfZeilen(pdf2)).toEqual([["Eins", "Zwei", "Drei"]]);
  });

  it("rechnet TJ-Abstände zu Leerzeichen", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td [(SUM) -50 (ME) -800 (12,34)] TJ ET" }]);
    expect(pdfZeilen(pdf)).toEqual([["SUMME 12,34"]]);
    const pdf2 = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td [(SUMME) -300 (12,34)] TJ ET" }]);
    expect(pdfZeilen(pdf2)).toEqual([["SUMME 12,34"]]);
  });

  it("übersetzt Type0-Hexstrings über die ToUnicode-CMap", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 10 Tf 20 700 Td <0010001100E400DF00AC> Tj ET", typ0: CMAP }]);
    expect(pdfZeilen(pdf)).toEqual([["ABäß€"]]);
  });

  it("liest Umlaute in WinAnsi als oktale Zahlen", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td (K\\344se) Tj ET" }]);
    expect(pdfZeilen(pdf)).toEqual([["Käse"]]);
  });

  it("liest WinAnsi-Zeichen ab 0x80 als cp1252", () => {
    const pdf = pdfBauen([{ inhalt: "BT /F1 9 Tf 20 700 Td (Summe \\200 12,34) Tj ET" }]);
    expect(pdfZeilen(pdf)).toEqual([["Summe € 12,34"]]);
  });

  it("gibt je Seite ein Feld in Seitenreihenfolge", () => {
    const pdf = pdfBauen([
      { inhalt: "BT /F1 9 Tf 20 700 Td (Seite eins) Tj ET" },
      { inhalt: "BT /F1 9 Tf 20 700 Td (Seite zwei) Tj ET" },
    ]);
    expect(pdfZeilen(pdf)).toEqual([["Seite eins"], ["Seite zwei"]]);
  });

  it("lässt ein gescanntes PDF ohne Text und erkennt dessen Seitenbild weiter", async () => {
    const pdf = readFileSync(new URL("../example-receipts/BRN94DDF89838D7_000170.pdf", import.meta.url));
    expect(pdfZeilen(pdf)).toEqual([[]]);
    expect(await pdfSeiten(pdf)).toHaveLength(1);
  });
});