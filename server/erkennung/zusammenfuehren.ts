// Mehrere Abschriften (Abschnitte eines Fotos oder mehrere Fotos eines Bons) zu einer zusammenführen.
// Zeilen in Aufnahmereihenfolge, doppelte Zeilen im Überlappungsbereich fallen weg. Kopf aus dem ersten Teil, Summe und
// MwSt-Tabelle aus dem Teil, der sie wirklich zeigt.
import { betragZuCent, mengeAusText, textNormalisieren } from "./umrechnen.ts";
import { ketteErkennen } from "../maerkte.ts";
import { keinePosition, steuerzeileLesen, type MitLage } from "./regeln.ts";
import type { RohBon, RohPosition, RohTeil } from "./typen.ts";

export function zusammenfuehren(teile: RohTeil[]): { roh: RohBon; lagen: MitLage[] } {
  if (teile.length === 0) return { roh: { positionen: [] }, lagen: [] };

  const erstes = <K extends keyof RohBon>(k: K) => teile.map((t) => t.daten[k]).find((v) => v != null && String(v).trim() !== "") as RohBon[K];
  const letztes = <K extends keyof RohBon>(k: K) => [...teile].reverse().map((t) => t.daten[k]).find((v) => v != null && String(v).trim() !== "") as RohBon[K];

  // Positionen bis einschließlich Teil `bis`, ohne Überlappung
  const positionenBis = (bis: number) => {
    const positionen: RohPosition[] = [];
    const herkunft: number[] = [];
    for (let i = 0; i <= bis && i < teile.length; i++) {
      const neu = (teile[i]!.daten.positionen ?? []).filter((p) => betragZuCent(p.preis) != null && !keinePosition(p.text, betragZuCent(p.preis)!));
      const { vorherBis, neuAb } = anschluss(positionen, neu);
      positionen.length = vorherBis;
      herkunft.length = vorherBis;
      for (const p of neu.slice(neuAb)) {
        positionen.push(p);
        herkunft.push(i);
      }
    }
    return { positionen, herkunft };
  };

  // Summe: Kandidaten sind alle Teile mit gelesener Summe, auch Positionen „SUMME 19,99“. Bevorzugt wird die Summe, die zur
  // MwSt-Tabelle passt, dann die, die zu den Positionen bis dahin passt. Sonst die erste im letzten Foto, das eine Summe zeigt:
  // weiter unten im Bon stehen viele Beträge („Für Ihren Einkauf von 19,69 Euro …“), die das Modell für die Summe hält.
  const kandidaten: Array<{ teil: number; summe: number; text: string }> = [];
  teile.forEach((t, i) => {
    const s = betragZuCent(t.daten.summe);
    if (s != null) kandidaten.push({ teil: i, summe: s, text: t.daten.summe! });
    for (const p of t.daten.positionen ?? []) {
      const b = betragZuCent(p.preis);
      if (b != null && /^\s*(summe|zu zahlen|gesamt|total)\b/i.test(p.text)) kandidaten.push({ teil: i, summe: b, text: p.preis });
    }
  });
  // MwSt-Tabelle: Jeder Teil kann eine liefern, auch erfundene (Positionen als Tabellenzeilen, Fußzeile). Bevorzugt wird die,
  // deren Brutto-Summe eine gelesene Summe ist, dann die mit den meisten stimmigen Zeilen (Netto + Steuer = Brutto zum Satz),
  // bei Gleichstand die weiter unten. Ein unlesbares Kennzeichen („MwSt“ statt „A“) ergänzt später umrechnen() aus den Positionen.
  const tabellen = teile
    .map((t, i) => {
      const saetze = new Set<number>();
      const zeilen: Array<{ roh: NonNullable<RohBon["mwst_tabelle"]>[number]; brutto: number; geprueft: boolean }> = [];
      for (const z of t.daten.mwst_tabelle ?? []) {
        const zeile = steuerzeileLesen(z, "?");
        if (!zeile || saetze.has(zeile.satz)) continue;
        saetze.add(zeile.satz);
        zeilen.push({ roh: z, brutto: zeile.brutto, geprueft: zeile.gelesen });
      }
      return { teil: i, zeilen, summe: zeilen.reduce((a, z) => a + z.brutto, 0), geprueft: zeilen.filter((z) => z.geprueft).length };
    })
    .filter((t) => t.zeilen.length > 0);
  const besser = (a: (typeof tabellen)[number], b: (typeof tabellen)[number]) => (b.geprueft !== a.geprueft ? b.geprueft > a.geprueft : b.teil > a.teil);
  const passend = tabellen.filter((t) => kandidaten.some((k) => k.summe === t.summe));
  const gewaehlteTabelle = (passend.length ? passend : tabellen).reduce<(typeof tabellen)[number] | null>((a, t) => (!a || besser(a, t) ? t : a), null);
  const tabelle = gewaehlteTabelle ? gewaehlteTabelle.zeilen.map((z) => z.roh) : [];
  const tabellenSumme = gewaehlteTabelle?.summe ?? 0;

  let gewaehlt = kandidaten.find((k) => tabelle.length > 0 && k.summe === tabellenSumme);
  gewaehlt ??= kandidaten.find((k) => positionenBis(k.teil).positionen.reduce((a, p) => a + betragZuCent(p.preis)!, 0) === k.summe);
  if (!gewaehlt && kandidaten.length) {
    const letztesFoto = Math.max(...kandidaten.map((k) => teile[k.teil]!.foto));
    gewaehlt = kandidaten.find((k) => teile[k.teil]!.foto === letztesFoto);
  }

  // Zeilen aus Teilen nach dem Summenteil liegen unter SUMME (Zahlung, MwSt, Fußzeile) und zählen nicht
  const { positionen, herkunft } = positionenBis(gewaehlt ? gewaehlt.teil : teile.length - 1);

  // Kopf abgeschnitten (Scan, Denns-Logo fehlt): Die Kette steht dann oft noch in der Fußzeile („Mit der Denns Bio App …“).
  // Nur Zeilen unterhalb der Summe, damit ein Artikel wie „REWE Bio …“ auf einem Penny-Bon nicht die Kette bestimmt.
  let markt = erstes("markt");
  let adresse = erstes("adresse");
  if (!ketteErkennen(markt ?? null, adresse).bekannt && gewaehlt) {
    // Ohne Spaltenköpfe und Summenzeilen: „Netto“ in „MwSt Netto Steuer Brutto“ ist nicht der Discounter
    const fuss = teile
      .slice(gewaehlt.teil)
      .flatMap((t) => [t.daten.markt ?? "", ...(t.daten.positionen ?? []).map((p) => p.text ?? "")])
      .filter((t) => t && !keinePosition(t, 1) && !/\bnetto\s+\d|\bnetto\b.*\b(steuer|brutto|mwst)\b/i.test(t));
    const treffer = fuss.map((t) => ketteErkennen(t)).find((k) => k.bekannt && k.kette !== "Netto");
    if (treffer) {
      adresse ??= markt;
      markt = treffer.kette;
    }
  }

  const roh: RohBon = {
    markt,
    adresse,
    datum: erstes("datum"),
    uhrzeit: erstes("uhrzeit"),
    zahlart: letztes("zahlart"),
    posten: [...teile].reverse().map((t) => /\d{1,3}/.exec(t.daten.posten ?? "")?.[0]).find(Boolean),
    summe: gewaehlt?.text,
    positionen,
    mwst_tabelle: tabelle,
  };
  return { roh, lagen: schaetzeLagen(teile, herkunft) };
}

