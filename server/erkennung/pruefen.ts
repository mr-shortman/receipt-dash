// Schritt 4: Prüfen, was das Modell abgeschrieben hat. Summe, Steuergruppen, Datum, Posten.
import { euro } from "../../shared/geld.ts";
import type { Bon, Pruefung } from "./typen.ts";

/**
 * Steuersatz je Position festlegen. Maßgeblich ist die MwSt-Tabelle des Bons, ohne Tabelle die zuletzt bestätigte Zuordnung der Kette.
 * Positionen ohne gedrucktes Kennzeichen (z. B. „Beleg Frischfleisch“ von der Bedientheke) kommen in die Gruppe, deren Lücke genau
 * ihrem Betrag entspricht. Fehlen Netto und Steuer in der Tabelle, rechnet der Code sie aus Brutto und Satz.
 */
export function steuerErgaenzen(bon: Bon, kette: Map<string, number>): { ausKette: boolean } {
  const tabelle = new Map(bon.steuer.map((s) => [s.kennzeichen, s.satz]));
  const ausKette = tabelle.size === 0 && kette.size > 0;
  const saetze = tabelle.size ? tabelle : kette;

  // Pfand ohne Kennzeichen erbt das seines Artikels nicht: Pfand ist oft anders besteuert. Rabatt wurde in den Regeln schon versorgt.
  const offen = bon.positionen.filter((p) => !p.kennzeichen || !saetze.has(p.kennzeichen));
  if (offen.length && bon.steuer.length) {
    const luecke = new Map<string, number>();
    for (const s of bon.steuer) {
      const summe = bon.positionen.filter((p) => p.kennzeichen === s.kennzeichen).reduce((a, p) => a + p.preis, 0);
      luecke.set(s.kennzeichen, s.brutto - summe);
    }
    const gesamt = offen.reduce((a, p) => a + p.preis, 0);
    const passend = [...luecke].filter(([, l]) => l === gesamt);
    if (bon.steuer.length === 1) for (const p of offen) p.kennzeichen = bon.steuer[0]!.kennzeichen;
    else if (passend.length === 1) for (const p of offen) p.kennzeichen = passend[0]![0];
    else {
      // Einzeln: eine Position, deren Betrag genau eine Lücke schließt
      for (const p of offen) {
        const treffer = [...luecke].filter(([, l]) => l === p.preis);
        if (treffer.length === 1) {
          const [kz, l] = treffer[0]!;
          p.kennzeichen = kz;
          luecke.set(kz, l - p.preis);
        }
      }
    }
  }

  for (const p of bon.positionen) p.satz = p.kennzeichen != null ? (saetze.get(p.kennzeichen) ?? null) : null;

  for (const s of bon.steuer) {
    if (s.gelesen && s.netto + s.steuer === s.brutto) continue;
    s.steuer = Math.round((s.brutto * s.satz) / (100 + s.satz));
    s.netto = s.brutto - s.steuer;
    s.gelesen = false;
  }
  return { ausKette };
}

