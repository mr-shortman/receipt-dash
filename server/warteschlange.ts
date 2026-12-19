// Die Erkennung läuft im Hintergrund nacheinander: es gibt nur eine GPU.
import { setTimeout as warten } from "node:timers/promises";
import type { Bons, FotoZeile } from "./bons.ts";
import { jetzt, type Datenbank } from "./db.ts";
import { erkennen, type FotoRoh } from "./erkennung/ablauf.ts";
import { ModellNichtErreichbar, PROMPT_VERSION, type Modell } from "./erkennung/modell.ts";
import { ketteErkennen } from "./maerkte.ts";
import { offeneZuordnen } from "./zuordnung.ts";

export interface Zustand {
  aktiv: { bonId: number; fortschritt: string } | null;
  modellErreichbar: boolean | null;
  modell: string | null;
  wartend: number;
  meldung: string | null;
}

export class Warteschlange {
  private weckruf: (() => void) | null = null;
  private stop = false;
  zustand: Zustand = { aktiv: null, modellErreichbar: null, modell: null, wartend: 0, meldung: null };

  private db: Datenbank;
  private bons: Bons;
  private modell: Modell;
  private optionen: { aufnahmeTimeout: number };

  constructor(db: Datenbank, bons: Bons, modell: Modell, optionen: { aufnahmeTimeout: number }) {
    this.db = db;
    this.bons = bons;
    this.modell = modell;
    this.optionen = optionen;
  }

  wecken = () => {
    this.weckruf?.();
  };

  beenden() {
    this.stop = true;
    this.wecken();
  }

  async starten() {
    // Nach einem Neustart: angefangene Bons von vorn
    this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', fortschritt = NULL WHERE status = 'wird_gelesen'");
    while (!this.stop) {
      let gearbeitet = false;
      try {
        gearbeitet = await this.schritt();
      } catch (e) {
        if (e instanceof ModellNichtErreichbar) {
          this.zustand.modellErreichbar = false;
          this.zustand.meldung = "Modell nicht erreichbar, neuer Versuch in 30 s";
          await this.schlafen(30_000);
          continue;
        }
        console.error("Warteschlange:", e);
        this.zustand.meldung = (e as Error).message;
      }
      if (!gearbeitet) await this.schlafen(15_000);
    }
  }

  private schlafen(ms: number) {
    return Promise.race([warten(ms), new Promise<void>((ok) => (this.weckruf = ok))]).finally(() => (this.weckruf = null));
  }

  private async schritt(): Promise<boolean> {
    // Bons in Aufnahme, zu denen länger kein Foto kam, gelten als vollständig
    const grenze = new Date(Date.now() - this.optionen.aufnahmeTimeout).toISOString();
    this.db.ausfuehren(
      "UPDATE bon SET status = 'warteschlange' WHERE status = 'aufnahme' AND (SELECT MAX(aufgenommen) FROM bon_foto f WHERE f.bon_id = bon.id) < ?",
      grenze,
    );
    this.zustand.wartend = this.db.wert<number>("SELECT COUNT(*) FROM bon WHERE status IN ('warteschlange', 'wird_gelesen')") ?? 0;

    const bon = this.db.eine<{ id: number; neu_lesen: number }>("SELECT id, neu_lesen FROM bon WHERE status = 'warteschlange' ORDER BY angelegt, id LIMIT 1");
    if (bon) {
      await this.lesen(bon.id, !!bon.neu_lesen);
      return true;
    }
    // Zeilen ohne Zuordnung (z. B. weil das Modell aus war)
    const offen = this.db.wert<number>(
      "SELECT COUNT(*) FROM position p JOIN bon b ON b.id = p.bon_id WHERE p.art = 'artikel' AND p.zuordnung_id IS NULL AND p.schluessel != '' AND b.status IN ('fertig', 'pruefen')",
    );
    if (offen && (await this.erreichbar())) {
      const neu = await offeneZuordnen(this.db, this.modell, { fortschritt: (t) => (this.zustand.meldung = t) });
      this.zustand.meldung = null;
      return neu > 0;
    }
    return false;
  }

  private letztePruefung = 0;

  /** Für die Statusanzeige: Erreichbarkeit höchstens alle 15 s neu prüfen */
  async zustandAktuell(): Promise<Zustand> {
    if (!this.zustand.aktiv && Date.now() - this.letztePruefung > 15_000) await this.erreichbar();
    return this.zustand;
  }

  async erreichbar(): Promise<boolean> {
    this.letztePruefung = Date.now();
    const ok = await this.modell.erreichbar();
    this.zustand.modellErreichbar = ok;
    if (ok) this.zustand.modell = this.modell.name;
    return ok;
  }

  private async lesen(bonId: number, neuLesen: boolean) {
    const fotos = this.bons.fotos(bonId);
    if (!fotos.length) {
      this.db.ausfuehren("UPDATE bon SET status = 'fehler', fehler = 'Bon ohne Foto' WHERE id = ?", bonId);
      return;
    }
    const roh = fotos.map((f) => (f.rohantwort ? (JSON.parse(f.rohantwort) as FotoRoh) : null));
    const allesDa = !neuLesen && roh.every((r) => r && r.promptVersion === PROMPT_VERSION && r.versuche["1"]);
    const modellDa = await this.erreichbar();
    if (!modellDa && !allesDa) throw new ModellNichtErreichbar("Modell nicht erreichbar");

    this.setzeFortschritt(bonId, "wird gelesen");
    this.db.ausfuehren("UPDATE bon SET status = 'wird_gelesen' WHERE id = ?", bonId);
    try {
      const ergebnis = await erkennen(
        fotos.map((f: FotoZeile, i) => ({ daten: this.bons.fotoLesen(f), roh: roh[i] })),
        modellDa ? this.modell : null,
        {
          heute: new Date(),
          rohNutzen: !neuLesen,
          kettenSaetze: (markt) => this.bons.kettenSaetze(markt ? ketteErkennen(markt).kette : null),
          fortschritt: (t) => this.setzeFortschritt(bonId, t),
        },
      );
      // Wurde der Bon inzwischen gelöscht oder bekam er ein weiteres Foto, ist dieses Ergebnis überholt
      const jetzt_ = this.db.eine<{ status: string }>("SELECT status FROM bon WHERE id = ?", bonId);
      if (!jetzt_ || jetzt_.status !== "wird_gelesen" || this.bons.fotos(bonId).length !== fotos.length) return;
      this.bons.ergebnisSpeichern(bonId, ergebnis, this.modell.name);
      if (modellDa) {
        this.setzeFortschritt(bonId, "Produkte zuordnen");
        await offeneZuordnen(this.db, this.modell, { bonId, fortschritt: (t) => this.setzeFortschritt(bonId, t) });
      }
    } catch (e) {
      if (e instanceof ModellNichtErreichbar) {
        this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', fortschritt = 'Modell nicht erreichbar' WHERE id = ? AND status = 'wird_gelesen'", bonId);
        throw e;
      }
      this.db.ausfuehren("UPDATE bon SET status = 'fehler', fehler = ?, gelesen_am = ? WHERE id = ?", (e as Error).message, jetzt(), bonId);
      console.error(`Bon ${bonId}:`, e);
    } finally {
      this.zustand.aktiv = null;
      this.db.ausfuehren("UPDATE bon SET fortschritt = NULL WHERE id = ? AND status != 'warteschlange'", bonId);
    }
  }

  private setzeFortschritt(bonId: number, text: string) {
    this.zustand.aktiv = { bonId, fortschritt: text };
    this.db.ausfuehren("UPDATE bon SET fortschritt = ? WHERE id = ?", text, bonId);
  }
}
