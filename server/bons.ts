// Bons anlegen, Fotos ablegen, Erkennungsergebnis speichern, Märkte zuordnen, Hinweise auf Doppelte und Zusammengehörige.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { euro } from "../shared/geld.ts";
import { normalisieren, pruefsumme } from "./bilder.ts";
import { jetzt, type Datenbank } from "./db.ts";
import type { Ergebnis, FotoRoh } from "./erkennung/ablauf.ts";
import { pruefen, steuerErgaenzen } from "./erkennung/pruefen.ts";
import type { Art, Bon, Einheit, Position, Pruefung } from "./erkennung/typen.ts";
import { adresseSchluessel, ketteErkennen } from "./maerkte.ts";
import { zeilenSchluessel } from "./zuordnung.ts";

export const LESBARE_STATUS = ["fertig", "pruefen"] as const;

export interface FotoZeile {
  id: number;
  bon_id: number;
  reihenfolge: number;
  datei: string;
  pruefsumme: string;
  breite: number;
  hoehe: number;
  dateiname: string | null;
  aufgenommen: string;
  rohantwort: string | null;
}

export class Bons {
  private db: Datenbank;
  private bilderOrdner: string;
  private wecken: () => void;

  constructor(db: Datenbank, bilderOrdner: string, wecken: () => void = () => {}) {
    this.db = db;
    this.bilderOrdner = bilderOrdner;
    this.wecken = wecken;
  }

  fotoDatei(foto: { datei: string }): string {
    return join(this.bilderOrdner, foto.datei);
  }

  fotoLesen(foto: { datei: string }): Buffer {
    return readFileSync(this.fotoDatei(foto));
  }

  fotos(bonId: number): FotoZeile[] {
    return this.db.alle<FotoZeile>("SELECT * FROM bon_foto WHERE bon_id = ? ORDER BY reihenfolge", bonId);
  }

  /**
   * Ein Foto aufnehmen: normalisieren, ablegen, einem Bon zuordnen (neu oder vorhanden).
   * offen: Der Bon wartet auf weitere Fotos („Weiteres Foto zu diesem Bon“) und geht erst mit abschliessen() in die Warteschlange.
   */
  async fotoAufnehmen(
    daten: Buffer,
    optionen: { bonId?: number; quelle: "upload" | "ordner"; dateiname?: string; offen?: boolean; aufgenommen?: string },
  ): Promise<{ bonId: number; fotoId: number; duplikatVon: number | null }> {
    const summe = pruefsumme(daten);
    const bild = await normalisieren(daten);
    const summeBild = pruefsumme(bild.daten);
    const gleich = this.db.eine<{ bon_id: number }>(
      "SELECT bon_id FROM bon_foto WHERE (pruefsumme = ? OR pruefsumme = ?) AND bon_id IS NOT ? LIMIT 1",
      summe,
      summeBild,
      optionen.bonId ?? null,
    );
    const zeit = optionen.aufgenommen ?? jetzt();

    return this.db.transaktion(() => {
      let bonId = optionen.bonId;
      if (bonId != null) {
        const bon = this.db.eine<{ status: string }>("SELECT status FROM bon WHERE id = ?", bonId);
        if (!bon) throw new Error(`Bon ${bonId} gibt es nicht`);
        if (bon.status !== "aufnahme") this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', fortschritt = NULL WHERE id = ?", bonId);
      } else {
        bonId = this.db.einfuegen("bon", {
          // Gleiche Bilddatei schon vorhanden: nicht lesen, bis der Nutzer entschieden hat
          status: gleich ? "duplikat" : optionen.offen ? "aufnahme" : "warteschlange",
          quelle: optionen.quelle,
          angelegt: zeit,
        });
      }
      const n = (this.db.wert<number>("SELECT COALESCE(MAX(reihenfolge), -1) + 1 FROM bon_foto WHERE bon_id = ?", bonId) ?? 0) as number;
      const monat = zeit.slice(0, 7).replace("-", "/");
      const datei = `${monat}/${bonId}-${n + 1}-${randomBytes(4).toString("hex")}.jpg`;
      mkdirSync(join(this.bilderOrdner, monat), { recursive: true });
      writeFileSync(join(this.bilderOrdner, datei), bild.daten);
      const fotoId = this.db.einfuegen("bon_foto", {
        bon_id: bonId,
        reihenfolge: n,
        datei,
        pruefsumme: summe,
        breite: bild.breite,
        hoehe: bild.hoehe,
        dateiname: optionen.dateiname ?? null,
        aufgenommen: zeit,
      });
      if (gleich) {
        this.db.einfuegen("hinweis", {
          art: "duplikat",
          bon_id: bonId,
          anderer_bon_id: gleich.bon_id,
          text: "Dieselbe Bilddatei wurde schon einmal hochgeladen",
          angelegt: jetzt(),
        });
      }
      this.wecken();
      return { bonId, fotoId, duplikatVon: gleich?.bon_id ?? null };
    });
  }