export function pruefen(bon: Bon, optionen: { heute: Date; ausKette?: boolean }): Pruefung {
  const hinweise: string[] = [];
  const summePositionen = bon.positionen.reduce((a, p) => a + p.preis, 0);
  const differenz = bon.summe == null ? null : bon.summe - summePositionen;
  const summeOk = differenz === 0 && bon.positionen.length > 0;

  const steuer: Pruefung["steuer"] = bon.steuer.map((s) => {
    const positionen = bon.positionen.filter((p) => p.kennzeichen === s.kennzeichen).reduce((a, p) => a + p.preis, 0);
    return { kennzeichen: s.kennzeichen, satz: s.satz, positionen, brutto: s.brutto, differenz: s.brutto - positionen, ok: s.brutto === positionen };
  });
  const unbekannt = bon.positionen.filter((p) => p.kennzeichen && !bon.steuer.some((s) => s.kennzeichen === p.kennzeichen));
  if (bon.steuer.length && unbekannt.length) {
    const summe = unbekannt.reduce((a, p) => a + p.preis, 0);
    steuer.push({ kennzeichen: [...new Set(unbekannt.map((p) => p.kennzeichen))].join(""), satz: null, positionen: summe, brutto: null, differenz: -summe, ok: false });
  }
  if (!bon.steuer.length) hinweise.push(optionen.ausKette ? "Keine MwSt-Tabelle gelesen, Steuersätze aus früheren Bons der Kette" : "Keine MwSt-Tabelle gelesen");
  if (bon.positionen.some((p) => p.satz == null)) hinweise.push("Nicht jede Position hat einen Steuersatz");

  let datumGrund: string | null = null;
  if (!bon.datum) datumGrund = "Kein Datum gelesen";
  else {
    const d = new Date(`${bon.datum}T12:00:00Z`).getTime();
    const heute = optionen.heute.getTime();
    if (d > heute + 2 * 86400000) datumGrund = "Datum liegt in der Zukunft";
    else if (d < heute - 2 * 365 * 86400000) datumGrund = "Datum liegt mehr als zwei Jahre zurück";
  }

  // „Posten: 16“ zählt Stück: eine Zeile „2 x 1,59“ zählt doppelt, Pfandzeilen zählen mit, Rabatte nicht
  const gezaehlt = bon.positionen
    .filter((p) => p.art === "artikel" || p.art === "pfand")
    .reduce((a, p) => a + (p.einheit === "stk" && p.menge && Number.isInteger(p.menge) ? p.menge : 1), 0);
  const postenOk = bon.posten == null ? null : bon.posten === gezaehlt;
  if (postenOk === false) hinweise.push(`Bon nennt ${bon.posten} Posten, gelesen wurden ${gezaehlt}`);

  const steuerOk = steuer.every((s) => s.ok);
  const ok = summeOk && steuerOk && datumGrund == null;

  let text: string | null = null;
  if (bon.summe == null) text = "Keine Summe gelesen";
  else if (!summeOk && differenz != null) {
    text =
      differenz > 0
        ? `Positionen ${euro(summePositionen)}, Bon ${euro(bon.summe)}: ${euro(differenz)} fehlen`
        : `Positionen ${euro(summePositionen)}, Bon ${euro(bon.summe)}: ${euro(-differenz)} zu viel`;
  }
  const falsch = steuer.filter((s) => !s.ok);
  if (falsch.length) {
    const t = falsch
      .map((s) => (s.brutto == null ? `Kennzeichen ${s.kennzeichen} fehlt in der MwSt-Tabelle` : `Gruppe ${s.kennzeichen} (${s.satz} %): Positionen ${euro(s.positionen)}, Tabelle ${euro(s.brutto)}`))
      .join("; ");
    text = text ? `${text}. ${t}` : t;
  }
  if (datumGrund) text = text ? `${text}. ${datumGrund}` : datumGrund;

  return {
    ok,
    summe: { positionen: summePositionen, bon: bon.summe, differenz, ok: summeOk },
    steuer,
    kennzeichenAusKette: optionen.ausKette ?? false,
    datum: { ok: datumGrund == null, grund: datumGrund },
    posten: { gelesen: bon.posten, gezaehlt, ok: postenOk },
    hinweise,
    text,
  };
}

/** Wie weit ist eine Abschrift von stimmig entfernt? Kleiner ist besser. Zum Vergleich von erstem und zweitem Versuch. */
export function abweichung(p: Pruefung): number {
  let a = 0;
  if (p.summe.bon == null) a += 1_000_000;
  else a += Math.abs(p.summe.differenz ?? 0) * 10;
  for (const s of p.steuer) a += Math.abs(s.differenz ?? 0);
  if (!p.datum.ok) a += 500;
  if (p.posten.ok === false) a += 50;
  return a;
}
