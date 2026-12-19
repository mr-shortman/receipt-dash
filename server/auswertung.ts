// Abschnitte 6 bis 8: Geld richtig zählen, Monatsansicht, Zusammenfassung, Märkte, Produkt, Preisindex.
import { euro, median, monatsgrenzen, monatsname, monatVerschieben, prozent } from "../shared/geld.ts";
import type { Datenbank } from "./db.ts";

export interface Filter {
  von?: string;
  bis?: string;
  kette?: string;
  marktId?: number;
  marktart?: string;
  ohneMarktart?: string[];
  kategorieId?: number;
  satz?: number;
  vpId?: number;
  artikelId?: number;
  /** Positionen ohne Zuordnung */
  offen?: boolean;
  bonrabatt?: boolean;
  unbestaetigt?: boolean;
}

/** Eine Ausgabe: ein Artikel (Preis abzüglich seiner Rabatte) oder ein bonweiter Rabatt. Pfand ist keine Ausgabe. */
export interface Buchung {
  positionId: number;
  bonId: number;
  datum: string;
  monat: string;
  marktId: number | null;
  kette: string;
  marktart: string;
  marktBestaetigt: boolean;
  art: "artikel" | "bonrabatt";
  text: string;
  preis: number;
  rabatt: number;
  ausgabe: number;
  satz: number | null;
  /** Enthaltene Steuer in Cent (Bruchteile möglich), aus der MwSt-Tabelle anteilig nach Brutto */
  steuer: number;
  zuordnungId: number | null;
  /** Zuordnung vom Nutzer bestätigt (oder als Einzelkauf ohne Prüfung zugelassen) */
  bestaetigt: boolean;
  /** Nur bestätigt zählt für Preisvergleich und Inflation */
  nutzerBestaetigt: boolean;
  artikelId: number | null;
  artikel: string | null;
  marke: string | null;
  vpId: number | null;
  vp: string | null;
  grundeinheit: string | null;
  kategorieId: number | null;
  kategorie: string | null;
  /** Stückzahl (bei Gewichtsartikeln 1) */
  anzahl: number;
  /** Menge in der Grundeinheit des Vergleichsprodukts (kg, l, Stück) oder null */
  grundmenge: number | null;
  grundpreis: number | null;
  stueckpreis: number;
  menge: number | null;
  einheit: string | null;
}

interface BuchungRoh {
  position_id: number;
  bon_id: number;
  datum: string;
  markt_id: number | null;
  kette: string | null;
  marktart: string | null;
  markt_bestaetigt: number | null;
  art: string;
  bezug_id: number | null;
  text: string;
  preis: number;
  rabatt: number;
  satz: number | null;
  kennzeichen: string | null;
  menge: number | null;
  einheit: string | null;
  zuordnung_id: number | null;
  bestaetigt: number | null;
  ohne_pruefung: number | null;
  artikel_id: number | null;
  artikel: string | null;
  marke: string | null;
  packung_menge: number | null;
  packung_einheit: string | null;
  vp_id: number | null;
  vp: string | null;
  grundeinheit: string | null;
  kategorie_id: number | null;
  kategorie: string | null;
}

const SQL_BUCHUNGEN = `
SELECT p.id AS position_id, p.bon_id, b.datum, m.id AS markt_id, m.kette, m.marktart, m.bestaetigt AS markt_bestaetigt,
  p.art, p.bezug_id, p.text, p.preis, p.satz, p.kennzeichen, p.menge, p.einheit,
  COALESCE((SELECT SUM(r.preis) FROM position r WHERE r.bezug_id = p.id AND r.art = 'rabatt'), 0) AS rabatt,
  z.id AS zuordnung_id, z.bestaetigt, z.ohne_pruefung, a.id AS artikel_id, a.name AS artikel, a.marke, a.packung_menge, a.packung_einheit,
  v.id AS vp_id, v.name AS vp, v.grundeinheit, k.id AS kategorie_id, k.name AS kategorie
FROM position p
JOIN bon b ON b.id = p.bon_id
LEFT JOIN markt m ON m.id = b.markt_id
LEFT JOIN zuordnung z ON z.id = p.zuordnung_id
LEFT JOIN artikel a ON a.id = z.artikel_id
LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id
LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id)
WHERE b.status IN ('fertig', 'pruefen') AND b.datum IS NOT NULL AND b.datum >= ? AND b.datum < ?
  AND (p.art IN ('artikel', 'bonrabatt') OR (p.art = 'rabatt' AND p.bezug_id IS NULL))
ORDER BY b.datum, p.bon_id, p.reihenfolge`;

