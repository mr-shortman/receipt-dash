// Mehrere Abschriften (Abschnitte eines Fotos oder mehrere Fotos eines Bons) zu einer zusammenführen.
// Zeilen in Aufnahmereihenfolge, doppelte Zeilen im Überlappungsbereich fallen weg. Kopf aus dem ersten Teil, Summe und
// MwSt-Tabelle aus dem Teil, der sie wirklich zeigt.
import { betragZuCent, textNormalisieren } from "./umrechnen.ts";
import { keinePosition, steuerzeileLesen, type MitLage } from "./regeln.ts";
import type { RohBon, RohPosition, RohTeil } from "./typen.ts";

export function zusammenfuehren(teile: RohTeil[]): { roh: RohBon; lagen: MitLage[] } {
  if (teile.length === 0) return { roh: { positionen: [] }, lagen: [] };

  const erstes = <K extends keyof RohBon>(k: K) => teile.map((t) => t.daten[k]).find((v) => v != null && String(v).trim() !== "") as RohBon[K];
  const letztes = <K extends keyof RohBon>(k: K) => [...teile].reverse().map((t) => t.daten[k]).find((v) => v != null && String(v).trim() !== "") as RohBon[K];

  // MwSt-Tabelle: der letzte Teil mit mindestens einer gültigen Zeile (üblicher Satz wie 7 oder 19). Ein unlesbares Kennzeichen
  // („MwSt“ statt „A“) ergänzt später umrechnen() aus den Positionen.
  const gueltig = (z: NonNullable<RohBon["mwst_tabelle"]>[number]) => steuerzeileLesen(z, "?") != null;
  const tabellenTeil = teile.findLastIndex((t) => (t.daten.mwst_tabelle ?? []).some(gueltig));
  const tabelle = tabellenTeil >= 0 ? (teile[tabellenTeil]!.daten.mwst_tabelle ?? []).filter(gueltig) : [];
  const saetze = new Set<number>();
  const tabellenSumme = tabelle.reduce((a, z) => {
    const zeile = steuerzeileLesen(z, "?")!;
    if (saetze.has(zeile.satz)) return a;
    saetze.add(zeile.satz);
    return a + zeile.brutto;
  }, 0);

  // Positionen bis einschließlich Teil `bis`, ohne Überlappung
  const positionenBis = (bis: number) => {
    const positionen: RohPosition[] = [];
    const herkunft: number[] = [];
    for (let i = 0; i <= bis && i < teile.length; i++) {
      const neu = (teile[i]!.daten.positionen ?? []).filter((p) => betragZuCent(p.preis) != null && !keinePosition(p.text, betragZuCent(p.preis)!));
      const doppelt = ueberlappung(positionen, neu);
      for (const p of neu.slice(doppelt)) {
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
  let gewaehlt = kandidaten.find((k) => tabelle.length > 0 && k.summe === tabellenSumme);
  gewaehlt ??= kandidaten.find((k) => positionenBis(k.teil).positionen.reduce((a, p) => a + betragZuCent(p.preis)!, 0) === k.summe);
  if (!gewaehlt && kandidaten.length) {
    const letztesFoto = Math.max(...kandidaten.map((k) => teile[k.teil]!.foto));
    gewaehlt = kandidaten.find((k) => teile[k.teil]!.foto === letztesFoto);
  }

  // Zeilen aus Teilen nach dem Summenteil liegen unter SUMME (Zahlung, MwSt, Fußzeile) und zählen nicht
  const { positionen, herkunft } = positionenBis(gewaehlt ? gewaehlt.teil : teile.length - 1);

  const roh: RohBon = {
    markt: erstes("markt"),
    adresse: erstes("adresse"),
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
  const ta = textNormalisieren(a.text);
  const tb = textNormalisieren(b.text);
  if (ta === tb) return true;
  return aehnlichkeit(ta, tb) >= 0.6;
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
