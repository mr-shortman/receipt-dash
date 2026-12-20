// Tests für die HTTP-API (server/api.ts): Fotos hochladen, Bons listen, korrigieren, zuordnen, auswerten und Fehler.
import { mkdtempSync, readFileSync } from "node:fs";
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
import type { RohBon, RohPosition } from "../server/erkennung/typen.ts";
import { Warteschlange } from "../server/warteschlange.ts";
import { betragZuCent } from "../shared/geld.ts";

let db: Datenbank;
let bons: Bons;
let app: ReturnType<typeof api>;

beforeEach(() => {
  db = new Datenbank(":memory:");
  bons = new Bons(db, mkdtempSync(join(tmpdir(), "receipt-dash-api-")));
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

function bild(name: string): File {
  return new File([readFileSync(new URL(`../vlm/testdaten/${name}`, import.meta.url))], name, { type: "image/jpeg" });
}

interface UploadErgebnis {
  bonId: number;
  fotoId: number;
  duplikatVon: number | null;
}

/** Fotos hochladen wie die Oberfläche: multipart mit Feld „datei" und Zusatzfeldern. */
async function hochladen(dateien: File[], felder: Record<string, string> = {}): Promise<UploadErgebnis[]> {
  const form = new FormData();
  for (const d of dateien) form.append("datei", d);
  for (const [k, v] of Object.entries(felder)) form.append(k, v);
  const r = await app.request("/api/bons/fotos", { method: "POST", body: form });
  expect(r.status).toBe(200);
  return (await r.json()) as UploadErgebnis[];
}

async function post(pfad: string, body: unknown): Promise<Response> {
  return await app.request(pfad, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function patch(pfad: string, body: unknown): Promise<Response> {
  return await app.request(pfad, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function statusVon(bonId: number): string {
  return db.wert<string>("SELECT status FROM bon WHERE id = ?", bonId)!;
}

function positionId(bonId: number, reihenfolge: number): number {
  return db.wert<number>("SELECT id FROM position WHERE bon_id = ? AND reihenfolge = ?", bonId, reihenfolge)!;
}

/** Fertigen Bon ohne Modell anlegen, wie im Test „Bons speichern": RohBon umrechnen, prüfen und speichern. */
function fertigerBon(positionen: RohPosition[], optionen: { datum?: string; markt?: string } = {}): number {
  const cent = positionen.reduce((a, p) => a + (betragZuCent(p.preis) ?? 0), 0);
  const summe = `${(cent / 100).toFixed(2).replace(".", ",")}`;
  const roh: RohBon = {
    markt: optionen.markt ?? "REWE Markt GmbH",
    adresse: "Hauptstr. 1, 12345 Musterstadt",
    datum: optionen.datum ?? "03.12.26",
    uhrzeit: "10:15",
    summe,
    positionen,
    mwst_tabelle: [{ kennzeichen: "A", satz: "7", brutto: summe }],
  };
  const bonId = db.einfuegen("bon", { status: "wird_gelesen", angelegt: jetzt() });
  const bonDaten = umrechnen(roh, []);
  steuerErgaenzen(bonDaten, new Map());
  const ergebnis: Ergebnis = { bon: bonDaten, pruefung: pruefen(bonDaten, { heute: new Date("2026-12-19") }), versuch: 1, fotos: [], modellAufrufe: 0, dauerMs: 0 };
  bons.ergebnisSpeichern(bonId, ergebnis, "test");
  return bonId;
}

describe("HTTP-API", () => {
  it("Status: nichts zu prüfen, Modell nicht erreichbar", async () => {
    const r = await app.request("/api/status");
    expect(r.status).toBe(200);
    const s = (await r.json()) as { pruefen: number; warteschlange: { modellErreichbar: boolean | null } };
    expect(s.pruefen).toBe(0);
    expect(s.warteschlange.modellErreichbar).toBe(false);
  });

  it("Foto hochladen: Bon in der Warteschlange, mit offen=1 bleibt er in der Aufnahme", async () => {
    const [erste] = await hochladen([bild("edeka-2026-12-17.jpg")]);
    expect(erste!.duplikatVon).toBeNull();
    expect(statusVon(erste!.bonId)).toBe("warteschlange");

    const [zweite] = await hochladen([bild("edeka-2026-12-18.jpg")], { offen: "1" });
    expect(statusVon(zweite!.bonId)).toBe("aufnahme");
    const r = await app.request(`/api/bons/${zweite!.bonId}/abschliessen`, { method: "POST" });
    expect(r.status).toBe(200);
    expect(statusVon(zweite!.bonId)).toBe("warteschlange");
  });

  it("Dasselbe Foto erneut: Duplikat-Hinweis, behalten setzt den Bon in die Warteschlange", async () => {
    const [erste] = await hochladen([bild("edeka-2026-12-17.jpg")]);
    const [zweite] = await hochladen([bild("edeka-2026-12-17.jpg")]);
    expect(zweite!.duplikatVon).toBe(erste!.bonId);
    expect(statusVon(zweite!.bonId)).toBe("duplikat");
    const hinweis = db.eine<{ id: number; art: string; bon_id: number; anderer_bon_id: number }>("SELECT * FROM hinweis WHERE art = 'duplikat'")!;
    expect(hinweis.bon_id).toBe(zweite!.bonId);
    expect(hinweis.anderer_bon_id).toBe(erste!.bonId);
    const r = await post(`/api/hinweise/${hinweis.id}`, { aktion: "behalten" });
    expect(r.status).toBe(200);
    expect(statusVon(zweite!.bonId)).toBe("warteschlange");
  });

  it("Teilen: jedes geteilte Bild wird ein eigener Bon, Weiterleitung auf /bons", async () => {
    const form = new FormData();
    form.append("datei", bild("edeka-2026-12-17.jpg"));
    form.append("datei", bild("edeka-2026-12-18.jpg"));
    const r = await app.request("/api/teilen", { method: "POST", body: form });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe("/bons");
    expect(db.wert<number>("SELECT COUNT(*) FROM bon")).toBe(2);
    expect(db.wert<number>("SELECT COUNT(*) FROM bon WHERE status = 'warteschlange'")).toBe(2);
  });

  it("Teilen: Datei ohne MIME-Typ wird am Inhalt erkannt", async () => {
    const daten = readFileSync(new URL("../vlm/testdaten/edeka-2026-12-17.jpg", import.meta.url));
    const form = new FormData();
    form.append("datei", new File([daten], "geteiltes-bild", { type: "" }));
    const r = await app.request("/api/teilen", { method: "POST", body: form });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe("/bons");
    expect(db.wert<number>("SELECT COUNT(*) FROM bon_foto")).toBe(1);
  });

  it("Teilen: PDF ohne Seitenbild geht mit Fehlermeldung zurück zur Bonsliste", async () => {
    const form = new FormData();
    form.append("datei", new File(["%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n"], "ebon.pdf", { type: "application/pdf" }));
    const r = await app.request("/api/teilen", { method: "POST", body: form });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe(`/bons?fehler=${encodeURIComponent("ebon.pdf: PDF ohne gescanntes Bild. Digitale Bons (eBons) liest receipt-dash noch nicht.")}`);
  });

  it("Teilen: ohne Datei geht es zurück zum Erfassen", async () => {
    const r = await app.request("/api/teilen", { method: "POST", body: new FormData() });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe("/erfassen");
  });

  it("Zwei Fotos in einem Bon: trennen und wieder verbinden", async () => {
    const ergebnisse = await hochladen([bild("edeka-2026-12-17.jpg"), bild("edeka-2026-12-18.jpg")], { einBon: "1" });
    expect(ergebnisse).toHaveLength(2);
    expect(ergebnisse[1]!.bonId).toBe(ergebnisse[0]!.bonId);
    const bonId = ergebnisse[0]!.bonId;
    expect(statusVon(bonId)).toBe("warteschlange");
    expect(db.wert<number>("SELECT COUNT(*) FROM bon_foto WHERE bon_id = ?", bonId)).toBe(2);

    const trennung = (await (await app.request(`/api/fotos/${ergebnisse[1]!.fotoId}/trennen`, { method: "POST" })).json()) as { bonId: number };
    expect(trennung.bonId).not.toBe(bonId);
    expect(statusVon(trennung.bonId)).toBe("warteschlange");
    expect(db.wert<number>("SELECT COUNT(*) FROM bon_foto WHERE bon_id = ?", bonId)).toBe(1);

    const r = await post(`/api/bons/${bonId}/verbinden`, { mit: trennung.bonId });
    expect(r.status).toBe(200);
    expect(db.wert<number>("SELECT COUNT(*) FROM bon_foto WHERE bon_id = ?", bonId)).toBe(2);
    expect((await app.request(`/api/bons/${trennung.bonId}`)).status).toBe(404);
  });

  it("Betrag korrigieren: Prüfung wird falsch, zurückgesetzt fertig, unlesbarer Betrag gibt 400", async () => {
    const bonId = fertigerBon([
      { text: "JA! H-MILCH 1,5% 1L", preis: "0,99", mwst: "A", art: "artikel" },
      { text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" },
    ]);
    expect(statusVon(bonId)).toBe("fertig");
    const pid = positionId(bonId, 1);

    const falsch = (await (await patch(`/api/positionen/${pid}`, { preis: "9,99" })).json()) as { pruefung: { ok: boolean } };
    expect(falsch.pruefung.ok).toBe(false);
    expect(statusVon(bonId)).toBe("pruefen");

    const zurueck = (await (await patch(`/api/positionen/${pid}`, { preis: "2,39" })).json()) as { pruefung: { ok: boolean } };
    expect(zurueck.pruefung.ok).toBe(true);
    expect(statusVon(bonId)).toBe("fertig");

    const unlesbar = await patch(`/api/positionen/${pid}`, { preis: "abc" });
    expect(unlesbar.status).toBe(400);
    expect(((await unlesbar.json()) as { fehler: string }).fehler).toContain("Betrag nicht lesbar");
  });

  it("Zeile hinzufügen und wieder entfernen, jeweils mit neuer Prüfung", async () => {
    const bonId = fertigerBon([
      { text: "JA! H-MILCH 1,5% 1L", preis: "0,99", mwst: "A", art: "artikel" },
      { text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" },
    ]);
    const neu = (await (await post(`/api/bons/${bonId}/positionen`, { text: "NEUE ZEILE", preis: "1,50" })).json()) as { id: number; pruefung: { ok: boolean } };
    expect(db.wert<number>("SELECT COUNT(*) FROM position WHERE bon_id = ?", bonId)).toBe(3);
    expect(neu.pruefung.ok).toBe(false);
    expect(statusVon(bonId)).toBe("pruefen");

    const weg = (await (await app.request(`/api/positionen/${neu.id}`, { method: "DELETE" })).json()) as { pruefung: { ok: boolean } };
    expect(db.wert<number>("SELECT COUNT(*) FROM position WHERE bon_id = ?", bonId)).toBe(2);
    expect(weg.pruefung.ok).toBe(true);
    expect(statusVon(bonId)).toBe("fertig");
  });

  it("Zeile zuordnen: bestätigte Zuordnung, Artikel und Vergleichsprodukt, nicht mehr in der Prüfliste", async () => {
    const kategorieId = db.wert<number>("SELECT id FROM kategorie WHERE name = ?", "Milchprodukte & Eier")!;
    const bonId = fertigerBon([{ text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" }]);
    const r = await post(`/api/positionen/${positionId(bonId, 0)}/zuordnen`, {
      neu: { name: "Butter", vergleichsprodukt: "Butter", grundeinheit: "kg", kategorieId },
    });
    expect(r.status).toBe(200);
    const { zuordnungId, artikelId } = (await r.json()) as { zuordnungId: number; artikelId: number };
    expect(db.wert<number>("SELECT bestaetigt FROM zuordnung WHERE id = ?", zuordnungId)).toBe(1);
    const artikel = db.eine<{ name: string; vergleichsprodukt_id: number }>("SELECT name, vergleichsprodukt_id FROM artikel WHERE id = ?", artikelId)!;
    expect(artikel.name).toBe("Butter");
    const vp = db.eine<{ name: string; grundeinheit: string; kategorie_id: number }>("SELECT name, grundeinheit, kategorie_id FROM vergleichsprodukt WHERE id = ?", artikel.vergleichsprodukt_id)!;
    expect(vp.name).toBe("Butter");
    expect(vp.grundeinheit).toBe("kg");
    expect(vp.kategorie_id).toBe(kategorieId);

    const pruefliste = (await (await app.request("/api/pruefen")).json()) as { zuordnungen: Array<{ id: number }>; ohneZuordnung: number };
    expect(pruefliste.zuordnungen.some((z) => z.id === zuordnungId)).toBe(false);
    expect(pruefliste.ohneZuordnung).toBe(0);
  });

  it("Bons nach Kategorie filtern, mit dem Anteil der Ausgabe", async () => {
    const kategorieId = db.wert<number>("SELECT id FROM kategorie WHERE name = ?", "Milchprodukte & Eier")!;
    const mitKategorie = fertigerBon([{ text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" }]);
    const z = await post(`/api/positionen/${positionId(mitKategorie, 0)}/zuordnen`, {
      neu: { name: "Butter", vergleichsprodukt: "Butter", grundeinheit: "kg", kategorieId },
    });
    expect(z.status).toBe(200);
    fertigerBon([{ text: "MILCH 1L", preis: "1,19", mwst: "A", art: "artikel" }], { datum: "04.12.26" });

    const r = await app.request(`/api/bons?kategorie=${kategorieId}&von=2026-12-01&bis=2027-01-01`);
    expect(r.status).toBe(200);
    const { bons: liste } = (await r.json()) as { bons: Array<{ id: number; anteil: number | null }> };
    expect(liste.map((b) => b.id)).toEqual([mitKategorie]);
    expect(liste[0]!.anteil).toBe(239);
  });

  it("Monatsauswertung: gesamt ist die Summe ohne Pfand", async () => {
    fertigerBon([
      { text: "BUTTER 250G", preis: "2,39", mwst: "A", art: "artikel" },
      { text: "PFAND", preis: "0,25", mwst: "A", art: "pfand" },
    ]);
    const r = await app.request("/api/auswertung/monat?monat=2026-12");
    expect(r.status).toBe(200);
    const m = (await r.json()) as { gesamt: number; pfand: { gezahlt: number } };
    expect(m.gesamt).toBe(239);
    expect(m.pfand.gezahlt).toBe(25);
  });

  it("Falsche Kennung gibt 400, fehlender Bon gibt 404", async () => {
    expect((await app.request("/api/bons/abc")).status).toBe(400);
    expect((await app.request("/api/bons/9999")).status).toBe(404);
  });
});

describe("Bonsuche", () => {
  async function suche(qs: string): Promise<Array<{ id: number; treffer: string | null }>> {
    const r = await app.request(`/api/bons?${qs}`);
    expect(r.status).toBe(200);
    return ((await r.json()) as { bons: Array<{ id: number; treffer: string | null }> }).bons;
  }

  it("Findet den Positionstext unabhängig von Groß-/Kleinschreibung und Umlauten", async () => {
    const bonId = fertigerBon([{ text: "KÄSE GOUDA", preis: "3,49", mwst: "A", art: "artikel" }]);
    const liste = await suche("q=k%C3%A4se");
    expect(liste.map((b) => b.id)).toEqual([bonId]);
    expect(liste[0]!.treffer).toBe("KÄSE GOUDA");
  });

  it("Findet die Kette, ohne Positions-Treffer", async () => {
    const bonId = fertigerBon([{ text: "BOHRMASCHINE 500 W", preis: "49,99", mwst: "A", art: "artikel" }], { markt: "DEHNER GARTEN- UND BAUMARKT" });
    const liste = await suche("q=dehner");
    expect(liste.map((b) => b.id)).toEqual([bonId]);
    expect(liste[0]!.treffer).toBeNull();
  });

  it("Findet den zugeordneten Artikel auch bei abweichendem Bontext", async () => {
    const kategorieId = db.wert<number>("SELECT id FROM kategorie WHERE name = ?", "Käse")!;
    const bonId = fertigerBon([{ text: "GOUDA JG", preis: "3,49", mwst: "A", art: "artikel" }]);
    const z = await post(`/api/positionen/${positionId(bonId, 0)}/zuordnen`, { neu: { name: "Gouda jung", kategorieId } });
    expect(z.status).toBe(200);
    const liste = await suche("q=gouda+jung");
    expect(liste.map((b) => b.id)).toEqual([bonId]);
    expect(liste[0]!.treffer).toBe("GOUDA JG");
  });

  it("Maskiert % und _: „50%“ findet „Rabatt 50%“, aber nicht „500G“", async () => {
    const rabatt = fertigerBon([{ text: "RABATT 50%", preis: "1,50", mwst: "A", art: "artikel" }]);
    fertigerBon([{ text: "500G", preis: "2,19", mwst: "A", art: "artikel" }], { datum: "04.12.26" });
    const liste = await suche("q=50%25");
    expect(liste.map((b) => b.id)).toEqual([rabatt]);
  });

  it("Maskiert auch den Backslash: „a\\b“ findet „A\\B“", async () => {
    const bonId = fertigerBon([{ text: "A\\B", preis: "1,09", mwst: "A", art: "artikel" }]);
    const liste = await suche("q=a%5Cb");
    expect(liste.map((b) => b.id)).toEqual([bonId]);
  });

  it("Ignoriert eine Suche mit weniger als zwei Zeichen", async () => {
    fertigerBon([{ text: "KÄSE GOUDA", preis: "3,49", mwst: "A", art: "artikel" }]);
    fertigerBon([{ text: "MILCH", preis: "1,09", mwst: "A", art: "artikel" }], { markt: "ALDI SÜD", datum: "04.12.26" });
    const ohne = (await (await app.request("/api/bons")).json()) as { bons: Array<{ id: number }> };
    expect(ohne.bons).toHaveLength(2);
    const mit = (await (await app.request("/api/bons?q=k")).json()) as { bons: Array<{ id: number }> };
    expect(mit.bons.map((b) => b.id)).toEqual(ohne.bons.map((b) => b.id));
  });

  it("Sucht mit Monat nur in diesem Monat", async () => {
    const dez = fertigerBon([{ text: "KÄSE GOUDA", preis: "3,49", mwst: "A", art: "artikel" }]);
    fertigerBon([{ text: "KÄSE GOUDA", preis: "3,49", mwst: "A", art: "artikel" }], { datum: "15.11.26" });
    const liste = await suche("q=k%C3%A4se&monat=2026-12");
    expect(liste.map((b) => b.id)).toEqual([dez]);
  });
});