  abschliessen(bonId: number) {
    this.db.ausfuehren("UPDATE bon SET status = 'warteschlange' WHERE id = ? AND status = 'aufnahme'", bonId);
    this.wecken();
  }

  /** Bon erneut lesen lassen. mitModell: Rohantworten verwerfen (neues Modell, neuer Prompt). */
  neuLesen(bonId: number, mitModell: boolean) {
    this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', neu_lesen = ?, fortschritt = NULL, fehler = NULL WHERE id = ?", mitModell ? 1 : 0, bonId);
    this.wecken();
  }

  loeschen(bonId: number) {
    const fotos = this.fotos(bonId);
    this.db.ausfuehren("DELETE FROM bon WHERE id = ?", bonId);
    for (const f of fotos) rmSync(this.fotoDatei(f), { force: true });
  }

  /** Fotos von bonB an bonA anhängen (in Aufnahmereihenfolge) und bonB löschen. */
  verbinden(bonA: number, bonB: number) {
    this.db.transaktion(() => {
      const fotosA = this.fotos(bonA);
      const fotosB = this.fotos(bonB);
      [...fotosA, ...fotosB]
        .sort((x, y) => x.aufgenommen.localeCompare(y.aufgenommen) || x.bon_id - y.bon_id || x.reihenfolge - y.reihenfolge)
        .forEach((f, i) => this.db.ausfuehren("UPDATE bon_foto SET bon_id = ?, reihenfolge = ? WHERE id = ?", bonA, i, f.id));
      this.db.ausfuehren("UPDATE hinweis SET erledigt = 1 WHERE (bon_id IN (?, ?) OR anderer_bon_id IN (?, ?)) AND art = 'verbinden'", bonA, bonB, bonA, bonB);
      this.db.ausfuehren("DELETE FROM bon WHERE id = ?", bonB);
      this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', fortschritt = NULL WHERE id = ?", bonA);
    });
    this.wecken();
  }

  /** Ein Foto als eigenen Bon abtrennen. */
  trennen(fotoId: number): number {
    const neu = this.db.transaktion(() => {
      const foto = this.db.eine<FotoZeile>("SELECT * FROM bon_foto WHERE id = ?", fotoId);
      if (!foto) throw new Error("Foto nicht gefunden");
      if (this.fotos(foto.bon_id).length < 2) throw new Error("Ein Bon mit nur einem Foto lässt sich nicht trennen");
      const alt = this.db.eine<{ quelle: string }>("SELECT quelle FROM bon WHERE id = ?", foto.bon_id)!;
      const id = this.db.einfuegen("bon", { status: "warteschlange", quelle: alt.quelle, angelegt: foto.aufgenommen });
      this.db.ausfuehren("UPDATE bon_foto SET bon_id = ?, reihenfolge = 0 WHERE id = ?", id, fotoId);
      this.fotos(foto.bon_id).forEach((f, i) => this.db.ausfuehren("UPDATE bon_foto SET reihenfolge = ? WHERE id = ?", i, f.id));
      this.db.ausfuehren("UPDATE bon SET status = 'warteschlange', fortschritt = NULL WHERE id = ?", foto.bon_id);
      return id;
    });
    this.wecken();
    return neu;
  }

  /** Steuersätze, die für die Kette zuletzt bestätigt wurden */
  kettenSaetze(kette: string | null): Map<string, number> {
    if (!kette) return new Map();
    return new Map(this.db.alle<{ buchstabe: string; satz: number }>("SELECT buchstabe, satz FROM steuerkennzeichen WHERE kette = ?", kette).map((z) => [z.buchstabe, z.satz]));
  }

