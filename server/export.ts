// CSV-Export von Positionen und Bons für Excel und LibreOffice (SPEC.md Abschnitt 16, A2):
// Semikolon als Trenner, Dezimalkomma, UTF-8 mit BOM, Zeilenende \r\n. Beträge bleiben Cent und gehen über centAlsText.
import { centAlsText } from "../shared/geld.ts";
import type { Datenbank } from "./db.ts";

const BOM = "\uFEFF";
const ZEILENENDE = "\r\n";

/** Ein CSV-Feld: null wird leer; enthält der Text ; " \r oder \n, kommt er in Anführungszeichen, " wird verdoppelt. */
export function csvFeld(wert: string | number | null): string {
  if (wert == null) return "";
  const t = String(wert);
  return /[;\r\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Cent als „1,39"; null bleibt leer. */
function betragFeld(cent: number | null): string {
  return cent == null ? "" : centAlsText(cent);
}

/** Menge mit Dezimalkomma („1,152"), ohne Locale-Formatierung. */
function mengeFeld(menge: number | null): string {
  return menge == null ? "" : String(menge).replace(".", ",");
}

interface PositionRoh {
  datum: string;
  uhrzeit: string | null;
  kette: string | null;
  filiale: string | null;
  marktart: string | null;
  bon_id: number;
  text: string;
  art: string;
  preis: number;
  kennzeichen: string | null;
  satz: number | null;
  menge: number | null;
  einheit: string | null;
  kategorie: string | null;
  artikel: string | null;
  vp: string | null;
  bestaetigt: number | null;
}

// Joins wie SQL_BUCHUNGEN in server/auswertung.ts, aber ohne Art-Filter: auch Pfand und Rabatte gehören in den Export.
const SQL_POSITIONEN = `
SELECT b.datum, b.uhrzeit, m.kette, m.filiale, m.marktart, p.bon_id, p.text, p.art, p.preis, p.kennzeichen, p.satz, p.menge, p.einheit,
  k.name AS kategorie, a.name AS artikel, v.name AS vp, z.bestaetigt
FROM position p
JOIN bon b ON b.id = p.bon_id
LEFT JOIN markt m ON m.id = b.markt_id
LEFT JOIN zuordnung z ON z.id = p.zuordnung_id
LEFT JOIN artikel a ON a.id = z.artikel_id
LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id
LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id)
WHERE b.status IN ('fertig', 'pruefen') AND b.datum IS NOT NULL AND b.datum >= ? AND b.datum < ?
ORDER BY b.datum, b.uhrzeit, p.bon_id, p.reihenfolge`;

const KOPF_POSITIONEN = "Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Text;Art;Preis;Kennzeichen;Steuersatz;Menge;Einheit;Kategorie;Artikel;Vergleichsprodukt;Bestätigt";

/** Alle Positionen der fertigen und zu prüfenden Bons im Zeitraum, `bis` ist ausschließlich. Ohne Grenze gilt alles. */
export function positionenCsv(db: Datenbank, von = "0000-01-01", bis = "9999-12-31"): string {
  const zeilen = [KOPF_POSITIONEN];
  for (const z of db.alle<PositionRoh>(SQL_POSITIONEN, von, bis)) {
    zeilen.push(
      [
        csvFeld(z.datum),
        csvFeld(z.uhrzeit),
        csvFeld(z.kette),
        csvFeld(z.filiale),
        csvFeld(z.marktart),
        csvFeld(z.bon_id),
        csvFeld(z.text),
        csvFeld(z.art),
        csvFeld(betragFeld(z.preis)),
        csvFeld(z.kennzeichen),
        csvFeld(z.satz == null ? null : String(z.satz).replace(".", ",")),
        csvFeld(mengeFeld(z.menge)),
        csvFeld(z.einheit),
        csvFeld(z.kategorie),
        csvFeld(z.artikel),
        csvFeld(z.vp),
        z.bestaetigt ? "ja" : "nein",
      ].join(";"),
    );
  }
  return BOM + zeilen.join(ZEILENENDE) + ZEILENENDE;
}

interface BonRoh {
  datum: string;
  uhrzeit: string | null;
  kette: string | null;
  filiale: string | null;
  marktart: string | null;
  id: number;
  summe: number | null;
  zahlart: string | null;
  status: string;
  positionen: number;
}

const SQL_BONS = `
SELECT b.datum, b.uhrzeit, m.kette, m.filiale, m.marktart, b.id, b.summe, b.zahlart, b.status,
  (SELECT COUNT(*) FROM position p WHERE p.bon_id = b.id) AS positionen
FROM bon b
LEFT JOIN markt m ON m.id = b.markt_id
WHERE b.status IN ('fertig', 'pruefen') AND b.datum IS NOT NULL AND b.datum >= ? AND b.datum < ?
ORDER BY b.datum, b.uhrzeit, b.id`;

const KOPF_BONS = "Datum;Uhrzeit;Kette;Filiale;Marktart;Bon;Summe;Zahlart;Status;Positionen";

/** Die Bons selbst im Zeitraum, `bis` ist ausschließlich. Ohne Grenze gilt alles. */
export function bonsCsv(db: Datenbank, von = "0000-01-01", bis = "9999-12-31"): string {
  const zeilen = [KOPF_BONS];
  for (const z of db.alle<BonRoh>(SQL_BONS, von, bis)) {
    zeilen.push(
      [
        csvFeld(z.datum),
        csvFeld(z.uhrzeit),
        csvFeld(z.kette),
        csvFeld(z.filiale),
        csvFeld(z.marktart),
        csvFeld(z.id),
        betragFeld(z.summe),
        csvFeld(z.zahlart),
        csvFeld(z.status),
        csvFeld(z.positionen),
      ].join(";"),
    );
  }
  return BOM + zeilen.join(ZEILENENDE) + ZEILENENDE;
}