export function buchungen(db: Datenbank, filter: Filter = {}): Buchung[] {
  const von = filter.von ?? "0000-01-01";
  const bis = filter.bis ?? "9999-12-31";
  const zeilen = db.alle<BuchungRoh>(SQL_BUCHUNGEN, von, bis);
  // Steuertabellen der betroffenen Bons: Steueranteil je Position nach Brutto ihrer Gruppe
  const steuer = new Map<string, { steuer: number; brutto: number }>();
  for (const s of db.alle<{ bon_id: number; kennzeichen: string; steuer: number; brutto: number }>(
    "SELECT s.bon_id, s.kennzeichen, s.steuer, s.brutto FROM bon_steuer s JOIN bon b ON b.id = s.bon_id WHERE b.datum >= ? AND b.datum < ?",
    von,
    bis,
  )) {
    steuer.set(`${s.bon_id}:${s.kennzeichen}`, { steuer: s.steuer, brutto: s.brutto });
  }

  const liste: Buchung[] = [];
  for (const z of zeilen) {
    const ausgabe = z.preis + z.rabatt;
    const gruppe = z.kennzeichen ? steuer.get(`${z.bon_id}:${z.kennzeichen}`) : undefined;
    const steueranteil = gruppe && gruppe.brutto ? (gruppe.steuer * ausgabe) / gruppe.brutto : z.satz ? (ausgabe * z.satz) / (100 + z.satz) : 0;
    const art = z.art === "artikel" ? "artikel" : "bonrabatt";
    const anzahl = z.einheit === "stk" && z.menge && z.menge > 0 ? z.menge : 1;
    let grundmenge: number | null = null;
    if (art === "artikel" && z.grundeinheit) {
      if ((z.einheit === "kg" || z.einheit === "l") && z.menge && z.einheit === z.grundeinheit) grundmenge = z.menge;
      // Ohne Packungsgröße kein Grundpreis: dann wird nur innerhalb desselben Artikels verglichen (Stückpreis)
      else if (z.packung_menge && z.packung_einheit === z.grundeinheit) grundmenge = anzahl * z.packung_menge;
    }
    const b: Buchung = {
      positionId: z.position_id,
      bonId: z.bon_id,
      datum: z.datum,
      monat: z.datum.slice(0, 7),
      marktId: z.markt_id,
      kette: z.kette ?? "Unbekannter Markt",
      marktart: z.marktart ?? "Sonstiges",
      marktBestaetigt: !!z.markt_bestaetigt,
      art,
      text: z.text,
      preis: z.preis,
      rabatt: z.rabatt,
      ausgabe,
      satz: z.satz,
      steuer: steueranteil,
      zuordnungId: z.zuordnung_id,
      bestaetigt: !!z.bestaetigt || !!z.ohne_pruefung,
      nutzerBestaetigt: !!z.bestaetigt,
      artikelId: z.artikel_id,
      artikel: z.artikel,
      marke: z.marke,
      vpId: z.vp_id,
      vp: z.vp,
      grundeinheit: z.grundeinheit,
      kategorieId: z.kategorie_id,
      kategorie: z.kategorie,
      anzahl,
      grundmenge,
      grundpreis: grundmenge && grundmenge > 0 && ausgabe > 0 ? ausgabe / grundmenge : null,
      stueckpreis: ausgabe / anzahl,
      menge: z.menge,
      einheit: z.einheit,
    };
    if (passt(b, filter)) liste.push(b);
  }
  return liste;
}

export function passt(b: Buchung, f: Filter): boolean {
  if (f.kette && b.kette !== f.kette) return false;
  if (f.marktId && b.marktId !== f.marktId) return false;
  if (f.marktart && b.marktart !== f.marktart) return false;
  if (f.ohneMarktart?.length && f.ohneMarktart.includes(b.marktart)) return false;
  if (f.kategorieId != null && (b.kategorieId ?? 0) !== f.kategorieId) return false;
  if (f.satz != null && b.satz !== f.satz) return false;
  if (f.vpId && b.vpId !== f.vpId) return false;
  if (f.artikelId && b.artikelId !== f.artikelId) return false;
  if (f.offen && b.zuordnungId != null) return false;
  if (f.bonrabatt && b.art !== "bonrabatt") return false;
  if (f.unbestaetigt && (b.art !== "artikel" || b.bestaetigt)) return false;
  return true;
}

const summe = (l: Buchung[], f: (b: Buchung) => number = (b) => b.ausgabe) => l.reduce((a, b) => a + f(b), 0);
/** Anteil, der auf unbestätigten Zuordnungen beruht (für die Markierung in Zahlen) */
const unbestaetigt = (l: Buchung[]) => summe(l.filter((b) => b.art === "artikel" && !b.bestaetigt));

/** Vorperiode gleicher Länge; bei ganzen Monaten der Vormonat */
export function vorperiode(von: string, bis: string): { von: string; bis: string } {
  if (von.endsWith("-01") && bis.endsWith("-01")) {
    const monate = (Number(bis.slice(0, 4)) - Number(von.slice(0, 4))) * 12 + Number(bis.slice(5, 7)) - Number(von.slice(5, 7));
    return { von: `${monatVerschieben(von.slice(0, 7), -monate)}-01`, bis: von };
  }
  const tage = (Date.parse(bis) - Date.parse(von)) / 86400000;
  const v = new Date(Date.parse(von) - tage * 86400000).toISOString().slice(0, 10);
  return { von: v, bis: von };
}

