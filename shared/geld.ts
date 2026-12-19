// Beträge werden überall als ganze Cent geführt. Hier stehen nur Umrechnung und Anzeige.

/** „1,39“, „-0,40“, „1.234,56“ oder „0,15*“ in Cent. Gibt null zurück, wenn kein Betrag erkennbar ist. */
export function betragZuCent(text: string | null | undefined): number | null {
  if (text == null) return null;
  const t = String(text).replace(/\s/g, "").replace(/[€*]|EUR/gi, "");
  const m = /^([+-])?(\d{1,3}(?:\.\d{3})+|\d+)[,.](\d{2})(-)?$/.exec(t);
  if (!m) return null;
  const ganz = Number((m[2] ?? "0").replace(/\./g, ""));
  const cent = ganz * 100 + Number(m[3]);
  return m[1] === "-" || m[4] === "-" ? -cent : cent;
}

const euroFormat = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const zahlFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 });

/** 1239 → „12,39 €“ */
export function euro(cent: number | null | undefined): string {
  if (cent == null || Number.isNaN(cent)) return "–";
  return euroFormat.format(cent / 100);
}

/** 1239 → „+12,39 €“, für Differenzen */
export function euroMitVorzeichen(cent: number): string {
  return (cent > 0 ? "+" : cent < 0 ? "−" : "±") + euro(Math.abs(cent));
}

/** 139 → „1,39“, -50 → „-0,50“, 123456 → „1234,56“, 0 → „0,00“. Nur Ganzzahlen, ohne Tausenderpunkte und ohne Eurozeichen. */
export function centAlsText(cent: number): string {
  const vorzeichen = cent < 0 ? "-" : "";
  const betrag = Math.abs(Math.trunc(cent));
  return `${vorzeichen}${Math.trunc(betrag / 100)},${String(betrag % 100).padStart(2, "0")}`;
}

/** Grundpreis in Cent je Einheit (darf Bruchteile haben, z. B. 178,9 Cent/l) → „1,79 €/l“ */
export function grundpreis(centJeEinheit: number | null | undefined, einheit: string | null | undefined): string {
  if (centJeEinheit == null) return "–";
  const e = einheit === "stk" ? "Stück" : (einheit ?? "");
  const nachkomma = einheit === "l" && centJeEinheit < 300 && !Number.isInteger(Math.round(centJeEinheit * 10) / 10) ? 3 : 2;
  return `${(centJeEinheit / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: nachkomma })} €/${e}`;
}

export function zahl(n: number | null | undefined): string {
  return n == null ? "–" : zahlFormat.format(n);
}

export function prozent(anteil: number | null | undefined, stellen = 0): string {
  if (anteil == null || !Number.isFinite(anteil)) return "–";
  return `${(anteil * 100).toLocaleString("de-DE", { maximumFractionDigits: stellen, minimumFractionDigits: stellen })} %`;
}

export function prozentMitVorzeichen(anteil: number, stellen = 0): string {
  const p = prozent(Math.abs(anteil), stellen);
  return (anteil > 0 ? "+" : anteil < 0 ? "−" : "±") + p;
}

/** Median einer Zahlenliste; bei gerader Anzahl der Mittelwert der beiden mittleren Werte. */
export function median(werte: number[]): number | null {
  if (werte.length === 0) return null;
  const s = [...werte].sort((a, b) => a - b);
  const mitte = Math.floor(s.length / 2);
  return s.length % 2 ? s[mitte]! : (s[mitte - 1]! + s[mitte]!) / 2;
}

const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** „2026-12“ → „Dezember 2026“ */
export function monatsname(monat: string, mitJahr = true): string {
  const [j, m] = monat.split("-").map(Number);
  const name = MONATSNAMEN[(m ?? 1) - 1] ?? monat;
  return mitJahr ? `${name} ${j}` : name;
}

/** „2026-12-18“ → „18.12.2026“ */
export function datumDe(iso: string | null | undefined): string {
  if (!iso) return "–";
  const [j, m, t] = iso.slice(0, 10).split("-");
  return `${t}.${m}.${j}`;
}

export function monatVerschieben(monat: string, delta: number): string {
  const [j, m] = monat.split("-").map(Number);
  const d = new Date(Date.UTC(j!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Erster Tag des Monats und erster Tag des Folgemonats, als ISO-Datum. bis ist ausschließlich. */
export function monatsgrenzen(monat: string): { von: string; bis: string } {
  return { von: `${monat}-01`, bis: `${monatVerschieben(monat, 1)}-01` };
}
