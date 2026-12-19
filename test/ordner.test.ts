// Tests für die Ordnerüberwachung: Ein Bild wird erst übernommen, wenn es zwei Blicke lang unverändert war.
// Der Timer aus starten() wird nicht gebraucht, pruefen() läuft direkt.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Bons } from "../server/bons.ts";
import { Datenbank } from "../server/db.ts";
import { Ordnerueberwachung } from "../server/ordner.ts";

const bildQuelle = new URL("../vlm/testdaten/edeka-2026-12-17.jpg", import.meta.url);

let db: Datenbank;
let eingang: string;
let ue: Ordnerueberwachung;

beforeEach(() => {
  db = new Datenbank(":memory:");
  eingang = mkdtempSync(join(tmpdir(), "receipt-dash-eingang-"));
  // Eigener Ordner für die Fotos, damit die Tests nichts unter daten/ ablegen
  const bilder = mkdtempSync(join(tmpdir(), "receipt-dash-bilder-"));
  ue = new Ordnerueberwachung(db, new Bons(db, bilder), eingang, 1000);
});

function kopiere(name: string, ordner = eingang): string {
  const pfad = join(ordner, name);
  copyFileSync(bildQuelle, pfad);
  return pfad;
}

function bonAnzahl(): number {
  return db.wert<number>("SELECT COUNT(*) FROM bon") ?? 0;
}

describe("Ordnerueberwachung", () => {
  it("übernimmt ein Bild erst nach dem zweiten gleichen Blick und verschiebt es nach verarbeitet", async () => {
    kopiere("bon.jpg");
    await ue.pruefen();
    // Erster Blick hält nur Größe und Zeit fest, übernimmt noch nichts
    expect(bonAnzahl()).toBe(0);
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
    const bon = db.eine<{ id: number; status: string; quelle: string }>("SELECT * FROM bon")!;
    expect(bon.quelle).toBe("ordner");
    expect(bon.status).toBe("warteschlange");
    expect(db.wert<number>("SELECT COUNT(*) FROM bon_foto WHERE bon_id = ?", bon.id)).toBe(1);
    expect(existsSync(join(eingang, "bon.jpg"))).toBe(false);
    expect(existsSync(join(eingang, "verarbeitet", "bon.jpg"))).toBe(true);
  });

  it("wartet, solange sich die Datei zwischen den Blicken noch ändert", async () => {
    const pfad = kopiere("bon.jpg");
    await ue.pruefen();
    // Sync-Programm schreibt noch weiter: Größe und Zeit ändern sich, der Blick zählt nicht
    appendFileSync(pfad, Buffer.alloc(64));
    await ue.pruefen();
    expect(bonAnzahl()).toBe(0);
    // Erst wieder zwei Blicke lang unverändert, dann Übernahme
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
  });

  it("meldet eine PDF genau einmal und lässt sie liegen", async () => {
    const pfad = join(eingang, "bon.pdf");
    writeFileSync(pfad, "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n");
    await ue.pruefen();
    await ue.pruefen();
    // Weitere Blicke dürfen keinen zweiten Hinweis erzeugen
    await ue.pruefen();
    expect(db.alle("SELECT art, datei FROM hinweis")).toEqual([{ art: "pdf", datei: "bon.pdf" }]);
    expect(existsSync(pfad)).toBe(true);
  });

  it("ignoriert versteckte und temporäre Dateien", async () => {
    const namen = [".x.jpg", "~a.jpg", "bon.jpg.part", "bon.tmp"];
    for (const name of namen) kopiere(name);
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(0);
    expect(db.wert<number>("SELECT COUNT(*) FROM hinweis") ?? 0).toBe(0);
    // Die Dateien bleiben unangetastet im Eingang
    for (const name of namen) expect(existsSync(join(eingang, name))).toBe(true);
  });

  it("übernimmt Bilder aus Unterordnern und greift nicht in verarbeitet/ ein", async () => {
    const unterordner = join(eingang, "2026-12");
    mkdirSync(unterordner);
    kopiere("bon.jpg", unterordner);
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
    expect(existsSync(join(unterordner, "bon.jpg"))).toBe(false);
    expect(existsSync(join(eingang, "verarbeitet", "bon.jpg"))).toBe(true);
    // Was schon in verarbeitet/ liegt, wird nicht noch einmal übernommen
    kopiere("zwei.jpg", join(eingang, "verarbeitet"));
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
    expect(existsSync(join(eingang, "verarbeitet", "zwei.jpg"))).toBe(true);
  });

  it("legt bei gleichem Namen in verarbeitet/ die Datei mit Zahl hinten an", async () => {
    mkdirSync(join(eingang, "verarbeitet"));
    writeFileSync(join(eingang, "verarbeitet", "bon.jpg"), "liegt schon da");
    kopiere("bon.jpg");
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
    expect(existsSync(join(eingang, "verarbeitet", "bon.jpg"))).toBe(true);
    expect(existsSync(join(eingang, "verarbeitet", "bon-2.jpg"))).toBe(true);
  });

  it("kennt dasselbe Bild noch einmal als Duplikat", async () => {
    kopiere("bon.jpg");
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(1);
    // Dieselbe Bilddatei landet erneut im Eingang
    kopiere("bon.jpg");
    await ue.pruefen();
    await ue.pruefen();
    expect(bonAnzahl()).toBe(2);
    const zweiter = db.eine<{ id: number; status: string }>("SELECT * FROM bon ORDER BY id DESC LIMIT 1")!;
    expect(zweiter.status).toBe("duplikat");
    expect(db.wert<number>("SELECT COUNT(*) FROM hinweis WHERE art = 'duplikat'") ?? 0).toBe(1);
    const hinweis = db.eine<{ bon_id: number; anderer_bon_id: number }>("SELECT * FROM hinweis WHERE art = 'duplikat'");
    expect(hinweis?.bon_id).toBe(zweiter.id);
    expect(hinweis?.anderer_bon_id).toBe(1);
  });
});