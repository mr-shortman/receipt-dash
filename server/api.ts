// HTTP-API für die Oberfläche. Kein Login: der Server ist nur im LAN oder per VPN erreichbar.
import { Hono } from "hono";
import { monatsgrenzen } from "../shared/geld.ts";
import { buchungen, inflation, maerkte, monat, produkt, zusammenfassung, type Filter } from "./auswertung.ts";
import { bonAusschnitt, vorschau, zeilenausschnitt } from "./bilder.ts";
import { bonsCsv, positionenCsv } from "./export.ts";
import type { Bons, FotoZeile } from "./bons.ts";
import { jetzt, type Datenbank } from "./db.ts";
import type { FotoRoh } from "./erkennung/ablauf.ts";
import { goldsetSchreiben, PruefungNichtBestanden } from "./goldset.ts";
import { betragZuCent, packungAusText } from "./erkennung/umrechnen.ts";
import { MARKTARTEN } from "./maerkte.ts";
import type { Ordnerueberwachung } from "./ordner.ts";
import type { Warteschlange } from "./warteschlange.ts";
import { kandidatenSuchen, offeneZuordnen, vergleichsproduktFinden, verwaisteArtikelLoeschen, zeilenSchluessel } from "./zuordnung.ts";
import { istPdf, pdfSeiten } from "./pdf.ts";

export interface Dienste {
  db: Datenbank;
  bons: Bons;
  warteschlange: Warteschlange;
  ordner: Ordnerueberwachung | null;
  /** Goldset-Ordner für „Ins Goldset“. Ohne ihn ist der Endpunkt 404. */
  goldsetOrdner?: string;
}

class Fehler extends Error {
  readonly status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, nachricht: string) {
    super(nachricht);
    this.status = status;
  }
}