  /** Markt aus gelesenem Namen und Adresse: bekannte Filiale oder neue, die einmal bestätigt werden muss. */
  marktZuordnen(name: string | null, adresse: string | null): number {
    const v = ketteErkennen(name, adresse);
    const schluessel = adresseSchluessel(adresse);
    const maerkte = this.db.alle<{ id: number; adresse_schluessel: string | null; anzahl: number }>(
      "SELECT m.id, m.adresse_schluessel, (SELECT COUNT(*) FROM bon b WHERE b.markt_id = m.id) AS anzahl FROM markt m WHERE m.kette = ? ORDER BY anzahl DESC",
      v.kette,
    );
    let treffer = schluessel ? maerkte.find((m) => m.adresse_schluessel === schluessel) : undefined;
    // Ohne lesbare Adresse: die meistbesuchte Filiale der Kette
    if (!treffer && !schluessel) treffer = maerkte[0];
    if (treffer) return treffer.id;
    const filiale = adresse
      ? adresse
          .replace(/\s+/g, " ")
          .replace(/\b\d{5}\b\s*/, "")
          .trim()
      : null;
    return this.db.einfuegen("markt", {
      kette: v.kette,
      filiale,
      adresse,
      adresse_schluessel: schluessel || null,
      marktart: v.art,
      name_gelesen: name,
      bestaetigt: false,
      angelegt: jetzt(),
    });
  }

  /** Ergebnis der Erkennung speichern. Bestätigte Zuordnungen bleiben, weil sie an Kette und Text hängen, nicht am Bon. */
  ergebnisSpeichern(bonId: number, e: Ergebnis, modell: string) {
    this.db.transaktion(() => {
      const fotos = this.fotos(bonId);
      const marktId = this.marktZuordnen(e.bon.markt, e.bon.adresse);
      const kette = this.db.wert<string>("SELECT kette FROM markt WHERE id = ?", marktId)!;
      this.positionenSchreiben(bonId, e.bon, fotos.map((f) => f.id), kette);
      e.fotos.forEach((roh: FotoRoh, i) => {
        if (fotos[i]) this.db.ausfuehren("UPDATE bon_foto SET rohantwort = ? WHERE id = ?", JSON.stringify(roh), fotos[i]!.id);
      });
      this.db.aendern("bon", bonId, {
        markt_id: marktId,
        datum: e.bon.datum,
        uhrzeit: e.bon.uhrzeit,
        summe: e.bon.summe,
        zahlart: e.bon.zahlart,
        posten: e.bon.posten,
        status: e.pruefung.ok ? "fertig" : "pruefen",
        pruefung: JSON.stringify(e.pruefung),
        pruef_text: e.pruefung.text,
        abweichung_ok: false,
        gelesen_am: jetzt(),
        versuch: e.versuch,
        modell,
        dauer_ms: e.dauerMs,
        neu_lesen: false,
        manuell: false,
        fortschritt: null,
        fehler: null,
      });
      if (e.pruefung.ok && e.bon.steuer.length) this.kennzeichenMerken(kette, e.bon.steuer);
      this.hinweiseNachLesen(bonId);
    });
  }

  private positionenSchreiben(bonId: number, bon: Bon, fotoIds: number[], kette: string) {
    this.db.ausfuehren("DELETE FROM position WHERE bon_id = ?", bonId);
    this.db.ausfuehren("DELETE FROM bon_steuer WHERE bon_id = ?", bonId);
    for (const s of bon.steuer) {
      this.db.einfuegen("bon_steuer", { bon_id: bonId, kennzeichen: s.kennzeichen, satz: s.satz, netto: s.netto, steuer: s.steuer, brutto: s.brutto, gelesen: s.gelesen });
    }
    const ids: number[] = [];
    for (const p of bon.positionen) {
      const schluessel = p.art === "artikel" ? zeilenSchluessel(p.text) : null;
      const z = schluessel ? this.db.eine<{ id: number }>("SELECT id FROM zuordnung WHERE kette = ? AND schluessel = ?", kette, schluessel) : undefined;
      ids.push(
        this.db.einfuegen("position", {
          bon_id: bonId,
          foto_id: fotoIds[p.foto] ?? null,
          reihenfolge: p.reihenfolge,
          rohtext: p.rohtext,
          text: p.text,
          zusatz: p.zusatz,
          preis: p.preis,
          kennzeichen: p.kennzeichen,
          kennzeichen_gedruckt: p.kennzeichenGedruckt,
          satz: p.satz,
          art: p.art,
          art_modell: p.artModell,
          menge: p.menge,
          einheit: p.einheit,
          einzelpreis: p.einzelpreis,
          packung_menge: p.packung?.menge ?? null,
          packung_einheit: p.packung?.einheit ?? null,
          y: p.y,
          schluessel,
          zuordnung_id: z?.id ?? null,
        }),
      );
    }
    bon.positionen.forEach((p, i) => {
      if (p.bezug != null && ids[p.bezug]) this.db.ausfuehren("UPDATE position SET bezug_id = ? WHERE id = ?", ids[p.bezug]!, ids[i]!);
    });
  }