export function zeitraumText(von: string, bis: string): string {
  if (von.endsWith("-01") && bis.endsWith("-01") && monatVerschieben(von.slice(0, 7), 1) === bis.slice(0, 7)) return monatsname(von.slice(0, 7));
  const ende = new Date(Date.parse(bis) - 86400000).toISOString().slice(0, 10);
  const de = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  return `${de(von)} bis ${de(ende)}`;
}

function bonsZaehlen(db: Datenbank, von: string, bis: string, f: Filter): { anzahl: number; summe: number } {
  const zeilen = db.alle<{ kette: string | null; marktart: string | null; summe: number | null; markt_id: number | null }>(
    "SELECT m.kette, m.marktart, b.summe, b.markt_id FROM bon b LEFT JOIN markt m ON m.id = b.markt_id WHERE b.status IN ('fertig', 'pruefen') AND b.datum >= ? AND b.datum < ?",
    von,
    bis,
  );
  const passend = zeilen.filter(
    (z) =>
      (!f.kette || z.kette === f.kette) &&
      (!f.marktart || z.marktart === f.marktart) &&
      !(f.ohneMarktart?.length && f.ohneMarktart.includes(z.marktart ?? "Sonstiges")),
  );
  return { anzahl: passend.length, summe: passend.reduce((a, z) => a + (z.summe ?? 0), 0) };
}

export function pfand(db: Datenbank, von: string, bis: string, f: Filter = {}) {
  const zeilen = db.alle<{ art: string; preis: number; datum: string; kette: string | null; marktart: string | null }>(
    `SELECT p.art, p.preis, b.datum, m.kette, m.marktart FROM position p JOIN bon b ON b.id = p.bon_id LEFT JOIN markt m ON m.id = b.markt_id
     WHERE b.status IN ('fertig', 'pruefen') AND p.art IN ('pfand', 'pfandrueckgabe') AND b.datum < ?`,
    bis,
  );
  const imZeitraum = zeilen.filter((z) => z.datum >= von && !(f.ohneMarktart?.length && f.ohneMarktart.includes(z.marktart ?? "Sonstiges")));
  return {
    gezahlt: imZeitraum.filter((z) => z.art === "pfand").reduce((a, z) => a + z.preis, 0),
    zurueck: -imZeitraum.filter((z) => z.art === "pfandrueckgabe").reduce((a, z) => a + z.preis, 0),
    // Pfand offen: alles je gezahlte Pfand abzüglich aller Rückgaben bis zum Ende des Zeitraums
    offen: zeilen.reduce((a, z) => a + z.preis, 0),
  };
}

function gruppieren<K>(l: Buchung[], schluessel: (b: Buchung) => K): Map<K, Buchung[]> {
  const m = new Map<K, Buchung[]>();
  for (const b of l) {
    const k = schluessel(b);
    const g = m.get(k);
    if (g) g.push(b);
    else m.set(k, [b]);
  }
  return m;
}

/** Ansicht „Monat“: Ausgaben gesamt, nach Kategorie, Markt, Marktart und Steuersatz, Einkäufe, Pfand offen. */
export function monat(db: Datenbank, von: string, bis: string, f: Filter) {
  const filter = { ...f, von, bis };
  const jetzt = buchungen(db, filter);
  const vp = vorperiode(von, bis);
  const vorher = buchungen(db, { ...f, ...vp });
  const bons = bonsZaehlen(db, von, bis, f);
  const bonsVorher = bonsZaehlen(db, vp.von, vp.bis, f);
  const gesamt = summe(jetzt);

  const vorherJeKategorie = new Map([...gruppieren(vorher, (b) => katSchluessel(b))].map(([k, l]) => [k, summe(l)]));
  const kategorien = [...gruppieren(jetzt, (b) => katSchluessel(b))]
    .map(([k, l]) => ({ id: k, name: katName(l[0]!), cent: summe(l), unbestaetigt: unbestaetigt(l), vorher: vorherJeKategorie.get(k) ?? 0 }))
    .sort((a, b) => b.cent - a.cent);

  const maerkte = [...gruppieren(jetzt, (b) => b.kette)]
    .map(([kette, l]) => ({ kette, marktart: l[0]!.marktart, cent: summe(l), bons: new Set(l.map((b) => b.bonId)).size, neu: l.some((b) => !b.marktBestaetigt) }))
    .sort((a, b) => b.cent - a.cent);
  const marktarten = [...gruppieren(jetzt, (b) => b.marktart)].map(([marktart, l]) => ({ marktart, cent: summe(l) })).sort((a, b) => b.cent - a.cent);
  const steuer = [...gruppieren(jetzt, (b) => b.satz ?? -1)]
    .map(([satz, l]) => ({ satz: satz < 0 ? null : satz, cent: summe(l), steuer: Math.round(summe(l, (b) => b.steuer)) }))
    .sort((a, b) => (b.satz ?? -1) - (a.satz ?? -1));
  const alleMarktarten = db.alle<{ marktart: string }>("SELECT DISTINCT marktart FROM markt ORDER BY marktart").map((z) => z.marktart);

  return {
    zeitraum: { von, bis, text: zeitraumText(von, bis) },
    vergleich: { ...vp, text: zeitraumText(vp.von, vp.bis) },
    gesamt,
    unbestaetigt: unbestaetigt(jetzt),
    vorher: summe(vorher),
    einkaeufe: bons.anzahl,
    einkaeufeVorher: bonsVorher.anzahl,
    durchschnitt: bons.anzahl ? Math.round(gesamt / bons.anzahl) : 0,
    kategorien,
    maerkte,
    marktarten,
    steuer,
    pfand: pfand(db, von, bis, f),
    alleMarktarten,
  };
}