function zahlOder(s: string | undefined): number | undefined {
  if (s == null || s === "") return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** Was beim Aufnehmen einer Datei je Bild zurückkommt. */
export interface UploadErgebnis {
  bonId: number;
  fotoId: number;
  duplikatVon: number | null;
}

/** Filter aus der Adresszeile: ?von=2026-12-01&bis=2027-01-01&kette=Rewe&ohne=Tankstelle,Baumarkt&kategorie=3 */
export function filterAus(q: Record<string, string | undefined>): Filter & { von: string; bis: string } {
  let von = q.von;
  let bis = q.bis;
  if (q.monat) ({ von, bis } = monatsgrenzen(q.monat));
  if (!von || !bis) ({ von, bis } = monatsgrenzen(new Date().toISOString().slice(0, 7)));
  return {
    von,
    bis,
    kette: q.kette || undefined,
    marktId: zahlOder(q.markt),
    marktart: q.marktart || undefined,
    ohneMarktart: q.ohne ? q.ohne.split(",").filter(Boolean) : undefined,
    kategorieId: zahlOder(q.kategorie),
    satz: zahlOder(q.satz),
    vpId: zahlOder(q.vp),
    artikelId: zahlOder(q.artikel),
    offen: q.offen === "1" || undefined,
    bonrabatt: q.bonrabatt === "1" || undefined,
    unbestaetigt: q.unbestaetigt === "1" || undefined,
  };
}

export function api({ db, bons, warteschlange, ordner, goldsetOrdner }: Dienste) {
  const app = new Hono().basePath("/api");

  app.onError((e, c) => {
    if (e instanceof Fehler) return c.json({ fehler: e.message }, e.status);
    console.error(e);
    return c.json({ fehler: e.message }, 500);
  });

  const id = (s: string) => {
    const n = Number(s);
    if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, "Ungültige Kennung");
    return n;
  };
  const foto = (fotoId: number) => {
    const f = db.eine<FotoZeile>("SELECT * FROM bon_foto WHERE id = ?", fotoId);
    if (!f) throw new Fehler(404, "Foto nicht gefunden");
    return f;
  };

  // ---------- Status ----------
  app.get("/status", async (c) => {
    return c.json({
      warteschlange: await warteschlange.zustandAktuell(),
      pruefen: pruefZaehler(db),
      ordner: ordner ? { pfad: ordner.ordner, letzterLauf: ordner.letzterLauf, fehler: ordner.fehler } : null,
    });
  });

  // ---------- Bons erfassen ----------
  /** Dateien aufnehmen: Ein PDF (Scan) bringt je Seite ein Bild mit; jede Seite zählt wie eine eigene Datei. Mit einBon gehen alle Bilder in einen Bon. */
  async function dateienAufnehmen(dateien: File[], optionen: { bonId?: number; offen: boolean; einBon: boolean }): Promise<UploadErgebnis[]> {
    const bilder: Array<{ daten: Buffer; name: string }> = [];
    for (const d of dateien) {
      const daten = Buffer.from(await d.arrayBuffer());
      if (!istPdf(daten)) {
        bilder.push({ daten, name: d.name });
        continue;
      }
      const seiten = await pdfSeiten(daten);
      if (!seiten.length) throw new Fehler(400, `${d.name}: PDF ohne gescanntes Bild. Digitale Bons (eBons) liest receipt-dash noch nicht.`);
      seiten.forEach((s, i) => bilder.push({ daten: s, name: seiten.length > 1 ? `${d.name} (Seite ${i + 1})` : d.name }));
    }
    let bonId = optionen.bonId;
    const ergebnisse: UploadErgebnis[] = [];
    for (const [i, b] of bilder.entries()) {
      const r = await bons.fotoAufnehmen(b.daten, { bonId, quelle: "upload", dateiname: b.name, offen: optionen.offen || (optionen.einBon && i < bilder.length - 1) });
      ergebnisse.push(r);
      if (optionen.einBon) bonId = r.bonId;
    }
    if (optionen.einBon && bonId) bons.abschliessen(bonId);
    return ergebnisse;
  }

  app.post("/bons/fotos", async (c) => {
    const form = await c.req.formData();
    const dateien = form.getAll("datei").filter((d): d is File => typeof d !== "string");
    if (!dateien.length) throw new Fehler(400, "Kein Bild übertragen");
    const bonId = zahlOder(form.get("bonId")?.toString());
    const offen = form.get("offen") === "1";
    const einBon = form.get("einBon") === "1";
    return c.json(await dateienAufnehmen(dateien, { bonId, offen, einBon }));
  });

  // Web Share Target (SPEC.md Abschnitt 16, A3): Der Browser schickt das Formular direkt an den Server, der Service Worker tut nichts.
  // Android schickt Dateien teils mit leerem oder falschem MIME-Typ: erkannt wird am Inhalt, nicht am Typ. Je Datei ein eigener Bon.
  app.post("/teilen", async (c) => {
    const form = await c.req.formData();
    const dateien = form.getAll("datei").filter((d): d is File => typeof d !== "string");
    if (!dateien.length) return c.redirect("/erfassen", 303);
    try {
      await dateienAufnehmen(dateien, { offen: false, einBon: false });
      return c.redirect("/bons", 303);
    } catch (e) {
      if (!(e instanceof Fehler)) console.error(e);
      return c.redirect(`/bons?fehler=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`, 303);
    }
  });

  app.post("/bons/:id/abschliessen", (c) => {
    bons.abschliessen(id(c.req.param("id")));
    return c.json({ ok: true });
  });

  // ---------- Bonliste ----------
  app.get("/bons", (c) => {
    const q = c.req.query();
    const alleZeit = !q.von && !q.bis && !q.monat;
    const f = filterAus(q);
    const positionsfilter = f.kategorieId != null || f.satz != null || f.vpId || f.artikelId || f.offen || f.bonrabatt || f.unbestaetigt;
    let anteil = new Map<number, number>();
    let idFilter: number[] | null = null;
    if (positionsfilter) {
      const l = buchungen(db, f);
      for (const b of l) anteil.set(b.bonId, (anteil.get(b.bonId) ?? 0) + b.ausgabe);
      idFilter = [...anteil.keys()];
    } else anteil = new Map();
    const bedingungen: string[] = [];
    const werte: Array<string | number> = [];
    if (q.status) {
      const status = q.status.split(",");
      bedingungen.push(`b.status IN (${status.map(() => "?").join(",")})`);
      werte.push(...status);
    }
    if (!alleZeit || positionsfilter) {
      bedingungen.push("((b.datum >= ? AND b.datum < ?) OR (b.datum IS NULL AND b.status NOT IN ('fertig', 'pruefen')))");
      werte.push(f.von, f.bis);
    }
    if (f.kette) bedingungen.push("m.kette = ?"), werte.push(f.kette);
    if (f.marktId) bedingungen.push("m.id = ?"), werte.push(f.marktId);
    if (f.marktart) bedingungen.push("m.marktart = ?"), werte.push(f.marktart);
    if (f.ohneMarktart?.length) bedingungen.push(`COALESCE(m.marktart, '') NOT IN (${f.ohneMarktart.map(() => "?").join(",")})`), werte.push(...f.ohneMarktart);
    if (idFilter) bedingungen.push(`b.id IN (${idFilter.length ? idFilter.join(",") : "0"})`);
    if (q.pfand === "1") bedingungen.push("EXISTS (SELECT 1 FROM position p WHERE p.bon_id = b.id AND p.art IN ('pfand', 'pfandrueckgabe'))");
    // Suche über alle Zeiten (SPEC.md Abschnitt 16, B5): Positionstext, zugeordneter Artikel, Marke, Kette und Filiale.
    // `klein` schreibt deutsch Kleinbuchstaben, LIKE ignoriert das nur bei ASCII; `%`, `_` und BACKSLASH im Suchbegriff werden maskiert.
    const qtext = (q.q ?? "").trim();
    const muster = qtext.length >= 2 ? `%${qtext.toLocaleLowerCase("de-DE").replace(/[\\%_]/g, "\\$&")}%` : null;
    let trefferSpalte = "";
    let trefferWerte: string[] = [];
    if (muster) {
      const zeilentreffer = `(klein(p.text) LIKE ? ESCAPE '\\' OR klein(p.rohtext) LIKE ? ESCAPE '\\' OR klein(a.name) LIKE ? ESCAPE '\\' OR klein(a.marke) LIKE ? ESCAPE '\\')`;
      bedingungen.push(`(klein(m.kette) LIKE ? ESCAPE '\\' OR klein(m.filiale) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM position p LEFT JOIN zuordnung z ON z.id = p.zuordnung_id LEFT JOIN artikel a ON a.id = z.artikel_id WHERE p.bon_id = b.id AND ${zeilentreffer}))`);
      werte.push(muster, muster, muster, muster, muster, muster);
      // Treffer: der Text der ersten passenden Position; null, wenn nur Kette oder Filiale passten
      trefferSpalte = `, (SELECT p.text FROM position p LEFT JOIN zuordnung z ON z.id = p.zuordnung_id LEFT JOIN artikel a ON a.id = z.artikel_id WHERE p.bon_id = b.id AND ${zeilentreffer} ORDER BY p.reihenfolge LIMIT 1) AS treffer`;
      trefferWerte = [muster, muster, muster, muster];
    }
    const liste = db.alle<Record<string, unknown> & { id: number }>(
      `SELECT b.id, b.datum, b.uhrzeit, b.summe, b.status, b.fortschritt, b.pruef_text, b.abweichung_ok, b.quelle, b.angelegt, b.fehler,
         m.kette, m.filiale, m.marktart, m.bestaetigt AS markt_bestaetigt,
         (SELECT COUNT(*) FROM bon_foto f WHERE f.bon_id = b.id) AS fotos,
         (SELECT MIN(f.id) FROM bon_foto f WHERE f.bon_id = b.id) AS foto_id,
         (SELECT COUNT(*) FROM position p WHERE p.bon_id = b.id) AS positionen,
         (SELECT COUNT(*) FROM position p LEFT JOIN zuordnung z ON z.id = p.zuordnung_id
            WHERE p.bon_id = b.id AND p.art = 'artikel' AND (z.id IS NULL OR (z.bestaetigt = 0 AND z.ohne_pruefung = 0))) AS unbestaetigt${trefferSpalte}
       FROM bon b LEFT JOIN markt m ON m.id = b.markt_id
       ${bedingungen.length ? `WHERE ${bedingungen.join(" AND ")}` : ""}
       ORDER BY CASE WHEN b.status IN ('aufnahme', 'warteschlange', 'wird_gelesen') THEN 0 ELSE 1 END, COALESCE(b.datum, substr(b.angelegt, 1, 10)) DESC, b.uhrzeit DESC, b.id DESC
       LIMIT 500`,
      // Die Treffer-Spalte steht in der SELECT-Liste, ihre Werte kommen vor den WHERE-Bedingungen
      ...trefferWerte,
      ...werte,
    );
    return c.json({ bons: liste.map((b) => ({ ...b, anteil: anteil.get(b.id) ?? null })), filter: positionsfilter ? f : null });
  });

  // ---------- Bondetail ----------
  app.get("/bons/:id", (c) => {
    const bonId = id(c.req.param("id"));
    const bon = db.eine<Record<string, unknown>>(
      "SELECT b.*, m.kette, m.filiale, m.adresse, m.marktart, m.bestaetigt AS markt_bestaetigt, m.name_gelesen FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.id = ?",
      bonId,
    );
    if (!bon) throw new Fehler(404, "Bon nicht gefunden");
    const fotos = bons.fotos(bonId).map((f) => {
      const roh = f.rohantwort ? (JSON.parse(f.rohantwort) as FotoRoh) : null;
      return { id: f.id, reihenfolge: f.reihenfolge, breite: f.breite, hoehe: f.hoehe, dateiname: f.dateiname, aufgenommen: f.aufgenommen, rahmen: roh?.rahmen ?? null, roh };
    });
    const positionen = db.alle(
      `SELECT p.*, z.bestaetigt, z.ohne_pruefung, z.sicherheit, z.vorgeschlagen_von, a.id AS artikel_id, a.name AS artikel, a.marke, a.bio, a.packung_menge AS artikel_packung, a.packung_einheit AS artikel_einheit,
         v.id AS vp_id, v.name AS vp, k.name AS kategorie,
         COALESCE((SELECT SUM(r.preis) FROM position r WHERE r.bezug_id = p.id AND r.art = 'rabatt'), 0) AS rabatt
       FROM position p LEFT JOIN zuordnung z ON z.id = p.zuordnung_id LEFT JOIN artikel a ON a.id = z.artikel_id
       LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id)
       WHERE p.bon_id = ? ORDER BY p.reihenfolge`,
      bonId,
    );
    const steuer = db.alle("SELECT kennzeichen, satz, netto, steuer, brutto, gelesen FROM bon_steuer WHERE bon_id = ? ORDER BY kennzeichen", bonId);
    const hinweise = db.alle("SELECT * FROM hinweis WHERE erledigt = 0 AND (bon_id = ? OR anderer_bon_id = ?)", bonId, bonId);
    return c.json({ ...bon, pruefung: bon.pruefung ? JSON.parse(bon.pruefung as string) : null, fotos, positionen, steuer, hinweise });
  });

  app.patch("/bons/:id", async (c) => {
    const bonId = id(c.req.param("id"));
    const b = await c.req.json<{ markt_id?: number; datum?: string; uhrzeit?: string; summe?: string | number; abweichung_ok?: boolean }>();
    db.aendern("bon", bonId, {
      markt_id: b.markt_id,
      datum: b.datum,
      uhrzeit: b.uhrzeit,
      summe: b.summe === undefined ? undefined : typeof b.summe === "number" ? b.summe : betragZuCent(b.summe),
      abweichung_ok: b.abweichung_ok,
    });
    if (b.abweichung_ok !== undefined) db.ausfuehren("UPDATE bon SET status = ? WHERE id = ? AND status IN ('fertig', 'pruefen')", b.abweichung_ok ? "fertig" : "pruefen", bonId);
    const pruefung = bons.neuPruefen(bonId, { manuell: true });
    if (b.markt_id) await zuordnenWennMoeglich(bonId);
    return c.json({ pruefung });
  });

  app.post("/bons/:id/neu-lesen", async (c) => {
    const b = await c.req.json<{ modell?: boolean }>().catch(() => ({ modell: false }));
    bons.neuLesen(id(c.req.param("id")), !!b.modell);
    return c.json({ ok: true });
  });

  /** Geprüften Bon als Goldset-Fall ablegen: name.soll.json und Fotos für `pnpm eval --ordner`. */
  app.post("/bons/:id/goldset", (c) => {
    if (!goldsetOrdner) throw new Fehler(404, "Goldset-Ordner ist nicht gesetzt");
    const bonId = id(c.req.param("id"));
    if (!db.eine<{ id: number }>("SELECT id FROM bon WHERE id = ?", bonId)) throw new Fehler(404, "Bon nicht gefunden");
    try {
      return c.json(goldsetSchreiben(db, bons, bonId, goldsetOrdner));
    } catch (e) {
      if (e instanceof PruefungNichtBestanden) throw new Fehler(409, e.message);
      throw e;
    }
  });

  app.delete("/bons/:id", (c) => {
    bons.loeschen(id(c.req.param("id")));
    verwaisteArtikelLoeschen(db);
    return c.json({ ok: true });
  });

  app.post("/bons/:id/verbinden", async (c) => {
    const { mit } = await c.req.json<{ mit: number }>();
    bons.verbinden(id(c.req.param("id")), id(String(mit)));
    return c.json({ ok: true });
  });

  app.post("/fotos/:id/trennen", (c) => c.json({ bonId: bons.trennen(id(c.req.param("id"))) }));

  // ---------- Fotos ----------
  const bild = (daten: Buffer, lange = true) =>
    new Response(new Uint8Array(daten), { headers: { "Content-Type": "image/jpeg", "Cache-Control": lange ? "private, max-age=31536000, immutable" : "private, max-age=300" } });
  app.get("/fotos/:id", (c) => bild(bons.fotoLesen(foto(id(c.req.param("id"))))));
  app.get("/fotos/:id/vorschau", async (c) => bild(await vorschau(bons.fotoLesen(foto(id(c.req.param("id")))), Number(c.req.query("breite") ?? 480))));
  app.get("/fotos/:id/bon", async (c) => {
    const f = foto(id(c.req.param("id")));
    const roh = f.rohantwort ? (JSON.parse(f.rohantwort) as FotoRoh) : null;
    return bild(await bonAusschnitt(bons.fotoLesen(f), roh?.rahmen ?? null));
  });
  app.get("/fotos/:id/ausschnitt", async (c) => {
    const f = foto(id(c.req.param("id")));
    const roh = f.rohantwort ? (JSON.parse(f.rohantwort) as FotoRoh) : null;
    const y = Math.max(0, Math.min(1, Number(c.req.query("y") ?? 0.5)));
    return bild(await zeilenausschnitt(bons.fotoLesen(f), y, roh?.rahmen ?? null, Number(c.req.query("h") ?? 0.08)), false);
  });

  // ---------- Positionen korrigieren ----------
  interface PositionEingabe {
    text?: string;
    preis?: string | number;
    kennzeichen?: string | null;
    art?: string;
    menge?: number | null;
    einheit?: string | null;
  }
  const positionWerte = (p: PositionEingabe) => {
    const preis = p.preis === undefined ? undefined : typeof p.preis === "number" ? p.preis : betragZuCent(p.preis);
    if (p.preis !== undefined && preis == null) throw new Fehler(400, "Betrag nicht lesbar, Beispiel: 1,39");
    if (p.art && !["artikel", "rabatt", "pfand", "pfandrueckgabe", "bonrabatt"].includes(p.art)) throw new Fehler(400, "Unbekannte Art");
    return {
      text: p.text?.trim(),
      preis: preis ?? undefined,
      kennzeichen: p.kennzeichen === undefined ? undefined : p.kennzeichen ? p.kennzeichen.toUpperCase().slice(0, 1) : null,
      kennzeichen_gedruckt: p.kennzeichen === undefined ? undefined : !!p.kennzeichen,
      art: p.art,
      menge: p.menge,
      einheit: p.einheit,
    };
  };
  /** Nach Änderung des Texts oder der Art: neuer Schlüssel, Zuordnung neu suchen */
  const schluesselSetzen = (positionId: number) => {
    const p = db.eine<{ text: string; art: string; bon_id: number }>("SELECT text, art, bon_id FROM position WHERE id = ?", positionId)!;
    const kette = db.wert<string>("SELECT m.kette FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.id = ?", p.bon_id) ?? "Unbekannter Markt";
    const schluessel = p.art === "artikel" ? zeilenSchluessel(p.text) : null;
    const z = schluessel ? db.eine<{ id: number }>("SELECT id FROM zuordnung WHERE kette = ? AND schluessel = ?", kette, schluessel) : undefined;
    const pack = packungAusText(p.text);
    db.aendern("position", positionId, { schluessel, zuordnung_id: z?.id ?? null, packung_menge: pack?.menge ?? null, packung_einheit: pack?.einheit ?? null });
    return p.bon_id;
  };
  /** Vorhandene Zuordnungen sofort verknüpfen; neue Vorschläge holt die Warteschlange im Hintergrund vom Modell */
  const zuordnenWennMoeglich = async (bonId: number) => {
    await offeneZuordnen(db, null, { bonId });
    warteschlange.wecken();
  };

  app.patch("/positionen/:id", async (c) => {
    const pid = id(c.req.param("id"));
    const werte = positionWerte(await c.req.json<PositionEingabe>());
    db.aendern("position", pid, werte);
    const bonId = schluesselSetzen(pid);
    const pruefung = bons.neuPruefen(bonId, { manuell: true });
    await zuordnenWennMoeglich(bonId);
    return c.json({ pruefung });
  });

  app.post("/bons/:id/positionen", async (c) => {
    const bonId = id(c.req.param("id"));
    const p = await c.req.json<PositionEingabe & { nach?: number }>();
    const werte = positionWerte(p);
    if (werte.preis == null || !werte.text) throw new Fehler(400, "Text und Betrag fehlen");
    const nach = p.nach != null ? (db.wert<number>("SELECT reihenfolge FROM position WHERE id = ?", p.nach) ?? -1) : (db.wert<number>("SELECT MAX(reihenfolge) FROM position WHERE bon_id = ?", bonId) ?? -1);
    db.ausfuehren("UPDATE position SET reihenfolge = reihenfolge + 1 WHERE bon_id = ? AND reihenfolge > ?", bonId, nach);
    const pid = db.einfuegen("position", { bon_id: bonId, reihenfolge: nach + 1, rohtext: werte.text, ...werte, art: werte.art ?? "artikel", kennzeichen_gedruckt: !!werte.kennzeichen });
    schluesselSetzen(pid);
    const pruefung = bons.neuPruefen(bonId, { manuell: true });
    await zuordnenWennMoeglich(bonId);
    return c.json({ id: pid, pruefung });
  });

  app.delete("/positionen/:id", (c) => {
    const pid = id(c.req.param("id"));
    const bonId = db.wert<number>("SELECT bon_id FROM position WHERE id = ?", pid);
    if (!bonId) throw new Fehler(404, "Position nicht gefunden");
    db.ausfuehren("DELETE FROM position WHERE id = ?", pid);
    return c.json({ pruefung: bons.neuPruefen(bonId, { manuell: true }) });
  });

  // ---------- Prüfliste ----------
  app.get("/pruefen", (c) => c.json(pruefliste(db)));

  app.post("/zuordnungen/:id/bestaetigen", (c) => {
    db.ausfuehren("UPDATE zuordnung SET bestaetigt = 1, geaendert = ? WHERE id = ?", jetzt(), id(c.req.param("id")));
    return c.json({ ok: true });
  });

  /** Zuordnung ändern: auf vorhandenen Artikel, auf ein Vergleichsprodukt (neuer Artikel darunter) oder ganz neuer Artikel. Gilt dann als bestätigt. */
  interface Aenderung {
    artikelId?: number;
    vpId?: number;
    neu?: {
      name: string;
      marke?: string | null;
      bio?: boolean;
      packung?: string | null;
      vergleichsprodukt?: string | null;
      grundeinheit?: string;
      kategorieId: number;
    };
  }
  const zuordnungSetzen = (zuordnungId: number, a: Aenderung) =>
    db.transaktion(() => {
      const z = db.eine<{ id: number; beispieltext: string; artikel_id: number | null }>("SELECT * FROM zuordnung WHERE id = ?", zuordnungId);
      if (!z) throw new Fehler(404, "Zuordnung nicht gefunden");
      let artikelId: number;
      if (a.artikelId) {
        if (!db.eine("SELECT 1 FROM artikel WHERE id = ?", a.artikelId)) throw new Fehler(404, "Artikel nicht gefunden");
        artikelId = a.artikelId;
      } else if (a.vpId || a.neu) {
        const n = a.neu;
        const pack = packungAusText(n?.packung ?? "") ?? packungAusText(z.beispieltext);
        let vpId = a.vpId ?? null;
        let kategorieId: number | null = null;
        if (!vpId && n?.vergleichsprodukt?.trim()) vpId = vergleichsproduktFinden(db, n.vergleichsprodukt.trim(), n.grundeinheit ?? pack?.einheit ?? "stk", n.kategorieId);
        if (!vpId) kategorieId = n?.kategorieId ?? null;
        const vpName = vpId ? db.wert<string>("SELECT name FROM vergleichsprodukt WHERE id = ?", vpId) : null;
        artikelId = db.einfuegen("artikel", {
          name: n?.name?.trim() || vpName || z.beispieltext,
          marke: n?.marke?.trim() || null,
          bio: n?.bio ?? /\bbio\b/i.test(z.beispieltext),
          packung_menge: pack?.menge ?? null,
          packung_einheit: pack?.einheit ?? null,
          vergleichsprodukt_id: vpId,
          kategorie_id: kategorieId,
          angelegt: jetzt(),
        });
      } else throw new Fehler(400, "Artikel, Vergleichsprodukt oder neuer Artikel fehlt");
      db.aendern("zuordnung", zuordnungId, { artikel_id: artikelId, bestaetigt: true, vorgeschlagen_von: "nutzer", geaendert: jetzt() });
      verwaisteArtikelLoeschen(db);
      return artikelId;
    });

  app.post("/zuordnungen/:id/aendern", async (c) => c.json({ artikelId: zuordnungSetzen(id(c.req.param("id")), await c.req.json<Aenderung>()) }));

  /** Aus dem Bondetail: Zuordnung einer Zeile ändern. Legt die Zuordnung an, wenn es noch keine gibt. */
  app.post("/positionen/:id/zuordnen", async (c) => {
    const pid = id(c.req.param("id"));
    const p = db.eine<{ text: string; schluessel: string | null; zuordnung_id: number | null; bon_id: number }>("SELECT * FROM position WHERE id = ?", pid);
    if (!p) throw new Fehler(404, "Position nicht gefunden");
    let zid = p.zuordnung_id;
    if (!zid) {
      const kette = db.wert<string>("SELECT m.kette FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.id = ?", p.bon_id) ?? "Unbekannter Markt";
      const schluessel = p.schluessel || zeilenSchluessel(p.text);
      zid =
        db.eine<{ id: number }>("SELECT id FROM zuordnung WHERE kette = ? AND schluessel = ?", kette, schluessel)?.id ??
        db.einfuegen("zuordnung", { kette, schluessel, beispieltext: p.text, vorgeschlagen_von: "nutzer", geaendert: jetzt() });
      db.ausfuehren("UPDATE position SET zuordnung_id = ?, schluessel = ? WHERE id = ?", zid, schluessel, pid);
      db.ausfuehren(
        "UPDATE position SET zuordnung_id = ? WHERE schluessel = ? AND zuordnung_id IS NULL AND bon_id IN (SELECT b.id FROM bon b JOIN markt m ON m.id = b.markt_id WHERE m.kette = ?)",
        zid,
        schluessel,
        kette,
      );
    }
    return c.json({ zuordnungId: zid, artikelId: zuordnungSetzen(zid, await c.req.json<Aenderung>()) });
  });

  app.get("/suche", (c) => {
    const q = c.req.query("q") ?? "";
    if (q.trim().length < 2) return c.json([]);
    // Volltreffer im Namen zuerst, dann die unscharfe Suche
    const direkt = db.alle<{ id: number; name: string; marke: string | null; vp: string | null }>(
      "SELECT a.id, a.name, a.marke, v.name AS vp FROM artikel a LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id WHERE a.name LIKE ? OR a.marke LIKE ? LIMIT 10",
      `%${q}%`,
      `%${q}%`,
    );
    const vps = db.alle<{ id: number; name: string; kategorie: string; grundeinheit: string }>(
      "SELECT v.id, v.name, k.name AS kategorie, v.grundeinheit FROM vergleichsprodukt v JOIN kategorie k ON k.id = v.kategorie_id WHERE v.name LIKE ? LIMIT 10",
      `%${q}%`,
    );
    const ergebnisse = [
      ...vps.map((v) => ({ typ: "vp" as const, id: v.id, name: v.name, beschreibung: `Vergleichsprodukt, ${v.kategorie}` })),
      ...direkt.map((a) => ({ typ: "artikel" as const, id: a.id, name: a.name, beschreibung: [a.marke, a.vp ? `Vergleich: ${a.vp}` : null].filter(Boolean).join(", ") })),
    ];
    for (const k of kandidatenSuchen(db, q, { max: 10 })) if (!ergebnisse.some((e) => e.typ === k.typ && e.id === k.id)) ergebnisse.push(k);
    return c.json(ergebnisse.slice(0, 15));
  });

  app.patch("/artikel/:id", async (c) => {
    const aid = id(c.req.param("id"));
    const a = await c.req.json<{ name?: string; marke?: string | null; bio?: boolean; packung?: string | null; vergleichsprodukt_id?: number | null; kategorie_id?: number | null }>();
    const pack = a.packung === undefined ? undefined : packungAusText(a.packung ?? "");
    db.aendern("artikel", aid, {
      name: a.name,
      marke: a.marke,
      bio: a.bio,
      packung_menge: pack === undefined ? undefined : (pack?.menge ?? null),
      packung_einheit: pack === undefined ? undefined : (pack?.einheit ?? null),
      vergleichsprodukt_id: a.vergleichsprodukt_id,
      kategorie_id: a.kategorie_id,
    });
    verwaisteArtikelLoeschen(db);
    return c.json({ ok: true });
  });

  app.patch("/vergleichsprodukte/:id", async (c) => {
    const v = await c.req.json<{ name?: string; grundeinheit?: string; kategorie_id?: number }>();
    if (v.grundeinheit && !["kg", "l", "stk"].includes(v.grundeinheit)) throw new Fehler(400, "Grundeinheit kg, l oder stk");
    db.aendern("vergleichsprodukt", id(c.req.param("id")), { name: v.name?.trim(), grundeinheit: v.grundeinheit, kategorie_id: v.kategorie_id });
    return c.json({ ok: true });
  });

  app.get("/vergleichsprodukte", (c) =>
    c.json(
      db.alle(
        "SELECT v.id, v.name, v.grundeinheit, k.name AS kategorie, (SELECT COUNT(*) FROM artikel a WHERE a.vergleichsprodukt_id = v.id) AS artikel FROM vergleichsprodukt v JOIN kategorie k ON k.id = v.kategorie_id ORDER BY v.name",
      ),
    ),
  );

  // ---------- Märkte ----------
  app.get("/maerkte", (c) =>
    c.json({
      maerkte: db.alle(
        "SELECT m.*, (SELECT COUNT(*) FROM bon b WHERE b.markt_id = m.id) AS bons, (SELECT MAX(b.datum) FROM bon b WHERE b.markt_id = m.id) AS zuletzt FROM markt m ORDER BY m.kette, m.filiale",
      ),
      marktarten: MARKTARTEN,
    }),
  );

  app.post("/maerkte", async (c) => {
    const m = await c.req.json<{ kette: string; filiale?: string; marktart?: string }>();
    if (!m.kette?.trim()) throw new Fehler(400, "Kette fehlt");
    return c.json({ id: db.einfuegen("markt", { kette: m.kette.trim(), filiale: m.filiale?.trim() || null, marktart: m.marktart ?? "Sonstiges", bestaetigt: true, angelegt: jetzt() }) });
  });

  app.patch("/maerkte/:id", async (c) => {
    const mid = id(c.req.param("id"));
    const m = await c.req.json<{ kette?: string; filiale?: string | null; marktart?: string; bestaetigt?: boolean }>();
    if (m.marktart && !(MARKTARTEN as readonly string[]).includes(m.marktart)) throw new Fehler(400, "Unbekannte Marktart");
    const alt = db.eine<{ kette: string }>("SELECT kette FROM markt WHERE id = ?", mid);
    if (!alt) throw new Fehler(404, "Markt nicht gefunden");
    db.transaktion(() => {
      db.aendern("markt", mid, { kette: m.kette?.trim(), filiale: m.filiale, marktart: m.marktart, bestaetigt: m.bestaetigt });
      // Kette umbenannt: Zuordnungen und Steuerkennzeichen ziehen mit, wenn es keine Filiale der alten Kette mehr gibt
      if (m.kette && m.kette.trim() !== alt.kette && !db.eine("SELECT 1 FROM markt WHERE kette = ?", alt.kette)) {
        db.ausfuehren("UPDATE OR IGNORE zuordnung SET kette = ? WHERE kette = ?", m.kette.trim(), alt.kette);
        db.ausfuehren("UPDATE OR IGNORE steuerkennzeichen SET kette = ? WHERE kette = ?", m.kette.trim(), alt.kette);
      }
    });
    return c.json({ ok: true });
  });

  app.post("/maerkte/:id/zusammenlegen", async (c) => {
    const ziel = id(c.req.param("id"));
    const { mit } = await c.req.json<{ mit: number }>();
    db.transaktion(() => {
      db.ausfuehren("UPDATE bon SET markt_id = ? WHERE markt_id = ?", ziel, mit);
      db.ausfuehren("DELETE FROM markt WHERE id = ?", mit);
    });
    return c.json({ ok: true });
  });

  // ---------- Hinweise ----------
  app.post("/hinweise/:id", async (c) => {
    const hid = id(c.req.param("id"));
    const { aktion } = await c.req.json<{ aktion: "behalten" | "loeschen" | "verbinden" | "ignorieren" }>();
    const h = db.eine<{ art: string; bon_id: number | null; anderer_bon_id: number | null }>("SELECT * FROM hinweis WHERE id = ?", hid);
    if (!h) throw new Fehler(404, "Hinweis nicht gefunden");
    db.ausfuehren("UPDATE hinweis SET erledigt = 1 WHERE id = ?", hid);
    if (aktion === "loeschen" && h.bon_id) bons.loeschen(h.bon_id);
    if (aktion === "behalten" && h.bon_id) db.ausfuehren("UPDATE bon SET status = 'warteschlange' WHERE id = ? AND status = 'duplikat'", h.bon_id);
    if (aktion === "verbinden" && h.bon_id && h.anderer_bon_id) bons.verbinden(h.bon_id, h.anderer_bon_id);
    warteschlange.wecken();
    return c.json({ ok: true });
  });

  // ---------- Einstellungen ----------
  app.get("/einstellungen", (c) =>
    c.json({
      einstellungen: Object.fromEntries(db.alle<{ schluessel: string; wert: string }>("SELECT * FROM einstellung").map((e) => [e.schluessel, e.wert])),
      kategorien: db.alle(
        `SELECT k.*, (SELECT COUNT(*) FROM vergleichsprodukt v WHERE v.kategorie_id = k.id) + (SELECT COUNT(*) FROM artikel a WHERE a.kategorie_id = k.id) AS benutzt
         FROM kategorie k ORDER BY k.reihenfolge, k.name`,
      ),
      steuerkennzeichen: db.alle("SELECT * FROM steuerkennzeichen ORDER BY kette, buchstabe"),
    }),
  );

  app.put("/einstellungen", async (c) => {
    const e = await c.req.json<Record<string, string>>();
    for (const [k, v] of Object.entries(e)) db.ausfuehren("INSERT INTO einstellung VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert", k, String(v));
    return c.json({ ok: true });
  });

  app.post("/kategorien", async (c) => {
    const { name } = await c.req.json<{ name: string }>();
    if (!name?.trim()) throw new Fehler(400, "Name fehlt");
    if (db.eine("SELECT 1 FROM kategorie WHERE name = ?", name.trim())) throw new Fehler(409, "Kategorie gibt es schon");
    const max = db.wert<number>("SELECT COALESCE(MAX(reihenfolge), 0) FROM kategorie") ?? 0;
    return c.json({ id: db.einfuegen("kategorie", { name: name.trim(), reihenfolge: max + 1 }) });
  });

  app.patch("/kategorien/:id", async (c) => {
    const k = await c.req.json<{ name?: string; reihenfolge?: number }>();
    db.aendern("kategorie", id(c.req.param("id")), { name: k.name?.trim(), reihenfolge: k.reihenfolge });
    return c.json({ ok: true });
  });

  app.delete("/kategorien/:id", async (c) => {
    const kid = id(c.req.param("id"));
    const { ersatz } = await c.req.json<{ ersatz?: number }>().catch(() => ({ ersatz: undefined }));
    const benutzt = (db.wert<number>("SELECT (SELECT COUNT(*) FROM vergleichsprodukt WHERE kategorie_id = ?) + (SELECT COUNT(*) FROM artikel WHERE kategorie_id = ?)", kid, kid) ?? 0) > 0;
    if (benutzt && !ersatz) throw new Fehler(409, "Kategorie wird benutzt: Ersatzkategorie angeben");
    db.transaktion(() => {
      if (ersatz) {
        db.ausfuehren("UPDATE vergleichsprodukt SET kategorie_id = ? WHERE kategorie_id = ?", ersatz, kid);
        db.ausfuehren("UPDATE artikel SET kategorie_id = ? WHERE kategorie_id = ?", ersatz, kid);
      }
      db.ausfuehren("DELETE FROM kategorie WHERE id = ?", kid);
    });
    return c.json({ ok: true });
  });

  app.put("/steuerkennzeichen", async (c) => {
    const s = await c.req.json<{ kette: string; buchstabe: string; satz: number }>();
    bons.kennzeichenMerken(s.kette, [{ kennzeichen: s.buchstabe.toUpperCase(), satz: Number(s.satz) }]);
    return c.json({ ok: true });
  });

  /** Alle Bons aus den gespeicherten Rohantworten neu auswerten (nach Änderungen am Code); mitModell: neu lesen lassen. */
  app.post("/neu-auswerten", async (c) => {
    const { modell } = await c.req.json<{ modell?: boolean }>().catch(() => ({ modell: false }));
    const n = db.ausfuehren("UPDATE bon SET status = 'warteschlange', neu_lesen = ? WHERE status IN ('fertig', 'pruefen', 'fehler')", modell ? 1 : 0).changes;
    warteschlange.wecken();
    return c.json({ bons: n });
  });

  // ---------- Auswertungen ----------
  app.get("/auswertung/monat", (c) => {
    const f = filterAus(c.req.query());
    return c.json(monat(db, f.von, f.bis, f));
  });
  app.get("/auswertung/zusammenfassung", (c) => {
    const f = filterAus(c.req.query());
    return c.json(zusammenfassung(db, f.von, f.bis, f));
  });
  app.get("/auswertung/maerkte", (c) => {
    const q = c.req.query();
    const auswahl = q.auswahl ? (JSON.parse(q.auswahl) as Record<string, string[]>) : undefined;
    return c.json(maerkte(db, { bis: q.bis ?? new Date().toISOString().slice(0, 7), monate: zahlOder(q.monate), auswahl }));
  });
  app.get("/auswertung/inflation", (c) => c.json(inflation(db, c.req.query("monat") ?? new Date().toISOString().slice(0, 7))));
  app.get("/produkte/:typ/:id", (c) => {
    const typ = c.req.param("typ");
    if (typ !== "vp" && typ !== "artikel") throw new Fehler(400, "Typ vp oder artikel");
    const p = produkt(db, typ, id(c.req.param("id")));
    if (!p) throw new Fehler(404, "Produkt nicht gefunden");
    return c.json(p);
  });
  app.get("/kategorien", (c) => c.json(db.alle("SELECT id, name FROM kategorie ORDER BY reihenfolge, name")));

  // ---------- CSV-Export (SPEC.md Abschnitt 16, A2) ----------
  /** Exportzeitraum aus ?von=JJJJ-MM-TT&bis=JJJJ-MM-TT; `bis` ist ausschließlich. Fehlt ein Feld, gilt keine Grenze. */
  function exportZeit(q: Record<string, string | undefined>): { von: string; bis: string } {
    const feld = (wert: string | undefined, alles: string) => {
      if (wert == null || wert === "") return alles;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(wert)) throw new Fehler(400, "Datum erwartet JJJJ-MM-TT");
      return wert;
    };
    return { von: feld(q.von, "0000-01-01"), bis: feld(q.bis, "9999-12-31") };
  }
  const csvAntwort = (inhalt: string, von: string, bis: string, name: string) =>
    new Response(inhalt, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="receipt-dash-${name}-${von}-${bis}.csv"`,
      },
    });
  app.get("/export/positionen.csv", (c) => {
    const zeit = exportZeit(c.req.query());
    return csvAntwort(positionenCsv(db, zeit.von, zeit.bis), zeit.von, zeit.bis, "positionen");
  });
  app.get("/export/bons.csv", (c) => {
    const zeit = exportZeit(c.req.query());
    return csvAntwort(bonsCsv(db, zeit.von, zeit.bis), zeit.von, zeit.bis, "bons");
  });

  return app;
}

/** Was in der Prüfliste steht: unsichere Zuordnungen (nach Ausgabe sortiert), Bons mit Abweichung, neue Märkte, Hinweise */
export function pruefliste(db: Datenbank) {
  const zuordnungen = db.alle<Record<string, unknown> & { ausgabe: number }>(
    `SELECT z.id, z.kette, z.beispieltext, z.sicherheit, z.begruendung, a.id AS artikel_id, a.name AS artikel, a.marke, a.bio, a.packung_menge, a.packung_einheit,
       v.id AS vp_id, v.name AS vp, v.grundeinheit, k.id AS kategorie_id, k.name AS kategorie,
       COUNT(p.id) AS anzahl, SUM(p.preis) AS ausgabe, MAX(b.datum) AS zuletzt,
       (SELECT p2.id FROM position p2 WHERE p2.zuordnung_id = z.id ORDER BY p2.id DESC LIMIT 1) AS position_id
     FROM zuordnung z
     JOIN position p ON p.zuordnung_id = z.id JOIN bon b ON b.id = p.bon_id
     LEFT JOIN artikel a ON a.id = z.artikel_id LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id
     LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id)
     WHERE z.bestaetigt = 0 AND z.ohne_pruefung = 0 AND b.status IN ('fertig', 'pruefen')
     GROUP BY z.id ORDER BY ausgabe DESC LIMIT 200`,
  );
  // Beispielzeile mit Lage im freigestellten Bon (0 oben, 1 unten), damit die Oberfläche dorthin scrollen kann
  const beispiele = zuordnungen.map((z) => {
    if (!z.position_id) return null;
    const p = db.eine<{ foto_id: number | null; y: number | null; bon_id: number; hoehe: number | null; rohantwort: string | null }>(
      "SELECT p.foto_id, p.y, p.bon_id, f.hoehe, f.rohantwort FROM position p LEFT JOIN bon_foto f ON f.id = p.foto_id WHERE p.id = ?",
      z.position_id as number,
    );
    if (!p) return null;
    const rahmen = p.rohantwort ? (JSON.parse(p.rohantwort) as FotoRoh).rahmen : null;
    const lage = p.y != null && rahmen && p.hoehe ? (p.y * p.hoehe - rahmen.oben) / rahmen.hoehe : p.y;
    return { foto_id: p.foto_id, y: p.y, bon_id: p.bon_id, lage: lage == null ? null : Math.max(0, Math.min(1, lage)) };
  });
  const bons = db.alle(
    `SELECT b.id, b.datum, b.summe, b.status, b.pruef_text, b.fehler, m.kette, (SELECT MIN(f.id) FROM bon_foto f WHERE f.bon_id = b.id) AS foto_id
     FROM bon b LEFT JOIN markt m ON m.id = b.markt_id
     WHERE (b.status = 'pruefen' AND b.abweichung_ok = 0) OR b.status = 'fehler' ORDER BY b.datum DESC`,
  );
  const maerkte = db.alle(
    "SELECT m.*, (SELECT COUNT(*) FROM bon b WHERE b.markt_id = m.id) AS bons FROM markt m WHERE m.bestaetigt = 0 AND EXISTS (SELECT 1 FROM bon b WHERE b.markt_id = m.id)",
  );
  const hinweise = db.alle(
    `SELECT h.*, b.datum, b.summe, m.kette, b2.datum AS anderer_datum, b2.summe AS anderer_summe, m2.kette AS anderer_kette
     FROM hinweis h LEFT JOIN bon b ON b.id = h.bon_id LEFT JOIN markt m ON m.id = b.markt_id
     LEFT JOIN bon b2 ON b2.id = h.anderer_bon_id LEFT JOIN markt m2 ON m2.id = b2.markt_id
     WHERE h.erledigt = 0 ORDER BY h.angelegt DESC`,
  );
  const ohneZuordnung = db.wert<number>(
    "SELECT COUNT(*) FROM position p JOIN bon b ON b.id = p.bon_id WHERE p.art = 'artikel' AND p.zuordnung_id IS NULL AND b.status IN ('fertig', 'pruefen')",
  );
  return {
    zuordnungen: zuordnungen.map((z, i) => ({ ...z, beispiel: beispiele[i] })),
    bons,
    maerkte,
    hinweise,
    ohneZuordnung: ohneZuordnung ?? 0,
  };
}

export function pruefZaehler(db: Datenbank): number {
  return (
    db.wert<number>(
      `SELECT
        (SELECT COUNT(DISTINCT z.id) FROM zuordnung z JOIN position p ON p.zuordnung_id = z.id JOIN bon b ON b.id = p.bon_id
          WHERE z.bestaetigt = 0 AND z.ohne_pruefung = 0 AND b.status IN ('fertig', 'pruefen'))
      + (SELECT COUNT(*) FROM bon WHERE (status = 'pruefen' AND abweichung_ok = 0) OR status = 'fehler')
      + (SELECT COUNT(*) FROM markt m WHERE m.bestaetigt = 0 AND EXISTS (SELECT 1 FROM bon b WHERE b.markt_id = m.id))
      + (SELECT COUNT(*) FROM hinweis WHERE erledigt = 0)`,
    ) ?? 0
  );
}