  kennzeichenMerken(kette: string, steuer: Array<{ kennzeichen: string; satz: number }>) {
    for (const s of steuer) {
      this.db.ausfuehren(
        "INSERT INTO steuerkennzeichen (kette, buchstabe, satz, bestaetigt_am) VALUES (?, ?, ?, ?) ON CONFLICT (kette, buchstabe) DO UPDATE SET satz = excluded.satz, bestaetigt_am = excluded.bestaetigt_am",
        kette,
        s.kennzeichen,
        s.satz,
        jetzt(),
      );
    }
  }

  /** Doppelte Bons (gleicher Markt, Datum, Uhrzeit, Summe) und Bilder aus dem Ordner, die zusammengehören könnten. */
  private hinweiseNachLesen(bonId: number) {
    const b = this.db.eine<{ id: number; markt_id: number; datum: string | null; uhrzeit: string | null; summe: number | null; quelle: string; angelegt: string; markt: string | null }>(
      "SELECT b.*, m.kette AS markt FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.id = ?",
      bonId,
    )!;
    this.db.ausfuehren("DELETE FROM hinweis WHERE erledigt = 0 AND art IN ('doppelt', 'verbinden') AND (bon_id = ? OR anderer_bon_id = ?)", bonId, bonId);
    if (b.datum && b.uhrzeit && b.summe != null) {
      const gleich = this.db.eine<{ id: number }>(
        `SELECT b2.id FROM bon b2 JOIN markt m2 ON m2.id = b2.markt_id
         WHERE b2.id != ? AND b2.datum = ? AND b2.uhrzeit = ? AND b2.summe = ? AND m2.kette = ? AND b2.status IN ('fertig', 'pruefen')
           AND NOT EXISTS (SELECT 1 FROM hinweis h WHERE h.art = 'doppelt' AND h.erledigt = 1 AND ((h.bon_id = ? AND h.anderer_bon_id = b2.id) OR (h.bon_id = b2.id AND h.anderer_bon_id = ?)))`,
        bonId,
        b.datum,
        b.uhrzeit,
        b.summe,
        b.markt ?? "",
        bonId,
        bonId,
      );
      if (gleich) {
        this.db.einfuegen("hinweis", {
          art: "doppelt",
          bon_id: bonId,
          anderer_bon_id: gleich.id,
          text: `Gleicher Markt, gleiche Zeit und gleiche Summe (${euro(b.summe)}) wie ein anderer Bon`,
          angelegt: jetzt(),
        });
      }
    }
    // Aus dem Ordner: Bild ohne Kopf oder ohne Summe, ein anderes in zeitlicher Nähe mit dem fehlenden Teil
    if (b.quelle === "ordner") {
      const ohneKopf = !b.datum || !b.markt || b.markt === "Unbekannter Markt";
      const ohneSumme = b.summe == null;
      if (!ohneKopf && !ohneSumme) return;
      const nahe = this.db.alle<{ id: number; datum: string | null; summe: number | null; markt: string | null; angelegt: string }>(
        `SELECT b2.id, b2.datum, b2.summe, m2.kette AS markt, b2.angelegt FROM bon b2 LEFT JOIN markt m2 ON m2.id = b2.markt_id
         WHERE b2.id != ? AND b2.quelle = 'ordner' AND b2.status IN ('fertig', 'pruefen')
           AND abs(julianday(b2.angelegt) - julianday(?)) < 15.0 / 1440 ORDER BY abs(julianday(b2.angelegt) - julianday(?))`,
        bonId,
        b.angelegt,
        b.angelegt,
      );
      // Fehlt der Kopf, passt ein Bild mit Kopf; fehlt die Summe, eines mit Summe. Das zeitlich nächste gewinnt.
      const partner = nahe.find((n) => (ohneKopf && n.datum && n.markt && n.markt !== "Unbekannter Markt") || (ohneSumme && n.summe != null));
      if (partner) {
        const [erster, zweiter] = partner.angelegt < b.angelegt ? [partner.id, bonId] : [bonId, partner.id];
        this.db.einfuegen("hinweis", {
          art: "verbinden",
          bon_id: erster,
          anderer_bon_id: zweiter,
          text: ohneKopf ? "Diesem Bild fehlt der Kopf mit Markt und Datum. Gehört es zum Bild davor?" : "Diesem Bild fehlt die Summe. Gehört es mit dem nächsten Bild zusammen?",
          angelegt: jetzt(),
        });
      }
    }
  }

