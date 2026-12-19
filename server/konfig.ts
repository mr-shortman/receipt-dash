// Einstellungen aus der Umgebung. Alles hat einen Standard, damit `pnpm dev` ohne .env läuft.
import { join, resolve } from "node:path";

const daten = resolve(process.env.DATEN ?? "daten");

export const konfig = {
  /** Wurzel für Datenbank und Bilder. Sicherung: dieser Ordner. */
  daten,
  datenbank: resolve(daten, "receipt-dash.sqlite"),
  bilder: resolve(daten, "bons"),
  /** Überwachter Ordner (z. B. per Syncthing befüllt). Leer: keine Ordnerüberwachung. */
  ordner: process.env.EINGANG ? resolve(process.env.EINGANG) : "",
  /** Wie oft der Ordner angesehen wird (ms) */
  ordnerIntervall: Number(process.env.EINGANG_INTERVALL ?? 10_000),
  vlmUrl: process.env.VLM_URL ?? "http://127.0.0.1:8091",
  port: Number(process.env.PORT ?? 5190),
  /** Lauscht im LAN, damit das Handy hinkommt. Es gibt keinen Login: der Port gehört nicht ins Internet, nur ins LAN oder VPN. */
  host: process.env.HOST ?? "0.0.0.0",
  /** Bons in „aufnahme“ gehen nach dieser Zeit ohne neues Foto in die Warteschlange (ms) */
  aufnahmeTimeout: Number(process.env.AUFNAHME_TIMEOUT ?? 120_000),
  /** Goldset-Ordner: „Ins Goldset“ legt hier Soll-Dateien und Fotos an, `pnpm eval --ordner` liest ihn. */
  goldset: resolve(process.env.GOLDSET ?? join(daten, "goldset")),
};
