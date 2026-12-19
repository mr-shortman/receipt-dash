// Ordner überwachen (z. B. per Syncthing oder Nextcloud befüllt). Neue Bilder werden übernommen und nach verarbeitet/ verschoben.
// Abgefragt wird regelmäßig statt mit fs.watch: Sync-Programme schreiben erst in Temporärdateien und benennen dann um.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { extname, join, parse } from "node:path";
import type { Bons } from "./bons.ts";
import { pdfSeiten } from "./pdf.ts";
import { jetzt, type Datenbank } from "./db.ts";

const BILDER = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".pdf"]);
const VERARBEITET = "verarbeitet";

export class Ordnerueberwachung {
  private gesehen = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private laeuft = false;
  letzterLauf: string | null = null;
  fehler: string | null = null;

  private db: Datenbank;
  private bons: Bons;
  readonly ordner: string;
  private intervall: number;

  constructor(db: Datenbank, bons: Bons, ordner: string, intervall: number) {
    this.db = db;
    this.bons = bons;
    this.ordner = ordner;
    this.intervall = intervall;
  }

  starten() {
    if (!this.ordner) return;
    mkdirSync(join(this.ordner, VERARBEITET), { recursive: true });
    const lauf = () => {
      void this.pruefen().finally(() => (this.timer = setTimeout(lauf, this.intervall)));
    };
    lauf();
  }

  beenden() {
    if (this.timer) clearTimeout(this.timer);
  }

  async pruefen() {
    if (this.laeuft) return;
    this.laeuft = true;
    try {
      const dateien = this.dateienFinden(this.ordner);
      const aktuell = new Set<string>();
      for (const pfad of dateien) {
        aktuell.add(pfad);
        let st;
        try {
          st = statSync(pfad);
        } catch {
          continue;
        }
        const stand = `${st.size}:${st.mtimeMs}`;
        const vorher = this.gesehen.get(pfad);
        this.gesehen.set(pfad, stand);
        // Erst übernehmen, wenn sich Größe und Zeit seit dem letzten Blick nicht mehr geändert haben
        if (vorher !== stand || st.size === 0) continue;
        const endung = extname(pfad).toLowerCase();
        if (!BILDER.has(endung)) continue;
        try {
          const daten = readFileSync(pfad);
          const dateiname = parse(pfad).base;
          const aufgenommen = new Date(st.mtimeMs).toISOString();
          if (endung === ".pdf") {
            // Gescannte Bons: jede Seite wird ein eigener Bon. Gehören Seiten zusammen, schlägt die Prüfliste das Verbinden vor.
            const seiten = await pdfSeiten(daten);
            if (!seiten.length) {
              this.pdfMelden(pfad);
              continue;
            }
            for (const [i, seite] of seiten.entries()) {
              const name = seiten.length > 1 ? `${dateiname} (Seite ${i + 1})` : dateiname;
              await this.bons.fotoAufnehmen(seite, { quelle: "ordner", dateiname: name, aufgenommen });
            }
          } else {
            await this.bons.fotoAufnehmen(daten, { quelle: "ordner", dateiname, aufgenommen });
          }
          this.verschieben(pfad);
          this.gesehen.delete(pfad);
        } catch (e) {
          console.error(`Ordner: ${pfad} nicht übernommen:`, (e as Error).message);
          this.fehler = `${parse(pfad).base}: ${(e as Error).message}`;
        }
      }
      for (const p of this.gesehen.keys()) if (!aktuell.has(p)) this.gesehen.delete(p);
      this.letzterLauf = jetzt();
    } catch (e) {
      this.fehler = (e as Error).message;
    } finally {
      this.laeuft = false;
    }
  }

  private dateienFinden(ordner: string, tiefe = 0): string[] {
    const ergebnis: string[] = [];
    for (const e of readdirSync(ordner, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name.startsWith("~") || /\.(tmp|part|crdownload|syncthing)$/i.test(e.name)) continue;
      const pfad = join(ordner, e.name);
      if (e.isDirectory()) {
        if (tiefe === 0 && e.name === VERARBEITET) continue;
        if (tiefe < 3) ergebnis.push(...this.dateienFinden(pfad, tiefe + 1));
      } else if (e.isFile()) ergebnis.push(pfad);
    }
    return ergebnis;
  }

  private verschieben(pfad: string) {
    const ziel = join(this.ordner, VERARBEITET);
    // Das Verzeichnis muss hier selbst angelegt werden: ohne es schlägt rename fehl, das Bild bleibt liegen
    // und würde bei jedem weiteren Lauf erneut (dann als Duplikat) übernommen.
    mkdirSync(ziel, { recursive: true });
    const { name, ext } = parse(pfad);
    let neu = join(ziel, name + ext);
    for (let i = 2; existsSync(neu); i++) neu = join(ziel, `${name}-${i}${ext}`);
    renameSync(pfad, neu);
  }

  private pdfMelden(pfad: string) {
    const datei = parse(pfad).base;
    if (this.db.eine("SELECT 1 FROM hinweis WHERE art = 'pdf' AND datei = ?", datei)) return;
    this.db.einfuegen("hinweis", {
      art: "pdf",
      datei,
      text: `PDF im Eingangsordner ohne gescanntes Bild: ${datei}. Digitale Bons (eBons) liest receipt-dash noch nicht, die Datei bleibt liegen.`,
      angelegt: jetzt(),
    });
  }
}