/** Kategorie einer Buchung: id, 0 = noch nicht zugeordnet, -1 = bonweiter Rabatt */
function katSchluessel(b: Buchung): number {
  if (b.art === "bonrabatt") return -1;
  return b.kategorieId ?? 0;
}
function katName(b: Buchung): string {
  if (b.art === "bonrabatt") return "Bonweite Rabatte";
  return b.kategorie ?? "Noch nicht zugeordnet";
}

/** Ansicht „Zusammenfassung“: gekaufte Produkte mit Menge, Ausgabe und Markt, Sätze aus festen Vorlagen, Neues und Weggefallenes. */
export function zusammenfassung(db: Datenbank, von: string, bis: string, f: Filter) {
  const jetzt = buchungen(db, { ...f, von, bis }).filter((b) => b.art === "artikel");
  const vp = vorperiode(von, bis);
  const alle = buchungen(db, { ...f, bis: vp.bis }).filter((b) => b.art === "artikel");
  const vorher = alle.filter((b) => b.datum >= vp.von);
  const gesamt = summe(buchungen(db, { ...f, von, bis }));
  const gesamtVorher = summe(buchungen(db, { ...f, ...vp }));
  const einkaeufe = bonsZaehlen(db, von, bis, f).anzahl;

  const produkte = [...gruppieren(jetzt, (b) => (b.artikelId != null ? `a${b.artikelId}` : `t${b.kette}:${b.text}`))]
    .map(([schluessel, l]) => {
      const b0 = l[0]!;
      const gewicht = l.every((b) => b.einheit === "kg" || b.einheit === "l");
      return {
        schluessel,
        artikelId: b0.artikelId,
        vpId: b0.vpId,
        name: b0.artikel ?? b0.text,
        kategorie: b0.kategorie,
        kategorieId: b0.kategorieId,
        kaeufe: l.length,
        menge: gewicht ? l.reduce((a, b) => a + (b.menge ?? 0), 0) : l.reduce((a, b) => a + b.anzahl, 0),
        einheit: gewicht ? b0.einheit : "stk",
        ausgabe: summe(l),
        maerkte: [...new Set(l.map((b) => b.kette))],
        bestaetigt: l.every((b) => b.bestaetigt),
        zugeordnet: b0.zuordnungId != null,
      };
    })
    .sort((a, b) => b.ausgabe - a.ausgabe);

  // Neu: erster Kauf überhaupt in diesem Zeitraum. Nicht mehr gekauft: in mindestens 2 der 3 Monate davor, jetzt nicht.
  const vorherArtikel = new Set(alle.map((b) => b.artikelId).filter((x) => x != null));
  const neu = produkte.filter((p) => p.artikelId != null && !vorherArtikel.has(p.artikelId));
  const dreiMonate = { von: `${monatVerschieben(von.slice(0, 7), -3)}-01`, bis: von };
  const regelmaessig = [...gruppieren(alle.filter((b) => b.artikelId != null && b.datum >= dreiMonate.von), (b) => b.artikelId!)]
    .filter(([, l]) => new Set(l.map((b) => b.monat)).size >= 2)
    .map(([id, l]) => ({ artikelId: id, name: l[0]!.artikel!, letzterKauf: l.at(-1)!.datum, kaeufe: l.length }));
  const jetztArtikel = new Set(jetzt.map((b) => b.artikelId));
  const nichtMehr = regelmaessig.filter((r) => !jetztArtikel.has(r.artikelId));

  const aenderungen = preisaenderungenArtikel(jetzt, alle);
  const saetze: string[] = [];
  const monatName = (v: string, b: string) => zeitraumText(v, b);
  const ganzMonat = zeitraumText(von, bis).match(/^[A-ZÄÖÜ][a-zäöü]+ \d{4}$/);
  const name = ganzMonat ? monatsname(von.slice(0, 7), false) : "diesem Zeitraum";
  const nameVorher = ganzMonat ? monatsname(vp.von.slice(0, 7), false) : "im Zeitraum davor";
  if (einkaeufe) {
    const diff = gesamtVorher ? (gesamt - gesamtVorher) / gesamtVorher : null;
    saetze.push(
      `${ganzMonat ? `Im ${name}` : "In diesem Zeitraum"} ${einkaeufe} ${einkaeufe === 1 ? "Einkauf" : "Einkäufe"} für ${euro(gesamt)}` +
        (diff != null && Math.abs(diff) >= 0.005 ? `, ${prozent(Math.abs(diff))} ${diff > 0 ? "mehr" : "weniger"} als ${ganzMonat ? `im ${nameVorher}` : nameVorher}.` : "."),
    );
  } else saetze.push(`Für ${monatName(von, bis)} sind noch keine Bons erfasst.`);
  const kat = [...gruppieren(jetzt.filter((b) => b.kategorie), (b) => b.kategorie!)].map(([k, l]) => ({ k, c: summe(l) })).sort((a, b) => b.c - a.c);
  if (kat.length >= 2) saetze.push(`Am meisten ging für ${kat[0]!.k} weg (${euro(kat[0]!.c)}), danach ${kat[1]!.k} (${euro(kat[1]!.c)}).`);
  else if (kat.length === 1) saetze.push(`Am meisten ging für ${kat[0]!.k} weg (${euro(kat[0]!.c)}).`);
  const markt = [...gruppieren(jetzt, (b) => b.kette)].map(([k, l]) => ({ k, c: summe(l), n: new Set(l.map((b) => b.bonId)).size })).sort((a, b) => b.n - a.n || b.c - a.c);
  if (markt[0] && einkaeufe > 1) saetze.push(`Am häufigsten eingekauft bei ${markt[0].k}: ${markt[0].n}-mal für ${euro(markt[0].c)}.`);
  const anstieg = aenderungen.filter((a) => a.differenz > 0).sort((a, b) => b.differenz - a.differenz)[0];
  const rueckgang = aenderungen.filter((a) => a.differenz < 0).sort((a, b) => a.differenz - b.differenz)[0];
  if (anstieg) saetze.push(`Größter Preisanstieg: ${anstieg.name}, +${euro(anstieg.differenz).replace(/\s/g, " ")}${anstieg.einheit ? ` je ${anstieg.einheit}` : ""} (${euro(anstieg.vorher)} → ${euro(anstieg.jetzt)}).`);
  else if (rueckgang) saetze.push(`Größter Preisrückgang: ${rueckgang.name}, ${euro(rueckgang.differenz)}${rueckgang.einheit ? ` je ${rueckgang.einheit}` : ""}.`);
  if (neu.length) saetze.push(`${neu.length} ${neu.length === 1 ? "Produkt" : "Produkte"} zum ersten Mal gekauft${nichtMehr.length ? `, ${nichtMehr.length} regelmäßig gekaufte diesmal nicht` : ""}.`);

  return { zeitraum: { von, bis, text: zeitraumText(von, bis) }, saetze: saetze.slice(0, 5), produkte, neu, nichtMehr, aenderungen: aenderungen.slice(0, 10) };
}