function gleicheZeile(a: RohPosition, b: RohPosition): boolean {
  if (betragZuCent(a.preis) !== betragZuCent(b.preis)) return false;
  // Mengenangaben im Text („Zitronen; kg; 0,284 kg x 6,99 EUR/kg“) zählen nicht: Ein Abschnitt hängt sie an, der andere nicht
  const ohneMenge = (t: string) => textNormalisieren(mengeAusText(t)?.rest || t);
  const ta = ohneMenge(a.text);
  const tb = ohneMenge(b.text);
  if (ta === tb) return true;
  if (Math.min(ta.length, tb.length) >= 5 && (ta.startsWith(tb) || tb.startsWith(ta))) return true;
  return aehnlichkeit(ta, tb) >= 0.6;
}

/**
 * Wie schließt neu an vorher an? Meist wiederholt neu das Ende von vorher: Dann fallen die ersten Zeilen von neu weg. Manchmal
 * beginnt neu mitten in den letzten Zeilen von vorher (vorher las am unteren Rand noch Zeilen, abgeschnitten oder erfunden):
 * Dann zählt ab dort neu, das diese Zeilen ganz sieht.
 */
export function anschluss(vorher: RohPosition[], neu: RohPosition[]): { vorherBis: number; neuAb: number } {
  const k = ueberlappung(vorher, neu);
  if (k > 0) return { vorherBis: vorher.length, neuAb: k };
  let bestes = { vorherBis: vorher.length, neuAb: 0, laenge: 0 };
  for (let j = Math.max(0, vorher.length - 12); j < vorher.length; j++) {
    let m = 0;
    while (j + m < vorher.length && m < neu.length && gleicheZeile(vorher[j + m]!, neu[m]!)) m++;
    if (m >= 2 && m > bestes.laenge) bestes = { vorherBis: j, neuAb: 0, laenge: m };
  }
  return { vorherBis: bestes.vorherBis, neuAb: bestes.neuAb };
}

