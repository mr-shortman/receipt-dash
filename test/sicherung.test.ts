// Tests für server/sicherung.ts: VACUUM INTO-Kopie, Hardlinks für unveränderte Fotos, Prüfen und Aufräumen.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Datenbank, jetzt } from "../server/db.ts";
import { sichern } from "../server/sicherung.ts";

const FOTO_RELATIV = join("bons", "2026", "12", "1-1-abcd.jpg");

let daten: string;
let ziel: string;
let db: Datenbank | undefined;

beforeEach(() => {
  daten = mkdtempSync(join(tmpdir(), "receipt-dash-sicherung-daten-"));
  ziel = mkdtempSync(join(tmpdir(), "receipt-dash-sicherung-ziel-"));
  // Datenbank wie die App: Datei mit WAL-Schema, ein Bon, ein Foto darunter; bleibt offen, als würde die App schreiben
  db = new Datenbank(join(daten, "receipt-dash.sqlite"));
  db.einfuegen("bon", { status: "fertig", quelle: "upload", angelegt: jetzt() });
  mkdirSync(join(daten, "bons", "2026", "12"), { recursive: true });
  writeFileSync(join(daten, FOTO_RELATIV), "beliebiger Inhalt");
});

afterEach(() => {
  db?.schliessen();
  rmSync(daten, { recursive: true, force: true });
  rmSync(ziel, { recursive: true, force: true });
});

describe("Sicherung", () => {
  it("legt einen Ordner mit geprüfter Datenbank und dem Foto an", () => {
    const ergebnis = sichern({ daten, ziel, jetzt: new Date(2026, 11, 19, 3, 30) });
    expect(ergebnis.bons).toBe(1);
    expect(ergebnis.fotos).toBe(1);
    expect(ergebnis.neueFotos).toBe(1);
    const kopie = join(ergebnis.ordner, "receipt-dash.sqlite");
    expect(existsSync(kopie)).toBe(true);
    // Die Kopie besteht die Integritätsprüfung und enthält den Bon
    const pruefung = new DatabaseSync(kopie, { readOnly: true });
    try {
      expect(Object.values(pruefung.prepare("PRAGMA integrity_check").get() ?? {})[0]).toBe("ok");
      expect(pruefung.prepare("SELECT COUNT(*) AS anzahl FROM bon").get()?.["anzahl"]).toBe(1);
    } finally {
      pruefung.close();
    }
    expect(existsSync(join(ergebnis.ordner, FOTO_RELATIV))).toBe(true);
  });

  it("verlinkt ein unverändertes Foto statt es zu kopieren", () => {
    const erste = sichern({ daten, ziel, jetzt: new Date(2026, 11, 19, 3, 30) });
    const zweite = sichern({ daten, ziel, jetzt: new Date(2026, 11, 19, 4, 30) });
    expect(zweite.neueFotos).toBe(0);
    expect(zweite.fotos).toBe(1);
    // Dasselbe Foto in beiden Sicherungen: gleiche inode heißt Hardlink auf dieselbe Datei
    expect(statSync(join(zweite.ordner, FOTO_RELATIV)).ino).toBe(statSync(join(erste.ordner, FOTO_RELATIV)).ino);
  });

  it("löscht mit behalten nur ältere Sicherungsordner und lässt fremde Dateien im Ziel", () => {
    writeFileSync(join(ziel, "notiz.txt"), "fremde Datei");
    sichern({ daten, ziel, behalten: 2, jetzt: new Date(2026, 11, 17, 3, 30) });
    sichern({ daten, ziel, behalten: 2, jetzt: new Date(2026, 11, 18, 3, 30) });
    const neuste = sichern({ daten, ziel, behalten: 2, jetzt: new Date(2026, 11, 19, 3, 30) });
    const ordnungen = readdirSync(ziel).filter((name) => name.startsWith("receipt-dash-"));
    expect(ordnungen).toHaveLength(2);
    expect(ordnungen).toContain("receipt-dash-2026-12-19-0330");
    expect(ordnungen).toContain("receipt-dash-2026-12-18-0330");
    expect(ordnungen).not.toContain("receipt-dash-2026-12-17-0330");
    expect(existsSync(neuste.ordner)).toBe(true);
    // Das verlinkte Foto überlebt das Löschen des ältesten Ordners, der den Inhalt mitträgt
    expect(existsSync(join(neuste.ordner, FOTO_RELATIV))).toBe(true);
    expect(existsSync(join(ziel, "notiz.txt"))).toBe(true);
  });
});