/** Preisänderung je Artikel: Median jetzt gegen Median im letzten Monat davor mit Kauf (bis 12 Monate zurück). Nur bestätigte. */
function preisaenderungenArtikel(jetzt: Buchung[], alle: Buchung[]) {
  const ergebnis: Array<{ artikelId: number; name: string; vorher: number; jetzt: number; differenz: number; einheit: string | null }> = [];
  for (const [id, l] of gruppieren(jetzt.filter((b) => b.artikelId != null && b.nutzerBestaetigt), (b) => b.artikelId!)) {
    const gewicht = l[0]!.einheit === "kg" || l[0]!.einheit === "l";
    const preis = (b: Buchung) => (gewicht ? (b.menge ? b.ausgabe / b.menge : null) : b.stueckpreis);
    const frueher = alle.filter((b) => b.artikelId === id && b.nutzerBestaetigt);
    if (!frueher.length) continue;
    const letzterMonat = frueher.at(-1)!.monat;
    if (letzterMonat < monatVerschieben(l[0]!.monat, -12)) continue;
    const p0 = median(frueher.filter((b) => b.monat === letzterMonat).map(preis).filter((x): x is number => x != null));
    const p1 = median(l.map(preis).filter((x): x is number => x != null));
    if (p0 == null || p1 == null || p0 <= 0) continue;
    ergebnis.push({ artikelId: id, name: l[0]!.artikel!, vorher: Math.round(p0), jetzt: Math.round(p1), differenz: Math.round(p1 - p0), einheit: gewicht ? l[0]!.einheit : null });
  }
  return ergebnis.sort((a, b) => Math.abs(b.differenz) - Math.abs(a.differenz));
}

/** Kauf für Preisvergleiche: bestätigt, mit Grundpreis */
function vergleichbar(b: Buchung): boolean {
  return b.art === "artikel" && b.nutzerBestaetigt && b.vpId != null && b.grundpreis != null;
}