/** Wie viele Zeilen am Anfang von neu wiederholen das Ende von vorher? */
export function ueberlappung(vorher: RohPosition[], neu: RohPosition[]): number {
  const max = Math.min(vorher.length, neu.length, 12);
  for (let k = max; k > 0; k--) {
    let passt = true;
    for (let j = 0; j < k; j++) {
      if (!gleicheZeile(vorher[vorher.length - k + j]!, neu[j]!)) {
        passt = false;
        break;
      }
    }
    if (passt) return k;
  }
  return 0;
}

/** Dice-Koeffizient über Zeichen-Bigramme, 0..1 */
export function aehnlichkeit(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramme = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const ma = bigramme(a);
  const mb = bigramme(b);
  let gemeinsam = 0;
  for (const [k, n] of ma) gemeinsam += Math.min(n, mb.get(k) ?? 0);
  return (2 * gemeinsam) / (a.length - 1 + (b.length - 1));
}

/**
 * Lage jeder Zeile im Foto schätzen: Das Modell liefert keine brauchbaren Koordinaten (im Test zählte es nur hoch).
 * Die Zeilen eines Abschnitts werden gleichmäßig über dessen Mitte verteilt. Für den Ausschnitt in der Prüfliste reicht das.
 */
function schaetzeLagen(teile: RohTeil[], herkunft: number[]): MitLage[] {
  const jeTeil = new Map<number, number[]>();
  herkunft.forEach((t, i) => jeTeil.set(t, [...(jeTeil.get(t) ?? []), i]));
  const lagen: MitLage[] = herkunft.map((t) => ({ foto: teile[t]!.foto, y: null }));
  for (const [t, idx] of jeTeil) {
    const teil = teile[t]!;
    const ganz = teile.filter((x) => x.foto === teil.foto).length === 1;
    const [a, b] = ganz ? [0.25, 0.65] : [0.15, 0.85];
    const von = teil.oben + (teil.unten - teil.oben) * a;
    const bis = teil.oben + (teil.unten - teil.oben) * b;
    idx.forEach((i, n) => (lagen[i]!.y = von + ((bis - von) * (n + 0.5)) / idx.length));
  }
  return lagen;
}