  /** Bon aus der Datenbank für eine neue Prüfung (nach Änderungen von Hand) */
  bonLaden(bonId: number): { bon: Bon; kette: string | null } {
    const b = this.db.eine<{ datum: string | null; uhrzeit: string | null; summe: number | null; zahlart: string | null; posten: number | null; kette: string | null; markt: string | null }>(
      "SELECT b.*, m.kette, m.kette AS markt FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.id = ?",
      bonId,
    )!;
    const pos = this.db.alle<{
      id: number;
      reihenfolge: number;
      rohtext: string;
      text: string;
      zusatz: string | null;
      preis: number;
      kennzeichen: string | null;
      kennzeichen_gedruckt: number;
      satz: number | null;
      art: Art;
      art_modell: string | null;
      menge: number | null;
      einheit: Einheit | null;
      einzelpreis: number | null;
      packung_menge: number | null;
      packung_einheit: Einheit | null;
      bezug_id: number | null;
      y: number | null;
    }>("SELECT * FROM position WHERE bon_id = ? ORDER BY reihenfolge", bonId);
    const steuer = this.db.alle<{ kennzeichen: string; satz: number; netto: number; steuer: number; brutto: number; gelesen: number }>(
      "SELECT * FROM bon_steuer WHERE bon_id = ? ORDER BY kennzeichen",
      bonId,
    );
    const positionen: Position[] = pos.map((p, i) => ({
      reihenfolge: i,
      foto: 0,
      y: p.y,
      rohtext: p.rohtext,
      text: p.text,
      zusatz: p.zusatz,
      preis: p.preis,
      kennzeichen: p.kennzeichen,
      kennzeichenGedruckt: !!p.kennzeichen_gedruckt,
      satz: p.satz,
      art: p.art,
      artModell: p.art_modell,
      menge: p.menge,
      einheit: p.einheit,
      einzelpreis: p.einzelpreis,
      packung: p.packung_menge && p.packung_einheit ? { menge: p.packung_menge, einheit: p.packung_einheit } : null,
      bezug: p.bezug_id ? pos.findIndex((q) => q.id === p.bezug_id) : null,
    }));
    return {
      bon: {
        markt: b.markt,
        adresse: null,
        datum: b.datum,
        uhrzeit: b.uhrzeit,
        zahlart: b.zahlart,
        summe: b.summe,
        posten: b.posten,
        positionen,
        steuer: steuer.map((s) => ({ ...s, gelesen: !!s.gelesen })),
      },
      kette: b.kette,
    };
  }

  /** Nach Änderungen von Hand: Steuersätze neu ableiten, neu prüfen, Status setzen. */
  neuPruefen(bonId: number, optionen: { manuell?: boolean } = {}): Pruefung {
    const { bon, kette } = this.bonLaden(bonId);
    const ids = this.db.alle<{ id: number }>("SELECT id FROM position WHERE bon_id = ? ORDER BY reihenfolge", bonId).map((p) => p.id);
    // Gedruckte Kennzeichen bleiben, abgeleitete werden neu bestimmt
    bon.positionen.forEach((p) => {
      if (!p.kennzeichenGedruckt) p.kennzeichen = null;
    });
    const { ausKette } = steuerErgaenzen(bon, this.kettenSaetze(kette));
    const p = pruefen(bon, { heute: new Date(), ausKette });
    this.db.transaktion(() => {
      bon.positionen.forEach((pos, i) => this.db.ausfuehren("UPDATE position SET kennzeichen = ?, satz = ? WHERE id = ?", pos.kennzeichen, pos.satz, ids[i]!));
      for (const s of bon.steuer) {
        this.db.ausfuehren("UPDATE bon_steuer SET netto = ?, steuer = ?, gelesen = ? WHERE bon_id = ? AND kennzeichen = ?", s.netto, s.steuer, Number(s.gelesen), bonId, s.kennzeichen);
      }
      const aktuell = this.db.eine<{ abweichung_ok: number; status: string }>("SELECT abweichung_ok, status FROM bon WHERE id = ?", bonId)!;
      const status = ["fertig", "pruefen"].includes(aktuell.status) ? (p.ok || aktuell.abweichung_ok ? "fertig" : "pruefen") : aktuell.status;
      this.db.aendern("bon", bonId, { pruefung: JSON.stringify(p), pruef_text: p.text, status, manuell: optionen.manuell ? true : undefined });
      if (p.ok && kette && bon.steuer.length) this.kennzeichenMerken(kette, bon.steuer);
    });
    return p;
  }
}