/** Ansicht „Märkte“: je Marktart die Vergleichsprodukte mit Median-Grundpreis je Kette, dazu der Warenkorb. */
export function maerkte(db: Datenbank, optionen: { bis: string; monate?: number; preisMonate?: number; auswahl?: Record<string, string[]> }) {
  const bisMonat = optionen.bis.slice(0, 7);
  const korbVon = `${monatVerschieben(bisMonat, -(optionen.monate ?? 3) + 1)}-01`;
  const preisVon = `${monatVerschieben(bisMonat, -(optionen.preisMonate ?? 6) + 1)}-01`;
  const bis = monatsgrenzen(bisMonat).bis;
  const alle = buchungen(db, { von: preisVon, bis });
  const kaeufe = alle.filter(vergleichbar);
  const korb = kaeufe.filter((b) => b.datum >= korbVon);

  const gruppen = [...gruppieren(alle, (b) => b.marktart)].map(([marktart, l]) => {
    const ketten = [...gruppieren(l, (b) => b.kette)]
      .map(([kette, k]) => ({ kette, ausgabe: summe(k), produkte: new Set(k.filter(vergleichbar).map((b) => b.vpId)).size }))
      .sort((a, b) => b.ausgabe - a.ausgabe);
    const inGruppe = kaeufe.filter((b) => b.marktart === marktart);
    const produkte = [...gruppieren(inGruppe, (b) => b.vpId!)]
      .map(([vpId, k]) => {
        const preise: Record<string, { median: number; n: number }> = {};
        for (const [kette, kk] of gruppieren(k, (b) => b.kette)) preise[kette] = { median: median(kk.map((b) => b.grundpreis!))!, n: kk.length };
        const sortiert = Object.entries(preise).sort((a, b) => a[1].median - b[1].median);
        return {
          vpId,
          name: k[0]!.vp!,
          einheit: k[0]!.grundeinheit!,
          kategorie: k[0]!.kategorie,
          preise,
          guenstigste: sortiert.length > 1 ? sortiert[0]![0] : null,
          ausgabe: summe(k),
        };
      })
      .sort((a, b) => Object.keys(b.preise).length - Object.keys(a.preise).length || b.ausgabe - a.ausgabe);

    // Warenkorb: was in dieser Marktart in den letzten Monaten gekauft wurde, nur Produkte mit Preis in allen gewählten Ketten
    const gewaehlt = (optionen.auswahl?.[marktart] ?? ketten.filter((k) => k.produkte > 0).slice(0, 3).map((k) => k.kette)).filter((k) => ketten.some((x) => x.kette === k));
    const korbGruppe = korb.filter((b) => b.marktart === marktart);
    const mengen = [...gruppieren(korbGruppe, (b) => b.vpId!)].map(([vpId, l]) => ({ vpId, menge: l.reduce((a, b) => a + b.grundmenge!, 0), bezahlt: summe(l) }));
    const abgedeckt = mengen.filter((m) => gewaehlt.length > 1 && gewaehlt.every((k) => produkte.find((p) => p.vpId === m.vpId)?.preise[k]));
    const korbSumme = mengen.reduce((a, m) => a + m.bezahlt, 0);
    const abgedecktSumme = abgedeckt.reduce((a, m) => a + m.bezahlt, 0);
    const kosten = gewaehlt.map((kette) => ({
      kette,
      kosten: Math.round(abgedeckt.reduce((a, m) => a + m.menge * produkte.find((p) => p.vpId === m.vpId)!.preise[kette]!.median, 0)),
    }));
    return {
      marktart,
      ketten,
      produkte,
      warenkorb: {
        gewaehlt,
        kosten: kosten.sort((a, b) => a.kosten - b.kosten),
        bezahlt: abgedecktSumme,
        abdeckung: korbSumme ? abgedecktSumme / korbSumme : 0,
        produkte: abgedeckt.length,
        produkteGesamt: mengen.length,
      },
    };
  });

  // Markenartikel direkt über Ketten vergleichen: gleicher Artikel (mit Marke) in mindestens zwei Ketten
  const marken = [...gruppieren(alle.filter((b) => b.art === "artikel" && b.nutzerBestaetigt && b.marke && b.artikelId != null), (b) => b.artikelId!)]
    .map(([artikelId, l]) => {
      const preise: Record<string, { median: number; n: number }> = {};
      for (const [kette, k] of gruppieren(l, (b) => b.kette)) preise[kette] = { median: median(k.map((b) => b.stueckpreis))!, n: k.length };
      const sortiert = Object.entries(preise).sort((a, b) => a[1].median - b[1].median);
      return { artikelId, name: l[0]!.artikel!, marke: l[0]!.marke, preise, guenstigste: sortiert[0]?.[0] ?? null };
    })
    .filter((m) => Object.keys(m.preise).length >= 2);

  return {
    zeitraum: { korbVon, preisVon, bis, text: zeitraumText(korbVon, bis), preisText: zeitraumText(preisVon, bis) },
    gruppen: gruppen.sort((a, b) => b.ketten.reduce((x, k) => x + k.ausgabe, 0) - a.ketten.reduce((x, k) => x + k.ausgabe, 0)),
    marken,
  };
}

