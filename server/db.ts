// SQLite in einer Datei (node:sqlite). Beträge immer als ganze Cent.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export const STANDARD_KATEGORIEN = [
  "Obst & Gemüse",
  "Brot & Backwaren",
  "Milchprodukte & Eier",
  "Käse",
  "Fleisch & Wurst",
  "Fisch",
  "Tiefkühl",
  "Vorrat",
  "Frühstück & Aufstriche",
  "Süßes & Snacks",
  "Getränke",
  "Alkohol",
  "Drogerie & Hygiene",
  "Haushalt & Reinigung",
  "Tierbedarf",
  "Baby",
  "Kraftstoff",
  "Baumarkt & Garten",
  "Sonstiges",
];

export const STANDARD_EINSTELLUNGEN: Record<string, string> = {
  /** Ab dieser Sicherheit (0..100) bleiben Vorschläge, die nur die Kategorie betreffen, ohne Prüfung */
  schwelle_ohne_pruefung: "85",
  /** Mindestzahl Vergleichsprodukte für den Preisindex */
  index_mindestens: "15",
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kategorie (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  reihenfolge INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS markt (
  id INTEGER PRIMARY KEY,
  kette TEXT NOT NULL,
  filiale TEXT,
  adresse TEXT,
  adresse_schluessel TEXT,
  marktart TEXT NOT NULL DEFAULT 'Sonstiges',
  name_gelesen TEXT,
  bestaetigt INTEGER NOT NULL DEFAULT 0,
  angelegt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS markt_kette ON markt(kette);
CREATE TABLE IF NOT EXISTS bon (
  id INTEGER PRIMARY KEY,
  markt_id INTEGER REFERENCES markt(id) ON DELETE SET NULL,
  datum TEXT,
  uhrzeit TEXT,
  summe INTEGER,
  zahlart TEXT,
  posten INTEGER,
  -- aufnahme: Fotos kommen noch; warteschlange; wird_gelesen; fertig; pruefen; fehler
  status TEXT NOT NULL,
  fortschritt TEXT,
  pruefung TEXT,
  pruef_text TEXT,
  abweichung_ok INTEGER NOT NULL DEFAULT 0,
  quelle TEXT NOT NULL DEFAULT 'upload',
  angelegt TEXT NOT NULL,
  gelesen_am TEXT,
  versuch INTEGER,
  modell TEXT,
  dauer_ms INTEGER,
  neu_lesen INTEGER NOT NULL DEFAULT 0,
  manuell INTEGER NOT NULL DEFAULT 0,
  fehler TEXT
);
CREATE INDEX IF NOT EXISTS bon_datum ON bon(datum);
CREATE INDEX IF NOT EXISTS bon_status ON bon(status);
CREATE TABLE IF NOT EXISTS bon_foto (
  id INTEGER PRIMARY KEY,
  bon_id INTEGER NOT NULL REFERENCES bon(id) ON DELETE CASCADE,
  reihenfolge INTEGER NOT NULL,
  datei TEXT NOT NULL,
  pruefsumme TEXT NOT NULL,
  breite INTEGER,
  hoehe INTEGER,
  dateiname TEXT,
  aufgenommen TEXT NOT NULL,
  rohantwort TEXT
);
CREATE INDEX IF NOT EXISTS bon_foto_bon ON bon_foto(bon_id);
CREATE INDEX IF NOT EXISTS bon_foto_pruefsumme ON bon_foto(pruefsumme);
CREATE TABLE IF NOT EXISTS bon_steuer (
  id INTEGER PRIMARY KEY,
  bon_id INTEGER NOT NULL REFERENCES bon(id) ON DELETE CASCADE,
  kennzeichen TEXT NOT NULL,
  satz REAL NOT NULL,
  netto INTEGER NOT NULL,
  steuer INTEGER NOT NULL,
  brutto INTEGER NOT NULL,
  gelesen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bon_steuer_bon ON bon_steuer(bon_id);
CREATE TABLE IF NOT EXISTS steuerkennzeichen (
  kette TEXT NOT NULL,
  buchstabe TEXT NOT NULL,
  satz REAL NOT NULL,
  bestaetigt_am TEXT NOT NULL,
  PRIMARY KEY (kette, buchstabe)
);
CREATE TABLE IF NOT EXISTS vergleichsprodukt (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  grundeinheit TEXT NOT NULL DEFAULT 'stk',
  kategorie_id INTEGER NOT NULL REFERENCES kategorie(id)
);
CREATE TABLE IF NOT EXISTS artikel (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  marke TEXT,
  bio INTEGER NOT NULL DEFAULT 0,
  packung_menge REAL,
  packung_einheit TEXT,
  vergleichsprodukt_id INTEGER REFERENCES vergleichsprodukt(id) ON DELETE SET NULL,
  -- Kategorie, wenn der Artikel kein Vergleichsprodukt hat (Einzelkauf im Baumarkt)
  kategorie_id INTEGER REFERENCES kategorie(id),
  angelegt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS artikel_vp ON artikel(vergleichsprodukt_id);
CREATE TABLE IF NOT EXISTS zuordnung (
  id INTEGER PRIMARY KEY,
  kette TEXT NOT NULL,
  schluessel TEXT NOT NULL,
  beispieltext TEXT NOT NULL,
  artikel_id INTEGER REFERENCES artikel(id) ON DELETE CASCADE,
  bestaetigt INTEGER NOT NULL DEFAULT 0,
  ohne_pruefung INTEGER NOT NULL DEFAULT 0,
  vorgeschlagen_von TEXT NOT NULL,
  sicherheit REAL,
  begruendung TEXT,
  geaendert TEXT NOT NULL,
  UNIQUE (kette, schluessel)
);
CREATE TABLE IF NOT EXISTS position (
  id INTEGER PRIMARY KEY,
  bon_id INTEGER NOT NULL REFERENCES bon(id) ON DELETE CASCADE,
  foto_id INTEGER REFERENCES bon_foto(id) ON DELETE SET NULL,
  reihenfolge INTEGER NOT NULL,
  rohtext TEXT NOT NULL,
  text TEXT NOT NULL,
  zusatz TEXT,
  preis INTEGER NOT NULL,
  kennzeichen TEXT,
  kennzeichen_gedruckt INTEGER NOT NULL DEFAULT 1,
  satz REAL,
  art TEXT NOT NULL,
  art_modell TEXT,
  menge REAL,
  einheit TEXT,
  einzelpreis REAL,
  packung_menge REAL,
  packung_einheit TEXT,
  bezug_id INTEGER REFERENCES position(id) ON DELETE SET NULL,
  y REAL,
  schluessel TEXT,
  zuordnung_id INTEGER REFERENCES zuordnung(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS position_bon ON position(bon_id);
CREATE INDEX IF NOT EXISTS position_zuordnung ON position(zuordnung_id);
CREATE TABLE IF NOT EXISTS hinweis (
  id INTEGER PRIMARY KEY,
  art TEXT NOT NULL,
  bon_id INTEGER REFERENCES bon(id) ON DELETE CASCADE,
  anderer_bon_id INTEGER REFERENCES bon(id) ON DELETE CASCADE,
  datei TEXT,
  text TEXT NOT NULL,
  erledigt INTEGER NOT NULL DEFAULT 0,
  angelegt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS einstellung (
  schluessel TEXT PRIMARY KEY,
  wert TEXT NOT NULL
);
`;

export type Wert = SQLInputValue;
export type Zeile = Record<string, unknown>;

export class Datenbank {
  readonly db: DatabaseSync;
  private cache = new Map<string, ReturnType<DatabaseSync["prepare"]>>();

  constructor(datei: string) {
    if (datei !== ":memory:") mkdirSync(dirname(datei), { recursive: true });
    this.db = new DatabaseSync(datei);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    // SQLite-LIKE ignoriert Groß-/Kleinschreibung nur bei ASCII; für die Suche wird deutsch Kleinbuchstaben geschrieben
    this.db.function("klein", { deterministic: true }, (x) => (x == null ? null : String(x).toLocaleLowerCase("de-DE")));
    this.db.exec(SCHEMA);
    if (!this.eine("SELECT 1 FROM kategorie LIMIT 1")) {
      STANDARD_KATEGORIEN.forEach((name, i) => this.ausfuehren("INSERT INTO kategorie (name, reihenfolge) VALUES (?, ?)", name, i));
    }
    for (const [k, v] of Object.entries(STANDARD_EINSTELLUNGEN)) this.ausfuehren("INSERT OR IGNORE INTO einstellung VALUES (?, ?)", k, v);
  }

  private stmt(sql: string) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  alle<T = Zeile>(sql: string, ...werte: Wert[]): T[] {
    return this.stmt(sql).all(...werte) as T[];
  }

  eine<T = Zeile>(sql: string, ...werte: Wert[]): T | undefined {
    return this.stmt(sql).get(...werte) as T | undefined;
  }

  wert<T = unknown>(sql: string, ...werte: Wert[]): T | undefined {
    const z = this.stmt(sql).get(...werte) as Zeile | undefined;
    return z ? (Object.values(z)[0] as T) : undefined;
  }

  ausfuehren(sql: string, ...werte: Wert[]): { changes: number; id: number } {
    const r = this.stmt(sql).run(...werte);
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  }

  einfuegen(tabelle: string, daten: Record<string, Wert | boolean | undefined>): number {
    const felder = Object.entries(daten).filter(([, v]) => v !== undefined);
    const sql = `INSERT INTO ${tabelle} (${felder.map(([k]) => k).join(", ")}) VALUES (${felder.map(() => "?").join(", ")})`;
    return this.ausfuehren(sql, ...felder.map(([, v]) => (typeof v === "boolean" ? Number(v) : (v as Wert)))).id;
  }

  aendern(tabelle: string, id: number, daten: Record<string, Wert | boolean | undefined>): void {
    const felder = Object.entries(daten).filter(([, v]) => v !== undefined);
    if (!felder.length) return;
    this.ausfuehren(
      `UPDATE ${tabelle} SET ${felder.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`,
      ...felder.map(([, v]) => (typeof v === "boolean" ? Number(v) : (v as Wert))),
      id,
    );
  }

  transaktion<T>(f: () => T): T {
    if (this.db.isTransaction) return f();
    this.db.exec("BEGIN");
    try {
      const r = f();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  einstellung(schluessel: string): string {
    return this.wert<string>("SELECT wert FROM einstellung WHERE schluessel = ?", schluessel) ?? STANDARD_EINSTELLUNGEN[schluessel] ?? "";
  }

  schliessen() {
    this.db.close();
  }
}

export function jetzt(): string {
  return new Date().toISOString();
}