/** Ansicht „Produkt“: Vergleichsprodukt oder Artikel mit Preisverlauf je Markt, allen Käufen und zugeordneten Bonzeilen. */
export function produkt(db: Datenbank, typ: "vp" | "artikel", id: number) {
  const kaeufe = buchungen(db, typ === "vp" ? { vpId: id } : { artikelId: id }).filter((b) => b.art === "artikel");
  const info =
    typ === "vp"
      ? db.eine<Record<string, unknown>>("SELECT v.*, k.name AS kategorie FROM vergleichsprodukt v JOIN kategorie k ON k.id = v.kategorie_id WHERE v.id = ?", id)
      : db.eine<Record<string, unknown>>(
          `SELECT a.*, v.name AS vp, v.grundeinheit, k.name AS kategorie, COALESCE(v.kategorie_id, a.kategorie_id) AS kat_id
           FROM artikel a LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id) WHERE a.id = ?`,
          id,
        );
  if (!info) return null;
  const artikel =
    typ === "vp"
      ? db.alle("SELECT a.id, a.name, a.marke, a.bio, a.packung_menge, a.packung_einheit FROM artikel a WHERE a.vergleichsprodukt_id = ? ORDER BY a.name", id)
      : [];
  const zuordnungen = db.alle(
    `SELECT z.id, z.kette, z.beispieltext, z.bestaetigt, z.ohne_pruefung, z.vorgeschlagen_von, a.name AS artikel, a.id AS artikel_id,
       (SELECT COUNT(*) FROM position p WHERE p.zuordnung_id = z.id) AS anzahl
     FROM zuordnung z JOIN artikel a ON a.id = z.artikel_id WHERE ${typ === "vp" ? "a.vergleichsprodukt_id" : "a.id"} = ? ORDER BY z.kette, z.beispieltext`,
    id,
  );
  // Preis je Kauf: Grundpreis, wo es einen gibt; sonst Stückpreis (dann nur innerhalb desselben Artikels vergleichbar)
  const mitGrundpreis = kaeufe.some((b) => b.grundpreis != null);
  const preis = (b: Buchung) => (mitGrundpreis ? b.grundpreis : b.stueckpreis);
  // Ohne Grundpreis nur innerhalb desselben Artikels vergleichbar: dann eine Linie je Artikel und Markt
  const reihe = (b: Buchung) => (mitGrundpreis || typ === "artikel" ? b.kette : `${b.kette} · ${b.artikel ?? b.text}`);
  const verlauf = [...gruppieren(kaeufe.filter((b) => preis(b) != null), reihe)].map(([kette, l]) => ({
    kette,
    punkte: l.map((b) => ({ datum: b.datum, preis: Math.round(preis(b)! * 10) / 10, bestaetigt: b.nutzerBestaetigt, bonId: b.bonId })),
    median: median(l.filter((b) => b.nutzerBestaetigt).map((b) => preis(b)!)),
  }));
  return {
    typ,
    info,
    artikel,
    zuordnungen,
    einheit: mitGrundpreis ? (kaeufe.find((b) => b.grundeinheit)?.grundeinheit ?? null) : "stk",
    mitGrundpreis,
    verlauf,
    kaeufe: kaeufe
      .map((b) => ({
        positionId: b.positionId,
        bonId: b.bonId,
        datum: b.datum,
        kette: b.kette,
        text: b.text,
        ausgabe: b.ausgabe,
        rabatt: b.rabatt,
        menge: b.menge,
        einheit: b.einheit,
        anzahl: b.anzahl,
        grundpreis: b.grundpreis,
        bestaetigt: b.nutzerBestaetigt,
        artikel: b.artikel,
      }))
      .reverse(),
    ausgabe: summe(kaeufe),
  };
}

interface Index {
  index: number;
  n: number;
}

/**
 * Laspeyres je Vergleichsprodukt und Markt, erst danach gemittelt: Ein Marktwechsel verfälscht den Index nicht.
 * Warenkorb: bestätigte Vergleichsprodukte, die in beiden Zeiträumen (im selben Markt) gekauft wurden, gewichtet mit der Ausgabe im Basiszeitraum.
 */
export function laspeyres(kaeufe: Buchung[], basis: { von: string; bis: string }, vergleich: { von: string; bis: string }): Index | null {
  const imZeitraum = (b: Buchung, z: { von: string; bis: string }) => b.datum >= z.von && b.datum < z.bis;
  const b0 = gruppieren(kaeufe.filter((b) => imZeitraum(b, basis)), preisSchluessel);
  const b1 = gruppieren(kaeufe.filter((b) => imZeitraum(b, vergleich)), preisSchluessel);
  let gewichte = 0;
  let summeGewichtet = 0;
  const vps = new Set<number>();
  for (const [k, l0] of b0) {
    const l1 = b1.get(k);
    if (!l1) continue;
    const p0 = median(l0.map(indexPreis))!;
    const p1 = median(l1.map(indexPreis))!;
    if (!(p0 > 0)) continue;
    const w = summe(l0);
    gewichte += w;
    summeGewichtet += w * (p1 / p0);
    vps.add(l0[0]!.vpId!);
  }
  if (!gewichte) return { index: 100, n: 0 };
  return { index: (100 * summeGewichtet) / gewichte, n: vps.size };
}

/** Für den Index: Grundpreis je Vergleichsprodukt und Markt; ohne Packungsgröße der Stückpreis je Artikel und Markt */
function preisSchluessel(b: Buchung): string {
  return b.grundpreis != null ? `v${b.vpId}|${b.kette}` : `a${b.artikelId}|${b.kette}`;
}
function indexPreis(b: Buchung): number {
  return b.grundpreis ?? b.stueckpreis;
}

/** Ansicht „Preise & Inflation“ */
export function inflation(db: Datenbank, bisMonat: string) {
  const mindestens = Number(db.einstellung("index_mindestens")) || 15;
  const kaeufe = buchungen(db, { bis: monatsgrenzen(bisMonat).bis }).filter((b) => b.art === "artikel" && b.nutzerBestaetigt && b.vpId != null && b.ausgabe > 0);
  const monat = (m: string) => monatsgrenzen(m);
  const fenster = (m: string) => ({ von: `${monatVerschieben(m, -2)}-01`, bis: monatsgrenzen(m).bis });

  const auswerten = (l: Buchung[], min: number) => {
    const mom = laspeyres(l, monat(monatVerschieben(bisMonat, -1)), monat(bisMonat));
    const yoy = laspeyres(l, monat(monatVerschieben(bisMonat, -12)), monat(bisMonat));
    const ok = (x: Index | null) => (x && x.n >= min ? x : null);
    return { mom: ok(mom), yoy: ok(yoy), momN: mom?.n ?? 0, yoyN: yoy?.n ?? 0 };
  };
  const gesamt = auswerten(kaeufe, mindestens);

  // Gleitende Kurve: verkettet über 3-Monats-Fenster, jeder Schritt vergleicht das Fenster mit dem einen Monat früher
  const erster = kaeufe[0]?.monat;
  const kurve: Array<{ monat: string; index: number | null; n: number }> = [];
  if (erster) {
    let stand = 100;
    let begonnen = false;
    for (let m = monatVerschieben(erster, 1); m <= bisMonat; m = monatVerschieben(m, 1)) {
      const l = laspeyres(kaeufe, fenster(monatVerschieben(m, -1)), fenster(m));
      if (l && l.n >= mindestens) {
        if (begonnen) stand *= l.index / 100;
        begonnen = true;
        kurve.push({ monat: m, index: Math.round(stand * 10) / 10, n: l.n });
      } else kurve.push({ monat: m, index: null, n: l?.n ?? 0 });
    }
  }

  const kategorien = [...gruppieren(kaeufe, (b) => b.kategorie ?? "Sonstiges")]
    .map(([name, l]) => ({ name, ...auswerten(l, Math.min(3, mindestens)) }))
    .sort((a, b) => b.momN - a.momN);

  // Stärkste Preisänderungen je Vergleichsprodukt und Markt: letzte 3 Monate gegen die 3 Monate davor
  const jetztF = fenster(bisMonat);
  const vorherF = fenster(monatVerschieben(bisMonat, -3));
  const aenderungen: Array<{ vpId: number; name: string; kette: string; einheit: string; vorher: number; jetzt: number; aenderung: number }> = [];
  for (const [, l] of gruppieren(kaeufe, preisSchluessel)) {
    const p0 = median(l.filter((b) => b.datum >= vorherF.von && b.datum < vorherF.bis).map(indexPreis));
    const p1 = median(l.filter((b) => b.datum >= jetztF.von && b.datum < jetztF.bis).map(indexPreis));
    if (p0 == null || p1 == null || p0 <= 0 || p0 === p1) continue;
    const b0 = l[0]!;
    aenderungen.push({
      vpId: b0.vpId!,
      name: b0.grundpreis != null ? b0.vp! : (b0.artikel ?? b0.vp!),
      kette: b0.kette,
      einheit: b0.grundpreis != null ? b0.grundeinheit! : "stk",
      vorher: p0,
      jetzt: p1,
      aenderung: p1 / p0 - 1,
    });
  }
  aenderungen.sort((a, b) => Math.abs(b.aenderung) - Math.abs(a.aenderung));

  return {
    monat: bisMonat,
    mindestens,
    vergleichsprodukte: new Set(kaeufe.map((b) => b.vpId)).size,
    ...gesamt,
    kurve,
    kategorien,
    aenderungen: aenderungen.slice(0, 20),
  };
}
